import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dixonLambda, dixonRecent, leagueForCompetition, levelAForAgenda } from "./dixon";

const near = (actual: number, expected: number, tol = 1e-12) => assert.ok(Math.abs(actual - expected) < tol, `${actual} no es ${expected}`);
const sum = (p: { home: number; draw: number; away: number }) => p.home + p.draw + p.away;

describe("Dixon-Coles de liga (dixon.json, ajuste del 4 oct 2026)", () => {
  it("Arsenal - Chelsea: exp(ataque − defensa rival + ventaja de local reciente), con el rho de la Premier", () => {
    const hit = dixonLambda("Arsenal", "Chelsea");
    assert.deepEqual(hit, {
      lambdaHome: 2.1817648346517893,
      lambdaAway: 0.8382515777277071,
      rho: -0.12261952564261172,
      leagueId: "epl",
    });
    assert.deepEqual(dixonLambda("Arsenal", "Chelsea", "epl"), hit);
    assert.deepEqual(dixonLambda("Arsenal", "Chelsea", "liga-que-no-existe"), hit, "liga desconocida: busca en todas");
    assert.equal(dixonLambda("Arsenal", "Chelsea", "seriea"), null, "liga del modelo sin esos equipos");
    assert.equal(dixonLambda("Arsenal", "Equipo Inventado"), null);
  });
  it("la tarjeta de la consulta suma 1 y trae el marcador más probable y las cuotas justas", () => {
    const card = dixonRecent("Arsenal", "Chelsea");
    assert.ok(card);
    assert.deepEqual(card.p1x2, { home: 0.6698382818356006, draw: 0.21006063464885188, away: 0.12010108351554746 });
    near(sum(card.p1x2), 1, 1e-15);
    assert.deepEqual(card.mostLikely, { hg: 2, ag: 0, p: 0.11614951204124815 });
    assert.deepEqual([card.fairHome, card.fairDraw, card.fairAway], [1.49, 4.76, 8.33]);
    near(card.pUnder25, 1 - card.pOver25);
    near(card.pBttsNo, 1 - card.pBttsYes);
    assert.equal(card.matrix.length, 49);
    assert.equal(dixonRecent("Arsenal", "Equipo Inventado"), null);
  });
});

describe("mínimo de 6 partidos por equipo en el modelo", () => {
  const kickoff = Date.parse("2026-10-10T12:00:00Z");
  it("con 5 partidos de un lado (Coventry) no hay Dixon-Coles ni Nivel A; con 6 (Cottbus y Heidenheim) sí", () => {
    assert.equal(dixonLambda("Coventry City", "Arsenal", "epl"), null);
    assert.equal(dixonLambda("Arsenal", "Coventry City", "epl"), null);
    assert.equal(levelAForAgenda("Coventry City", "Arsenal", "ENGLAND: Premier League", kickoff), null);
    assert.equal(levelAForAgenda("Arsenal", "Coventry City", "ENGLAND: Premier League", kickoff), null);
    assert.equal(dixonLambda("Cottbus", "Heidenheim", "bundesliga2")?.lambdaHome, 3.1213828825256895);
    assert.equal(levelAForAgenda("Cottbus", "Heidenheim", "GERMANY: 2. Bundesliga", kickoff)?.lambdaHome, 2.216516441262845);
  });
  it("si a un equipo le falta la fuerza de cierres (Coritiba), queda el Dixon-Coles solo", () => {
    for (const [home, away] of [["Palmeiras", "Coritiba"], ["Coritiba", "Palmeiras"]]) {
      const agenda = levelAForAgenda(home, away, "BRAZIL: Serie A Betano", kickoff);
      const pure = dixonLambda(home, away, "brazil");
      assert.equal(agenda?.lambdaHome, pure?.lambdaHome);
      assert.equal(agenda?.lambdaAway, pure?.lambdaAway);
    }
  });
});

