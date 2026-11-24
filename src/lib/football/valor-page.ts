import type { MatchReading } from "./dto";
import { minOdds as minOddsOf, pickFairOdds, pickMinOdds, stillValuable, type Selection } from "./mercados";
import {
  consensusFromOffers,
  doublePicks,
  MARKET_NAME,
  pickLabel,
  VALUE_MIN_PROB,
  VALUE_RULE_SINCE,
  valuePicks,
  type DoubleMarket,
} from "./valor";
import { num, pct } from "./texto";
import type { BetDraft } from "../store/mis-apuestas";
import type { Market as SlipMarket } from "../store/bet-slip";

/* ---------------------------------------------------------------------------
 * Lo que muestra la página «Valor del día» (/valor), sin React: qué selecciones salen hoy y mañana, si siguen con
 * valor con la lectura más reciente, en qué orden y con qué textos. Las reglas del valor están en valor.ts y la
 * matemática en mercados.ts; aquí solo se arman las filas y los textos.
 * ------------------------------------------------------------------------- */

export type Market = "1x2" | DoubleMarket;

export interface Pick {
  market: Market;
  outcomeIndex: 0 | 1 | 2;
  prob: number;
  pDraw: number;
  house: string;
  odds: number;
  ev: number;
  fair: number;
  minOdds: number;
}

/** Lectura de cada hora (cierre.yml), si es más reciente que la del corte. */
export interface Now {
  readAt: string;
  still: boolean;
  house: string;
  odds: number;
  minOdds: number;
}

export interface Row {
  match: MatchReading;
  pick: Pick;
  rank?: number | null;
  total?: number;
  /** «hora»: la encontró la búsqueda de cada hora (no estaba en el corte); foundAt = hora de esa lectura. */
  source?: "corte" | "hora";
  foundAt?: string;
  now: Now | null;
}

export type Stat = { n: number; mean: number | null; low: number | null; high: number | null };
export type Result = { settled: number; roi: Stat; closed: number; evClose: Stat; verdict: string };

export interface Records {
  all: Result | null;
  v2: Result | null;
  byMarket: { market: Market; results: Result }[];
  bySource: { source: "corte" | "hora"; results: Result }[];
  alta: Result | null;
}

export const NO_RECORDS: Records = { all: null, v2: null, byMarket: [], bySource: [], alta: null };

type Offer = { house: string; odds: number[] };
type Current = NonNullable<MatchReading["current"]>;

export { num, pct } from "./texto";
export const houseName = (house: string) => house.replace(/\.(co|latam)$/i, "");
/** «40 %»: la probabilidad mínima de la regla v2. */
export const MIN_PROB_LABEL = `${Math.round(VALUE_MIN_PROB * 100)} %`;
/** «05/11/2026»: desde cuándo rige la regla v2. */
export const RULE_SINCE_LABEL = VALUE_RULE_SINCE.split("-").reverse().join("/");

const MIN_KICKOFF_MS = 10 * 60 * 1000;
const SLIP = ["home", "draw", "away"] as const;
const SLIP_DC = ["1X", "12", "X2"] as const;

const oneDecimal = (value: number) => (value * 100).toFixed(1).replace(".", ",");

/** Resultado en plata de una medición: «+4,2 % por apuesta (IC 95 % …)», o «muy pocas para concluir». */
export function money(stat: Stat | undefined): string {
  if (!stat || stat.mean == null) return "sin datos todavía";
  const base = `${stat.mean >= 0 ? "+" : "−"}${oneDecimal(Math.abs(stat.mean))} % por apuesta`;
  if (stat.n < 20 || stat.low == null || stat.high == null) return `${base} en ${stat.n} (muy pocas para concluir)`;
  return `${base} (IC 95 % ${oneDecimal(stat.low)} % a ${oneDecimal(stat.high)} %, ${stat.n} selecciones)`;
}

