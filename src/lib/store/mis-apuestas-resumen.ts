import { stillValuable } from "../football/mercados";
import { num } from "../football/texto";
import { followedRules, profitOf, type BetDraft, type BetResult, type MyBet } from "./mis-apuestas";

/* ---------------------------------------------------------------------------
 * Lo que muestra «Mis apuestas» (/mis-apuestas), sin React: resúmenes (todas, siguiendo las reglas, sin seguirlas,
 * combinadas, debajo de la mínima), avisos del formulario, validación, etiquetas de cada apuesta y textos. La
 * ganancia de cada apuesta es profitOf y «siguió las reglas» es followedRules (mis-apuestas.ts); la cuota mínima se
 * compara con stillValuable (mercados.ts).
 * ------------------------------------------------------------------------- */

export const HOUSES = ["Betano", "Wplay", "BetPlay", "Stake", "Bwin", "Otra"];
export const MARKETS = ["Resultado (1X2)", "Doble oportunidad", "Empate no válido", "Otro"];
export const RESULTS: { key: BetResult; label: string }[] = [
  { key: "pendiente", label: "Pendiente" },
  { key: "ganada", label: "Ganada" },
  { key: "perdida", label: "Perdida" },
  { key: "devuelta", label: "Devuelta" },
];

export type Stat = { n: number; mean: number | null; low: number | null; high: number | null };

