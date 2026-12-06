import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bounded, clampLambda, confidenceFrom, lambdasFor, rivalScores, scoreboard, shin, valueCall, type ConfidenceInput } from "./engine";
import { dixonColes, poisson, scoreCells } from "./score-cells";

const near = (actual: number, expected: number, tol = 1e-12) => assert.ok(Math.abs(actual - expected) < tol, `${actual} no es ${expected}`);
const sum = (p: { home: number; draw: number; away: number }) => p.home + p.draw + p.away;

describe("celdas del marcador", () => {
  it("Poisson: e^-λ λ^k / k!, y con λ ≤ 0 todo el peso en 0 goles", () => {
    near(poisson(0, 1.5), Math.exp(-1.5));
    near(poisson(3, 1.5), (Math.exp(-1.5) * 1.5 ** 3) / 6);
    assert.equal(poisson(0, 0), 1);
    assert.equal(poisson(2, 0), 0);
    assert.equal(poisson(0, -1), 1);
  });
  it("Dixon-Coles corrige solo 0-0, 1-0, 0-1 y 1-1, sin bajar de 0", () => {
    near(dixonColes(0, 0, 1.2, 0.9, -0.08), 1 + 1.2 * 0.9 * 0.08);
    near(dixonColes(1, 0, 1.2, 0.9, -0.08), 1 - 0.9 * 0.08);
    near(dixonColes(0, 1, 1.2, 0.9, -0.08), 1 - 1.2 * 0.08);
    near(dixonColes(1, 1, 1.2, 0.9, -0.08), 1.08);
    assert.equal(dixonColes(2, 1, 1.2, 0.9, -0.08), 1);
    assert.equal(dixonColes(1, 2, 1.2, 0.9, -0.08), 1);
    assert.equal(dixonColes(0, 2, 1.2, 0.9, -0.08), 1);
    assert.equal(dixonColes(2, 0, 1.2, 0.9, -0.08), 1);
    assert.equal(dixonColes(1, 1, 1, 1, 3), 0);
    assert.equal(dixonColes(0, 0, 2, 2, 1), 0);
    assert.equal(dixonColes(1, 0, 2, 2, -1), 0);
    assert.equal(dixonColes(0, 1, 2, 2, -1), 0);
    near(dixonColes(0, 0, 1.2, 0.9), 1 + 1.2 * 0.9 * 0.08, 1e-15);
  });
  it("son 121 (0-0 a 10-10), local por filas", () => {
    const cells = scoreCells(1.3, 1.1);
    assert.equal(cells.length, 121);
    assert.deepEqual([cells[0].hg, cells[0].ag, cells[1].hg, cells[1].ag, cells[120].hg, cells[120].ag], [0, 0, 0, 1, 10, 10]);
    near(cells[12].p, poisson(1, 1.3) * poisson(1, 1.1) * 1.08);
  });
});

