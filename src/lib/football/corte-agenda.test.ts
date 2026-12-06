import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { renameCompetitions, updateAgenda, type AgendaInput } from "./corte-agenda";
import type { LiteRow } from "./lite";

/* Paso «agenda» del corte: cómo cambia la agenda guardada con las páginas Lite de hoy, mañana, ayer y anteayer. */

const lite = (id: string, over: Partial<LiteRow> = {}): LiteRow => ({ league: "SPAIN: LaLiga", clock: "15:00", home: `L${id}`, away: `V${id}`, id, klass: "sched", score: "-:-", suspended: false, odds: null, ...over });
const fin = (id: string, home: number, away: number) => lite(id, { klass: "fin", score: `${home}-${away}`, clock: "FT" });
const stored = (id: string, day: string, status = "por-jugar", home: number | null = null, away: number | null = null) => [id, `${day}T15:00:00-05:00`, "SPAIN: LaLiga", `L${id}`, `V${id}`, status, home, away, null, null];

const run = (over: Partial<AgendaInput>) => {
  const input: AgendaInput = { matches: [], today: [], tomorrow: [], yesterday: [], twoDays: [], todayName: "2026-11-23", tomorrowName: "2026-11-24", noResultBefore: null, ...over };
  return { input, out: updateAgenda(input) };
};

describe("partidos nuevos de hoy y de mañana", () => {
  it("se agregan con la hora de la Lite, su estado y, si terminó, el marcador", () => {
    const { input, out } = run({ today: [lite("a"), fin("b", 2, 1), lite("c", { clock: "45'" })], tomorrow: [lite("d", { clock: "20:30" })] });
    assert.deepEqual(input.matches, [
      ["a", "2026-11-23T15:00:00-05:00", "SPAIN: LaLiga", "La", "Va", "por-jugar", null, null, null, null],
      ["d", "2026-11-24T20:30:00-05:00", "SPAIN: LaLiga", "Ld", "Vd", "por-jugar", null, null, null, null],
    ]);
    assert.equal(out.addedToday, 1);
    assert.equal(out.addedTomorrow, 1);
    assert.equal(out.byId.get("d"), input.matches[1]);
  });

  it("un partido nuevo terminado entra finalizado (si la hora es HH:MM)", () => {
    const { input } = run({ today: [lite("b", { klass: "fin", score: "2-1", clock: "13:00" })] });
    assert.deepEqual(input.matches[0].slice(5, 8), ["finalizado", 2, 1]);
  });
});

describe("partidos nuevos: cuántos de hoy y cuántos de mañana", () => {
  it("se cuentan por día", () => {
    const { out } = run({ today: [lite("a"), lite("b")], tomorrow: [lite("c")] });
    assert.deepEqual([out.addedToday, out.addedTomorrow], [2, 1]);
  });
});

describe("partidos guardados", () => {
  it("la página de hoy cambia estado y marcador; la de mañana no los toca", () => {
    const matches = [stored("a", "2026-11-23"), stored("b", "2026-11-23", "en-juego", 1, 0), stored("c", "2026-11-24")];
    const { out } = run({ matches, today: [fin("a", 3, 0), lite("b", { klass: "live" })], tomorrow: [lite("c", { suspended: true })] });
    assert.deepEqual(matches[0].slice(5, 8), ["finalizado", 3, 0]);
    assert.deepEqual(matches[1].slice(5, 8), ["en-juego", null, null]);
    assert.deepEqual(matches[2].slice(5, 8), ["por-jugar", null, null]);
    assert.equal(out.updatedToday, 2);
  });

  it("cancelado por la página de hoy pierde el marcador", () => {
    const matches = [stored("a", "2026-11-23", "en-juego", 1, 1)];
    run({ matches, today: [lite("a", { suspended: true })] });
    assert.deepEqual(matches[0].slice(5, 8), ["cancelado", null, null]);
  });
});

