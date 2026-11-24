import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeFixture,
  cornersOf,
  cornersReason,
  eloWin,
  fairFrom,
  inputsNote,
  leagueAverage,
  leaguePool,
  quotedFrom,
  sampleGames,
  threeWayQuote,
} from "./model";
import { FIXTURES, getFixture } from "./fixtures";
import { DATA_FETCHED_AT } from "./teams";
import type { BookQuote } from "./books";
import type { Fixture, MarketQuote, Team } from "./types";

const near = (actual: number, expected: number, tol = 1e-12) => assert.ok(Math.abs(actual - expected) < tol, `${actual} no es ${expected}`);
const fixture = (id: string): Fixture => {
  const found = getFixture(id);
  assert.ok(found, `falta la ficha ${id}`);
  return found;
};

describe("ficha de un partido (analyzeFixture) sobre todas las fichas del corte", () => {
  const all = FIXTURES.map((item) => ({ fixture: item, analysis: analyzeFixture(item) }));
  it("el 1X2 suma 1 y cada mercado complementario también", () => {
    for (const { analysis } of all) {
      near(analysis.p1x2.home + analysis.p1x2.draw + analysis.p1x2.away, 1, 1e-9);
      near(analysis.pOver25 + analysis.pUnder25, 1, 1e-12);
      near(analysis.pBttsYes + analysis.pBttsNo, 1, 1e-12);
      near(analysis.pDc1x, analysis.p1x2.home + analysis.p1x2.draw);
      near(analysis.pDc12, analysis.p1x2.home + analysis.p1x2.away);
      near(analysis.pDcX2, analysis.p1x2.draw + analysis.p1x2.away);
    }
  });
  it("los goles esperados quedan entre 0,20 y 4,00, redondeados a dos decimales", () => {
    for (const { analysis } of all) {
      for (const lambda of [analysis.lambdaHome, analysis.lambdaAway]) {
        assert.ok(lambda >= 0.2 && lambda <= 4, `${lambda}`);
        assert.equal(lambda, Number(lambda.toFixed(2)));
      }
    }
  });
  it("el marcador más probable es el primero de los tres más probables y la matriz va de 0-0 a 6-6", () => {
    for (const { analysis } of all) {
      assert.deepEqual(analysis.mostLikelyScore, analysis.topScores?.[0]);
      assert.equal(analysis.matrix.length, 49);
    }
  });
  it("cubre los niveles A, B y C", () => {
    const levels = new Set(all.map(({ analysis }) => analysis.level));
    assert.deepEqual([...levels].sort(), ["A", "B", "C"]);
  });
  it("cada ficha sin cuota 1X2 dice que no hay valor y que la cuota justa es el inverso", () => {
    for (const { analysis } of all.filter(({ analysis }) => analysis.quoteProvider == null)) {
      assert.equal(analysis.valueFlag, "sin-cuota");
      assert.equal(analysis.marketFair, null);
      assert.match(analysis.reasons.at(-1) ?? "", /Ni Wplay ni ESPN/);
    }
  });
});

