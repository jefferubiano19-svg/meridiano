import { anyScore, awayWin, bothScore, drawn, homeWin, massWhere, overTwo, scoreCells, shown } from "./score-cells";
import type { ConfidenceLabel, ScoreCell, ThreeWay } from "./types";

export interface Adjustment {
  key: string;
  value: number;
  note: string;
}

export interface ValueCall {
  flag: "valor" | "revisar" | "sin-margen" | "sin-cuota";
  side: "home" | "draw" | "away" | null;
  gap: number | null;
}

export function clampLambda(value: number): number {
  return Math.min(4, Math.max(0.2, value));
}

type Miss = (h: number, a: number) => [number, number];

/** Diferencia (local, visita) entre la 1X2 del marcador con estos goles y la buscada. */
function missOf(target: ThreeWay, rho: number): Miss {
  return (h, a) => {
    const p = scoreboard(h, a, rho).p1x2;
    return [p.home - target.home, p.away - target.away];
  };
}

/** Newton con jacobiano numérico, desde 1,4 y 1,1, hasta 30 pasos, dentro de 0,20–4,00. */
function newton(err: Miss): [number, number] {
  let lh = 1.4;
  let la = 1.1;
  for (let step = 0; step < 30; step += 1) {
    const [e1, e2] = err(lh, la);
    if (Math.abs(e1) + Math.abs(e2) < 1e-6) break;
    const d = 1e-4;
    const [a1, a2] = err(lh + d, la);
    const [b1, b2] = err(lh, la + d);
    const j11 = (a1 - e1) / d;
    const j21 = (a2 - e2) / d;
    const j12 = (b1 - e1) / d;
    const j22 = (b2 - e2) / d;
    const det = j11 * j22 - j12 * j21;
    if (!Number.isFinite(det) || Math.abs(det) < 1e-12) break;
    lh = clampLambda(lh - (j22 * e1 - j12 * e2) / det);
    la = clampLambda(la - (-j21 * e1 + j11 * e2) / det);
  }
  return [lh, la];
}

interface Probe {
  h: number;
  a: number;
  e: number;
}

/** Rejilla de 0,05 en 0,20–4,00: el punto con menor error, empezando por `start`. */
function gridSearch(start: Probe, miss: (h: number, a: number) => number): Probe {
  let best = start;
  for (let h = 0.2; h <= 4.0001; h += 0.05) {
    for (let a = 0.2; a <= 4.0001; a += 0.05) {
      const e = miss(h, a);
      if (e < best.e) best = { h, a, e };
    }
  }
  return best;
}

const DIRECTIONS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Afinado por coordenadas: pasos de 0,025 a la mitad hasta 0,0005, mientras alguno mejore. */
function polish(start: Probe, miss: (h: number, a: number) => number): Probe {
  let best = start;
  for (let step = 0.025; step >= 0.0005; step /= 2) {
    let moved = true;
    while (moved) {
      moved = false;
      for (const [dh, da] of DIRECTIONS) {
        const h = clampLambda(best.h + dh * step);
        const a = clampLambda(best.a + da * step);
        const e = miss(h, a);
        if (e < best.e) {
          best = { h, a, e };
          moved = true;
        }
      }
    }
  }
  return best;
}

/**
 * Goles esperados (local, visita) que reproducen una probabilidad 1X2 dada con el mismo marcador de
 * Poisson y rho. Sirve para sacar goles y ambos marcan de un partido que solo tiene mercado.
 */
export function lambdasFor(target: ThreeWay, rho = -0.08): [number, number] {
  const err = missOf(target, rho);
  const [lh, la] = newton(err);
  // Newton a veces no converge con favoritos muy marcados (p. ej. 90 % de visita) y termina en 4,0 y 4,0:
  // entonces se busca en rejilla y se afina (revisión del 28 oct 2026).
  const miss = (h: number, a: number) => {
    const [e1, e2] = err(h, a);
    return Math.abs(e1) + Math.abs(e2);
  };
  const start = { h: lh, a: la, e: miss(lh, la) };
  if (!(start.e > 0.005)) return [lh, la];
  const best = polish(gridSearch(start, miss), miss);
  return [best.h, best.a];
}

/** 1X2 que suma 1 (si el redondeo la deja a más de 1e-9 de 1, se reparte otra vez). */
function summedToOne(p1x2: ThreeWay): ThreeWay {
  const total = p1x2.home + p1x2.draw + p1x2.away;
  if (Math.abs(total - 1) <= 1e-9) return p1x2;
  return { home: p1x2.home / total, draw: p1x2.draw / total, away: p1x2.away / total };
}

/** Marcador de 0-0 a 10-10 normalizado; la matriz que se muestra va de 0-0 a 6-6. */
export function scoreboard(lambdaHome: number, lambdaAway: number, rho = -0.08): {
  p1x2: ThreeWay;
  pOver25: number;
  pBttsYes: number;
  matrix: ScoreCell[];
  topScores: ScoreCell[];
} {
  const cells = scoreCells(lambdaHome, lambdaAway, rho);
  const mass = massWhere(cells, anyScore);
  const norm = mass > 0 ? mass : 1;
  const ready = cells.map((cell) => ({ ...cell, p: cell.p / norm }));
  return {
    p1x2: summedToOne({ home: massWhere(cells, homeWin) / norm, draw: massWhere(cells, drawn) / norm, away: massWhere(cells, awayWin) / norm }),
    pOver25: massWhere(cells, overTwo) / norm,
    pBttsYes: massWhere(cells, bothScore) / norm,
    matrix: ready.filter(shown),
    topScores: [...ready].sort((a, b) => b.p - a.p).slice(0, 3),
  };
}

