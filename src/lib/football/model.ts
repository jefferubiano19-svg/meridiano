import { AGENDA } from "./agenda";
import { FIXTURES } from "./fixtures";
import { nationModel } from "./nations";
import strengthFile from "../../../data/market-strength.json";
import { getTeam, teamsInLeague, DATA_FETCHED_AT } from "./teams";
import contextFile from "../../../data/match-context.json";
import { findBook, BOOK_FETCHED_AT, type BookQuote } from "./books";
import { dixonLambda } from "./dixon";
import { confidenceFrom, devig, scoreboard, shin, valueCall, type Adjustment } from "./engine";
import { expectedGoals, thinSample, xgRates, type GoalsInput, type Prematch } from "./fixture-goals";
import type { Fixture, MarketKey, MarketOdds, MarketQuote, MatchAnalysis, Team, ThreeWay } from "./types";

interface StrengthRates {
  homeFor: number;
  homeAgainst: number;
  awayFor: number;
  awayAgainst: number;
}

const marketStrength = strengthFile as { leagues: Record<string, Record<string, StrengthRates>> };

function marketGoals(leagueId: string, homeName: string, awayName: string) {
  const league = marketStrength.leagues[leagueId];
  const home = league?.[homeName];
  const away = league?.[awayName];
  if (!home || !away) return null;
  return {
    home: (home.homeFor + away.awayAgainst) / 2,
    away: (away.awayFor + home.homeAgainst) / 2,
  };
}

const CONTEXT = (contextFile as { byFixture: Record<string, Prematch> }).byFixture;

/** Selecciones y Champions: entra el ajuste acotado por Elo y lo dice la razón del Elo. */
const ELO_TILT_LEAGUES = new Set(["selecciones", "ucl"]);

function toOdds(p: number): number {
  const clamped = Math.min(0.92, Math.max(0.035, p));
  return Math.round((1 / clamped) * 100) / 100;
}

export function fairFrom(p1x2: ThreeWay, pOver25: number, pBttsYes: number): MarketOdds {
  const settled = Math.max(0.08, p1x2.home + p1x2.away);
  return {
    home: toOdds(p1x2.home),
    draw: toOdds(p1x2.draw),
    away: toOdds(p1x2.away),
    over25: toOdds(pOver25),
    under25: toOdds(1 - pOver25),
    bttsYes: toOdds(pBttsYes),
    bttsNo: toOdds(1 - pBttsYes),
    dc1x: toOdds(p1x2.home + p1x2.draw),
    dc12: toOdds(p1x2.home + p1x2.away),
    dcx2: toOdds(p1x2.draw + p1x2.away),
    dnbHome: toOdds(p1x2.home / settled),
    dnbAway: toOdds(p1x2.away / settled),
  };
}

type QuoteSource = (book: BookQuote | null, market: MarketQuote | null) => number | null | undefined;

const lineOf = (market: MarketQuote | null, side: "over" | "under") => (market?.line === 2.5 ? market[side] : null);

/**
 * De dónde sale cada cuota publicada, en el orden de la ficha. La casa de book-odds.json manda; si no la trae,
 * la de ESPN (fixture.market). 1X2 y goles con `??` (una cuota 0 de la casa no cede); ambos marcan y córners con `||`.
 */
const QUOTE_SOURCES: [MarketKey, QuoteSource][] = [
  ["home", (book, market) => book?.homeOdd ?? market?.home],
  ["draw", (book, market) => book?.drawOdd ?? market?.draw],
  ["away", (book, market) => book?.awayOdd ?? market?.away],
  ["over25", (book, market) => book?.over25 ?? lineOf(market, "over")],
  ["under25", (book, market) => book?.under25 ?? lineOf(market, "under")],
  ["bttsYes", (book, market) => book?.bttsYes || market?.bttsYes],
  ["bttsNo", (book, market) => book?.bttsNo || market?.bttsNo],
  ["dc1x", (_, market) => market?.dc1x],
  ["dc12", (_, market) => market?.dc12],
  ["dcx2", (_, market) => market?.dcx2],
  ["dnbHome", (_, market) => market?.dnbHome],
  ["dnbAway", (_, market) => market?.dnbAway],
  ["cornersOver", (book, market) => book?.cornersOver || market?.cornersOver],
  ["cornersUnder", (book, market) => book?.cornersUnder || market?.cornersUnder],
];

