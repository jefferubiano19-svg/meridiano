import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ModeloBundle } from "./dto";
import type { Review, Stat } from "./review";
import {
  bogotaClock,
  ci,
  corteName,
  dixonRows,
  exportRows,
  fix,
  hoursSince,
  interval,
  lastCutText,
  lightCards,
  marketText,
  money,
  pct,
  signed,
  statusClass,
  statusOf,
  tables,
  tablesText,
  valueText,
  verdict,
  word,
} from "./modelo-page";

/* La página Modelo como la ve el usuario: estado, mediciones y detalle técnico. */

const stat = (n: number, mean: number | null, low: number | null = null, high: number | null = null): Stat => ({ n, mean, low, high });
const results = (settled: number, roi: Stat) => ({ settled, roi, closed: 64, clvHouse: stat(60, 0.012, 0.001, 0.02), evClose: stat(64, 0.031, 0.007, 0.054), verdict: "Sin conclusión" });

const LAST: ModeloBundle["lastCut"] = {
  corte: "mediodia",
  startedAtBogota: "2026-11-23T12:01:28-05:00",
  finishedAtBogota: "2026-11-23T14:01:41-05:00",
  fatal: false,
  predictionsSaved: 400,
  predictionsWithConsensus: 200,
  predictionsWithWplay: 100,
  tablesRead: null,
  failures: 0,
  agendaToday: 164,
  agendaTomorrow: 234,
};

function review(over: Partial<Review> = {}): Review {
  return {
    generatedAt: "2026-11-23T19:01:00Z",
    window: { from: "", to: "" },
    cuts: {
      light: "verde",
      expected: 21,
      done: 21,
      late: 1,
      fatal: 0,
      list: [
        { when: "2026-11-22T17:01:00-05:00", corte: "tarde", delayMin: 1, predictions: 300, withConsensus: null, failures: 0 },
        { when: "2026-11-23T12:01:00-05:00", corte: "mediodia", delayMin: null, predictions: null, withConsensus: 120, failures: 2 },
        { when: "2026-11-23T00:16:00-05:00", corte: "noche", delayMin: 0, predictions: 0, withConsensus: 0, failures: 0 },
      ],
    },
    coverage: { week: { total: 0, byLevel: {}, withConsensus: 0 }, previous: { total: 0, byLevel: {}, withConsensus: 0 } },
    evaluation: {
      light: "amarillo",
      stage: "lectura preliminar",
      evaluated: 9000,
      comparable: 300,
      goal: 500,
      rpsModel: 0.2101,
      rpsPublished: 0.1929,
      rpsConsensus: 0.1931,
      distance: stat(300, -0.0002, -0.0006, 0.0002),
      byLevel: [{ level: "A", n: 100, rpsPublished: 0.19, comparable: 80, distance: stat(80, 0.001, -0.002, 0.004) }],
    },
    value: { marks: 50, withClose: 40, clv: stat(40, 0.01, -0.01, 0.03), stage: "primera lectura" },
    valueResults: results(10, stat(10, -0.7)),
    pickResults: results(205, stat(205, 0.042, -0.05, 0.13)),
    pickResultsLow: results(1, stat(1, 0)),
    pickRuleV2: { all: results(1, stat(1, 0)), byMarket: [], bySource: [] },
    favoriteResults: results(0, stat(0, null)),
    pickTiers: [],
    shadows: [{ key: "xg", label: "xG", n: 600, diff: stat(600, -0.001, -0.002, -0.0001) }],
    wplayMarket: { n: 500, rpsPublished: 0.2, rpsModel: 0.21, diff: stat(500, -0.0154, -0.024, -0.007), excludedCopied: 0 },
    modelBlend: { n: 257, diff: stat(257, 0.0034, 0.0014, 0.0054) },
    calibration: [{ label: "60–70 %", n: 120, expected: 0.648, observed: null }],
    rivalGoal: { n: 0, rate: null, brier: null, brierConstant: null, buckets: [] },
    anomalies: {
      light: "verde",
      items: [
        { key: "conflictos", label: "Conflictos", count: 3, examples: [] },
        { key: "sin", label: "Sin resultado", count: 2, examples: ["a", "b", "c", "d"] },
        { key: "cero", label: "Cero", count: 0, examples: [] },
        { key: "uno", label: "Uno", count: 1, examples: [] },
      ],
    },
    ...over,
  };
}

