/* ---------------------------------------------------------------------------
 * Pasos de cuotas del corte (scripts/corte.mjs → main): cuotas de Wplay de la Lite, qué partidos se leen para el
 * consenso y para los mercados dobles, y cómo se actualiza data/wplay-odds.json. Funciones puras.
 * ------------------------------------------------------------------------- */

import { isColombian } from "./mercados";
import { clockOf, liteMargin, type LiteRow } from "./lite";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
/** Partidos por corte a los que se les lee la pestaña Cuotas para el consenso. */
export const ODDS_CAP = 450;
/** Mercados dobles: hasta 120 partidos con 3+ casas que empiezan entre 30 min y 30 h. */
export const DOUBLE_CAP = 120;

/** Formatos que el motor no modela: fuera de predicciones y de cuotas. */
const INCOMPATIBLE = /kings league|futsal|fútbol sala|futbol sala|beach soccer|fútbol playa|futbol playa|fútbol 7|futbol 7/i;
const YOUTH = /sub[-\s]?\d+|\bu1[7-9]\b|\bu2[0-3]\b|juvenil|reservas?/i;

/** ¿Es fútbol de adultos que el motor modela? */
export function playable(row: LiteRow): boolean {
  return !INCOMPATIBLE.test(row.league) && !YOUTH.test(`${row.league} ${row.home} ${row.away}`);
}

/** ¿Margen creíble (0 a 15 %)? */
const saneMargin = (odds: readonly number[]) => {
  const margin = liteMargin(odds);
  return margin >= 0 && margin <= 0.15;
};

/** Cuotas 1X2 de Wplay de la Lite de hoy: solo partidos por empezar con margen creíble. */
export function keptLiteOdds(rows: LiteRow[]): { kept: Record<string, number[]>; discarded: number } {
  const kept: Record<string, number[]> = {};
  let discarded = 0;
  for (const row of rows) {
    if (!row.odds) continue;
    if (row.klass === "sched" && saneMargin(row.odds)) kept[row.id] = row.odds;
    else discarded += 1;
  }
  return { kept, discarded };
}

export interface OddsTarget {
  id: string;
  home: string;
  away: string;
  kickoff: string;
  /** Liga fuerte: 1X2, goles y ambos marcan; el resto solo 1X2. */
  full: boolean;
}

export interface TargetsInput {
  today: LiteRow[];
  /** Cuotas de mañana en la Lite (partidos que una casa ya ofrece). */
  tomorrowOdds: LiteRow[];
  todayName: string;
  tomorrowName: string;
  /** Competición guardada en la agenda por id (manda sobre la de la Lite). */
  competitionOf: (id: string) => string | undefined;
  /** Cuotas de Wplay de hoy que pasaron el filtro. */
  keptOdds: Record<string, number[]>;
  /** Liga fuerte: Nivel A, los dos equipos en la tabla o competición grande. */
  isStrong: (competition: string, home: string, away: string) => unknown;
  now: number;
}

type Ranked = OddsTarget & { rank: number };

/** Hora de inicio de un partido de hoy por jugar, que el motor modela y que empieza en más de 10 min; si no, null. */
function openToday(row: LiteRow, input: TargetsInput): string | null {
  if (row.klass !== "sched" || row.suspended || !playable(row)) return null;
  const clock = clockOf(row);
  if (!clock) return null;
  const kickoff = `${input.todayName}T${clock}:00-05:00`;
  return Date.parse(kickoff) - input.now > 10 * MINUTE ? kickoff : null;
}

/**
 * Hoy: por jugar, fútbol que el motor modela, con hora y a más de 10 min del inicio. Primero los de liga fuerte (con
 * la competición de la agenda), luego los que traen cuota en la Lite, luego el resto.
 */
function todayTargets(input: TargetsInput): Ranked[] {
  const list: Ranked[] = [];
  for (const row of input.today) {
    const kickoff = openToday(row, input);
    if (!kickoff) continue;
    const strong = input.isStrong(input.competitionOf(row.id) ?? row.league, row.home, row.away);
    list.push({ id: row.id, home: row.home, away: row.away, kickoff, rank: strong ? 0 : input.keptOdds[row.id] ? 1 : 2, full: Boolean(strong) });
  }
  return list;
}

/** Mañana: los partidos que una casa ya ofrece (cuota en la Lite), solo 1X2, después de todos los de hoy. */
function tomorrowTargets(input: TargetsInput): Ranked[] {
  const list: Ranked[] = [];
  for (const row of input.tomorrowOdds) {
    if (row.klass !== "sched" || !row.odds || !playable(row)) continue;
    const clock = clockOf(row);
    if (!clock) continue;
    list.push({ id: row.id, home: row.home, away: row.away, kickoff: `${input.tomorrowName}T${clock}:00-05:00`, rank: 3, full: false });
  }
  return list;
}

/**
 * Partidos para el consenso: los de hoy y después los de mañana. Por rango y por hora: lo que empieza antes se lee
 * antes (las cuotas cuentan hasta 10 min antes del inicio). 450 como máximo.
 */
export function consensusTargets(input: TargetsInput): OddsTarget[] {
  return [...todayTargets(input), ...tomorrowTargets(input)]
    .sort((a, b) => a.rank - b.rank || a.kickoff.localeCompare(b.kickoff))
    .slice(0, ODDS_CAP)
    .map(({ rank: _rank, ...row }) => row);
}

interface ReadRow {
  kickoff?: string;
  books?: { book: string; market: string; struck?: boolean }[];
}

/**
 * Partidos para doble oportunidad y empate no válido: con 3+ casas colombianas en 1X2, por empezar en 30 min–30 h,
 * de lo más próximo a lo más lejano, 120 como máximo.
 */
export function doubleTargets<T extends ReadRow>(read: T[], now: number): T[] {
  return read
    .filter((row) => (row.books ?? []).filter(isColombian).filter((book) => book.market === "1x2" && !book.struck).length >= 3)
    .filter((row) => {
      const left = Date.parse(row.kickoff ?? "") - now;
      return left > 30 * MINUTE && left <= 30 * HOUR;
    })
    .sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)))
    .slice(0, DOUBLE_CAP);
}

export interface WplayEntry {
  odds: number[];
  readAt: string;
  v?: number;
}

/**
 * Cuotas de Wplay guardadas (data/wplay-odds.json → byId), ya limpias: un partido que en esta lectura sale sin cuota
 * pierde la guardada; las de mañana (por empezar, margen creíble) y las de hoy que pasaron el filtro se escriben con
 * la hora del corte. Cambia `byId` en su lugar y devuelve cuántas se quitaron.
 */
export function updateWplay(byId: Record<string, WplayEntry>, todayOdds: LiteRow[], tomorrowOdds: LiteRow[], kept: Record<string, number[]>, started: string, version: number): number {
  let withdrawn = 0;
  for (const row of [...todayOdds, ...tomorrowOdds]) {
    if (row.odds || !byId[row.id]) continue;
    delete byId[row.id];
    withdrawn += 1;
  }
  // Mañana: solo para saber qué partidos ofrece la casa y mostrar el mercado; no entra a predicciones de hoy.
  for (const row of tomorrowOdds) {
    if (!row.odds || row.klass !== "sched" || !saneMargin(row.odds)) continue;
    byId[row.id] = { odds: row.odds, readAt: started, v: version };
  }
  for (const [id, odds] of Object.entries(kept)) byId[id] = { odds, readAt: started, v: version };
  return withdrawn;
}
