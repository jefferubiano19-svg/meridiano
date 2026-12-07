import oddsFile from "../../../data/combo-odds.json";
import wplayFile from "../../../data/wplay-odds.json";
import { cleanWplay, type WplayRow } from "./wplay-clean";
import { shin } from "./engine";
import { nationForMatch } from "./nations";
import type { RecentAnalysis } from "./recent-math";
import type { MatchAnalysis, ThreeWay } from "./types";

/**
 * Peso del mercado cuando solo hay una casa (Wplay): 80 % Wplay sin margen y 20 % modelo.
 * Evidencia: 427 partidos limpios, la mezcla baja el RPS frente al modelo (−0,0165, IC 95 % −0,025 a −0,008);
 * el mejor peso medido fue 0,76.
 */
export const MARKET_WEIGHT = 0.8;

/**
 * Peso del consenso de 3+ casas: 1 (se publica el consenso solo; el modelo queda como referencia y para «revisar»).
 * Evidencia del 15 oct 2026, 257 partidos jugados con consenso y modelo guardados antes del inicio:
 *  - RPS por peso: 0,8 → 0,1963; 0,9 → 0,1944; 1,0 → 0,1929 (mejora en cada paso).
 *  - Consenso solo contra la mezcla 0,8: −0,0034 (IC 95 % −0,0054 a −0,0014).
 *  - Mitad más antigua para elegir, mitad más reciente para probar: la más antigua elige 1,0 y en la más reciente
 *    1,0 también gana (0,1747 contra 0,1808).
 *  - Gana en todos los niveles (A 40, B 207, selecciones 10) y acierta más al favorito (54,1 % contra 52,9 %).
 * La revisión sigue midiendo la mezcla 0,8 como sombra (review.ts, «modelBlend») por si el modelo llega a aportar.
 */
export const CONSENSUS_WEIGHT = 1;

export type OddsCell = { text: string; withdrawn: boolean };
export type OddsRow = { house: string; cells: OddsCell[] };
export type OddsMatch = {
  id: string;
  readAtBogota: string | null;
  markets: { "1X2"?: OddsRow[]; overUnder?: OddsRow[]; btts?: OddsRow[] };
};

const matches = (oddsFile as { matches: OddsMatch[] }).matches;

/** Lo leído de un partido: su fila de la pestaña Cuotas (combo-odds.json) y su cuota de Wplay de la Lista. */
export interface MarketInput {
  match: OddsMatch | undefined;
  lite: WplayRow | undefined;
}

/** Lectura guardada de un partido por su id. Toda la matemática de abajo trabaja sobre esta entrada. */
function inputOf(matchId: string): MarketInput {
  return { match: matches.find((item) => item.id === matchId), lite: WPLAY[matchId] };
}

export interface BookPrice {
  house: string;
  home: number;
  draw: number;
  away: number;
  fair: ThreeWay;
}

export interface Publication {
  model: ThreeWay;
  consensus: ThreeWay | null;
  published: ThreeWay;
  books: number;
  readAt: string | null;
  weight: number;
  gap: number;
  values: { house: string; side: "home" | "draw" | "away"; odds: number; ev: number }[];
  review: string | null;
  /** De dónde sale la parte de mercado de la publicada: consenso de 3+ casas, solo Wplay, o ninguna. */
  marketSource: "consenso" | "wplay" | null;
  /** Probabilidad sin margen del mercado usado (consenso o Wplay). */
  market: ThreeWay | null;
}

// Sin las filas copiadas de otro partido por el lector viejo (ver wplay-clean.ts).
const WPLAY = cleanWplay((wplayFile as unknown as { byId?: Record<string, WplayRow> }).byId ?? {}).kept;

/** Cuotas 1X2 de Wplay (versión Lite) sin margen, si el corte las leyó antes del inicio. */
export function wplayFair(row: WplayRow | undefined): ThreeWay | null {
  if (!row || !Array.isArray(row.odds) || row.odds.length < 3) return null;
  return shin(row.odds[0], row.odds[1], row.odds[2]);
}

function logit(p: number): number {
  const x = Math.min(0.99, Math.max(0.01, p));
  return Math.log(x / (1 - x));
}