describe("formatos", () => {
  it("números, signo y porcentaje entero; «—» sin dato", () => {
    assert.equal(fix(0.19291), "0,1929");
    assert.equal(fix(0.19291, 3), "0,193");
    assert.equal(fix(null), "—");
    assert.equal(fix(undefined), "—");
    assert.equal(fix(Number.NaN), "—");
    assert.equal(signed(0.0012), "+0,0012");
    assert.equal(signed(-0.0012), "-0,0012");
    assert.equal(signed(0), "0,0000");
    assert.equal(signed(null), "—");
    assert.equal(pct(0.648), "65 %");
    assert.equal(pct(null), "—");
    assert.equal(pct(Number.POSITIVE_INFINITY), "—");
  });

  it("intervalos", () => {
    assert.equal(interval(stat(3, null)), "sin datos");
    assert.equal(interval(stat(1, 0.001)), "+0,0010 (n 1)");
    assert.equal(interval(stat(5, 0.001, -0.001)), "+0,0010 (n 5)");
    assert.equal(interval(stat(9, 0.001, -0.001, 0.003)), "+0,0010 · IC 95 % -0,0010 a +0,0030 · n 9");
    assert.equal(ci(stat(9, 0.001, -0.001, 0.003)), "-0,001 a +0,003");
    assert.equal(ci(stat(9, 0.001, -0.001)), "—");
    assert.equal(ci(stat(9, 0.001, null, 0.003)), "—");
  });

  it("nombre del corte y hora de Bogotá", () => {
    assert.equal(corteName("mediodia"), "mediodía");
    assert.equal(corteName("noche"), "noche");
    assert.equal(corteName(null), "—");
    assert.equal(corteName(""), "");
    assert.equal(bogotaClock(null), "—");
    assert.equal(bogotaClock("ayer"), "ayer");
    assert.match(bogotaClock("2026-11-23T14:01:41-05:00"), /23.*02:01/);
  });
});

describe("lectura de una diferencia de RPS", () => {
  it("falta muestra, mejora, empeora o igual", () => {
    assert.equal(word(stat(499, -0.01, -0.02, -0.001), 500), "Falta muestra");
    assert.equal(word(stat(600, -0.01, null, -0.001), 500), "Falta muestra");
    assert.equal(word(stat(600, -0.01, -0.02, null), 500), "Falta muestra");
    assert.equal(word(stat(500, -0.01, -0.02, -0.001), 500), "Mejora");
    assert.equal(word(stat(500, 0.01, 0.001, 0.02), 500), "Empeora");
    assert.equal(word(stat(500, 0, -0.001, 0.001), 500), "Igual");
    assert.equal(word(stat(500, 0, 0, 0), 500), "Igual");
    assert.equal(verdict(stat(149, 0, -1, 1), 150), "Sin conclusión: faltan partidos (mínimo 150).");
    assert.equal(verdict(stat(150, -1, -2, -0.5), 150), "Mejora: todo el intervalo está bajo cero.");
    assert.equal(verdict(stat(150, 1, 0.5, 2), 150), "Empeora: todo el intervalo está sobre cero.");
    assert.equal(verdict(stat(150, 0, 0, 0), 150), "Sin diferencia demostrable: el intervalo cruza el cero.");
  });
});

