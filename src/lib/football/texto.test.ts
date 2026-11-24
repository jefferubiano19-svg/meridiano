import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { num, pct } from "./texto";

describe("formatos de número", () => {
  it("porcentaje con un decimal y coma", () => {
    assert.equal(pct(0.5), "50,0 %");
    assert.equal(pct(0.0873), "8,7 %");
    assert.equal(pct(1), "100,0 %");
  });
  it("cuota con dos decimales y coma", () => {
    assert.equal(num(1.9), "1,90");
    assert.equal(num(11.547), "11,55");
  });
});