describe("casos conocidos (números fijados del corte del 3 oct 2026)", () => {
  it("Nivel A: Defensa y Justicia - San Lorenzo, Dixon-Coles mitad con la fuerza de cierres, confianza alta", () => {
    const analysis = analyzeFixture(fixture("401841593"));
    assert.equal(analysis.level, "A");
    assert.equal(analysis.lambdaHome, 1.16);
    assert.equal(analysis.lambdaAway, 0.95);
    near(analysis.p1x2.home, 0.3972186923729031);
    near(analysis.p1x2.draw, 0.3129664996594011);
    near(analysis.p1x2.away, 0.2898148079676961);
    near(analysis.pOver25, 0.35172640926511606);
    near(analysis.pBttsYes, 0.4279087962811922);
    assert.deepEqual(analysis.mostLikelyScore, { hg: 1, ag: 1, p: 0.14166553650611738 });
    assert.equal(analysis.confidenceLabel, "alta");
    assert.equal(analysis.confidence, 74);
    assert.equal(analysis.quoteProvider, "Wplay");
    assert.match(analysis.reasons.at(-1) ?? "", /^Cuotas de Wplay\.co leídas del cupón público/);
    near(analysis.marketFair?.home ?? 0, 0.44548615729450003);
    assert.equal(analysis.valueFlag, "sin-margen");
    assert.equal(analysis.valueSide, "away");
    near(analysis.pCornersOver ?? 0, 0.39850556626046146);
    assert.equal(analysis.cornersLine, 8.5);
    near(analysis.pCornersUnder ?? 0, 1 - 0.39850556626046146);
    assert.deepEqual(
      analysis.adjustments?.map((item) => item.key),
      ["bajas", "tecnico", "rotacion", "local", "decaimiento", "nivel-a", "fuerza-cierre"],
    );
    assert.equal(analysis.fair.home, Math.round((1 / analysis.p1x2.home) * 100) / 100);
  });
  it("selecciones con modelo de Elo de la agenda: Uganda - RD Congo queda en Nivel B", () => {
    const analysis = analyzeFixture(fixture("401918508"));
    assert.equal(analysis.level, "B");
    assert.equal(analysis.lambdaHome, 0.9);
    assert.equal(analysis.lambdaAway, 1.56);
    near(analysis.p1x2.away, 0.5199688069456949);
    assert.equal(analysis.adjustments?.at(-1)?.key, "elo-5.4");
    assert.deepEqual(analysis.quoted, {});
    assert.equal(analysis.valueFlag, "sin-cuota");
  });
  it("Bielorrusia - San Marino: el modelo se aleja más de 10 puntos de la cuota sin margen y pide revisar", () => {
    const analysis = analyzeFixture(fixture("401861114"));
    assert.equal(analysis.valueFlag, "revisar");
    near(analysis.valueGap ?? 0, 0.2009234710980887);
    assert.ok(analysis.reasons.includes("Revisar: el modelo y la cuota sin margen difieren más de 10 puntos. No es valor."));
  });
  it("India - Brasil: cuota de ESPN (DraftKings) con un lado en 1,00: no hay probabilidad sin margen", () => {
    const analysis = analyzeFixture(fixture("401903233"));
    assert.equal(analysis.level, "C");
    assert.equal(analysis.quoteProvider, "DraftKings");
    assert.deepEqual(analysis.quoted, { home: 61, draw: 21, away: 1 });
    assert.equal(analysis.marketFair, null);
    assert.equal(analysis.pCornersOver, null);
    assert.equal(analysis.cornersLine, 0);
    assert.match(analysis.reasons.at(-1) ?? "", /^Cuotas 1X2 de DraftKings, vía ESPN/);
    assert.match(analysis.reasons[1], /FotMob no publicó córners/);
  });
});

