import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  bestOdds,
  bestOddsOf,
  blendMarket,
  eloOf,
  bookPrice,
  fairOf,
  goalMarkets,
  hasMarketOdds,
  ladderOf,
  ladderTotal,
  liteOffer,
  marketOnly,
  marketOnlyOf,
  openAt,
  presentAnalysis,
  presentRecent,
  publication,
  publicationOf,
  reviewNote,
  valueView,
  wplayFair,
  type BookPrice,
  type MarketInput,
  type OddsRow,
  type Publication,
} from "./publish";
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


/** Lectura inventada de un partido (las pruebas no dependen de lo que el corte escribe en data/). */
function input(rows: OddsRow[], lite?: { odds: number[]; readAt: string }, overUnder?: OddsRow[]): MarketInput {
  return {
    match: rows.length || overUnder ? { id: "p", readAtBogota: "2026-11-16T13:00:00-05:00", markets: { "1X2": rows, overUnder } } : undefined,
    lite,
  };
}
const odds = (house: string, home: number, draw: number, away: number) => row(house, [home, draw, away].map(String));
/** Consenso de tres casas con el visitante favorito (lejos del modelo). */
const AWAY_FAVOURITE = [odds("Wplay.co", 3.1, 3.5, 2.2), odds("Betano.co", 3, 3.4, 2.3), odds("Betplay", 2.95, 3.6, 2.25)];
/** Cuatro casas parecidas al modelo; Stake paga de más al local. */
const FOUR = [
  odds("Wplay.co", 2.25, 3.4, 3.3),
  odds("Betano.co", 2.3, 3.35, 3.2),
  odds("Bwin.co", 2.2, 3.5, 3.3),
  odds("Stake.latam", 2.5, 3.3, 3.1),
];

