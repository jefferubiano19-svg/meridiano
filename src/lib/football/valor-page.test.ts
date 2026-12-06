import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MatchReading } from "./dto";
import { consensusFromOffers } from "./valor";
import { minOdds } from "./mercados";
import {
  draftOf,
  houseName,
  housesRead,
  money,
  NO_RECORDS,
  nowText,
  readNote,
  recheck,
  recordLines,
  recordsFrom,
  rowLabel,
  sameMatchCount,
  slipMarket,
  valorRows,
  valorSheet,
  type Pick,
  type Row,
} from "./valor-page";

/* «Valor del día» como lo ve el usuario: qué tarjetas salen, en qué orden, si siguen con valor y qué dicen. */

const NOW = Date.parse("2026-11-22T20:00:00Z");

function match(over: Partial<MatchReading> = {}): MatchReading {
  return {
    id: "m1",
    href: "/agenda/m1",
    home: "Local",
    away: "Visita",
    competition: "LIGA",
    kickoff: "2026-11-22T18:30:00-05:00",
    status: "por-jugar",
    homeScore: null,
    awayScore: null,
    published: { home: 0.5, draw: 0.27, away: 0.23 },
    model: null,
    consensus: { home: 0.5, draw: 0.27, away: 0.23 },
    level: "A",
    confidence: "media",
    revisar: false,
    value: null,
    // Local paga 2,12 con 50 %: +6 % por apuesta. Empate y visita no tienen valor.
    bestOdds: {
      home: { house: "betano.co", odds: 2.12 },
      draw: { house: "wplay.co", odds: 3.5 },
      away: { house: "bwin.co", odds: 4 },
      houses: 5,
      margin: 0.02,
      readAt: "2026-11-22T12:40:00-05:00",
    },
    ...over,
  };
}

const offers = (...rows: number[][]) => rows.map((odds, index) => ({ house: ["Betano", "Wplay", "Bwin", "Stake"][index], odds }));

