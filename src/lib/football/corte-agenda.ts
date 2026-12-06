/* ---------------------------------------------------------------------------
 * Paso «agenda» del corte (scripts/corte.mjs → main): con las páginas Lite de hoy, mañana, ayer y anteayer ya leídas,
 * decide qué partidos se agregan, qué estados y marcadores cambian y qué conflictos de marcador quedan registrados.
 * Cambia las filas de la agenda en su lugar (el archivo tiene ~30.000 filas) y devuelve los contadores del registro.
 *
 * Fila de la agenda: [id, inicio, competición, local, visita, estado, goles local, goles visita, …, fixtureId].
 * ------------------------------------------------------------------------- */

import { clockOf, finalScore, statusOf, type LiteRow } from "./lite";

export type AgendaRow = unknown[];

/** Conflicto de marcador: lo guardado no coincide con lo leído. Manda la página de resultados de ayer. */
export interface ScoreConflict {
  id: unknown;
  stored: [unknown, unknown];
  read: [number, number];
  source: string;
  applied: boolean;
}

export interface AgendaInput {
  matches: AgendaRow[];
  today: LiteRow[];
  tomorrow: LiteRow[];
  yesterday: LiteRow[];
  twoDays: LiteRow[];
  /** Conflictos del corte anterior (cut-coverage.json → scoreConflicts). */
  previousConflicts?: { id?: unknown; source?: string; applied?: boolean; read?: unknown }[] | null;
  todayName: string;
  tomorrowName: string;
  /**
   * Día desde el que un partido «por-jugar» más viejo queda «sin-resultado» (hace 2 días), o null si no se leyeron
   * las dos páginas de resultados (ayer y anteayer).
   */
  noResultBefore: string | null;
}

/** Prefijos de país en inglés en la agenda y en las filas leídas (la Lite a veces los escribe en español). */
export function renameCompetitions(matches: AgendaRow[], lists: LiteRow[][], canonical: (name: string) => string): number {
  let renamed = 0;
  for (const row of matches) {
    const name = canonical(row[2] as string);
    if (name === row[2]) continue;
    row[2] = name;
    renamed += 1;
  }
  for (const list of lists) for (const row of list) row.league = canonical(row.league);
  return renamed;
}

function setScore(stored: AgendaRow, score: readonly [unknown, unknown]) {
  stored[5] = "finalizado";
  stored[6] = score[0];
  stored[7] = score[1];
}

/** Lo que el paso va llevando: filas por id, conflictos y contadores del registro. */
interface AgendaState {
  matches: AgendaRow[];
  byId: Map<unknown, AgendaRow>;
  conflicts: ScoreConflict[];
  todayName: string;
  counts: { updatedToday: number; addedToday: number; addedTomorrow: number; updatedYesterday: number; recoveredTwoDays: number; markedNoResult: number };
}

/** Conflictos de cortes anteriores que no se aplicaron: manda la lectura de la página de resultados de ayer. */
function applyPreviousConflicts(state: AgendaState, previous: AgendaInput["previousConflicts"]) {
  for (const item of previous ?? []) {
    const stored = state.byId.get(item.id);
    if (!stored || item.source !== "ayer" || item.applied || !Array.isArray(item.read)) continue;
    setScore(stored, item.read as [unknown, unknown]);
  }
}

/**
 * Marcador final leído. Si lo guardado era otro marcador final, queda el conflicto; la página de resultados de ayer
 * es la versión cerrada y corrige, la de hoy pudo leerse con el partido aún vivo y no corrige.
 */
function setFinal(state: AgendaState, stored: AgendaRow, score: [number, number], source: string): boolean {
  if (stored[5] === "finalizado" && stored[6] != null && (stored[6] !== score[0] || stored[7] !== score[1])) {
    state.conflicts.push({ id: stored[0], stored: [stored[6], stored[7]], read: score, source, applied: source === "ayer" });
    if (source !== "ayer") return false;
  }
  setScore(stored, score);
  return true;
}