describe("liga de Flashscore → liga del modelo", () => {
  it("solo coincidencia exacta, con o sin fase, sin importar mayúsculas", () => {
    assert.equal(leagueForCompetition("ENGLAND: Premier League"), "epl");
    assert.equal(leagueForCompetition("england: premier league"), "epl");
    assert.equal(leagueForCompetition("USA: MLS - Play Offs"), "usa");
    assert.equal(leagueForCompetition("BRAZIL: Serie A Betano"), "brazil");
    assert.equal(leagueForCompetition("ENGLAND: Premier League 2"), null);
    assert.equal(leagueForCompetition("SPAIN: LaLiga"), null);
    assert.equal(leagueForCompetition(""), null);
  });
});

describe("Nivel A de la agenda", () => {
  const kickoff = Date.parse("2026-10-04T07:00:00-05:00");
  it("Real Sociedad B - Granada (LaLiga2): nombres de Flashscore con alias, mitad Dixon-Coles y mitad fuerza de cierres", () => {
    const card = levelAForAgenda("Real Sociedad B", "Granada CF", "SPAIN: LaLiga2", kickoff);
    assert.ok(card);
    assert.equal(card.level, "A");
    assert.equal(card.leagueId, "laliga2");
    assert.equal(card.lambdaHome, 1.4084514510851267);
    assert.equal(card.lambdaAway, 1.2259608093189662);
    assert.deepEqual(card.p1x2, { home: 0.4142081083402426, draw: 0.2564828091272425, away: 0.32930908253251506 });
    assert.equal(card.fairHome, 2.41);
    assert.deepEqual(Object.keys(card).slice(0, 4), ["level", "leagueId", "lambdaHome", "lambdaAway"]);
  });
  it("Gijón - Celta B: otro alias (Sp Gijon, Celta B)", () => {
    const card = levelAForAgenda("Gijon", "Celta Vigo B", "SPAIN: LaLiga2", Date.parse("2026-10-04T09:15:00-05:00"));
    assert.equal(card?.lambdaHome, 1.4677561657955414);
    assert.equal(card?.lambdaAway, 1.000269906090307);
  });
  it("no mira el futuro: antes del ajuste o sin fecha no hay Nivel A", () => {
    assert.equal(levelAForAgenda("Real Sociedad B", "Granada CF", "SPAIN: LaLiga2", Date.parse("2026-10-03T23:00:00-05:00")), null);
    assert.equal(levelAForAgenda("Real Sociedad B", "Granada CF", "SPAIN: LaLiga2", Number.NaN), null);
    assert.equal(levelAForAgenda("Real Sociedad B", "Granada CF", "SPAIN: LaLiga2", Number.POSITIVE_INFINITY), null);
    assert.ok(levelAForAgenda("Real Sociedad B", "Granada CF", "SPAIN: LaLiga2", Date.parse("2026-10-04T00:00:00-05:00")));
  });
  it("sin liga conectada, sin alguno de los equipos o el mismo equipo dos veces: nada", () => {
    assert.equal(levelAForAgenda("Real Sociedad B", "Granada CF", "SPAIN: LaLiga", kickoff), null);
    assert.equal(levelAForAgenda("Real Sociedad B", "Equipo Inventado", "SPAIN: LaLiga2", kickoff), null);
    assert.equal(levelAForAgenda("Equipo Inventado", "Granada CF", "SPAIN: LaLiga2", kickoff), null);
    assert.equal(levelAForAgenda("Granada CF", "Granada", "SPAIN: LaLiga2", kickoff), null);
  });
  it("con la misma pareja, el Nivel A de la agenda difiere del Dixon-Coles solo por la fuerza de cierres", () => {
    const pure = dixonLambda("Arsenal", "Chelsea", "epl");
    const agenda = levelAForAgenda("Arsenal", "Chelsea", "ENGLAND: Premier League", kickoff);
    assert.ok(pure && agenda);
    assert.notEqual(agenda.lambdaHome, pure.lambdaHome);
    near(sum(agenda.p1x2), 1, 1e-12);
    assert.ok(agenda.lambdaHome > agenda.lambdaAway);
  });
});
