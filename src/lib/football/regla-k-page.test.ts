import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pinnacleText, ruleKSummary, ruleKText } from "./regla-k-page";

const stat = (n: number, mean: number | null, low: number | null = null, high: number | null = null) => ({ n, mean, low, high });

describe("Regla K en la página Modelo", () => {
  it("sin archivo o sin selecciones, nada", () => {
    assert.equal(ruleKText(null), null);
  });
  it("sin partidos jugados dice cuántas lleva y que no se apuesta", () => {
    const text = ruleKText({ picks: 3, tally: { settled: 0, won: 0, expected: 0 }, roi: stat(0, null), closed: 0, evClose: stat(0, null) })!;
    assert.equal(text.count, "3 selecciones registradas desde el 06/12/2026; ninguna jugada todavía.");
    assert.equal(text.close, "Contra el consenso de cierre, por apuesta: sin datos (0 con cierre).");
    assert.equal(text.roi, "Resultado por apuesta, apostando lo mismo a cada una: sin datos (0 jugadas).");
    assert.match(text.warning, /No es para apostar/);
    assert.equal(ruleKText({ picks: 1, tally: { settled: 0, won: 0, expected: 0 }, roi: stat(0, null), closed: 0, evClose: stat(0, null) })!.count, "1 selección registrada desde el 06/12/2026; ninguna jugada todavía.");
  });
  it("en singular con una sola jugada", () => {
    const text = ruleKText({ picks: 1, tally: { settled: 1, won: 1, expected: 0.52 }, roi: stat(1, 1.1), closed: 1, evClose: stat(1, 0.1) })!;
    assert.equal(text.count, "1 selección registrada desde el 06/12/2026; 1 jugada: 1 ganada contra 0,5 esperadas.");
    assert.equal(text.roi, "Resultado por apuesta, apostando lo mismo a cada una: +110,0 % — muy pocas para concluir (1 jugada).");
    assert.equal(text.close, "Contra el consenso de cierre, por apuesta: +10,0 % — muy pocas para concluir (1 con cierre).");
  });
  it("con partidos jugados da ganadas contra esperadas y los resultados", () => {
    const text = ruleKText({ picks: 40, tally: { settled: 25, won: 9, expected: 8.24 }, roi: stat(25, 0.1, -0.2, 0.4), closed: 22, evClose: stat(22, 0.05, 0.01, 0.09) })!;
    assert.equal(text.count, "40 selecciones registradas desde el 06/12/2026; 25 jugadas: 9 ganadas contra 8,2 esperadas.");
    assert.equal(text.close, "Contra el consenso de cierre, por apuesta: +5,0 % (IC 95 % 1,0 % a 9,0 %) (22 con cierre).");
    assert.equal(text.roi, "Resultado por apuesta, apostando lo mismo a cada una: +10,0 % (IC 95 % -20,0 % a 40,0 %) (25 jugadas).");
  });
});

describe("resumen de data/valor-k.json", () => {
  it("sin la medición (archivo viejo o vacío), null", () => {
    assert.equal(ruleKSummary(null), null);
    assert.equal(ruleKSummary({ picks: [] }), null);
    assert.equal(ruleKSummary({ picks: [], results: { roi: stat(0, null), evClose: stat(0, null) } }), null);
    assert.equal(ruleKSummary({ results: { roi: stat(0, null), evClose: stat(0, null) }, tally: { settled: 0, won: 0, expected: 0 } }), null);
  });
  it("cuenta las selecciones y pasa la medición", () => {
    const file = { picks: [{}, {}], results: { roi: stat(1, 0.5), closed: 1, evClose: stat(1, 0.02) }, tally: { settled: 1, won: 1, expected: 0.4 } };
    assert.deepEqual(ruleKSummary(file), { picks: 2, tally: file.tally, roi: file.results.roi, closed: 1, evClose: file.results.evClose });
    assert.equal(ruleKSummary({ ...file, results: { roi: stat(0, null), evClose: stat(0, null) } })?.closed, 0);
  });
});

describe("contra Pinnacle en la página Modelo", () => {
  it("sin cierres de Pinnacle no se muestra", () => {
    assert.equal(pinnacleText(null), null);
    assert.equal(pinnacleText({ summary: { v2: stat(0, null), k: stat(0, null) } }), null);
    assert.equal(pinnacleText({}), null);
  });
  it("con cierres da el valor de cada regla", () => {
    const text = pinnacleText({ summary: { v2: stat(30, 0.02, -0.01, 0.05), k: stat(0, null) } })!;
    assert.equal(text.v2, "«Valor del día», por apuesta: +2,0 % (IC 95 % -1,0 % a 5,0 %) (30 con cierre de Pinnacle).");
    assert.equal(text.k, "Regla K: sin cierres de Pinnacle todavía.");
  });
});