/** Un partido guardado con la página de hoy: marcador final o estado (sin marcador si no terminó). */
function refreshToday(state: AgendaState, stored: AgendaRow, row: LiteRow): boolean {
  const score = finalScore(row);
  if (score) return setFinal(state, stored, score, "hoy");
  // Sin marcador final, statusOf nunca da «finalizado» (antes se preguntaba igual; la condición siempre se cumplía).
  stored[5] = statusOf(row);
  stored[6] = null;
  stored[7] = null;
  return true;
}

/** Fila de hoy o de mañana: actualiza la guardada (solo con la página de hoy) o agrega la nueva si trae hora. */
function applyRow(state: AgendaState, row: LiteRow, day: string) {
  const stored = state.byId.get(row.id);
  if (stored) {
    if (day === state.todayName && refreshToday(state, stored, row)) state.counts.updatedToday += 1;
    return;
  }
  const clock = clockOf(row);
  if (!clock) return;
  const score = finalScore(row);
  const next = [row.id, `${day}T${clock}:00-05:00`, row.league, row.home, row.away, score ? "finalizado" : statusOf(row), score ? score[0] : null, score ? score[1] : null, null, null];
  state.matches.push(next);
  state.byId.set(row.id, next);
  if (day === state.todayName) state.counts.addedToday += 1;
  else state.counts.addedTomorrow += 1;
}

/** Resultados de ayer: marcador final de los guardados (corrige y deja el conflicto aplicado). */
function applyYesterday(state: AgendaState, rows: LiteRow[]) {
  for (const row of rows) {
    const score = finalScore(row);
    const stored = state.byId.get(row.id);
    if (score && stored && setFinal(state, stored, score, "ayer")) state.counts.updatedYesterday += 1;
  }
}

/** Anteayer: solo completa partidos que siguen sin resultado; no corrige marcadores ya guardados. */
function recoverTwoDays(state: AgendaState, rows: LiteRow[]) {
  for (const row of rows) {
    const score = finalScore(row);
    const stored = state.byId.get(row.id);
    if (!score || !stored || stored[5] === "finalizado") continue;
    setScore(stored, score);
    state.counts.recoveredTwoDays += 1;
  }
}

export function updateAgenda(input: AgendaInput) {
  const { matches } = input;
  const state: AgendaState = {
    matches,
    byId: new Map(matches.map((row) => [row[0], row])),
    conflicts: [],
    todayName: input.todayName,
    counts: { updatedToday: 0, addedToday: 0, addedTomorrow: 0, updatedYesterday: 0, recoveredTwoDays: 0, markedNoResult: 0 },
  };
  applyPreviousConflicts(state, input.previousConflicts);
  for (const row of input.today) applyRow(state, row, input.todayName);
  for (const row of input.tomorrow) applyRow(state, row, input.tomorrowName);
  applyYesterday(state, input.yesterday);
  recoverTwoDays(state, input.twoDays);
  state.counts.markedNoResult = markNoResult(matches, input.noResultBefore);
  clearUnfinishedScores(matches);
  return { byId: state.byId, conflicts: state.conflicts, ...state.counts };
}

/**
 * Sin resultado publicado: partidos de hace 3 días o más que siguen «por-jugar» después de que las páginas de
 * resultados de ayer y anteayer los tuvieron a su alcance (aplazados, suspendidos o sin dato en Flashscore). No se
 * inventa el resultado: quedan «sin-resultado», fuera de las listas y de la evaluación. Si una lectura posterior trae
 * el marcador, la recuperación de anteayer lo completa.
 */
function markNoResult(matches: AgendaRow[], before: string | null): number {
  if (before === null) return 0;
  let marked = 0;
  for (const row of matches) {
    if (row[5] !== "por-jugar" || !(String(row[1]).slice(0, 10) < before)) continue;
    row[5] = "sin-resultado";
    marked += 1;
  }
  return marked;
}

/** Solo un partido finalizado lleva marcador. */
function clearUnfinishedScores(matches: AgendaRow[]) {
  for (const row of matches) {
    if ((row[6] != null || row[7] != null) && row[5] !== "finalizado") {
      row[6] = null;
      row[7] = null;
    }
  }
}
