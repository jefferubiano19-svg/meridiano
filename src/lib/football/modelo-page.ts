import type { ModeloBundle } from "./dto";
import type { Light, Review, Stat } from "./review";

/* ---------------------------------------------------------------------------
 * Lo que muestra la página Modelo (/modelo), sin React: estado de los cortes, «¿“Valor del día” gana?», el
 * detalle técnico de la revisión automática (review.json) y la hoja para PDF y Excel.
 * ------------------------------------------------------------------------- */

type LastCut = ModeloBundle["lastCut"];
type Evaluation = Review["evaluation"];

export const LIGHT_TEXT: Record<Light, string> = {
  verde: "Bien",
  amarillo: "Atención",
  rojo: "Falla",
  gris: "Sin muestra",
};

export const LIGHT_CLASS: Record<Light, string> = {
  verde: "text-value",
  amarillo: "text-warn",
  rojo: "text-danger",
  gris: "text-subtle",
};

/** Más de 18 h sin corte: los datos de hoy pueden estar incompletos. */
const STALE_HOURS = 18;
/** Menos de 20 selecciones: muy pocas para concluir. */
const FEW = 20;

const missing = (value: number | null | undefined): value is null | undefined => value == null || !Number.isFinite(value);

/** Número con coma y `digits` decimales; «—» si no hay. */
export function fix(value: number | null | undefined, digits = 4): string {
  return missing(value) ? "—" : value.toFixed(digits).replace(".", ",");
}

/** Igual que fix, con «+» si es positivo. */
export function signed(value: number | null | undefined, digits = 4): string {
  if (missing(value)) return "—";
  return `${value > 0 ? "+" : ""}${fix(value, digits)}`;
}

/** Porcentaje entero: 0,623 → «62 %». */
export function pct(value: number | null | undefined): string {
  return missing(value) ? "—" : `${Math.round(value * 100)} %`;
}

/** «+0,0012 · IC 95 % −0,0003 a +0,0027 · n 512». */
export function interval(stat: Stat): string {
  if (stat.mean == null) return "sin datos";
  if (stat.low == null || stat.high == null) return `${signed(stat.mean)} (n ${stat.n})`;
  return `${signed(stat.mean)} · IC 95 % ${signed(stat.low)} a ${signed(stat.high)} · n ${stat.n}`;
}

export function corteName(value: string | null): string {
  return value === "mediodia" ? "mediodía" : (value ?? "—");
}

export function ci(stat: Stat): string {
  return stat.low == null || stat.high == null ? "—" : `${signed(stat.low, 3)} a ${signed(stat.high, 3)}`;
}

type Reading = "falta" | "mejora" | "empeora" | "igual";

/** Lectura de una diferencia de RPS (negativa = mejora): falta muestra, o el intervalo entero bajo / sobre cero. */
function reading(stat: Stat, minimum: number): Reading {
  if (stat.n < minimum || stat.low == null || stat.high == null) return "falta";
  if (stat.high < 0) return "mejora";
  return stat.low > 0 ? "empeora" : "igual";
}

const WORD: Record<Reading, string> = { falta: "Falta muestra", mejora: "Mejora", empeora: "Empeora", igual: "Igual" };

/** Lectura corta de una diferencia de RPS (columna «Lectura» de las sombras). */
export function word(stat: Stat, minimum: number): string {
  return WORD[reading(stat, minimum)];
}

/** Lectura de una diferencia de RPS en una frase. */
export function verdict(stat: Stat, minimum: number): string {
  const VERDICT: Record<Reading, string> = {
    falta: `Sin conclusión: faltan partidos (mínimo ${minimum}).`,
    mejora: "Mejora: todo el intervalo está bajo cero.",
    empeora: "Empeora: todo el intervalo está sobre cero.",
    igual: "Sin diferencia demostrable: el intervalo cruza el cero.",
  };
  return VERDICT[reading(stat, minimum)];
}

