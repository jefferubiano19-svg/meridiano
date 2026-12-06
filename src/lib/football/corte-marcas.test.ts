import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyNoonClosings, markKey, markOutcomeIndex, newMarks, noonClosingTargets } from "./corte-marcas";

/* Marcas de valor del corte (value-marks.json): cuáles son nuevas y, en el corte del mediodía, la cuota de cierre y
 * el CLV de las que siguen abiertas. Los datos van como los guarda el corte. */

const NOW = Date.parse("2026-11-22T12:00:00-05:00");
const STARTED = "2026-11-22T12:00:05-05:00";
const HOUR = 3600 * 1000;
const at = (hours: number) => `${new Date(NOW + hours * HOUR - 5 * HOUR).toISOString().slice(0, 19)}-05:00`;
const mark = (over: Record<string, unknown> = {}) => ({
  matchId: "a",
  market: "1x2",
  line: undefined as string | undefined,
  house: "Betano.co",
  outcome: "1",
  outcomeIndex: 0,
  odds: 2.2,
  kickoff: at(5),
  readAt: at(-2),
  closingOdds: null as number | null,
  clv: null as number | null,
  ...over,
});
const book = (name: string, odds: number[], over: Record<string, unknown> = {}) => ({ book: name, market: "1x2", odds, struck: false, ...over });

describe("marcas nuevas", () => {
  it("clave: partido, mercado, línea (vacía si no hay), casa y resultado", () => {
    assert.equal(markKey(mark()), "a|1x2||Betano.co|1");
    assert.equal(markKey(mark({ market: "mas-menos", line: "2.5", outcome: "más" })), "a|mas-menos|2.5|Betano.co|más");
    assert.equal(markKey(mark({ line: null })), "a|1x2||Betano.co|1");
  });

  it("deja fuera las ya registradas y las repetidas en la misma vuelta, en el orden de las lecturas", () => {
    const known = [mark()];
    const reads = [{ id: "a" }, { id: "b" }];
    const marksOf = (row: { id: string }) =>
      row.id === "a" ? [mark(), mark({ outcome: "2", outcomeIndex: 2 })] : [mark({ matchId: "b" }), mark({ matchId: "b" }), mark({ matchId: "a", outcome: "2", outcomeIndex: 2 })];
    const got = newMarks(known, reads, marksOf);
    assert.deepEqual(got.map(markKey), ["a|1x2||Betano.co|2", "b|1x2||Betano.co|1"]);
  });
});

describe("cierre del mediodía: qué se lee", () => {
  it("marcas sin cierre que no han empezado, una lectura por partido (con la última marca del partido)", () => {
    const marks = [mark(), mark({ outcome: "2", outcomeIndex: 2 }), mark({ matchId: "b", closingOdds: 2 }), mark({ matchId: "c", kickoff: at(0) }), mark({ matchId: "d", kickoff: "sin hora" }), mark({ matchId: "e", closingOdds: undefined })];
    const got = noonClosingTargets(marks, NOW);
    assert.deepEqual(
      got.map((m) => [m.matchId, m.outcome]),
      [
        ["a", "2"],
        ["e", "1"],
      ],
    );
    assert.deepEqual(noonClosingTargets([mark({ kickoff: at(0) })], NOW - 1).length, 1);
  });
});