describe("valorRows: qué selecciones salen", () => {
  it("una selección 1X2 con valor sale con puesto 1 de 1, del corte y sin lectura nueva", () => {
    const rows = valorRows([match()], NOW, "rank");
    assert.equal(rows.length, 1);
    const [row] = rows;
    assert.equal(row.pick.market, "1x2");
    assert.equal(row.pick.outcomeIndex, 0);
    assert.equal(row.pick.house, "betano.co");
    assert.equal(row.pick.odds, 2.12);
    assert.ok(Math.abs(row.pick.ev - 0.06) < 1e-9);
    assert.equal(row.pick.pDraw, 0);
    assert.equal(row.rank, 1);
    assert.equal(row.total, 1);
    assert.equal(row.source, "corte");
    assert.equal(row.now, null);
  });

  it("no salen partidos empezados, sin consenso, sin mejor cuota o que empiezan en 10 minutos o menos", () => {
    const soon = new Date(NOW + 10 * 60 * 1000).toISOString();
    const later = new Date(NOW + 10 * 60 * 1000 + 1).toISOString();
    assert.deepEqual(valorRows([match({ status: "finalizado" })], NOW, "rank"), []);
    assert.deepEqual(valorRows([match({ kickoff: soon })], NOW, "rank"), []);
    assert.equal(valorRows([match({ kickoff: later })], NOW, "rank").length, 1);
    assert.deepEqual(valorRows([match({ consensus: null })], NOW, "rank"), []);
    assert.deepEqual(valorRows([match({ bestOdds: null })], NOW, "rank"), []);
  });

  it("agrega empate no válido del corte; doble oportunidad ya no (regla del 6 dic 2026)", () => {
    const double = {
      readAt: "2026-11-22T12:41:00-05:00",
      // 1X = 77 %: a 1,40 daría +7,8 %, pero la doble oportunidad salió de «Valor del día».
      // Empate no válido local: 0,5 × 1,60 + 0,27 − 1 = +7 %.
      dc: offers([1.4, 1.2, 1.5], [1.3, 1.2, 1.5], [1.3, 1.2, 1.5]),
      dnb: offers([1.6, 3], [1.5, 3], [1.5, 3]),
    };
    const rows = valorRows([match({ double })], NOW, "rank");
    const kinds = rows.map((row) => `${row.pick.market}-${row.pick.outcomeIndex}`).sort();
    assert.deepEqual(kinds, ["1x2-0", "dnb-0"]);
    const dnb = rows.find((row) => row.pick.market === "dnb")!;
    assert.equal(dnb.pick.pDraw, 0.27);
    assert.equal(sameMatchCount(rows, dnb), 2);
  });

  it("ordena por probabilidad (empate: primero el que empieza antes) y «Por hora» por inicio", () => {
    const a = match({ id: "a", kickoff: "2026-11-23T02:00:00Z" });
    const b = match({ id: "b", kickoff: "2026-11-23T01:00:00Z" });
    const c = match({
      id: "c",
      kickoff: "2026-11-23T00:30:00Z",
      consensus: { home: 0.45, draw: 0.3, away: 0.25 },
      bestOdds: { ...match().bestOdds!, home: { house: "Stake", odds: 2.4 } },
    });
    const byRank = valorRows([a, b, c], NOW, "rank");
    assert.deepEqual(byRank.map((row) => [row.match.id, row.rank, row.total]), [["b", 1, 3], ["a", 2, 3], ["c", 3, 3]]);
    const byTime = valorRows([a, b, c], NOW, "time");
    assert.deepEqual(byTime.map((row) => [row.match.id, row.rank]), [["c", 3], ["b", 1], ["a", 2]]);
  });

  it("las que perdieron el valor van al final, sin puesto, y no cuentan en el total", () => {
    const lost = match({
      id: "lost",
      kickoff: "2026-11-23T00:00:00Z",
      consensus: { home: 0.6, draw: 0.22, away: 0.18 },
      bestOdds: { ...match().bestOdds!, home: { house: "Stake", odds: 1.75 } },
      current: { readAt: "2026-11-22T16:00:00-05:00", offers: offers([1.5, 4, 6], [1.5, 4, 6], [1.5, 4, 6]) },
    });
    const rows = valorRows([lost, match()], NOW, "time");
    assert.deepEqual(rows.map((row) => [row.match.id, row.rank, row.total, row.now?.still]), [["m1", 1, 1, undefined], ["lost", null, 1, false]]);
  });

  it("suma las de la búsqueda de cada hora que no salen con la cuota del corte", () => {
    const hour = { market: "1x2" as const, outcomeIndex: 2 as const, prob: 0.41, pDraw: 0, house: "Stake", odds: 2.6, ev: 0.066, readAt: "2026-11-22T14:24:00-05:00" };
    const repeated = { ...hour, outcomeIndex: 0 as const, prob: 0.5 };
    const dnb = { ...hour, market: "dnb" as const, outcomeIndex: 0 as const, prob: 0.5, pDraw: 0.25, odds: 1.6 };
    const rows = valorRows([match({ hourPicks: [hour, repeated, dnb] })], NOW, "rank");
    assert.equal(rows.length, 3);
    const found = rows.filter((row) => row.source === "hora");
    assert.deepEqual(found.map((row) => `${row.pick.market}-${row.pick.outcomeIndex}`).sort(), ["1x2-2", "dnb-0"]);
    const away = found.find((row) => row.pick.market === "1x2")!;
    assert.equal(away.foundAt, "2026-11-22T14:24:00-05:00");
    assert.ok(Math.abs(away.pick.fair - 1 / 0.41) < 1e-12);
    assert.ok(Math.abs(away.pick.minOdds - 1.03 / 0.41) < 1e-12);
    const draw = found.find((row) => row.pick.market === "dnb")!;
    assert.ok(Math.abs(draw.pick.fair - 0.75 / 0.5) < 1e-12);
    assert.ok(Math.abs(draw.pick.minOdds - 0.78 / 0.5) < 1e-12);
  });

  it("sin partidos no hay filas", () => {
    assert.deepEqual(valorRows([], NOW, "rank"), []);
  });
});

