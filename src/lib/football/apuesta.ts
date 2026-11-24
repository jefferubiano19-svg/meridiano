import type { MatchReading } from "./dto";
import { expectedValue, fairOdds, valueAt, winProb, type Selection } from "./mercados";
import { matchesSearch, searchText } from "./search";
import { num, pct } from "./texto";
import { MARKETS, type Market, type SlipLeg } from "../store/bet-slip";

/* ---------------------------------------------------------------------------
 * Lo que muestra «Revisar mi apuesta» (/apuesta), sin React: para cada selección de la boleta, la probabilidad
 * publicada, la cuota justa y el valor con la cuota de la casa; para la combinada, acertarla completa y lo que
 * devuelve en promedio. La matemática es la de mercados.ts (1, X, 2 = resultado; 1X, 12, X2 = doble oportunidad).
 * ------------------------------------------------------------------------- */

export interface Leg {
  match: MatchReading;
  market: Market;
  odds: string;
}

export interface LegRow {
  leg: Leg;
  p: number | null;
  odds: number | null;
  fair: number | null;
  ev: number | null;
}

export interface Combo {
  jointP: number;
  jointOdds: number;
  jointEv: number;
}

/** Cada selección de la boleta como selección de mercados.ts. */
const SELECTION: Record<Market, Selection> = {
  home: { market: "1x2", outcomeIndex: 0 },
  draw: { market: "1x2", outcomeIndex: 1 },
  away: { market: "1x2", outcomeIndex: 2 },
  "1X": { market: "dc", outcomeIndex: 0 },
  "12": { market: "dc", outcomeIndex: 1 },
  X2: { market: "dc", outcomeIndex: 2 },
};

/** Margen de ±3 %: dentro de eso la cuota es más o menos justa (misma regla que la marca de valor). */
const EVEN = 0.03;
const MAX_FOUND = 8;
const MARKET_LABEL = Object.fromEntries(MARKETS.map((market) => [market.key, market.label])) as Record<Market, string>;

export const pesos = (value: number) => `$${Math.round(value).toLocaleString("es-CO")}`;

const probsOf = (match: MatchReading): number[] | null =>
  match.published ? [match.published.home, match.published.draw, match.published.away] : null;

/** Probabilidad publicada de que se cumpla la selección (null sin probabilidad). */
export function probability(match: MatchReading, market: Market): number | null {
  const probs = probsOf(match);
  return probs ? winProb(SELECTION[market], probs) : null;
}

/** Mejor cuota leída para un resultado simple (1, X o 2). Las dobles no están en la tabla de las casas. */
export function bestFor(match: MatchReading, market: Market): { house: string; odds: number } | null {
  const best = match.bestOdds;
  if (!best || (market !== "home" && market !== "draw" && market !== "away")) return null;
  return best[market];
}

/** Cuota escrita por el usuario («2,10» o «2.10»); null si no es mayor que 1. */
export function parseOdds(text: string): number | null {
  const value = Number(text.replace(",", "."));
  return Number.isFinite(value) && value > 1 ? value : null;
}

/** Selecciones de la boleta cuyo partido está en la agenda de hoy o mañana. */
export function legsOf(slip: SlipLeg[], byId: Map<string, MatchReading>): Leg[] {
  return slip.flatMap((item) => {
    const match = byId.get(item.id);
    return match ? [{ match, market: item.market, odds: item.odds }] : [];
  });
}

/** Selecciones cuyo partido ya empezó o salió de la agenda (mientras carga, ninguna). */
export function missingOf(slip: SlipLeg[], byId: Map<string, MatchReading>, loading: boolean): SlipLeg[] {
  return loading ? [] : slip.filter((item) => !byId.has(item.id));
}

/** Partidos que coinciden con lo escrito (2 letras o más), sin los que ya están en la boleta; 8 como máximo. */
export function searchMatches(query: string, matches: MatchReading[], legs: Leg[]): MatchReading[] {
  const q = query.trim();
  if (q.length < 2) return [];
  const chosen = new Set(legs.map((leg) => leg.match.id));
  return matches
    .filter((match) => !chosen.has(match.id))
    .filter((match) => matchesSearch(q, searchText([match.home, match.away, match.competition, match.homeEs, match.awayEs])))
    .slice(0, MAX_FOUND);
}

/** Una selección con su probabilidad, cuota justa y valor con la cuota de la casa. */
export function legRow(leg: Leg): LegRow {
  const probs = probsOf(leg.match);
  const selection = SELECTION[leg.market];
  const p = probability(leg.match, leg.market);
  const odds = parseOdds(leg.odds);
  const ev = probs && odds != null ? expectedValue(selection, probs, odds) : null;
  return { leg, p, odds, fair: probs && p ? fairOdds(selection, probs) : null, ev };
}

/** La combinada de todas las selecciones (se asume que los partidos no dependen entre sí); null si falta una cuota. */
export function comboOf(rows: LegRow[]): Combo | null {
  const complete = rows.length > 0 && rows.every((row) => row.p != null && row.odds != null);
  if (!complete) return null;
  const jointP = rows.reduce((acc, row) => acc * (row.p as number), 1);
  const jointOdds = rows.reduce((acc, row) => acc * (row.odds as number), 1);
  return { jointP, jointOdds, jointEv: valueAt(jointP, jointOdds) };
}