function expit(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function normalize(p: ThreeWay): ThreeWay {
  const sum = p.home + p.draw + p.away;
  return { home: p.home / sum, draw: p.draw / sum, away: p.away / sum };
}

const COLOMBIAN_HOUSES = /^(wplay\.co|betano\.co|stake\.latam|bwin\.co|betplay)$/i;

/** Una fila 1X2 de la pestaña Cuotas como precio de casa; null si no sirve (otra casa, retirada, incompleta o margen fuera de 0–15 %). */
export function bookPrice(row: OddsRow): BookPrice | null {
  // Solo las 5 casas colombianas (Flashscore a veces muestra casas de otro país, como bet365.us).
  if (!COLOMBIAN_HOUSES.test(row.house.trim())) return null;
  const cells = row.cells.slice(0, 3);
  if (cells.length < 3 || cells.some((cell) => cell.withdrawn)) return null;
  const [home, draw, away] = cells.map((cell) => Number(cell.text));
  // shin ya descarta cuotas que no pasan de 1 (o que no son números).
  const fair = shin(home, draw, away);
  return fair ? { house: row.house, home, draw, away, fair } : null;
}

function booksOf(match: OddsMatch | undefined): { rows: BookPrice[]; readAt: string | null } {
  if (!match) return { rows: [], readAt: null };
  const rows = (match.markets["1X2"] ?? []).map(bookPrice).filter((row): row is BookPrice => row != null);
  return { rows, readAt: match.readAtBogota };
}

function consensusOf(rows: BookPrice[]): ThreeWay | null {
  if (rows.length < 3) return null;
  return normalize({
    home: median(rows.map((row) => row.fair.home)),
    draw: median(rows.map((row) => row.fair.draw)),
    away: median(rows.map((row) => row.fair.away)),
  });
}

export function blendMarket(model: ThreeWay, consensus: ThreeWay, weight = MARKET_WEIGHT): ThreeWay {
  if (weight >= 1) return normalize(consensus);
  return normalize({
    home: expit(weight * logit(consensus.home) + (1 - weight) * logit(model.home)),
    draw: expit(weight * logit(consensus.draw) + (1 - weight) * logit(model.draw)),
    away: expit(weight * logit(consensus.away) + (1 - weight) * logit(model.away)),
  });
}

function bookValues(rows: BookPrice[]): Publication["values"] {
  const marks: Publication["values"] = [];
  for (const row of rows) {
    const others = consensusOf(rows.filter((item) => item.house !== row.house));
    if (!others) continue;
    const sides = [
      { side: "home" as const, odds: row.home, p: others.home },
      { side: "draw" as const, odds: row.draw, p: others.draw },
      { side: "away" as const, odds: row.away, p: others.away },
    ];
    for (const side of sides) {
      const ev = side.p * side.odds - 1;
      // Más de 15 % sobre el consenso de las demás casas, en la práctica, es un error de lectura o una cuota vieja.
      if (ev >= 0.03 && ev <= 0.15) marks.push({ house: row.house, side: side.side, odds: side.odds, ev });
    }
  }
  // Si las casas marcan resultados distintos a la vez, los datos se contradicen: no hay marca.
  if (new Set(marks.map((mark) => mark.side)).size > 1) return [];
  return marks.sort((a, b) => b.ev - a.ev);
}

function poissonOver(line: number, total: number): number {
  const threshold = Math.floor(line);
  let term = Math.exp(-total);
  let under = 0;
  for (let goals = 0; goals <= threshold; goals += 1) {
    under += term;
    term *= total / (goals + 1);
  }
  return 1 - under;
}

/** Escalera de goles de Wplay (línea y probabilidad del más sin margen), solo filas completas y vigentes. */
export function ladderOf(rows: OddsRow[]): { line: number; over: number }[] {
  const lines: { line: number; over: number }[] = [];
  for (const row of rows) {
    if (row.house !== "Wplay.co" || row.cells.length < 3 || row.cells[1].withdrawn || row.cells[2].withdrawn) continue;
    const [line, over, under] = row.cells.slice(0, 3).map((cell) => Number(cell.text));
    if (!(line > 0 && over > 1 && under > 1)) continue;
    const mass = 1 / over + 1 / under;
    lines.push({ line, over: 1 / over / mass });
  }
  return lines;
}

/** Total de goles (0,40 a 6,00, de 0,05 en 0,05) cuyo Poisson se ajusta mejor a la escalera (mínimos cuadrados). */
export function ladderTotal(lines: { line: number; over: number }[]): number {
  let best = 2.5;
  let score = Infinity;
  for (let total = 0.4; total <= 6.01; total += 0.05) {
    const error = lines.reduce((sum, item) => {
      const gap = poissonOver(item.line, total) - item.over;
      return sum + gap * gap;
    }, 0);
    if (error < score) {
      score = error;
      best = total;
    }
  }
  return best;
}

/** Goles que implica la escalera de Wplay, con 3 líneas o más. */
function marketTotal(match: OddsMatch | undefined): number | null {
  const lines = ladderOf(match?.markets.overUnder ?? []);
  return lines.length < 3 ? null : ladderTotal(lines);
}

interface MarketRead {
  rows: BookPrice[];
  readAt: string | null;
  consensus: ThreeWay | null;
  /** Wplay sin margen, solo si no hay consenso. */
  wplay: ThreeWay | null;
  market: ThreeWay | null;
}

/** Mercado del partido: consenso de 3+ casas o, si no hay, Wplay de la Lista. */
function marketRead(input: MarketInput): MarketRead {
  const { rows, readAt } = booksOf(input.match);
  const consensus = consensusOf(rows);
  const wplay = consensus ? null : wplayFair(input.lite);
  return { rows, readAt, consensus, wplay, market: consensus ?? wplay };
}

/** Hora de lectura del mercado usado: la de la pestaña Cuotas, o la de Wplay si el mercado es Wplay. */
function marketReadAt(read: MarketRead, lite: WplayRow | undefined): string | null {
  if (read.consensus || !read.wplay) return read.readAt;
  return lite?.readAt ?? null;
}

function marketSource(read: MarketRead): Publication["marketSource"] {
  if (read.consensus) return "consenso";
  return read.wplay ? "wplay" : null;
}

/** Mayor diferencia, en puntos de probabilidad, entre el modelo y el consenso. */
function largestGap(model: ThreeWay, consensus: ThreeWay): number {
  return Math.max(
    Math.abs(model.home - consensus.home),
    Math.abs(model.draw - consensus.draw),
    Math.abs(model.away - consensus.away),
  );
}

/** Aviso «revisar»: los goles contra la escalera de Wplay (más de 0,6) mandan sobre el 1X2 contra el consenso (más de 10 puntos). */
export function reviewNote(gap: number, implied: number | null, modelTotal: number | null | undefined): string | null {
  if (implied != null && modelTotal != null && Math.abs(modelTotal - implied) > 0.6) {
    return `Revisar: los goles del modelo (${modelTotal.toFixed(2)}) y los de la escalera de Wplay (${implied.toFixed(2)}) difieren más de 0,6.`;
  }
  return gap > 0.1 ? "Revisar: el modelo y el consenso difieren más de 10 puntos." : null;
}

/**
 * Probabilidad publicada.
 * Con 3+ casas vigentes: el consenso (CONSENSUS_WEIGHT = 1, desde el 15 oct 2026). Sin consenso pero con la cuota de Wplay leída
 * antes del inicio: 80 % Wplay sin margen y 20 % modelo (la sombra "wplay" bajó el RPS de la publicada
 * en 543 partidos evaluados: −0,0154, IC 95 % −0,024 a −0,007; regla de la sección 9.2).
 * Sin ninguno de los dos, queda el modelo.
 */
export function publication(matchId: string, model: ThreeWay, modelTotal?: number | null): Publication {
  return publicationOf(inputOf(matchId), model, modelTotal);
}

export function publicationOf(input: MarketInput, model: ThreeWay, modelTotal?: number | null): Publication {
  const read = marketRead(input);
  const weight = read.consensus ? CONSENSUS_WEIGHT : read.wplay ? MARKET_WEIGHT : 0;
  // El aviso "revisar" solo se calcula contra el consenso de 3+ casas, como antes.
  const gap = read.consensus ? largestGap(model, read.consensus) : 0;
  return {
    model,
    consensus: read.consensus,
    published: read.market ? blendMarket(model, read.market, weight) : model,
    books: read.rows.length,
    readAt: marketReadAt(read, input.lite),
    weight,
    marketSource: marketSource(read),
    market: read.market,
    gap,
    values: bookValues(read.rows),
    review: reviewNote(gap, marketTotal(input.match), modelTotal),
  };
}

/**
 * Partido sin modelo (equipos sin historial) pero con cuotas: se publica el mercado solo (Nivel M).
 * Es la mejor probabilidad disponible para ese partido; no hay modelo que mezclar.
 */
export function marketOnly(matchId: string): Publication | null {
  return marketOnlyOf(inputOf(matchId));
}

export function marketOnlyOf(input: MarketInput): Publication | null {
  const read = marketRead(input);
  if (!read.market) return null;
  return {
    model: read.market,
    consensus: read.consensus,
    published: read.market,
    books: read.rows.length,
    readAt: marketReadAt(read, input.lite),
    weight: 1,
    marketSource: marketSource(read),
    market: read.market,
    gap: 0,
    values: bookValues(read.rows),
    review: null,
  };
}

export interface BestOdds {
  home: { house: string; odds: number };
  draw: { house: string; odds: number };
  away: { house: string; odds: number };
  /** Casas con cuota vigente comparadas. */
  houses: number;
  /** Margen que queda si se toma la mejor cuota de cada resultado: suma de 1/cuota − 1 (negativo = las casas se contradicen). */
  margin: number;
  readAt: string | null;
}

function houseName(house: string): string {
  return house.replace(/\.(co|latam|com)$/i, "");
}

/**
 * Mejor cuota de cada resultado entre las casas leídas (pestaña Cuotas; si no está Wplay ahí, la de la Lista).
 * No cambia ninguna probabilidad: solo dice dónde se paga más. Requiere 2 o más casas.
 */
export function bestOdds(matchId: string): BestOdds | null {
  return bestOddsOf(inputOf(matchId));
}

export function bestOddsOf(input: MarketInput): BestOdds | null {
  const { rows, readAt } = booksOf(input.match);
  const offers = rows.map((row) => ({ house: houseName(row.house), prices: [row.home, row.draw, row.away] }));
  const lite = input.lite;
  const extra = liteOffer(lite, rows);
  if (extra) offers.push(extra);
  if (offers.length < 2) return null;
  const pick = (index: number) => {
    const top = offers.reduce((a, b) => (b.prices[index] > a.prices[index] ? b : a));
    return { house: top.house, odds: top.prices[index] };
  };
  const home = pick(0);
  const draw = pick(1);
  const away = pick(2);
  return { home, draw, away, houses: offers.length, margin: 1 / home.odds + 1 / draw.odds + 1 / away.odds - 1, readAt: readAt ?? lite?.readAt ?? null };
}

/**
 * La cuota de la Lista solo completa cuando la pestaña Cuotas trae menos de 2 casas y ninguna es Wplay: así, con 3+ casas,
 * la mejor cuota sale de la misma lectura que el consenso (lo que usa «Valor del día»).
 */
export function liteOffer(lite: WplayRow | undefined, rows: BookPrice[]): { house: string; prices: number[] } | null {
  if (!lite || rows.length >= 2 || rows.some((row) => /wplay/i.test(row.house))) return null;
  return lite.odds.every((price) => price > 1) ? { house: "Wplay", prices: lite.odds.slice(0, 3) } : null;
}

/** true si hay cuotas de mercado para el partido (3+ casas o Wplay): es decir, una casa lo ofrece. */
export function hasMarketOdds(matchId: string): boolean {
  const input = inputOf(matchId);
  if (input.lite) return true;
  return booksOf(input.match).rows.length > 0;
}

export function fairOf(p: number): number {
  return Math.min(28.57, Math.max(1.09, 1 / Math.max(p, 0.035)));
}

type NationModel = NonNullable<ReturnType<typeof nationForMatch>>;

interface GoalMarkets {
  lambdaHome: number;
  lambdaAway: number;
  pOver25: number;
  pUnder25: number;
  pBttsYes: number;
  pBttsNo: number;
}

/** Goles, más/menos y ambos marcan: los del Elo de selecciones si el partido lo tiene; si no, los del modelo. */
export function goalMarkets(analysis: GoalMarkets, nation: NationModel | null): GoalMarkets {
  if (!nation) {
    const { lambdaHome, lambdaAway, pOver25, pUnder25, pBttsYes, pBttsNo } = analysis;
    return { lambdaHome, lambdaAway, pOver25, pUnder25, pBttsYes, pBttsNo };
  }
  return {
    lambdaHome: nation.lambdaHome,
    lambdaAway: nation.lambdaAway,
    pOver25: nation.pOver25,
    pUnder25: 1 - nation.pOver25,
    pBttsYes: nation.pBttsYes,
    pBttsNo: 1 - nation.pBttsYes,
  };
}

/** Modelo (el de selecciones si lo hay), sus goles y la publicada del partido. */
function presented(matchId: string, analysis: GoalMarkets & { p1x2: ThreeWay }) {
  const nation = nationForMatch(matchId);
  const model = nation?.p1x2 ?? analysis.p1x2;
  const goals = goalMarkets(analysis, nation);
  return { nation, model, goals, pub: publication(matchId, model, goals.lambdaHome + goals.lambdaAway) };
}

const SIDE_NAME = { home: "local", draw: "empate", away: "visita" } as const;

type ValueView = Pick<MatchAnalysis, "valueFlag" | "valueSide" | "valueGap" | "valueNote">;

/** Marca de la ficha: revisar si el modelo y el consenso difieren más de 10 puntos; si no, valor de una casa (antes del inicio). */
export function valueView(pub: Publication, open: boolean, analysis: MatchAnalysis): ValueView {
  if (pub.gap > 0.1) {
    return {
      valueFlag: "revisar",
      valueSide: analysis.valueSide,
      valueGap: pub.gap,
      valueNote: `Revisar: el modelo puro y el consenso difieren más de 10 puntos (${(pub.gap * 100).toFixed(1)}). No es valor.`,
    };
  }
  const best = open ? pub.values[0] : undefined;
  if (best) {
    return {
      valueFlag: "valor",
      valueSide: best.side,
      valueGap: best.ev,
      valueNote: `Valor en ${best.house}, ${SIDE_NAME[best.side]}, cuota ${best.odds.toFixed(2)}: ${(best.ev * 100).toFixed(1)}% sobre el consenso de las otras casas. No es una recomendación.`,
    };
  }
  return {
    valueFlag: pub.review ? "revisar" : analysis.valueFlag,
    valueSide: analysis.valueSide,
    valueGap: analysis.valueGap,
    valueNote: pub.review,
  };
}

/** Abierto: sin hora, o faltan más de 10 minutos para el inicio. */
export function openAt(kickoff: string | undefined): boolean {
  return !kickoff || Date.parse(kickoff) - Date.now() > 10 * 60 * 1000;
}

function nationReasons(reasons: string[], nation: NationModel | null): string[] {
  if (!nation) return reasons;
  return [
    ...reasons,
    `Sección 5.4: Elo de eloratings.net, ${nation.eloHome} contra ${nation.eloAway}. Temperatura 0,95, estimada antes de 2025 y probada en 2025-2026.`,
  ];
}

/** Elo que se muestra: el de eloratings.net si es selección; si no, el de la ficha. */
export function eloOf(analysis: Pick<MatchAnalysis, "eloHome" | "eloAway">, nation: NationModel | null): Pick<MatchAnalysis, "eloHome" | "eloAway"> {
  if (!nation) return { eloHome: analysis.eloHome, eloAway: analysis.eloAway };
  return { eloHome: nation.eloHome, eloAway: nation.eloAway };
}

export function presentAnalysis(matchId: string, analysis: MatchAnalysis, kickoff?: string): MatchAnalysis {
  const { nation, model, goals, pub } = presented(matchId, analysis);
  return {
    ...analysis,
    ...goals,
    p1x2: pub.published,
    modelPure: model,
    fair: {
      ...analysis.fair,
      home: fairOf(pub.published.home),
      draw: fairOf(pub.published.draw),
      away: fairOf(pub.published.away),
    },
    ...eloOf(analysis, nation),
    ...valueView(pub, openAt(kickoff), analysis),
    reasons: nationReasons(analysis.reasons, nation),
  };
}

export function presentRecent(matchId: string, analysis: RecentAnalysis): RecentAnalysis {
  const { goals, pub } = presented(matchId, analysis);
  return {
    ...analysis,
    ...goals,
    p1x2: pub.published,
    fairHome: fairOf(pub.published.home),
    fairDraw: fairOf(pub.published.draw),
    fairAway: fairOf(pub.published.away),
  };
}
