import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { analyzeCounts, analyzeLevelC, fromLambdas, shrinkRate } from "./recent-math";
import { scoreboard } from "./engine";

const near = (actual: number, expected: number, tol = 1e-12) => assert.ok(Math.abs(actual - expected) < tol, `${actual} no es ${expected}`);
const KICKOFF = Date.parse("2026-11-01T00:00:00Z");
const game = (daysBefore: number, goalsFor: number, goalsAgainst: number) => ({
  ts: (KICKOFF - daysBefore * 86_400_000) / 1000,
  goalsFor,
  goalsAgainst,
});

describe("contracción hacia la media", () => {
  it("pesa la muestra contra 8 partidos de la media (o los que se pidan)", () => {
    near(shrinkRate(2, 8), (16 + 8 * 1.25) / 16);
    near(shrinkRate(2, 4, 1.4, 6), (8 + 6 * 1.4) / 10);
    assert.equal(shrinkRate(3, 0), 1.25);
    assert.equal(shrinkRate(3, -2, 1.1), 1.1);
  });
});

describe("tarjeta desde dos goles esperados (niveles B y C)", () => {
  it("1,3 contra 1,1: la misma 1X2 que el marcador del motor, con cuotas justas a dos decimales", () => {
    const card = fromLambdas(1.3, 1.1);
    assert.ok(card);
    const board = scoreboard(1.3, 1.1);
    near(card.p1x2.home, board.p1x2.home);
    near(card.p1x2.draw, board.p1x2.draw);
    near(card.p1x2.away, board.p1x2.away);
    near(card.pOver25, 0.43029116033796677);
    near(card.pBttsYes, 0.49569318084758074);
    near(card.pUnder25, 1 - card.pOver25);
    near(card.pBttsNo, 1 - card.pBttsYes);
    assert.deepEqual(card.mostLikely, { hg: 1, ag: 1, p: 0.14010482993217263 });
    assert.deepEqual([card.fairHome, card.fairDraw, card.fairAway], [2.5, 3.38, 3.29]);
    assert.equal(card.matrix.length, 49);
    near(card.matrix[0].p, board.matrix[0].p);
    assert.deepEqual([card.matrix[48].hg, card.matrix[48].ag], [6, 6]);
  });
  it("los goles quedan entre 0,20 y 4,00 y las cuotas justas entre 1,09 y 28,57", () => {
    const wild = fromLambdas(9, 0.01);
    assert.ok(wild);
    assert.equal(wild.lambdaHome, 4);
    assert.equal(wild.lambdaAway, 0.2);
    assert.equal(wild.fairHome, 1.09);
    assert.equal(wild.fairAway, 28.57);
  });
  it("con dos marcadores igual de probables, el más probable es el primero (0-0 antes que 1-1)", () => {
    const card = fromLambdas(1, 1);
    assert.deepEqual([card?.mostLikely.hg, card?.mostLikely.ag], [0, 0]);
  });
  it("con goles que no son número no hay marcador más probable", () => {
    const card = fromLambdas(Number.NaN, 1);
    assert.deepEqual(card?.mostLikely, { hg: 0, ag: 0, p: Number.NaN });
  });
});

describe("Nivel C con conteos (sin fechas)", () => {
  it("contrae cada tasa con 8 partidos y pone 1,10 / 0,91 de local y visita", () => {
    const card = analyzeCounts(10, 15, 8, 10, 9, 14);
    assert.ok(card);
    near(card.lambdaHome, 1.4972222222222225);
    near(card.lambdaAway, 0.9352777777777778);
    near(card.p1x2.home, 0.4932207564097207);
  });
  it("sin partidos de alguno, no hay tarjeta", () => {
    assert.equal(analyzeCounts(0, 0, 0, 5, 5, 5), null);
    assert.equal(analyzeCounts(5, 5, 5, 0, 0, 0), null);
    assert.ok(analyzeCounts(1, 1, 1, 1, 1, 1));
  });
  it("con goles extremos se queda en el tope", () => {
    assert.equal(analyzeCounts(1, 40, 0, 1, 0, 40)?.lambdaHome, 4);
    assert.equal(analyzeCounts(1, 0, 40, 1, 40, 0)?.lambdaAway, 4);
    near(analyzeCounts(30, 0, 0, 30, 0, 0)?.lambdaAway ?? 0, ((8 * 1.25) / 38) * 0.91);
    assert.equal(analyzeCounts(60, 0, 0, 60, 0, 0)?.lambdaAway, 0.2);
    assert.equal(analyzeCounts(60, 0, 0, 60, 0, 0)?.lambdaHome, 0.2);
  });
});

