import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  bestOdds,
  blendMarket,
  bookPrice,
  fairOf,
  hasMarketOdds,
  ladderOf,
  ladderTotal,
  liteOffer,
  marketOnly,
  presentAnalysis,
  presentRecent,
  publication,
  reviewNote,
  wplayFair,
  type BookPrice,
  type OddsRow,
} from "./publish";
import { AGENDA } from "./agenda";
import { nationForMatch } from "./nations";
import { getAnalysis } from "./model";
import { FIXTURES } from "./fixtures";
import { fromLambdas } from "./recent-math";

const near = (actual: number, expected: number, tol = 1e-12) => assert.ok(Math.abs(actual - expected) < tol, `${actual} no es ${expected}`);
const sum = (p: { home: number; draw: number; away: number }) => p.home + p.draw + p.away;
const MODEL = { home: 0.45, draw: 0.27, away: 0.28 };
const row = (house: string, texts: string[], withdrawn: boolean[] = []): OddsRow => ({
  house,
  cells: texts.map((text, i) => ({ text, withdrawn: withdrawn[i] ?? false })),
});

describe("probabilidad publicada (partidos reales del corte del 16 nov)", () => {
  it("con 3+ casas se publica el consenso solo (peso 1) y avisa si el modelo se aleja más de 10 puntos", () => {
    const pub = publication("dngkCqFs", MODEL, 2.6);
    assert.equal(pub.marketSource, "consenso");
    assert.equal(pub.weight, 1);
    assert.equal(pub.books, 3);
    assert.deepEqual(pub.published, pub.consensus);
    near(pub.published.away, 0.4262013982367982);
    near(pub.gap, 0.14620139823679817);
    assert.equal(pub.review, "Revisar: el modelo y el consenso difieren más de 10 puntos.");
    assert.equal(pub.readAt, "2026-11-16T17:18:22-05:00");
  });
  it("con 4 casas y una que paga 4,7 % sobre las demás: marca de valor en esa casa", () => {
    const pub = publication("S8QIRNX7", MODEL);
    assert.equal(pub.review, null);
    assert.equal(pub.values.length, 1);
    // Cuatro casas: la mediana es el promedio de las dos del medio.
    assert.deepEqual(pub.published, { home: 0.3969928319748286, draw: 0.2593871657713497, away: 0.3436200022538218 });
    assert.equal(pub.values[0].house, "Stake.latam");
    assert.equal(pub.values[0].side, "home");
    near(pub.values[0].ev, 0.046699239860247044);
  });
  it("dos casas con valor en el mismo lado: primero la de más valor", () => {
    const pub = publication("YTZZZsM7", MODEL);
    assert.deepEqual(pub.values.map((mark) => [mark.house, mark.odds]), [["Betplay", 3.3], ["Stake.latam", 3.2]]);
  });
  it("con menos de 3 casas y sin Wplay de la Lista queda el modelo", () => {
    const pub = publication("Gxw4a13T", MODEL);
    assert.equal(pub.marketSource, null);
    assert.equal(pub.weight, 0);
    assert.deepEqual(pub.published, MODEL);
    assert.equal(pub.books, 2);
    assert.equal(pub.gap, 0);
  });
  it("partido sin cuotas: el modelo, sin casas ni hora", () => {
    assert.deepEqual(publication("no-existe", MODEL), {
      model: MODEL,
      consensus: null,
      published: MODEL,
      books: 0,
      readAt: null,
      weight: 0,
      marketSource: null,
      market: null,
      gap: 0,
      values: [],
      review: null,
    });
    assert.equal(marketOnly("no-existe"), null);
    assert.equal(bestOdds("no-existe"), null);
    assert.equal(hasMarketOdds("no-existe"), false);
  });
  it("Nivel M: sin modelo, con consenso se publica el mercado solo", () => {
    const only = marketOnly("dngkCqFs");
    assert.ok(only);
    assert.equal(only.marketSource, "consenso");
    assert.deepEqual(only.model, only.consensus);
    assert.equal(only.gap, 0);
    assert.equal(only.review, null);
    assert.equal(only.weight, 1);
    assert.equal(marketOnly("Gxw4a13T"), null);
  });
  it("en todos los partidos con cuotas la publicada suma 1", () => {
    for (const id of ["dngkCqFs", "U7g5bUNa", "YgNbVTho", "S8QIRNX7", "Gxw4a13T"]) {
      near(sum(publication(id, MODEL).published), 1, 1e-12);
    }
  });
});