describe("razones de la ficha", () => {
  const base = fixture("401841593");
  it("ida y vuelta o eliminatoria: avisa que no se calcula la clasificación", () => {
    const note = "No hay marcador global publicado. No se calcula la probabilidad de clasificar.";
    assert.ok(analyzeFixture({ ...base, round: "Vuelta" }).reasons.includes(note));
    assert.ok(analyzeFixture({ ...base, note: "eliminatoria" }).reasons.includes(note));
    assert.ok(!analyzeFixture({ ...base, round: "Fecha 12", note: null }).reasons.includes(note));
  });
  it("sede neutral en la sede o en la nota", () => {
    const neutral = analyzeFixture({ ...base, id: "prueba-neutral", venue: "Neutral" });
    assert.ok(neutral.adjustments?.some((item) => item.key === "sede"));
    const noted = analyzeFixture({ ...base, id: "prueba-neutral", venue: "", note: "sede neutral" });
    assert.ok(noted.adjustments?.some((item) => item.key === "sede"));
  });
  it("partido antes de la tabla de temporada o con fecha ilegible: la tabla no entra", () => {
    for (const kickoff of ["2026-09-01T12:00:00Z", "sin fecha"]) {
      const analysis = analyzeFixture({ ...base, id: "prueba-fuga", kickoff });
      assert.ok(analysis.adjustments?.some((item) => item.key === "fuga"), kickoff);
    }
  });
  it("un partido que empieza justo a la hora de la tabla ya la usa", () => {
    const analysis = analyzeFixture({ ...base, id: "prueba-hora", kickoff: DATA_FETCHED_AT });
    assert.ok(!analysis.adjustments?.some((item) => item.key === "fuga"));
  });
  it("el Elo de liga se informa pero solo entra en copa o selecciones", () => {
    const cup = analyzeFixture(fixture("401861111"));
    assert.equal(
      cup.reasons[2],
      "Elo de eloratings.net: FIN 1532, ALB 1632. La expectativa de victoria del local, sin modelar el empate, es 35.99%. En copa o selección entra un ajuste acotado.",
    );
    assert.match(cup.reasons[2], /En copa o selección entra un ajuste acotado\.$/);
    assert.ok(cup.eloHomeWin != null && cup.eloHomeWin > 0 && cup.eloHomeWin < 1);
    const league = analyzeFixture({ ...fixture("401861111"), leagueId: "epl" });
    assert.match(league.reasons[2], /No entra en el 1X2 de liga\.$/);
    const club = analyzeFixture(base);
    assert.equal(club.eloHomeWin, null);
    assert.match(club.reasons[2], /^No hay Elo de clubes/);
  });
  it("Nivel A con un equipo sin fuerza de cierres: queda el Dixon-Coles solo", () => {
    const analysis = analyzeFixture({ ...fixture("401841593"), id: "prueba-fuerza", leagueId: "brasileirao", homeId: "2029", awayId: "3456" });
    assert.equal(analysis.level, "A");
    assert.ok(!analysis.adjustments?.some((item) => item.key === "fuerza-cierre"));
    const swapped = analyzeFixture({ ...fixture("401841593"), id: "prueba-fuerza", leagueId: "brasileirao", homeId: "3456", awayId: "2029" });
    assert.ok(!swapped.adjustments?.some((item) => item.key === "fuerza-cierre"));
  });
  it("las fuentes de los datos dependen de si hay xG", () => {
    const withXg = analyzeFixture(base);
    assert.match(withXg.reasons[0], /^Goles esperados con el xG de FotMob/);
    assert.match(withXg.inputs, /^xG y córners: FotMob\./);
    const noXg = analyzeFixture(fixture("401903233"));
    assert.match(noXg.reasons[0], /^Sin xG de FotMob/);
    assert.match(noXg.inputs, /^Marcador y tabla: ESPN\./);
  });
});

describe("cuotas publicadas de la ficha (quotedFrom)", () => {
  const book: BookQuote = {
    home: "A",
    away: "B",
    homeOdd: 2.1,
    drawOdd: 3.3,
    awayOdd: 3.6,
    over25: 1.9,
    under25: 1.95,
    bttsYes: 1.8,
    bttsNo: 2,
    cornersOver: 1.85,
    cornersUnder: 1.9,
    provider: "Wplay",
  };
  const market: MarketQuote = {
    provider: "DraftKings",
    home: 2.2,
    draw: 3.1,
    away: 3.4,
    over: 1.8,
    under: 2.05,
    line: 2.5,
    bttsYes: 1.75,
    bttsNo: 2.1,
    dc1x: 1.3,
    dc12: 1.33,
    dcx2: 1.6,
    dnbHome: 1.5,
    dnbAway: 2.6,
    cornersOver: 1.7,
    cornersUnder: 2.0,
  };
  it("la casa leída manda sobre ESPN en 1X2, goles, ambos marcan y córners; doble oportunidad y DNB salen de ESPN", () => {
    assert.deepEqual(quotedFrom(book, market), {
      provider: "Wplay",
      quoted: {
        home: 2.1,
        draw: 3.3,
        away: 3.6,
        over25: 1.9,
        under25: 1.95,
        bttsYes: 1.8,
        bttsNo: 2,
        dc1x: 1.3,
        dc12: 1.33,
        dcx2: 1.6,
        dnbHome: 1.5,
        dnbAway: 2.6,
        cornersOver: 1.85,
        cornersUnder: 1.9,
      },
    });
  });
  it("sin casa leída, todo de ESPN; goles solo si la línea es 2,5", () => {
    assert.deepEqual(quotedFrom(null, market).quoted, {
      home: 2.2,
      draw: 3.1,
      away: 3.4,
      over25: 1.8,
      under25: 2.05,
      bttsYes: 1.75,
      bttsNo: 2.1,
      dc1x: 1.3,
      dc12: 1.33,
      dcx2: 1.6,
      dnbHome: 1.5,
      dnbAway: 2.6,
      cornersOver: 1.7,
      cornersUnder: 2.0,
    });
    assert.equal(quotedFrom(null, market).provider, "DraftKings");
    const otherLine = quotedFrom(null, { ...market, line: 3.5 }).quoted;
    assert.equal(otherLine.over25, undefined);
    assert.equal(otherLine.under25, undefined);
  });
  it("una cuota en 0 de la casa no deja pasar la de ESPN en 1X2 y goles, pero sí en ambos marcan y córners", () => {
    const zero = { ...book, homeOdd: 0, drawOdd: 0, awayOdd: 0, over25: 0, under25: 0, bttsYes: 0, bttsNo: 0, cornersOver: 0, cornersUnder: 0 };
    assert.deepEqual(quotedFrom(zero, market).quoted, {
      bttsYes: 1.75,
      bttsNo: 2.1,
      dc1x: 1.3,
      dc12: 1.33,
      dcx2: 1.6,
      dnbHome: 1.5,
      dnbAway: 2.6,
      cornersOver: 1.7,
      cornersUnder: 2.0,
    });
  });
  it("sin casa ni ESPN no hay cuotas ni proveedor", () => {
    assert.deepEqual(quotedFrom(null, null), { provider: null, quoted: {} });
  });
  it("la casa sin goles deja los de ESPN", () => {
    const quoted = quotedFrom({ ...book, over25: null, under25: undefined }, market).quoted;
    assert.equal(quoted.over25, 1.8);
    assert.equal(quoted.under25, 2.05);
  });
});

