import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MyBet } from "./mis-apuestas";
import {
  betCardText,
  betFlags,
  betFromForm,
  betGroups,
  betsSheet,
  comparisonText,
  cop,
  emptyForm,
  formFromDraft,
  formNumbers,
  formWarnings,
  houseOption,
  meridianoFrom,
  num,
  pct,
  summaryText,
  tally,
  type BetForm,
} from "./mis-apuestas-resumen";

/* «Mis apuestas» como la ve el usuario: resúmenes, avisos del formulario, etiquetas y textos de cada apuesta. */

const bet = (change: Partial<MyBet> = {}): MyBet => ({
  id: "a",
  date: "2026-11-20",
  match: "Junior — Pasto",
  market: "Resultado (1X2)",
  selection: "Junior",
  house: "Betano",
  odds: 1.9,
  stake: 10000,
  result: "ganada",
  combo: false,
  valor: { house: "Betano", minOdds: 1.85, prob: 0.55, matchId: "x" },
  ...change,
});

// Siguió las reglas y ganó; debajo de la mínima y perdió; otra casa y perdió; combinada ganada; sin valor pendiente;
// empate no válido devuelto.
const BETS: MyBet[] = [
  bet({ id: "b1" }),
  bet({ id: "b2", odds: 1.4, stake: 20000, result: "perdida", valor: { house: "Wplay", minOdds: 1.45, prob: 0.7, matchId: "y" }, house: "Wplay" }),
  bet({ id: "b3", house: "Stake", odds: 2.1, stake: 15000, result: "perdida", valor: { house: "Betano", minOdds: 2, prob: 0.48, matchId: "z" } }),
  bet({ id: "b4", combo: true, legs: 3, odds: 5.2, stake: 5000, valor: null }),
  bet({ id: "b5", valor: null, result: "pendiente", odds: 3.1, stake: 8000 }),
  bet({ id: "b6", result: "devuelta", house: "betano.co", odds: 1.62, stake: 12000, valor: { house: "Betano", minOdds: 1.6, prob: 0.5, matchId: "w" } }),
];

describe("formatos", () => {
  it("pesos, porcentaje con signo y cuota", () => {
    assert.equal(cop(10000), "$10.000");
    assert.equal(cop(-5000.4), "−$5.000");
    assert.equal(cop(0), "$0");
    assert.equal(pct(0.0421), "+4,2 %");
    assert.equal(pct(-0.1), "−10,0 %");
    assert.equal(pct(0), "+0,0 %");
    assert.equal(num(1.855), "1,85");
  });
});

describe("resúmenes", () => {
  it("cuenta solo las resueltas en lo apostado y la ganancia", () => {
    const t = tally(BETS);
    assert.equal(t.n, 6);
    assert.equal(t.settled, 5);
    assert.equal(t.won, 2);
    assert.equal(t.staked, 10000 + 20000 + 15000 + 5000 + 12000);
    assert.ok(Math.abs(t.profit - (9000 - 20000 - 15000 + 21000 + 0)) < 1e-6);
    // «Valor del día» sueltas resueltas y no devueltas: b1, b2, b3.
    assert.equal(t.wonValor, 1);
    assert.ok(Math.abs((t.expected ?? 0) - (0.55 + 0.7 + 0.48)) < 1e-12);
    assert.deepEqual(tally([]), { n: 0, settled: 0, won: 0, staked: 0, profit: 0, wonValor: 0, expected: null });
  });

  it("separa siguiendo las reglas, sin seguirlas, combinadas y debajo de la mínima", () => {
    const groups = betGroups(BETS);
    assert.equal(groups.all.n, 6);
    assert.equal(groups.rules.n, 2); // b1 y b6
    assert.equal(groups.other.n, 4);
    assert.equal(groups.combos.n, 1);
    assert.equal(groups.below.n, 1); // b2
    assert.equal(groups.below.profit, -20000);
  });

  it("tarjeta de resumen con y sin resueltas", () => {
    assert.deepEqual(summaryText(tally([])), { total: "—", counts: "0 anotadas · 0 resueltas", staked: "Apostado (resueltas): $0", valor: null });
    const text = summaryText(tally(BETS));
    assert.equal(text.total, "−$5.000");
    assert.equal(text.counts, "6 anotadas · 5 resueltas · 2 ganadas");
    assert.equal(text.staked, "Apostado (resueltas): $62.000 · retorno −8,1 %");
    assert.equal(text.valor, "En las de «Valor del día» sueltas: 1 ganadas; Meridiano esperaba 1,7.");
  });
});