export function quotedFrom(
  book: BookQuote | null,
  market: MarketQuote | null,
): { provider: string | null; quoted: Partial<Record<MarketKey, number>> } {
  const quoted: Partial<Record<MarketKey, number>> = {};
  for (const [key, source] of QUOTE_SOURCES) {
    const odds = source(book, market);
    if (odds) quoted[key] = odds;
  }
  return { provider: book?.provider ?? market?.provider ?? null, quoted };
}

function fmt(n: number): string {
  return n.toFixed(2);
}

function rate(total: number | null, played: number | null): number | null {
  if (total == null || !played) return null;
  return total / played;
}

function poissonAtLeast(kMin: number, lambda: number): number {
  let term = Math.exp(-lambda);
  let acc = 0;
  for (let k = 0; k <= 28; k += 1) {
    if (k >= kMin) acc += term;
    term *= lambda / (k + 1);
  }
  return Math.min(0.97, Math.max(0.03, acc));
}

/** Equipos de la liga que ya jugaron: dan la media de goles y la ventaja de local. */
export function leaguePool(teams: Team[]): Team[] {
  return teams.filter((team) => team.gp > 0);
}

/** Goles por equipo y partido en la liga; 1,25 si nadie jugó. */
export function leagueAverage(pool: Team[]): number {
  const gp = pool.reduce((sum, team) => sum + team.gp, 0);
  const gf = pool.reduce((sum, team) => sum + team.gf, 0);
  return gp > 0 ? gf / gp : 1.25;
}

/** El partido es posterior a la tabla de temporada: si no, la tabla podría incluirlo. */
function afterSeasonTable(kickoff: string): boolean {
  const kickoffMs = Date.parse(kickoff);
  return Number.isFinite(kickoffMs) && kickoffMs >= Date.parse(DATA_FETCHED_AT);
}

function nationOf(fixture: Fixture) {
  const linked = AGENDA.find((match) => match.fixtureId === fixture.id);
  return linked ? nationModel(linked.home, linked.away, linked.competition) : null;
}

function goalsInput(fixture: Fixture, home: Team, away: Team): GoalsInput {
  const pool = leaguePool(teamsInLeague(home.leagueId));
  const xg = xgRates(home, away);
  const levelA = dixonLambda(home.name, away.name, home.leagueId);
  return {
    home,
    away,
    pool,
    avg: leagueAverage(pool),
    xg,
    seasonUsable: afterSeasonTable(fixture.kickoff),
    neutral: /neutral/i.test(`${fixture.venue} ${fixture.note ?? ""}`),
    thin: thinSample(home, away, xg),
    ctx: CONTEXT[fixture.id],
    eloTilt: ELO_TILT_LEAGUES.has(fixture.leagueId),
    levelA,
    implied: levelA ? marketGoals(levelA.leagueId, home.name, away.name) : null,
    nation: nationOf(fixture),
  };
}

interface Corners {
  cornerHome: number | null;
  cornerAway: number | null;
  pCornersOver: number | null;
  cornersLine: number;
}

/**
 * Córners: Poisson con la suma de córners por partido de los dos, a la línea que publicó la casa
 * (la de book-odds.json; si no la trae, la de ESPN). Sin línea, cornersLine es 0 y no hay probabilidad.
 */
