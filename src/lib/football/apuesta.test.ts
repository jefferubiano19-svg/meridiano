import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MatchReading } from "./dto";
import {
  apuestaSheet,
  bestFor,
  comboOf,
  comboText,
  legRow,
  legsOf,
  legText,
  missingOf,
  parseOdds,
  per100,
  pesos,
  probability,
  searchMatches,
  stakeOf,
  toneOf,
  type Leg,
} from "./apuesta";

/* «Revisar mi apuesta» como la ve el usuario: probabilidad, cuota justa y valor de cada selección, y la combinada. */

const near = (actual: number | null, expected: number) => assert.ok(actual != null && Math.abs(actual - expected) < 1e-9, `${actual} no es ${expected}`);

function match(over: Partial<MatchReading> = {}): MatchReading {
  return {
    id: "m1",
    href: "/agenda/m1",
    home: "Monza",
    away: "Fiorentina",
    competition: "ITALY: SERIE A",
    kickoff: "2026-11-23T14:45:00-05:00",
    status: "por-jugar",
    homeScore: null,
    awayScore: null,
    published: { home: 0.25, draw: 0.25, away: 0.5 },
    model: null,
    consensus: null,
    level: "A",
    confidence: "media",
    revisar: false,
    value: null,
    bestOdds: {
      home: { house: "Wplay", odds: 3.95 },
      draw: { house: "Wplay", odds: 3.7 },
      away: { house: "Betano", odds: 1.95 },
      houses: 5,
      margin: 0.036,
      readAt: null,
    },
    ...over,
  };
}

const leg = (market: Leg["market"], odds = "", m = match()): Leg => ({ match: m, market, odds });

describe("probabilidad y mejor cuota de cada selección", () => {
  it("1, X, 2 y las dobles suman los resultados que cubren", () => {
    const m = match();
    assert.equal(probability(m, "home"), 0.25);
    assert.equal(probability(m, "draw"), 0.25);
    assert.equal(probability(m, "away"), 0.5);
    assert.equal(probability(m, "1X"), 0.5);
    assert.equal(probability(m, "X2"), 0.75);
    assert.equal(probability(m, "12"), 0.75);
    assert.equal(probability(match({ published: null }), "home"), null);
  });

  it("mejor cuota solo para 1, X y 2", () => {
    const m = match();
    assert.deepEqual(bestFor(m, "home"), { house: "Wplay", odds: 3.95 });
    assert.deepEqual(bestFor(m, "draw"), { house: "Wplay", odds: 3.7 });
    assert.deepEqual(bestFor(m, "away"), { house: "Betano", odds: 1.95 });
    for (const market of ["1X", "12", "X2"] as const) assert.equal(bestFor(m, market), null);
    assert.equal(bestFor(match({ bestOdds: null }), "home"), null);
  });

  it("lee la cuota con coma o punto y solo si es mayor que 1", () => {
    assert.equal(parseOdds("2,10"), 2.1);
    assert.equal(parseOdds("1.5"), 1.5);
    assert.equal(parseOdds("1"), null);
    assert.equal(parseOdds(""), null);
    assert.equal(parseOdds("abc"), null);
    assert.equal(parseOdds("Infinity"), null);
  });
});

