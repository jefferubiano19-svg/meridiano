import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { checkKey, closingTargets, matchEvent, pinnacleEdge, pinnacleOdds, readClosings, sameTeam, sportKeyFor, teamTokens } from "./pinnacle";

describe("liga de la agenda → clave de The Odds API", () => {
  it("las ligas conocidas", () => {
    assert.equal(sportKeyFor("ENGLAND: Premier League"), "soccer_epl");
    assert.equal(sportKeyFor("SPAIN: LaLiga EA Sports"), "soccer_spain_la_liga");
    assert.equal(sportKeyFor("BRAZIL: Serie A"), "soccer_brazil_campeonato");
    assert.equal(sportKeyFor("EUROPE: Champions League - Fase de liga"), "soccer_uefa_champs_league");
    assert.equal(sportKeyFor("MEXICO: Liga MX - Apertura"), "soccer_mexico_ligamx");
  });
  it("las que no cubre, null (no se adivina)", () => {
    assert.equal(sportKeyFor("MEXICO: Liga MX Femenil - Apertura"), null);
    assert.equal(sportKeyFor("ENGLAND: Premier League 2"), null);
    assert.equal(sportKeyFor("BOLIVIA: División Profesional"), null);
    assert.equal(sportKeyFor("ENGLAND: WSL"), null);
  });
});

describe("mismo equipo con nombres de casas distintas", () => {
  it("quita tildes, siglas de club y el país entre paréntesis", () => {
    assert.deepEqual(teamTokens("Atlético Nacional (Col)"), ["atletico", "nacional"]);
    assert.deepEqual(teamTokens("FC Barcelona"), ["barcelona"]);
  });
  it("coinciden si los nombres comparten la palabra que los distingue", () => {
    assert.ok(sameTeam("Manchester Utd", "Manchester United"));
    assert.ok(sameTeam("Barcelona", "FC Barcelona"));
    assert.ok(sameTeam("Bayern Múnich", "Bayern Munich"));
    assert.ok(!sameTeam("Manchester City", "Manchester United"));
    assert.ok(!sameTeam("Real Madrid", "Real Sociedad"));
    assert.ok(sameTeam("Inter Milan", "Inter"));
    assert.ok(!sameTeam("FC", "Barcelona"));
  });
});

const event = (home: string, away: string, commence: string, prices: [number, number, number] | null = [2.1, 3.4, 3.6]) => ({
  id: `${home}-${away}`,
  commence_time: commence,
  home_team: home,
  away_team: away,
  bookmakers: prices
    ? [
        {
          key: "pinnacle",
          markets: [
            {
              key: "h2h",
              last_update: "2026-12-06T19:00:00Z",
              outcomes: [
                { name: away, price: prices[2] },
                { name: "Draw", price: prices[1] },
                { name: home, price: prices[0] },
              ],
            },
          ],
        },
      ]
    : [],
});

