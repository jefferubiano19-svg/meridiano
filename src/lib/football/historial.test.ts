import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  cached,
  crossCountry,
  hasPair,
  historyOf,
  indexAgenda,
  levelBOf,
  levelFor,
  placeOf,
  ratingGamesOf,
  recentOf,
  sideOf,
  teamKeyFor,
  type AgendaRow,
  type LevelSources,
  type RawGame,
  type RawSide,
  type ReadsById,
  type TableRow,
} from "./historial";
import { fromLambdas, type RecentAnalysis } from "./recent-math";
import type { RatingsFile } from "./ratings";

const PL = "ENGLAND: Premier League";
const UCL = "EUROPE: Champions League";
const ms = (iso: string) => Date.parse(iso);
const sec = (iso: string) => Date.parse(iso) / 1000;
const row = (id: string, kickoff: string, comp: string, home: string, away: string, hg: number | null = null, ag: number | null = null): AgendaRow => [
  id,
  kickoff,
  comp,
  home,
  away,
  hg == null ? "programado" : "finalizado",
  hg,
  ag,
  null,
  null,
];
const read = (games: RawGame[]): RawSide => ({
  n: games.length,
  gf: games.reduce((s, g) => s + g[3], 0),
  ga: games.reduce((s, g) => s + g[4], 0),
  games,
});
const noTable = () => null;

describe("clave de equipo (país, rama y nombre)", () => {
  const places = indexAgenda(
    [
      row("1", "2026-11-01T15:00:00Z", PL, "Arsenal", "Chelsea"),
      row("2", "2026-11-01T15:00:00Z", "ITALY: Serie A", "Inter", "Milan"),
      row("3", "2026-11-01T15:00:00Z", "SPAIN: LaLiga", "Milan", "Betis"),
    ],
    {},
  ).places;

  it("país de la competición, nombre sin tildes, sin siglas jurídicas y sin país entre paréntesis", () => {
    assert.equal(teamKeyFor(places, "Arsenal FC", PL), "ENGLAND|m|arsenal");
    assert.equal(teamKeyFor(places, "Cúcuta (Col)", "COLOMBIA: Primera A"), "COLOMBIA|m|cucuta");
    assert.equal(teamKeyFor(places, "Real  Madrid CF", "SPAIN: LaLiga"), "SPAIN|m|real madrid");
    assert.equal(teamKeyFor(places, "FC", "SPAIN: LaLiga"), "SPAIN|m|fc");
  });

  it("el prefijo en español es el mismo país que en inglés", () => {
    assert.equal(teamKeyFor(places, "Arsenal", "INGLATERRA: Premier League"), "ENGLAND|m|arsenal");
    assert.equal(placeOf("ITALIA: Serie A"), "ITALY");
    assert.equal(placeOf("X: Liga"), "X");
  });

  it("exónimos: el nombre en español y en inglés dan la misma clave", () => {
    assert.equal(teamKeyFor(places, "Nápoles", "ITALY: Serie A"), "ITALY|m|napoli");
    assert.equal(teamKeyFor(places, "Club Brujas", "BELGIUM: Jupiler Pro League"), teamKeyFor(places, "Club Brugge KV", "BELGIUM: Jupiler Pro League"));
    assert.equal(teamKeyFor(places, "Colonia", "GERMANY: Bundesliga"), teamKeyFor(places, "FC Köln", "GERMANY: Bundesliga"));
    assert.equal(teamKeyFor(places, "Oporto", "PORTUGAL: Liga Portugal"), "PORTUGAL|m|porto");
  });

  it("rama: femenino (w), juvenil (y) o ambos, por la competición o el nombre", () => {
    assert.equal(teamKeyFor(places, "Arsenal", "ENGLAND: WSL"), "ENGLAND|w|arsenal");
    assert.equal(teamKeyFor(places, "Arsenal U21", PL), "ENGLAND|my|arsenal u21");
    assert.equal(teamKeyFor(places, "Arsenal Women", "ENGLAND: Sub-21"), "ENGLAND|wy|arsenal women");
  });

  it("en una competición de región el país sale de su liga (si es una sola) o del respaldo", () => {
    assert.equal(placeOf(UCL), "");
    assert.equal(placeOf("Amistoso"), "");
    assert.equal(teamKeyFor(places, "Inter", UCL), "ITALY|m|inter");
    assert.equal(teamKeyFor(places, "Milan", UCL), null);
    assert.equal(teamKeyFor(places, "Milan", UCL, "ITALY"), "ITALY|m|milan");
    assert.equal(teamKeyFor(places, "Nadie", UCL), null);
    assert.equal(teamKeyFor(places, "Nadie", UCL, "PERU"), "PERU|m|nadie");
  });
});