/** Hora de la lectura del corte con que salió la selección (1X2 o mercados dobles). */
function cutReadAt(match: MatchReading, pick: Pick): string | null | undefined {
  return pick.market === "1x2" ? match.bestOdds?.readAt : match.double?.readAt;
}

const OFFERS: Record<Market, (current: Current) => Offer[]> = {
  "1x2": (current) => current.offers,
  dc: (current) => current.double?.dc ?? [],
  dnb: (current) => current.double?.dnb ?? [],
};

/** Columna de la oferta: empate no válido tiene dos (local, visita); los demás, tres. */
const slotOf = (pick: Pick) => (pick.market === "dnb" ? Math.min(pick.outcomeIndex, 1) : pick.outcomeIndex);

function topOffer(offers: Offer[], slot: number): { house: string; odds: number } | null {
  return offers.reduce<{ house: string; odds: number } | null>(
    (acc, offer) => (offer.odds[slot] > (acc?.odds ?? 0) ? { house: offer.house, odds: offer.odds[slot] } : acc),
    null,
  );
}

/** La lectura de cada hora, si es más nueva que la de la selección y trae el mercado de la selección. */
function freshCurrent(match: MatchReading, pick: Pick, readAt?: string): Current | null {
  const current = match.current;
  const base = readAt ?? cutReadAt(match, pick);
  if (!current || !(current.readAt > (base ?? ""))) return null;
  if (pick.market !== "1x2" && !current.double) return null;
  return current;
}

/** Revisa la selección con la lectura más reciente: ¿la mejor casa todavía paga por encima de lo que vale? */
export function recheck(match: MatchReading, pick: Pick, readAt?: string): Now | null {
  const current = freshCurrent(match, pick, readAt);
  if (!current) return null;
  // Consenso de ahora (3+ casas). Para decir si sigue con valor solo cuenta el valor, no el nivel de probabilidad.
  const probs = consensusFromOffers(current.offers);
  if (!probs) return null;
  const top = topOffer(OFFERS[pick.market](current), slotOf(pick));
  if (!top) return null;
  const minOdds = minOddsOf({ market: pick.market, outcomeIndex: pick.outcomeIndex } as Selection, probs);
  // Sigue con valor si la mejor cuota de ahora llega a la mínima de ahora (también cuando pasa del +15 %).
  return { readAt: current.readAt, still: stillValuable(top.odds, minOdds), house: top.house, odds: top.odds, minOdds };
}

/** Selecciones con la cuota del corte: 1X2 con la mejor cuota de cada resultado y, si hay, los mercados dobles. */
function cutPicks(match: MatchReading): Pick[] {
  if (!match.consensus || !match.bestOdds) return [];
  // Ofertas 1X2 con la mejor cuota de cada resultado (la página no tiene cada casa por separado).
  const probs = [match.consensus.home, match.consensus.draw, match.consensus.away];
  const best = [match.bestOdds.home, match.bestOdds.draw, match.bestOdds.away];
  const picks: Pick[] = valuePicks(probs, best, match.bestOdds.houses).map((pick) => ({ ...pick, market: "1x2" as const, pDraw: 0 }));
  if (match.double) picks.push(...doublePicks(probs, match.double.dc, match.double.dnb));
  return picks;
}

/** Filas de un partido: las del corte y las de la búsqueda de cada hora que no salen con la cuota del corte. */
function matchRows(match: MatchReading): Row[] {
  const picks = cutPicks(match);
  const rows: Row[] = picks.map((pick) => ({ match, pick, source: "corte", now: recheck(match, pick) }));
  for (const hour of match.hourPicks ?? []) {
    if (picks.some((pick) => pick.market === hour.market && pick.outcomeIndex === hour.outcomeIndex)) continue;
    const pick: Pick = { ...hour, fair: pickFairOdds(hour), minOdds: pickMinOdds(hour) };
    rows.push({ match, pick, source: "hora", foundAt: hour.readAt, now: recheck(match, pick, hour.readAt) });
  }
  return rows;
}

