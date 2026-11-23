/* ---------------------------------------------------------------------------
 * Decisiones del cierre de cada hora (scripts/corte.mjs → cierre, CORTE=cierre en cierre.yml). Funciones puras: el
 * corte lee los archivos y el navegador, las llama y escribe lo que devuelven.
 *
 *  - Qué partidos se leen: cierre (marcas y selecciones que empiezan en 10–130 min), cuota vigente (selecciones en
 *    130 min–24 h, 15 como máximo) y búsqueda de valor (partidos con 3+ casas colombianas en 130 min–6 h, 25 como máximo).
 *  - Qué se guarda de cada lectura: vigentes.json (todas) y cierres.json (solo las de cierre).
 *  - Qué selecciones nuevas se registran en valor-hora.json (regla v2, fuera de la ventana de cierre).
 *  - Qué avisos «ya no tiene valor» se mandan (una vez por selección).
 * ------------------------------------------------------------------------- */

import { isColombian, minOdds, stillValuable, type Selection } from "./mercados";
import { bestFromOffers, consensusFromOffers, doublePicks, valuePicks, type Offer } from "./valor";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
/** Una cuota solo cuenta si se lee al menos este tiempo antes del inicio. */
export const PREMATCH_MS = 10 * MINUTE;
/** Fin de la ventana de cierre: lo que empieza en 10–130 min se cierra. */
export const CLOSING_MS = 130 * MINUTE;
/** Cuota vigente: selecciones que empiezan hasta 24 h después. */
export const REFRESH_MS = 24 * HOUR;
export const REFRESH_CAP = 15;
/** Horas hacia adelante de la búsqueda de valor de cada hora. */
export const SCAN_HOURS = 6;
export const SCAN_CAP = 25;

/** Selección o marca guardada, como viene de los archivos. */
export interface Mark {
  matchId: string;
  kickoff: string;
  market?: string | null;
  outcomeIndex?: number;
  rule?: string;
  [field: string]: unknown;
}

/** Fila de la agenda: [id, inicio, competición, local, visita, estado, …]. */
export type AgendaRow = readonly unknown[];

/** Libro de una lectura del navegador. */
export interface ReadBook {
  book: string;
  market: string;
  odds: number[];
  struck?: boolean;
  line?: string;
}

/** Lectura de un partido (lo que devuelve browserPages). */
export interface Reading {
  id: string;
  kickoff?: string;
  books?: ReadBook[];
  failed?: string;
  noOddsTab?: boolean;
  retried?: boolean;
  [field: string]: unknown;
}

/** Partido del archivo de cuotas del corte (combo-odds.json). */
export interface ComboMatch {
  id: string;
  markets?: { "1X2"?: { house: string; cells?: { withdrawn?: boolean }[] }[] };
}

/** Milisegundos hasta el inicio, o NaN sin hora (String(undefined) tampoco es una fecha). */
const left = (kickoff: unknown, now: number) => Date.parse(String(kickoff)) - now;

/** Uno por partido: el primero fija el lugar y el último el valor (como un Map). */
function onePerMatch<T>(items: T[], idOf: (item: T) => string): T[] {
  return [...new Map(items.map((item) => [idOf(item), item])).values()];
}

/** Clave de una selección: partido y resultado (1X2) o partido, mercado y resultado (doble oportunidad, empate no válido). */
export function pickKey(pick: { matchId: string; market?: string | null; outcomeIndex?: number }): string {
  return pick.market && pick.market !== "1x2" ? `${pick.matchId}|${pick.market}|${pick.outcomeIndex}` : `${pick.matchId}|${pick.outcomeIndex}`;
}

/** Marcas y selecciones (1X2, dc, dnb) que empiezan en 10–130 min: una por partido. */
export function closingTargets(marks: Mark[], picks: Mark[], now: number): Mark[] {
  return onePerMatch(
    [...marks, ...picks]
      .filter((mark) => ["1x2", "dc", "dnb"].includes(mark.market ?? "1x2"))
      .filter((mark) => left(mark.kickoff, now) > PREMATCH_MS && left(mark.kickoff, now) <= CLOSING_MS),
    (mark) => mark.matchId,
  );
}

/** Selecciones que empiezan en 130 min–24 h y no se cierran ya: las más próximas, una por partido, 15 como máximo. */
export function refreshTargets(picks: Mark[], closingIds: Set<string>, now: number): Mark[] {
  return onePerMatch(
    picks
      .filter((pick) => !closingIds.has(pick.matchId))
      .filter((pick) => left(pick.kickoff, now) > CLOSING_MS && left(pick.kickoff, now) <= REFRESH_MS)
      .sort((a, b) => a.kickoff.localeCompare(b.kickoff)),
    (pick) => pick.matchId,
  ).slice(0, REFRESH_CAP);
}

