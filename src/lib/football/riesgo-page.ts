import type { StakeLog } from "../store/session";
import { filterByText } from "./texto";

/* ---------------------------------------------------------------------------
 * Lo que muestra la mesa de riesgo (/riesgo), sin React: filtro del diario, cifras de la simulación y la hoja
 * para PDF y Excel. La simulación es kelly.ts → simulateDrawdown y las pérdidas, session.ts → periodLoss.
 * ------------------------------------------------------------------------- */

/** Lo que la página lee de la sesión guardada. */
export interface RiskSettings {
  bankroll: number;
  currency: string;
  unitPercent: number;
  kellyFraction: number;
  maxStakePercent: number;
  minEv: number;
  minConfidence: string;
  dailyLossLimit: number;
  weeklyLossLimit: number;
}

/** Nombre del partido de un registro (el id si no se encontró). */
export const titleOf = (log: StakeLog, names: Record<string, string>) => names[log.fixtureId] ?? log.fixtureId;

/** Registros del diario que coinciden con lo escrito (partido o mercado, sin mayúsculas). */
export function journalMatches(logs: StakeLog[], query: string, names: Record<string, string>): StakeLog[] {
  return filterByText(logs, query, (log) => `${titleOf(log, names)} ${log.market}`);
}

const whole = (value: number) => `${(value * 100).toFixed(0)}%`;

/** Las cuatro cifras de la simulación. */
export function simText(sim: { p5: number; median: number; p95: number; ruin: number }): { k: string; v: string }[] {
  return [
    { k: "Percentil 5", v: whole(sim.p5) },
    { k: "Mediana", v: whole(sim.median) },
    { k: "Percentil 95", v: whole(sim.p95) },
    { k: "Toque de suelo", v: whole(sim.ruin) },
  ];
}

/** Hoja para PDF y Excel: ajustes, pérdidas, simulación y el diario filtrado. */
export function riskSheet(
  settings: RiskSettings,
  losses: { daily: number; weekly: number },
  sim: { p: number; odds: number },
  logs: StakeLog[],
) {
  return {
    name: "Riesgo",
    headers: ["Campo", "Valor"],
    rows: [
      ["Capital", settings.bankroll],
      ["Divisa", settings.currency],
      ["Unidad %", settings.unitPercent],
      ["Kelly", settings.kellyFraction],
      ["Stake maximo %", settings.maxStakePercent],
      ["VE minimo", settings.minEv],
      ["Confianza minima", settings.minConfidence],
      ["Perdida diaria", settings.dailyLossLimit],
      ["Perdida semanal", settings.weeklyLossLimit],
      ["Perdida del dia", losses.daily],
      ["Perdida de la semana", losses.weekly],
      ["Simulacion p", sim.p],
      ["Simulacion cuota", sim.odds],
      ...logs.map((log) => [`Diario ${log.market}`, `${log.stake} @ ${log.odds} · ${log.result} · ${log.pnl}`]),
    ],
    note: "Meridiano no mueve dinero. La simulación no es un resultado futuro.",
  };
}
