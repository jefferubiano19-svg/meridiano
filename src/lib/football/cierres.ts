/* ---------------------------------------------------------------------------
 * Cuotas de cierre (data/cierres.json): con ellas se mide si «Valor del día» le gana al cierre.
 * Hasta el 6 dic 2026 se borraban a los 30 días y la medición perdía las selecciones viejas (de 221 cierres el 23 nov
 * a 150 el 29 nov). Ahora se guardan para siempre las de partidos con selección o marca registrada; las demás, 30
 * días. Las que se borraron antes se restauraron del historial de git en data/cierres-historico.json (no lo escribe
 * nadie más) y la revisión lee los dos.
 * ------------------------------------------------------------------------- */

export const CLOSING_DAYS = 30;

export type ClosingRows = Record<string, { kickoff?: string } & Record<string, unknown>>;

/** Deja los cierres de partidos con selección o marca (`measured`) y los de los últimos 30 días. */
export function keepClosings<T extends ClosingRows>(byMatch: T, measured: ReadonlySet<string>, now: number): T {
  const since = now - CLOSING_DAYS * 24 * 3600 * 1000;
  return Object.fromEntries(
    Object.entries(byMatch).filter(([id, row]) => measured.has(id) || Date.parse(row?.kickoff ?? "") >= since),
  ) as T;
}

/** Junta los cierres restaurados con los vivos; si un partido está en los dos, manda el vivo. */
export function mergeClosings<T extends ClosingRows>(restored: T, live: T): T {
  return { ...restored, ...live };
}
