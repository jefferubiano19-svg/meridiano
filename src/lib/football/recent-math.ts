import { anyScore, awayWin, bothScore, drawn, homeWin, massWhere, overTwo, scoreCells, shown } from "./score-cells";
import type { ScoreCell, ThreeWay } from "./types";

export { dixonColes } from "./score-cells";

export interface RecentAnalysis {
  /** "A": Dixon-Coles de la liga. "B": tabla de la temporada más resultados nuevos. "C": goles recientes. */
  level?: "A" | "B" | "C";
  lambdaHome: number;
  lambdaAway: number;
  p1x2: ThreeWay;
  pOver25: number;
  pUnder25: number;
  pBttsYes: number;
  pBttsNo: number;
  mostLikely: ScoreCell;
  matrix: ScoreCell[];
  fairHome: number;
  fairDraw: number;
  fairAway: number;
}

/** Ancla fija. No se estima con estos partidos: estimarla ahí sería el sobreajuste. */
const PRIOR_GOALS = 1.25;
const PRIOR_MATCHES = 8;
const XI = Math.log(2) / 120;
const DAY_MS = 86_400_000;

export function shrinkRate(observed: number, games: number, prior = PRIOR_GOALS, strength = PRIOR_MATCHES): number {
  if (games <= 0) return prior;
  return (games * observed + strength * prior) / (games + strength);
}

/** Cuota justa de una probabilidad: inverso con tope 0,035–0,92, a dos decimales (1,09 a 28,57). */
export function fairPrice(p: number): number {
  const clamped = Math.min(0.92, Math.max(0.035, p));
  return Math.round((1 / clamped) * 100) / 100;
}

/** El primer marcador con la mayor probabilidad (en el orden de las celdas). */
function mostLikely(cells: ScoreCell[]): ScoreCell {
  let most: ScoreCell = { hg: 0, ag: 0, p: 0 };
  for (const cell of cells) if (cell.p > most.p) most = cell;
  return most;
}

/** Tarjeta (1X2, goles, ambos marcan, marcador) del marcador con rho −0,08, normalizado por su masa. */
function finish(lambdaHome: number, lambdaAway: number): RecentAnalysis | null {
  const cells = scoreCells(lambdaHome, lambdaAway);
  const mass = massWhere(cells, anyScore);
  if (mass <= 0) return null;
  const pHome = massWhere(cells, homeWin) / mass;
  const pDraw = massWhere(cells, drawn) / mass;
  const pAway = massWhere(cells, awayWin) / mass;
  const pOver25 = massWhere(cells, overTwo) / mass;
  const pBttsYes = massWhere(cells, bothScore) / mass;
  const most = mostLikely(cells);
  return {
    lambdaHome,
    lambdaAway,
    p1x2: { home: pHome, draw: pDraw, away: pAway },
    pOver25,
    pUnder25: 1 - pOver25,
    pBttsYes,
    pBttsNo: 1 - pBttsYes,
    mostLikely: { ...most, p: most.p / mass },
    matrix: cells.filter(shown).map((cell) => ({ ...cell, p: cell.p / mass })),
    fairHome: fairPrice(pHome),
    fairDraw: fairPrice(pDraw),
    fairAway: fairPrice(pAway),
  };
}

function ratesOf(
  games: { ts: number | null; goalsFor: number; goalsAgainst: number }[],
  kickoffMs: number,
  prior: number,
): { attack: number; defense: number } | null {
  let mass = 0;
  let gf = 0;
  let ga = 0;
  for (const game of games) {
    if (game.ts == null) continue;
    const ms = game.ts > 1e12 ? game.ts : game.ts * 1000;
    const days = (kickoffMs - ms) / DAY_MS;
    if (!(days >= 0)) continue;
    const weight = Math.exp(-XI * days);
    mass += weight;
    gf += weight * game.goalsFor;
    ga += weight * game.goalsAgainst;
  }
  // Sin partidos con fecha anterior al inicio la masa es 0 (cada peso es positivo).
  if (mass <= 0) return null;
  return {
    attack: shrinkRate(gf / mass, mass, prior, 8),
    defense: shrinkRate(ga / mass, mass, prior, 8),
  };
}

export interface LevelCOptions {
  neutral?: boolean;
  prior?: number | null;
  homeFactor?: number | null;
  awayFactor?: number | null;
}

/** Nivel C. La media es la de la liga si el feed tiene partidos previos. 1,25 y 1,10/0,91 solo sin esa media. */
export function analyzeLevelC(
  homeGames: { ts: number | null; goalsFor: number; goalsAgainst: number }[],
  awayGames: { ts: number | null; goalsFor: number; goalsAgainst: number }[],
  kickoffMs: number,
  options: LevelCOptions = {},
): RecentAnalysis | null {
  const prior = options.prior != null && options.prior > 0 ? options.prior : 1.25;
  const home = ratesOf(homeGames, kickoffMs, prior);
  const away = ratesOf(awayGames, kickoffMs, prior);
  if (!home || !away) return null;
  let lambdaHome = (home.attack + away.defense) / 2;
  let lambdaAway = (away.attack + home.defense) / 2;
  if (!options.neutral) {
    if (options.homeFactor != null && options.awayFactor != null) {
      lambdaHome *= options.homeFactor;
      lambdaAway *= options.awayFactor;
    } else {
      lambdaHome *= 1.1;
      lambdaAway *= 0.91;
    }
  }
  return finish(Math.min(4, Math.max(0.2, lambdaHome)), Math.min(4, Math.max(0.2, lambdaAway)));
}

/** Tarjeta completa (1X2, goles, marcador) a partir de dos goles esperados, con el mismo tope 0,20–4,00. */
export function fromLambdas(lambdaHome: number, lambdaAway: number): RecentAnalysis | null {
  return finish(Math.min(4, Math.max(0.2, lambdaHome)), Math.min(4, Math.max(0.2, lambdaAway)));
}

export function analyzeCounts(
  homeN: number,
  homeGf: number,
  homeGa: number,
  awayN: number,
  awayGf: number,
  awayGa: number,
): RecentAnalysis | null {
  if (homeN < 1 || awayN < 1) return null;
  const homeFor = shrinkRate(homeGf / homeN, homeN);
  const homeAgainst = shrinkRate(homeGa / homeN, homeN);
  const awayFor = shrinkRate(awayGf / awayN, awayN);
  const awayAgainst = shrinkRate(awayGa / awayN, awayN);
  let lambdaHome = ((homeFor + awayAgainst) / 2) * 1.1;
  let lambdaAway = ((awayFor + homeAgainst) / 2) * 0.91;
  lambdaHome = Math.min(4, Math.max(0.2, lambdaHome));
  lambdaAway = Math.min(4, Math.max(0.2, lambdaAway));
  return finish(lambdaHome, lambdaAway);
}
