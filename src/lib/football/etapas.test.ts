import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ETAPA2_DESDE, splitByStage, stageOneText } from "./etapas";

describe("etapa 2 de la medición (desde el 7 dic 2026, 12:00 Bogotá)", () => {
  it("separa por la hora en que se registró la selección", () => {
    const picks = [
      { id: "a", savedAt: "2026-12-07T11:59:59-05:00" },
      { id: "b", savedAt: "2026-12-07T12:00:00-05:00" },
      { id: "c", savedAt: "2026-12-07T17:30:00Z" },
      { id: "d", savedAt: "2026-11-01T10:00:00-05:00" },
    ];
    const { before, after } = splitByStage(picks);
    assert.deepEqual(before.map((p) => p.id), ["a", "d"]);
    assert.deepEqual(after.map((p) => p.id), ["b", "c"]);
    assert.equal(ETAPA2_DESDE, "2026-12-07T12:00:00-05:00");
  });
  it("una selección sin hora de registro es de la etapa 1", () => {
    assert.deepEqual(splitByStage([{ id: "x" }, { id: "y", savedAt: "" }]).before.map((p) => p.id), ["x", "y"]);
  });
});

describe("texto de la etapa 1 archivada", () => {
  const stat = (n: number, mean: number | null, low: number | null = null, high: number | null = null) => ({ n, mean, low, high });
  it("sin resumen, nada", () => {
    assert.equal(stageOneText(null), null);
    assert.equal(stageOneText({}), null);
  });
  it("da selecciones, jugadas, ganadas contra esperadas, resultado y cierre de cada regla", () => {
    const rule = (picks: number, settled: number, won: number, expected: number) => ({
      picks,
      settled,
      roi: stat(settled, -0.1, -0.25, 0.05),
      closed: 300,
      evClose: stat(300, 0.048, 0.036, 0.061),
      tally: { settled, won, expected },
    });
    const text = stageOneText({ valorDelDia: rule(436, 420, 150, 160.44), reglaK: { ...rule(1, 1, 1, 0.52), roi: stat(1, 1.1), evClose: stat(1, 0.1), closed: 1 } })!;
    assert.equal(
      text.v2,
      "«Valor del día»: 436 selecciones, 420 jugadas, 150 ganadas contra 160,4 esperadas. Resultado por apuesta: −10,0 % (IC 95 % -25,0 % a 5,0 %). Contra el consenso de cierre: +4,8 % (IC 95 % 3,6 % a 6,1 %) (300 con cierre).",
    );
    assert.equal(text.k, "Regla K: 1 selección, 1 jugada, 1 ganada contra 0,5 esperadas. Resultado por apuesta: +110,0 % — muy pocas para concluir. Contra el consenso de cierre: +10,0 % — muy pocas para concluir (1 con cierre).");
  });
});