/** Casas colombianas con 1X2 completa y sin cuotas retiradas en el archivo de cuotas. */
function liveColombianHouses(item: ComboMatch): number {
  return (item.markets?.["1X2"] ?? [])
    .filter(isColombian)
    .filter((book) => Array.isArray(book.cells) && book.cells.length >= 3 && !book.cells.some((cell) => cell.withdrawn)).length;
}

/**
 * Búsqueda de valor: partidos por jugar con 3+ casas colombianas que empiezan en 130 min–6 h y no se leen ya. Primero
 * los que llevan más tiempo sin leerse (vigentes.json), luego los más próximos; 25 como máximo.
 */
export function scanTargets(
  combo: ComboMatch[],
  agenda: Map<unknown, AgendaRow>,
  previous: Record<string, { readAt?: string } | undefined>,
  busy: Set<string>,
  now: number,
): { matchId: string; kickoff: string }[] {
  const lastRead = (row: AgendaRow) => String(previous[String(row[0])]?.readAt ?? "");
  return combo
    .filter((item) => !busy.has(item.id) && liveColombianHouses(item) >= 3)
    .map((item) => agenda.get(item.id))
    .filter((row): row is AgendaRow => Boolean(row) && row![5] === "por-jugar")
    .filter((row) => left(row[1], now) > CLOSING_MS && left(row[1], now) <= SCAN_HOURS * HOUR)
    .sort((a, b) => lastRead(a).localeCompare(lastRead(b)) || String(a[1]).localeCompare(String(b[1])))
    .slice(0, SCAN_CAP)
    .map((row) => ({ matchId: String(row[0]), kickoff: String(row[1]) }));
}

/** Partidos con selección de doble oportunidad o empate no válido: se leen también esos mercados. */
export function doubleMatchIds(picks: Mark[]): Set<string> {
  return new Set(picks.filter((pick) => pick.market === "dc" || pick.market === "dnb").map((pick) => pick.matchId));
}

/** Libros colombianos y vigentes de un mercado en una lectura. */
function liveBooks(row: Reading | undefined, market: string): ReadBook[] {
  return (row?.books ?? []).filter(isColombian).filter((book) => book.market === market && !book.struck);
}

/** Lectura buena: 3+ casas colombianas con 1X2 vigente. */
export function goodRead(row: Reading | undefined): boolean {
  return liveBooks(row, "1x2").length >= 3;
}

/** Cierres sin lectura buena (se reintentan con un navegador nuevo). */
export function missingClosings(targets: Mark[], read: Reading[]): Mark[] {
  return targets.filter((mark) => !goodRead(read.find((row) => row.id === mark.matchId)));
}

/** Las lecturas del reintento reemplazan a las de esos partidos (van al final). */
export function mergeRetry(read: Reading[], missing: Mark[], again: Reading[]): Reading[] {
  return [...read.filter((row) => !missing.some((mark) => mark.matchId === row.id)), ...again];
}

/** Filas de un archivo por partido cuyo inicio es desde `since`. */
export function keepRecent<T extends { kickoff?: string }>(byMatch: Record<string, T> | undefined | null, since: number): Record<string, T> {
  return Object.fromEntries(Object.entries(byMatch ?? {}).filter(([, row]) => Date.parse(row?.kickoff ?? "") >= since));
}

const houseOdds = (book: ReadBook) => ({ house: book.book, odds: book.odds });

/** Lo que se guarda de una lectura: 1X2 colombiana completa y, si hay, doble oportunidad y empate no válido. */
function readingEntry(row: Reading, started: string) {
  const books = liveBooks(row, "1x2")
    .filter((book) => Array.isArray(book.odds) && book.odds.length === 3)
    .map(houseOdds);
  if (!books.length) return null;
  const dc = liveBooks(row, "dc");
  const dnb = liveBooks(row, "dnb");
  // Mismo orden de campos y mismos casos que antes: double solo si hay alguno de los dos.
  return { kickoff: row.kickoff, readAt: started, books, ...(dc.length + dnb.length ? { double: { dc: dc.map(houseOdds), dnb: dnb.map(houseOdds) } } : {}) };
}

/**
 * vigentes.json guarda cada lectura con 1X2 colombiana; cierres.json, solo las de los partidos en cierre. No cambia los
 * objetos que recibe.
 */