function team(overrides: Partial<Team> = {}): Team {
  return {
    id: "t",
    name: "Equipo",
    short: "EQU",
    leagueId: "epl",
    gp: 10,
    w: 4,
    d: 3,
    l: 3,
    gf: 14,
    ga: 12,
    pts: 15,
    form: "",
    table: "",
    source: "",
    home: { gp: 5, gf: 8, ga: 5 },
    away: { gp: 5, gf: 6, ga: 7 },
    xg: null,
    xga: null,
    xgPlayed: null,
    corners: null,
    cornersPlayed: null,
    statsSource: null,
    elo: null,
    eloSource: null,
    ...overrides,
  };
}

describe("piezas de la ficha", () => {
  it("cuotas justas: inverso de la probabilidad con tope 0,035–0,92, a dos decimales", () => {
    assert.deepEqual(fairFrom({ home: 0.5, draw: 0.3, away: 0.2 }, 0.55, 0.6), {
      home: 2,
      draw: 3.33,
      away: 5,
      over25: 1.82,
      under25: 2.22,
      bttsYes: 1.67,
      bttsNo: 2.5,
      dc1x: 1.25,
      dc12: 1.43,
      dcx2: 2,
      dnbHome: 1.4,
      dnbAway: 3.5,
    });
    // Empate casi seguro: el empate no válido reparte sobre al menos 0,08.
    assert.deepEqual(fairFrom({ home: 0.03, draw: 0.94, away: 0.03 }, 0.01, 0.99), {
      home: 28.57,
      draw: 1.09,
      away: 28.57,
      over25: 28.57,
      under25: 1.09,
      bttsYes: 1.09,
      bttsNo: 28.57,
      dc1x: 1.09,
      dc12: 16.67,
      dcx2: 1.09,
      dnbHome: 2.67,
      dnbAway: 2.67,
    });
  });
  it("la liga son los equipos que jugaron (uno con un partido cuenta); sin partidos la media es 1,25", () => {
    const one = team({ gp: 1, gf: 4 });
    const none = team({ gp: 0, gf: 0 });
    assert.deepEqual(leaguePool([one, none, team()]), [one, team()]);
    near(leagueAverage([one, team()]), 18 / 11);
    assert.equal(leagueAverage([]), 1.25);
    assert.equal(leagueAverage([one]), 4);
  });
  it("córners: Poisson de la suma a la línea de la casa (o la de ESPN); sin línea o sin córners no hay probabilidad", () => {
    const home = team({ corners: 50, cornersPlayed: 10 });
    const away = team({ corners: 40, cornersPlayed: 10 });
    const book = { cornersLine: 9.5 } as BookQuote;
    const market = { cornersLine: 8.5 } as MarketQuote;
    const withBook = cornersOf(home, away, book, market);
    assert.equal(withBook.cornersLine, 9.5);
    assert.equal(withBook.cornerHome, 5);
    assert.equal(withBook.cornerAway, 4);
    near(withBook.pCornersOver ?? 0, 0.4125916622717679, 1e-12); // P(10 o más | λ = 9)
    assert.equal(cornersOf(home, away, null, market).cornersLine, 8.5);
    const zero = cornersOf(home, away, { cornersLine: 0 } as BookQuote, market);
    assert.equal(zero.cornersLine, 0, "una línea 0 de la casa no cede a ESPN");
    assert.equal(zero.pCornersOver, null);
    const half = cornersOf(home, away, { cornersLine: 0.5 } as BookQuote, null);
    assert.equal(half.cornersLine, 0.5);
    assert.ok((half.pCornersOver ?? 0) > 0.9);
    assert.deepEqual(cornersOf(home, away, null, null), { cornerHome: 5, cornerAway: 4, pCornersOver: null, cornersLine: 0 });
    assert.equal(cornersOf(home, team({ corners: null, cornersPlayed: 10 }), book, null).pCornersOver, null);
    assert.equal(cornersOf(team({ corners: 50, cornersPlayed: 0 }), away, book, null).cornerHome, null);
    assert.equal(cornersOf(team({ corners: null, cornersPlayed: 9 }), away, book, null).pCornersOver, null);
  });
  it("razón de córners: la de los dos o el aviso de que falta alguno", () => {
    const both = { cornerHome: 5, cornerAway: 4.25, pCornersOver: null, cornersLine: 0 };
    assert.equal(cornersReason(team({ short: "LOC" }), team({ short: "VIS" }), both), "Córners a favor en FotMob: LOC 5.00 por partido, VIS 4.25.");
    for (const one of [{ ...both, cornerHome: null }, { ...both, cornerAway: null }]) {
      assert.match(cornersReason(team(), team(), one), /^FotMob no publicó córners/);
    }
  });
  it("victoria del local por Elo: 50 % con Elo igual, 64 % con 100 de diferencia, null sin los dos", () => {
    assert.equal(eloWin(team({ elo: 1800 }), team({ elo: 1800 })), 0.5);
    near(eloWin(team({ elo: 1900 }), team({ elo: 1800 })) ?? 0, 1 / (1 + 10 ** (-0.25)), 1e-15);
    assert.equal(eloWin(team({ elo: 1800 }), team()), null);
    assert.equal(eloWin(team(), team({ elo: 1800 })), null);
  });
  it("cuota 1X2 completa solo con los tres lados", () => {
    assert.deepEqual(threeWayQuote({ home: 2, draw: 3, away: 4 }), [2, 3, 4]);
    assert.equal(threeWayQuote({ home: 2, draw: 3 }), null);
    assert.equal(threeWayQuote({ home: 2, away: 4 }), null);
    assert.equal(threeWayQuote({ draw: 3, away: 4 }), null);
  });
  it("sin xG, la nota de fuentes dice la del equipo local tal cual", () => {
    const input = { home: team({ statsSource: "" }), away: team(), xg: null } as Parameters<typeof inputsNote>[0];
    assert.equal(inputsNote(input), "Marcador y tabla: ESPN. Goles previos: ficha del corte, solo anteriores al inicio. ");
    const missing = { ...input, home: team() };
    assert.match(inputsNote(missing), /Sin xG de FotMob\.$/);
  });
  it("la muestra de temporada son los partidos con xG; sin xG, todos", () => {
    assert.equal(sampleGames(team({ gp: 12, xgPlayed: 9 })), 9);
    assert.equal(sampleGames(team({ gp: 12, xgPlayed: null })), 12);
    assert.equal(sampleGames(team({ gp: 12, xgPlayed: 0 })), 12);
  });
});