describe("conflictos de marcador", () => {
  it("hoy no corrige un marcador final distinto: queda el conflicto sin aplicar", () => {
    const matches = [stored("a", "2026-11-23", "finalizado", 1, 0)];
    const { out } = run({ matches, today: [fin("a", 2, 0)] });
    assert.deepEqual(matches[0].slice(5, 8), ["finalizado", 1, 0]);
    assert.deepEqual(out.conflicts, [{ id: "a", stored: [1, 0], read: [2, 0], source: "hoy", applied: false }]);
    assert.equal(out.updatedToday, 0);
  });

  it("la página de ayer manda: corrige y registra el conflicto aplicado", () => {
    const matches = [stored("a", "2026-11-22", "finalizado", 1, 0), stored("b", "2026-11-22", "finalizado", 1, 1), stored("c", "2026-11-22")];
    const { out } = run({ matches, yesterday: [fin("a", 1, 2), fin("b", 1, 1), fin("c", 0, 0), fin("zz", 1, 0), lite("c")] });
    assert.deepEqual(matches[0].slice(5, 8), ["finalizado", 1, 2]);
    assert.deepEqual(matches[2].slice(5, 8), ["finalizado", 0, 0]);
    assert.deepEqual(out.conflicts, [{ id: "a", stored: [1, 0], read: [1, 2], source: "ayer", applied: true }]);
    assert.equal(out.updatedYesterday, 3);
  });

  it("un conflicto de ayer que el corte anterior no aplicó se aplica ahora", () => {
    const matches = [stored("a", "2026-11-22", "finalizado", 1, 0), stored("b", "2026-11-22", "finalizado", 1, 0), stored("c", "2026-11-22", "finalizado", 1, 0)];
    run({
      matches,
      previousConflicts: [
        { id: "a", source: "ayer", applied: false, read: [4, 4] },
        { id: "b", source: "hoy", applied: false, read: [4, 4] },
        { id: "c", source: "ayer", applied: true, read: [4, 4] },
        { id: "zz", source: "ayer", read: [4, 4] },
        { id: "c", source: "ayer", read: "4-4" },
      ],
    });
    assert.deepEqual(
      matches.map((m) => m.slice(6, 8)),
      [
        [4, 4],
        [1, 0],
        [1, 0],
      ],
    );
  });
});

describe("mismo marcador", () => {
  it("el mismo marcador final (2-1 contra 2-1) no es conflicto", () => {
    const matches = [stored("a", "2026-11-22", "finalizado", 2, 1)];
    const { out } = run({ matches, yesterday: [fin("a", 2, 1)] });
    assert.deepEqual(out.conflicts, []);
    assert.equal(out.updatedYesterday, 1);
  });
});

describe("anteayer y partidos sin resultado", () => {
  it("anteayer solo completa los que siguen sin resultado", () => {
    const matches = [stored("a", "2026-11-21"), stored("b", "2026-11-21", "finalizado", 1, 0)];
    const { out } = run({ matches, twoDays: [fin("a", 2, 2), fin("b", 3, 3), lite("a"), fin("zz", 1, 1)] });
    assert.deepEqual(matches[0].slice(5, 8), ["finalizado", 2, 2]);
    assert.deepEqual(matches[1].slice(5, 8), ["finalizado", 1, 0]);
    assert.equal(out.recoveredTwoDays, 1);
  });

  it("«por-jugar» de antes de anteayer queda «sin-resultado» solo si se leyeron ayer y anteayer", () => {
    const old = () => [stored("a", "2026-11-20"), stored("b", "2026-11-21"), stored("c", "2026-11-20", "finalizado", 1, 0)];
    const read = old();
    assert.equal(run({ matches: read, noResultBefore: "2026-11-21" }).out.markedNoResult, 1);
    assert.deepEqual(
      read.map((m) => m[5]),
      ["sin-resultado", "por-jugar", "finalizado"],
    );
    const unread = old();
    assert.equal(run({ matches: unread, noResultBefore: null }).out.markedNoResult, 0);
    assert.equal(unread[0][5], "por-jugar");
  });

  it("solo un finalizado lleva marcador", () => {
    const matches = [stored("a", "2026-11-23", "por-jugar", 1, null), stored("b", "2026-11-23", "aplazado", null, 2), stored("c", "2026-11-23", "finalizado", 0, 0)];
    run({ matches });
    assert.deepEqual(
      matches.map((m) => m.slice(6, 8)),
      [
        [null, null],
        [null, null],
        [0, 0],
      ],
    );
  });
});

describe("nombres de competición", () => {
  it("la agenda y las filas leídas quedan con el prefijo en inglés; cuenta las filas cambiadas de la agenda", () => {
    const matches = [stored("a", "2026-11-23"), ["b", "x", "ESPAÑA: LaLiga"]];
    const rows = [lite("c", { league: "ESPAÑA: LaLiga" })];
    const canonical = (name: string) => name.replace("ESPAÑA", "SPAIN");
    assert.equal(renameCompetitions(matches, [rows], canonical), 1);
    assert.equal(matches[1][2], "SPAIN: LaLiga");
    assert.equal(rows[0].league, "SPAIN: LaLiga");
  });
});
