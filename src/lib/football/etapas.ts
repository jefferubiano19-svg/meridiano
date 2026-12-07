/* Etapas de la medición de las selecciones. El 7 dic 2026 Jeffer pidió empezar de cero con el código nuevo: lo
 * registrado antes de ETAPA2_DESDE quedó archivado sin cambios en data/archivo/etapa1/ (con su resumen) y los
 * registros activos solo guardan lo de la etapa 2. */
import { money } from "./modelo-page";
import type { Stat } from "./review";

export const ETAPA2_DESDE = "2026-12-07T12:00:00-05:00";

export function splitByStage<T extends { savedAt?: string | null }>(picks: readonly T[]): { before: T[]; after: T[] } {
  const since = Date.parse(ETAPA2_DESDE);
  const before: T[] = [];
  const after: T[] = [];
  for (const pick of picks) (Date.parse(pick.savedAt ?? "") >= since ? after : before).push(pick);
  return { before, after };
}

interface StageRule {
  picks: number;
  roi: Stat;
  closed: number;
  evClose: Stat;
  tally: { settled: number; won: number; expected: number };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function ruleLine(label: string, rule: StageRule): string {
  const { settled, won, expected } = rule.tally;
  return (
    `${label}: ${plural(rule.picks, "selección", "selecciones")}, ${plural(settled, "jugada", "jugadas")}, ` +
    `${plural(won, "ganada", "ganadas")} contra ${expected.toFixed(1).replace(".", ",")} esperadas. ` +
    `Resultado por apuesta: ${money(rule.roi)}. Contra el consenso de cierre: ${money(rule.evClose)} (${rule.closed} con cierre).`
  );
}

/** Resumen final de la etapa 1 (data/archivo/etapa1/resumen.json) para la página Modelo. */
export function stageOneText(file: unknown): { v2: string; k: string } | null {
  const summary = file as { valorDelDia?: StageRule; reglaK?: StageRule } | null;
  if (!summary?.valorDelDia || !summary.reglaK) return null;
  return { v2: ruleLine("«Valor del día»", summary.valorDelDia), k: ruleLine("Regla K", summary.reglaK) };
}
