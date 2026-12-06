import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { LeagueCard, MatchReading, SearchBoard } from "./dto";
import type { League } from "./types";
import type { UploadFicha, UploadReport } from "./upload-sheet";
import type { StakeLog } from "../store/session";
import { hitsText, notFoundText, sheetRows } from "./buscar-page";
import { fichaKicker, fileError, filterFichas, publishedOdds, reportText, selectionText, sheetCards } from "./cargar-page";
import { filterLeagueMatches, filterLeagues, leagueCardText, leaguesSheet } from "./ligas-page";
import { journalMatches, riskSheet, simText, titleOf } from "./riesgo-page";

/* Páginas pequeñas (Consulta de partido, Cargar, Ligas, Riesgo) como las ve el usuario. */

function match(id: string, over: Partial<MatchReading> = {}): MatchReading {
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
    level: "B",
    confidence: "media",
    revisar: false,
    value: null,
    ...over,
  };
}

describe("Consulta de partido", () => {
  const board = (hits: MatchReading[], named: MatchReading | null = null) => ({ hits, others: [], named, note: "Nota." }) as unknown as SearchBoard;

  it("la hoja lleva los cruces y la ficha calculada", () => {
    assert.deepEqual(sheetRows(null), []);
    assert.deepEqual(sheetRows(board([match("a")])).map((m) => m.id), ["a"]);
    assert.deepEqual(sheetRows(board([match("a")], match("n"))).map((m) => m.id), ["a", "n"]);
  });

  it("textos del resultado", () => {
    assert.equal(notFoundText(board([]), "", ""), "Ese cruce no está en la agenda. Nota.");
    assert.equal(notFoundText(board([]), "2026-11-23", "Copa"), "Ese cruce no está en la agenda el 2026-11-23 en Copa. Nota.");
    assert.equal(hitsText(1), "1 cruce publicado.");
    assert.equal(hitsText(3), "3 cruces publicados.");
    assert.equal(hitsText(30), "30 cruces. Afina la fecha o la competición.");
  });
});

describe("Cargar partidos", () => {
  const ficha = (over: Partial<UploadFicha> = {}): UploadFicha => ({
    home: "Junior",
    away: "Inter Bogotá",
    competition: "Colombia Primera A",
    kickoff: "2026-10-10 18:10",
    analysis: null,
    homeGames: 0,
    awayGames: 0,
    corners: "",
    oddsHome: null,
    oddsDraw: null,
    oddsAway: null,
    selection: null,
    kind: "Liga",
    lookup: "",
    source: [],
    ...over,
  });

  it("solo Excel o CSV, sin importar mayúsculas", () => {
    assert.equal(fileError("partidos.CSV"), null);
    assert.equal(fileError("partidos.xlsx"), null);
    assert.equal(fileError("malo.txt"), "Por ahora solo se aceptan archivos Excel o CSV");
  });

  it("filtra por equipo o competición", () => {
    const list = [ficha(), ficha({ home: "Nacional", away: "Medellín", competition: null })];
    assert.equal(filterFichas(list, " junior ").length, 1);
    assert.equal(filterFichas(list, "primera").length, 1);
    assert.equal(filterFichas(list, "").length, 2);
    assert.equal(filterFichas(list, "null").length, 0);
  });

  it("textos de la ficha y del archivo", () => {
    assert.equal(fichaKicker(ficha()), "Liga · Colombia Primera A · 2026-10-10 18:10");
    assert.equal(fichaKicker(ficha({ competition: null, kickoff: null })), "Liga · Competición no publicada");
    // Competición vacía en el archivo: se muestra vacía (no «no publicada»).
    assert.equal(fichaKicker(ficha({ competition: "", kickoff: null })), "Liga · ");
    const report: UploadReport = { fichas: [ficha(), ficha({ card: match("c") })], rejected: [], readGames: 12, readFixtures: 0, note: "Leído." };
    assert.equal(reportText(report), "Leído. Filas de resultados: 12. Partidos a estimar: 2.");
    assert.equal(reportText({ ...report, readFixtures: 5 }), "Leído. Filas de resultados: 12. Partidos a estimar: 5.");
    assert.deepEqual(sheetCards(report).map((m) => m.id), ["c"]);
    assert.deepEqual(sheetCards(null), []);
  });

  it("cuotas del archivo con 3 decimales o 2 si sobra el cero", () => {
    assert.equal(publishedOdds(ficha()), "");
    assert.equal(publishedOdds(ficha({ oddsHome: 2.1, oddsDraw: 3.555, oddsAway: 4 })), "local 2.10 · empate 3.555 · visita 4.00");
    assert.equal(publishedOdds(ficha({ oddsDraw: 3.25 })), "empate 3.25");
    assert.equal(selectionText(ficha()), null);
    assert.equal(selectionText(ficha({ selection: "Junior" })), "Selección leída: Junior");
    assert.equal(selectionText(ficha({ selection: "Junior", oddsHome: 2.1 })), "Selección leída: Junior · dato del archivo, no verificado local 2.10");
  });
});

