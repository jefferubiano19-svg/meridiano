/* ---------------------------------------------------------------------------
 * Paso «valor-del-dia» del corte (scripts/corte.mjs → main). Con las cuotas que el corte guardó en combo-odds.json y
 * la agenda, decide:
 *  - qué selecciones de «Valor del día» (regla v2) se registran en valor-registro.json y van al aviso: cada una la
 *    primera vez que aparece (clave `pickKey`, también contra las de la búsqueda de cada hora);
 *  - el empate no válido, con el mismo consenso 1X2 y solo si los dobles son de la misma visita que la 1X2
 *    (`doubleReadAt === readAtBogota`, ver storeDouble): con otra hora el «valor» puede ser solo el movimiento del
 *    mercado (13 nov 2026). La doble oportunidad salió el 6 dic 2026 (valor.ts → doublePicks);
 *  - «Favorito con valor» (en prueba), aparte, una fila por partido en favoritos-registro.json.
 * Función pura: el corte lee los archivos, la llama y escribe lo que devuelve, en el mismo orden de antes.
 * ------------------------------------------------------------------------- */

import { PREMATCH_MS, pickKey, type AgendaRow } from "./cierre-plan";
import { isColombian, shortHouse } from "./mercados";
import { bestFromOffers, consensusFromOffers, doublePicks, favoritePick, valuePicks, type Offer } from "./valor";

/** Casa de un mercado en combo-odds.json. */
export interface StoredBook {
  house: string;
  cells?: { text?: unknown; withdrawn?: boolean }[];
}

/** Partido de combo-odds.json. */
export interface StoredMatch {
  id: string;
  readAtBogota?: string | null;
  doubleReadAt?: string | null;
  markets?: Record<string, StoredBook[] | undefined>;
}

export interface DayValueInput {
  /** combo-odds.json → matches. */
  combo: StoredMatch[];
  /** Agenda por id: [id, inicio, competición, local, visita, estado, …]. */
  agenda: Map<unknown, AgendaRow>;
  /** Selecciones ya registradas (valor-registro.json y valor-hora.json). */
  registered: { matchId: string; market?: string | null; outcomeIndex?: number }[];
  /** Partidos que ya tienen «Favorito con valor». */
  favoriteIds: Iterable<string>;
  now: number;
  /** Hora del corte en Bogotá (savedAt). */
  started: string;
}

/** Selección nueva como va al aviso; la fila del registro agrega readAt, savedAt y rule. */
export interface DayPick {
  matchId: string;
  home: unknown;
  away: unknown;
  competition: unknown;
  kickoff: unknown;
  market?: string;
  outcomeIndex: number;
  prob: number;
  pDraw?: number;
  house: string;
  odds: number;
  ev: number;
}

/** Casas colombianas de un mercado guardado con sus `cells` primeras cuotas, todas vigentes. */
function offersOf(books: StoredBook[], cells: number, fits: (length: number) => boolean): Offer[] {
  return books
    .filter(isColombian)
    .filter((book) => Array.isArray(book.cells) && fits(book.cells.length) && !book.cells.slice(0, cells).some((cell) => cell.withdrawn))
    .map((book) => ({ house: shortHouse(book.house), odds: book.cells!.slice(0, cells).map((cell) => Number(cell.text)) }));
}

/** Dobles solo si se leyeron en la misma visita que la 1X2. */
function doubleOffers(item: StoredMatch, market: string, cells: number): Offer[] {
  const sameVisit = Boolean(item.doubleReadAt) && item.doubleReadAt === item.readAtBogota;
  return sameVisit ? offersOf(item.markets?.[market] ?? [], cells, (length) => length === cells) : [];
}

/** Partido de la agenda por jugar que empieza en más de 10 min. */
function openRow(row: AgendaRow | undefined, now: number): row is AgendaRow {
  return Boolean(row) && row![5] === "por-jugar" && Date.parse(String(row![1])) - now > PREMATCH_MS;
}