export function cornersOf(home: Team, away: Team, book: BookQuote | null, market: MarketQuote | null): Corners {
  const publishedLine = book?.cornersLine ?? market?.cornersLine;
  const cornerHome = rate(home.corners, home.cornersPlayed);
  const cornerAway = rate(away.corners, away.cornersPlayed);
  const hasLine = typeof publishedLine === "number" && publishedLine > 0;
  const cornersLine = hasLine ? publishedLine : 0;
  const pCornersOver =
    hasLine && cornerHome != null && cornerAway != null
      ? poissonAtLeast(Math.floor(cornersLine) + 1, cornerHome + cornerAway)
      : null;
  return { cornerHome, cornerAway, pCornersOver, cornersLine };
}

/** Expectativa de victoria del local por Elo, sin modelar el empate. */
export function eloWin(home: Team, away: Team): number | null {
  return home.elo != null && away.elo != null ? 1 / (1 + 10 ** (-(home.elo - away.elo) / 400)) : null;
}

function seasonReason(input: GoalsInput): string {
  const { home, away, avg, xg } = input;
  if (xg) {
    return `Goles esperados con el xG de FotMob, contraídos hacia la media de la liga (${fmt(avg)}) con 6 partidos de peso: ${home.short} ${fmt(xg.homeXg)} a favor y ${fmt(xg.homeXga)} en contra (${home.xgPlayed} PJ); ${away.short} ${fmt(xg.awayXg)} y ${fmt(xg.awayXga)} (${away.xgPlayed} PJ). La forma no se vuelve a multiplicar: esos partidos ya están en la tasa.`;
  }
  return `Sin xG de FotMob para los dos. Goles de ESPN contraídos hacia la media de la liga (${fmt(avg)}): ${home.short} ${home.gf} GF en ${home.gp} PJ, ${away.short} ${away.gf} GF en ${away.gp} PJ. Una racha corta no manda sola.`;
}

export function cornersReason(home: Team, away: Team, corners: Corners): string {
  if (corners.cornerHome == null || corners.cornerAway == null) {
    return "FotMob no publicó córners para los dos equipos. Ese mercado queda en blanco.";
  }
  return `Córners a favor en FotMob: ${home.short} ${fmt(corners.cornerHome)} por partido, ${away.short} ${fmt(corners.cornerAway)}.`;
}

function eloReason(input: GoalsInput, eloHomeWin: number | null): string {
  const { home, away } = input;
  if (eloHomeWin == null) {
    return "No hay Elo de clubes: ClubElo respondió 502 el 3 oct 2026 y BeSoccer bloqueó las fichas. No se inventa un Elo.";
  }
  const use = input.eloTilt ? " En copa o selección entra un ajuste acotado." : " No entra en el 1X2 de liga.";
  return `Elo de eloratings.net: ${home.short} ${home.elo}, ${away.short} ${away.elo}. La expectativa de victoria del local, sin modelar el empate, es ${fmt(eloHomeWin * 100)}%.${use}`;
}

function quoteReason(provider: string | null): string {
  if (provider === "Wplay") {
    return `Cuotas de Wplay.co leídas del cupón público (${BOOK_FETCHED_AT}). Betano no entregó el cupón. BetPlay y Rushbet abrieron, pero el precio no viene en el HTML. No es una recomendación.`;
  }
  if (provider) {
    return `Cuotas 1X2 de ${provider}, vía ESPN. Wplay no listaba este partido en el tablero leído. No son una recomendación.`;
  }
  return "Ni Wplay ni ESPN publicaron cuota para este partido. La cuota justa es solo el inverso de la probabilidad.";
}

export function inputsNote(input: GoalsInput): string {
  const { home, away } = input;
  if (input.xg) {
    return `xG y córners: FotMob. Marcador y tabla: ESPN. Goles previos: ficha del corte, solo anteriores al inicio. ${home.eloSource ?? away.eloSource ?? "Elo de clubes no publicado en este corte."}`;
  }
  return `Marcador y tabla: ESPN. Goles previos: ficha del corte, solo anteriores al inicio. ${home.statsSource ?? "Sin xG de FotMob."}`;
}

