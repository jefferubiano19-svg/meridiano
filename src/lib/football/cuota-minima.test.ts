import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MatchReading } from "./dto";
import { bestPicks, CUOTA_MINIMA, cuotaRows, dayFor, PICKS, rowText, summaryText } from "./cuota-minima";

/* «Cuota 1,20+» como la ve el usuario: qué partidos entran, en qué orden y qué dice cada fila. */

const NOW = Date.parse("2026-12-17T20:00:00Z");

function match(id: string, p: [number, number, number], odds: [number, number, number], over: Partial<MatchReading> = {}): MatchReading {
  return {
    id,
    href: `/partido/${id}`,
    home: `Local ${id}`,
    away: `Visita ${id}`,
    competition: "LIGA",
    kickoff: "2026-12-17T23:00:00Z",
    status: "por-jugar",
    homeScore: null,
    awayScore: null,
    published: { home: p[0], draw: p[1], away: p[2] },
    model: null,
    consensus: null,
    level: "A",
    confidence: "media",
    revisar: false,
    value: null,
    bestOdds: {
      home: { house: "Betano", odds: odds[0] },
      draw: { house: "Wplay", odds: odds[1] },
      away: { house: "Rushbet", odds: odds[2] },
      houses: 4,
      margin: 0.05,
      readAt: null,
    },
    ...over,
  };
}

describe("cuotaRows", () => {
  it("la cuota mínima es 1,20", () => {
    assert.equal(CUOTA_MINIMA, 1.2);
  });

  it("entra el favorito que paga 1,20 o más, con su casa; 1,19 no entra", () => {
    const rows = cuotaRows([match("a", [0.7, 0.2, 0.1], [1.2, 5, 9]), match("b", [0.8, 0.12, 0.08], [1.19, 6, 11])], NOW);
    assert.deepEqual(
      rows.map((r) => [r.id, r.pick, r.odds, r.house]),
      [["a", "Local a", 1.2, "Betano"]],
    );
  });

  it("el favorito puede ser la visita", () => {
    const [row] = cuotaRows([match("a", [0.2, 0.25, 0.55], [4, 3.5, 1.7])], NOW);
    assert.deepEqual([row.pickKey, row.pick, row.odds, row.house], ["away", "Visita a", 1.7, "Rushbet"]);
  });

  it("ordena por probabilidad del favorito, de mayor a menor", () => {
    const rows = cuotaRows(
      [match("a", [0.55, 0.25, 0.2], [1.8, 3.5, 4]), match("b", [0.75, 0.15, 0.1], [1.3, 5, 9]), match("c", [0.1, 0.2, 0.7], [9, 5, 1.4])],
      NOW,
    );
    assert.deepEqual(rows.map((r) => r.id), ["b", "c", "a"]);
  });

  it("deja fuera los que ya empezaron, los que no son por-jugar y los que no tienen cuota o probabilidad", () => {
    const rows = cuotaRows(
      [
        match("empezado", [0.7, 0.2, 0.1], [1.3, 5, 9], { kickoff: "2026-12-17T19:00:00Z" }),
        match("final", [0.7, 0.2, 0.1], [1.3, 5, 9], { status: "finalizado" }),
        match("sin-cuota", [0.7, 0.2, 0.1], [1.3, 5, 9], { bestOdds: null }),
        match("sin-prob", [0.7, 0.2, 0.1], [1.3, 5, 9], { published: null }),
        match("ok", [0.7, 0.2, 0.1], [1.3, 5, 9]),
      ],
      NOW,
    );
    assert.deepEqual(rows.map((r) => r.id), ["ok"]);
  });

  it("calcula la cuota justa y cuánto paga la casa por encima o por debajo", () => {
    const [row] = cuotaRows([match("a", [0.8, 0.12, 0.08], [1.3, 6, 11])], NOW);
    assert.ok(Math.abs(row.fair - 1.25) < 1e-9);
    assert.ok(Math.abs(row.edge - 0.04) < 1e-9);
  });
});