const agendaInfo = (id: string, row: AgendaRow) => ({ matchId: id, home: row[3], away: row[4], competition: row[2], kickoff: row[1] });

type Best = { house: string; odds: number }[];

/** Consenso y mejor cuota de las casas colombianas de la 1X2 guardada (3+ casas válidas). */
function storedConsensus(item: StoredMatch): { probs: number[]; best: Best; houses: number } | null {
  const offers = offersOf(item.markets?.["1X2"] ?? [], 3, (length) => length >= 3);
  const probs = consensusFromOffers(offers);
  const best = bestFromOffers(offers);
  return probs && best ? { probs, best, houses: offers.length } : null;
}

/** Selecciones del partido: las 1X2 y las de empate no válido, con los campos en el orden de siempre. */
function matchPicks(item: StoredMatch, row: AgendaRow, { probs, best, houses }: { probs: number[]; best: Best; houses: number }) {
  const info = agendaInfo(item.id, row);
  const single = valuePicks(probs, best, houses).map((pick) => ({
    pick: { ...info, outcomeIndex: pick.outcomeIndex, prob: pick.prob, house: pick.house, odds: pick.odds, ev: pick.ev } as DayPick,
    readAt: item.readAtBogota ?? null,
  }));
  const doubles = doublePicks(probs, doubleOffers(item, "dc", 3), doubleOffers(item, "dnb", 2)).map((pick) => ({
    pick: { ...info, market: pick.market, outcomeIndex: pick.outcomeIndex, prob: pick.prob, pDraw: pick.pDraw, house: pick.house, odds: pick.odds, ev: pick.ev } as DayPick,
    // Hay dobles solo si se leyeron en la misma visita: doubleReadAt existe (antes: doubleReadAt ?? readAtBogota ?? null).
    readAt: item.doubleReadAt as string,
  }));
  return { single, doubles };
}

/** Fila de «Favorito con valor» del partido, o null si no hay favorito con valor. */
function favoriteRow(item: StoredMatch, row: AgendaRow, { probs, best, houses }: { probs: number[]; best: Best; houses: number }, started: string) {
  const fav = favoritePick(probs, best, houses, { home: row[3] as string, away: row[4] as string, competition: row[2] as string });
  return fav ? { ...agendaInfo(item.id, row), market: "1x2", ...fav, readAt: item.readAtBogota ?? null, savedAt: started } : null;
}

/**
 * «Valor del día» del corte: selecciones nuevas (`fresh`, para el aviso), sus filas para valor-registro.json (`rows`)
 * y las filas nuevas de favoritos-registro.json (`favorites`). Por partido, en este orden: 1X2, favorito, empate no
 * válido.
 */
export function dayValue(input: DayValueInput) {
  const seen = new Set(input.registered.map(pickKey));
  const favSeen = new Set(input.favoriteIds);
  const fresh: DayPick[] = [];
  const rows: (DayPick & { readAt: string | null; savedAt: string; rule: string })[] = [];
  const favorites: Record<string, unknown>[] = [];
  const add = ({ pick, readAt }: { pick: DayPick; readAt: string | null }) => {
    const key = pickKey(pick);
    if (seen.has(key)) return;
    seen.add(key);
    fresh.push(pick);
    rows.push({ ...pick, readAt, savedAt: input.started, rule: "v2" });
  };
  for (const item of input.combo) {
    const row = input.agenda.get(item.id);
    if (!openRow(row, input.now)) continue;
    const consensus = storedConsensus(item);
    if (!consensus) continue;
    const { single, doubles } = matchPicks(item, row, consensus);
    single.forEach(add);
    const fav = favoriteRow(item, row, consensus, input.started);
    if (fav && !favSeen.has(item.id)) {
      favSeen.add(item.id);
      favorites.push(fav);
    }
    doubles.forEach(add);
  }
  return { fresh, rows, favorites };
}
