import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MatchReading } from "./dto";
import { agendaView, emptyText, levelChips, oddsChips, topNote, yesterdayText, type Filters } from "./agenda-page";

/* La Agenda como la ve el usuario: qué partidos quedan con cada filtro y qué dicen los botones. */

function match(id: string, over: Partial<MatchReading> = {}): MatchReading {
  return {
    id,
    href: "",
    home: `Local ${id}`,
    away: `Visita ${id}`,
    competition: "PERU: Liga 2",
    kickoff: "2026-11-23T20:00:00Z",
    status: "por-jugar",
    homeScore: null,
    awayScore: null,
    published: null,
    model: null,
    consensus: null,
    level: "B",
    confidence: "media",
    revisar: false,
    value: null,
    ...over,
  };
}

const ALL: Filters = { view: "todos", query: "", level: "todos", onlyReview: false, onlyOdds: true, onlyConsensus: true };
const way = { home: 0.5, draw: 0.3, away: 0.2 };
const ids = (list: MatchReading[]) => list.map((m) => m.id);

// 10 con consenso (y cuota), 1 solo con cuota, 1 sin nada, 1 de la Premier.
const consensus = Array.from({ length: 10 }, (_, i) => match(`c${i}`, { consensus: way, withOdds: true, level: i < 3 ? "A" : "B" }));
const MATCHES = [
  ...consensus,
  match("odds", { withOdds: true, revisar: true }),
  match("none", { level: "5.4" }),
  match("top", { competition: "ENGLAND: Premier League", level: "A", value: { house: "Betano", odds: 2, side: "home", readAt: null } }),
];

describe("filtros de la Agenda", () => {
  it("por defecto, con 10+ partidos con 3+ casas, solo esos", () => {
    const view = agendaView(MATCHES, ALL);
    assert.equal(view.consensus, 10);
    assert.equal(view.withOdds, 11);
    assert.equal(view.consensusFilter, true);
    assert.equal(view.oddsFilter, true);
    assert.deepEqual(ids(view.filtered), ids(consensus));
  });

  it("con menos de 10 con 3+ casas ese filtro no se aplica; sin ninguna cuota tampoco el de cuota", () => {
    const view = agendaView(MATCHES.slice(1), ALL);
    assert.equal(view.consensusFilter, false);
    assert.deepEqual(ids(view.filtered), [...ids(consensus.slice(1)), "odds"]);
    const single = agendaView([match("x", { withOdds: true }), match("y")], ALL);
    assert.equal(single.oddsFilter, true);
    assert.deepEqual(ids(single.filtered), ["x"]);
    assert.equal(oddsChips(single).odds, "Con cuota en casas (1)");
    const bare = agendaView([match("x"), match("y")], ALL);
    assert.equal(bare.oddsFilter, false);
    assert.deepEqual(ids(bare.filtered), ["x", "y"]);
  });

  it("apagar los filtros de cuotas muestra todos", () => {
    const view = agendaView(MATCHES, { ...ALL, onlyOdds: false, onlyConsensus: false });
    assert.equal(view.filtered.length, MATCHES.length);
    assert.deepEqual(ids(agendaView(MATCHES, { ...ALL, onlyConsensus: false }).filtered), [...ids(consensus), "odds"]);
  });

  it("nivel, «revisar o valor» y búsqueda", () => {
    const open = { ...ALL, onlyOdds: false, onlyConsensus: false };
    assert.deepEqual(ids(agendaView(MATCHES, { ...open, level: "A" }).filtered), ["c0", "c1", "c2", "top"]);
    assert.deepEqual(ids(agendaView(MATCHES, { ...open, onlyReview: true }).filtered), ["odds", "top"]);
    assert.deepEqual(ids(agendaView(MATCHES, { ...open, query: " premier " }).filtered), ["top"]);
    assert.deepEqual(ids(agendaView(MATCHES, { ...open, query: "zzqx" }).filtered), []);
  });

  it("«Mejores ligas»: solo los partidos de las competiciones de mayor nivel, sin filtros de cuotas", () => {
    const view = agendaView(MATCHES, { ...ALL, view: "top" });
    assert.equal(view.topCount, 1);
    assert.equal(view.oddsFilter, false);
    assert.equal(view.consensusFilter, false);
    assert.deepEqual(ids(view.filtered), ["top"]);
    assert.deepEqual(view.levelCounts, { A: 1 });
  });

  it("conteo por nivel de lo que se ve", () => {
    assert.deepEqual(agendaView(MATCHES, ALL).levelCounts, { A: 4, B: 8, "5.4": 1 });
  });
});