describe("partido de la agenda en la respuesta de The Odds API", () => {
  const events = [event("Arsenal", "Chelsea", "2026-12-06T20:00:00Z"), event("Manchester United", "Manchester City", "2026-12-06T20:00:00Z")];
  it("lo encuentra por equipos y hora (±20 min)", () => {
    assert.equal(matchEvent(events, { home: "Man Utd", away: "Man City", kickoff: "2026-12-06T15:10:00-05:00" })?.id, undefined);
    assert.equal(matchEvent(events, { home: "Manchester Utd", away: "Manchester City", kickoff: "2026-12-06T15:10:00-05:00" })?.id, "Manchester United-Manchester City");
    assert.equal(matchEvent(events, { home: "Arsenal", away: "Chelsea", kickoff: "2026-12-06T15:30:00-05:00" }), null);
    assert.equal(matchEvent(events, { home: "Arsenal", away: "Chelsea", kickoff: "2026-12-06T15:20:00-05:00" })?.id, "Arsenal-Chelsea");
    assert.equal(matchEvent(events, { home: "Chelsea", away: "Arsenal", kickoff: "2026-12-06T15:00:00-05:00" }), null);
  });
  it("cuotas de Pinnacle en orden local, empate, visita", () => {
    assert.deepEqual(pinnacleOdds(events[0]), { odds: [2.1, 3.4, 3.6], lastUpdate: "2026-12-06T19:00:00Z" });
    assert.equal(pinnacleOdds(event("A", "B", "2026-12-06T20:00:00Z", null)), null);
    const base = event("A", "B", "2026-12-06T20:00:00Z");
    const market = base.bookmakers[0].markets[0];
    assert.equal(pinnacleOdds({ ...base, bookmakers: [{ key: "betfair_ex_eu", markets: [market] }] }), null);
    assert.equal(pinnacleOdds({ ...base, bookmakers: [{ key: "pinnacle", markets: [{ ...market, key: "totals" }] }] }), null);
    assert.equal(pinnacleOdds({ ...base, bookmakers: [{ key: "pinnacle" }] }), null);
    assert.equal(pinnacleOdds({ ...base, bookmakers: [{ key: "pinnacle", markets: [{ ...market, outcomes: market.outcomes.slice(0, 2) }] }] }), null);
    assert.equal(pinnacleOdds({ ...base, bookmakers: [{ key: "pinnacle", markets: [{ key: "h2h" }] }] }), null);
    assert.equal(pinnacleOdds(event("A", "B", "2026-12-06T20:00:00Z", [1, 3.4, 3.6])), null);
    const { bookmakers: _drop, ...noBooks } = base;
    assert.equal(pinnacleOdds(noBooks), null);
    assert.equal(pinnacleOdds({ ...base, bookmakers: [{ key: "pinnacle", markets: [{ ...market, last_update: undefined }] }] })?.lastUpdate, null);
  });
});

describe("qué partidos se leen", () => {
  it("los de selecciones que empiezan entre 10 y 130 min, una vez por partido, con su liga", () => {
    const now = Date.parse("2026-12-06T12:00:00-05:00");
    const picks = [
      { matchId: "A", competition: "ENGLAND: Premier League", home: "Arsenal", away: "Chelsea", kickoff: "2026-12-06T13:00:00-05:00" },
      { matchId: "A", competition: "ENGLAND: Premier League", home: "Arsenal", away: "Chelsea", kickoff: "2026-12-06T13:00:00-05:00" },
      { matchId: "B", competition: "ENGLAND: Premier League", home: "X", away: "Y", kickoff: "2026-12-06T12:05:00-05:00" },
      { matchId: "B2", competition: "ENGLAND: Premier League", home: "X", away: "Y", kickoff: "2026-12-06T12:10:00-05:00" },
      { matchId: "C", competition: "ENGLAND: Premier League", home: "X", away: "Y", kickoff: "2026-12-06T14:15:00-05:00" },
      { matchId: "D", competition: "BOLIVIA: División Profesional", home: "X", away: "Y", kickoff: "2026-12-06T13:00:00-05:00" },
      { matchId: "E", competition: "SPAIN: LaLiga EA Sports", home: "X", away: "Y", kickoff: "2026-12-06T14:10:00-05:00" },
    ];
    const targets = closingTargets(picks, now);
    assert.deepEqual(targets.map((t) => [t.matchId, t.sportKey]), [["A", "soccer_epl"], ["E", "soccer_spain_la_liga"]]);
  });
});

describe("valor contra Pinnacle al cierre", () => {
  it("probabilidad de Pinnacle sin margen (Shin) × cuota de la selección − 1, solo con cierre", () => {
    const closing = { A: { odds: [2, 4, 4] as [number, number, number] } };
    const edge = pinnacleEdge(
      [
        { matchId: "A", outcomeIndex: 0, odds: 2.2 },
        { matchId: "A", market: "dnb", outcomeIndex: 0, odds: 1.5 },
        { matchId: "Z", outcomeIndex: 0, odds: 3 },
      ],
      closing,
    );
    assert.equal(edge.n, 2);
    assert.ok(edge.mean != null && edge.mean > 0);
  });
  it("sin cierres, n = 0", () => {
    assert.deepEqual(pinnacleEdge([{ matchId: "A", outcomeIndex: 0, odds: 2 }], {}), { n: 0, mean: null, low: null, high: null });
  });
});

