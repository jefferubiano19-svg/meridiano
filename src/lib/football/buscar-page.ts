import type { MatchReading, SearchBoard } from "./dto";

/* Lo que muestra «Consulta de partido» (/buscar), sin React: filas de la hoja y textos del resultado. */

/** Máximo de cruces que devuelve la búsqueda. */
const MAX_HITS = 30;

/** Fichas de la hoja: los cruces publicados y, si se calculó, la ficha con el modelo. */
export function sheetRows(board: SearchBoard | null): MatchReading[] {
  return [...(board?.hits ?? []), ...(board?.named ? [board.named] : [])];
}

/** «Ese cruce no está en la agenda el 2026-11-23 en Copa. <nota>». */
export function notFoundText(board: SearchBoard, date: string, competition: string): string {
  return `Ese cruce no está en la agenda${date ? ` el ${date}` : ""}${competition ? ` en ${competition}` : ""}. ${board.note}`;
}

/** «3 cruces publicados.»; con 30, que se afine la búsqueda. */
export function hitsText(count: number): string {
  if (count === MAX_HITS) return "30 cruces. Afina la fecha o la competición.";
  const plural = count === 1 ? "" : "s";
  return `${count} cruce${plural} publicado${plural}.`;
}
