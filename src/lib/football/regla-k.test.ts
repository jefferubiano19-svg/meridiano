import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cleanOffers, K_ALPHA, kPicks, kTally, newKRows } from "./regla-k";

/* Regla K (en prueba desde el 6 dic 2026), de Kaunitz, Zhong y Kreiner (2017): la probabilidad de cada resultado es
 * 1 / media de las cuotas de las casas; se apuesta si la mejor cuota supera 1 / (probabilidad − 0,05). */

const offers = (...rows: number[][]) => rows.map((odds, index) => ({ house: `C${index}`, odds }));

describe("filas de casa incoherentes", () => {
  it("quita la casa cuyas cuotas son de otro partido o están mal leídas", () => {
    const rows = offers([2.65, 3.5, 2.52], [2.7, 3.55, 2.52], [1.19, 6.8, 14], [2.45, 3.5, 2.4], [2.6, 3.55, 2.45]);
    assert.deepEqual(cleanOffers(rows).map((row) => row.house), ["C0", "C1", "C3", "C4"]);
  });
  it("deja las casas que solo difieren un poco", () => {
    const rows = offers([2.0, 3.4, 3.8], [2.1, 3.3, 3.6], [1.95, 3.5, 3.9]);
    assert.equal(cleanOffers(rows).length, 3);
  });
  it("deja una casa con el favorito más marcado si sigue a menos de 0,15 de las demás", () => {
    assert.equal(cleanOffers(offers([2.0, 3.4, 3.8], [2.1, 3.3, 3.6], [1.95, 3.5, 3.9], [1.3, 2.6, 5.5])).length, 4);
    assert.equal(cleanOffers(offers([2.0, 3.4, 3.8], [2.1, 3.3, 3.6], [1.95, 3.5, 3.9], [1.3, 2.6, 3.8])).length, 4);
  });
  it("quita la casa que solo se aleja en el local o solo en el empate", () => {
    assert.equal(cleanOffers(offers([2.0, 3.4, 3.8], [2.1, 3.3, 3.6], [1.95, 3.5, 3.9], [1.3, 4.5, 5.5])).length, 3);
    assert.equal(cleanOffers(offers([2.0, 3.4, 3.8], [2.1, 3.3, 3.6], [1.95, 3.5, 3.9], [3.4, 2.6, 5.5])).length, 3);
  });
  it("con un número par de casas para comparar usa el punto medio de las dos centrales", () => {
    assert.equal(cleanOffers(offers([2, 3.4, 3.8], [1.5, 3.4, 2], [1.5, 3.4, 2], [1.5, 3.4, 2.6], [1.5, 3.4, 4.6])).length, 5);
  });
  it("ignora filas sin las 3 cuotas o con una cuota de 1 o menos", () => {
    const rows = [...offers([1.1, 8, 15], [1.12, 7.5, 14], [1.08, 8.5, 16]), { house: "X", odds: [1, 9, 17] }, { house: "Y", odds: [1.1, 8] }, { house: "W", odds: [1.1, 8, 15, 4] }];
    assert.deepEqual(cleanOffers(rows).map((row) => row.house), ["C0", "C1", "C2"]);
  });
  it("con menos de 3 casas no puede comparar y no quita nada", () => {
    assert.equal(cleanOffers(offers([1.2, 6, 14], [2.6, 3.5, 2.5])).length, 2);
  });
});

