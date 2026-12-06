import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { comboOf, predictionRecord, predictionTargets } from "./corte-predicciones";
import type { LiteRow } from "./lite";

/* Paso «predicciones» del corte: qué partidos de hoy se predicen, cómo queda la fila guardada en predictions.json y
 * qué filas van a la combinada del día. */

const START = Date.parse("2026-11-23T12:00:00-05:00");
const lite = (id: string, over: Partial<LiteRow> = {}): LiteRow => ({ league: "SPAIN: LaLiga", clock: "15:00", home: `L${id}`, away: `V${id}`, id, klass: "sched", score: "-:-", suspended: false, odds: null, ...over });

describe("qué partidos de hoy se predicen", () => {
  it("por jugar, fútbol que el motor modela, con hora y a 10+ min del inicio del corte", () => {
    const rows = [
      lite("a"),
      lite("b", { klass: "live" }),
      lite("c", { suspended: true }),
      lite("d", { league: "SPAIN: Futsal" }),
      lite("e", { home: "Real Madrid Sub-19" }),
      lite("f", { clock: "Aplazado" }),
      lite("g", { clock: "12:10" }),
      lite("h", { clock: "12:09" }),
      lite("i", { clock: "99:99" }),
    ];
    assert.deepEqual(
      predictionTargets(rows, "2026-11-23", START).map((t) => [t.row.id, t.kickoff]),
      [
        ["a", "2026-11-23T15:00:00-05:00"],
        ["g", "2026-11-23T12:10:00-05:00"],
      ],
    );
  });
});

describe("fila guardada de una predicción", () => {
  const card = {
    level: "B",
    lambdaHome: 1.4,
    lambdaAway: 1.1,
    model: { home: 0.4, draw: 0.3, away: 0.3 },
    consensus: null,
    published: { home: 0.45, draw: 0.28, away: 0.27 },
    marketWeight: 0,
    marketSource: null,
    probabilities: { x: 1 },
    shadow: { s: 1 },
  };
  const base = { row: lite("a"), kickoff: "2026-11-23T15:00:00-05:00", competition: "SPAIN: LaLiga", card, started: "2026-11-23T12:00:05-05:00", engine: "v9", wplay: null };

  it("con los campos y el orden de siempre, el favorito publicado y sin cuota verificada si no hay Wplay", () => {
    const record = predictionRecord(base);
    assert.deepEqual(record, {
      id: "a@2026-11-23T12:00:05-05:00",
      matchId: "a",
      home: "La",
      away: "Va",
      competition: "SPAIN: LaLiga",
      kickoff: "2026-11-23T15:00:00-05:00",
      calculatedAt: "2026-11-23T12:00:05-05:00",
      origin: "corte",
      level: "B",
      engine: "v9",
      lambdaHome: 1.4,
      lambdaAway: 1.1,
      model: card.model,
      consensus: null,
      published: card.published,
      marketWeight: 0,
      marketSource: null,
      probabilities: card.probabilities,
      pick: { key: "home", name: "La", probability: 0.45 },
      shadow: card.shadow,
      verifiedOdds: null,
      history: "mismo motor que la app: niveles A/B/C/M, Elo de selecciones y mezcla 80/20",
      afterKickoff: false,
      locked: true,
    });
    assert.deepEqual(Object.keys(record), Object.keys(predictionRecord(base)));
  });

  it("favorito empate o visita; a igual probabilidad gana el primero (local, empate, visita)", () => {
    const pick = (published: { home: number; draw: number; away: number }) => predictionRecord({ ...base, card: { ...card, published } }).pick;
    assert.deepEqual(pick({ home: 0.3, draw: 0.4, away: 0.3 }), { key: "draw", name: "Empate", probability: 0.4 });
    assert.deepEqual(pick({ home: 0.2, draw: 0.3, away: 0.5 }), { key: "away", name: "Va", probability: 0.5 });
    assert.deepEqual(pick({ home: 0.35, draw: 0.3, away: 0.35 }).key, "home");
    assert.deepEqual(pick({ home: 0.3, draw: 0.35, away: 0.35 }).key, "draw");
  });

  it("con cuota de Wplay de la Lite: la guarda como verificada con la hora del corte", () => {
    assert.deepEqual(predictionRecord({ ...base, wplay: [2.1, 3.2, 3.4] }).verifiedOdds, {
      source: "m.flashscore.co/?d=0&s=5",
      readAtBogota: "2026-11-23T12:00:05-05:00",
      wplay1x2: [2.1, 3.2, 3.4],
    });
  });
});

describe("combinada del día", () => {
  it("por hora de inicio, una por competición, 20 como máximo; marca el origen", () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({ id: `r${i}`, competition: `C${i}`, kickoff: `2026-11-23T${String(10 + (24 - i) / 2).padStart(2, "0")}`, origin: "corte" }));
    rows.push({ id: "dup", competition: "C24", kickoff: "2026-11-23T09", origin: "corte" });
    const combo = comboOf(rows);
    assert.equal(combo.length, 20);
    assert.equal(combo[0].id, "dup");
    assert.ok(!combo.some((row) => row.id === "r24"));
    assert.deepEqual(new Set(combo.map((row) => row.origin)), new Set(["combo"]));
    assert.equal(rows.filter((row) => row.origin === "combo").length, 20);
    assert.equal(rows[0].origin, "corte");
  });
});
