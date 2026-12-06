import type { DayBoard, MatchReading } from "./dto";
import { matchesSearch, searchText } from "./search";
import { topMatches } from "./top-leagues";

/* ---------------------------------------------------------------------------
 * Lo que muestra la Agenda (/), sin React: filtros (con cuota, 3+ casas, nivel, «revisar o valor», búsqueda),
 * vista «Mejores ligas», conteos de cada filtro, el resumen de ayer y el texto cuando no queda nada.
 * ------------------------------------------------------------------------- */

export type View = "todos" | "top";

export interface Filters {
  view: View;
  query: string;
  level: string;
  onlyReview: boolean;
  onlyOdds: boolean;
  onlyConsensus: boolean;
}

/** Con menos de 10 partidos con 3+ casas (cuotas aún sin leer) el filtro de consenso no se aplica. */
const MIN_CONSENSUS = 10;
const TOP_COUNT = 20;

export const LEVEL_CHIPS = [
  { key: "todos", label: "Todos" },
  { key: "A", label: "A · liga con modelo propio" },
  { key: "B", label: "B · ratings globales" },
  { key: "C", label: "C · goles recientes" },
  { key: "M", label: "M · solo mercado" },
  { key: "5.4", label: "Selecciones" },
];

/** Todo lo que necesita la Agenda para pintar filtros y partidos. */
export function agendaView(matches: MatchReading[], filters: Filters) {
  const withOdds = matches.filter((match) => match.withOdds).length;
  const consensus = matches.filter((match) => match.consensus).length;
  // Los 20 partidos del día de las competiciones de mayor nivel (top-leagues.ts), en el orden del tablero.
  const topIds = new Set(topMatches(matches, TOP_COUNT).map((match) => match.id));
  const base = filters.view === "top" ? matches.filter((match) => topIds.has(match.id)) : matches;
  const levelCounts: Record<string, number> = {};
  for (const match of base) levelCounts[match.level] = (levelCounts[match.level] ?? 0) + 1;
  const all = filters.view === "todos";
  // Si el corte todavía no leyó cuotas de ningún partido, se muestran todos. En «Mejores ligas» no aplica.
  const oddsFilter = all && filters.onlyOdds && withOdds > 0;
  const consensusFilter = all && filters.onlyConsensus && consensus >= MIN_CONSENSUS;
  return {
    withOdds,
    consensus,
    topCount: topIds.size,
    levelCounts,
    oddsFilter,
    consensusFilter,
    filtered: base.filter((match) => keep(match, filters, oddsFilter, consensusFilter)),
  };
}

function keep(match: MatchReading, filters: Filters, oddsFilter: boolean, consensusFilter: boolean): boolean {
  if (oddsFilter && !match.withOdds) return false;
  if (consensusFilter && !match.consensus) return false;
  return keepChosen(match, filters);
}

/** Nivel, «revisar o valor» y búsqueda. */
function keepChosen(match: MatchReading, filters: Filters): boolean {
  if (filters.level !== "todos" && match.level !== filters.level) return false;
  if (filters.onlyReview && !match.revisar && !match.value) return false;
  const q = filters.query.trim();
  return !q || matchesSearch(q, searchText([match.home, match.away, match.competition, match.homeEs, match.awayEs]));
}

/** Botones de nivel: «Selecciones» solo si hay partidos de selecciones; cada uno con su conteo. */
export function levelChips(levelCounts: Record<string, number>): { key: string; label: string }[] {
  return LEVEL_CHIPS.filter((item) => item.key !== "5.4" || (levelCounts["5.4"] ?? 0) > 0).map((item) => ({
    key: item.key,
    label: item.key === "todos" ? item.label : `${item.label} (${levelCounts[item.key] ?? 0})`,
  }));
}

/** Textos de los botones de cuotas. */
export function oddsChips(view: ReturnType<typeof agendaView>): { consensus: string; odds: string } {
  return {
    consensus: view.consensus >= MIN_CONSENSUS ? `Con 3+ casas · más confiable (${view.consensus})` : "Con 3+ casas (aún sin leer)",
    odds: view.withOdds > 0 ? `Con cuota en casas (${view.withOdds})` : "Con cuota en casas (aún sin leer)",
  };
}

/** Nota de «Mejores ligas». */
export function topNote(size: number): string {
  return `Los ${size === TOP_COUNT ? "20" : size} partidos de hoy de las competiciones de mayor nivel${size < TOP_COUNT ? " (hoy no hay más de esas competiciones)" : ""}.`;
}

/** Texto cuando no queda ningún partido que mostrar. */
export function emptyText(filters: Filters): string {
  if (filters.query.trim() || filters.onlyReview || filters.level !== "todos") return "Ningún partido coincide con el filtro.";
  if (filters.view === "top") return "Hoy no hay partidos de las competiciones de mayor nivel.";
  return "No quedan partidos por jugar hoy. Los finalizados están en Consulta.";
}

/** Resumen de ayer: cuántas veces ganó el favorito contra lo esperado y si está dentro de lo normal (±2 σ). */
export function yesterdayText(yesterday: NonNullable<DayBoard["yesterday"]>): { hits: string; expected: string; verdict: string } {
  const { n, hits, expected } = yesterday;
  const sigma = Math.sqrt(expected * (1 - expected / n));
  const verdict =
    Math.abs(hits - expected) <= 2 * sigma
      ? "Dentro de lo normal: los porcentajes se cumplieron."
      : hits > expected
        ? "Ganaron más favoritos de lo esperado."
        : "Ganaron menos favoritos de lo esperado.";
  return {
    hits: `${hits} de ${n} (${Math.round((hits / n) * 100)} %)`,
    expected: `${expected.toFixed(0)} (${Math.round((expected / n) * 100)} %)`,
    verdict,
  };
}
