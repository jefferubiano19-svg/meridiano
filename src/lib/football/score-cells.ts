/* ---------------------------------------------------------------------------
 * Celdas del marcador (0-0 a 10-10): Poisson independiente por equipo con la corrección
 * de Dixon-Coles para los marcadores bajos. Lo usan el marcador del motor (engine.ts) y el
 * de los niveles B y C (recent-math.ts); cada uno normaliza a su manera, como siempre.
 * ------------------------------------------------------------------------- */
import type { ScoreCell } from "./types";

export const MAX_GOALS = 10;
const RHO = -0.08;

export function poisson(k: number, lambda: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let term = Math.exp(-lambda);
  for (let i = 1; i <= k; i += 1) term *= lambda / i;
  return term;
}

/** Corrección fija de marcadores bajos. Rho no se ajusta a la muestra. */
export function dixonColes(hg: number, ag: number, lambdaHome: number, lambdaAway: number, rho = RHO): number {
  if (hg === 0 && ag === 0) return Math.max(0, 1 - lambdaHome * lambdaAway * rho);
  if (hg === 1 && ag === 0) return Math.max(0, 1 + lambdaAway * rho);
  if (hg === 0 && ag === 1) return Math.max(0, 1 + lambdaHome * rho);
  if (hg === 1 && ag === 1) return Math.max(0, 1 - rho);
  return 1;
}

/** Celdas 0-0 a 10-10 sin normalizar, local por filas: Poisson × Poisson × corrección de Dixon-Coles. */
export function scoreCells(lambdaHome: number, lambdaAway: number, rho = RHO): ScoreCell[] {
  const cells: ScoreCell[] = [];
  for (let hg = 0; hg <= MAX_GOALS; hg += 1) {
    for (let ag = 0; ag <= MAX_GOALS; ag += 1) {
      cells.push({ hg, ag, p: poisson(hg, lambdaHome) * poisson(ag, lambdaAway) * dixonColes(hg, ag, lambdaHome, lambdaAway, rho) });
    }
  }
  return cells;
}

/** Suma, en el orden de las celdas, de las que cumplen la condición. */
export function massWhere(cells: ScoreCell[], keep: (cell: ScoreCell) => boolean): number {
  let total = 0;
  for (const cell of cells) if (keep(cell)) total += cell.p;
  return total;
}

export const anyScore = () => true;
export const homeWin = (cell: ScoreCell) => cell.hg > cell.ag;
export const drawn = (cell: ScoreCell) => cell.hg === cell.ag;
export const awayWin = (cell: ScoreCell) => cell.hg < cell.ag;
export const overTwo = (cell: ScoreCell) => cell.hg + cell.ag >= 3;
export const bothScore = (cell: ScoreCell) => cell.hg > 0 && cell.ag > 0;
/** Celdas que se muestran: 0-0 a 6-6. */
export const shown = (cell: ScoreCell) => cell.hg <= 6 && cell.ag <= 6;