describe("cierre del mediodía: cuota de cierre y CLV", () => {
  it("con la cuota de la misma casa, mercado y línea, sin tachar: cierre, CLV y hora", () => {
    const marks = [mark()];
    const n = applyNoonClosings(marks, [{ id: "a", books: [book("Wplay.co", [2.5, 3, 3]), book("Betano.co", [2.0, 3.4, 3.6])] }], STARTED, NOW);
    assert.equal(n, 1);
    assert.equal(marks[0].closingOdds, 2);
    assert.ok(Math.abs((marks[0].clv as number) - 0.1) < 1e-12);
    assert.equal((marks[0] as Record<string, unknown>).closedAt, STARTED);
    assert.deepEqual(Object.keys(marks[0]).slice(-3), ["closingOdds", "clv", "closedAt"]);
  });

  it("no cierra: otra casa, cuota tachada, otro mercado u otra línea, cuota de 1 o menos, sin libros", () => {
    const closes = (books: ReturnType<typeof book>[] | undefined, over: Record<string, unknown> = {}) => {
      const marks = [mark(over)];
      return [applyNoonClosings(marks, [{ id: "a", books }], STARTED, NOW), marks[0].closingOdds];
    };
    assert.deepEqual(closes([book("Wplay.co", [2, 3, 3])]), [0, null]);
    assert.deepEqual(closes([book("Betano.co", [2, 3, 3], { struck: true })]), [0, null]);
    assert.deepEqual(closes([book("Betano.co", [2, 3], { market: "ambos" })]), [0, null]);
    assert.deepEqual(closes([book("Betano.co", [1.8, 2], { market: "mas-menos", line: "2.5" })], { market: "mas-menos", line: "3.5", outcome: "más" }), [0, null]);
    assert.deepEqual(closes([book("Betano.co", [1.8, 2], { market: "mas-menos", line: "2.5" })], { market: "mas-menos", line: "2.5", outcome: "más" }), [1, 1.8]);
    assert.deepEqual(closes([book("Betano.co", [1, 3, 3])]), [0, null]);
    assert.deepEqual(closes([book("Betano.co", [1.01, 3, 3])]), [1, 1.01]);
    assert.deepEqual(closes(undefined), [0, null]);
    assert.deepEqual(closes([book("Betano.co", [2, 3, 3])], { matchId: "b" }), [0, null]);
  });

  it("una marca sin mercado es 1X2; sin línea se compara con libros sin línea", () => {
    const marks = [mark({ market: undefined })];
    assert.equal(applyNoonClosings(marks, [{ id: "a", books: [book("Betano.co", [2, 3, 3])] }], STARTED, NOW), 1);
    const withLine = [mark()];
    assert.equal(applyNoonClosings(withLine, [{ id: "a", books: [book("Betano.co", [2, 3, 3], { line: "x" })] }], STARTED, NOW), 0);
  });

  it("no cierra una marca ya cerrada, ya empezada o leída hace menos de 1 h (CLV 0 por construcción)", () => {
    const books = [book("Betano.co", [2, 3, 3])];
    const run = (over: Record<string, unknown>) => applyNoonClosings([mark(over)], [{ id: "a", books }], STARTED, NOW);
    assert.equal(run({ closingOdds: 2.1 }), 0);
    assert.equal(run({ kickoff: at(0) }), 0);
    assert.equal(run({ readAt: "2026-11-22T11:00:06-05:00" }), 0);
    assert.equal(run({ readAt: "2026-11-22T11:00:05-05:00" }), 1);
    assert.equal(run({ readAt: undefined }), 0);
  });

  it("cada marca del partido toma su resultado; dos lecturas del mismo partido no cierran dos veces", () => {
    const marks = [mark(), mark({ outcome: "X", outcomeIndex: 1 }), mark({ outcome: "2", outcomeIndex: 2 })];
    const books = [book("Betano.co", [2, 3.2, 3.6])];
    assert.equal(applyNoonClosings(marks, [{ id: "a", books }, { id: "a", books: [book("Betano.co", [9, 9, 9])] }], STARTED, NOW), 3);
    assert.deepEqual(marks.map((m) => m.closingOdds), [2, 3.2, 3.6]);
  });
});

describe("resultado de una marca guardada", () => {
  it("por su índice; las viejas sin índice, por el nombre del resultado o el lado", () => {
    assert.equal(markOutcomeIndex({ outcomeIndex: 2, outcome: "1" }), 2);
    assert.equal(markOutcomeIndex({ outcomeIndex: 0, outcome: "2" }), 0);
    assert.equal(markOutcomeIndex({ outcome: "X" }), 1);
    assert.equal(markOutcomeIndex({ side: "draw" }), 1);
    assert.equal(markOutcomeIndex({ outcome: "2" }), 2);
    assert.equal(markOutcomeIndex({ outcome: "2", market: "1x2" }), 2);
    assert.equal(markOutcomeIndex({ side: "away" }), 2);
    assert.equal(markOutcomeIndex({ outcome: "menos", market: "mas-menos" }), 1);
    assert.equal(markOutcomeIndex({ outcome: "no", market: "ambos" }), 1);
    assert.equal(markOutcomeIndex({ outcome: "2", market: "ambos" }), 1);
    assert.equal(markOutcomeIndex({ outcome: "más", market: "mas-menos" }), 0);
    assert.equal(markOutcomeIndex({ outcome: "1" }), 0);
    assert.equal(markOutcomeIndex({ outcomeIndex: 1.5, outcome: "X" }), 1);
  });
});