describe("mejor cuota", () => {
  it("toma la casa que más paga en cada resultado y dice el margen que queda", () => {
    const best = bestOdds("dngkCqFs");
    assert.deepEqual(best, {
      home: { house: "Betplay", odds: 2.95 },
      draw: { house: "Betano", odds: 3.4 },
      away: { house: "Wplay", odds: 2.2 },
      houses: 3,
      margin: 1 / 2.95 + 1 / 3.4 + 1 / 2.2 - 1,
      readAt: "2026-11-16T17:18:22-05:00",
    });
    assert.equal(bestOdds("Gxw4a13T")?.houses, 2);
    // Wplay y Stake pagan 3,90 el empate: queda la primera leída.
    assert.deepEqual(bestOdds("EJo6seyf")?.draw, { house: "Wplay", odds: 3.9 });
    assert.equal(bestOdds("QmUPitMb"), null, "con una sola casa no hay comparación");
    assert.equal(hasMarketOdds("QmUPitMb"), true);
  });
  it("la cuota de Wplay de la Lista solo completa con menos de 2 casas, ninguna Wplay y las tres cuotas > 1", () => {
    const lite = { odds: [2.1, 3.3, 3.5], readAt: "2026-11-16T10:00:00-05:00" };
    const one: BookPrice = { house: "Betano.co", home: 2, draw: 3, away: 4, fair: MODEL };
    assert.deepEqual(liteOffer(lite, [one]), { house: "Wplay", prices: [2.1, 3.3, 3.5] });
    assert.deepEqual(liteOffer({ ...lite, odds: [2.1, 3.3, 3.5, 9] }, []), { house: "Wplay", prices: [2.1, 3.3, 3.5] });
    assert.equal(liteOffer(undefined, [one]), null);
    assert.equal(liteOffer(lite, [one, { ...one, house: "Stake.latam" }]), null);
    assert.equal(liteOffer(lite, [{ ...one, house: "Wplay.co" }]), null);
    assert.equal(liteOffer({ ...lite, odds: [2.1, 1, 3.5] }, []), null);
  });
});

describe("Wplay de la Lista sin margen", () => {
  it("Shin de las tres primeras cuotas; nada si falta la fila o alguna cuota", () => {
    const fair = wplayFair({ odds: [2, 3.4, 4, 7], readAt: "x" });
    assert.ok(fair);
    near(fair.home, 0.48364771590067224);
    assert.equal(wplayFair(undefined), null);
    assert.equal(wplayFair({ odds: [2, 3.4], readAt: "x" }), null);
    assert.deepEqual(wplayFair({ odds: [2, 3.4, 4], readAt: "x" }), fair);
    assert.equal(wplayFair({ odds: null as unknown as number[], readAt: "x" }), null);
    assert.equal(wplayFair({ odds: [1, 3.4, 4], readAt: "x" }), null);
  });
});

describe("una fila de cuotas de la pestaña", () => {
  it("solo de las 5 casas colombianas, completa, vigente y con margen válido", () => {
    const ok = bookPrice(row(" Betano.co ", ["2.00", "3.40", "4.00"]));
    assert.ok(ok);
    assert.equal(ok.house, " Betano.co ");
    assert.deepEqual([ok.home, ok.draw, ok.away], [2, 3.4, 4]);
    near(sum(ok.fair), 1, 1e-15);
    for (const house of ["wplay.co", "BETPLAY", "Stake.latam", "bwin.co"]) assert.ok(bookPrice(row(house, ["2", "3.4", "4"])), house);
    assert.equal(bookPrice(row("bet365.us", ["2", "3.4", "4"])), null);
    assert.equal(bookPrice(row("Betano.co", ["2", "3.4"])), null);
    assert.equal(bookPrice(row("Betano.co", ["2", "3.4", "4"], [false, true])), null);
    assert.equal(bookPrice(row("Betano.co", ["1", "3.4", "4"])), null);
    assert.equal(bookPrice(row("Betano.co", ["1.5", "2.5", "3"])), null, "margen del 40 %");
    assert.deepEqual(bookPrice(row("Betano.co", ["2", "3.4", "4", "9"]))?.home, 2);
  });
});