/** Monto escrito: solo los dígitos («10.000» → 10000); vacío = 0. */
export function stakeOf(text: string): number {
  return Number(text.replace(/\D/g, "")) || 0;
}

export type Tone = "bad" | "good" | "even";

/** Cómo paga la casa: debajo de lo que vale (−3 % o peor), por encima (+3 % o más) o cerca. */
export function toneOf(ev: number | null): Tone | null {
  if (ev == null) return null;
  if (ev < -EVEN) return "bad";
  return ev >= EVEN ? "good" : "even";
}

/** Clase de color de cada tono (la cifra de «Por cada $100» y el aviso). */
export const TONE_CLASS: Record<Tone, string> = { bad: "text-danger", good: "text-value", even: "text-muted" };

export const TONE_TEXT: Record<Tone, string> = {
  bad: "La casa paga menos de lo que vale: en promedio pierdes con esta selección.",
  good: "La casa paga más de lo que vale según Meridiano. Revisa que la cuota sea la actual.",
  even: "Cuota cercana a lo que vale: sin ventaja para ti ni para la casa, aparte de su margen.",
};

/** Ganancia en promedio por cada $100: «+$4,2», «−$47,3». */
export function per100(ev: number): string {
  return `${ev >= 0 ? "+" : "−"}$${Math.abs(ev * 100).toFixed(1).replace(".", ",")}`;
}

const signedPct = (value: number) => `${value >= 0 ? "+" : "−"}${pct(Math.abs(value))}`;

/** Textos de la tarjeta de una selección. */
export function legText(row: LegRow) {
  const tone = toneOf(row.ev);
  return {
    p: row.p != null ? pct(row.p) : "NO DISPONIBLE",
    fair: row.fair != null ? num(row.fair) : "—",
    odds: row.odds != null ? num(row.odds) : "escribe la cuota",
    ev: row.ev != null ? per100(row.ev) : "—",
    evClass: tone === "even" || tone == null ? "" : TONE_CLASS[tone],
    best: bestLine(row),
    verdict: tone ? { text: TONE_TEXT[tone], className: TONE_CLASS[tone] } : null,
    risky: row.p != null && row.p < 0.55,
  };
}

/** «Mejor cuota leída: 3,95 en Wplay (por cada $100: −$0,8). …» (solo 1, X o 2). */
function bestLine(row: LegRow): string | null {
  const best = bestFor(row.leg.match, row.leg.market);
  if (!best) return null;
  const probs = probsOf(row.leg.match);
  const evBest = probs ? expectedValue(SELECTION[row.leg.market], probs, best.odds) : null;
  return `Mejor cuota leída: ${num(best.odds)} en ${best.house}${evBest != null ? ` (por cada $100: ${per100(evBest)})` : ""}. Verifica que siga igual en la casa.`;
}

/** Textos de la combinada con el monto escrito. */
export function comboText(combo: Combo, stake: number) {
  const { jointP, jointOdds, jointEv } = combo;
  return {
    all: pct(jointP),
    oneIn: `1 de cada ${Math.round(1 / jointP)}`,
    odds: num(jointOdds),
    fair: num(1 / jointP),
    result: `Ganas ${pesos(stake * jointOdds)} ${pct(jointP)} de las veces. En promedio, de ${pesos(stake)} vuelven ${pesos(stake * (1 + jointEv))} (${signedPct(jointEv)}).`,
    className: jointEv < 0 ? "text-danger" : "text-value",
  };
}

/** Hoja para PDF y Excel. */
export function apuestaSheet(rows: LegRow[], combo: Combo | null) {
  return {
    name: "Mi apuesta",
    headers: ["Inicio", "Competición", "Partido", "Apuesta", "Se cumple", "Cuota justa", "La casa paga", "Por cada $100", "Mejor cuota leída"],
    rows: rows.map((row) => {
      const best = bestFor(row.leg.match, row.leg.market);
      return [
        row.leg.match.kickoff.slice(0, 16).replace("T", " "),
        row.leg.match.competition,
        `${row.leg.match.home} — ${row.leg.match.away}`,
        MARKET_LABEL[row.leg.market],
        row.p != null ? pct(row.p) : "NO DISPONIBLE",
        row.fair != null ? Number(row.fair.toFixed(2)) : null,
        row.odds,
        row.ev != null ? Number((row.ev * 100).toFixed(1)) : null,
        best ? `${num(best.odds)} en ${best.house}` : null,
      ];
    }),
    note:
      rows.length > 1 && combo
        ? `Combinada: acertar todas ${pct(combo.jointP)} (1 de cada ${Math.round(1 / combo.jointP)}); cuota total ${num(combo.jointOdds)}; cuota justa total ${num(1 / combo.jointP)}; en promedio ${signedPct(combo.jointEv)}. No es una recomendación.`
        : "No es una recomendación.",
  };
}