export function recordReadings<V, C>(
  vigentes: Record<string, V>,
  cierres: Record<string, C>,
  read: Reading[],
  closingIds: Set<string>,
  started: string,
) {
  const outVigentes: Record<string, V | NonNullable<ReturnType<typeof readingEntry>>> = { ...vigentes };
  const outCierres: Record<string, C | { kickoff?: string; readAt: string; books: { house: string; odds: number[] }[] }> = { ...cierres };
  let saved = 0;
  let refreshed = 0;
  for (const row of read) {
    const entry = readingEntry(row, started);
    if (!entry) continue;
    outVigentes[row.id] = entry;
    refreshed += 1;
    if (!closingIds.has(row.id)) continue;
    outCierres[row.id] = { kickoff: row.kickoff, readAt: started, books: entry.books };
    saved += 1;
  }
  return { vigentes: outVigentes, cierres: outCierres, saved, refreshed };
}

/** Relecturas de la vuelta (cierres.json → lastRun.retried, retriedOk). */
export function retryCounts(read: Reading[]) {
  const retried = read.filter((row) => row.retried);
  return { retried: retried.length, retriedOk: retried.filter(goodRead).length };
}

/** Registro de cada lectura de la vuelta (cierres.json → lastRun.rows), para revisar fallas sin los logs. */
export function runRows(read: Reading[]) {
  return read.map((row) => ({
    id: row.id,
    failed: row.failed ?? null,
    noOddsTab: Boolean(row.noOddsTab),
    ...(row.retried ? { retried: true } : {}),
    books: (row.books ?? []).map((book) => `${book.book}:${book.market}:${(book.odds ?? []).join("/")}${book.struck ? "x" : ""}`),
  }));
}

/** Nombre corto de la casa, como en valor-registro.json («Betano.co» → «Betano»). */
const short = (house: string) => String(house).replace(/\.(co|latam|com)$/i, "");

/** Ofertas de una lectura: casas colombianas vigentes, por mercado. */
function offersOf(row: Reading) {
  const usable = (row.books ?? []).filter(isColombian).filter((book) => !book.struck && Array.isArray(book.odds));
  const of = (market: string, cells: number): Offer[] =>
    usable.filter((book) => book.market === market && book.odds.length === cells).map((book) => ({ house: short(book.book), odds: book.odds }));
  return { "1x2": of("1x2", 3), dc: of("dc", 3), dnb: of("dnb", 2) };
}

/** Selección nueva de la búsqueda (como la recibe el aviso y, con la hora, valor-hora.json). */
export interface HourPick {
  matchId: string;
  home: unknown;
  away: unknown;
  competition: unknown;
  kickoff: unknown;
  market?: string;
  pDraw?: number;
  outcomeIndex: number;
  prob: number;
  house: string;
  odds: number;
  ev: number;
}

/** Aviso «ya no tiene valor» de una selección registrada. */
export type LostPick = Mark & { market: string; readAt: string; nowHouse: string; nowOdds: number; nowMin: number };

export interface HourValueInput {
  /** Lecturas de esta vuelta. */
  read: Reading[];
  /** Selecciones ya registradas (corte y cada hora). */
  registered: Mark[];
  /** Agenda por id de partido. */
  agenda: Map<unknown, AgendaRow>;
  /** Partidos en la ventana de cierre (ahí no se registra: la lectura del registro no puede ser la del cierre). */
  closingIds: Set<string>;
  /** Avisos ya mandados (avisos.json → lost). */
  lost: Record<string, unknown>;
  /** Hora de inicio de la vuelta. */
  now: number;
  /** Hora de ahora, después de leer (un partido a menos de 10 min ya no cuenta). */
  readNow: number;
  /** Hora de la vuelta en Bogotá (readAt, savedAt). */
  started: string;
}

/** Mejor cuota de un resultado entre las ofertas. */
function topOffer(pool: Offer[], slot: number): { house: string; odds: number } | null {
  return pool.reduce<{ house: string; odds: number } | null>((acc, offer) => (offer.odds[slot] > (acc?.odds ?? 0) ? { house: offer.house, odds: offer.odds[slot] } : acc), null);
}

/** Selecciones nuevas de una lectura con consenso (regla v2: valuePicks y doublePicks). */
function newPicks(row: Reading, agendaRow: AgendaRow, probs: number[], offers: ReturnType<typeof offersOf>, best: { house: string; odds: number }[]): HourPick[] {
  const found = [...valuePicks(probs, best, offers["1x2"].length).map((pick) => ({ market: "1x2", ...pick })), ...doublePicks(probs, offers.dc, offers.dnb)];
  return found.map((pick) => ({
    matchId: row.id,
    home: agendaRow[3],
    away: agendaRow[4],
    competition: agendaRow[2],
    kickoff: agendaRow[1],
    ...(pick.market !== "1x2" ? { market: pick.market, pDraw: (pick as { pDraw?: number }).pDraw } : {}),
    outcomeIndex: pick.outcomeIndex,
    prob: pick.prob,
    house: pick.house,
    odds: pick.odds,
    ev: pick.ev,
  }));
}