describe("selecciones de la regla K", () => {
  it("apuesta cuando la mejor cuota supera 1 / (p − 0,05)", () => {
    assert.equal(K_ALPHA, 0.05);
    // visita: media 3,0 → p = 0,333; umbral 1 / 0,2833 = 3,53; una casa paga 3,6
    const [pick] = kPicks(offers([2.3, 3.3, 2.7], [2.3, 3.3, 2.7], [2.25, 3.4, 3.6]));
    assert.equal(pick.outcomeIndex, 2);
    assert.equal(pick.house, "C2");
    assert.equal(pick.odds, 3.6);
    assert.ok(Math.abs(pick.prob - 1 / 3) < 1e-12);
    assert.ok(Math.abs(pick.minOdds - 1 / (1 / 3 - 0.05)) < 1e-12);
  });
  it("también apuesta al local y al empate", () => {
    const [home] = kPicks(offers([2.7, 3.3, 2.3], [2.7, 3.3, 2.3], [3.6, 3.4, 2.25]));
    assert.equal(home.outcomeIndex, 0);
    assert.equal(home.house, "C2");
    const [draw, ...rest] = kPicks(offers([2.3, 3.3, 2.7], [2.3, 3.3, 2.7], [2.25, 4.6, 2.6]));
    assert.equal(draw.outcomeIndex, 1);
    assert.equal(draw.odds, 4.6);
    assert.equal(rest.length, 0);
  });
  it("una cuota justo en el umbral no apuesta", () => {
    assert.deepEqual(kPicks(offers([2.0, 3.4, 3.5], [2.0, 3.4, 3.5], [1.9, 3.5, 5.0])), []);
  });
  it("no apuesta si la mejor cuota no llega al umbral", () => {
    assert.deepEqual(kPicks(offers([2.3, 3.3, 2.7], [2.3, 3.3, 2.7], [2.25, 3.4, 3.4])), []);
  });
  it("necesita 3 casas coherentes", () => {
    assert.deepEqual(kPicks(offers([2.3, 3.3, 2.7], [2.25, 3.4, 3.6])), []);
    assert.deepEqual(kPicks(offers([2.3, 3.3, 2.7], [2.25, 3.4, 3.6], [1.19, 6.8, 14])), []);
  });
  it("una fila incoherente no genera selección aunque pague mucho", () => {
    const picks = kPicks(offers([2.65, 3.5, 2.52], [2.7, 3.55, 2.52], [1.19, 6.8, 14], [2.45, 3.5, 2.4], [2.6, 3.55, 2.45]));
    assert.ok(picks.every((pick) => pick.house !== "C2"));
  });
  it("si dos casas empatan en la mejor cuota, queda la primera", () => {
    const [pick] = kPicks(offers([2.3, 3.3, 2.5], [2.25, 3.4, 3.6], [2.3, 3.3, 3.6], [2.3, 3.3, 2.5], [2.3, 3.3, 2.5]));
    assert.equal(pick?.house, "C1");
  });
});

describe("registro de la regla K", () => {
  const now = Date.parse("2026-12-06T12:00:00-05:00");
  const agenda = new Map([
    ["A", ["A", "2026-12-06T18:00:00-05:00", "COLOMBIA: Liga", "Local A", "Visita A", "por-jugar"] as const],
    ["B", ["B", "2026-12-06T13:00:00-05:00", "COLOMBIA: Liga", "Local B", "Visita B", "por-jugar"] as const],
    ["C", ["C", "2026-12-06T18:00:00-05:00", "COLOMBIA: Liga", "Local C", "Visita C", "finalizado"] as const],
  ]);
  const books = [
    { house: "Wplay.co", odds: [2.3, 3.3, 2.7] },
    { house: "Betano.co", odds: [2.3, 3.3, 2.7] },
    { house: "Stake.latam", odds: [2.25, 3.4, 3.6] },
    { house: "bet365.us", odds: [9, 9, 9] },
  ];
  const read = (matchId: string, readAt: string, source: "corte" | "hora" = "corte") => ({ matchId, readAt, source, books });

  it("registra la selección con el partido, la casa sin dominio y su valor", () => {
    const [row, ...rest] = newKRows([read("A", "2026-12-06T11:00:00-05:00")], agenda, new Set(), now, "S");
    assert.equal(rest.length, 0);
    assert.equal(row.matchId, "A");
    assert.equal(row.home, "Local A");
    assert.equal(row.away, "Visita A");
    assert.equal(row.competition, "COLOMBIA: Liga");
    assert.equal(row.kickoff, "2026-12-06T18:00:00-05:00");
    assert.equal(row.market, "1x2");
    assert.equal(row.outcomeIndex, 2);
    assert.equal(row.house, "Stake");
    assert.equal(row.odds, 3.6);
    assert.ok(Math.abs(row.ev - (3.6 / 3 - 1)) < 1e-12);
    assert.equal(row.readAt, "2026-12-06T11:00:00-05:00");
    assert.equal(row.savedAt, "S");
    assert.equal(row.source, "corte");
    assert.equal(row.rule, "k");
  });

  it("no registra partidos a 130 min o menos, ya jugados, fuera de la agenda ni repetidos", () => {
    const reads = [read("B", "2026-12-06T11:00:00-05:00"), read("C", "2026-12-06T11:00:00-05:00"), read("Z", "2026-12-06T11:00:00-05:00")];
    assert.deepEqual(newKRows(reads, agenda, new Set(), now, "S"), []);
    assert.deepEqual(newKRows([read("A", "2026-12-06T11:00:00-05:00")], agenda, new Set(["A|2"]), now, "S"), []);
  });

  it("no registra un partido que empieza justo en 130 min", () => {
    const at130 = new Map([["A", ["A", "2026-12-06T14:10:00-05:00", "L", "H", "V", "por-jugar"] as const]]);
    assert.deepEqual(newKRows([read("A", "2026-12-06T11:00:00-05:00")], at130, new Set(), now, "S"), []);
  });
  it("con dos lecturas a la misma hora queda la primera", () => {
    const flat = { ...read("A", "2026-12-06T11:00:00-05:00", "hora"), books: books.map((book) => ({ ...book, odds: [2.3, 3.3, 2.7] })) };
    assert.equal(newKRows([read("A", "2026-12-06T11:00:00-05:00"), flat], agenda, new Set(), now, "S").length, 1);
    assert.deepEqual(newKRows([flat, read("A", "2026-12-06T11:00:00-05:00")], agenda, new Set(), now, "S"), []);
  });
  it("usa la lectura más reciente de cada partido", () => {
    const old = { ...read("A", "2026-12-05T20:00:00-05:00"), books: books.map((book) => ({ ...book, odds: [2.3, 3.3, 2.7] })) };
    const rows = newKRows([read("A", "2026-12-06T11:00:00-05:00", "hora"), old], agenda, new Set(), now, "S");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].source, "hora");
    assert.deepEqual(newKRows([old, { ...read("A", "2026-12-06T09:00:00-05:00"), books: old.books }], agenda, new Set(), now, "S"), []);
  });
});