describe("análisis completo", () => {
  it("deja fuera los partidos con aviso «revisar», confianza baja o menos de 3 casas", () => {
    const base = (id: string, over: Partial<MatchReading> = {}) => match(id, [0.7, 0.2, 0.1], [1.5, 5, 9], over);
    const three = { home: { house: "Betano", odds: 1.5 }, draw: { house: "Wplay", odds: 5 }, away: { house: "Rushbet", odds: 9 }, margin: 0.05, readAt: null };
    const rows = cuotaRows(
      [
        base("revisar", { revisar: true }),
        base("baja", { confidence: "baja" }),
        base("dos-casas", { bestOdds: { ...three, houses: 2 } }),
        base("tres-casas", { bestOdds: { ...three, houses: 3 } }),
      ],
      NOW,
    );
    assert.deepEqual(rows.map((r) => r.id), ["tres-casas"]);
  });

  it("da 6: primero las que pagan por encima de lo justo, de mayor probabilidad; luego las que menos pierden", () => {
    const rows = cuotaRows(
      [
        match("v60", [0.6, 0.25, 0.15], [1.75, 4, 7]),
        match("v80", [0.8, 0.12, 0.08], [1.3, 6, 11]),
        match("v70", [0.7, 0.2, 0.1], [1.5, 5, 9]),
        match("s-pierde-2", [0.75, 0.15, 0.1], [1.3, 5, 9]),
        match("s-pierde-10", [0.75, 0.15, 0.1], [1.2, 5, 9]),
        match("s-pierde-5", [0.76, 0.14, 0.1], [1.25, 5, 9]),
        match("s-pierde-20", [0.66, 0.2, 0.14], [1.2, 5, 9]),
      ],
      NOW,
    );
    assert.equal(PICKS, 6);
    assert.deepEqual(
      bestPicks(rows).map((r) => r.id),
      ["v80", "v70", "v60", "s-pierde-2", "s-pierde-5", "s-pierde-10"],
    );
  });

  it("deja fuera la cuota que paga más de 15 % sobre lo justo (casi siempre vieja o mal leída)", () => {
    const rows = cuotaRows([match("raro", [0.65, 0.2, 0.15], [1.87, 4, 7]), match("ok", [0.65, 0.2, 0.15], [1.63, 4, 7])], NOW);
    assert.deepEqual(rows.map((r) => r.id), ["ok"]);
  });

  it("una que paga casi lo mismo que vale (redondea a 0 %) va después de las que tienen valor", () => {
    const rows = cuotaRows([match("cero", [0.829, 0.1, 0.071], [1.21, 6, 11]), match("valor", [0.7, 0.2, 0.1], [1.5, 5, 9])], NOW);
    assert.deepEqual(bestPicks(rows).map((r) => r.id), ["valor", "cero"]);
  });

  it("si hay menos candidatos que 6, da los que hay", () => {
    const rows = cuotaRows([match("a", [0.8, 0.12, 0.08], [1.3, 6, 11])], NOW);
    assert.deepEqual(bestPicks(rows).map((r) => r.id), ["a"]);
  });
});

describe("rowText", () => {
  it("dice probabilidad, cuota justa y si la casa paga por encima de lo que vale", () => {
    const [row] = cuotaRows([match("a", [0.8, 0.12, 0.08], [1.3, 6, 11])], NOW);
    assert.deepEqual(rowText(row), {
      probability: "80,0 %",
      odds: "1,30 en Betano",
      fair: "1,25",
      edge: "Paga 4 % por encima de lo que vale",
      above: true,
    });
  });

  it("si paga por debajo de lo justo, lo dice", () => {
    const [row] = cuotaRows([match("a", [0.75, 0.15, 0.1], [1.25, 5, 9])], NOW);
    assert.deepEqual([rowText(row).edge, rowText(row).above], ["Paga 6 % por debajo de lo que vale", false]);
  });

  it("si la diferencia redondea a 0 %, dice que paga lo mismo que vale", () => {
    const [row] = cuotaRows([match("a", [0.829, 0.1, 0.071], [1.21, 6, 11])], NOW);
    assert.deepEqual([rowText(row).edge, rowText(row).above], ["Paga lo mismo que vale", false]);
  });
});

describe("dayFor", () => {
  it("hoy y mañana en hora de Bogotá (a las 9 p. m. de Bogotá ya es otro día en UTC)", () => {
    const night = Date.parse("2026-12-18T02:00:00Z");
    assert.equal(dayFor("hoy", night), "2026-12-17");
    assert.equal(dayFor("manana", night), "2026-12-18");
    assert.equal(dayFor("manana", Date.parse("2026-12-31T15:00:00Z")), "2027-01-01");
  });
});

describe("summaryText", () => {
  const none = { n: 0, mean: null, low: null, high: null };
  it("sin listas, dice cuándo queda la primera", () => {
    assert.match(summaryText({ days: 0, picks: 0, settled: 0, won: 0, expected: 0, roi: none }), /primera queda fija/);
  });
  it("con listas pero sin jugar, lo dice", () => {
    assert.equal(summaryText({ days: 1, picks: 6, settled: 0, won: 0, expected: 0, roi: none }), "6 guardadas, ninguna jugada todavía.");
  });
  it("con jugadas: ganadas contra esperadas y resultado con rango", () => {
    assert.equal(
      summaryText({ days: 2, picks: 12, settled: 10, won: 7, expected: 6.84, roi: { n: 10, mean: 0.052, low: -0.2, high: 0.3 } }),
      "10 jugadas en 2 días: 7 ganadas contra 6,8 esperadas. Resultado por apuesta: +5,2 % (rango −20,0 % a +30,0 %).",
    );
  });
});