/** ¿Perdió el valor? Mejor cuota colombiana de ahora debajo de la mínima con el consenso de ahora (+3 %). */
function lostValue(pick: Mark, probs: number[], offers: ReturnType<typeof offersOf>) {
  const market = pick.market ?? "1x2";
  // Sin ofertas de ese mercado (dobles no leídos) no hay mejor cuota y no se avisa.
  const pool = poolFor(offers, market);
  const nowMin = minOdds({ market, outcomeIndex: pick.outcomeIndex } as Selection, probs);
  const top = topOffer(pool, slotOf(market, pick.outcomeIndex));
  // Con la mínima redondeada a 2 decimales, como se muestra: 1,14 contra 1,1401 no se avisa (12 nov 2026).
  if (!top || stillValuable(top.odds, nowMin)) return null;
  return { market, top, nowMin };
}

/** Ofertas del mercado de la selección. Un mercado que no es 1X2 ni doble oportunidad va con las de empate no válido (así lo hacía el cierre). */
function poolFor(offers: ReturnType<typeof offersOf>, market: string): Offer[] {
  if (market === "1x2") return offers["1x2"];
  return market === "dc" ? offers.dc : offers.dnb;
}

/** Columna de la cuota: en empate no válido la visita (2) es la segunda. */
function slotOf(market: string, outcomeIndex: number | undefined): number {
  if (market !== "dnb") return outcomeIndex as number;
  return outcomeIndex === 0 ? 0 : 1;
}

/** Consenso y mejor cuota de una lectura: solo antes de los 10 min del inicio y con 3+ casas colombianas. */
function consensusOf(row: Reading, readNow: number) {
  if (!(left(row.kickoff, readNow) > PREMATCH_MS)) return null;
  const offers = offersOf(row);
  if (offers["1x2"].length < 3) return null;
  const probs = consensusFromOffers(offers["1x2"]);
  const best = bestFromOffers(offers["1x2"]);
  if (!probs || !best) return null;
  return { offers, probs, best };
}

type Consensus = NonNullable<ReturnType<typeof consensusOf>> & { row: Reading };

/** Selecciones nuevas: partido en la agenda, fuera del cierre y a más de 130 min; una por clave, sin las ya registradas. */
function freshPicks(readings: Consensus[], { registered, agenda, closingIds, now }: HourValueInput): HourPick[] {
  const seen = new Set(registered.map(pickKey));
  const out: HourPick[] = [];
  for (const { row, probs, offers, best } of readings) {
    const agendaRow = agenda.get(row.id);
    if (!agendaRow || closingIds.has(row.id) || !(left(row.kickoff, now) > CLOSING_MS)) continue;
    for (const pick of newPicks(row, agendaRow, probs, offers, best)) {
      const key = pickKey(pick);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(pick);
    }
  }
  return out;
}

/** Avisos «ya no tiene valor»: selecciones v2 registradas del partido, una vez cada una (avisos.json). */
function lostPicks(readings: Consensus[], { registered, lost: already, started }: HourValueInput) {
  const lost: LostPick[] = [];
  const lostMarks: Record<string, { kickoff: string; at: string; odds: number; minOdds: number }> = {};
  for (const { row, probs, offers } of readings) {
    for (const pick of registered.filter((item) => item.matchId === row.id && item.rule === "v2")) {
      const key = pickKey(pick);
      if (already[key] || lostMarks[key]) continue;
      const gone = lostValue(pick, probs, offers);
      if (!gone) continue;
      lostMarks[key] = { kickoff: pick.kickoff, at: started, odds: gone.top.odds, minOdds: Number(gone.nowMin.toFixed(3)) };
      lost.push({ ...pick, market: gone.market, readAt: started, nowHouse: gone.top.house, nowOdds: gone.top.odds, nowMin: gone.nowMin });
    }
  }
  return { lost, lostMarks };
}

/**
 * «Valor del día» con la lectura de esta hora: selecciones nuevas (solo a más de 130 min del inicio y fuera del cierre)
 * y avisos de las registradas (v2) que perdieron el valor. Solo con 3+ casas colombianas leídas.
 */
export function hourValue(input: HourValueInput) {
  const readings = input.read.flatMap((row) => {
    const reading = consensusOf(row, input.readNow);
    return reading ? [{ row, ...reading }] : [];
  });
  const fresh = freshPicks(readings, input);
  const { lost, lostMarks } = lostPicks(readings, input);
  const hourRows = fresh.map((pick) => ({ ...pick, readAt: input.started, savedAt: input.started, rule: "v2", source: "hora" }));
  return { fresh, hourRows, lost, lostMarks };
}
