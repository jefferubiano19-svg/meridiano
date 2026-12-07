/* Textos de la regla K EN PRUEBA para la página Modelo (data/valor-k.json, escrito por scripts/regla-k.mjs). */
import { money } from "./modelo-page";
import type { Stat } from "./review";

export interface RuleKSummary {
  picks: number;
  tally: { settled: number; won: number; expected: number };
  roi: Stat;
  closed: number;
  evClose: Stat;
}

/** Resumen de data/valor-k.json; null si el archivo no trae la medición. */
export function ruleKSummary(file: unknown): RuleKSummary | null {
  const k = file as { picks?: unknown[]; results?: { roi?: Stat; closed?: number; evClose?: Stat }; tally?: RuleKSummary["tally"] } | null;
  if (!Array.isArray(k?.picks) || !k.results?.roi || !k.results.evClose || !k.tally) return null;
  return { picks: k.picks.length, tally: k.tally, roi: k.results.roi, closed: k.results.closed ?? 0, evClose: k.results.evClose };
}

const decimal = (value: number) => value.toFixed(1).replace(".", ",");

/** Textos de la sección; null si no hay archivo. */
export function ruleKText(k: RuleKSummary | null) {
  if (!k) return null;
  const { settled, won, expected } = k.tally;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const played = settled
    ? `${plural(settled, "jugada", "jugadas")}: ${plural(won, "ganada", "ganadas")} contra ${decimal(expected)} esperadas.`
    : "ninguna jugada todavía.";
  return {
    count: `${plural(k.picks, "selección registrada", "selecciones registradas")} desde el 06/12/2026; ${played}`,
    close: `Contra el consenso de cierre, por apuesta: ${money(k.evClose)} (${k.closed} con cierre).`,
    roi: `Resultado por apuesta, apostando lo mismo a cada una: ${money(k.roi)} (${plural(settled, "jugada", "jugadas")}).`,
    warning:
      "No es para apostar: se mide aparte y se decide con la misma regla que «Valor del día» (300 y 500 jugadas). Regla de Kaunitz, Zhong y Kreiner (2017): probabilidad = 1 / promedio de las cuotas de 3+ casas; se marca si la mejor cuota supera 1 / (probabilidad − 0,05).",
  };
}

/** Valor de cada regla contra el cierre de Pinnacle (data/pinnacle.json); null si todavía no hay cierres. */
export function pinnacleText(file: unknown): { v2: string; k: string } | null {
  const summary = (file as { summary?: { v2?: Stat; k?: Stat } } | null)?.summary;
  if (!summary?.v2 || !summary.k || summary.v2.n + summary.k.n === 0) return null;
  const line = (label: string, edge: Stat) =>
    edge.mean == null ? `${label}: sin cierres de Pinnacle todavía.` : `${label}, por apuesta: ${money(edge)} (${edge.n} con cierre de Pinnacle).`;
  return { v2: line("«Valor del día»", summary.v2), k: line("Regla K", summary.k) };
}