describe("probabilidad publicada", () => {
  it("con 3+ casas se publica el consenso solo (peso 1) y avisa si el modelo se aleja más de 10 puntos", () => {
    const pub = publicationOf(input(AWAY_FAVOURITE), MODEL, 2.6);
    assert.equal(pub.marketSource, "consenso");
    assert.equal(pub.weight, 1);
    assert.equal(pub.books, 3);
    assert.deepEqual(pub.published, pub.consensus);
    assert.deepEqual(pub.market, pub.consensus);
    assert.ok(pub.gap > 0.1);
    assert.equal(pub.review, "Revisar: el modelo y el consenso difieren más de 10 puntos.");
    assert.equal(pub.readAt, "2026-11-16T13:00:00-05:00");
  });
  it("con 4 casas el consenso es la mediana (promedio de las dos del medio) y una casa que paga de más marca valor", () => {
    const pub = publicationOf(input(FOUR), MODEL);
    assert.equal(pub.review, null);
    const fair = FOUR.map((item) => bookPrice(item)!.fair.home).sort((a, b) => a - b);
    const draws = FOUR.map((item) => bookPrice(item)!.fair.draw).sort((a, b) => a - b);
    const aways = FOUR.map((item) => bookPrice(item)!.fair.away).sort((a, b) => a - b);
    const mid = (v: number[]) => (v[1] + v[2]) / 2;
    const total = mid(fair) + mid(draws) + mid(aways);
    near(pub.published.home, mid(fair) / total);
    assert.deepEqual(pub.values.map((mark) => [mark.house, mark.side, mark.odds]), [["Stake.latam", "home", 2.5]]);
    assert.ok(pub.values[0].ev >= 0.03 && pub.values[0].ev <= 0.15);
  });
  it("dos casas con valor en el mismo lado: primero la de más valor", () => {
    const rows = [...FOUR.slice(0, 3), odds("Stake.latam", 2.5, 3.3, 3.1), odds("Betplay", 2.55, 3.3, 3.1)];
    const pub = publicationOf(input(rows), MODEL);
    assert.deepEqual(pub.values.map((mark) => mark.house), ["Betplay", "Stake.latam"]);
    assert.ok(pub.values[0].ev > pub.values[1].ev);
  });
  it("si las casas marcan valor en resultados distintos, los datos se contradicen y no hay marca", () => {
    const rows = [...FOUR.slice(0, 3), odds("Stake.latam", 2.5, 3.3, 3.1), odds("Betplay", 2.25, 3.4, 3.7)];
    assert.deepEqual(publicationOf(input(rows), MODEL).values, []);
  });
  it("con menos de 3 casas y Wplay de la Lista: 80 % Wplay sin margen y 20 % modelo, con la hora de Wplay", () => {
    const lite = { odds: [2.1, 3.3, 3.6], readAt: "2026-11-16T09:00:00-05:00" };
    const pub = publicationOf(input(FOUR.slice(0, 2), lite), MODEL);
    assert.equal(pub.marketSource, "wplay");
    assert.equal(pub.weight, 0.8);
    assert.equal(pub.consensus, null);
    assert.deepEqual(pub.market, wplayFair(lite));
    assert.deepEqual(pub.published, blendMarket(MODEL, wplayFair(lite)!, 0.8));
    assert.equal(pub.readAt, "2026-11-16T09:00:00-05:00");
    assert.equal(pub.books, 2);
    assert.equal(pub.gap, 0, "el aviso de 10 puntos solo se mide contra el consenso");
    const only = marketOnlyOf(input([], lite));
    assert.equal(only?.marketSource, "wplay");
    assert.equal(only?.readAt, lite.readAt);
    assert.equal(only?.weight, 1);
  });
  it("con 3+ casas manda el consenso aunque haya Wplay de la Lista", () => {
    const lite = { odds: [2.1, 3.3, 3.6], readAt: "x" };
    const pub = publicationOf(input(AWAY_FAVOURITE, lite), MODEL);
    assert.equal(pub.marketSource, "consenso");
    assert.equal(pub.readAt, "2026-11-16T13:00:00-05:00");
  });
  it("con menos de 3 casas y sin Wplay queda el modelo (con la hora de la pestaña)", () => {
    const pub = publicationOf(input(FOUR.slice(0, 2)), MODEL);
    assert.equal(pub.marketSource, null);
    assert.equal(pub.weight, 0);
    assert.deepEqual(pub.published, MODEL);
    assert.equal(pub.books, 2);
    assert.equal(pub.readAt, "2026-11-16T13:00:00-05:00");
    assert.equal(marketOnlyOf(input(FOUR.slice(0, 2))), null);
  });
  it("la escalera de goles de Wplay entra en el aviso de revisar", () => {
    const ladder = [0.5, 1.5, 2.5].map((line) => row("Wplay.co", [String(line), "1.9", "1.9"]));
    const pub = publicationOf(input(FOUR, undefined, ladder), MODEL, 5);
    assert.match(pub.review ?? "", /^Revisar: los goles del modelo \(5\.00\) y los de la escalera de Wplay/);
    assert.equal(publicationOf(input(FOUR, undefined, ladder.slice(0, 2)), MODEL, 5).review, null, "menos de 3 líneas: sin total");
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
    const only = marketOnlyOf(input(AWAY_FAVOURITE));
    assert.ok(only);
    assert.equal(only.marketSource, "consenso");
    assert.deepEqual(only.model, only.consensus);
    assert.equal(only.gap, 0);
    assert.equal(only.review, null);
    assert.equal(only.weight, 1);
    assert.equal(only.readAt, "2026-11-16T13:00:00-05:00");
  });
  it("la publicada suma 1", () => {
    for (const rows of [AWAY_FAVOURITE, FOUR]) near(sum(publicationOf(input(rows), MODEL).published), 1, 1e-12);
  });
});