/** Cuota 1X2 completa (los tres lados) o null. */
export function threeWayQuote(quoted: Partial<Record<MarketKey, number>>): [number, number, number] | null {
  if (quoted.home == null || quoted.draw == null || quoted.away == null) return null;
  return [quoted.home, quoted.draw, quoted.away];
}

/** Sin contexto prepartido: ningún partido reciente ni alineación. */
const NO_PREMATCH = { homeN: 0, awayN: 0, lineupHome: false, lineupAway: false };

/** Partidos de temporada que cuentan para la muestra: los que tienen xG, o todos si no hay xG. */
export const sampleGames = (team: Team) => team.xgPlayed || team.gp;

function confidenceOf(input: GoalsInput, hasOdds: boolean) {
  const ctx = input.ctx ?? NO_PREMATCH;
  return confidenceFrom({
    useXg: input.xg != null,
    sample: Math.min(sampleGames(input.home), sampleGames(input.away)),
    recentHome: ctx.homeN,
    recentAway: ctx.awayN,
    lineupHome: ctx.lineupHome,
    lineupAway: ctx.lineupAway,
    hasOdds,
    seasonUsable: input.seasonUsable,
  });
}

function fixtureReasons(
  fixture: Fixture,
  input: GoalsInput,
  parts: { corners: Corners; eloHomeWin: number | null; adjustments: Adjustment[]; confidence: string; flag: string; provider: string | null },
): string[] {
  const reasons = [seasonReason(input), cornersReason(input.home, input.away, parts.corners), eloReason(input, parts.eloHomeWin)];
  reasons.push(...parts.adjustments.map((item) => item.note));
  if (/vuelta|eliminatoria/i.test(`${fixture.round} ${fixture.note ?? ""}`)) {
    reasons.push("No hay marcador global publicado. No se calcula la probabilidad de clasificar.");
  }
  reasons.push(parts.confidence);
  if (parts.flag === "revisar") {
    reasons.push("Revisar: el modelo y la cuota sin margen difieren más de 10 puntos. No es valor.");
  }
  reasons.push(quoteReason(parts.provider));
  return reasons;
}

export function analyzeFixture(fixture: Fixture): MatchAnalysis {
  const home = getTeam(fixture.homeId);
  const away = getTeam(fixture.awayId);
  const input = goalsInput(fixture, home, away);
  const goals = expectedGoals(input);
  const board = scoreboard(goals.lambdaHome, goals.lambdaAway, goals.rho);
  const { p1x2, pOver25, pBttsYes } = board;
  const book = findBook(home.name, away.name);
  const corners = cornersOf(home, away, book, fixture.market);
  const eloHomeWin = eloWin(home, away);
  const { provider, quoted } = quotedFrom(book, fixture.market);
  const odds = threeWayQuote(quoted);
  const confidenceBits = confidenceOf(input, odds != null);
  const marketFair = odds ? shin(...odds) ?? devig(...odds) : null;
  const call = valueCall(p1x2, marketFair, confidenceBits.label);
  const reasons = fixtureReasons(fixture, input, {
    corners,
    eloHomeWin,
    adjustments: goals.adjustments,
    confidence: confidenceBits.reason,
    flag: call.flag,
    provider,
  });

  return {
    fixtureId: fixture.id,
    lambdaHome: Number(goals.lambdaHome.toFixed(2)),
    lambdaAway: Number(goals.lambdaAway.toFixed(2)),
    p1x2,
    pOver25,
    pUnder25: 1 - pOver25,
    pBttsYes,
    pBttsNo: 1 - pBttsYes,
    pDc1x: p1x2.home + p1x2.draw,
    pDc12: p1x2.home + p1x2.away,
    pDcX2: p1x2.draw + p1x2.away,
    fair: fairFrom(p1x2, pOver25, pBttsYes),
    quoted,
    quoteProvider: provider,
    confidence: confidenceBits.score,
    confidenceLabel: confidenceBits.label,
    matrix: board.matrix,
    // El marcador tiene 121 celdas: siempre hay tres más probables.
    mostLikelyScore: board.topScores[0],
    reasons,
    inputs: inputsNote(input),
    cornerHome: corners.cornerHome,
    cornerAway: corners.cornerAway,
    pCornersOver: corners.pCornersOver,
    pCornersUnder: corners.pCornersOver == null ? null : 1 - corners.pCornersOver,
    cornersLine: corners.cornersLine,
    eloHome: home.elo,
    eloAway: away.elo,
    eloHomeWin,
    topScores: board.topScores,
    adjustments: goals.adjustments,
    marketFair,
    valueFlag: call.flag,
    valueSide: call.side,
    valueGap: call.gap,
    confidenceReason: confidenceBits.reason,
    pQualify: null,
    level: goals.level,
  };
}