describe("ganadas contra esperadas de la regla K", () => {
  const agenda = new Map([
    ["A", ["A", "2026-12-06T18:00:00-05:00", "L", "H", "V", "finalizado", 2, 1] as const],
    ["B", ["B", "2026-12-06T18:00:00-05:00", "L", "H", "V", "finalizado", 0, 0] as const],
    ["C", ["C", "2026-12-06T18:00:00-05:00", "L", "H", "V", "por-jugar", null, null] as const],
  ]);
  it("cuenta solo los partidos finalizados con marcador", () => {
    const picks = [
      { matchId: "A", outcomeIndex: 0, prob: 0.5 },
      { matchId: "B", outcomeIndex: 2, prob: 0.3 },
      { matchId: "C", outcomeIndex: 1, prob: 0.25 },
      { matchId: "Z", outcomeIndex: 1, prob: 0.25 },
    ];
    const tally = kTally(picks, agenda);
    assert.equal(tally.settled, 2);
    assert.equal(tally.won, 1);
    assert.ok(Math.abs(tally.expected - 0.8) < 1e-12);
  });
  it("no cuenta un partido finalizado sin marcador ni uno en juego con marcador", () => {
    const more = new Map([
      ["D", ["D", "2026-12-06T18:00:00-05:00", "L", "H", "V", "finalizado", null, null] as const],
      ["E", ["E", "2026-12-06T18:00:00-05:00", "L", "H", "V", "en-juego", 1, 0] as const],
      ["F", ["F", "2026-12-06T18:00:00-05:00", "L", "H", "V", "finalizado", 1, null] as const],
    ]);
    const picks = ["D", "E", "F"].map((matchId) => ({ matchId, outcomeIndex: 0, prob: 0.5 }));
    assert.deepEqual(kTally(picks, more), { settled: 0, won: 0, expected: 0 });
  });
  it("el empate gana si se apostó al empate", () => {
    assert.equal(kTally([{ matchId: "B", outcomeIndex: 1, prob: 0.3 }], agenda).won, 1);
    assert.equal(kTally([{ matchId: "A", outcomeIndex: 2, prob: 0.3 }], agenda).won, 0);
  });
});