/**
 * Probabilidad de que el no favorito (el de menor probabilidad de ganar entre local y visita) marque al menos un gol,
 * con los goles esperados que reproducen la probabilidad 1X2 publicada (mismo marcador de Poisson con rho).
 */
export function rivalScores(published: ThreeWay): { side: "home" | "away"; p: number } | null {
  const side = published.home < published.away ? "home" : "away";
  const [lh, la] = lambdasFor(published);
  const board = scoreboard(lh, la);
  // Si ni la rejilla reproduce la 1X2 publicada (diferencia mayor a 1 punto), no se muestra.
  if (Math.abs(board.p1x2.home - published.home) + Math.abs(board.p1x2.away - published.away) > 0.01) return null;
  const goals = (cell: ScoreCell) => (side === "home" ? cell.hg : cell.ag);
  const mass = massWhere(board.matrix, anyScore);
  const hit = massWhere(board.matrix, (cell) => goals(cell) >= 1);
  // Los goles quedan en 0,20-4,00: el 0-0 tiene probabilidad positiva y la masa nunca es 0.
  return { side, p: hit / mass };
}

/** Probabilidad de Shin de un resultado con cuota implícita q, suma de implícitas `sum` y fracción de informados z. */
function shinProb(q: number, z: number, sum: number): number {
  const inner = z * z + (4 * (1 - z) * q * q) / sum;
  return (Math.sqrt(Math.max(0, inner)) - z) / (2 * (1 - z));
}

/** z de Shin por bisección: la que hace que las tres probabilidades sumen 1. */
function shinZ(raw: number[], sum: number): number {
  let lo = 0;
  let hi = 0.4;
  for (let i = 0; i < 40; i += 1) {
    const z = (lo + hi) / 2;
    const total = raw.reduce((acc, q) => acc + shinProb(q, z, sum), 0);
    if (total > 1) lo = z;
    else hi = z;
  }
  return (lo + hi) / 2;
}

/** Probabilidad sin margen por Shin. Null si alguna cuota no pasa de 1 o el margen no está entre 0 y 15 %. */
export function shin(home: number, draw: number, away: number): ThreeWay | null {
  if (!(home > 1) || !(draw > 1) || !(away > 1)) return null;
  const raw = [1 / home, 1 / draw, 1 / away];
  const sum = raw[0] + raw[1] + raw[2];
  const margin = sum - 1;
  if (margin < 0 || margin > 0.15) return null;
  const z = shinZ(raw, sum);
  // Cada probabilidad es positiva por construcción (q > 0 ⇒ √(z² + algo positivo) > z): no hace falta revisar.
  const probs = raw.map((q) => shinProb(q, z, sum));
  const mass = probs[0] + probs[1] + probs[2];
  return { home: probs[0] / mass, draw: probs[1] / mass, away: probs[2] / mass };
}

export function valueCall(model: ThreeWay, market: ThreeWay | null, _label: ConfidenceLabel): ValueCall {
  if (!market) return { flag: "sin-cuota", side: null, gap: null };
  const sides = (["home", "draw", "away"] as const).map((side) => ({
    side,
    gap: model[side] - market[side],
  }));
  sides.sort((a, b) => b.gap - a.gap);
  const best = sides[0];
  if (best.gap > 0.1) return { flag: "revisar", side: best.side, gap: best.gap };
  return { flag: "sin-margen", side: best.side, gap: best.gap };
}

export interface ConfidenceInput {
  useXg: boolean;
  sample: number;
  recentHome: number;
  recentAway: number;
  lineupHome: boolean;
  lineupAway: boolean;
  hasOdds: boolean;
  seasonUsable: boolean;
}

/** Los cuatro datos de la sección 7, en orden: [se cumple, texto si sí, texto si no]. */
const CONFIDENCE_CHECKS: [(input: ConfidenceInput) => boolean, string, string][] = [
  [(input) => input.useXg && input.seasonUsable, "hay xG de temporada de los dos", "sin xG de temporada de los dos"],
  [
    (input) => (input.recentHome >= 8 && input.recentAway >= 8) || input.sample >= 8,
    "hay al menos ocho partidos previos",
    "la muestra reciente no llega a ocho",
  ],
  [(input) => input.lineupHome && input.lineupAway, "hay once titulares publicados", "no hay alineación confirmada de los dos"],
  [(input) => input.hasOdds, "hay cuota 1X2", "no hay cuota 1X2"],
];

const CONFIDENCE_SCORE: Record<ConfidenceLabel, number> = { alta: 74, media: 60, baja: 40 };

/** Alta con los cuatro, media con dos o tres, baja con uno o ninguno o con menos de seis partidos. */
function confidenceLabel(met: number, thin: boolean): ConfidenceLabel {
  if (thin || met < 2) return "baja";
  return met >= 4 ? "alta" : "media";
}

export function confidenceFrom(input: ConfidenceInput): { label: ConfidenceLabel; score: number; reason: string } {
  const results = CONFIDENCE_CHECKS.map(([check, yes, no]) => {
    const met = check(input);
    return { met, text: met ? yes : no };
  });
  const met = results.filter((item) => item.met).length;
  const label = confidenceLabel(met, input.sample < 6 && input.recentHome < 6);
  return { label, score: CONFIDENCE_SCORE[label], reason: results.map((item) => item.text).join(". ") };
}

export function bounded(base: number, factor: number): { next: number; applied: number } {
  const capped = Math.min(1.15, Math.max(0.85, factor));
  return { next: base * capped, applied: capped };
}