const ANALYSIS_CACHE = new Map<string, MatchAnalysis>();

export function getAnalysis(fixture: Fixture): MatchAnalysis {
  const cached = ANALYSIS_CACHE.get(fixture.id);
  if (cached) return cached;
  const analysis = analyzeFixture(fixture);
  ANALYSIS_CACHE.set(fixture.id, analysis);
  return analysis;
}

const IMPORTANCE: Record<string, number> = {
  selecciones: 0,
  ucl: 1,
  epl: 2,
  laliga: 2,
  seriea: 2,
  bundesliga: 2,
  ligue1: 2,
  colombia: 3,
  argentina: 3,
  brasileirao: 3,
  ligamx: 4,
  eredivisie: 4,
  portugal: 4,
  mls: 4,
};

export const ANALYSIS_FAILURES: { fixtureId: string; message: string }[] = [];

export function allAnalyses(): { fixture: Fixture; analysis: MatchAnalysis }[] {
  const ranked = [...FIXTURES].sort(
    (a, b) => (IMPORTANCE[a.leagueId] ?? 5) - (IMPORTANCE[b.leagueId] ?? 5) || a.kickoff.localeCompare(b.kickoff),
  );
  const ready: { fixture: Fixture; analysis: MatchAnalysis }[] = [];
  for (let index = 0; index < ranked.length; index += 10) {
    for (const fixture of ranked.slice(index, index + 10)) {
      try {
        ready.push({ fixture, analysis: getAnalysis(fixture) });
      } catch (error) {
        ANALYSIS_FAILURES.push({
          fixtureId: fixture.id,
          message: error instanceof Error ? error.message : "fallo sin mensaje",
        });
      }
    }
  }
  return ready;
}

export function expectedValue(probability: number, decimalOdds: number): number {
  if (decimalOdds <= 1) return -1;
  return probability * decimalOdds - 1;
}

export function bestOneXTwoValue(analysis: MatchAnalysis): {
  key: "home" | "draw" | "away";
  ev: number;
  odds: number;
  p: number;
} | null {
  const sides = [
    { key: "home" as const, p: analysis.p1x2.home, odds: analysis.quoted.home },
    { key: "draw" as const, p: analysis.p1x2.draw, odds: analysis.quoted.draw },
    { key: "away" as const, p: analysis.p1x2.away, odds: analysis.quoted.away },
  ].filter((side): side is { key: "home" | "draw" | "away"; p: number; odds: number } =>
    typeof side.odds === "number",
  );
  if (sides.length === 0) return null;
  return sides
    .map((side) => ({ ...side, ev: expectedValue(side.p, side.odds) }))
    .sort((a, b) => b.ev - a.ev)[0];
}

export function rateLine(team: Team, side: "home" | "away"): string {
  const split = side === "home" ? team.home : team.away;
  if (split.gp <= 0) return "sin partidos";
  return `${(split.gf / split.gp).toFixed(2)} GF / ${(split.ga / split.gp).toFixed(2)} GC · ${split.gp} PJ`;
}