describe("mejor cuota", () => {
  it("toma la casa que más paga en cada resultado (en empate, la primera leída) y dice el margen que queda", () => {
    const best = bestOddsOf(input([...AWAY_FAVOURITE, odds("Stake.latam", 2.9, 3.6, 2.2)]));
    assert.deepEqual(best, {
      home: { house: "Wplay", odds: 3.1 },
      draw: { house: "Betplay", odds: 3.6 },
      away: { house: "Betano", odds: 2.3 },
      houses: 4,
      margin: 1 / 3.1 + 1 / 3.6 + 1 / 2.3 - 1,
      readAt: "2026-11-16T13:00:00-05:00",
    });
    assert.equal(bestOddsOf(input(FOUR.slice(0, 1))), null, "con una sola casa no hay comparación");
    const lite = { odds: [2.4, 3.1, 3.0], readAt: "2026-11-16T08:00:00-05:00" };
    const withLite = bestOddsOf(input([FOUR[1]], lite));
    assert.equal(withLite?.houses, 2);
    assert.deepEqual(withLite?.home, { house: "Wplay", odds: 2.4 });
    assert.equal(bestOddsOf(input([], lite)), null, "la Lista sola no alcanza");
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

describe("lo que muestra la ficha", () => {
  const analysis = getAnalysis(FIXTURES[0]);
  const pub = (over: Partial<Publication>): Publication => ({ ...publicationOf(input(FOUR), MODEL), ...over });
  it("con una casa con valor, antes del inicio: marca de valor con la casa y el lado", () => {
    const view = valueView(pub({}), true, analysis);
    assert.equal(view.valueFlag, "valor");
    assert.equal(view.valueSide, "home");
    assert.match(view.valueNote ?? "", /^Valor en Stake\.latam, local, cuota 2\.50: \d+\.\d% sobre el consenso de las otras casas\. No es una recomendación\.$/);
    const draw = { house: "Betano.co", side: "draw" as const, odds: 3.9, ev: 0.05 };
    assert.match(valueView(pub({ values: [draw] }), true, analysis).valueNote ?? "", /, empate, cuota 3\.90: 5\.0%/);
    const away = { ...draw, side: "away" as const };
    assert.match(valueView(pub({ values: [away] }), true, analysis).valueNote ?? "", /, visita, /);
  });
  it("después del cierre (o a 10 minutos del inicio) ya no marca valor", () => {
    const view = valueView(pub({}), false, analysis);
    assert.equal(view.valueFlag, analysis.valueFlag);
    assert.equal(view.valueGap, analysis.valueGap);
    assert.equal(view.valueNote, null);
    assert.equal(openAt(undefined), true);
    assert.equal(openAt(new Date(Date.now() + 9 * 60 * 1000).toISOString()), false);
    assert.equal(openAt(new Date(Date.now() + 11 * 60 * 1000).toISOString()), true);
  });
  it("si el modelo y el consenso difieren más de 10 puntos: revisar, aunque haya valor", () => {
    const view = valueView(pub({ gap: 0.237 }), true, analysis);
    assert.equal(view.valueFlag, "revisar");
    assert.equal(view.valueSide, analysis.valueSide);
    assert.equal(view.valueGap, 0.237);
    assert.equal(view.valueNote, "Revisar: el modelo puro y el consenso difieren más de 10 puntos (23.7). No es valor.");
  });
  it("sin valor pero con aviso de la revisión (escalera): revisar con esa nota", () => {
    const view = valueView(pub({ values: [], review: "Revisar: x" }), true, analysis);
    assert.equal(view.valueFlag, "revisar");
    assert.equal(view.valueNote, "Revisar: x");
  });
  it("sin mercado: deja la marca y los números del modelo", () => {
    const shown = presentAnalysis("no-existe", analysis);
    assert.equal(shown.valueFlag, analysis.valueFlag);
    assert.equal(shown.valueNote, null);
    assert.deepEqual(shown.p1x2, analysis.p1x2);
    assert.deepEqual(shown.modelPure, analysis.p1x2);
    assert.deepEqual(shown.reasons, analysis.reasons);
    assert.equal(shown.fair.home, fairOf(analysis.p1x2.home));
    assert.equal(shown.fair.over25, analysis.fair.over25);
    const card = fromLambdas(1.4, 1.0)!;
    const recent = presentRecent("no-existe", card);
    assert.deepEqual(recent.p1x2, card.p1x2);
    assert.equal(recent.fairAway, fairOf(card.p1x2.away));
    assert.equal(recent.lambdaHome, card.lambdaHome);
  });
  it("selecciones: el Elo de eloratings.net reemplaza el de la ficha", () => {
    const nation = { eloHome: 1900, eloAway: 1650 } as Parameters<typeof eloOf>[1];
    assert.deepEqual(eloOf({ eloHome: null, eloAway: 1500 }, nation), { eloHome: 1900, eloAway: 1650 });
    assert.deepEqual(eloOf({ eloHome: null, eloAway: 1500 }, null), { eloHome: null, eloAway: 1500 });
  });
  it("selecciones: goles, más/menos y ambos marcan del modelo de Elo", () => {
    const nation = { lambdaHome: 2, lambdaAway: 0.7, pOver25: 0.48, pBttsYes: 0.41 } as Parameters<typeof goalMarkets>[1];
    assert.deepEqual(goalMarkets(analysis, nation), { lambdaHome: 2, lambdaAway: 0.7, pOver25: 0.48, pUnder25: 0.52, pBttsYes: 0.41, pBttsNo: 1 - 0.41 });
    const own = goalMarkets(analysis, null);
    assert.deepEqual(own, {
      lambdaHome: analysis.lambdaHome,
      lambdaAway: analysis.lambdaAway,
      pOver25: analysis.pOver25,
      pUnder25: analysis.pUnder25,
      pBttsYes: analysis.pBttsYes,
      pBttsNo: analysis.pBttsNo,
    });
  });
});