describe("recheck: ¿sigue con valor con la lectura de cada hora?", () => {
  const pick1x2: Pick = { market: "1x2", outcomeIndex: 0, prob: 0.5, pDraw: 0, house: "betano.co", odds: 2.12, ev: 0.06, fair: 2, minOdds: 2.06 };
  const fresh = "2026-11-22T16:24:00-05:00";

  it("sin lectura nueva, o con una más vieja que la del corte, no dice nada", () => {
    assert.equal(recheck(match(), pick1x2), null);
    const old = match({ current: { readAt: "2026-11-22T12:00:00-05:00", offers: offers([2, 3.4, 4], [2, 3.4, 4], [2, 3.4, 4]) } });
    assert.equal(recheck(old, pick1x2), null);
    const same = match({ current: { readAt: "2026-11-22T12:40:00-05:00", offers: offers([2, 3.4, 4], [2, 3.4, 4], [2, 3.4, 4]) } });
    assert.equal(recheck(same, pick1x2), null);
  });

  it("con la hora dada (búsqueda de cada hora) compara contra esa hora y no contra el corte", () => {
    const m = match({ current: { readAt: "2026-11-22T13:00:00-05:00", offers: offers([2.1, 3.4, 3.8], [2, 3.4, 4], [2, 3.4, 4]) } });
    assert.notEqual(recheck(m, pick1x2), null);
    assert.equal(recheck(m, pick1x2, "2026-11-22T13:30:00-05:00"), null);
  });

  it("sin hora del corte cualquier lectura cuenta como nueva", () => {
    const m = match({
      bestOdds: { ...match().bestOdds!, readAt: null },
      current: { readAt: fresh, offers: offers([2.1, 3.4, 3.8], [2, 3.4, 4], [2, 3.4, 4]) },
    });
    assert.equal(recheck(m, pick1x2)?.readAt, fresh);
  });

  it("si la mejor casa de ahora paga la mínima de ahora o más, sigue con valor (también por encima de +15 %)", () => {
    const current = { readAt: fresh, offers: offers([2.6, 3.0, 3.0], [2.0, 3.4, 3.6], [2.0, 3.4, 3.6]) };
    const now = recheck(match({ current }), pick1x2)!;
    const probs = consensusFromOffers(current.offers)!;
    assert.equal(now.house, "Betano");
    assert.equal(now.odds, 2.6);
    assert.equal(now.minOdds, minOdds({ market: "1x2", outcomeIndex: 0 }, probs));
    assert.ok(probs[0] * 2.6 - 1 > 0.15, "la cuota pasa del +15 %");
    assert.equal(now.still, true);
  });

  it("si la mejor cuota queda debajo de la mínima, ya no tiene valor", () => {
    const current = { readAt: fresh, offers: offers([1.9, 3.4, 4], [1.9, 3.4, 4], [1.9, 3.4, 4]) };
    const now = recheck(match({ current }), pick1x2)!;
    assert.equal(now.still, false);
    assert.equal(now.odds, 1.9);
    assert.ok(now.minOdds > 1.9);
  });

  it("si sigue saliendo como selección, sigue con valor", () => {
    const current = { readAt: fresh, offers: offers([2.2, 3.2, 3.6], [2.0, 3.4, 3.6], [2.0, 3.4, 3.6]) };
    assert.equal(recheck(match({ current }), pick1x2)?.still, true);
  });

  it("con menos de 3 casas no hay consenso y no dice nada", () => {
    const current = { readAt: fresh, offers: offers([2.2, 3.4, 4], [2.0, 3.4, 4]) };
    assert.equal(recheck(match({ current }), pick1x2), null);
  });

  it("mercados dobles: necesita la lectura doble de ahora y usa su columna (empate no válido visita = 2.ª)", () => {
    const dnbAway: Pick = { ...pick1x2, market: "dnb", outcomeIndex: 2, prob: 0.23, pDraw: 0.27, house: "Stake", odds: 3.4 };
    const base = { readAt: fresh, offers: offers([2, 3.4, 4], [2, 3.4, 4], [2, 3.4, 4]) };
    assert.equal(recheck(match({ current: base }), dnbAway), null);
    const withDouble = { ...base, double: { dc: offers([1.3, 1.2, 1.9]), dnb: offers([1.5, 3.1], [1.4, 3.3], [1.45, 2.9]) } };
    const now = recheck(match({ double: { readAt: "2026-11-22T12:40:00-05:00", dc: [], dnb: [] }, current: withDouble }), dnbAway)!;
    assert.equal(now.house, "Wplay");
    assert.equal(now.odds, 3.3);
    const dcX2: Pick = { ...pick1x2, market: "dc", outcomeIndex: 2, prob: 0.5 };
    const dc = recheck(match({ current: withDouble }), dcX2)!;
    assert.equal(dc.odds, 1.9);
    const empty = { ...base, double: { dc: [], dnb: [] } };
    assert.equal(recheck(match({ current: empty }), dcX2), null);
  });

  it("con 3 casas cuyas cuotas no tienen margen positivo no hay consenso", () => {
    const current = { readAt: fresh, offers: offers([3.5, 3.5, 3.5], [3.5, 3.5, 3.5], [3.5, 3.5, 3.5]) };
    assert.equal(recheck(match({ current }), pick1x2), null);
  });

  it("con dos casas iguales en la mejor cuota nombra la primera; una cuota de 1 también cuenta", () => {
    const current = { readAt: fresh, offers: offers([2.0, 3.4, 3.6], [2.0, 3.4, 3.6], [1.95, 3.5, 3.6]) };
    assert.equal(recheck(match({ current }), pick1x2)?.house, "Betano");
    const dnbHome: Pick = { ...pick1x2, market: "dnb", outcomeIndex: 0 };
    const one = { ...current, double: { dc: [], dnb: offers([1, 1]) } };
    assert.deepEqual(recheck(match({ current: one }), dnbHome)?.odds, 1);
  });

  it("sin casas en la columna no dice nada", () => {
    const dnbHome: Pick = { ...pick1x2, market: "dnb", outcomeIndex: 0 };
    const current = { readAt: fresh, offers: offers([2, 3.4, 4], [2, 3.4, 4], [2, 3.4, 4]), double: { dc: [], dnb: [] } };
    assert.equal(recheck(match({ current }), dnbHome), null);
  });
});

