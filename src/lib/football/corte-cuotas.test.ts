import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { consensusTargets, doubleTargets, keptLiteOdds, playable, updateWplay, type TargetsInput, type WplayEntry } from "./corte-cuotas";
import type { LiteRow } from "./lite";

/* Pasos de cuotas del corte: qué cuotas de Wplay se guardan y qué partidos se leen para el consenso y los dobles. */

const lite = (id: string, over: Partial<LiteRow> = {}): LiteRow => ({ league: "SPAIN: LaLiga", clock: "15:00", home: `L${id}`, away: `V${id}`, id, klass: "sched", score: "-:-", suspended: false, odds: null, ...over });
const NOW = Date.parse("2026-11-23T12:00:00-05:00");

describe("fútbol que el motor modela", () => {
  it("fuera futsal, playa, fútbol 7, Kings League, juveniles y reservas", () => {
    assert.equal(playable(lite("a")), true);
    for (const league of ["WORLD: Kings League", "SPAIN: Futsal", "BRAZIL: Fútbol Playa", "X: Fútbol 7", "ENGLAND: U21 League", "SPAIN: Juvenil A", "ARG: Reserva"]) assert.equal(playable(lite("a", { league })), false, league);
    assert.equal(playable(lite("a", { home: "Boca Sub-20" })), false);
    assert.equal(playable(lite("a", { away: "Team U19" })), false);
  });
});

describe("cuotas de Wplay de la Lite de hoy", () => {
  it("se guardan las de partidos por empezar con margen de 0 a 15 %", () => {
    const rows = [lite("a", { odds: [2, 3.4, 3.6] }), lite("b", { odds: [2, 4, 4] }), lite("c", { odds: [1.5, 2, 2] }), lite("d", { odds: [2.2, 3.6, 3.8] }), lite("e", { odds: [2, 3.4, 3.6], klass: "live" }), lite("f")];
    assert.deepEqual(keptLiteOdds(rows), { kept: { a: [2, 3.4, 3.6], b: [2, 4, 4] }, discarded: 3 });
  });
});

const targets = (over: Partial<TargetsInput>) =>
  consensusTargets({ today: [], tomorrowOdds: [], todayName: "2026-11-23", tomorrowName: "2026-11-24", competitionOf: () => undefined, keptOdds: {}, isStrong: () => false, now: NOW, ...over });

describe("partidos para el consenso", () => {
  it("primero liga fuerte, luego con cuota en la Lite, luego el resto; mañana al final; por hora dentro de cada grupo", () => {
    const today = [lite("weak", { clock: "13:00" }), lite("odds", { clock: "18:00" }), lite("strong2", { clock: "20:00" }), lite("strong1", { clock: "14:00" })];
    const got = targets({ today, tomorrowOdds: [lite("t", { clock: "09:00", odds: [2, 3, 4] })], keptOdds: { odds: [2, 3, 4] }, isStrong: (_c, home) => home.startsWith("Lstrong") });
    assert.deepEqual(
      got.map((t) => [t.id, t.kickoff, t.full]),
      [
        ["strong1", "2026-11-23T14:00:00-05:00", true],
        ["strong2", "2026-11-23T20:00:00-05:00", true],
        ["odds", "2026-11-23T18:00:00-05:00", false],
        ["weak", "2026-11-23T13:00:00-05:00", false],
        ["t", "2026-11-24T09:00:00-05:00", false],
      ],
    );
    assert.deepEqual(Object.keys(got[0]), ["id", "home", "away", "kickoff", "full"]);
  });

  it("la fuerza se mide con la competición de la agenda", () => {
    const seen: string[] = [];
    targets({ today: [lite("a", { league: "ESPAÑA: LaLiga" }), lite("b", { league: "X" })], competitionOf: (id) => (id === "a" ? "SPAIN: LaLiga" : undefined), isStrong: (c) => seen.push(c) });
    assert.deepEqual(seen, ["SPAIN: LaLiga", "X"]);
  });

  it("de hoy: solo por empezar en más de 10 min, no suspendidos, con hora y fútbol modelado", () => {
    const today = [lite("a", { clock: "12:10" }), lite("b", { clock: "12:11" }), lite("c", { klass: "live" }), lite("d", { suspended: true }), lite("e", { clock: "45'" }), lite("f", { league: "Futsal" })];
    assert.deepEqual(
      targets({ today }).map((t) => t.id),
      ["b"],
    );
  });

  it("de mañana: solo los que traen cuota, por empezar, con hora y fútbol modelado", () => {
    const tomorrowOdds = [lite("a", { odds: [2, 3, 4] }), lite("b"), lite("c", { odds: [2, 3, 4], klass: "fin" }), lite("d", { odds: [2, 3, 4], clock: "FT" }), lite("e", { odds: [2, 3, 4], league: "Futsal" })];
    assert.deepEqual(
      targets({ tomorrowOdds }).map((t) => t.id),
      ["a"],
    );
  });

  it("450 como máximo", () => {
    const today = Array.from({ length: 460 }, (_, i) => lite(`m${i}`, { clock: "20:00" }));
    assert.equal(targets({ today }).length, 450);
  });
});

