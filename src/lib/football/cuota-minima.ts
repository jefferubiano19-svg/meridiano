import type { MatchReading } from "./dto";
import { pct } from "./texto";

/* ---------------------------------------------------------------------------
 * «Cuota 1,20+» (pedido de Jeffer, 17 dic 2026): partidos del día que faltan por jugar cuyo favorito (el resultado
 * más probable de la probabilidad publicada) paga 1,20 o más en alguna de las casas que lee Meridiano.
 * No es «Valor del día»: una cuota de 1,20 o más no dice que valga la pena; cada fila dice si la casa paga por
 * encima o por debajo de la cuota justa (1 ÷ probabilidad). La página src/routes/cuota-minima.tsx solo muestra.
 * ------------------------------------------------------------------------- */

export const CUOTA_MINIMA = 1.2;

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
  const sides: [Side, string][] = [
    ["home", match.home],
    ["draw", "Empate"],
    ["away", match.away],
  ];
  const [pickKey, pick] = sides.reduce((a, b) => (published[b[0]] > published[a[0]] ? b : a));
  const probability = published[pickKey];
  const { odds, house } = bestOdds[pickKey];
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
  };
}

const decimal = (value: number) => value.toFixed(2).replace(".", ",");

/** Textos de una fila. */
export function rowText(row: CuotaRow): { probability: string; odds: string; fair: string; edge: string; above: boolean } {
  const above = row.edge > 0;
  const size = Math.round(Math.abs(row.edge) * 100);
  return {
    probability: pct(row.probability),
    odds: `${decimal(row.odds)} en ${row.house}`,
    fair: decimal(row.fair),
    edge: size === 0 ? "Paga lo mismo que vale" : `Paga ${size} % por ${above ? "encima" : "debajo"} de lo que vale`,
    above,
  };
}