describe("partidos de los ratings globales (Nivel B)", () => {
  it("de la agenda entran los terminados con sede; de las fichas, los demás sin sede y sin repetir", () => {
    const rows = [
      row("a1", "2026-11-01T15:00:00Z", PL, "Arsenal", "Chelsea", 2, 1),
      row("a2", "2026-11-02T15:00:00Z", PL, "Arsenal", "Spurs"),
      row("a3", "nunca", PL, "Arsenal", "Leeds", 1, 0),
      row("a4", "2026-11-03T15:00:00Z", UCL, "Desconocido", "Arsenal", 0, 0),
      row("a5", "2026-11-09T15:00:00Z", PL, "Leeds", "Everton"),
    ];
    const byId: ReadsById = {
      a2: {
        h: read([
          [sec("2026-11-01T15:20:00Z"), PL, "Chelsea", 2, 1],
          [sec("2026-10-20T15:00:00Z"), "", "Fulham", 1, 1],
          [ms("2026-10-13T15:00:00Z"), UCL, "Inter", 0, 3],
          [sec("2026-10-08T15:00:00Z"), "ITALY: Serie A", "Milan", 2, 2],
          [null, PL, "Wolves", 4, 0],
          [sec("2026-10-06T15:00:00Z"), PL, null, 4, 0],
          [sec("2026-09-29T15:00:00Z"), PL, "Arsenal FC", 4, 0],
        ]),
        a: null,
      },
      a5: { h: read([[sec("2026-10-25T12:00:00Z"), PL, "Everton", 2, 2]]), a: read([[sec("2026-10-25T12:00:00Z"), PL, "Leeds", 2, 2]]) },
    };
    const games = ratingGamesOf(indexAgenda(rows, byId));
    assert.deepEqual(games, [
      { ts: ms("2026-11-01T15:00:00Z"), home: "ENGLAND|m|arsenal", away: "ENGLAND|m|chelsea", hg: 2, ag: 1, venue: 1, comp: PL },
      { ts: ms("2026-10-20T15:00:00Z"), home: "ENGLAND|m|arsenal", away: "ENGLAND|m|fulham", hg: 1, ag: 1, venue: 0, comp: "" },
      { ts: ms("2026-10-13T15:00:00Z"), home: "ENGLAND|m|arsenal", away: "ENGLAND|m|inter", hg: 0, ag: 3, venue: 0, comp: UCL },
      { ts: ms("2026-10-08T15:00:00Z"), home: "ENGLAND|m|arsenal", away: "ITALY|m|milan", hg: 2, ag: 2, venue: 0, comp: "ITALY: Serie A" },
      { ts: ms("2026-10-25T12:00:00Z"), home: "ENGLAND|m|everton", away: "ENGLAND|m|leeds", hg: 2, ag: 2, venue: 0, comp: PL },
    ]);
  });

  it("sin fichas leídas solo cuentan los resultados de la agenda", () => {
    const rows = [row("a1", "2026-11-01T15:00:00Z", PL, "Arsenal", "Chelsea", 2, 1)];
    assert.equal(ratingGamesOf(indexAgenda(rows, {})).length, 1);
    assert.equal(ratingGamesOf(indexAgenda(rows, { a1: { h: null, a: null } })).length, 1);
  });
});

