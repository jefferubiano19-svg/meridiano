import { describe, it } from "node:test";
import assert from "node:assert/strict";
import agendaFile from "../../../data/agenda.json";
import ratingsFile from "../../../data/ratings.json";
import { analyzeRecent, hasRecentPair, levelCFor, ratingGames, recentFor, useRatings } from "./recent";
import { analyzeCounts } from "./recent-math";
import type { RatingsFile } from "./ratings";

// Con los datos del repositorio: lo que vale para cualquier día del corte.
const ROWS = (agendaFile as unknown as { matches: [string, string, string, string, string][] }).matches;
const SAMPLE = ROWS.filter((_, i) => i % Math.max(1, Math.floor(ROWS.length / 300)) === 0);

describe("niveles de la agenda con los datos del repositorio", () => {
  it("cada partido da nivel A, B o C, o nada; nunca para fútbol sala ni con inicio ilegible", () => {
    for (const [id, kickoff, competition] of SAMPLE) {
      const analysis = levelCFor(id, kickoff, competition);
      if (analysis) assert.ok(["A", "B", "C"].includes(analysis.level as string), `${id} ${analysis.level}`);
      assert.equal(levelCFor(id, kickoff, "Kings League"), null);
      assert.equal(levelCFor(id, "nunca", competition), null);
    }
    assert.equal(levelCFor("no-existe", "2026-11-10T20:00:00Z"), null);
  });

  it("el historial de un partido nunca trae juegos posteriores a su inicio y se guarda", () => {
    let seen = 0;
    for (const [id, kickoff] of SAMPLE) {
      const recent = recentFor(id);
      if (!recent) continue;
      seen += 1;
      assert.equal(recentFor(id), recent);
      for (const side of [recent.home, recent.away]) {
        for (const game of side?.games ?? []) if (game.ts != null) assert.ok(game.ts * 1000 < Date.parse(kickoff), `${id} ${game.ts}`);
      }
    }
    assert.ok(seen > 0);
    assert.equal(recentFor("no-existe"), undefined);
    assert.equal(hasRecentPair("no-existe"), false);
  });

  it("sin ratings anteriores al partido no hay Nivel B", () => {
    useRatings({ asOf: null, mu: 0, home: 0, teams: {}, comps: {} } as RatingsFile);
    try {
      for (const [id, kickoff, competition] of SAMPLE) assert.notEqual(levelCFor(id, kickoff, competition)?.level, "B");
    } finally {
      useRatings(ratingsFile as unknown as RatingsFile);
    }
  });

  it("los partidos de los ratings tienen hora, equipos con país y sede 0 o 1", () => {
    const games = ratingGames();
    assert.ok(games.length > 0);
    for (const game of games.slice(0, 2000)) {
      assert.ok(Number.isFinite(game.ts));
      assert.ok(game.home.split("|").length >= 3 && game.away.split("|").length >= 3);
      assert.ok(game.venue === 0 || game.venue === 1);
    }
  });
});

describe("goles recientes sin partido de la agenda (consulta por nombres)", () => {
  const home = { n: 5, gf: 9, ga: 4, games: [] };
  const away = { n: 4, gf: 3, ga: 7, games: [] };

  it("sin fecha: con los totales de goles a favor y en contra", () => {
    assert.deepEqual(analyzeRecent(home, away), analyzeCounts(5, 9, 4, 4, 3, 7));
    assert.deepEqual(analyzeRecent(home, away, "nunca"), analyzeCounts(5, 9, 4, 4, 3, 7));
  });

  it("con fecha: el Nivel C con la media de la liga (sin partidos, nada)", () => {
    assert.equal(analyzeRecent(home, away, "2026-11-10T20:00:00Z", "ENGLAND: Premier League"), null);
  });
});