const book = (house: string, market = "1x2", struck = false) => ({ book: house, market, struck });
const three = [book("Betano.co"), book("Wplay.co"), book("bwin.co")];
const at = (minutes: number) => new Date(NOW + minutes * 60000 - 5 * 3600000).toISOString().slice(0, 19) + "-05:00";

describe("partidos para doble oportunidad y empate no válido", () => {
  it("con 3+ casas colombianas en 1X2 que empiezan entre 30 min y 30 h, los más próximos primero", () => {
    const read = [
      { id: "far", kickoff: at(29 * 60), books: three },
      { id: "near", kickoff: at(31), books: three },
      { id: "edge", kickoff: at(30), books: three },
      { id: "end", kickoff: at(30 * 60), books: three },
      { id: "late", kickoff: at(30 * 60 + 1), books: three },
      { id: "foreign", kickoff: at(60), books: [book("Betano.co"), book("Wplay.co"), book("bet365.us")] },
      { id: "struck", kickoff: at(60), books: [book("Betano.co"), book("Wplay.co"), book("bwin.co", "1x2", true)] },
      { id: "dc", kickoff: at(60), books: [book("Betano.co"), book("Wplay.co"), book("bwin.co", "dc")] },
      { id: "none", kickoff: at(60) },
    ];
    assert.deepEqual(
      doubleTargets(read, NOW).map((r) => r.id),
      ["near", "far", "end"],
    );
  });

  it("120 como máximo", () => {
    const read = Array.from({ length: 130 }, (_, i) => ({ id: `m${i}`, kickoff: at(60 + i), books: three }));
    const got = doubleTargets(read, NOW);
    assert.equal(got.length, 120);
    assert.equal(got[119].id, "m119");
  });
});

describe("data/wplay-odds.json", () => {
  it("quita la guardada si la casa la retiró; agrega mañana y hoy con la hora del corte", () => {
    const byId: Record<string, WplayEntry> = { gone: { odds: [2, 3, 4], readAt: "x" }, keep: { odds: [2, 3, 4], readAt: "x" }, old: { odds: [2, 3, 4], readAt: "x" } };
    const today = [lite("gone"), lite("keep", { odds: [2, 3.4, 3.6] })];
    const tomorrow = [lite("old"), lite("t1", { odds: [2, 3.4, 3.6] }), lite("t2", { odds: [1.5, 2, 2] }), lite("t3", { odds: [2, 3.4, 3.6], klass: "fin" }), lite("t4", { odds: [2.2, 3.6, 3.8] })];
    const withdrawn = updateWplay(byId, today, tomorrow, { keep: [2, 3.4, 3.6] }, "S", 2);
    assert.equal(withdrawn, 2);
    assert.deepEqual(byId, { keep: { odds: [2, 3.4, 3.6], readAt: "S", v: 2 }, t1: { odds: [2, 3.4, 3.6], readAt: "S", v: 2 } });
  });
});