describe("textos de cada tarjeta", () => {
  const [row] = valorRows([match()], NOW, "rank");

  it("nombre de la selección con los nombres en español si los hay", () => {
    assert.equal(rowLabel(row), "Local");
    assert.equal(rowLabel({ ...row, match: match({ homeEs: "Local ES", awayEs: "Visita ES" }) }), "Local ES");
    assert.equal(rowLabel({ ...row, pick: { ...row.pick, market: "dc", outcomeIndex: 2 }, match: match({ awayEs: "Visita ES" }) }), "Empate o Visita ES");
  });

  it("casas leídas según el mercado", () => {
    assert.equal(housesRead(row), 5);
    assert.equal(housesRead({ ...row, match: match({ bestOdds: null }) }), "—");
    const double = { readAt: null, dc: offers([1, 1, 1], [1, 1, 1]), dnb: offers([1, 1]) };
    const dcRow: Row = { ...row, match: match({ double }), pick: { ...row.pick, market: "dc" } };
    assert.equal(housesRead(dcRow), 2);
    assert.equal(housesRead({ ...dcRow, pick: { ...row.pick, market: "dnb" } }), 1);
    assert.equal(housesRead({ ...dcRow, match: match() }), "—");
    assert.equal(housesRead({ ...dcRow, match: match(), pick: { ...row.pick, market: "dnb" } }), "—");
    assert.equal(housesRead({ ...dcRow, match: match({ double: { readAt: null, dc: [], dnb: [] } }) }), 0);
    assert.equal(housesRead({ ...row, match: match({ bestOdds: { ...match().bestOdds!, houses: 0 } }) }), 0);
  });

  it("de dónde salió la cuota y cuándo se relee", () => {
    assert.equal(readNote(row), "Cuota leída en el último corte (12:40); se relee cada hora. Verifica que siga igual en la casa.");
    assert.equal(
      readNote({ ...row, match: match({ bestOdds: { ...match().bestOdds!, readAt: null } }), now: { readAt: "x", still: true, house: "h", odds: 2, minOdds: 2 } }),
      "Cuota leída en el último corte; arriba, la lectura más reciente. Verifica que siga igual en la casa.",
    );
    assert.equal(
      readNote({ ...row, source: "hora", foundAt: "2026-11-22T14:24:00-05:00" }),
      "Encontrada en la búsqueda de cada hora (14:24); se relee cada hora. Verifica que siga igual en la casa.",
    );
    assert.equal(readNote({ ...row, source: "hora" }), "Encontrada en la búsqueda de cada hora (); se relee cada hora. Verifica que siga igual en la casa.");
    const dc: Row = { ...row, pick: { ...row.pick, market: "dc" }, match: match({ double: { readAt: "2026-11-22T12:41:00-05:00", dc: [], dnb: [] } }) };
    assert.match(readNote(dc), /^Cuota leída en el último corte \(12:41\)/);
    assert.match(readNote({ ...dc, match: match() }), /^Cuota leída en el último corte; se relee/);
    assert.match(readNote({ ...row, match: match({ bestOdds: null }) }), /^Cuota leída en el último corte; se relee/);
  });

  it("cuota vigente", () => {
    assert.deepEqual(nowText({ readAt: "2026-11-22T16:24:49-05:00", still: true, house: "betano.co", odds: 1.9, minOdds: 1.886 }), {
      title: "Cuota vigente (16:24):",
      body: "1,90 en betano · mínima 1,89. Sigue con valor.",
    });
    assert.equal(nowText({ readAt: "2026-11-22T16:24:49-05:00", still: false, house: "Stake", odds: 1.5, minOdds: 1.6 }).body, "1,50 en Stake · mínima 1,60. Ya no tiene valor: no se apuesta.");
  });

  it("casa sin dominio", () => {
    assert.equal(houseName("stake.latam"), "stake");
    assert.equal(houseName("Wplay.CO"), "Wplay");
    assert.equal(houseName("Betplay"), "Betplay");
  });

  it("selección para «Revisar en Apuesta»: 1X2 y doble oportunidad; empate no válido no", () => {
    const base = row.pick;
    assert.equal(slipMarket({ ...base, outcomeIndex: 0 }), "home");
    assert.equal(slipMarket({ ...base, outcomeIndex: 1 }), "draw");
    assert.equal(slipMarket({ ...base, outcomeIndex: 2 }), "away");
    assert.equal(slipMarket({ ...base, market: "dc", outcomeIndex: 0 }), "1X");
    assert.equal(slipMarket({ ...base, market: "dc", outcomeIndex: 1 }), "12");
    assert.equal(slipMarket({ ...base, market: "dc", outcomeIndex: 2 }), "X2");
    assert.equal(slipMarket({ ...base, market: "dnb", outcomeIndex: 0 }), null);
  });

  it("borrador de «Mis apuestas» con la casa, la mínima y la probabilidad", () => {
    assert.deepEqual(draftOf(row), {
      date: "2026-11-22",
      match: "Local — Visita",
      market: "Resultado (1X2)",
      selection: "Local",
      house: "betano",
      odds: 0,
      combo: false,
      valor: { house: "betano", minOdds: row.pick.minOdds, prob: 0.5, matchId: "m1" },
    });
  });
});