describe("marcador (scoreboard)", () => {
  it("1X2 de 1,3 contra 1,1 goles (caso fijado)", () => {
    const board = scoreboard(1.3, 1.1);
    // Igualdad exacta: el golden del motor compara byte a byte.
    assert.deepEqual(board.p1x2, { home: 0.40060146648539285, draw: 0.2956448655738445, away: 0.30375366794076264 });
    near(board.pOver25, 0.43029116033796677);
    near(board.pBttsYes, 0.49569318084758074);
    assert.deepEqual(
      board.topScores.map((cell) => [cell.hg, cell.ag]),
      [[1, 1], [1, 0], [0, 0]],
    );
    near(board.topScores[0].p, 0.14010482993217263);
  });
  it("en toda la rejilla de goles el 1X2 suma 1, más/menos y ambos marcan quedan entre 0 y 1", () => {
    for (let h = 0.2; h <= 4; h += 0.3) {
      for (let a = 0.2; a <= 4; a += 0.3) {
        const board = scoreboard(h, a);
        near(sum(board.p1x2), 1, 1e-12);
        assert.ok(board.pOver25 > 0 && board.pOver25 < 1);
        assert.ok(board.pBttsYes > 0 && board.pBttsYes < 1);
        assert.equal(board.matrix.length, 49);
        assert.ok(board.matrix.every((cell) => cell.hg <= 6 && cell.ag <= 6));
        assert.ok(board.topScores[0].p >= board.topScores[1].p && board.topScores[1].p >= board.topScores[2].p);
      }
    }
  });
  it("con los mismos goles local y visita ganan igual; con más goles del local, gana más el local", () => {
    const even = scoreboard(1.2, 1.2);
    near(even.p1x2.home, even.p1x2.away);
    const strong = scoreboard(2.2, 0.8);
    assert.ok(strong.p1x2.home > 0.6 && strong.p1x2.away < 0.15);
  });
  it("rho negativo sube el 0-0 y el 1-1 frente a rho 0", () => {
    const cell = (board: ReturnType<typeof scoreboard>, hg: number, ag: number) => board.matrix.find((c) => c.hg === hg && c.ag === ag)?.p ?? 0;
    const plain = scoreboard(1.3, 1.1, 0);
    const dc = scoreboard(1.3, 1.1, -0.13);
    assert.ok(cell(dc, 0, 0) > cell(plain, 0, 0));
    assert.ok(cell(dc, 1, 1) > cell(plain, 1, 1));
    assert.ok(cell(dc, 1, 0) < cell(plain, 1, 0));
    near(plain.p1x2.draw, scoreboard(1.3, 1.1, 0).p1x2.draw);
    assert.ok(dc.p1x2.draw > plain.p1x2.draw);
  });
  it("con goles no válidos no divide por cero", () => {
    const board = scoreboard(0, 0);
    assert.deepEqual(board.p1x2, { home: 0, draw: 1, away: 0 });
    assert.equal(board.pOver25, 0);
    // Sin masa (corrección que anula el único marcador posible) no hay probabilidad: NaN, no un número inventado.
    const negative = scoreboard(-1, -1, 2);
    assert.ok(Number.isNaN(negative.p1x2.draw));
    assert.equal(negative.pOver25, 0);
  });
  it("con 0,20 contra 0,20 goles la 1X2 no se vuelve a repartir (caso fijado al último bit)", () => {
    assert.deepEqual(scoreboard(0.2, 0.2).p1x2, { home: 0.14915389057291922, draw: 0.7016922188541623, away: 0.14915389057291922 });
  });
  it("si la masa no deja la 1X2 en 1, la reparte otra vez", () => {
    // rho muy negativo hace la corrección del 0-0 enorme: la 1X2 sigue sumando 1.
    near(sum(scoreboard(3.5, 3.5, -0.9).p1x2), 1, 1e-12);
  });
});

describe("goles que reproducen una 1X2 (lambdasFor)", () => {
  it("reproduce una 1X2 normal con Newton", () => {
    const target = { home: 0.45, draw: 0.27, away: 0.28 };
    const [h, a] = lambdasFor(target);
    near(h, 1.5559525828728686);
    near(a, 1.1826398716895412);
    const p = scoreboard(h, a).p1x2;
    near(p.home, target.home, 1e-6);
    near(p.away, target.away, 1e-6);
  });
  it("con un favorito muy marcado (90 % de visita) busca en rejilla y afina", () => {
    const target = { home: 0.03, draw: 0.07, away: 0.9 };
    const [h, a] = lambdasFor(target);
    near(h, 0.755731379305769);
    near(a, 3.9221491763029057);
    const p = scoreboard(h, a).p1x2;
    assert.ok(Math.abs(p.home - target.home) + Math.abs(p.away - target.away) < 0.02);
  });
  it("si Newton no llega (2 % local, 92 % visita), la rejilla y el afinado dejan el error en 0,0004", () => {
    const target = { home: 0.02, draw: 1 - 0.02 - 0.92, away: 0.92 };
    const [h, a] = lambdasFor(target);
    assert.equal(h, 0.6);
    near(a, 3.9390624999999937);
    const p = scoreboard(h, a).p1x2;
    near(Math.abs(p.home - target.home) + Math.abs(p.away - target.away), 0.00040227118614680896, 1e-12);
    const other = lambdasFor({ home: 0.14, draw: 1 - 0.14 - 0.74, away: 0.74 });
    near(other[0], 1.906250000000001);
    near(other[1], 3.981249999999994);
  });
  it("los goles quedan entre 0,20 y 4,00 y el rho cambia el resultado", () => {
    for (const target of [{ home: 0.98, draw: 0.01, away: 0.01 }, { home: 0.01, draw: 0.98, away: 0.01 }, { home: 0.33, draw: 0.34, away: 0.33 }]) {
      for (const lambda of lambdasFor(target)) assert.ok(lambda >= 0.2 && lambda <= 4, `${lambda}`);
    }
    const target = { home: 0.45, draw: 0.27, away: 0.28 };
    assert.notDeepEqual(lambdasFor(target, -0.2), lambdasFor(target));
    const [h, a] = lambdasFor(target, -0.2);
    near(scoreboard(h, a, -0.2).p1x2.home, 0.45, 1e-6);
  });
  it("Newton da hasta 30 pasos (caso fijado al último bit: 10 % local, 16 % visita)", () => {
    assert.deepEqual(lambdasFor({ home: 0.1, draw: 0.74, away: 0.16 }), [0.2, 0.21629412528364628]);
  });
  it("con una 1X2 que no es número devuelve el punto de partida", () => {
    assert.deepEqual(lambdasFor({ home: Number.NaN, draw: 0.3, away: 0.3 }), [1.4, 1.1]);
  });
});

