/* ---------------------------------------------------------------------------
 * Marcas de valor del corte (data/value-marks.json; scripts/corte.mjs → main y repair). Se miden, no se muestran.
 *  - Qué marcas son nuevas: una por partido, mercado, línea, casa y resultado (`markKey`), la primera vez.
 *  - Corte del mediodía: qué marcas abiertas se releen y, con la lectura, la cuota de cierre y el CLV de cada una.
 *    Un cierre leído en el mismo corte que la marca no es un cierre (CLV 0 por construcción): hace falta 1 h.
 * Funciones puras salvo `applyNoonClosings`, que completa las marcas en su lugar (como antes) y dice cuántas cerró.
 * ------------------------------------------------------------------------- */

const HOUR = 3600 * 1000;

/** Marca de valor guardada (los campos que usan estas decisiones). */
export interface Mark {
  matchId: string;
  market?: string | null;
  line?: string | null;
  house?: string;
  outcome?: string;
  outcomeIndex?: number;
  side?: string;
  odds?: number;
  kickoff?: string;
  readAt?: string;
  closingOdds?: number | null;
  clv?: number | null;
  [field: string]: unknown;
}

/** Libro de una lectura del navegador. */
export interface ReadBook {
  book: string;
  market: string;
  line?: string | null;
  odds?: number[];
  struck?: boolean;
}

/** Clave de una marca: partido, mercado, línea (vacía si no hay), casa y resultado. */
export function markKey(mark: Pick<Mark, "matchId" | "market" | "line" | "house" | "outcome">): string {
  return [mark.matchId, mark.market, mark.line ?? "", mark.house, mark.outcome].join("|");
}

/** Marcas nuevas de las lecturas, en su orden: sin las ya registradas ni las repetidas en la misma vuelta. */
export function newMarks<R, M extends Mark>(known: Mark[], reads: R[], marksOf: (read: R) => M[]): M[] {
  const seen = new Set(known.map(markKey));
  const out: M[] = [];
  for (const read of reads) {
    for (const mark of marksOf(read)) {
      const key = markKey(mark);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(mark);
    }
  }
  return out;
}

const startsAfter = (mark: Mark, now: number) => Date.parse(String(mark.kickoff)) > now;

/** Mediodía: marcas sin cierre que no han empezado; una lectura por partido (con la última marca del partido). */
export function noonClosingTargets<M extends Mark>(marks: M[], now: number): M[] {
  const open = marks.filter((mark) => mark.closingOdds == null && startsAfter(mark, now));
  return [...new Map(open.map((mark) => [mark.matchId, mark])).values()];
}

/** Resultados que van en la segunda columna de dos (más/menos, ambos) o en la tercera del 1X2. */
const SECOND_OUTCOMES = new Set(["2", "menos", "no"]);

/** Resultado de una marca: su índice; las viejas sin índice, por el nombre del resultado o el lado. */
export function markOutcomeIndex(mark: Pick<Mark, "outcomeIndex" | "outcome" | "side" | "market">): number {
  if (Number.isInteger(mark.outcomeIndex)) return mark.outcomeIndex as number;
  if (mark.outcome === "X" || mark.side === "draw") return 1;
  const second = SECOND_OUTCOMES.has(String(mark.outcome)) || mark.side === "away";
  if (!second) return 0;
  return mark.market === "1x2" || !mark.market ? 2 : 1;
}

/** Libro de la misma casa, mercado y línea que la marca, sin tachar. */
const sameBook = (mark: Mark, book: ReadBook) =>
  book.book === mark.house && book.market === (mark.market ?? "1x2") && (book.line ?? null) === (mark.line ?? null) && !book.struck;

/** Cuota de cierre de una marca en una lectura: la del libro igual, si es mayor que 1. */
function closingPrice(mark: Mark, books: ReadBook[]): number | null {
  const same = books.find((book) => sameBook(mark, book));
  const price = same?.odds?.[markOutcomeIndex(mark)];
  return (price as number) > 1 ? (price as number) : null;
}

/** ¿La marca se puede cerrar ahora? Sin cierre, sin empezar y leída al menos 1 h antes de este corte. */
function closable(mark: Mark, started: string, now: number): boolean {
  if (mark.closingOdds != null || !startsAfter(mark, now)) return false;
  return Date.parse(started) - Date.parse(mark.readAt ?? "") >= HOUR;
}

/**
 * Mediodía: con las lecturas de cierre, completa en su lugar `closingOdds`, `clv` (cuota de la marca ÷ cierre − 1) y
 * `closedAt` de las marcas abiertas de esos partidos. Devuelve cuántas cerró.
 */
export function applyNoonClosings(marks: Mark[], closes: { id: string; books?: ReadBook[] | null }[], started: string, now: number): number {
  let closed = 0;
  for (const row of closes) {
    if (!row.books) continue;
    for (const mark of marks) {
      if (mark.matchId !== row.id || !closable(mark, started, now)) continue;
      const price = closingPrice(mark, row.books);
      if (price === null) continue;
      mark.closingOdds = price;
      mark.clv = (mark.odds as number) / price - 1;
      mark.closedAt = started;
      closed += 1;
    }
  }
  return closed;
}