/** Solo partidos por jugar que empiezan en más de 10 minutos. */
const open = (match: MatchReading, nowMs: number) =>
  match.status === "por-jugar" && Date.parse(match.kickoff) - nowMs > MIN_KICKOFF_MS;

const byKickoff = (a: Row, b: Row) => a.match.kickoff.localeCompare(b.match.kickoff);

/**
 * Filas de la página. Puesto 1 a N: entre las que siguen con valor, 1 es la que más probabilidad tiene de ganarse.
 * Las que ya perdieron el valor no llevan puesto y van al final. «time» ordena por hora las que siguen con valor.
 */
export function valorRows(matches: MatchReading[], nowMs: number, order: "rank" | "time"): Row[] {
  const out = matches.filter((match) => open(match, nowMs)).flatMap(matchRows);
  const ranked = out.filter((row) => row.now?.still !== false).sort((a, b) => b.pick.prob - a.pick.prob || byKickoff(a, b));
  const rank = new Map(ranked.map((row, index) => [row, index + 1]));
  const gone = out.filter((row) => row.now?.still === false);
  const live = order === "rank" ? ranked : [...ranked].sort(byKickoff);
  return [...live, ...gone].map((row) => ({ ...row, rank: rank.get(row) ?? null, total: ranked.length }));
}

/** Nombre de la selección («Local o empate», «Visita (empate no válido)»…), con los nombres en español si hay. */
export function rowLabel(row: Row): string {
  return pickLabel(row.pick.market, row.pick.outcomeIndex, row.match.homeEs || row.match.home, row.match.awayEs || row.match.away);
}

/** Cuántas casas se leyeron para el mercado de la selección. */
export function housesRead(row: Row): number | string {
  const { match, pick } = row;
  if (pick.market === "1x2") return match.bestOdds?.houses ?? "—";
  return (pick.market === "dc" ? match.double?.dc.length : match.double?.dnb.length) ?? "—";
}

/** Cuántas selecciones tiene el mismo partido en la página (si son varias, se juega solo una). */
export function sameMatchCount(rows: Row[], row: Row): number {
  return rows.filter((other) => other.match.id === row.match.id).length;
}

/** De dónde salió la cuota y cuándo se relee. */
export function readNote(row: Row): string {
  const cut = cutReadAt(row.match, row.pick);
  const source =
    row.source === "hora"
      ? `Encontrada en la búsqueda de cada hora (${String(row.foundAt ?? "").slice(11, 16)})`
      : `Cuota leída en el último corte${cut ? ` (${String(cut).slice(11, 16)})` : ""}`;
  return `${source}${row.now ? "; arriba, la lectura más reciente" : "; se relee cada hora"}. Verifica que siga igual en la casa.`;
}

/** Línea de la cuota vigente: «1,90 en Betplay · mínima 1,89. Sigue con valor.» */
export function nowText(now: Now): { title: string; body: string } {
  return {
    title: `Cuota vigente (${now.readAt.slice(11, 16)}):`,
    body: `${num(now.odds)} en ${houseName(now.house)} · mínima ${num(now.minOdds)}. ${now.still ? "Sigue con valor." : "Ya no tiene valor: no se apuesta."}`,
  };
}

/** Selección de «Mi apuesta» para revisar la fila (empate no válido no está en esa página). */
export function slipMarket(pick: Pick): SlipMarket | null {
  if (pick.market === "dnb") return null;
  return pick.market === "dc" ? SLIP_DC[pick.outcomeIndex] : SLIP[pick.outcomeIndex];
}

/** Borrador para «Mis apuestas» desde una fila (la cuota la escribe el usuario). */
export function draftOf(row: Row): BetDraft {
  const { match, pick } = row;
  return {
    date: match.kickoff.slice(0, 10),
    match: `${match.home} — ${match.away}`,
    market: MARKET_NAME[pick.market],
    selection: rowLabel(row),
    house: houseName(pick.house),
    odds: 0,
    combo: false,
    valor: { house: houseName(pick.house), minOdds: pick.minOdds, prob: pick.prob, matchId: match.id },
  };
}