/** Fecha y hora en Bogotá («23 nov, 02:01 p. m.»); «—» sin fecha. */
export function bogotaClock(iso: string | null): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString("es-CO", { timeZone: "America/Bogota", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Horas desde que terminó el último corte (null si no se sabe). */
export function hoursSince(lastCut: LastCut, now: number | null): number | null {
  const finished = Date.parse(lastCut.finishedAtBogota ?? "");
  return now != null && Number.isFinite(finished) ? (now - finished) / 3600000 : null;
}

/** Una sola línea de estado para quien usa la app: lo peor entre cortes, datos y antigüedad. */
export function statusOf(lastCut: LastCut, review: Review | null, hours: number | null): { light: Light; text: string } {
  if (lastCut.fatal) return { light: "rojo", text: "Atención: el último corte se cayó antes de terminar. Los datos pueden estar incompletos." };
  if (hours != null && hours > STALE_HOURS)
    return { light: "rojo", text: `Atención: el último corte fue hace ${Math.floor(hours)} horas. Los datos de hoy pueden estar incompletos.` };
  return reviewStatus(review);
}

function reviewStatus(review: Review | null): { light: Light; text: string } {
  if (review?.cuts.light === "rojo") return { light: "rojo", text: "Atención: faltaron cortes esta semana." };
  if (review?.anomalies.light === "rojo") return { light: "rojo", text: "Atención: hay datos dañados. Revisa el detalle técnico." };
  if (review && review.cuts.done < review.cuts.expected) return { light: "amarillo", text: "Funciona, pero faltó algún corte esta semana." };
  return { light: "verde", text: "Todo normal: los cortes están corriendo y los datos están al día." };
}

/** Color de la línea de estado. */
export function statusClass(light: Light): string {
  if (light === "verde") return "text-value";
  return light === "rojo" ? "text-danger" : "text-warn";
}

/** «Último corte: mediodía, 23 nov, 02:01 p. m. (hace 5 h)». Sin la parte final de los próximos turnos. */
export function lastCutText(lastCut: LastCut, hours: number | null): string {
  const ago = hours != null ? ` (hace ${hours < 1 ? "menos de 1 hora" : `${Math.floor(hours)} h`})` : "";
  return `Último corte: ${corteName(lastCut.corte)}, ${bogotaClock(lastCut.finishedAtBogota)}${ago}.`;
}

/** Resultado en plata con intervalo desde 20 selecciones. */
export function money(stat: Stat): string {
  if (stat.mean == null) return "sin datos";
  const one = (value: number) => (value * 100).toFixed(1).replace(".", ",");
  const ic = stat.low != null && stat.high != null && stat.n >= FEW ? ` (IC 95 % ${one(stat.low)} % a ${one(stat.high)} %)` : "";
  return `${stat.mean >= 0 ? "+" : "−"}${one(Math.abs(stat.mean))} %${ic}${stat.n < FEW ? " — muy pocas para concluir" : ""}`;
}

type Results = { settled: number; roi: Stat; closed: number; clvHouse: Stat; evClose: Stat; verdict: string };

/** «¿“Valor del día” gana?»; null si todavía no se mide. */
export function valueText(review: Review | null) {
  const vr = (review as { pickResults?: Results } | null)?.pickResults;
  if (!vr) return null;
  const fr = (review as { favoriteResults?: { settled: number; roi: Stat } }).favoriteResults;
  return {
    verdict: `${vr.verdict}.`,
    close: `Contra el consenso de cierre (la mejor medida de si había ventaja): ${money(vr.evClose)} por apuesta, en ${vr.closed} selecciones. Contra la misma casa al cierre: ${money(vr.clvHouse)}.`,
    roi: `Resultado real apostando lo mismo a cada selección: ${money(vr.roi)} por apuesta, en ${vr.settled} ya jugadas.`,
    favorite: fr && fr.settled > 0 ? `${money(fr.roi)} por apuesta en ${fr.settled} ya jugados.` : "todavía sin partidos jugados.",
  };
}

/** Las cuatro luces del detalle técnico. */
export function lightCards(review: Review, ev: Evaluation): { label: string; light: Light; detail: string }[] {
  return [
    {
      label: "Cortes (7 días)",
      light: review.cuts.light,
      detail: `${review.cuts.done} de ${review.cuts.expected} turnos hechos · ${review.cuts.late} con más de 15 min de retraso · ${review.cuts.fatal} caídos.`,
    },
    { label: "Precisión", light: ev.light, detail: `${ev.stage}: ${ev.comparable} partidos comparables con el mercado, meta ${ev.goal}.` },
    {
      label: "Datos",
      light: review.anomalies.light,
      detail: `${review.anomalies.items.filter((item) => item.count > 0 && item.key !== "conflictos").length} tipos de anomalía con casos.`,
    },
    {
      label: "Valor (CLV)",
      light: clvLight(review.value),
      detail: `${review.value.marks} marcas, ${review.value.withClose} con cuota de cierre. ${review.value.stage}.`,
    },
  ];
}

/** Valor al cierre: verde con 100+ cierres y todo el intervalo sobre cero; amarillo con 100+; gris antes. */
function clvLight(value: Review["value"]): Light {
  if (value.withClose < 100) return "gris";
  return value.clv.low != null && value.clv.low > 0 ? "verde" : "amarillo";
}

/** Mercado y sombras: la mezcla con el modelo y Wplay como mercado. */
export function marketText(review: Review): { blend: string; wplay: string; excluded: string } {
  const blend = (review as { modelBlend?: { diff: Stat } }).modelBlend;
  const excluded = (review.wplayMarket as { excludedCopied?: number }).excludedCopied;
  return {
    blend: blend
      ? `Mezcla 80 % consenso + 20 % modelo contra el consenso solo: ${interval(blend.diff)}. Positiva: el modelo resta precisión; por eso desde el 15 oct se publica el consenso solo. `
      : "",
    wplay: `${interval(review.wplayMarket.diff)}.`,
    excluded: excluded
      ? ` Se excluyen ${excluded} partidos cuyas cuotas de Wplay eran de otro partido (error de lectura corregido el 14 oct).`
      : "",
  };
}

/** Tablas del detalle técnico. */
export function tables(review: Review, ev: Evaluation) {
  return {
    levels: ev.byLevel.map((row) => [row.level, row.n, fix(row.rpsPublished, 3), row.comparable, signed(row.distance.mean, 3), ci(row.distance)]),
    shadows: review.shadows.map((shadow) => [shadow.label, shadow.diff.n, signed(shadow.diff.mean, 3), ci(shadow.diff), word(shadow.diff, 500)]),
    calibration: review.calibration.map((bin) => [bin.label, bin.n, pct(bin.expected), pct(bin.observed)]),
    cuts: [...review.cuts.list]
      .reverse()
      .map((row) => [
        bogotaClock(row.when),
        corteName(row.corte),
        row.delayMin == null ? "—" : `${row.delayMin} min`,
        row.predictions ?? "—",
        row.withConsensus ?? "—",
        row.failures,
      ]),
  };
}

/** Tabla del Nivel A por liga. */
export function dixonRows(dixon: ModeloBundle["dixon"]): (string | number)[][] {
  return dixon.map((row) => [
    row.league,
    row.published ? "publicado" : "no publicado",
    fix(row.rpsModel, 3),
    fix(row.rpsBaseline, 3),
    fix(row.rpsMarket, 3),
    row.n ?? "—",
  ]);
}

/** «Tablas automáticas: …»; null si no hay. */
export function tablesText(list: ModeloBundle["tables"]): string | null {
  return list.length ? `${list.map((table) => `${table.competition} (${table.teams})`).join(" · ")}.` : null;
}

/** Filas de la hoja para PDF y Excel. */
export function exportRows(lastCut: LastCut, review: Review | null): string[][] {
  const rows: string[][] = [
    ["Último corte", `${corteName(lastCut.corte)} · ${bogotaClock(lastCut.startedAtBogota)}`],
    ["Predicciones del corte", String(lastCut.predictionsSaved ?? "—")],
  ];
  const ev = review?.evaluation;
  if (!review || !ev) return rows;
  return [
    ...rows,
    ["Revisión", review.generatedAt],
    ["Cortes", `${LIGHT_TEXT[review.cuts.light]} · ${review.cuts.done} de ${review.cuts.expected} · ${review.cuts.late} tarde`],
    ["Etapa de evaluación", `${ev.stage} · ${ev.comparable} comparables de ${ev.goal}`],
    ["RPS publicada", fix(ev.rpsPublished)],
    ["RPS consenso", fix(ev.rpsConsensus)],
    ["Distancia publicada − consenso", interval(ev.distance)],
    ["Wplay como mercado (publicada − modelo)", interval(review.wplayMarket.diff)],
    ...review.shadows.map((shadow) => [`Sombra ${shadow.label}`, interval(shadow.diff)]),
    ...review.calibration.map((bin) => [`Calibración ${bin.label}`, `${bin.n} casos · esperado ${pct(bin.expected)} · real ${pct(bin.observed)}`]),
    ...review.anomalies.items.map((item) => [`Anomalía: ${item.label}`, String(item.count)]),
  ];
}