describe("lectura con The Odds API (fetch simulado)", () => {
  const now = Date.parse("2026-12-06T19:00:00Z");
  const targets = [
    { matchId: "A", competition: "ENGLAND: Premier League", home: "Arsenal", away: "Chelsea", kickoff: "2026-12-06T20:00:00Z", sportKey: "soccer_epl" },
    { matchId: "B", competition: "ENGLAND: Premier League", home: "Leeds", away: "Everton", kickoff: "2026-12-06T20:00:00Z", sportKey: "soccer_epl" },
    { matchId: "C", competition: "TURKEY: Süper Lig", home: "X", away: "Y", kickoff: "2026-12-06T20:30:00Z", sportKey: "soccer_turkey_super_league" },
  ];
  const calls: string[] = [];
  const fakeFetch = async (url: string) => {
    calls.push(url);
    const headers = new Headers({ "x-requests-remaining": "480", "x-requests-used": "20" });
    if (url.includes("/v4/sports/?")) return new Response(JSON.stringify([{ key: "soccer_epl", active: true }]), { status: 200, headers });
    return new Response(JSON.stringify([event("Arsenal", "Chelsea", "2026-12-06T20:00:00Z", [1.9, 3.6, 4.4])]), { status: 200, headers });
  };

  it("lee solo las ligas activas, una llamada por liga, y guarda lo que encuentra", async () => {
    const result = await readClosings(targets, "CLAVE", now, fakeFetch);
    assert.deepEqual(Object.keys(result.byMatch), ["A"]);
    assert.deepEqual(result.byMatch.A.odds, [1.9, 3.6, 4.4]);
    assert.equal(result.byMatch.A.readAt, "2026-12-06T19:00:00Z");
    assert.deepEqual(result.notFound, ["B"]);
    assert.deepEqual(result.inactive, ["soccer_turkey_super_league"]);
    assert.equal(result.remaining, 480);
    assert.equal(calls.length, 2);
    assert.match(calls[1], /\/v4\/sports\/soccer_epl\/odds\/\?apiKey=CLAVE&bookmakers=pinnacle&markets=h2h&oddsFormat=decimal&commenceTimeFrom=2026-12-06T19:00:00Z&commenceTimeTo=2026-12-06T21:30:00Z$/);
  });

  it("si una llamada falla, sigue con lo demás y dice cuál", async () => {
    const failing = async (url: string) => (url.includes("/v4/sports/?") ? fakeFetch(url) : new Response("{}", { status: 401 }));
    const result = await readClosings(targets.slice(0, 1), "CLAVE", now, failing);
    assert.deepEqual(result.byMatch, {});
    assert.deepEqual(result.errors, ["soccer_epl: HTTP 401"]);
  });

  it("sin cabecera de créditos no inventa el número; un partido sin cuotas de Pinnacle queda sin cierre", async () => {
    const bare = async (url: string) =>
      url.includes("/v4/sports/?")
        ? new Response(JSON.stringify([{ key: "soccer_epl" }]), { status: 200 })
        : new Response(JSON.stringify([event("Arsenal", "Chelsea", "2026-12-06T20:00:00Z", null)]), { status: 200 });
    const result = await readClosings(targets.slice(0, 1), "CLAVE", now, bare);
    assert.equal(result.remaining, null);
    assert.deepEqual(result.byMatch, {});
    assert.deepEqual(result.notFound, ["A"]);
  });

  it("sin partidos para leer no llama a la API", async () => {
    const before = calls.length;
    const result = await readClosings([], "CLAVE", now, fakeFetch);
    assert.equal(calls.length, before);
    assert.deepEqual(result.byMatch, {});
  });
});

describe("comprobar la clave sin gastar créditos", () => {
  it("con la lista de ligas responde bien y dice cuántas están activas", async () => {
    const ok = async () => new Response(JSON.stringify([{ key: "soccer_epl", active: true }, { key: "soccer_x", active: false }, { key: "soccer_y" }]), { status: 200 });
    assert.deepEqual(await checkKey("CLAVE", ok), { ok: true, active: 2 });
  });
  it("con clave mala dice el código, sin mostrar la clave", async () => {
    const bad = async () => new Response("{}", { status: 401 });
    assert.deepEqual(await checkKey("CLAVE", bad), { ok: false, error: "lista de ligas: HTTP 401" });
  });
});