describe("el no favorito marca (rivalScores)", () => {
  it("toma el lado con menos probabilidad de ganar", () => {
    const away = rivalScores({ home: 0.45, draw: 0.27, away: 0.28 });
    assert.equal(away?.side, "away");
    near(away?.p ?? 0, 0.6934608126267108);
    const home = rivalScores({ home: 0.2, draw: 0.3, away: 0.5 });
    assert.equal(home?.side, "home");
    near(home?.p ?? 0, 0.5334292070661775);
  });
  it("con empate entre local y visita, el lado es la visita", () => {
    assert.equal(rivalScores({ home: 0.36, draw: 0.28, away: 0.36 })?.side, "away");
  });
  it("si ni la rejilla reproduce la 1X2 (más de 1 punto), no se muestra", () => {
    assert.equal(rivalScores({ home: 0.98, draw: 0.01, away: 0.01 }), null);
  });
});

describe("probabilidad sin margen (Shin)", () => {
  it("suma 1 y quita más margen al no favorito que el reparto proporcional (casos fijados)", () => {
    const fair = shin(2, 3.4, 4);
    assert.deepEqual(fair, { home: 0.48364771590067224, draw: 0.27998724099844396, away: 0.23636504310088388 });
    assert.ok(fair);
    near(sum(fair), 1, 1e-15);
    const long = shin(1.25, 6, 11);
    assert.ok(long);
    near(long.away, 0.07562635229833937);
    const raw = [1 / 1.25, 1 / 6, 1 / 11];
    const total = raw[0] + raw[1] + raw[2];
    assert.ok(long.home > raw[0] / total, "el favorito queda más alto que en el proporcional");
    assert.ok(long.away < raw[2] / total, "el no favorito queda más bajo");
  });
  it("sin margen (cuotas justas) devuelve las mismas probabilidades", () => {
    const fair = shin(2, 4, 4);
    near(fair?.home ?? 0, 0.5, 1e-9);
    near(fair?.away ?? 0, 0.25, 1e-9);
  });
  it("null con una cuota de 1 o menos, que no es número, margen negativo o de más de 15 %", () => {
    assert.equal(shin(1, 3, 4), null);
    // Cuota 1 con margen bajo (las otras muy altas): también null.
    assert.equal(shin(1, 100, 100), null);
    assert.equal(shin(100, 1, 100), null);
    assert.equal(shin(100, 100, 1), null);
    assert.equal(shin(2, 1, 4), null);
    assert.equal(shin(2, 3, 0.5), null);
    assert.equal(shin(Number.NaN, 3, 4), null);
    assert.equal(shin(2.2, 4, 5), null, "suma 0,9045: las casas pagan de más");
    assert.equal(shin(1.5, 2.5, 3), null, "margen 0,4");
    assert.ok(shin(1.8, 3.4, 4.5), "margen 0,0716");
    assert.equal(shin(1.7, 3.2, 3.9), null, "margen 0,1572");
  });
});

