import type { ComboBoard, ComboMatch } from "./dto";
import { pct } from "./texto";

/* ---------------------------------------------------------------------------
 * Lo que muestra «El rival marca» (/rival), sin React: partidos de la lista con la probabilidad de que el no
 * favorito haga al menos un gol, separados en tres grupos, y la medición contra los resultados (review.json →
 * rivalGoal).
 * ------------------------------------------------------------------------- */

export type Bucket = { label: string; n: number; expected: number | null; observed: number | null };
export type Track = { n: number; rate: number | null; brier: number | null; brierConstant: number | null; buckets: Bucket[] };
export type RivalMatch = ComboMatch & { rival: NonNullable<ComboMatch["rival"]> };

// Corte por la medición (28 oct 2026, 9.247 partidos): desde 70 % se cumplió ~73 %; 60–70 %, ~64 %; debajo, ~53 % o menos.
export const TIERS = [
  { key: "si", title: "Sí puede marcar", note: "70 % o más. Históricamente se cumplió cerca de 7 de cada 10.", min: 0.7, max: 2 },
  { key: "parejo", title: "Parejo", note: "Entre 60 y 70 %. Se cumplió cerca de 6 de cada 10: casi una moneda.", min: 0.6, max: 0.7 },
  { key: "no", title: "Poco probable", note: "Menos de 60 %. No conviene contar con ese gol.", min: 0, max: 0.6 },
] as const;

/** Tramo de cada fila de la medición. */
const BUCKET_RANGE: Record<string, [number, number]> = {
  "menos de 60 %": [0, 0.6],
  "60–70 %": [0.6, 0.7],
  "70–80 %": [0.7, 0.8],
  "80–90 %": [0.8, 0.9],
};
const TOP_RANGE: [number, number] = [0.9, 1.01];

const fourDecimals = (value: number) => value.toFixed(4).replace(".", ",");

/** Cuota justa: 1 ÷ probabilidad. */
export const fair = (value: number) => (1 / value).toFixed(2).replace(".", ",");

/** La medición de la revisión automática, si la hay. */
export function trackFrom(review: unknown): Track | null {
  return (review as { rivalGoal?: Track } | null)?.rivalGoal ?? null;
}

/** Partidos con «rival marca», del más probable al menos. */
export function rivalRows(board: ComboBoard | null): RivalMatch[] {
  return (board?.matches ?? []).filter((match): match is RivalMatch => Boolean(match.rival)).sort((a, b) => b.rival.p - a.rival.p);
}

/** Los tres grupos, cada uno con sus partidos (en el mismo orden). */
export function tiersOf(rows: RivalMatch[]) {
  return TIERS.map((tier) => ({ ...tier, rows: rows.filter((match) => match.rival.p >= tier.min && match.rival.p < tier.max) }));
}

/** La fila de la medición del tramo de esa probabilidad. */
export function bucketOf(track: Track | null, p: number): Bucket | undefined {
  return track?.buckets.find((bucket) => {
    const [low, high] = BUCKET_RANGE[bucket.label] ?? TOP_RANGE;
    return p >= low && p < high;
  });
}

/** Lo que pasó en el tramo de esa probabilidad («—» sin medición). */
export function observedText(track: Track | null, p: number): string {
  const observed = bucketOf(track, p)?.observed;
  return observed == null ? "—" : pct(observed);
}

/** «¿Se cumple?»: texto y tabla de la medición; null si todavía no hay. */
export function trackText(track: Track | null) {
  if (!track || !(track.n > 0) || track.brier == null || track.brierConstant == null) return null;
  return {
    n: track.n.toLocaleString("es-CO"),
    rate: pct(track.rate ?? 0),
    brier: fourDecimals(track.brier),
    constant: fourDecimals(track.brierConstant),
    rows: track.buckets
      .filter((bucket) => bucket.n > 0)
      .map((bucket) => ({
        label: bucket.label,
        n: bucket.n.toLocaleString("es-CO"),
        expected: bucket.expected == null ? "—" : pct(bucket.expected),
        observed: bucket.observed == null ? "—" : pct(bucket.observed),
      })),
  };
}

/** Resumen arriba de los grupos: cuántos «sí puede marcar» y cuáles. */
export function summaryText(rows: RivalMatch[]): { title: string; body: string } {
  const yes = tiersOf(rows)[0].rows;
  return {
    title: `De ${rows.length} partidos, en ${yes.length} el no favorito sí puede marcar`,
    body:
      yes.length === 0
        ? "Ningún no favorito llega a 70 %: en esta lista no hay un gol del rival con buena probabilidad."
        : yes.map((match) => `${match.rival.team} (${pct(match.rival.p)})`).join(" · "),
  };
}

const sideWord = (match: RivalMatch) => (match.rival.side === "home" ? "local" : "visita");

/** Textos de la tarjeta de un partido. */
export function cardText(match: RivalMatch, track: Track | null) {
  return {
    side: `(${sideWord(match)}, no favorito)`,
    p: pct(match.rival.p),
    fair: fair(match.rival.p),
    observed: observedText(track, match.rival.p),
    favorite: `Favorito: ${match.pick}${match.pickProbability != null ? ` (${pct(match.pickProbability)} de ganar)` : ""}.`,
  };
}

/** Hoja para PDF y Excel. */
export function rivalSheet(rows: RivalMatch[], track: Track | null) {
  return {
    name: "El rival marca",
    headers: ["Grupo", "Inicio", "Competición", "Partido", "No favorito", "Lado", "Marca al menos 1 gol", "Cuota justa", "Pasó (histórico)", "Favorito", "Favorito gana"],
    rows: tiersOf(rows).flatMap((tier) =>
      tier.rows.map((match) => {
        const observed = bucketOf(track, match.rival.p)?.observed;
        return [
          tier.title,
          match.kickoff.slice(0, 16).replace("T", " "),
          match.competition,
          `${match.home} — ${match.away}`,
          match.rival.team,
          sideWord(match),
          pct(match.rival.p),
          Number((1 / match.rival.p).toFixed(2)),
          observed == null ? null : pct(observed),
          match.pick,
          match.pickProbability == null ? null : pct(match.pickProbability),
        ];
      }),
    ),
    note:
      track?.brier != null
        ? `Medido en ${track.n} partidos: el no favorito marcó en el ${pct(track.rate ?? 0)}. Por encima de 80 % la probabilidad exagera. Sin cuotas leídas ni valor medido en este mercado: cada partido por separado, nunca en combinada.`
        : "Sin cuotas leídas ni valor medido en este mercado: cada partido por separado, nunca en combinada.",
  };
}