interface ReviewRecords {
  pickResults?: Result;
  pickRuleV2?: { all?: Result; byMarket?: Records["byMarket"]; bySource?: Records["bySource"] };
  pickTiers?: { key: string; all: Result }[];
}

function ruleRecords(rule: ReviewRecords["pickRuleV2"]): RuleRecords {
  if (!rule) return { v2: null, byMarket: [], bySource: [] };
  return { v2: rule.all ?? null, byMarket: rule.byMarket ?? [], bySource: rule.bySource ?? [] };
}
type RuleRecords = { v2: Records["v2"]; byMarket: Records["byMarket"]; bySource: Records["bySource"] };

/** Mediciones de «Valor del día» que trae la revisión automática (review.json). */
export function recordsFrom(review: unknown): Records {
  const r = (review ?? {}) as ReviewRecords;
  return {
    all: r.pickResults ?? null,
    ...ruleRecords(r.pickRuleV2),
    alta: r.pickTiers?.find((tier) => tier.key === "alta")?.all ?? null,
  };
}

/** Textos de «¿Han ganado hasta ahora?». */
export function recordLines(records: Records): { v2: string; lines: string[]; before: string; all: string } {
  const { v2, all, alta } = records;
  const lines = records.byMarket.length
    ? [
        ...records.byMarket.map((item) => `${MARKET_NAME[item.market]}: ${item.results.settled} resueltas · ${money(item.results.roi)}`),
        ...records.bySource.map(
          (item) =>
            `${item.source === "hora" ? "Encontradas en la búsqueda de cada hora" : "Encontradas en el corte"}: ${item.results.settled} resueltas · ${money(item.results.roi)}`,
        ),
      ]
    : [];
  return {
    v2: v2 ? `${v2.settled} resueltas · resultado ${money(v2.roi)} · contra el cierre ${money(v2.evClose)}.` : "se mide desde el próximo corte.",
    lines,
    before: alta ? money(alta.roi) : "sin datos",
    all: all ? `${money(all.roi)}; contra el cierre ${money(all.evClose)}` : "sin datos",
  };
}

/** Hoja para PDF y Excel con las filas que se están mostrando. */
export function valorSheet(rows: Row[], v2: Result | null) {
  return {
    name: "Valor del día",
    headers: [
      "Puesto",
      "Inicio",
      "Competición",
      "Partido",
      "Mercado",
      "Selección",
      "Casa",
      "Cuota",
      "Cuota mínima",
      "Se gana",
      "Empate (se devuelve)",
      "Cuota justa",
      "Valor por $100",
      "Cuota vigente",
      "¿Sigue con valor?",
    ],
    rows: rows.map((row) => [
      row.rank ?? null,
      row.match.kickoff.slice(0, 16).replace("T", " "),
      row.match.competition,
      `${row.match.home} — ${row.match.away}`,
      MARKET_NAME[row.pick.market],
      rowLabel(row),
      houseName(row.pick.house),
      Number(row.pick.odds.toFixed(2)),
      Number(row.pick.minOdds.toFixed(2)),
      pct(row.pick.prob),
      row.pick.market === "dnb" ? pct(row.pick.pDraw) : null,
      Number(row.pick.fair.toFixed(2)),
      Number((row.pick.ev * 100).toFixed(1)),
      row.now ? `${num(row.now.odds)} en ${houseName(row.now.house)} (${row.now.readAt.slice(11, 16)})` : null,
      row.now ? (row.now.still ? "sí" : "no") : null,
    ]),
    note: `Reglas: ${MIN_PROB_LABEL} o más de probabilidad; solo en la casa indicada, a la cuota mínima o más; sola, nunca en combinada; una por partido. ${v2 ? `Regla actual: ${v2.verdict}. Resultado: ${money(v2.roi)}.` : ""}`,
  };
}
