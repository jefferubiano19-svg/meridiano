import { MISSING, type ComboBoard, type ComboMatch } from "./dto";
import { boardDayLabel, formatPct } from "./format";

/* ---------------------------------------------------------------------------
 * Lo que muestran «Partido hoy» y «Partido» (lista de hasta 20 partidos sueltos), sin React: puesto de cada
 * partido, filtro, orden, grupos «confiables» y «menos seguros», avance de la lista fija e historial.
 * Modo «seguro»: cada partido como «favorito o empate»; modo «gana»: gana el favorito.
 * ------------------------------------------------------------------------- */

export type Mode = "seguro" | "gana";
export type Order = "rank" | "time";
export type Which = "hoy" | "manana";

export const JOINT_NOTE =
  "Acertar los 20 a la vez es casi imposible y el margen de la casa se multiplica en cada partido";

/** Favorito de 60 % o más: «confiable». */
const STRONG = 0.6;

const SCALES: { size: number; one: string; many: string }[] = [
  { size: 1e3, one: "mil", many: "mil" },
  { size: 1e6, one: "millón", many: "millones" },
  { size: 1e9, one: "mil millones", many: "mil millones" },
  { size: 1e12, one: "billón", many: "billones" },
];

/** Escala de un número («mil», «millones»…) y el número en esa escala; level −1 = sin escala. */
function scaled(count: number): { level: number; shown: number } {
  let level = -1;
  let shown = count;
  for (const [index, scale] of SCALES.entries()) {
    if (count < scale.size) break;
    shown = Math.round(count / scale.size);
    level = index;
  }
  // Redondear puede dar «1000 mil»: se pasa a la escala siguiente.
  if (shown >= 1000 && level >= 0 && level < SCALES.length - 1) return { level: level + 1, shown: Math.round(shown / 1000) };
  return { level, shown };
}

/** «aprox. 1 en 3 millones»: cada cuántas veces se acertaría la lista completa. */
export function formatJoint(p: number): string {
  if (!(p > 0) || !Number.isFinite(p)) return MISSING;
  const { level, shown } = scaled(Math.max(1, Math.round(1 / p)));
  if (level < 0) return `aprox. 1 en ${shown}`;
  return `aprox. 1 en ${shown} ${shown === 1 ? SCALES[level].one : SCALES[level].many}`;
}

/** Probabilidad del lado en el modo elegido («seguro» usa «favorito o empate» si lo hay). */
export function probOf(match: ComboMatch, mode: Mode): number | null {
  return mode === "seguro" ? (match.favOrDraw ?? match.pickProbability) : match.pickProbability;
}

/** Cómo terminó el partido en el modo elegido. */
const outcomeOf = (match: ComboMatch, mode: Mode) => (mode === "seguro" ? match.outcomeSafe : match.outcome);

/** Puesto de 1 a N: 1 es el lado más probable de la lista. Sin probabilidad, al final; empate: el que empieza antes. */
export function ranksOf(matches: ComboMatch[], mode: Mode): Map<string, number> {
  const sorted = [...matches].sort((a, b) => (probOf(b, mode) ?? -1) - (probOf(a, mode) ?? -1) || a.kickoff.localeCompare(b.kickoff));
  return new Map(sorted.map((match, index) => [match.id, index + 1]));
}

/** Partidos que se muestran: filtro por texto (equipos, liga, lado) y orden por puesto o por hora. */
export function listMatches(matches: ComboMatch[], query: string, order: Order, ranks: Map<string, number>): ComboMatch[] {
  const q = query.trim().toLowerCase();
  const list = q ? matches.filter((match) => `${match.home} ${match.away} ${match.competition} ${match.pick}`.toLowerCase().includes(q)) : matches;
  const rankOf = (match: ComboMatch) => ranks.get(match.id) ?? 99;
  return [...list].sort((a, b) => (order === "rank" ? rankOf(a) - rankOf(b) : a.kickoff.localeCompare(b.kickoff)));
}

/** Encabezado: «lun 23 nov · partidos sueltos» y el título de la página. */
export function headingText(which: Which, day: string): { kicker: string; title: string; dayWord: string } {
  const label = day ? boardDayLabel(day) : "";
  return {
    kicker: `${day ? label : "Día en Bogotá"} · partidos sueltos`,
    title: which === "hoy" ? "Partido hoy" : day ? `Partido ${label}` : "Partido",
    dayWord: which === "hoy" ? "hoy" : "ese día",
  };
}

const oneDecimal = (value: number) => value.toFixed(1).replace(".", ",");