describe("historial de un partido (Nivel C)", () => {
  const KICKOFF = "2026-11-10T20:00:00Z";
  const rows: AgendaRow[] = [
    row("m0", "2026-10-18T15:00:00Z", PL, "Arsenal", "Leeds", 3, 0),
    // El mismo partido que la última de la ficha, en la agenda una hora después: no se cuenta dos veces.
    row("m7", "2026-10-25T16:00:00Z", PL, "Arsenal", "Everton", 1, 1),
    // En juego, o con goles que no son número: no son resultados.
    ["m8", "2026-11-07T15:00:00Z", PL, "Arsenal", "Leeds", "en-juego", 1, 0, null, null],
    ["m9", "2026-11-08T15:00:00Z", PL, "Arsenal", "Leeds", "finalizado", "2" as unknown as number, 0, null, null],
    row("m1", "2026-11-01T15:00:00Z", PL, "Arsenal", "Spurs", 2, 0),
    row("m2", "2026-11-05T15:00:00Z", PL, "Wolves", "Arsenal", 1, 1),
    row("m5", "2026-11-06T15:00:00Z", PL, "Chelsea", "Everton", 0, 0),
    row("m6", "2026-11-10T19:30:00Z", PL, "Chelsea", "Fulham", 1, 0),
    row("m3", KICKOFF, PL, "Arsenal", "Chelsea"),
    row("m4", "2026-11-12T15:00:00Z", PL, "Arsenal", "Brighton", 5, 0),
    row("mx", "nunca", PL, "Arsenal", "Chelsea"),
  ];
  const arsenalRead = read([
    [sec("2026-10-25T15:00:00Z"), PL, "Everton", 1, 1],
    [sec("2026-10-18T15:00:00Z"), PL, "Leeds", 3, 0],
    [sec("2026-10-11T15:00:00Z"), PL, "Fulham", 0, 2],
  ]);
  const byId: ReadsById = {
    m1: { h: arsenalRead, a: null },
    m2: { h: null, a: { n: 0, gf: 0, ga: 0, games: [[sec("2026-11-04T15:00:00Z"), PL, "Nadie", 9, 9]] } },
    m4: { h: read([[sec("2026-11-11T15:00:00Z"), PL, "Spurs", 7, 0], [sec("2026-11-09T15:00:00Z"), PL, "Spurs", 7, 0], [sec("2026-11-08T15:00:00Z"), PL, "Spurs", 7, 0]]), a: null },
    m3: {
      h: null,
      a: read([
        [sec("2026-11-02T15:00:00Z"), PL, "Burnley", 2, 1],
        [sec("2026-11-12T15:00:00Z"), PL, "Spurs", 9, 9],
      ]),
    },
    mx: { h: read([[sec("2026-11-02T15:00:00Z"), PL, "Burnley", 2, 1]]), a: null },
    solo: { h: read([[null, PL, "Burnley", 2, 1]]), a: { n: 0, gf: 0, ga: 0, games: [] } },
  };
  const index = indexAgenda(rows, byId);
  const chelseaTable: TableRow = { gp: 4, gf: 8, ga: 4, readMs: ms("2026-11-03T00:00:00Z") };
  const table = (competition: string, team: string) => (competition === PL && team === "Chelsea" ? chelseaTable : null);

  it("la lectura de fichas más reciente antes del inicio, más los resultados de la agenda posteriores a ella", () => {
    const recent = recentOf(index, "m3", table);
    assert.deepEqual(recent?.home, {
      n: 5,
      gf: 7,
      ga: 4,
      games: [
        { ts: sec("2026-11-05T15:00:00Z"), competition: PL, opponent: "Wolves", goalsFor: 1, goalsAgainst: 1 },
        { ts: sec("2026-11-01T15:00:00Z"), competition: PL, opponent: "Spurs", goalsFor: 2, goalsAgainst: 0 },
        { ts: sec("2026-10-25T15:00:00Z"), competition: PL, opponent: "Everton", goalsFor: 1, goalsAgainst: 1 },
        { ts: sec("2026-10-18T15:00:00Z"), competition: PL, opponent: "Leeds", goalsFor: 3, goalsAgainst: 0 },
        { ts: sec("2026-10-11T15:00:00Z"), competition: PL, opponent: "Fulham", goalsFor: 0, goalsAgainst: 2 },
      ],
      fromTable: false,
    });
  });

  it("con menos de 3 partidos, la tabla leída antes del partido hace de base (un partido promedio por semana)", () => {
    const away = recentOf(index, "m3", table)?.away;
    const week = 7 * 24 * 3600;
    const readSec = sec("2026-11-03T00:00:00Z");
    assert.deepEqual(away, {
      n: 5,
      gf: 8,
      ga: 4,
      games: [
        { ts: sec("2026-11-06T15:00:00Z"), competition: PL, opponent: "Everton", goalsFor: 0, goalsAgainst: 0 },
        ...[0, 1, 2, 3].map((i) => ({ ts: readSec - i * week, competition: PL, opponent: null, goalsFor: 2, goalsAgainst: 1 })),
      ],
      fromTable: true,
    });
  });

  it("sin tabla útil (leída después, o con menos de 3 fechas) queda la lectura propia sin lo jugado después del inicio", () => {
    const own = byId.m3.a;
    const expected = { n: 1, gf: 2, ga: 1, games: [{ ts: sec("2026-11-02T15:00:00Z"), competition: PL, opponent: "Burnley", goalsFor: 2, goalsAgainst: 1 }], fromTable: false };
    const late = () => ({ ...chelseaTable, readMs: ms(KICKOFF) });
    const short = () => ({ ...chelseaTable, gp: 2 });
    assert.deepEqual(historyOf(index, "Chelsea", PL, ms(KICKOFF), own, late), expected);
    assert.deepEqual(historyOf(index, "Chelsea", PL, ms(KICKOFF), own, short), expected);
    assert.deepEqual(historyOf(index, "Chelsea", PL, ms(KICKOFF), own, noTable), expected);
  });

  it("una tabla de 3 fechas ya sirve de base", () => {
    const three = historyOf(index, "Chelsea", PL, ms(KICKOFF), byId.m3.a, () => ({ ...chelseaTable, gp: 3 }));
    assert.deepEqual([three?.n, three?.fromTable], [4, true]);
  });

  it("nunca entra un partido jugado después del inicio ni en la hora antes", () => {
    for (const kickoff of ["2026-10-30T00:00:00Z", "2026-11-05T15:59:00Z", "2026-11-05T16:00:01Z", KICKOFF, "2026-11-20T00:00:00Z"]) {
      for (const name of ["Arsenal", "Chelsea"]) {
        const side = historyOf(index, name, PL, ms(kickoff), null, table);
        for (const game of side?.games ?? []) assert.ok((game.ts as number) * 1000 < ms(kickoff), `${name} ${kickoff} ${game.ts}`);
      }
    }
    assert.equal(historyOf(index, "Arsenal", PL, ms("2026-11-05T15:59:00Z"), null, noTable)?.n, 4);
    assert.equal(historyOf(index, "Arsenal", PL, ms("2026-11-05T16:00:00Z"), null, noTable)?.n, 4);
    assert.equal(historyOf(index, "Arsenal", PL, ms("2026-11-05T16:00:01Z"), null, noTable)?.n, 5);
    assert.equal(historyOf(index, "Chelsea", PL, ms(KICKOFF), read([[sec(KICKOFF), PL, "Mismo", 9, 9]]), noTable), null);
  });

  it("si la lectura propia es más nueva que las anteriores, es la base", () => {
    const own = read([
      [sec("2026-11-09T15:00:00Z"), PL, "Spurs", 1, 0],
      [sec("2026-11-02T15:00:00Z"), PL, "Spurs", 1, 0],
      [sec("2026-10-26T15:00:00Z"), PL, "Spurs", 1, 0],
    ]);
    assert.deepEqual(historyOf(index, "Arsenal", PL, ms(KICKOFF), own, () => chelseaTable)?.games.map((g) => g.opponent), ["Spurs", "Spurs", "Spurs"]);
  });

  it("si la lectura propia llega hasta el mismo día que una anterior, queda la propia", () => {
    const twin = read([
      [sec("2026-10-25T15:00:00Z"), PL, "Otro", 4, 4],
      [sec("2026-10-20T15:00:00Z"), PL, "Otro", 4, 4],
      [sec("2026-10-15T15:00:00Z"), PL, "Otro", 4, 4],
    ]);
    assert.deepEqual(historyOf(index, "Arsenal", PL, ms(KICKOFF), twin, noTable)?.games.map((g) => g.opponent), ["Wolves", "Spurs", "Otro", "Otro", "Otro"]);
  });

  it("la ficha leída del mismo partido solo cuenta como lectura propia", () => {
    const same = indexAgenda([row("k", KICKOFF, PL, "Arsenal", "Chelsea")], { k: { h: arsenalRead, a: null } });
    assert.equal(historyOf(same, "Arsenal", PL, ms(KICKOFF), null, noTable), null);
    assert.equal(historyOf(same, "Arsenal", PL, ms(KICKOFF), arsenalRead, noTable)?.n, 3);
  });

  it("equipo sin historial: nulo; los partidos sin hora quedan al final", () => {
    assert.equal(historyOf(index, "Nadie", PL, ms(KICKOFF), null, noTable), null);
    assert.equal(historyOf(index, "Nadie", UCL, ms(KICKOFF), null, noTable), null);
    const own = read([[null, PL, "Burnley", 2, 1], [sec("2026-11-02T15:00:00Z"), PL, "Spurs", 0, 0]]);
    assert.deepEqual(historyOf(index, "Nadie", PL, ms(KICKOFF), own, noTable)?.games.map((g) => g.opponent), ["Spurs", "Burnley"]);
  });

  it("fuera de la agenda: la ficha leída tal cual; sin nada, indefinido", () => {
    assert.deepEqual(recentOf(index, "solo", table), {
      home: { n: 1, gf: 2, ga: 1, games: [{ ts: null, competition: PL, opponent: "Burnley", goalsFor: 2, goalsAgainst: 1 }] },
      away: null,
    });
    assert.equal(recentOf(index, "nadie", table), undefined);
  });

  it("partido de la agenda con inicio ilegible, o sin historial ni ficha: indefinido", () => {
    assert.equal(recentOf(index, "mx", table), undefined);
    const lonely = indexAgenda([row("z", KICKOFF, PL, "Uno", "Dos")], {});
    assert.equal(recentOf(lonely, "z", noTable), undefined);
    const withRead = indexAgenda([row("z", KICKOFF, PL, "Uno", "Dos")], { z: { h: null, a: null } });
    assert.deepEqual(recentOf(withRead, "z", noTable), { home: null, away: null });
    const oneSide = indexAgenda([row("y", "2026-11-01T15:00:00Z", PL, "Uno", "Tres", 1, 0), row("z", KICKOFF, PL, "Uno", "Dos"), row("w", KICKOFF, PL, "Dos", "Uno")], {});
    assert.deepEqual([recentOf(oneSide, "z", noTable)?.home?.n, recentOf(oneSide, "z", noTable)?.away], [1, null]);
    assert.deepEqual([recentOf(oneSide, "w", noTable)?.home, recentOf(oneSide, "w", noTable)?.away?.n], [null, 1]);
  });

  it("par de fichas leídas: los dos lados con al menos un partido", () => {
    assert.equal(hasPair(byId, "m3"), false);
    assert.equal(hasPair({ x: { h: arsenalRead, a: arsenalRead } }, "x"), true);
    assert.equal(hasPair({}, "no-esta"), false);
    assert.equal(hasPair({ x: { h: arsenalRead, a: { ...arsenalRead, n: 0 } } }, "x"), false);
    assert.equal(hasPair(byId, "nadie"), false);
    assert.equal(sideOf(null), null);
    assert.equal(sideOf({ ...arsenalRead, n: 0 }), null);
  });
});