describe("escalera de goles de Wplay", () => {
  it("quita el margen de cada línea y descarta filas de otra casa, incompletas o retiradas", () => {
    const rows = [
      row("Wplay.co", ["2.5", "1.90", "1.90"]),
      row("Wplay.co", ["0.5", "1.10", "6.00"]),
      row("Betano.co", ["3.5", "3", "1.4"]),
      row("Wplay.co", ["0.5", "1.05"]),
      row("Wplay.co", ["3.5", "3", "1.4"], [false, true, false]),
      row("Wplay.co", ["4.5", "6", "1.1"], [false, false, true]),
      row("Wplay.co", ["0", "1.5", "2.5"]),
      row("Wplay.co", ["3.5", "1", "1.4"]),
      row("Wplay.co", ["3.5", "3", "1"]),
      row("Wplay.co", ["4.5", "6", "1.1"], [true, false, false]),
    ];
    const lines = ladderOf(rows);
    assert.equal(lines.length, 3);
    assert.deepEqual(lines[0], { line: 2.5, over: 0.5 });
    assert.equal(lines[1].line, 0.5);
    near(lines[1].over, 1 / 1.1 / (1 / 1.1 + 1 / 6));
    assert.equal(lines[2].line, 4.5);
  });
  it("el total es el Poisson que mejor reproduce la escalera (de 0,05 en 0,05)", () => {
    const at = (total: number, line: number) => {
      let term = Math.exp(-total);
      let under = 0;
      for (let goals = 0; goals <= Math.floor(line); goals += 1) {
        under += term;
        term *= total / (goals + 1);
      }
      return 1 - under;
    };
    const ladder = [0.5, 1.5, 2.5, 3.5].map((line) => ({ line, over: at(2.7, line) }));
    near(ladderTotal(ladder), 2.7, 1e-9);
    const high = [0.5, 1.5, 2.5].map((line) => ({ line, over: at(5.95, line) }));
    near(ladderTotal(high), 5.95, 1e-9);
    assert.equal(ladderTotal([]), 0.4, "sin líneas, el primer total de la búsqueda");
  });
  it("avisa revisar si los goles del modelo difieren más de 0,6 de la escalera; eso manda sobre el consenso", () => {
    assert.equal(
      reviewNote(0.2, 2.6, 1.9),
      "Revisar: los goles del modelo (1.90) y los de la escalera de Wplay (2.60) difieren más de 0,6.",
    );
    assert.equal(reviewNote(0.2, 2.6, 2.1), "Revisar: el modelo y el consenso difieren más de 10 puntos.");
    assert.equal(reviewNote(0.05, 2.6, 3.3), "Revisar: los goles del modelo (3.30) y los de la escalera de Wplay (2.60) difieren más de 0,6.");
    assert.equal(reviewNote(0.05, 2.6, 3.1), null);
    assert.equal(reviewNote(0.05, null, 9), null);
    assert.equal(reviewNote(0.05, 2.6, null), null);
    assert.equal(reviewNote(0.05, 2.6, undefined), null);
  });
});

describe("mezcla en log-odds", () => {
  it("peso 1 o más: el mercado normalizado; peso 0: el modelo; 0,8: entre los dos y suma 1", () => {
    const market = { home: 0.3, draw: 0.3, away: 0.4 };
    assert.deepEqual(blendMarket(MODEL, market, 1), market);
    assert.deepEqual(blendMarket(MODEL, market, 1.5), market);
    const zero = blendMarket(MODEL, market, 0);
    near(zero.home, MODEL.home, 1e-12);
    const mixed = blendMarket(MODEL, market);
    assert.deepEqual(mixed, { home: 0.3291175010330371, draw: 0.29499444020591187, away: 0.3758880587610511 });
    near(sum(mixed), 1, 1e-15);
    assert.ok(mixed.home > market.home && mixed.home < MODEL.home);
    assert.ok(mixed.home - market.home < MODEL.home - mixed.home, "pesa más el mercado");
  });
  it("cuota justa de la publicada: entre 1,09 y 28,57", () => {
    assert.equal(fairOf(0.5), 2);
    assert.equal(fairOf(0.99), 1.09);
    assert.equal(fairOf(0.001), 28.57);
    assert.equal(fairOf(0.035), 28.57);
    near(fairOf(0.036), 1 / 0.036);
    near(fairOf(0.04), 25);
  });
});

