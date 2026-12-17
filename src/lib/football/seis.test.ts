import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CuotaRow } from "./cuota-minima";
import { freezeDay, seisSummary, settlePicks, type SeisFile } from "./seis";

/* Medición de «Las 6 del día» (Cuota 1,20+): la lista de cada día queda fija y se liquida con el marcador. */

function row(id: string, pickKey: CuotaRow["pickKey"], probability: number, odds: number): CuotaRow {
  return {
    id,
    href: `/partido/${id}`,
    home: `Local ${id}`,
    away: `Visita ${id}`,
    competition: "LIGA",
    kickoff: "2026-12-18T20:00:00Z",
    pickKey,
    pick: pickKey === "away" ? `Visita ${id}` : `Local ${id}`,
    probability,
    odds,
    house: "Betano",
    fair: 1 / probability,
    edge: probability * odds - 1,
    level: "B",
    confidence: "media",
    houses: 4,
  };
}

const EMPTY: SeisFile = { rule: "", since: "2026-12-17", byDay: {} };

describe("freezeDay", () => {
  it("guarda la lista del día con puesto, hora y corte", () => {
    const file = freezeDay(EMPTY, "2026-12-18", [row("a", "home", 0.8, 1.3), row("b", "away", 0.6, 1.8)], "2026-12-18T02:10:00-05:00", "noche");
    const day = file.byDay["2026-12-18"];
    assert.equal(day.savedAt, "2026-12-18T02:10:00-05:00");
    assert.equal(day.corte, "noche");
    assert.deepEqual(day.picks.map((p) => [p.rank, p.id, p.result]), [[1, "a", null], [2, "b", null]]);
  });

  it("no se edita: un corte después deja la lista como estaba", () => {
    const first = freezeDay(EMPTY, "2026-12-18", [row("a", "home", 0.8, 1.3)], "2026-12-18T02:10:00-05:00", "noche");
    const again = freezeDay(first, "2026-12-18", [row("z", "home", 0.9, 1.25)], "2026-12-18T14:00:00-05:00", "mediodia");
    assert.deepEqual(again, first);
  });

  it("sin partidos no guarda nada (el siguiente corte puede guardar)", () => {
    assert.deepEqual(freezeDay(EMPTY, "2026-12-18", [], "2026-12-18T02:10:00-05:00", "noche"), EMPTY);
  });

  it("conserva lo que el archivo ya traía", () => {
    const file = freezeDay({ ...EMPTY, otro: 1 } as SeisFile, "2026-12-18", [row("a", "home", 0.8, 1.3)], "x", "noche");
    assert.equal((file as SeisFile & { otro: number }).otro, 1);
  });
});

describe("settlePicks", () => {
  const frozen = freezeDay(
    EMPTY,
    "2026-12-18",
    [row("gana-local", "home", 0.8, 1.3), row("pierde-visita", "away", 0.6, 1.8), row("empate", "home", 0.7, 1.4), row("sin-jugar", "home", 0.7, 1.4)],
    "x",
    "noche",
  );
  const results = new Map([
    ["gana-local", { status: "finalizado", homeScore: 2, awayScore: 0 }],
    ["pierde-visita", { status: "finalizado", homeScore: 1, awayScore: 0 }],
    ["empate", { status: "finalizado", homeScore: 1, awayScore: 1 }],
    ["sin-jugar", { status: "por-jugar", homeScore: null, awayScore: null }],
  ]);

  it("gana si el favorito apostado gana; empate o derrota pierden; sin marcador queda pendiente", () => {
    const settled = settlePicks(frozen, results);
    assert.deepEqual(
      settled.byDay["2026-12-18"].picks.map((p) => [p.id, p.result, p.score]),
      [
        ["gana-local", "gano", "2-0"],
        ["pierde-visita", "perdio", "1-0"],
        ["empate", "perdio", "1-1"],
        ["sin-jugar", null, null],
      ],
    );
  });

  it("una ya liquidada no cambia aunque el partido salga de la agenda", () => {
    const once = settlePicks(frozen, results);
    assert.deepEqual(settlePicks(once, new Map()), once);
  });
});

describe("seisSummary", () => {
  it("cuenta jugadas, ganadas contra esperadas y resultado por apuesta de 1", () => {
    const frozen = freezeDay(EMPTY, "2026-12-18", [row("a", "home", 0.8, 1.3), row("b", "home", 0.6, 2), row("c", "home", 0.5, 2)], "x", "noche");
    const settled = settlePicks(
      frozen,
      new Map([
        ["a", { status: "finalizado", homeScore: 1, awayScore: 0 }],
        ["b", { status: "finalizado", homeScore: 0, awayScore: 1 }],
      ]),
    );
    const summary = seisSummary(settled);
    assert.equal(summary.days, 1);
    assert.equal(summary.picks, 3);
    assert.equal(summary.settled, 2);
    assert.equal(summary.won, 1);
    assert.ok(Math.abs(summary.expected - 1.4) < 1e-9);
    assert.equal(summary.roi.n, 2);
    assert.ok(Math.abs((summary.roi.mean ?? 0) - (0.3 - 1) / 2) < 1e-9);
  });

  it("sin nada guardado todo es cero", () => {
    const summary = seisSummary(EMPTY);
    assert.deepEqual([summary.days, summary.picks, summary.settled, summary.won, summary.roi.mean], [0, 0, 0, 0, null]);
  });
});