describe("Ligas", () => {
  const leagues = [
    { id: "colombia", name: "Liga BetPlay", short: "COL", country: "Colombia", tz: "America/Bogota", note: "" },
    { id: "argentina", name: "Liga Profesional", short: "ARG", country: "Argentina", tz: "", note: "" },
  ] as unknown as League[];

  it("filtra por nombre, país o sigla", () => {
    assert.equal(filterLeagues(leagues, ""), leagues);
    assert.deepEqual(filterLeagues(leagues, " COL").map((l) => l.id), ["colombia"]);
    assert.deepEqual(filterLeagues(leagues, "arg").map((l) => l.id), ["argentina"]);
    assert.deepEqual(filterLeagues(leagues, "profesional").map((l) => l.id), ["argentina"]);
  });

  it("tarjeta de cada liga", () => {
    assert.deepEqual(leagueCardText(undefined), { counts: "Cargando…", leader: null });
    const card: LeagueCard = { id: "colombia", teams: 20, upcoming: 8, leader: "Junior", leaderPts: 34 };
    assert.deepEqual(leagueCardText(card), { counts: "20 equipos · 8 partidos en agenda", leader: "Referencia de tabla: Junior · 34 pts" });
    assert.equal(leagueCardText({ ...card, leaderPts: null }).leader, "Referencia de tabla: Junior");
    assert.equal(leagueCardText({ ...card, leader: "" }).leader, null);
  });

  it("hoja y partidos de una liga", () => {
    const card: LeagueCard = { id: "colombia", teams: 20, upcoming: 8, leader: "Junior", leaderPts: 34 };
    const sheet = leaguesSheet(leagues, new Map([["colombia", card]]));
    assert.deepEqual(sheet.rows, [["Liga BetPlay", "Colombia", 20, 8, "Junior"], ["Liga Profesional", "Argentina", "", "", ""]]);
    assert.equal(sheet.headers.length, 5);
    const empty: LeagueCard = { id: "argentina", teams: 0, upcoming: 0, leader: "", leaderPts: null };
    assert.deepEqual(leaguesSheet(leagues, new Map([["argentina", empty]])).rows[1], ["Liga Profesional", "Argentina", 0, 0, ""]);
    const matches = [match("a"), match("b", { home: "Junior" })];
    assert.equal(filterLeagueMatches(matches, ""), matches);
    assert.deepEqual(filterLeagueMatches(matches, " junior ").map((m) => m.id), ["b"]);
    assert.deepEqual(filterLeagueMatches(matches, "visita a").map((m) => m.id), ["a"]);
    assert.deepEqual(filterLeagueMatches(matches, "liga"), []);
  });
});

describe("Riesgo", () => {
  const log = (id: string, over: Partial<StakeLog> = {}): StakeLog => ({ id, fixtureId: `f${id}`, market: "home", odds: 2.1, stake: 10, ev: 0.05, result: "ganada", pnl: 11, at: 0, ...over });
  const logs = [log("1"), log("2", { market: "draw" }), log("3", { fixtureId: "zz" })];
  const names = { f1: "Junior — Pasto", f2: "Monza — Fiorentina" };

  it("nombre del partido o su id", () => {
    assert.equal(titleOf(logs[0], names), "Junior — Pasto");
    assert.equal(titleOf(logs[2], names), "zz");
    assert.equal(titleOf(logs[0], { f1: "" }), "");
  });

  it("filtra el diario por partido o mercado", () => {
    assert.equal(journalMatches(logs, "  ", names), logs);
    assert.deepEqual(journalMatches(logs, "JUNIOR", names).map((l) => l.id), ["1"]);
    assert.deepEqual(journalMatches(logs, "draw", names).map((l) => l.id), ["2"]);
    assert.deepEqual(journalMatches(logs, "zz", names).map((l) => l.id), ["3"]);
  });

  it("cifras de la simulación y hoja", () => {
    assert.deepEqual(simText({ p5: 0.884, median: 1.04, p95: 1.22, ruin: 0 }), [
      { k: "Percentil 5", v: "88%" },
      { k: "Mediana", v: "104%" },
      { k: "Percentil 95", v: "122%" },
      { k: "Toque de suelo", v: "0%" },
    ]);
    const settings = { bankroll: 500, currency: "COP", unitPercent: 1, kellyFraction: 0.25, maxStakePercent: 2, minEv: 0.03, minConfidence: "media", dailyLossLimit: 50, weeklyLossLimit: 150 };
    const sheet = riskSheet(settings, { daily: -5, weekly: 6 }, { p: 0.52, odds: 2 }, [logs[0]]);
    assert.equal(sheet.rows.length, 14);
    assert.deepEqual(sheet.rows[0], ["Capital", 500]);
    assert.deepEqual(sheet.rows[9], ["Perdida del dia", -5]);
    assert.deepEqual(sheet.rows[12], ["Simulacion cuota", 2]);
    assert.deepEqual(sheet.rows[13], ["Diario home", "10 @ 2.1 · ganada · 11"]);
    assert.equal(sheet.note, "Meridiano no mueve dinero. La simulación no es un resultado futuro.");
  });
});