describe("mediciones («¿Han ganado hasta ahora?»)", () => {
  const stat = (n: number, mean: number | null, low: number | null = null, high: number | null = null) => ({ n, mean, low, high });
  const result = (settled: number, roi = stat(settled, 0.042, -0.1, 0.2)) => ({ settled, roi, closed: 5, evClose: stat(30, -0.01, -0.03, 0.01), verdict: "sin conclusión" });

  it("plata por apuesta con intervalo desde 20, «muy pocas» antes, y sin datos", () => {
    assert.equal(money(undefined), "sin datos todavía");
    assert.equal(money(stat(3, null)), "sin datos todavía");
    assert.equal(money(stat(19, 0.128, -0.1, 0.3)), "+12,8 % por apuesta en 19 (muy pocas para concluir)");
    assert.equal(money(stat(20, -0.049)), "−4,9 % por apuesta en 20 (muy pocas para concluir)");
    assert.equal(money(stat(25, -0.049, -0.268)), "−4,9 % por apuesta en 25 (muy pocas para concluir)");
    assert.equal(money(stat(73, -0.049, -0.268, 0.169)), "−4,9 % por apuesta (IC 95 % -26,8 % a 16,9 %, 73 selecciones)");
    assert.equal(money(stat(20, 0, 0, 0)), "+0,0 % por apuesta (IC 95 % 0,0 % a 0,0 %, 20 selecciones)");
  });

  it("lee la revisión automática y tolera que falte", () => {
    assert.deepEqual(recordsFrom(null), NO_RECORDS);
    assert.deepEqual(recordsFrom({}), NO_RECORDS);
    const v2 = result(73);
    const review = {
      pickResults: result(200),
      pickRuleV2: { all: v2, byMarket: [{ market: "dc", results: result(31) }], bySource: [{ source: "hora", results: result(11) }] },
      pickTiers: [{ key: "media", all: result(1) }, { key: "alta", all: result(39) }],
    };
    const records = recordsFrom(review);
    assert.equal(records.v2, v2);
    assert.equal(records.all?.settled, 200);
    assert.equal(records.alta?.settled, 39);
    assert.equal(records.byMarket.length, 1);
    assert.equal(records.bySource.length, 1);
    assert.deepEqual(recordsFrom({ pickRuleV2: { all: v2, byMarket: [] } }).bySource, []);
    assert.deepEqual(recordsFrom({ pickRuleV2: {} }), NO_RECORDS);
    assert.equal(recordsFrom({ pickTiers: [{ key: "media", all: result(1) }] }).alta, null);
  });

  it("textos con y sin mediciones", () => {
    assert.deepEqual(recordLines(NO_RECORDS), { v2: "se mide desde el próximo corte.", lines: [], before: "sin datos", all: "sin datos" });
    const records = recordsFrom({
      pickResults: result(200),
      pickRuleV2: {
        all: result(73),
        byMarket: [{ market: "1x2", results: result(31) }, { market: "dnb", results: result(11, stat(11, 0.128)) }],
        bySource: [{ source: "corte", results: result(62) }, { source: "hora", results: result(11) }],
      },
      pickTiers: [{ key: "alta", all: result(39) }],
    });
    const lines = recordLines(records);
    assert.equal(lines.v2, "73 resueltas · resultado +4,2 % por apuesta (IC 95 % -10,0 % a 20,0 %, 73 selecciones) · contra el cierre −1,0 % por apuesta (IC 95 % -3,0 % a 1,0 %, 30 selecciones).");
    assert.deepEqual(lines.lines, [
      "Resultado (1X2): 31 resueltas · +4,2 % por apuesta (IC 95 % -10,0 % a 20,0 %, 31 selecciones)",
      "Empate no válido: 11 resueltas · +12,8 % por apuesta en 11 (muy pocas para concluir)",
      "Encontradas en el corte: 62 resueltas · +4,2 % por apuesta (IC 95 % -10,0 % a 20,0 %, 62 selecciones)",
      "Encontradas en la búsqueda de cada hora: 11 resueltas · +4,2 % por apuesta en 11 (muy pocas para concluir)",
    ]);
    assert.equal(lines.before, "+4,2 % por apuesta (IC 95 % -10,0 % a 20,0 %, 39 selecciones)");
    assert.equal(lines.all, "+4,2 % por apuesta (IC 95 % -10,0 % a 20,0 %, 200 selecciones); contra el cierre −1,0 % por apuesta (IC 95 % -3,0 % a 1,0 %, 30 selecciones)");
    // Sin mercados no se muestra la lista (tampoco la de origen).
    assert.deepEqual(recordLines({ ...records, byMarket: [] }).lines, []);
  });
});

