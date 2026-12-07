/* ---------------------------------------------------------------------------
 * Regla K de «Valor del día», EN PRUEBA desde el 6 dic 2026. Fuente: Kaunitz, Zhong y Kreiner (2017), «Beating the
 * bookies with their own numbers» (arXiv 1710.02824): la probabilidad de cada resultado es 1 / media de las cuotas de
 * las casas, y se apuesta si la mejor cuota supera 1 / (probabilidad − 0,05). En 479.440 partidos dio +3,5 % con
 * cuotas de cierre y +9,9 % con cuotas de 5 h a 1 h antes.
 * Backtest con el historial propio (10.717 partidos, 5 oct–5 dic 2026, casas colombianas): +31,6 % en 66 apuestas
 * antes del 15 nov y +27,3 % en 48 desde el 15 nov (rangos que tocan el cero: no está probada). La regla actual dio
 * +21,8 % y −25,4 % en las mismas mitades. Se mide aparte (data/valor-k.json); no reemplaza la regla actual.
 * Antes de comparar se quitan las filas de casa incoherentes (cuotas de otro partido o mal leídas): 0,1 % de las
 * filas, pero eran las que más «ganaban» en el backtest.
 * ------------------------------------------------------------------------- */

import { isColombian, shortHouse } from "./mercados";
import { median } from "./numeros";

export const K_ALPHA = 0.05;
/** Una casa es incoherente si alguna probabilidad suya se aleja más de esto de la mediana de las demás. */
export const K_INCOHERENT = 0.15;
const MIN_HOUSES = 3;

export interface Offer {
  house: string;
  odds: number[];
}

export interface KPick {
  outcomeIndex: 0 | 1 | 2;
  house: string;
  odds: number;
  /** 1 / media de las cuotas de las casas coherentes. */
  prob: number;
  /** Cuota desde la que se apuesta: 1 / (prob − 0,05). */
  minOdds: number;
}

const valid = (offer: Offer) => offer.odds.length === 3 && offer.odds.every((price) => price > 1);

function implied(offer: Offer): number[] {
  const raw = offer.odds.map((price) => 1 / price);
  const sum = raw[0] + raw[1] + raw[2];
  return raw.map((value) => value / sum);
}

/** Quita las casas cuyas probabilidades no cuadran con las demás. Con menos de 3 casas no puede comparar. */
export function cleanOffers(offers: Offer[]): Offer[] {
  const rows = offers.filter(valid);
  if (rows.length < MIN_HOUSES) return rows;
  const probs = rows.map(implied);
  return rows.filter((_, j) => {
    const others = probs.filter((__, k) => k !== j);
    return [0, 1, 2].every((i) => Math.abs(probs[j][i] - median(others.map((p) => p[i]))) <= K_INCOHERENT);
  });
}

/** Selecciones de la regla K con las ofertas 1X2 de las casas colombianas. */
export function kPicks(offers: Offer[]): KPick[] {
  const rows = cleanOffers(offers);
  if (rows.length < MIN_HOUSES) return [];
  const out: KPick[] = [];
  for (const index of [0, 1, 2] as const) {
    const prob = rows.length / rows.reduce((sum, row) => sum + row.odds[index], 0);
    const top = rows.reduce((best, row) => (row.odds[index] > best.odds[index] ? row : best));
    if (prob <= K_ALPHA) continue;
    const minOdds = 1 / (prob - K_ALPHA);
    if (top.odds[index] > minOdds) out.push({ outcomeIndex: index, house: top.house, odds: top.odds[index], prob, minOdds });
  }
  return out;
}

/** Una lectura 1X2 de un partido: la del corte (combo-odds.json) o la de cada hora (vigentes.json). */
export interface KRead {
  matchId: string;
  readAt: string;
  source: "corte" | "hora";
  books: Offer[];
}

/** Fila de la agenda: id, inicio, competencia, local, visita, estado, … */
export type KAgendaRow = readonly [string, string, string, string, string, string, ...unknown[]];

export interface KRow {
  matchId: string;
  home: string;
  away: string;
  competition: string;
  kickoff: string;
  market: "1x2";
  outcomeIndex: 0 | 1 | 2;
  prob: number;
  minOdds: number;
  house: string;
  odds: number;
  ev: number;
  readAt: string;
  savedAt: string;
  source: "corte" | "hora";
  rule: "k";
}

/** Igual que la regla actual: solo partidos que empiezan en más de 130 min (fuera de la ventana del cierre). */
export const K_LEAD_MS = 130 * 60 * 1000;

export const kKey = (row: { matchId: string; outcomeIndex: number }) => `${row.matchId}|${row.outcomeIndex}`;

/** La lectura más reciente de cada partido. */
function latestReads(reads: KRead[]): KRead[] {
  const byMatch = new Map<string, KRead>();
  for (const read of reads) {
    const prev = byMatch.get(read.matchId);
    if (!prev || Date.parse(read.readAt) > Date.parse(prev.readAt)) byMatch.set(read.matchId, read);
  }
  return [...byMatch.values()];
}

function open(row: KAgendaRow | undefined, now: number): row is KAgendaRow {
  return Boolean(row) && row![5] === "por-jugar" && Date.parse(row![1]) - now > K_LEAD_MS;
}

/** Selecciones nuevas de la regla K (una por partido y resultado, la primera vez que aparece; no se editan). */
export function newKRows(reads: KRead[], agendaById: ReadonlyMap<string, KAgendaRow>, seen: ReadonlySet<string>, now: number, savedAt: string): KRow[] {
  const out: KRow[] = [];
  const known = new Set(seen);
  for (const read of latestReads(reads)) {
    const row = agendaById.get(read.matchId);
    if (!open(row, now)) continue;
    const offers = read.books.filter(isColombian).map((book) => ({ house: shortHouse(book.house), odds: book.odds }));
    for (const pick of kPicks(offers)) {
      const key = kKey({ matchId: read.matchId, outcomeIndex: pick.outcomeIndex });
      if (known.has(key)) continue;
      known.add(key);
      out.push({
        matchId: read.matchId,
        home: row[3],
        away: row[4],
        competition: row[2],
        kickoff: row[1],
        market: "1x2",
        ...pick,
        ev: pick.prob * pick.odds - 1,
        readAt: read.readAt,
        savedAt,
        source: read.source,
        rule: "k",
      });
    }
  }
  return out;
}

/** Resultado 1X2 de un partido finalizado con marcador; null si todavía no se puede liquidar. */
function winnerOf(row: KAgendaRow | undefined): 0 | 1 | 2 | null {
  if (!row || row[5] !== "finalizado" || typeof row[6] !== "number" || typeof row[7] !== "number") return null;
  return row[6] > row[7] ? 0 : row[6] === row[7] ? 1 : 2;
}

/** Ganadas contra esperadas (suma de las probabilidades) de las selecciones ya jugadas. */
export function kTally(
  picks: readonly { matchId: string; outcomeIndex: number; prob: number }[],
  agendaById: ReadonlyMap<string, KAgendaRow>,
): { settled: number; won: number; expected: number } {
  let settled = 0;
  let won = 0;
  let expected = 0;
  for (const pick of picks) {
    const winner = winnerOf(agendaById.get(pick.matchId));
    if (winner == null) continue;
    settled += 1;
    expected += pick.prob;
    if (winner === pick.outcomeIndex) won += 1;
  }
  return { settled, won, expected };
}