describe("marca de valor del modelo (valueCall)", () => {
  const model = { home: 0.5, draw: 0.25, away: 0.25 };
  it("sin cuota: sin-cuota", () => {
    assert.deepEqual(valueCall(model, null, "media"), { flag: "sin-cuota", side: null, gap: null });
  });
  it("más de 10 puntos sobre el mercado en un lado: revisar ese lado", () => {
    const call = valueCall(model, { home: 0.35, draw: 0.3, away: 0.35 }, "alta");
    assert.equal(call.flag, "revisar");
    assert.equal(call.side, "home");
    near(call.gap ?? 0, 0.15);
  });
  it("hasta 10 puntos: sin-margen, con el lado de mayor diferencia", () => {
    const call = valueCall(model, { home: 0.45, draw: 0.3, away: 0.25 }, "baja");
    assert.equal(call.flag, "sin-margen");
    assert.equal(call.side, "home");
    near(call.gap ?? 0, 0.05);
    assert.equal(valueCall(model, { home: 0.4, draw: 0.35, away: 0.25 }, "baja").flag, "sin-margen", "justo 10 puntos no es revisar");
    assert.equal(valueCall({ home: 0.2, draw: 0.3, away: 0.5 }, { home: 0.25, draw: 0.3, away: 0.45 }, "baja").side, "away");
  });
});

describe("confianza (sección 7)", () => {
  const all: ConfidenceInput = {
    useXg: true,
    seasonUsable: true,
    sample: 10,
    recentHome: 10,
    recentAway: 10,
    lineupHome: true,
    lineupAway: true,
    hasOdds: true,
  };
  it("alta con los cuatro datos", () => {
    assert.deepEqual(confidenceFrom(all), {
      label: "alta",
      score: 74,
      reason: "hay xG de temporada de los dos. hay al menos ocho partidos previos. hay once titulares publicados. hay cuota 1X2",
    });
  });
  it("media con dos o tres, baja con uno o ninguno", () => {
    assert.equal(confidenceFrom({ ...all, hasOdds: false }).label, "media");
    assert.equal(confidenceFrom({ ...all, hasOdds: false }).score, 60);
    assert.equal(confidenceFrom({ ...all, hasOdds: false, lineupAway: false }).label, "media");
    const one = confidenceFrom({ ...all, hasOdds: false, lineupHome: false, useXg: false });
    assert.equal(one.label, "baja");
    assert.equal(one.score, 40);
    assert.equal(
      confidenceFrom({ ...all, useXg: false, sample: 7, recentHome: 7, lineupHome: false, hasOdds: false }).reason,
      "sin xG de temporada de los dos. la muestra reciente no llega a ocho. no hay alineación confirmada de los dos. no hay cuota 1X2",
    );
  });
  it("xG solo cuenta si la temporada sirve", () => {
    assert.match(confidenceFrom({ ...all, seasonUsable: false }).reason, /^sin xG de temporada/);
    assert.equal(confidenceFrom({ ...all, seasonUsable: false }).label, "media");
  });
  it("ocho partidos: los dos con 8 recientes, o la muestra de temporada", () => {
    const base = { ...all, sample: 7, recentHome: 8, recentAway: 8 };
    assert.match(confidenceFrom(base).reason, /hay al menos ocho/);
    assert.match(confidenceFrom({ ...base, recentAway: 7 }).reason, /no llega a ocho/);
    assert.match(confidenceFrom({ ...base, recentHome: 7 }).reason, /no llega a ocho/);
    assert.match(confidenceFrom({ ...base, recentHome: 0, recentAway: 0, sample: 8 }).reason, /hay al menos ocho/);
  });
  it("menos de seis partidos de temporada y de recientes del local: siempre baja", () => {
    assert.equal(confidenceFrom({ ...all, sample: 5, recentHome: 5 }).label, "baja");
    assert.equal(confidenceFrom({ ...all, sample: 6, recentHome: 5, recentAway: 5 }).label, "media");
    assert.equal(confidenceFrom({ ...all, sample: 8, recentHome: 5, recentAway: 5 }).label, "alta");
    assert.equal(confidenceFrom({ ...all, sample: 5, recentHome: 6, recentAway: 9 }).label, "media");
  });
});

describe("topes", () => {
  it("goles esperados entre 0,20 y 4,00", () => {
    assert.equal(clampLambda(0.1), 0.2);
    assert.equal(clampLambda(5), 4);
    assert.equal(clampLambda(1.7), 1.7);
  });
  it("un ajuste multiplica con tope de ±15 %", () => {
    assert.deepEqual(bounded(2, 1.1), { next: 2.2, applied: 1.1 });
    assert.deepEqual(bounded(2, 1.5), { next: 2.3, applied: 1.15 });
    assert.deepEqual(bounded(2, 0.5), { next: 1.7, applied: 0.85 });
  });
});