describe("botones y textos", () => {
  it("niveles con su conteo; «Selecciones» solo si hay", () => {
    const chips = levelChips({ A: 4, B: 8, "5.4": 1 });
    assert.deepEqual(chips.map((c) => c.label), ["Todos", "A · liga con modelo propio (4)", "B · ratings globales (8)", "C · goles recientes (0)", "M · solo mercado (0)", "Selecciones (1)"]);
    assert.deepEqual(levelChips({}).map((c) => c.key), ["todos", "A", "B", "C", "M"]);
  });

  it("botones de cuotas con su conteo o «aún sin leer»", () => {
    assert.deepEqual(oddsChips(agendaView(MATCHES, ALL)), { consensus: "Con 3+ casas · más confiable (10)", odds: "Con cuota en casas (11)" });
    assert.deepEqual(oddsChips(agendaView([match("x", { consensus: way })], ALL)), { consensus: "Con 3+ casas (aún sin leer)", odds: "Con cuota en casas (aún sin leer)" });
  });

  it("nota de «Mejores ligas»", () => {
    assert.equal(topNote(20), "Los 20 partidos de hoy de las competiciones de mayor nivel.");
    assert.equal(topNote(7), "Los 7 partidos de hoy de las competiciones de mayor nivel (hoy no hay más de esas competiciones).");
  });

  it("texto cuando no queda nada", () => {
    assert.equal(emptyText(ALL), "No quedan partidos por jugar hoy. Los finalizados están en Consulta.");
    assert.equal(emptyText({ ...ALL, view: "top" }), "Hoy no hay partidos de las competiciones de mayor nivel.");
    for (const change of [{ query: "x" }, { onlyReview: true }, { level: "A" }]) assert.equal(emptyText({ ...ALL, view: "top", ...change }), "Ningún partido coincide con el filtro.");
    assert.equal(emptyText({ ...ALL, query: "  " }), "No quedan partidos por jugar hoy. Los finalizados están en Consulta.");
  });

  it("resumen de ayer: dentro de lo normal (±2 σ), más o menos de lo esperado", () => {
    const base = { day: "2026-11-22", n: 100, expected: 60 };
    // σ = √(60 × 0,4) ≈ 4,9: hasta ±9,8 es normal.
    assert.deepEqual(yesterdayText({ ...base, hits: 69 }), { hits: "69 de 100 (69 %)", expected: "60 (60 %)", verdict: "Dentro de lo normal: los porcentajes se cumplieron." });
    assert.equal(yesterdayText({ ...base, hits: 51 }).verdict, "Dentro de lo normal: los porcentajes se cumplieron.");
    // Justo en 2 σ (σ = √(50 × 0,5) = 5) todavía es normal.
    assert.equal(yesterdayText({ day: "x", n: 100, expected: 50, hits: 60 }).verdict, "Dentro de lo normal: los porcentajes se cumplieron.");
    assert.equal(yesterdayText({ ...base, hits: 70 }).verdict, "Ganaron más favoritos de lo esperado.");
    assert.equal(yesterdayText({ ...base, hits: 50 }).verdict, "Ganaron menos favoritos de lo esperado.");
    assert.equal(yesterdayText({ day: "x", n: 3, hits: 2, expected: 1.6 }).expected, "2 (53 %)");
  });
});