describe("hoja para PDF y Excel", () => {
  it("una fila por selección con puesto, cuotas redondeadas y la lectura vigente", () => {
    const dnbRow: Row = {
      match: match({ id: "d", home: "Casa", away: "Fuera" }),
      pick: { market: "dnb", outcomeIndex: 2, prob: 0.413, pDraw: 0.266, house: "stake.latam", odds: 1.954, ev: 0.0723, fair: 1.776, minOdds: 1.8456 },
      rank: null,
      source: "hora",
      now: { readAt: "2026-11-22T16:24:49-05:00", still: false, house: "betano.co", odds: 1.8, minOdds: 1.85 },
    };
    const [row] = valorRows([match()], NOW, "rank");
    const sheet = valorSheet([row, dnbRow], null);
    assert.equal(sheet.name, "Valor del día");
    assert.equal(sheet.headers.length, 15);
    assert.deepEqual(sheet.rows[0], [1, "2026-11-22T18:30".replace("T", " "), "LIGA", "Local — Visita", "Resultado (1X2)", "Local", "betano", 2.12, Number(row.pick.minOdds.toFixed(2)), "50,0 %", null, 2, 6, null, null]);
    assert.deepEqual(sheet.rows[1], [null, "2026-11-22 18:30", "LIGA", "Casa — Fuera", "Empate no válido", "Fuera (empate no válido)", "stake", 1.95, 1.85, "41,3 %", "26,6 %", 1.78, 7.2, "1,80 en betano (16:24)", "no"]);
    assert.equal(sheet.rows.length, 2);
    assert.equal(
      sheet.note,
      "Reglas: 40 % o más de probabilidad; solo en la casa indicada, a la cuota mínima o más; sola, nunca en combinada; una por partido. ",
    );
    const v2 = { settled: 9, roi: { n: 9, mean: 0.1, low: null, high: null }, closed: 0, evClose: { n: 0, mean: null, low: null, high: null }, verdict: "falta muestra" };
    assert.match(valorSheet([], v2).note, /una por partido\. Regla actual: falta muestra\. Resultado: \+10,0 % por apuesta en 9 \(muy pocas para concluir\)\.$/);
    assert.equal(valorSheet([{ ...dnbRow, now: { ...dnbRow.now!, still: true } }], null).rows[0][14], "sí");
  });
});