describe("lo que muestra la ficha (presentAnalysis / presentRecent)", () => {
  const analysis = getAnalysis(FIXTURES[0]);
  it("con consenso y una casa con valor, antes del inicio: marca de valor con la casa y el lado", () => {
    const shown = presentAnalysis("S8QIRNX7", analysis);
    assert.equal(shown.valueFlag, "valor");
    assert.equal(shown.valueSide, "home");
    near(shown.valueGap ?? 0, 0.046699239860247044);
    assert.equal(shown.valueNote, "Valor en Stake.latam, local, cuota 2.60: 4.7% sobre el consenso de las otras casas. No es una recomendación.");
    assert.deepEqual(shown.modelPure, analysis.p1x2);
    assert.equal(shown.fair.home, fairOf(shown.p1x2.home));
    assert.equal(shown.fair.over25, analysis.fair.over25);
  });
  it("a 10 minutos o menos del inicio ya no marca valor", () => {
    const soon = new Date(Date.now() + 9 * 60 * 1000).toISOString();
    const shown = presentAnalysis("S8QIRNX7", analysis, soon);
    assert.notEqual(shown.valueFlag, "valor");
    assert.equal(shown.valueNote, null);
    assert.equal(presentAnalysis("S8QIRNX7", analysis, "2099-01-01T00:00:00Z").valueFlag, "valor");
  });
  it("si el modelo y el consenso difieren más de 10 puntos: revisar, aunque haya valor", () => {
    const far = { ...analysis, p1x2: MODEL };
    const shown = presentAnalysis("YgNbVTho", far);
    assert.equal(shown.valueFlag, "revisar");
    assert.equal(shown.valueSide, far.valueSide);
    near(shown.valueGap ?? 0, 0.23702561515099468);
    assert.equal(shown.valueNote, "Revisar: el modelo puro y el consenso difieren más de 10 puntos (23.7). No es valor.");
  });
  it("sin mercado: deja la marca del modelo y la nota vacía", () => {
    const shown = presentAnalysis("no-existe", analysis);
    assert.equal(shown.valueFlag, analysis.valueFlag);
    assert.equal(shown.valueGap, analysis.valueGap);
    assert.equal(shown.valueNote, null);
    assert.deepEqual(shown.p1x2, analysis.p1x2);
    assert.deepEqual(shown.reasons, analysis.reasons);
  });
  it("selecciones de la agenda: goles, más/menos, ambos marcan y Elo del modelo de selecciones", () => {
    const match = AGENDA.find((item) => nationForMatch(item.id));
    assert.ok(match, "la agenda trae un partido de selecciones con Elo");
    const nation = nationForMatch(match.id);
    assert.ok(nation);
    const shown = presentAnalysis(match.id, analysis);
    assert.equal(shown.lambdaHome, nation.lambdaHome);
    assert.equal(shown.lambdaAway, nation.lambdaAway);
    assert.equal(shown.pOver25, nation.pOver25);
    assert.equal(shown.pUnder25, 1 - nation.pOver25);
    assert.equal(shown.pBttsNo, 1 - nation.pBttsYes);
    assert.equal(shown.eloHome, nation.eloHome);
    assert.deepEqual(shown.modelPure, nation.p1x2);
    assert.match(shown.reasons.at(-1) ?? "", /^Sección 5\.4: Elo de eloratings\.net/);
    const recent = presentRecent(match.id, fromLambdas(1.2, 1.2)!);
    assert.equal(recent.lambdaAway, nation.lambdaAway);
    assert.equal(recent.pBttsYes, nation.pBttsYes);
  });
  it("niveles B y C: publicada con sus cuotas justas, goles del modelo si no es selección", () => {
    const card = fromLambdas(1.4, 1.0)!;
    const shown = presentRecent("dngkCqFs", card);
    assert.deepEqual(shown.p1x2, publication("dngkCqFs", card.p1x2).published);
    assert.equal(shown.fairAway, fairOf(shown.p1x2.away));
    assert.equal(shown.lambdaHome, card.lambdaHome);
    assert.equal(shown.pUnder25, card.pUnder25);
  });
});
