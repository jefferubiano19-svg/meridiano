import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ComboBoard, ComboMatch } from "./dto";
import {
  extraText,
  formatJoint,
  frozenText,
  groupsOf,
  headingText,
  historyRows,
  jointText,
  listMatches,
  poolText,
  probOf,
  ranksOf,
  sheetNote,
  strongText,
  withRankColumns,
} from "./combo-page";

/* «Partido hoy» y «Partido» como los ve el usuario: puesto, orden, grupos y avance de la lista. */

function match(over: Partial<ComboMatch> = {}): ComboMatch {
  return {
    id: "m",
    href: "",
    home: "Local",
    away: "Visita",
    competition: "LIGA",
    kickoff: "2026-11-23T20:00:00Z",
    status: "por-jugar",
    homeScore: null,
    awayScore: null,
    published: null,
    model: null,
    consensus: null,
    level: "A",
    confidence: "media",
    revisar: false,
    value: null,
    pick: "Local",
    pickKey: "home",
    pickProbability: 0.7,
    favOrDraw: 0.88,
    ...over,
  };
}

describe("probabilidad conjunta en palabras", () => {
  it("sin probabilidad válida dice NO DISPONIBLE", () => {
    for (const p of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(formatJoint(p), "NO DISPONIBLE");
    assert.equal(jointText(null), "NO DISPONIBLE");
  });
  it("de 1 a 999 sin escala", () => {
    assert.equal(formatJoint(1), "aprox. 1 en 1");
    assert.equal(formatJoint(0.9), "aprox. 1 en 1");
    assert.equal(formatJoint(3), "aprox. 1 en 1");
    assert.equal(formatJoint(1 / 999), "aprox. 1 en 999");
  });
  it("mil, millones, mil millones y billones, en singular y plural", () => {
    assert.equal(formatJoint(1 / 1000), "aprox. 1 en 1 mil");
    assert.equal(formatJoint(1 / 25_000), "aprox. 1 en 25 mil");
    assert.equal(formatJoint(1 / 1_000_000), "aprox. 1 en 1 millón");
    assert.equal(formatJoint(1 / 3_400_000), "aprox. 1 en 3 millones");
    assert.equal(formatJoint(1 / 2e9), "aprox. 1 en 2 mil millones");
    assert.equal(formatJoint(1 / 1e12), "aprox. 1 en 1 billón");
    assert.equal(formatJoint(1 / 5e12), "aprox. 1 en 5 billones");
    assert.equal(jointText(1 / 25_000), "aprox. 1 en 25 mil");
  });
  it("si al redondear salen 1000 de una escala, pasa a la siguiente", () => {
    assert.equal(formatJoint(1 / 999_600), "aprox. 1 en 1 millón");
    assert.equal(formatJoint(1 / 999_600_000), "aprox. 1 en 1 mil millones");
    assert.equal(formatJoint(1 / 999.6e9), "aprox. 1 en 1 billón");
    assert.equal(formatJoint(1 / 2_400_000), "aprox. 1 en 2 millones");
    // Por encima de la última escala no hay a dónde pasar.
    assert.equal(formatJoint(1 / 1500e12), "aprox. 1 en 1500 billones");
  });
});

describe("puesto y orden", () => {
  const a = match({ id: "a", pickProbability: 0.7, favOrDraw: 0.9, kickoff: "2026-11-23T21:00:00Z" });
  const b = match({ id: "b", pickProbability: 0.8, favOrDraw: 0.85, kickoff: "2026-11-23T19:00:00Z", home: "Junior" });
  const c = match({ id: "c", pickProbability: null, favOrDraw: null, kickoff: "2026-11-23T18:00:00Z" });
  const d = match({ id: "d", pickProbability: 0.7, favOrDraw: null, kickoff: "2026-11-23T20:00:00Z" });

  it("modo seguro usa «favorito o empate»; si falta, el lado; modo gana, el lado", () => {
    assert.equal(probOf(a, "seguro"), 0.9);
    assert.equal(probOf(d, "seguro"), 0.7);
    assert.equal(probOf(a, "gana"), 0.7);
    assert.equal(probOf(match({ favOrDraw: 0 }), "seguro"), 0);
  });

  it("1 es el más probable en el modo elegido; sin probabilidad al final; empate: el que empieza antes", () => {
    assert.deepEqual([...ranksOf([a, b, c, d], "seguro")], [["a", 1], ["b", 2], ["d", 3], ["c", 4]]);
    assert.deepEqual([...ranksOf([a, b, c, d], "gana")], [["b", 1], ["d", 2], ["a", 3], ["c", 4]]);
    // 0 % va antes que sin probabilidad, aunque empiece después.
    const zero = match({ id: "zero", pickProbability: 0, kickoff: "2026-11-23T23:00:00Z" });
    assert.deepEqual([...ranksOf([c, zero], "gana")].map(([id]) => id), ["zero", "c"]);
    assert.deepEqual([...ranksOf([zero, c], "gana")].map(([id]) => id), ["zero", "c"]);
  });

  it("filtra por equipo, liga o lado y ordena por puesto o por hora", () => {
    const ranks = ranksOf([a, b, c, d], "gana");
    assert.deepEqual(listMatches([a, b, c, d], "", "rank", ranks).map((m) => m.id), ["b", "d", "a", "c"]);
    assert.deepEqual(listMatches([a, b, c, d], "", "time", ranks).map((m) => m.id), ["c", "b", "d", "a"]);
    assert.deepEqual(listMatches([a, b, c, d], " JUNIOR ", "rank", ranks).map((m) => m.id), ["b"]);
    assert.deepEqual(listMatches([match({ pick: "Empate" })], "empate", "rank", ranks).length, 1);
    assert.deepEqual(listMatches([a, b], "zzqx", "rank", ranks), []);
    // Un partido sin puesto va al final.
    assert.deepEqual(listMatches([match({ id: "x" }), a], "", "rank", ranks).map((m) => m.id), ["a", "x"]);
  });
});

describe("textos de la página", () => {
  it("encabezado de hoy y de mañana", () => {
    assert.deepEqual(headingText("hoy", ""), { kicker: "Día en Bogotá · partidos sueltos", title: "Partido hoy", dayWord: "hoy" });
    assert.deepEqual(headingText("manana", ""), { kicker: "Día en Bogotá · partidos sueltos", title: "Partido", dayWord: "ese día" });
    const tomorrow = headingText("manana", "2026-11-24");
    assert.match(tomorrow.kicker, /^.+24.+ · partidos sueltos$/);
    assert.match(tomorrow.title, /^Partido .+24/);
    assert.equal(headingText("hoy", "2026-11-24").title, "Partido hoy");
  });

  it("avance de la lista fija en cada modo", () => {
    const frozen = { savedAt: "2026-11-23T00:16:00-05:00", settled: 6, hits: 4, expected: 4.25, hitsSafe: 5, expectedSafe: 5.31 };
    assert.equal(frozenText({ ...frozen, settled: 0 }, "seguro"), "Todavía no termina ningún partido.");
    assert.equal(frozenText(frozen, "seguro"), "Favorito o empate: van 5 aciertos de 6 terminados (esperado 5,3).");
    assert.equal(frozenText(frozen, "gana"), "Gana el favorito: van 4 aciertos de 6 terminados (esperado 4,3).");
  });

  it("confiables terminados en el modo elegido", () => {
    const list = [
      match({ pickProbability: 0.6, outcome: "acierto", outcomeSafe: "acierto" }),
      match({ pickProbability: 0.75, outcome: "fallo", outcomeSafe: "acierto" }),
      match({ pickProbability: 0.59, outcome: "acierto", outcomeSafe: "acierto" }),
      match({ pickProbability: 0.8, outcome: null, outcomeSafe: null }),
      match({ pickProbability: null, outcome: "acierto" }),
    ];
    assert.equal(strongText(list, "seguro"), "Solo confiables (60 %+): 2 de 2.");
    assert.equal(strongText(list, "gana"), "Solo confiables (60 %+): 1 de 2.");
    assert.equal(strongText([match({ outcome: undefined, outcomeSafe: undefined })], "gana"), null);
  });

  it("de dónde salen los partidos", () => {
    const board = { day: "2026-11-23", pool: 120, joint: null, matches: [] } as ComboBoard;
    assert.equal(poolText({ ...board, withOdds: true }), "En el día hay 120 partidos por jugar con cuota en casas de apuestas.");
    assert.equal(poolText(board), "Para este día todavía no hay cuotas leídas: se toman los 120 partidos por jugar con probabilidad.");
  });

  it("historial de los días anteriores", () => {
    const rows = historyRows([
      { day: "2026-11-22", savedAt: "", legs: 20, settled: 18, hits: 12, expected: 12.44, hitsSafe: 16, expectedSafe: 16.06, strong: { settled: 9, hits: 8, hitsSafe: 9 } },
      { day: "2026-11-21", savedAt: "", legs: 20, settled: 0, hits: 0, expected: 0, hitsSafe: 0, expectedSafe: null, strong: { settled: 0, hits: 0, hitsSafe: 0 } },
    ]);
    assert.equal(rows[0].day, "2026-11-22");
    assert.deepEqual(rows[0].cells.slice(1), ["12 de 18 (67%)", "12,4", "16 de 18 (esp. 16,1)", "8 de 9 · con empate 9", "2"]);
    assert.deepEqual(rows[1].cells.slice(1), ["0 de 0", "0,0", "0 de 0", "—", "20"]);
    assert.match(rows[0].cells[0], /22/);
  });

  it("grupos confiables (60 %+) y menos seguros; un grupo vacío no sale", () => {
    const groups = groupsOf([match({ id: "x", pickProbability: 0.6 }), match({ id: "y", pickProbability: 0.59 }), match({ id: "z", pickProbability: null })]);
    assert.deepEqual(groups.map((g) => [g.key, g.list.map((m) => m.id)]), [["fuertes", ["x"]], ["debiles", ["y", "z"]]]);
    assert.deepEqual(groupsOf([match()]).map((g) => g.key), ["fuertes"]);
    assert.deepEqual(groupsOf([]), []);
    assert.match(groups[0].title, /^Confiables/);
    assert.match(groups[1].note, /^Completan los 20/);
  });

  it("línea de cada partido", () => {
    assert.equal(extraText(match({ outcomeSafe: "acierto" }), "seguro"), "✔ Acertó · Lado Local: 70.0% · cuota justa 1,43 · Local o empate: 88.0% · cuota justa 1,14");
    assert.equal(extraText(match({ outcome: "fallo", favOrDraw: null }), "gana"), "✘ Falló · Lado Local: 70.0% · cuota justa 1,43");
    assert.equal(extraText(match({ pickProbability: null, favOrDraw: null }), "gana"), "Lado Local: NO DISPONIBLE");
  });
});

describe("hoja para PDF y Excel", () => {
  it("puesto, lado y probabilidad al principio de cada fila", () => {
    const a = match({ id: "a" });
    const b = match({ id: "b", pick: "Visita", pickProbability: null });
    const sheet = withRankColumns({ name: "Partidos", headers: ["Local"], rows: [["x"], ["y"]], note: "n" }, [a, b], new Map([["a", 1]]));
    assert.deepEqual(sheet, { name: "Partidos", headers: ["Puesto", "Lado", "Probabilidad del lado", "Local"], rows: [[1, "Local", "70.0%", "x"], [null, "Visita", null, "y"]], note: "n" });
    assert.equal(sheetNote(null), "Probabilidad conjunta NO DISPONIBLE. Acertar los 20 a la vez es casi imposible y el margen de la casa se multiplica en cada partido");
    assert.match(sheetNote(1 / 1000), /^Probabilidad conjunta aprox\. 1 en 1 mil\. Acertar/);
  });
});
