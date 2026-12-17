import type { CuotaRow } from "./cuota-minima";
import { stat, type Stat } from "./review";

/* ---------------------------------------------------------------------------
 * Medición de «Las 6 del día» (página Cuota 1,20+, pedido de Jeffer el 17 dic 2026) → data/seis.json.
 * El primer corte del día con candidatos deja fija la lista (no se edita) y cada corte liquida con el marcador:
 * gana si el resultado apostado (el favorito) se cumple; empate o derrota del favorito pierden. Resultado por
 * apuesta de 1: cuota − 1 si gana, −1 si pierde. Lo escribe scripts/seis.mjs; la página lo muestra.
 * ------------------------------------------------------------------------- */

export interface SeisPick extends CuotaRow {
  rank: number;
  result: "gano" | "perdio" | null;
  score: string | null;
}

export interface SeisDay {
  savedAt: string;
  corte: string;
  picks: SeisPick[];
}

export interface SeisFile {
  rule: string;
  since: string;
  byDay: Record<string, SeisDay>;
}

export interface SeisResult {
  status: string;
  homeScore: number | null;
  awayScore: number | null;
}

export interface SeisSummary {
  days: number;
  picks: number;
  settled: number;
  won: number;
  /** Suma de probabilidades de las liquidadas. */
  expected: number;
  /** Resultado por apuesta de 1 (con rango del 95 %). */
  roi: Stat;
}

/** Deja fija la lista del día; si ya hay una, o no hay partidos, el archivo no cambia. */
export function freezeDay(file: SeisFile, day: string, rows: readonly CuotaRow[], savedAt: string, corte: string): SeisFile {
  if (file.byDay[day] || rows.length === 0) return file;
  const picks = rows.map((row, index) => ({ ...row, rank: index + 1, result: null, score: null }));
  return { ...file, byDay: { ...file.byDay, [day]: { savedAt, corte, picks } } };
}

function outcomeOf(pick: SeisPick, result: SeisResult | undefined): Pick<SeisPick, "result" | "score"> | null {
  if (!result || result.status !== "finalizado" || result.homeScore == null || result.awayScore == null) return null;
  const side = result.homeScore > result.awayScore ? "home" : result.homeScore < result.awayScore ? "away" : "draw";
  return { result: side === pick.pickKey ? "gano" : "perdio", score: `${result.homeScore}-${result.awayScore}` };
}

/** Liquida las pendientes que ya tienen marcador; las liquidadas no cambian. */
export function settlePicks(file: SeisFile, results: ReadonlyMap<string, SeisResult>): SeisFile {
  const byDay = Object.fromEntries(
    Object.entries(file.byDay).map(([day, entry]) => [
      day,
      { ...entry, picks: entry.picks.map((pick) => (pick.result ? pick : { ...pick, ...outcomeOf(pick, results.get(pick.id)) })) },
    ]),
  );
  return { ...file, byDay };
}

export function seisSummary(file: SeisFile): SeisSummary {
  const picks = Object.values(file.byDay).flatMap((entry) => entry.picks);
  const settled = picks.filter((pick) => pick.result);
  return {
    days: Object.keys(file.byDay).length,
    picks: picks.length,
    settled: settled.length,
    won: settled.filter((pick) => pick.result === "gano").length,
    expected: settled.reduce((sum, pick) => sum + pick.probability, 0),
    roi: stat(settled.map((pick) => (pick.result === "gano" ? pick.odds - 1 : -1))),
  };
}