describe("la boleta", () => {
  const a = match({ id: "a" });
  const b = match({ id: "b", home: "Nantes", away: "Grenoble", competition: "FRANCE: LIGUE 2" });
  const byId = new Map([a, b].map((m) => [m.id, m]));
  const slip = [
    { id: "a", market: "home" as const, odds: "2,10", label: "A" },
    { id: "viejo", market: "draw" as const, odds: "", label: "Partido viejo" },
    { id: "b", market: "X2" as const, odds: "1.5", label: "B" },
  ];

  it("toma las selecciones de partidos de la agenda y aparta las que ya no están", () => {
    assert.deepEqual(legsOf(slip, byId), [
      { match: a, market: "home", odds: "2,10" },
      { match: b, market: "X2", odds: "1.5" },
    ]);
    assert.deepEqual(missingOf(slip, byId, false), [slip[1]]);
    assert.deepEqual(missingOf(slip, byId, true), []);
  });

  it("busca con 2 letras o más, sin los partidos ya elegidos, hasta 8", () => {
    const many = Array.from({ length: 12 }, (_, i) => match({ id: `x${i}`, home: `Nantes ${i}` }));
    assert.deepEqual(searchMatches("n", [b], []), []);
    assert.deepEqual(searchMatches(" nantes ", [a, b], []), [b]);
    assert.deepEqual(searchMatches("na", [a, b], []), [b]);
    assert.deepEqual(searchMatches("nantes", [a, b], legsOf(slip, byId)), []);
    assert.equal(searchMatches("nantes", many, []).length, 8);
    assert.deepEqual(searchMatches("ligue", [a, b], []), [b]);
    assert.deepEqual(searchMatches("zzqx", [a, b], []), []);
  });
});

describe("cada selección", () => {
  it("con cuota: cuota justa y valor (local 25 % a 2,10 pierde 47,5 por cada 100)", () => {
    const row = legRow(leg("home", "2,10"));
    assert.equal(row.p, 0.25);
    assert.equal(row.odds, 2.1);
    near(row.fair, 4);
    near(row.ev, 0.25 * 2.1 - 1);
    const text = legText(row);
    assert.equal(text.p, "25,0 %");
    assert.equal(text.fair, "4,00");
    assert.equal(text.odds, "2,10");
    assert.equal(text.ev, "−$47,5");
    assert.equal(text.evClass, "text-danger");
    assert.deepEqual(text.verdict, { text: "La casa paga menos de lo que vale: en promedio pierdes con esta selección.", className: "text-danger" });
    assert.equal(text.best, "Mejor cuota leída: 3,95 en Wplay (por cada $100: −$1,2). Verifica que siga igual en la casa.");
    assert.equal(text.risky, true);
  });

  it("doble oportunidad: sin mejor cuota leída; 75 % no es arriesgada", () => {
    const text = legText(legRow(leg("X2", "1,45")));
    assert.equal(text.best, null);
    assert.equal(text.risky, false);
    assert.equal(text.fair, "1,33");
    assert.equal(text.ev, "+$8,7");
    assert.equal(text.evClass, "text-value");
    assert.equal(text.verdict?.className, "text-value");
  });

  it("sin cuota escrita no hay valor ni aviso", () => {
    const text = legText(legRow(leg("away")));
    assert.deepEqual([text.odds, text.ev, text.evClass, text.verdict], ["escribe la cuota", "—", "", null]);
    // 50 %: se cumple menos de 55 % de las veces.
    assert.equal(text.risky, true);
    assert.equal(legText(legRow(leg("away", "", match({ published: { home: 0.2, draw: 0.25, away: 0.55 } })))).risky, false);
  });

  it("sin probabilidad publicada", () => {
    const row = legRow(leg("home", "2", match({ published: null })));
    assert.deepEqual([row.p, row.fair, row.ev], [null, null, null]);
    const text = legText(row);
    assert.deepEqual([text.p, text.fair, text.risky], ["NO DISPONIBLE", "—", false]);
    assert.equal(text.best, "Mejor cuota leída: 3,95 en Wplay. Verifica que siga igual en la casa.");
  });

  it("con probabilidad 0 no hay cuota justa", () => {
    assert.equal(legRow(leg("home", "2", match({ published: { home: 0, draw: 0.5, away: 0.5 } }))).fair, null);
  });

  it("cuota cercana a lo que vale: entre −3 % y +3 %", () => {
    assert.equal(toneOf(null), null);
    assert.equal(toneOf(-0.031), "bad");
    assert.equal(toneOf(-0.03), "even");
    assert.equal(toneOf(0.0299), "even");
    assert.equal(toneOf(0.03), "good");
    const text = legText(legRow(leg("away", "2,02")));
    assert.equal(text.evClass, "");
    assert.deepEqual(text.verdict, {
      text: "Cuota cercana a lo que vale: sin ventaja para ti ni para la casa, aparte de su margen.",
      className: "text-muted",
    });
    assert.equal(text.ev, "+$1,0");
  });

  it("por cada $100 con signo", () => {
    assert.equal(per100(0), "+$0,0");
    assert.equal(per100(-0.008), "−$0,8");
  });
});

