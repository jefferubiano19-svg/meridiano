import type { MatchReading } from "./dto";
import type { SeisSummary } from "./seis";
import { pct } from "./texto";
import { VALUE_MAX_EV } from "./valor";

/* ---------------------------------------------------------------------------
 * «Cuota 1,20+» (pedido de Jeffer, 17 dic 2026): las 6 apuestas del día con el análisis completo de Meridiano.
 * Candidatos: partidos por jugar cuyo favorito (el resultado más probable de la probabilidad publicada) paga 1,20 o
 * más, con consenso de 3 o más casas, sin aviso «revisar» (modelo y mercado separados más de 10 puntos) y con
 * confianza media o alta, y que no pague más de +15 % sobre lo justo (como «Valor del día»: más que eso casi siempre es una
 * cuota vieja o mal leída). Las 6: primero las que pagan por encima de lo justo, de mayor a menor probabilidad; si
 * faltan, las que menos pierden contra lo justo, marcadas «sin valor». No es «Valor del día» ni está medida todavía.
 * La página src/routes/cuota-minima.tsx solo muestra.
 * ------------------------------------------------------------------------- */

export const CUOTA_MINIMA = 1.2;
/** Cuántas apuestas da la página. */
export const PICKS = 6;
/** Casas mínimas para que la mejor cuota y el consenso sean confiables. */
export const MIN_HOUSES = 3;

type Side = "home" | "draw" | "away";

export interface CuotaRow {
  id: string;
  href: string;
  home: string;
  away: string;
  competition: string;
  kickoff: string;
  pickKey: Side;
  /** Equipo favorito, o «Empate». */
  pick: string;
  probability: number;
  odds: number;
  house: string;
  /** Cuota justa: 1 ÷ probabilidad. */
  fair: number;
  /** Lo que paga por encima (+) o por debajo (−) de lo que vale: probabilidad × cuota − 1. */
  edge: number;
  level: string;
  confidence: string;
  houses: number;
}

/** Filas de la página: favoritos con cuota de CUOTA_MINIMA o más, de mayor a menor probabilidad. */
export function cuotaRows(matches: readonly MatchReading[], now: number, min = CUOTA_MINIMA): CuotaRow[] {
  return matches
    .map((match) => rowOf(match, now))
    .filter((row): row is CuotaRow => row !== null && row.odds >= min - 1e-9)
    .sort((a, b) => b.probability - a.probability || a.kickoff.localeCompare(b.kickoff));
}

function rowOf(match: MatchReading, now: number): CuotaRow | null {
  const { published, bestOdds } = match;
  if (match.status !== "por-jugar" || !(Date.parse(match.kickoff) > now) || !published || !bestOdds) return null;
  if (match.revisar || match.confidence === "baja" || bestOdds.houses < MIN_HOUSES) return null;
  const sides: [Side, string][] = [
    ["home", match.home],
    ["draw", "Empate"],
    ["away", match.away],
  ];
  const [pickKey, pick] = sides.reduce((a, b) => (published[b[0]] > published[a[0]] ? b : a));
  const probability = published[pickKey];
  const { odds, house } = bestOdds[pickKey];
  if (probability * odds - 1 > VALUE_MAX_EV) return null;
  return {
    id: match.id,
    href: match.href,
    home: match.home,
    away: match.away,
    competition: match.competition,
    kickoff: match.kickoff,
    pickKey,
    pick,
    probability,
    odds,
    house,
    fair: 1 / probability,
    edge: probability * odds - 1,
    level: match.level,
    confidence: match.confidence,
    houses: bestOdds.houses,
  };
}

/** Con valor: paga al menos 1 % (redondeado) por encima de la cuota justa. */
export function hasValue(row: CuotaRow): boolean {
  return row.edge >= 0.005;
}

/** Las PICKS del día: con valor primero (mayor probabilidad antes); si faltan, sin valor (las que menos pierden). */
export function bestPicks(rows: readonly CuotaRow[], count = PICKS): CuotaRow[] {
  const withValue = rows.filter(hasValue).sort((a, b) => b.probability - a.probability);
  const without = rows.filter((row) => !hasValue(row)).sort((a, b) => b.edge - a.edge || b.probability - a.probability);
  return [...withValue, ...without].slice(0, count);
}

const decimal = (value: number) => value.toFixed(2).replace(".", ",");

/** Textos de una fila. */
export function rowText(row: CuotaRow): { probability: string; odds: string; fair: string; edge: string; above: boolean } {
  const above = hasValue(row);
  const size = Math.round(Math.abs(row.edge) * 100);
  return {
    probability: pct(row.probability),
    odds: `${decimal(row.odds)} en ${row.house}`,
    fair: decimal(row.fair),
    edge: size === 0 ? "Paga lo mismo que vale" : `Paga ${size} % por ${above ? "encima" : "debajo"} de lo que vale`,
    above,
  };
}

/** Fecha de Bogotá (AAAA-MM-DD) del día pedido: hoy o mañana. */
export function dayFor(which: "hoy" | "manana", now: number): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date(now));
  if (which === "hoy") return today;
  return new Date(Date.parse(`${today}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
}

const signed = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(value * 100).toFixed(1).replace(".", ",")} %`;

/** Cómo les ha ido a «Las 6 del día»: una línea para la página. */
export function summaryText(summary: SeisSummary): string {
  if (summary.settled === 0) {
    return summary.picks === 0
      ? "Todavía no hay listas guardadas: la primera queda fija con el próximo corte que tenga partidos."
      : `${summary.picks} guardadas, ninguna jugada todavía.`;
  }
  const expected = summary.expected.toFixed(1).replace(".", ",");
  const { mean, low, high } = summary.roi;
  const range = low != null && high != null ? ` (rango ${signed(low)} a ${signed(high)})` : "";
  return `${summary.settled} jugadas en ${summary.days} ${summary.days === 1 ? "día" : "días"}: ${summary.won} ganadas contra ${expected} esperadas. Resultado por apuesta: ${signed(mean ?? 0)}${range}.`;
}