describe("Nivel C con fechas (vida media 120 días)", () => {
  const home = [game(3, 2, 0), game(10, 1, 1), game(17, 3, 1)];
  const away = [game(4, 0, 2), game(11, 1, 1)];
  it("caso fijado: pesa por antigüedad, contrae con 8 y aplica 1,10 / 0,91 sin factores de liga", () => {
    const card = analyzeLevelC(home, away, KICKOFF);
    assert.ok(card);
    near(card.lambdaHome, 1.5086185620167356);
    near(card.lambdaAway, 0.9996575591826609);
    near(card.p1x2.home, 0.4804422655099407);
  });
  it("con la media y los factores de la liga usa esos; en sede neutral no hay ventaja", () => {
    const plain = analyzeLevelC(home, away, KICKOFF, { neutral: true });
    const league = analyzeLevelC(home, away, KICKOFF, { homeFactor: 1.2, awayFactor: 0.8 });
    assert.ok(plain && league);
    near(league.lambdaHome, plain.lambdaHome * 1.2);
    near(league.lambdaAway, plain.lambdaAway * 0.8);
    const base = analyzeLevelC(home, away, KICKOFF);
    near(base?.lambdaHome ?? 0, plain.lambdaHome * 1.1);
    near(base?.lambdaAway ?? 0, plain.lambdaAway * 0.91);
    const half = analyzeLevelC(home, away, KICKOFF, { homeFactor: 1.2, awayFactor: null });
    near(half?.lambdaHome ?? 0, plain.lambdaHome * 1.1);
    const prior = analyzeLevelC(home, away, KICKOFF, { neutral: true, prior: 2 });
    assert.ok((prior?.lambdaHome ?? 0) > plain.lambdaHome);
    const zeroPrior = analyzeLevelC(home, away, KICKOFF, { neutral: true, prior: 0 });
    near(zeroPrior?.lambdaHome ?? 0, plain.lambdaHome);
  });
  it("un partido de hace 120 días pesa la mitad que uno de hoy", () => {
    const recent = analyzeLevelC([game(0, 4, 0), game(120, 0, 0)], [game(0, 0, 0)], KICKOFF, { neutral: true, prior: 1 });
    // Ataque del local: (4 × 1 + 0 × 0,5) / 1,5 contraído con 8 hacia 1; defensa de la visita: 0 con peso 1 hacia 1.
    const attack = (1.5 * (4 / 1.5) + 8) / 9.5;
    const defense = 8 / 9;
    near(recent?.lambdaHome ?? 0, (attack + defense) / 2, 1e-12);
  });
  it("no cuenta partidos sin fecha ni posteriores al inicio; ts en milisegundos también sirve", () => {
    const withJunk = [...home, { ts: null, goalsFor: 9, goalsAgainst: 9 }, game(-2, 9, 9)];
    assert.deepEqual(analyzeLevelC(withJunk, away, KICKOFF), analyzeLevelC(home, away, KICKOFF));
    const ms = home.map((item) => ({ ...item, ts: item.ts * 1000 }));
    assert.deepEqual(analyzeLevelC(ms, away, KICKOFF), analyzeLevelC(home, away, KICKOFF));
    assert.equal(analyzeLevelC([], away, KICKOFF), null);
    assert.equal(analyzeLevelC(home, [{ ts: null, goalsFor: 1, goalsAgainst: 1 }], KICKOFF), null);
    assert.ok(analyzeLevelC([game(0, 1, 1)], away, KICKOFF), "un partido del mismo día cuenta");
  });
});