describe("la combinada", () => {
  it("multiplica probabilidades y cuotas; falta una cuota = sin resultado", () => {
    const rows = [legRow(leg("home", "2,10")), legRow(leg("away", "1.5", match({ id: "b" })))];
    const combo = comboOf(rows)!;
    near(combo.jointP, 0.125);
    near(combo.jointOdds, 3.15);
    near(combo.jointEv, 0.125 * 3.15 - 1);
    assert.equal(comboOf([]), null);
    near(comboOf([rows[0]])!.jointOdds, 2.1);
    assert.equal(comboOf([rows[0], legRow(leg("draw"))]), null);
    assert.equal(comboOf([rows[0], legRow(leg("draw", "3", match({ published: null })))]), null);
  });

  it("textos con el monto escrito", () => {
    const combo = { jointP: 0.087, jointOdds: 3.15, jointEv: 0.087 * 3.15 - 1 };
    assert.deepEqual(comboText(combo, 10000), {
      all: "8,7 %",
      oneIn: "1 de cada 11",
      odds: "3,15",
      fair: "11,49",
      result: "Ganas $31.500 8,7 % de las veces. En promedio, de $10.000 vuelven $2.740 (−72,6 %).",
      className: "text-danger",
    });
    const good = comboText({ jointP: 0.6, jointOdds: 2, jointEv: 0.2 }, 0);
    assert.equal(good.result, "Ganas $0 60,0 % de las veces. En promedio, de $0 vuelven $0 (+20,0 %).");
    assert.equal(good.className, "text-value");
    assert.equal(comboText({ jointP: 1, jointOdds: 1.1, jointEv: 0.1 }, 1).oneIn, "1 de cada 1");
    assert.equal(comboText({ jointP: 0.99, jointOdds: 1.1, jointEv: 0 }, 1).className, "text-value");
  });

  it("monto: solo dígitos", () => {
    assert.equal(stakeOf("10.000"), 10000);
    assert.equal(stakeOf("$ 5 000"), 5000);
    assert.equal(stakeOf(""), 0);
    assert.equal(stakeOf("abc"), 0);
    assert.equal(pesos(31500.4), "$31.500");
  });
});

describe("hoja para PDF y Excel", () => {
  it("una fila por selección y la combinada en la nota", () => {
    const rows = [legRow(leg("home", "2,10")), legRow(leg("1X", "", match({ published: null, bestOdds: null })))];
    const sheet = apuestaSheet(rows, null);
    assert.equal(sheet.name, "Mi apuesta");
    assert.equal(sheet.headers.length, 9);
    assert.deepEqual(sheet.rows[0], ["2026-11-23 14:45", "ITALY: SERIE A", "Monza — Fiorentina", "Local", "25,0 %", 4, 2.1, -47.5, "3,95 en Wplay"]);
    assert.deepEqual(sheet.rows[1], ["2026-11-23 14:45", "ITALY: SERIE A", "Monza — Fiorentina", "Local o empate", "NO DISPONIBLE", null, null, null, null]);
    assert.equal(sheet.note, "No es una recomendación.");
    const combo = { jointP: 0.125, jointOdds: 3.15, jointEv: -0.60625 };
    assert.equal(
      apuestaSheet(rows, combo).note,
      "Combinada: acertar todas 12,5 % (1 de cada 8); cuota total 3,15; cuota justa total 8,00; en promedio −60,6 %. No es una recomendación.",
    );
    assert.equal(apuestaSheet([rows[0]], combo).note, "No es una recomendación.");
    assert.equal(apuestaSheet(rows, { ...combo, jointEv: 0 }).note.includes("en promedio +0,0 %"), true);
  });
});
