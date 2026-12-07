import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { logit, median } from "./numeros";

describe("numeros", () => {
  it("mediana con número impar y par de valores, sin cambiar la lista", () => {
    const values = [3, 1, 2];
    assert.equal(median(values), 2);
    assert.deepEqual(values, [3, 1, 2]);
    assert.equal(median([4, 1, 3, 2]), 2.5);
  });
  it("log-odds recorta la probabilidad a [0,01, 0,99]", () => {
    assert.equal(logit(0.5), 0);
    assert.equal(logit(0), Math.log(0.01 / 0.99));
    assert.equal(logit(1), Math.log(0.99 / (1 - 0.99)));
    assert.ok(Math.abs(logit(0.75) - Math.log(3)) < 1e-12);
  });
});