/** Pesos colombianos sin decimales: «$10.000», «−$5.000». */
export const cop = (value: number) => `${value < 0 ? "−" : ""}$${Math.abs(Math.round(value)).toLocaleString("es-CO")}`;
/** Porcentaje con signo: «+4,2 %», «−10,0 %». */
export const pct = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(value * 100).toFixed(1).replace(".", ",")} %`;
export { num } from "../football/texto";

export interface Tally {
  n: number;
  settled: number;
  won: number;
  staked: number;
  profit: number;
  /** En las resueltas de «Valor del día» sueltas: ganadas y esperadas (suma de la probabilidad de Meridiano). */
  wonValor: number;
  expected: number | null;
}

type ValorBet = MyBet & { valor: NonNullable<MyBet["valor"]> };

/** Resumen de un grupo de apuestas: lo apostado y ganado cuenta solo las resueltas. */
export function tally(bets: MyBet[]): Tally {
  const settled = bets.filter((bet) => bet.result !== "pendiente");
  const withProb = settled.filter((bet): bet is ValorBet => Boolean(bet.valor) && !bet.combo && bet.result !== "devuelta");
  return {
    n: bets.length,
    settled: settled.length,
    won: settled.filter((bet) => bet.result === "ganada").length,
    staked: settled.reduce((sum, bet) => sum + bet.stake, 0),
    profit: settled.reduce((sum, bet) => sum + (profitOf(bet) ?? 0), 0),
    wonValor: withProb.filter((bet) => bet.result === "ganada").length,
    expected: withProb.length ? withProb.reduce((sum, bet) => sum + bet.valor.prob, 0) : null,
  };
}

const belowMinimum = (bet: MyBet) => Boolean(bet.valor && !stillValuable(bet.odds, bet.valor.minOdds));

/** Los grupos de la página: todas, siguiendo las reglas, sin seguirlas, combinadas y debajo de la mínima. */
export function betGroups(bets: MyBet[]) {
  return {
    all: tally(bets),
    rules: tally(bets.filter(followedRules)),
    other: tally(bets.filter((bet) => !followedRules(bet))),
    combos: tally(bets.filter((bet) => bet.combo)),
    below: tally(bets.filter(belowMinimum)),
  };
}

/** Tarjeta de resumen de un grupo. */
export function summaryText(t: Tally): { total: string; counts: string; staked: string; valor: string | null } {
  const roi = t.staked ? t.profit / t.staked : null;
  return {
    total: t.settled ? cop(t.profit) : "—",
    counts: `${t.n} anotadas · ${t.settled} resueltas${t.settled ? ` · ${t.won} ganadas` : ""}`,
    staked: `Apostado (resueltas): ${cop(t.staked)}${roi != null ? ` · retorno ${pct(roi)}` : ""}`,
    valor:
      t.expected != null
        ? `En las de «Valor del día» sueltas: ${t.wonValor} ganadas; Meridiano esperaba ${t.expected.toFixed(1).replace(".", ",")}.`
        : null,
  };
}

export type Meridiano = { v2: Stat | null; settled: number } | null;

/** Resultado de la regla actual de «Valor del día» que trae la revisión automática (review.json). */
export function meridianoFrom(review: unknown): Meridiano {
  const all = (review as { pickRuleV2?: { all?: { settled: number; roi: Stat } } } | null)?.pickRuleV2?.all;
  return all ? { v2: all.roi, settled: all.settled } : null;
}

/** «Tú contra Meridiano»: una línea para Meridiano y una por cada grupo tuyo. */
export function comparisonText(meridiano: Meridiano, groups: ReturnType<typeof betGroups>) {
  return {
    meridiano: meridianoLine(meridiano),
    rules: yourLine(groups.rules),
    other: yourLine(groups.other),
    combos: groups.combos.n
      ? `Combinadas: ${groups.combos.n} (${groups.combos.won} ganadas de ${groups.combos.settled} resueltas, ganancia ${cop(groups.combos.profit)}). Meridiano no las mide ni las recomienda.`
      : null,
    below: groups.below.n
      ? `Debajo de la cuota mínima: ${groups.below.n} (ganancia ${cop(groups.below.profit)}). A esa cuota ya no había valor.`
      : null,
  };
}

function meridianoLine(meridiano: Meridiano): string {
  const mean = meridiano?.v2?.mean;
  if (meridiano == null || mean == null) return "sin datos todavía.";
  return `${pct(mean)} por apuesta en ${meridiano.settled} resueltas${meridiano.settled < 100 ? " (muy pocas para concluir)" : ""}.`;
}

function yourLine(t: Tally): string {
  if (!t.settled || !t.staked) return "ninguna resuelta todavía.";
  return `${pct(t.profit / t.staked)} sobre lo apostado en ${t.settled} resueltas.`;
}

/** Lo que el formulario guarda mientras el usuario escribe (cuota, monto y selecciones como texto). */
export type BetForm = BetDraft & { stake: string; oddsText: string; legsText: string };

export function emptyForm(today: string): BetForm {
  return {
    date: today,
    match: "",
    market: MARKETS[0],
    selection: "",
    house: HOUSES[0],
    odds: 0,
    oddsText: "",
    stake: "",
    combo: false,
    legs: undefined,
    legsText: "",
    valor: null,
  };
}

/** Formulario con el borrador que dejó «Valor del día». */
export function formFromDraft(today: string, draft: BetDraft): BetForm {
  return { ...emptyForm(today), ...draft, oddsText: draft.odds ? String(draft.odds) : "", legsText: "" };
}

/** Cuota y monto como números: «1,85» → 1,85; «10.000» → 10000. */
export function formNumbers(form: BetForm): { odds: number; stake: number } {
  return {
    odds: Number(form.oddsText.replace(",", ".")),
    stake: Number(form.stake.replace(/\./g, "").replace(",", ".")),
  };
}

/** La opción de casa que muestra el selector (una casa que no está en la lista se ve como «Otra»). */
export function houseOption(house: string): string {
  return HOUSES.find((item) => item.toLowerCase() === house.toLowerCase()) ?? "Otra";
}

/** Avisos del formulario antes de guardar. */
export function formWarnings(form: BetForm): string[] {
  const { odds } = formNumbers(form);
  const warnings: string[] = [];
  if (form.combo)
    warnings.push(
      "Combinada: la probabilidad de acertar es el producto de cada selección (tres de 60 % = 21,6 %). Meridiano no mide ni recomienda combinadas.",
    );
  if (form.valor && odds > 1 && !stillValuable(odds, form.valor.minOdds))
    warnings.push(`Cuota debajo de la mínima (${num(form.valor.minOdds)}): esta apuesta ya no tiene valor.`);
  if (form.valor && form.house.toLowerCase() !== form.valor.house.toLowerCase())
    warnings.push(`La casa indicada era ${form.valor.house}: en otra casa la cuota y el valor cambian.`);
  if (!form.valor && !form.combo) warnings.push("No viene de «Valor del día»: cuenta en «sin seguir las reglas».");
  return warnings;
}

/** La apuesta lista para guardar, o el primer dato que falta. */
export function betFromForm(form: BetForm, today: string): { error: string } | { bet: Omit<MyBet, "id"> } {
  const { odds, stake } = formNumbers(form);
  if (!form.match.trim()) return { error: "Escribe el partido." };
  if (!(odds > 1)) return { error: "La cuota debe ser mayor que 1." };
  if (!(stake > 0)) return { error: "Escribe el monto apostado." };
  const legs = Number(form.legsText);
  return {
    bet: {
      date: form.date || today,
      match: form.match.trim(),
      market: form.market,
      selection: form.selection.trim(),
      house: form.house,
      odds,
      stake,
      result: "pendiente",
      combo: form.combo,
      legs: form.combo && legs >= 2 ? legs : undefined,
      valor: form.valor ?? null,
    },
  };
}

/** Etiquetas de aviso de una apuesta anotada (vacío si no hay nada que avisar). */
export function betFlags(bet: MyBet): string[] {
  const below = belowMinimum(bet);
  return [
    bet.combo ? "Combinada" : null,
    below ? "Debajo de la mínima" : null,
    bet.valor && !followedRules(bet) && !bet.combo && !below ? "Otra casa" : null,
    !bet.valor && !bet.combo ? "Fuera de «Valor del día»" : null,
  ].filter((flag): flag is string => Boolean(flag));
}

/** Textos de la tarjeta de una apuesta anotada. */
export function betCardText(bet: MyBet) {
  const profit = profitOf(bet);
  return {
    heading: `${bet.date.split("-").reverse().join("/")} · ${bet.market}`,
    details: `${bet.house} · cuota ${num(bet.odds)} · ${cop(bet.stake)}${bet.combo && bet.legs ? ` · ${bet.legs} selecciones` : ""}`,
    profit: profit == null ? "Sin resolver" : `Ganancia ${cop(profit)}`,
    tone: profit == null ? "text-muted" : profit >= 0 ? "text-value" : "text-danger",
  };
}

/** Hoja para PDF y Excel con todas las apuestas anotadas. */
export function betsSheet(bets: MyBet[], all: Tally) {
  return {
    name: "Mis apuestas",
    headers: [
      "Fecha",
      "Partido",
      "Mercado",
      "Selección",
      "Casa",
      "Cuota",
      "Monto",
      "Resultado",
      "Ganancia",
      "Combinada",
      "Casa indicada",
      "Cuota mínima",
      "Probabilidad Meridiano",
      "¿Siguió las reglas?",
    ],
    rows: bets.map((bet) => [
      bet.date,
      bet.match,
      bet.market,
      bet.selection,
      bet.house,
      Number(bet.odds.toFixed(2)),
      bet.stake,
      bet.result,
      profitOf(bet),
      bet.combo ? `sí${bet.legs ? ` (${bet.legs})` : ""}` : "no",
      bet.valor?.house ?? null,
      bet.valor ? Number(bet.valor.minOdds.toFixed(2)) : null,
      bet.valor ? `${(bet.valor.prob * 100).toFixed(1)} %` : null,
      followedRules(bet) ? "sí" : "no",
    ]),
    note: `Resueltas: ${all.settled}. Apostado: ${cop(all.staked)}. Ganancia: ${cop(all.profit)}.`,
  };
}