describe("Tú contra Meridiano", () => {
  const stat = (mean: number | null) => ({ n: 9, mean, low: null, high: null });

  it("lee la regla actual de la revisión automática", () => {
    assert.equal(meridianoFrom(null), null);
    assert.equal(meridianoFrom({ pickRuleV2: {} }), null);
    assert.equal(meridianoFrom({}), null);
    assert.deepEqual(meridianoFrom({ pickRuleV2: { all: { settled: 73, roi: stat(-0.049) } } }), { v2: stat(-0.049), settled: 73 });
  });

  it("líneas con y sin datos", () => {
    const empty = comparisonText(null, betGroups([]));
    assert.deepEqual(empty, {
      meridiano: "sin datos todavía.",
      rules: "ninguna resuelta todavía.",
      other: "ninguna resuelta todavía.",
      combos: null,
      below: null,
    });
    assert.equal(comparisonText({ v2: stat(null), settled: 3 }, betGroups([])).meridiano, "sin datos todavía.");
    assert.equal(comparisonText({ v2: null, settled: 3 }, betGroups([])).meridiano, "sin datos todavía.");
    const text = comparisonText({ v2: stat(-0.031), settled: 69 }, betGroups(BETS));
    assert.equal(text.meridiano, "−3,1 % por apuesta en 69 resueltas (muy pocas para concluir).");
    assert.equal(comparisonText({ v2: stat(0.05), settled: 100 }, betGroups([])).meridiano, "+5,0 % por apuesta en 100 resueltas.");
    assert.equal(text.rules, "+40,9 % sobre lo apostado en 2 resueltas.");
    assert.equal(text.other, "−35,0 % sobre lo apostado en 3 resueltas.");
    assert.equal(text.combos, "Combinadas: 1 (1 ganadas de 1 resueltas, ganancia $21.000). Meridiano no las mide ni las recomienda.");
    assert.equal(text.below, "Debajo de la cuota mínima: 1 (ganancia −$20.000). A esa cuota ya no había valor.");
  });

  it("un grupo con resueltas pero sin monto apostado no da porcentaje", () => {
    const groups = betGroups([]);
    const text = comparisonText(null, { ...groups, rules: { ...groups.rules, settled: 2, staked: 0 } });
    assert.equal(text.rules, "ninguna resuelta todavía.");
  });
});

describe("formulario", () => {
  const form = (change: Partial<BetForm> = {}): BetForm => ({ ...emptyForm("2026-11-23"), ...change });

  it("vacío con la fecha de hoy, la primera casa y el primer mercado", () => {
    assert.deepEqual(emptyForm("2026-11-23"), {
      date: "2026-11-23",
      match: "",
      market: "Resultado (1X2)",
      selection: "",
      house: "Betano",
      odds: 0,
      oddsText: "",
      stake: "",
      combo: false,
      legs: undefined,
      legsText: "",
      valor: null,
    });
  });

  it("desde el borrador de «Valor del día» (la cuota 0 queda vacía)", () => {
    const valor = { house: "Betplay", minOdds: 1.89, prob: 0.545, matchId: "m" };
    const draft = { date: "2026-11-22", match: "A — B", market: "Resultado (1X2)", selection: "A", house: "Betplay", odds: 0, combo: false, valor };
    const out = formFromDraft("2026-11-23", draft);
    assert.equal(out.date, "2026-11-22");
    assert.equal(out.oddsText, "");
    assert.equal(out.stake, "");
    assert.equal(out.valor, valor);
    assert.equal(formFromDraft("2026-11-23", { ...draft, odds: 1.95 }).oddsText, "1.95");
  });

  it("lee cuota con coma y monto con puntos de mil", () => {
    assert.deepEqual(formNumbers(form({ oddsText: "1,85", stake: "10.000" })), { odds: 1.85, stake: 10000 });
    assert.deepEqual(formNumbers(form({ oddsText: "2.5", stake: "1.500,5" })), { odds: 2.5, stake: 1500.5 });
  });

  it("casa del selector: la de la lista sin importar mayúsculas, o «Otra»", () => {
    assert.equal(houseOption("betplay"), "BetPlay");
    assert.equal(houseOption("Codere"), "Otra");
  });

  it("avisos: combinada, debajo de la mínima, otra casa, fuera de «Valor del día»", () => {
    assert.deepEqual(formWarnings(form()), ["No viene de «Valor del día»: cuenta en «sin seguir las reglas»."]);
    assert.deepEqual(formWarnings(form({ combo: true })), [
      "Combinada: la probabilidad de acertar es el producto de cada selección (tres de 60 % = 21,6 %). Meridiano no mide ni recomienda combinadas.",
    ]);
    const valor = { house: "Betplay", minOdds: 1.89, prob: 0.545, matchId: "m" };
    assert.deepEqual(formWarnings(form({ valor, house: "Betplay" })), []);
    assert.deepEqual(formWarnings(form({ valor, house: "BETPLAY", oddsText: "1,885" })), []);
    assert.deepEqual(formWarnings(form({ valor, house: "Stake", oddsText: "1,01" })), [
      "Cuota debajo de la mínima (1,89): esta apuesta ya no tiene valor.",
      "La casa indicada era Betplay: en otra casa la cuota y el valor cambian.",
    ]);
    // Sin cuota escrita (o de 1) no se avisa de la mínima.
    assert.deepEqual(formWarnings(form({ valor, house: "Betplay", oddsText: "1" })), []);
  });

  it("valida el partido, la cuota y el monto antes de guardar", () => {
    assert.deepEqual(betFromForm(form(), "2026-11-23"), { error: "Escribe el partido." });
    assert.deepEqual(betFromForm(form({ match: "  " }), "2026-11-23"), { error: "Escribe el partido." });
    assert.deepEqual(betFromForm(form({ match: "A — B", oddsText: "1" }), "2026-11-23"), { error: "La cuota debe ser mayor que 1." });
    assert.deepEqual(betFromForm(form({ match: "A — B", oddsText: "1,5", stake: "0" }), "2026-11-23"), { error: "Escribe el monto apostado." });
    assert.deepEqual(betFromForm(form({ match: "A — B", oddsText: "1,5", stake: "abc" }), "2026-11-23"), { error: "Escribe el monto apostado." });
  });

  it("un monto de 1 peso ya es un monto", () => {
    const out = betFromForm(form({ match: "A — B", oddsText: "1,5", stake: "1" }), "2026-11-23");
    assert.ok("bet" in out && out.bet.stake === 1);
  });

  it("arma la apuesta pendiente con los textos limpios", () => {
    const out = betFromForm(form({ match: " A — B ", selection: " A ", oddsText: "1,5", stake: "10.000", date: "" }), "2026-11-24");
    assert.deepEqual(out, {
      bet: {
        date: "2026-11-24",
        match: "A — B",
        market: "Resultado (1X2)",
        selection: "A",
        house: "Betano",
        odds: 1.5,
        stake: 10000,
        result: "pendiente",
        combo: false,
        legs: undefined,
        valor: null,
      },
    });
  });

  it("combinada: guarda el número de selecciones desde 2", () => {
    const base = { match: "Combi", oddsText: "5", stake: "5000", combo: true };
    const legsOf = (legsText: string, combo = true) => {
      const out = betFromForm(form({ ...base, combo, legsText }), "2026-11-23");
      return "bet" in out ? out.bet.legs : "error";
    };
    assert.equal(legsOf("3"), 3);
    assert.equal(legsOf("2"), 2);
    assert.equal(legsOf("1"), undefined);
    assert.equal(legsOf(""), undefined);
    assert.equal(legsOf("3", false), undefined);
    const valor = { house: "Betano", minOdds: 2, prob: 0.5, matchId: "m" };
    const withValor = betFromForm(form({ ...base, valor }), "2026-11-23");
    assert.ok("bet" in withValor && withValor.bet.valor === valor);
  });
});

