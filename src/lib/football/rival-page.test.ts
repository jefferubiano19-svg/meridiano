import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ComboBoard, ComboMatch } from "./dto";
import { bucketOf, cardText, fair, observedText, rivalRows, rivalSheet, summaryText, tiersOf, trackFrom, trackText, type Track } from "./rival-page";

/* «El rival marca» como lo ve el usuario: grupos, medición y textos de cada partido. */

function match(id: string, p: number | null, over: Partial<ComboMatch> = {}): ComboMatch {
  return {
    id,
    href: "",
    home: `Local ${id}`,
    away: `Visita ${id}`,
    competition: "LIGA",
    kickoff: "2026-11-23T20:00:00Z",
    status: "por-jugar",
    homeScore: null,
    awayScore: null,
    published: null,
    model: null,
    consensus: null,
    level: "A",
    confidence: "media",
    revisar: false,
    value: null,
    pick: `Local ${id}`,
    pickKey: "home",
    pickProbability: 0.6,
    rival: p == null ? null : { team: `Visita ${id}`, side: "away", p },
    ...over,
  };
}

const board = (matches: ComboMatch[]) => ({ day: "2026-11-23", pool: 10, joint: null, matches }) as ComboBoard;

const TRACK: Track = {
  n: 9247,
  rate: 0.6512,
  brier: 0.218,
  brierConstant: 0.2236,
  buckets: [
    { label: "menos de 60 %", n: 100, expected: 0.5, observed: 0.53 },
    { label: "60–70 %", n: 50, expected: 0.65, observed: 0.64 },
    { label: "70–80 %", n: 40, expected: 0.75, observed: 0.73 },
    { label: "80–90 %", n: 30, expected: 0.83, observed: 0.75 },
    { label: "90 % o más", n: 0, expected: null, observed: null },
  ],
};

describe("partidos y grupos", () => {
  const rows = rivalRows(board([match("a", 0.62), match("b", null), match("c", 0.81), match("d", 0.55), match("e", 0.7)]));

  it("solo partidos con rival, del más probable al menos", () => {
    assert.deepEqual(rows.map((m) => m.id), ["c", "e", "a", "d"]);
    assert.deepEqual(rivalRows(null), []);
  });

  it("tres grupos: 70 %+, 60–70 %, menos de 60 %", () => {
    assert.deepEqual(tiersOf(rows).map((tier) => [tier.key, tier.rows.map((m) => m.id)]), [["si", ["c", "e"]], ["parejo", ["a"]], ["no", ["d"]]]);
  });

  it("resumen arriba", () => {
    assert.deepEqual(summaryText(rows), { title: "De 4 partidos, en 2 el no favorito sí puede marcar", body: "Visita c (81,0 %) · Visita e (70,0 %)" });
    assert.equal(summaryText(rows.slice(2)).body, "Ningún no favorito llega a 70 %: en esta lista no hay un gol del rival con buena probabilidad.");
  });
});

describe("medición", () => {
  it("la toma de la revisión automática", () => {
    assert.equal(trackFrom(null), null);
    assert.equal(trackFrom({}), null);
    assert.equal(trackFrom({ rivalGoal: TRACK }), TRACK);
  });

  it("cada probabilidad cae en su tramo; sobre 90 % en el último", () => {
    assert.equal(bucketOf(TRACK, 0.59)?.label, "menos de 60 %");
    assert.equal(bucketOf(TRACK, 0.6)?.label, "60–70 %");
    assert.equal(bucketOf(TRACK, 0.7)?.label, "70–80 %");
    assert.equal(bucketOf(TRACK, 0.8)?.label, "80–90 %");
    assert.equal(bucketOf(TRACK, 0.95)?.label, "90 % o más");
    assert.equal(bucketOf(null, 0.5), undefined);
    assert.equal(observedText(TRACK, 0.85), "75,0 %");
    assert.equal(observedText(TRACK, 0.95), "—");
    assert.equal(observedText(null, 0.95), "—");
  });

  it("texto y tabla de «¿Se cumple?» (sin filas vacías); sin medición, nada", () => {
    const text = trackText(TRACK)!;
    assert.equal(text.n, "9.247");
    assert.equal(text.rate, "65,1 %");
    assert.equal(text.brier, "0,2180");
    assert.equal(text.constant, "0,2236");
    assert.equal(text.rows.length, 4);
    assert.deepEqual(text.rows[0], { label: "menos de 60 %", n: "100", expected: "50,0 %", observed: "53,0 %" });
    const blank = trackText({ ...TRACK, rate: null, buckets: [{ label: "60–70 %", n: 5, expected: null, observed: null }] })!;
    assert.equal(blank.rate, "0,0 %");
    assert.deepEqual(blank.rows[0], { label: "60–70 %", n: "5", expected: "—", observed: "—" });
    assert.equal(trackText(null), null);
    const one = trackText({ ...TRACK, n: 1, buckets: [{ label: "60–70 %", n: 1, expected: 0.6, observed: 1 }] })!;
    assert.equal(one.n, "1");
    assert.equal(one.rows.length, 1);
    assert.equal(trackText({ ...TRACK, n: 0 }), null);
    assert.equal(trackText({ ...TRACK, brier: null }), null);
    assert.equal(trackText({ ...TRACK, brierConstant: null }), null);
  });
});

describe("cada partido y la hoja", () => {
  const [m] = rivalRows(board([match("a", 0.81)]));

  it("tarjeta", () => {
    assert.deepEqual(cardText(m, TRACK), { side: "(visita, no favorito)", p: "81,0 %", fair: "1,23", observed: "75,0 %", favorite: "Favorito: Local a (60,0 % de ganar)." });
    const [home] = rivalRows(board([match("h", 0.7, { rival: { team: "Casa", side: "home", p: 0.7 }, pickProbability: null })]));
    assert.equal(cardText(home, null).side, "(local, no favorito)");
    assert.equal(cardText(home, null).favorite, "Favorito: Local h.");
    assert.equal(fair(0.5), "2,00");
  });

  it("hoja con grupo, cuota justa y lo que pasó", () => {
    const rows = rivalRows(board([match("a", 0.81), match("b", 0.65, { pickProbability: null })]));
    const sheet = rivalSheet(rows, TRACK);
    assert.equal(sheet.headers.length, 11);
    assert.deepEqual(sheet.rows[0], ["Sí puede marcar", "2026-11-23 20:00", "LIGA", "Local a — Visita a", "Visita a", "visita", "81,0 %", 1.23, "75,0 %", "Local a", "60,0 %"]);
    assert.deepEqual(sheet.rows[1].slice(0, 1).concat(sheet.rows[1].slice(8)), ["Parejo", "64,0 %", "Local b", null]);
    assert.equal(sheet.note, "Medido en 9247 partidos: el no favorito marcó en el 65,1 %. Por encima de 80 % la probabilidad exagera. Sin cuotas leídas ni valor medido en este mercado: cada partido por separado, nunca en combinada.");
    assert.equal(rivalSheet(rows, { ...TRACK, rate: null }).note.includes("marcó en el 0,0 %"), true);
    const none = rivalSheet(rows, null);
    assert.equal(none.rows[0][8], null);
    assert.equal(none.note, "Sin cuotas leídas ni valor medido en este mercado: cada partido por separado, nunca en combinada.");
  });
});
