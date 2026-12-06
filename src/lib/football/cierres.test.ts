import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CLOSING_DAYS, keepClosings, mergeClosings } from "./cierres";

/* Cuotas de cierre: se guardan para siempre las de partidos con selección o marca registrada (son la medición); las
 * demás, 30 días. */

const now = Date.parse("2026-12-06T12:00:00-05:00");
const row = (kickoff: string) => ({ kickoff, readAt: kickoff, books: [] });

describe("qué cierres se guardan", () => {
  it("los de partidos con selección se guardan aunque tengan más de 30 días", () => {
    const kept = keepClosings({ viejo: row("2026-10-20T15:00:00-05:00"), otro: row("2026-10-20T15:00:00-05:00") }, new Set(["viejo"]), now);
    assert.deepEqual(Object.keys(kept), ["viejo"]);
  });
  it("los demás se guardan 30 días", () => {
    assert.equal(CLOSING_DAYS, 30);
    const kept = keepClosings(
      { reciente: row("2026-11-07T12:00:00-05:00"), limite: row("2026-11-06T12:00:00-05:00"), viejo: row("2026-11-06T11:59:00-05:00") },
      new Set(),
      now,
    );
    assert.deepEqual(Object.keys(kept).sort(), ["limite", "reciente"]);
  });
  it("una fila sin fecha solo se guarda si tiene selección", () => {
    assert.deepEqual(Object.keys(keepClosings({ a: {}, b: {} }, new Set(["a"]), now)), ["a"]);
  });
});

describe("cierres restaurados del historial", () => {
  it("el archivo vivo manda sobre el restaurado", () => {
    const merged = mergeClosings({ x: row("2026-10-01T00:00:00Z"), y: row("2026-10-02T00:00:00Z") }, { y: row("2026-10-03T00:00:00Z") });
    assert.equal(merged.x.kickoff, "2026-10-01T00:00:00Z");
    assert.equal(merged.y.kickoff, "2026-10-03T00:00:00Z");
  });
});
