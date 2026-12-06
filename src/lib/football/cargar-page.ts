import type { MatchReading } from "./dto";
import { filterByText } from "./texto";
import type { UploadFicha, UploadReport } from "./upload-sheet";

/* Lo que muestra «Cargar partidos» (/cargar), sin React: archivo aceptado, filtro, textos y la hoja. */

/** Error si el archivo no es Excel ni CSV (null si se acepta). */
export function fileError(name: string): string | null {
  const lower = name.toLowerCase();
  return lower.endsWith(".xlsx") || lower.endsWith(".csv") ? null : "Por ahora solo se aceptan archivos Excel o CSV";
}

/** Fichas cuyo partido o competición contiene lo escrito. */
export function filterFichas(fichas: UploadFicha[], query: string): UploadFicha[] {
  return filterByText(fichas, query, (ficha) => `${ficha.home} ${ficha.away} ${ficha.competition ?? ""}`);
}

/** Fichas publicadas para la hoja de PDF y Excel. */
export function sheetCards(report: UploadReport | null): MatchReading[] {
  return (report?.fichas ?? []).flatMap((ficha) => (ficha.card ? [ficha.card] : []));
}

/** Resumen del archivo leído. */
export function reportText(report: UploadReport): string {
  return `${report.note} Filas de resultados: ${report.readGames}. Partidos a estimar: ${report.readFixtures || report.fichas.length}.`;
}

/** «Liga · Premier · 2026-11-23 15:00». */
export function fichaKicker(ficha: UploadFicha): string {
  return `${ficha.kind} · ${ficha.competition ?? "Competición no publicada"}${ficha.kickoff ? ` · ${ficha.kickoff}` : ""}`;
}

/** Cuota con 3 decimales, o 2 si el tercero es 0. */
function show(n: number): string {
  const text = n.toFixed(3);
  return text.endsWith("0") ? n.toFixed(2) : text;
}

/** Cuotas que traía el archivo: «local 2.10 · empate 3.40 · visita 3.555». */
export function publishedOdds(ficha: UploadFicha): string {
  return [
    ficha.oddsHome != null ? `local ${show(ficha.oddsHome)}` : "",
    ficha.oddsDraw != null ? `empate ${show(ficha.oddsDraw)}` : "",
    ficha.oddsAway != null ? `visita ${show(ficha.oddsAway)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** «Selección leída: Junior · dato del archivo, no verificado local 2.10»; null sin selección. */
export function selectionText(ficha: UploadFicha): string | null {
  if (!ficha.selection) return null;
  const odds = publishedOdds(ficha);
  return `Selección leída: ${ficha.selection}${odds ? ` · dato del archivo, no verificado ${odds}` : ""}`;
}