describe("cada apuesta anotada", () => {
  it("etiquetas de aviso", () => {
    assert.deepEqual(betFlags(BETS[0]), []);
    assert.deepEqual(betFlags(BETS[1]), ["Debajo de la mínima"]);
    assert.deepEqual(betFlags(BETS[2]), ["Otra casa"]);
    assert.deepEqual(betFlags(BETS[3]), ["Combinada"]);
    assert.deepEqual(betFlags(BETS[4]), ["Fuera de «Valor del día»"]);
    assert.deepEqual(betFlags(bet({ combo: true })), ["Combinada"]);
    assert.deepEqual(betFlags(bet({ combo: true, odds: 1.5 })), ["Combinada", "Debajo de la mínima"]);
  });

  it("textos de la tarjeta", () => {
    assert.deepEqual(betCardText(BETS[0]), {
      heading: "20/11/2026 · Resultado (1X2)",
      details: "Betano · cuota 1,90 · $10.000",
      profit: "Ganancia $9.000",
      tone: "text-value",
    });
    assert.equal(betCardText(BETS[1]).profit, "Ganancia −$20.000");
    assert.equal(betCardText(BETS[1]).tone, "text-danger");
    assert.equal(betCardText(BETS[3]).details, "Betano · cuota 5,20 · $5.000 · 3 selecciones");
    assert.equal(betCardText(bet({ combo: true })).details, "Betano · cuota 1,90 · $10.000");
    assert.equal(betCardText(bet({ legs: 4 })).details, "Betano · cuota 1,90 · $10.000");
    assert.deepEqual([betCardText(BETS[4]).profit, betCardText(BETS[4]).tone], ["Sin resolver", "text-muted"]);
    assert.equal(betCardText(BETS[5]).tone, "text-value");
  });
});

describe("hoja para PDF y Excel", () => {
  it("una fila por apuesta y el total en la nota", () => {
    const sheet = betsSheet(BETS, tally(BETS));
    assert.equal(sheet.name, "Mis apuestas");
    assert.equal(sheet.headers.length, 14);
    assert.deepEqual(sheet.rows[0], ["2026-11-20", "Junior — Pasto", "Resultado (1X2)", "Junior", "Betano", 1.9, 10000, "ganada", 10000 * (1.9 - 1), "no", "Betano", 1.85, "55.0 %", "sí"]);
    assert.deepEqual(sheet.rows[3].slice(8, 14), [21000, "sí (3)", null, null, null, "no"]);
    assert.equal(betsSheet([bet({ combo: true })], tally([])).rows[0][9], "sí");
    assert.equal(sheet.note, "Resueltas: 5. Apostado: $62.000. Ganancia: −$5.000.");
  });
});