/** Avance de la lista fija de hoy en el modo elegido. */
export function frozenText(frozen: NonNullable<ComboBoard["frozen"]>, mode: Mode): string {
  if (frozen.settled === 0) return "Todavía no termina ningún partido.";
  if (mode === "seguro")
    return `Favorito o empate: van ${frozen.hitsSafe} aciertos de ${frozen.settled} terminados (esperado ${oneDecimal(frozen.expectedSafe)}).`;
  return `Gana el favorito: van ${frozen.hits} aciertos de ${frozen.settled} terminados (esperado ${oneDecimal(frozen.expected)}).`;
}

/** «Solo confiables (60 %+): 7 de 8.» entre los ya terminados; null si ninguno terminó. */
export function strongText(matches: ComboMatch[], mode: Mode): string | null {
  const strong = matches.filter((match) => (match.pickProbability ?? 0) >= STRONG && outcomeOf(match, mode) != null);
  if (!strong.length) return null;
  const ok = strong.filter((match) => outcomeOf(match, mode) === "acierto").length;
  return `Solo confiables (60 %+): ${ok} de ${strong.length}.`;
}

/** De dónde salen los partidos del día. */
export function poolText(board: ComboBoard): string {
  return board.withOdds
    ? `En el día hay ${board.pool} partidos por jugar con cuota en casas de apuestas.`
    : `Para este día todavía no hay cuotas leídas: se toman los ${board.pool} partidos por jugar con probabilidad.`;
}

/** Probabilidad conjunta de la lista. */
export function jointText(joint: number | null): string {
  return joint == null ? MISSING : formatJoint(joint);
}

/** Filas del historial de la lista («¿Cómo le fue … los días anteriores?»). */
export function historyRows(history: NonNullable<ComboBoard["history"]>): { day: string; cells: string[] }[] {
  return history.map((row) => ({
    day: row.day,
    cells: [
      boardDayLabel(row.day),
      `${row.hits} de ${row.settled}${row.settled ? ` (${formatPct(row.hits / row.settled, 0)})` : ""}`,
      oneDecimal(row.expected),
      `${row.hitsSafe} de ${row.settled}${row.expectedSafe != null ? ` (esp. ${oneDecimal(row.expectedSafe)})` : ""}`,
      row.strong.settled ? `${row.strong.hits} de ${row.strong.settled} · con empate ${row.strong.hitsSafe}` : "—",
      String(row.legs - row.settled),
    ],
  }));
}

/** Los dos grupos de la lista; un grupo sin partidos no se muestra. */
export function groupsOf(matches: ComboMatch[]) {
  return [
    {
      key: "fuertes",
      title: "Confiables · favorito de 60 % o más",
      note: "Del 6 al 8 nov el favorito de este grupo ganó 50 de 56; con «favorito o empate», 54 de 56.",
      list: matches.filter((match) => (match.pickProbability ?? 0) >= STRONG),
    },
    {
      key: "debiles",
      title: "Menos seguros · favorito de menos de 60 %",
      note: "Completan los 20. Aquí el favorito falla cerca de la mitad de las veces: úsalos con cuidado.",
      list: matches.filter((match) => (match.pickProbability ?? 0) < STRONG),
    },
  ].filter((group) => group.list.length > 0);
}

const fairText = (p: number) => (1 / p).toFixed(2).replace(".", ",");

/** Línea de cada partido: ✔/✘, el lado con su cuota justa y «favorito o empate». */
export function extraText(match: ComboMatch, mode: Mode): string {
  const outcome = outcomeOf(match, mode);
  return [
    outcome === "acierto" ? "✔ Acertó" : outcome === "fallo" ? "✘ Falló" : "",
    match.pickProbability == null
      ? `Lado ${match.pick}: ${MISSING}`
      : `Lado ${match.pick}: ${formatPct(match.pickProbability, 1)} · cuota justa ${fairText(match.pickProbability)}`,
    match.favOrDraw != null ? `${match.pick} o empate: ${formatPct(match.favOrDraw, 1)} · cuota justa ${fairText(match.favOrDraw)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Nota de la hoja para PDF y Excel. */
export function sheetNote(joint: number | null): string {
  return `Probabilidad conjunta ${jointText(joint)}. ${JOINT_NOTE}`;
}

/** Agrega puesto, lado y probabilidad del lado al principio de cada fila de la hoja. */
export function withRankColumns<S extends { headers: string[]; rows: unknown[][] }>(
  sheet: S,
  matches: ComboMatch[],
  ranks: Map<string, number>,
): S {
  return {
    ...sheet,
    headers: ["Puesto", "Lado", "Probabilidad del lado", ...sheet.headers],
    rows: sheet.rows.map((row, index) => {
      const match = matches[index];
      return [ranks.get(match.id) ?? null, match.pick, match.pickProbability == null ? null : formatPct(match.pickProbability, 1), ...row];
    }),
  };
}