describe("guardado de lo ya calculado", () => {
  it("devuelve lo guardado; guarda solo lo que existe", () => {
    const cache = new Map<string, { v: number }>();
    let calls = 0;
    const compute = () => {
      calls += 1;
      return calls === 1 ? undefined : { v: calls };
    };
    assert.equal(cached(cache, "k", compute), undefined);
    assert.deepEqual(cached(cache, "k", compute), { v: 2 });
    assert.deepEqual(cached(cache, "k", compute), { v: 2 });
    assert.equal(calls, 2);
  });
});

describe("nivel B y partidos entre países", () => {
  const index = indexAgenda(
    [
      row("1", "2026-11-01T15:00:00Z", PL, "Arsenal", "Chelsea"),
      row("2", "2026-11-01T15:00:00Z", "ITALY: Serie A", "Inter", "Milan"),
      row("3", "2026-11-01T15:00:00Z", PL, "Spurs", "Leeds"),
    ],
    {},
  );
  const file: RatingsFile = {
    asOf: "2026-11-20T00:00:00Z",
    mu: 0.25,
    home: 0.2,
    teams: { "ENGLAND|m|arsenal": [0.3, 0.1, 10], "ITALY|m|inter": [-0.2, -0.15, 8], "ENGLAND|m|chelsea": [0, 0, 4] },
    comps: { [UCL]: 0.1 },
  };
  const ucl = row("u", "2026-11-25T20:00:00Z", UCL, "Arsenal", "Inter");
  const kick = ms("2026-11-25T20:00:00Z");

  it("con ratings anteriores al partido: goles esperados de los ratings, nivel B", () => {
    const b = levelBOf(file, index.places, ucl, UCL, kick);
    const lh = Math.exp(0.25 + 0.1 + 0.2 + 0.3 + 0.15);
    const la = Math.exp(0.25 + 0.1 - 0.2 - 0.1);
    assert.deepEqual(b, { ...fromLambdas(lh, la), level: "B" });
  });

  it("sede neutral sin localía", () => {
    const b = levelBOf(file, index.places, ucl, `${UCL} (neutral)`, kick);
    assert.equal(b?.lambdaHome, fromLambdas(Math.exp(0.25 + 0.3 + 0.15), 1)?.lambdaHome);
  });

  it("sin ratings, ratings del día del partido o después, o un equipo sin rating: nada", () => {
    assert.equal(levelBOf(null, index.places, ucl, UCL, kick), null);
    assert.equal(levelBOf({ ...file, asOf: null }, index.places, ucl, UCL, kick), null);
    assert.equal(levelBOf({ ...file, asOf: "2026-11-25T20:00:00Z" }, index.places, ucl, UCL, kick), null);
    assert.equal(levelBOf({ ...file, teams: undefined } as unknown as RatingsFile, index.places, ucl, UCL, kick), null);
    assert.equal(levelBOf(file, index.places, row("u", "", PL, "Arsenal", "Spurs"), PL, kick), null);
  });

  it("entre clubes de países distintos (o de país desconocido) en una copa de región; nunca en una liga de país", () => {
    assert.equal(crossCountry(index.places, ucl, UCL), true);
    assert.equal(crossCountry(index.places, row("u", "", UCL, "Arsenal", "Chelsea"), UCL), false);
    assert.equal(crossCountry(index.places, row("u", "", UCL, "Arsenal", "Nadie"), UCL), true);
    assert.equal(crossCountry(index.places, row("u", "", UCL, "Nadie", "Arsenal"), UCL), true);
    assert.equal(crossCountry(index.places, ucl, PL), false);
  });
});

