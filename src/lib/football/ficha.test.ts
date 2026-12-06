import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MatchReading } from "./dto";
import { bestOddsText, kickLabel, leadOf, levelText, marginText, marketRow, metaText, spanishText, valueRows, wayText } from "./ficha";

/* Textos de la ficha de un partido como los ve el usuario. */

function match(over: Partial<MatchReading> = {}): MatchReading {
  return {
    id: "m",
    href: "",
    home: "Monza",
    away: "Fiorentina",
    competition: "ITALY: SERIE A",
    kickoff: "2026-11-23T14:45:00-05:00",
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
    ...over,
  };
}

const way = { home: 0.251, draw: 0.255, away: 0.494 };

describe("ficha de un partido", () => {
  it("probabilidades 1X2", () => {
    assert.equal(wayText(way), "Local 25.1% · Empate 25.5% · Visita 49.4%");
    assert.equal(wayText(null), "NO DISPONIBLE");
  });

  it("hora en Bogotá; texto raro tal cual y vacío NO DISPONIBLE", () => {
    assert.match(kickLabel("2026-11-23T14:45:00-05:00"), /23.*nov.*02:45/);
    assert.equal(kickLabel("mañana"), "mañana");
    assert.equal(kickLabel(""), "NO DISPONIBLE");
  });

  it("margen con la mejor cuota; negativo avisa que las casas no coinciden", () => {
    assert.equal(marginText(0.036), "3,6 %");
    assert.equal(marginText(0), "0,0 %");
    assert.equal(marginText(-0.012), "−1,2 % (las casas no coinciden: revisa que las cuotas sigan vigentes)");
  });

  it("nivel", () => {
    assert.equal(levelText("A"), "A · Dixon-Coles de la liga");
    assert.equal(levelText("5.4"), "Selecciones · Elo");
    assert.equal(levelText("Z"), "Z");
    assert.equal(levelText(null), "NO DISPONIBLE");
    assert.equal(levelText(""), "NO DISPONIBLE");
  });

  it("mercado: consenso o, si no hay y se usó, Wplay sola", () => {
    assert.deepEqual(marketRow(match({ consensus: way })), { k: "Consenso del mercado", v: wayText(way) });
    assert.deepEqual(marketRow(match({ consensus: way, wplay: way })), { k: "Consenso del mercado", v: wayText(way) });
    assert.deepEqual(marketRow(match()), { k: "Consenso del mercado", v: "NO DISPONIBLE" });
    assert.deepEqual(marketRow(match({ wplay: way })), { k: "Mercado (solo Wplay)", v: wayText(way) });
  });

  it("mejor cuota", () => {
    const best = { home: { house: "Wplay", odds: 3.95 }, draw: { house: "Wplay", odds: 3.7 }, away: { house: "Betano", odds: 1.95 }, houses: 5, margin: 0.036, readAt: null };
    assert.deepEqual(bestOddsText(best), { k: "Mejor cuota (5 casas)", v: "1 3.95 Wplay · X 3.70 Wplay · 2 1.95 Betano", margin: "3,6 %" });
  });

  it("marca de valor", () => {
    assert.deepEqual(valueRows({ house: "Betano", odds: 2.1, side: "away", readAt: "12:40" }), [
      { k: "Marca", v: "valor · visita" },
      { k: "Casa", v: "Betano" },
      { k: "Cuota", v: "2.10" },
      { k: "Hora de lectura", v: "12:40" },
    ]);
    assert.deepEqual(valueRows({ house: "", odds: 2, side: "home", readAt: null }).map((row) => row.v), ["valor · local", "NO DISPONIBLE", "2.00", "NO DISPONIBLE"]);
  });

  it("nombres en español y línea de hora, marcador y estado", () => {
    assert.equal(spanishText(match()), null);
    assert.equal(spanishText(match({ homeEs: "Mónza" })), "En español: Mónza — Fiorentina");
    assert.equal(spanishText(match({ awayEs: "Florentina" })), "En español: Monza — Florentina");
    assert.match(metaText(match()), /02:45.* · por-jugar$/);
    assert.match(metaText(match({ homeScore: 2, awayScore: 1, status: "finalizado" })), / · 2–1 · finalizado$/);
    assert.doesNotMatch(metaText(match({ homeScore: 2, status: "" })), /·/);
  });

  it("resultado más probable (a igual probabilidad, local y luego visita)", () => {
    assert.equal(leadOf({ home: 0.5, draw: 0.3, away: 0.2 }), "1");
    assert.equal(leadOf({ home: 0.2, draw: 0.3, away: 0.5 }), "2");
    assert.equal(leadOf({ home: 0.3, draw: 0.4, away: 0.3 }), "X");
    assert.equal(leadOf({ home: 0.4, draw: 0.2, away: 0.4 }), "1");
    assert.equal(leadOf({ home: 0.4, draw: 0.4, away: 0.2 }), "1");
    assert.equal(leadOf({ home: 0.2, draw: 0.4, away: 0.4 }), "2");
  });
});