describe("estado", () => {
  const now = Date.parse("2026-11-23T19:01:41Z") + 5 * 3600000;

  it("horas desde el último corte", () => {
    assert.equal(hoursSince(LAST, now), 5);
    assert.equal(hoursSince(LAST, null), null);
    assert.equal(hoursSince({ ...LAST, finishedAtBogota: null }, now), null);
  });

  it("lo peor entre corte caído, antigüedad, cortes faltantes y datos dañados", () => {
    assert.match(statusOf({ ...LAST, fatal: true }, review(), 1).text, /se cayó antes de terminar/);
    assert.deepEqual(statusOf(LAST, review(), 18.5), { light: "rojo", text: "Atención: el último corte fue hace 18 horas. Los datos de hoy pueden estar incompletos." });
    assert.equal(statusOf(LAST, review(), 18).light, "verde");
    assert.deepEqual(statusOf(LAST, review({ cuts: { ...review().cuts, light: "rojo" } }), 1), { light: "rojo", text: "Atención: faltaron cortes esta semana." });
    assert.equal(statusOf(LAST, review({ anomalies: { ...review().anomalies, light: "rojo" } }), null).text, "Atención: hay datos dañados. Revisa el detalle técnico.");
    assert.deepEqual(statusOf(LAST, review({ cuts: { ...review().cuts, done: 20 } }), 1), { light: "amarillo", text: "Funciona, pero faltó algún corte esta semana." });
    assert.equal(statusOf(LAST, null, null).text, "Todo normal: los cortes están corriendo y los datos están al día.");
    assert.equal(statusOf(LAST, review(), 1).light, "verde");
  });

  it("color y línea del último corte", () => {
    assert.equal(statusClass("verde"), "text-value");
    assert.equal(statusClass("rojo"), "text-danger");
    assert.equal(statusClass("amarillo"), "text-warn");
    assert.match(lastCutText(LAST, 5.7), /^Último corte: mediodía, .*02:01.* \(hace 5 h\)\.$/);
    assert.match(lastCutText(LAST, 0.5), /\(hace menos de 1 hora\)\.$/);
    assert.match(lastCutText(LAST, 1), /\(hace 1 h\)\.$/);
    assert.match(lastCutText(LAST, null), /^Último corte: mediodía, [^(]*\.$/);
  });
});

describe("¿«Valor del día» gana?", () => {
  it("plata con intervalo desde 20; muy pocas antes", () => {
    assert.equal(money(stat(3, null)), "sin datos");
    assert.equal(money(stat(205, 0.042, -0.05, 0.13)), "+4,2 % (IC 95 % -5,0 % a 13,0 %)");
    assert.equal(money(stat(19, -0.1, -0.3, 0.1)), "−10,0 % — muy pocas para concluir");
    assert.equal(money(stat(20, -0.1, -0.3)), "−10,0 %");
    assert.equal(money(stat(20, 0.1, 0, 0.2)), "+10,0 % (IC 95 % 0,0 % a 20,0 %)");
    assert.equal(money(stat(25, 0, null, 0.1)), "+0,0 %");
  });

  it("textos de la sección; sin medición, nada", () => {
    assert.equal(valueText(null), null);
    assert.equal(valueText({} as Review), null);
    const text = valueText(review())!;
    assert.equal(text.verdict, "Sin conclusión.");
    assert.equal(text.close, "Contra el consenso de cierre (la mejor medida de si había ventaja): +3,1 % (IC 95 % 0,7 % a 5,4 %) por apuesta, en 64 selecciones. Contra la misma casa al cierre: +1,2 % (IC 95 % 0,1 % a 2,0 %).");
    assert.equal(text.roi, "Resultado real apostando lo mismo a cada selección: +4,2 % (IC 95 % -5,0 % a 13,0 %) por apuesta, en 205 ya jugadas.");
    assert.equal(text.favorite, "todavía sin partidos jugados.");
    assert.equal(valueText(review({ favoriteResults: results(5, stat(5, 0.2)) }))!.favorite, "+20,0 % — muy pocas para concluir por apuesta en 5 ya jugados.");
    assert.equal(valueText(review({ favoriteResults: results(1, stat(1, 0.5)) }))!.favorite, "+50,0 % — muy pocas para concluir por apuesta en 1 ya jugados.");
    const { favoriteResults: _, ...noFavorite } = review();
    assert.equal(valueText(noFavorite as Review)!.favorite, "todavía sin partidos jugados.");
  });
});

describe("detalle técnico", () => {
  it("luces", () => {
    const r = review();
    const cards = lightCards(r, r.evaluation);
    assert.deepEqual(cards.map((card) => [card.label, card.light]), [["Cortes (7 días)", "verde"], ["Precisión", "amarillo"], ["Datos", "verde"], ["Valor (CLV)", "gris"]]);
    assert.equal(cards[0].detail, "21 de 21 turnos hechos · 1 con más de 15 min de retraso · 0 caídos.");
    assert.equal(cards[1].detail, "lectura preliminar: 300 partidos comparables con el mercado, meta 500.");
    assert.equal(cards[2].detail, "2 tipos de anomalía con casos.");
    assert.equal(cards[3].detail, "50 marcas, 40 con cuota de cierre. primera lectura.");
    const clv = (low: number | null) => lightCards(review({ value: { ...r.value, withClose: 100, clv: stat(100, 0.01, low, 0.03) } }), r.evaluation)[3].light;
    assert.equal(clv(0.001), "verde");
    assert.equal(clv(0), "amarillo");
    assert.equal(clv(null), "amarillo");
    assert.equal(lightCards(review({ value: { ...r.value, withClose: 99, clv: stat(99, 0.01, 0.001, 0.03) } }), r.evaluation)[3].light, "gris");
  });

  it("mercado y sombras", () => {
    const text = marketText(review());
    assert.match(text.blend, /^Mezcla 80 % consenso \+ 20 % modelo contra el consenso solo: \+0,0034 · IC 95 % \+0,0014 a \+0,0054 · n 257\. Positiva: .* solo\. $/);
    assert.equal(text.wplay, "-0,0154 · IC 95 % -0,0240 a -0,0070 · n 500.");
    assert.equal(text.excluded, "");
    const { modelBlend: _, ...noBlend } = review();
    assert.equal(marketText(noBlend as Review).blend, "");
    assert.equal(
      marketText(review({ wplayMarket: { ...review().wplayMarket, excludedCopied: 12 } })).excluded,
      " Se excluyen 12 partidos cuyas cuotas de Wplay eran de otro partido (error de lectura corregido el 14 oct).",
    );
  });

  it("tablas", () => {
    const r = review();
    const t = tables(r, r.evaluation);
    assert.deepEqual(t.levels, [["A", 100, "0,190", 80, "+0,001", "-0,002 a +0,004"]]);
    assert.deepEqual(t.shadows, [["xG", 600, "-0,001", "-0,002 a -0,000", "Mejora"]]);
    assert.deepEqual(t.calibration, [["60–70 %", 120, "65 %", "—"]]);
    assert.equal(t.cuts.length, 3);
    assert.deepEqual(t.cuts[0].slice(1), ["noche", "0 min", 0, 0, 0]);
    assert.deepEqual(t.cuts[1].slice(1), ["mediodía", "—", "—", 120, 2]);
    assert.deepEqual(t.cuts[2].slice(1), ["tarde", "1 min", 300, "—", 0]);
    // No cambia el orden guardado.
    assert.equal(r.cuts.list[0].corte, "tarde");
  });

  it("Nivel A y tablas automáticas", () => {
    assert.deepEqual(dixonRows([{ league: "EPL", published: true, rpsModel: 0.2, rpsBaseline: null, rpsMarket: 0.19, n: 380 }, { league: "X", published: false, rpsModel: null, rpsBaseline: null, rpsMarket: null, n: null }, { league: "Y", published: false, rpsModel: null, rpsBaseline: null, rpsMarket: null, n: 0 }]), [
      ["EPL", "publicado", "0,200", "—", "0,190", 380],
      ["X", "no publicado", "—", "—", "—", "—"],
      ["Y", "no publicado", "—", "—", "—", 0],
    ]);
    assert.equal(tablesText([]), null);
    assert.equal(tablesText([{ competition: "Liga BetPlay", readAtBogota: null, teams: 20 }, { competition: "Premier", readAtBogota: null, teams: 20 }]), "Liga BetPlay (20) · Premier (20).");
  });

  it("hoja para PDF y Excel", () => {
    const short = exportRows(LAST, null);
    assert.equal(short.length, 2);
    assert.match(short[0][1], /^mediodía · .*12:01/);
    assert.deepEqual(short[1], ["Predicciones del corte", "400"]);
    assert.deepEqual(exportRows({ ...LAST, predictionsSaved: null }, null)[1], ["Predicciones del corte", "—"]);
    assert.deepEqual(exportRows({ ...LAST, predictionsSaved: 0 }, null)[1], ["Predicciones del corte", "0"]);
    assert.equal(exportRows(LAST, { ...review(), evaluation: undefined } as unknown as Review).length, 2);
    const full = exportRows(LAST, review());
    assert.deepEqual(full.slice(2, 9), [
      ["Revisión", "2026-11-23T19:01:00Z"],
      ["Cortes", "Bien · 21 de 21 · 1 tarde"],
      ["Etapa de evaluación", "lectura preliminar · 300 comparables de 500"],
      ["RPS publicada", "0,1929"],
      ["RPS consenso", "0,1931"],
      ["Distancia publicada − consenso", "-0,0002 · IC 95 % -0,0006 a +0,0002 · n 300"],
      ["Wplay como mercado (publicada − modelo)", "-0,0154 · IC 95 % -0,0240 a -0,0070 · n 500"],
    ]);
    assert.deepEqual(full.slice(9), [
      ["Sombra xG", "-0,0010 · IC 95 % -0,0020 a -0,0001 · n 600"],
      ["Calibración 60–70 %", "120 casos · esperado 65 % · real —"],
      ["Anomalía: Conflictos", "3"],
      ["Anomalía: Sin resultado", "2"],
      ["Anomalía: Cero", "0"],
      ["Anomalía: Uno", "1"],
    ]);
  });
});