describe("cadena de niveles A → B → C", () => {
  const A = { lambdaHome: 1, level: "A" } as RecentAnalysis;
  const B = { lambdaHome: 2, level: "B" } as RecentAnalysis;
  const C = { lambdaHome: 3 } as RecentAnalysis;
  const side = { n: 5, gf: 7, ga: 4, games: [] };
  const match = row("m", "2026-11-10T20:00:00Z", PL, "Arsenal", "Chelsea");
  const calls: string[] = [];
  const sources = (over: Partial<LevelSources> = {}): LevelSources => ({
    match: (id) => (id === "m" ? match : undefined),
    crossCountry: () => false,
    levelA: (m, label, k) => (calls.push(`A ${label} ${k}`), null),
    levelB: (m, label, k) => (calls.push(`B ${label} ${k}`), null),
    recent: () => ({ home: side, away: side }),
    levelC: (h, a, k, competition) => (calls.push(`C ${competition} ${k}`), C),
    ...over,
  });
  const K = "2026-11-10T20:00:00Z";

  it("Nivel A si lo hay; si no, B; si no, C con el historial", () => {
    assert.equal(levelFor(sources({ levelA: () => A }), "m", K, ""), A);
    assert.equal(levelFor(sources({ levelB: () => B }), "m", K, ""), B);
    calls.length = 0;
    assert.deepEqual(levelFor(sources(), "m", K, ""), { lambdaHome: 3, level: "C" });
    assert.deepEqual(calls, [`A ${PL} ${ms(K)}`, `B ${PL} ${ms(K)}`, `C  ${ms(K)}`]);
  });

  it("la competición que se pasa manda sobre la de la agenda para A y B; C recibe la que se pasa", () => {
    calls.length = 0;
    levelFor(sources(), "m", K, "Otra (neutral)");
    assert.deepEqual(calls, [`A Otra (neutral) ${ms(K)}`, `B Otra (neutral) ${ms(K)}`, `C Otra (neutral) ${ms(K)}`]);
  });

  it("fuera de la agenda va directo al Nivel C", () => {
    calls.length = 0;
    assert.deepEqual(levelFor(sources(), "otro", K, PL), { lambdaHome: 3, level: "C" });
    assert.deepEqual(calls, [`C ${PL} ${ms(K)}`]);
  });

  it("nada para fútbol sala y parecidos, inicio ilegible, clubes de países distintos o sin historial de algún lado", () => {
    assert.equal(levelFor(sources({ levelA: () => A }), "m", K, "Kings League"), null);
    assert.equal(levelFor(sources({ levelA: () => A }), "m", "nunca", ""), null);
    assert.equal(levelFor(sources({ levelA: () => A, crossCountry: () => true }), "m", K, ""), null);
    assert.equal(levelFor(sources({ recent: () => ({ home: side, away: null }) }), "m", K, ""), null);
    assert.equal(levelFor(sources({ recent: () => ({ home: null, away: side }) }), "m", K, ""), null);
    assert.equal(levelFor(sources({ recent: () => undefined }), "m", K, ""), null);
    assert.equal(levelFor(sources({ levelC: () => null }), "m", K, ""), null);
  });
});
