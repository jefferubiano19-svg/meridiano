import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectedGoals, leagueHomeFactor, seasonGoals, thinSample, xgRates, type GoalsInput, type Prematch } from "./fixture-goals";
import type { Team } from "./types";

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} no es ${expected}`);

function team(overrides: Partial<Team> = {}): Team {
  return {
    id: "t",
    name: "Equipo",
    short: "EQU",
    leagueId: "epl",
    gp: 10,
    w: 4,
    d: 3,
    l: 3,
    gf: 14,
    ga: 12,
    pts: 15,
    form: "",
    table: "",
    source: "",
    home: { gp: 5, gf: 8, ga: 5 },
    away: { gp: 5, gf: 6, ga: 7 },
    xg: null,
    xga: null,
    xgPlayed: null,
    corners: null,
    cornersPlayed: null,
    statsSource: null,
    elo: null,
    eloSource: null,
    ...overrides,
  };
}

/** Liga de dos equipos: 1,4 goles por partido y 1,54 de local (ventaja 1,10). */
const POOL = [
  team({ gp: 20, gf: 28, home: { gp: 10, gf: 15.4, ga: 12 } }),
  team({ gp: 20, gf: 28, home: { gp: 10, gf: 15.4, ga: 12 } }),
];

function input(overrides: Partial<GoalsInput> = {}): GoalsInput {
  return {
    home: team({ name: "Local" }),
    away: team({ name: "Visita" }),
    pool: POOL,
    avg: 1.4,
    xg: null,
    seasonUsable: true,
    neutral: false,
    thin: false,
    ctx: undefined,
    eloTilt: false,
    levelA: null,
    implied: null,
    nation: null,
    ...overrides,
  };
}

function ctx(overrides: Partial<Prematch> = {}): Prematch {
  return {
    homeRest: null,
    awayRest: null,
    homeFor: null,
    homeAgainst: null,
    homeN: 0,
    awayFor: null,
    awayAgainst: null,
    awayN: 0,
    lineupHome: false,
    lineupAway: false,
    h2hN: 0,
    h2hHomeGf: 0,
    h2hAwayGf: 0,
    ...overrides,
  };
}

const keys = (goals: { adjustments: { key: string }[] }) => goals.adjustments.map((item) => item.key);
const XG = { homeXg: 1.8, homeXga: 1.4, awayXg: 1.0, awayXga: 1.2, homePlayed: 10, awayPlayed: 10 };
const XG_TEAMS = { home: team({ name: "Local", xgPlayed: 10 }), away: team({ name: "Visita", xgPlayed: 10 }) };

describe("ventaja de local de la liga", () => {
  it("es goles de local por partido sobre goles por partido", () => {
    near(leagueHomeFactor(POOL), 1.1);
  });
  it("queda entre 0,90 y 1,15", () => {
    const strong = [team({ gp: 20, gf: 20, home: { gp: 10, gf: 20, ga: 0 } }), team({ gp: 20, gf: 20, home: { gp: 10, gf: 20, ga: 0 } })];
    const weak = [team({ gp: 20, gf: 20, home: { gp: 10, gf: 2, ga: 0 } }), team({ gp: 20, gf: 20, home: { gp: 10, gf: 2, ga: 0 } })];
    near(leagueHomeFactor(strong), 1.15);
    near(leagueHomeFactor(weak), 0.9);
  });
  it("es 1 con menos de 20 partidos de local, menos de 40 partidos o sin goles", () => {
    assert.equal(leagueHomeFactor([team({ gp: 20, gf: 28, home: { gp: 19, gf: 30, ga: 0 } }), team({ gp: 20, gf: 28, home: { gp: 0, gf: 0, ga: 0 } })]), 1);
    assert.equal(leagueHomeFactor([team({ gp: 39, gf: 28, home: { gp: 20, gf: 40, ga: 0 } })]), 1);
    assert.equal(leagueHomeFactor([team({ gp: 40, gf: 0, home: { gp: 20, gf: 0, ga: 0 } })]), 1);
    near(leagueHomeFactor([team({ gp: 40, gf: 40, home: { gp: 20, gf: 22, ga: 0 } })]), 1.1);
    // Un solo gol en la liga ya cuenta (y la ventaja queda en el tope).
    assert.equal(leagueHomeFactor([team({ gp: 40, gf: 1, home: { gp: 20, gf: 1, ga: 0 } })]), 1.15);
  });
});

describe("xG de temporada por partido", () => {
  it("divide el xG a favor y en contra por los partidos con xG de cada uno", () => {
    const home = team({ xg: 18, xga: 14, xgPlayed: 10 });
    const away = team({ xg: 8, xga: 9.6, xgPlayed: 8 });
    assert.deepEqual(xgRates(home, away), { homeXg: 1.8, homeXga: 1.4, awayXg: 1, awayXga: 1.2, homePlayed: 10, awayPlayed: 8 });
  });
  it("es null si a cualquiera de los dos le falta un dato o no tiene partidos con xG", () => {
    const full = { xg: 10, xga: 10, xgPlayed: 10 };
    const cases: Partial<Team>[] = [{ xg: null }, { xga: null }, { xgPlayed: null }, { xgPlayed: 0 }];
    for (const missing of cases) {
      assert.equal(xgRates(team({ ...full, ...missing }), team(full)), null, JSON.stringify(missing));
      assert.equal(xgRates(team(full), team({ ...full, ...missing })), null, JSON.stringify(missing));
    }
    assert.deepEqual(xgRates(team({ ...full, xg: 0, xga: 0 }), team(full))?.homeXg, 0);
  });
});

describe("muestra corta", () => {
  it("es menos de seis partidos de alguno, sin xG", () => {
    assert.equal(thinSample(team({ gp: 5 }), team({ gp: 20 }), null), true);
    assert.equal(thinSample(team({ gp: 20 }), team({ gp: 5 }), null), true);
    assert.equal(thinSample(team({ gp: 6 }), team({ gp: 6 }), null), false);
    assert.equal(thinSample(team({ gp: 5 }), team({ gp: 5 }), XG), false);
  });
});

describe("base de temporada", () => {
  it("si la tabla puede incluir el partido, los dos parten de la media de la liga (Nivel C)", () => {
    const goals = seasonGoals(input({ seasonUsable: false, xg: XG, ...XG_TEAMS }));
    assert.equal(goals.lambdaHome, 1.4);
    assert.equal(goals.lambdaAway, 1.4);
    assert.equal(goals.level, "C");
    assert.equal(goals.rho, -0.08);
    assert.deepEqual(keys(goals), ["bajas", "tecnico", "rotacion", "fuga"]);
  });
  it("con menos de seis partidos y sin xG también parte de la media (Nivel C)", () => {
    const goals = seasonGoals(input({ thin: true }));
    assert.equal(goals.lambdaHome, 1.4);
    assert.equal(goals.lambdaAway, 1.4);
    assert.equal(goals.level, "C");
    assert.deepEqual(keys(goals), ["bajas", "tecnico", "rotacion", "muestra"]);
  });
  it("con xG contrae cada tasa hacia la media con 6 partidos y aplica la ventaja de local de la liga", () => {
    const goals = seasonGoals(input({ xg: XG, ...XG_TEAMS }));
    // (1,65 + 1,275) / 2 × 1,1 y (1,15 + 1,4) / 2 ÷ 1,1
    near(goals.lambdaHome, 1.4625 * 1.1);
    near(goals.lambdaAway, 1.275 * (1 / 1.1));
    assert.equal(goals.level, "B");
    const local = goals.adjustments[3];
    assert.equal(local.key, "local");
    assert.equal(local.value, 0.1);
    assert.match(local.note, /Ventaja de local de la liga 1\.10/);
  });
  it("con xG en sede neutral no aplica ventaja de local", () => {
    const goals = seasonGoals(input({ xg: XG, neutral: true, ...XG_TEAMS }));
    near(goals.lambdaHome, 1.4625);
    near(goals.lambdaAway, 1.275);
    assert.deepEqual(keys(goals), ["bajas", "tecnico", "rotacion"]);
  });
  it("sin xG usa el corte local/visita con 6+ partidos y la temporada si tiene menos", () => {
    const home = team({ gp: 10, gf: 12, ga: 9, home: { gp: 6, gf: 12, ga: 3 } });
    const away = team({ gp: 10, gf: 9, ga: 16, away: { gp: 4, gf: 2, ga: 10 } });
    const goals = seasonGoals(input({ home, away }));
    const homeFor = (12 + 6 * 1.4) / 12; // corte de local: 2 por partido en 6
    const homeAgainst = (3 + 6 * 1.4) / 12;
    const awayFor = (9 + 6 * 1.4) / 16; // la visita tiene 4 de visita: temporada, 0,9 en 10
    const awayAgainst = (16 + 6 * 1.4) / 16;
    near(goals.lambdaHome, (homeFor * awayAgainst) / 1.4);
    near(goals.lambdaAway, (awayFor * homeAgainst) / 1.4);
    assert.equal(goals.adjustments[3].key, "local");
    assert.equal(goals.adjustments[3].value, 0);
  });
  it("sin partidos de temporada la tasa es la media; con media 0 no se divide", () => {
    const empty = team({ gp: 0, gf: 0, ga: 0, home: { gp: 0, gf: 0, ga: 0 }, away: { gp: 0, gf: 0, ga: 0 } });
    const goals = seasonGoals(input({ home: empty, away: empty }));
    near(goals.lambdaHome, 1.4);
    const one = team({ gp: 1, gf: 3, ga: 0, home: { gp: 1, gf: 3, ga: 0 }, away: { gp: 0, gf: 0, ga: 0 } });
    const single = seasonGoals(input({ home: one, away: empty }));
    near(single.lambdaHome, ((3 + 6 * 1.4) / 7) * 1.4 / 1.4); // un partido: se contrae con peso 6, no se descarta
    near(single.lambdaAway, (1.4 * ((0 + 6 * 1.4) / 7)) / 1.4);
    const low = seasonGoals(input({ home: empty, away: empty, avg: 0.8 }));
    near(low.lambdaHome, (0.8 * 0.8) / 0.8);
    const lowSplit = seasonGoals(input({ avg: 0.8 }));
    // Corte de local y de visita con 5 partidos: se usa la temporada (14 a favor y 12 en contra en 10).
    near(lowSplit.lambdaHome, (((14 + 6 * 0.8) / 16) * ((12 + 6 * 0.8) / 16)) / 0.8);
    near(lowSplit.lambdaAway, (((14 + 6 * 0.8) / 16) * ((12 + 6 * 0.8) / 16)) / 0.8);
    const zero = seasonGoals(input({ home: empty, away: empty, avg: 0 }));
    assert.equal(zero.lambdaHome, 0);
    assert.equal(zero.lambdaAway, 0);
  });
});

describe("goles esperados de la ficha", () => {
  it("sede neutral deja la nota de sede", () => {
    const sede = expectedGoals(input({ neutral: true })).adjustments.find((item) => item.key === "sede");
    assert.deepEqual(sede, { key: "sede", value: 0, note: "Sede neutral: ventaja de local en cero." });
    assert.ok(!keys(expectedGoals(input())).includes("sede"));
  });
  it("con goles previos (4+ por lado) mezcla mitad temporada y mitad goles previos", () => {
    const base = expectedGoals(input({ seasonUsable: false })).lambdaHome; // 1,4
    const recent = ctx({ homeFor: 2.2, homeAgainst: 0.6, homeN: 8, awayFor: 1.0, awayAgainst: 1.8, awayN: 8 });
    const goals = expectedGoals(input({ thin: true, ctx: recent }));
    const decayHome = ((8 * 2.2 + 8 * 1.4) / 16 + (8 * 1.8 + 8 * 1.4) / 16) / 2;
    near(goals.lambdaHome, decayHome);
    assert.equal(goals.adjustments.at(-1)?.value, 1);
    const mixed = expectedGoals(input({ seasonUsable: true, ctx: recent }));
    const season = expectedGoals(input()).lambdaHome;
    near(mixed.lambdaHome, (season + decayHome) / 2);
    assert.equal(mixed.adjustments.at(-1)?.key, "decaimiento");
    assert.equal(mixed.adjustments.at(-1)?.value, 0.5);
    assert.equal(base, 1.4);
  });
  it("los goles previos no entran con menos de 4 partidos de un lado o sin un dato", () => {
    const short = ctx({ homeFor: 2.2, homeAgainst: 0.6, homeN: 3, awayFor: 1.0, awayAgainst: 1.8, awayN: 8 });
    const missing = ctx({ homeFor: 2.2, homeAgainst: null, homeN: 8, awayFor: 1.0, awayAgainst: 1.8, awayN: 8 });
    for (const recent of [short, missing, ctx({ homeFor: 1, homeAgainst: 1, homeN: 8, awayFor: null, awayAgainst: 1, awayN: 8 })]) {
      assert.ok(!keys(expectedGoals(input({ ctx: recent }))).includes("decaimiento"));
    }
    const away = ctx({ homeFor: 1, homeAgainst: 1, homeN: 8, awayFor: 1, awayAgainst: null, awayN: 8 });
    assert.ok(!keys(expectedGoals(input({ ctx: away }))).includes("decaimiento"));
    const awayShort = ctx({ homeFor: 1, homeAgainst: 1, homeN: 8, awayFor: 1, awayAgainst: 1, awayN: 3 });
    assert.ok(!keys(expectedGoals(input({ ctx: awayShort }))).includes("decaimiento"));
    const homeFor = ctx({ homeFor: null, homeAgainst: 1, homeN: 8, awayFor: 1, awayAgainst: 1, awayN: 8 });
    assert.ok(!keys(expectedGoals(input({ ctx: homeFor }))).includes("decaimiento"));
    const fourEach = ctx({ homeFor: 1, homeAgainst: 1, homeN: 4, awayFor: 1, awayAgainst: 1, awayN: 4 });
    assert.ok(keys(expectedGoals(input({ ctx: fourEach }))).includes("decaimiento"));
  });
  it("menos de 4 días de descanso quita 3 % a los goles de ese lado", () => {
    const rested = expectedGoals(input({ seasonUsable: false }));
    const tired = expectedGoals(input({ seasonUsable: false, ctx: ctx({ homeRest: 3.5, awayRest: 2 }) }));
    near(tired.lambdaHome, rested.lambdaHome * 0.97);
    near(tired.lambdaAway, rested.lambdaAway * 0.97);
    const notes = tired.adjustments.slice(-2);
    assert.deepEqual(notes.map((item) => [item.key, item.value]), [["descanso-local", -0.03], ["descanso-visita", -0.03]]);
    assert.equal(notes[0].note, "Descanso local de 3.5 días. Ajuste acotado de −3%.");
    assert.equal(notes[1].note, "Descanso visitante de 2.0 días. Ajuste acotado de −3%.");
    const four = expectedGoals(input({ seasonUsable: false, ctx: ctx({ homeRest: 4, awayRest: 4 }) }));
    assert.equal(four.lambdaHome, 1.4);
    assert.equal(four.lambdaAway, 1.4);
  });
  it("en copa o selecciones el Elo inclina los goles, con tope de ±15 %", () => {
    const elo = { home: team({ elo: 1900 }), away: team({ elo: 1700 }) };
    const tilted = expectedGoals(input({ seasonUsable: false, eloTilt: true, ...elo }));
    near(tilted.lambdaHome, 1.4 * 1.04);
    near(tilted.lambdaAway, 1.4 / 1.04);
    assert.equal(tilted.adjustments.at(-1)?.value, 0.04);
    const huge = expectedGoals(input({ seasonUsable: false, eloTilt: true, home: team({ elo: 2900 }), away: team({ elo: 1000 }) }));
    near(huge.lambdaHome, 1.4 * 1.15);
    near(huge.lambdaAway, 1.4 / 1.15);
    assert.equal(huge.adjustments.at(-1)?.value, 0.15);
    const low = expectedGoals(input({ seasonUsable: false, eloTilt: true, home: team({ elo: 1000 }), away: team({ elo: 2900 }) }));
    // El local queda en −15 %; la visita sube con 1 / 0,85, que el tope deja en +15 %.
    near(low.lambdaHome, 1.4 * 0.85);
    near(low.lambdaAway, 1.4 * 1.15);
    assert.ok(!keys(expectedGoals(input({ seasonUsable: false, ...elo }))).includes("fuerza-relativa"));
    assert.ok(!keys(expectedGoals(input({ seasonUsable: false, eloTilt: true, home: team({ elo: 1900 }) }))).includes("fuerza-relativa"));
    assert.ok(!keys(expectedGoals(input({ seasonUsable: false, eloTilt: true, away: team({ elo: 1900 }) }))).includes("fuerza-relativa"));
  });
  it("tres o más enfrentamientos previos pesan 15 %", () => {
    const h2h = ctx({ h2hN: 3, h2hHomeGf: 9, h2hAwayGf: 6 });
    const goals = expectedGoals(input({ seasonUsable: false, ctx: h2h }));
    const h2hHome = (3 * 3 + 8 * 1.4) / 11;
    const h2hAway = (3 * 2 + 8 * 1.4) / 11;
    near(goals.lambdaHome, 1.4 * 0.85 + h2hHome * 0.15);
    near(goals.lambdaAway, 1.4 * 0.85 + h2hAway * 0.15);
    assert.equal(goals.adjustments.at(-1)?.note, "3 enfrentamientos de los tres años previos. Peso 15%, no más.");
    assert.ok(!keys(expectedGoals(input({ ctx: ctx({ h2hN: 2, h2hHomeGf: 9 }) }))).includes("h2h"));
  });
  it("los goles esperados quedan entre 0,20 y 4,00", () => {
    const wild = expectedGoals(input({ avg: 9, seasonUsable: false }));
    assert.equal(wild.lambdaHome, 4);
    assert.equal(wild.lambdaAway, 4);
    const tiny = expectedGoals(input({ avg: 0.01, seasonUsable: false }));
    assert.equal(tiny.lambdaHome, 0.2);
    assert.equal(tiny.lambdaAway, 0.2);
  });
  it("el Nivel A reemplaza los goles, usa su rho, aplica descanso y la mitad de la fuerza de cierres", () => {
    const levelA = { lambdaHome: 1.9, lambdaAway: 0.7, rho: -0.11 };
    const plain = expectedGoals(input({ levelA, ctx: ctx({ h2hN: 5, h2hHomeGf: 10 }) }));
    assert.equal(plain.level, "A");
    assert.equal(plain.rho, -0.11);
    assert.equal(plain.lambdaHome, 1.9);
    assert.equal(plain.lambdaAway, 0.7);
    assert.ok(!keys(plain).includes("h2h"), "con Nivel A no entra el h2h");
    assert.equal(plain.adjustments.at(-1)?.note, "Nivel A: Dixon-Coles de football-data.co.uk, ajustado solo con partidos anteriores al 4 oct 2026. Rho -0.110.");
    const full = expectedGoals(input({ levelA, implied: { home: 1.5, away: 1.1 }, ctx: ctx({ homeRest: 2, awayRest: 3 }) }));
    near(full.lambdaHome, 1.9 * 0.97 * 0.5 + 1.5 * 0.5);
    near(full.lambdaAway, 0.7 * 0.97 * 0.5 + 1.1 * 0.5);
    assert.deepEqual(keys(full).slice(-4), ["nivel-a", "descanso-local", "descanso-visita", "fuerza-cierre"]);
    assert.equal(full.adjustments.at(-3)?.note, "Descanso local de 2.0 días, aplicado sobre el Nivel A. Ajuste −3%.");
    assert.equal(full.adjustments.at(-2)?.note, "Descanso visitante de 3.0 días, aplicado sobre el Nivel A. Ajuste −3%.");
  });
  it("las selecciones de la agenda usan el Elo: reemplaza todo y queda en Nivel B con rho −0,08", () => {
    const nation = { lambdaHome: 2.1, lambdaAway: 0.6, eloHome: 2000, eloAway: 1650, fit: "amistosos", n: 812 };
    const goals = expectedGoals(input({ thin: true, levelA: { lambdaHome: 1, lambdaAway: 1, rho: -0.2 }, nation }));
    assert.equal(goals.lambdaHome, 2.1);
    assert.equal(goals.lambdaAway, 0.6);
    assert.equal(goals.level, "B");
    assert.equal(goals.rho, -0.08);
    const last = goals.adjustments.at(-1);
    assert.equal(last?.value, 350);
    assert.equal(
      last?.note,
      "Sección 5.4: Elo de eloratings.net 2000 contra 1650. Sustituye la tabla de liga. Regresión de amistosos, 812 partidos anteriores al 5 oct 2026.",
    );
  });
  it("cada ficha tiene su propia lista de ajustes (cambiar una no cambia otra)", () => {
    const first = expectedGoals(input({ seasonUsable: false }));
    const second = expectedGoals(input({ seasonUsable: false }));
    first.adjustments[0].note = "cambiada";
    first.adjustments[3].note = "cambiada";
    assert.equal(second.adjustments[0].note, "Sin bajas confirmadas en este corte. Ajuste 0.");
    assert.equal(second.adjustments[3].key, "fuga");
    assert.notEqual(second.adjustments[3].note, "cambiada");
  });
  it("los ajustes salen en el orden en que se aplican", () => {
    const goals = expectedGoals(
      input({
        neutral: true,
        eloTilt: true,
        home: team({ elo: 1800 }),
        away: team({ elo: 1700 }),
        ctx: ctx({ homeFor: 1, homeAgainst: 1, homeN: 5, awayFor: 1, awayAgainst: 1, awayN: 5, homeRest: 1, awayRest: 1, h2hN: 4, h2hHomeGf: 4, h2hAwayGf: 4 }),
      }),
    );
    assert.deepEqual(keys(goals), [
      "bajas",
      "tecnico",
      "rotacion",
      "local",
      "sede",
      "decaimiento",
      "descanso-local",
      "descanso-visita",
      "fuerza-relativa",
      "h2h",
    ]);
  });
});
