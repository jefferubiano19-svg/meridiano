import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { RATING_PARAMS, fitRatings, groupOf, ratingLambdas, type RatingGame, type RatingParams, type RatingsFile } from "./ratings";

const DAY = 86_400_000;
const NOW = Date.parse("2026-11-20T12:00:00Z");
const game = (days: number, home: string, away: string, hg: number, ag: number, venue: 0 | 1 = 1, comp = "ENGLAND: Premier League"): RatingGame => ({
  ts: NOW - days * DAY,
  home,
  away,
  hg,
  ag,
  venue,
  comp,
});
const near = (actual: number, expected: number, tol: number, what = "") => assert.ok(Math.abs(actual - expected) < tol, `${what} ${actual} no es ${expected} (±${tol})`);

/** Una liga chica con resultados variados, dos competiciones y partidos con y sin sede. */
const TEAMS = ["ITALY|m|inter", "ITALY|m|milan", "ITALY|m|roma", "SPAIN|m|betis", "SPAIN|m|getafe", "SPAIN|m|elche"];
const LEAGUE: RatingGame[] = [];
TEAMS.forEach((home, i) =>
  TEAMS.forEach((away, j) => {
    if (i === j) return;
    const k = i * 6 + j;
    const comp = k % 3 === 0 ? "EUROPE: Champions League" : "ENGLAND: Premier League";
    LEAGUE.push(game(3 + ((k * 7) % 200), home, away, (k * 5 + i) % 4, (k * 3 + j) % 3, k % 4 === 0 ? 0 : 1, comp));
    LEAGUE.push(game(1 + ((k * 11) % 90), away, home, (k + j) % 3, (k * 2 + i) % 4, 1, comp));
  }),
);

/**
 * Condiciones de primer orden del ajuste: en la solución, la derivada de la verosimilitud de Poisson penalizada es 0
 * para cada ataque, defensa, nivel de competición, fuerza de país, μ y localía. Se calcula con los valores publicados
 * (redondeados a 4 decimales), por eso la tolerancia.
 */
function gradients(file: RatingsFile, games: RatingGame[], params: RatingParams) {
  const own = (key: string, i: 0 | 1) => file.teams[key][i] - (file.groups?.[groupOf(key)]?.[i] ?? 0);
  const grad = { att: new Map<string, number>(), def: new Map<string, number>(), comp: new Map<string, number>(), gAtt: new Map<string, number>(), gDef: new Map<string, number>(), mu: 0, home: 0 };
  const add = (map: Map<string, number>, key: string, value: number) => map.set(key, (map.get(key) ?? 0) + value);
  for (const g of games) {
    const w = Math.exp((-Math.log(2) / params.halfLifeDays) * ((NOW - g.ts) / DAY));
    const vh = g.venue ? 1 : params.unknownVenue;
    const va = g.venue ? 0 : params.unknownVenue;
    const base = file.mu + file.comps[g.comp];
    const lh = Math.exp(base + file.home * vh + file.teams[g.home][0] - file.teams[g.away][1]);
    const la = Math.exp(base + file.home * va + file.teams[g.away][0] - file.teams[g.home][1]);
    const rh = w * (lh - g.hg);
    const ra = w * (la - g.ag);
    add(grad.att, g.home, rh);
    add(grad.att, g.away, ra);
    add(grad.def, g.away, -rh);
    add(grad.def, g.home, -ra);
    add(grad.gAtt, groupOf(g.home), rh);
    add(grad.gAtt, groupOf(g.away), ra);
    add(grad.gDef, groupOf(g.away), -rh);
    add(grad.gDef, groupOf(g.home), -ra);
    add(grad.comp, g.comp, rh + ra);
    grad.mu += rh + ra;
    grad.home += rh * vh + ra * va;
  }
  for (const key of Object.keys(file.teams)) {
    add(grad.att, key, params.ridgeTeam * own(key, 0));
    add(grad.def, key, params.ridgeTeam * own(key, 1));
  }
  for (const [key, value] of Object.entries(file.comps)) add(grad.comp, key, params.ridgeComp * value);
  for (const [key, [a, d]] of Object.entries(file.groups ?? {})) {
    add(grad.gAtt, key, params.ridgeGroup * a);
    add(grad.gDef, key, params.ridgeGroup * d);
  }
  return grad;
}

function assertStationary(file: RatingsFile, games: RatingGame[], params: RatingParams, withGroups: boolean) {
  const grad = gradients(file, games, params);
  const maps = withGroups ? [grad.att, grad.def, grad.comp, grad.gAtt, grad.gDef] : [grad.att, grad.def, grad.comp];
  for (const map of maps) for (const [key, value] of map) near(value, 0, 0.01, key);
  near(grad.mu, 0, 0.01);
  near(grad.home, 0, 0.01);
}

describe("ratings globales (Nivel B): ajuste", () => {
  it("sin partidos: valores de partida, sin equipos y fecha del corte", () => {
    const file = fitRatings([], NOW);
    assert.deepEqual(file, {
      asOf: "2026-11-20T12:00:00.000Z",
      params: RATING_PARAMS,
      mu: 0.2624,
      home: 0.2,
      teams: {},
      comps: {},
      groups: {},
      games: 0,
    });
  });

  it("solo entran partidos anteriores al corte y de las últimas 4 vidas medias (480 días)", () => {
    const window = 4 * 120;
    const file = fitRatings(
      [
        game(0, "A|m|hoy", "B|m|hoy", 1, 0),
        game(-1, "A|m|futuro", "B|m|futuro", 1, 0),
        game(1 / DAY, "A|m|recien", "B|m|recien", 1, 0),
        game(window, "A|m|borde", "B|m|borde", 1, 0),
        game(window + 1 / DAY, "A|m|viejo", "B|m|viejo", 1, 0),
      ],
      NOW,
    );
    assert.equal(file.games, 2);
    assert.deepEqual(Object.keys(file.teams), ["A|m|recien", "B|m|recien", "A|m|borde", "B|m|borde"]);
  });

  it("cada partido pesa la mitad cada 120 días; la tercera columna es el peso jugado a un decimal", () => {
    const file = fitRatings([game(0.001, "X|m|a", "X|m|b", 1, 1), game(120, "X|m|a", "X|m|c", 2, 0), game(240, "X|m|c", "X|m|b", 0, 0)], NOW);
    assert.equal(file.teams["X|m|a"][2], 1.5);
    assert.equal(file.teams["X|m|b"][2], 1.2);
    assert.equal(file.teams["X|m|c"][2], 0.8);
  });

  it("deja la verosimilitud penalizada en su máximo: ataques, defensas, competiciones, μ y localía", () => {
    const file = fitRatings(LEAGUE, NOW);
    assert.equal(file.games, LEAGUE.length);
    assert.deepEqual(Object.keys(file.comps), ["ENGLAND: Premier League", "EUROPE: Champions League"]);
    assertStationary(file, LEAGUE, RATING_PARAMS, false);
    assert.deepEqual(file.groups, { "ITALY|m": [0, 0], "SPAIN|m": [0, 0] });
  });

  it("con nivel de país (ridgeGroup > 0) también ajusta la fuerza común de cada país", () => {
    // El primer partido es entre países, y la penalización de país es chica (1).
    const games = [game(2, "SPAIN|m|betis", "ITALY|m|inter", 1, 3), ...LEAGUE];
    const params = { ...RATING_PARAMS, ridgeGroup: 1, sweeps: 400 };
    const file = fitRatings(games, NOW, params);
    assertStationary(file, games, params, true);
    assert.ok(file.groups && Math.abs(file.groups["ITALY|m"][0]) > 0.001);
  });

  it("corrige por el rival: ganarle al fuerte vale más que ganarle al débil por lo mismo", () => {
    const games = [
      game(5, "L|m|fuerte", "L|m|debil", 3, 0),
      game(10, "L|m|debil", "L|m|fuerte", 0, 2),
      game(15, "L|m|fuerte", "L|m|debil", 4, 1),
      game(20, "L|m|a", "L|m|fuerte", 1, 0),
      game(25, "L|m|b", "L|m|debil", 1, 0),
    ];
    const file = fitRatings(games, NOW);
    assert.ok(file.teams["L|m|fuerte"][0] > file.teams["L|m|debil"][0]);
    assert.ok(file.teams["L|m|a"][0] > file.teams["L|m|b"][0]);
    assert.ok(file.home > 0);
  });

  it("más goles en una competición suben su nivel; más penalización acerca los ratings a 0", () => {
    const games = [
      game(5, "L|m|a", "L|m|b", 4, 3, 1, "goleadora"),
      game(9, "L|m|b", "L|m|a", 3, 3, 1, "goleadora"),
      game(6, "L|m|a", "L|m|b", 0, 1, 1, "cerrada"),
      game(8, "L|m|b", "L|m|a", 0, 0, 1, "cerrada"),
      game(7, "L|m|a", "L|m|c", 3, 0, 1, "cerrada"),
    ];
    const file = fitRatings(games, NOW);
    assert.ok(file.comps.goleadora > 0 && file.comps.cerrada < 0);
    const stiff = fitRatings(games, NOW, { ...RATING_PARAMS, ridgeTeam: 100, ridgeComp: 100 });
    assert.ok(Math.abs(stiff.teams["L|m|a"][0]) < Math.abs(file.teams["L|m|a"][0]));
    assert.ok(Math.abs(stiff.comps.goleadora) < Math.abs(file.comps.goleadora));
  });

  it("sin pasadas devuelve los valores de partida con los partidos contados", () => {
    const file = fitRatings(LEAGUE.slice(0, 4), NOW, { ...RATING_PARAMS, sweeps: 0 });
    assert.equal(file.mu, 0.2624);
    assert.equal(file.home, 0.2);
    for (const [att, def] of Object.values(file.teams)) assert.deepEqual([att, def], [0, 0]);
    assert.deepEqual(file.comps, { "ENGLAND: Premier League": 0 });
  });

  /** Una pasada a mano para un solo partido: un paso de Newton por bloque desde la partida (μ = ln 1,3, localía 0,2). */
  function oneSweep(hg: number, ag: number, venue: 0 | 1, days: number) {
    const w = Math.exp((-Math.log(2) / 120) * days);
    const vh = venue ? 1 : 0.5;
    const va = venue ? 0 : 0.5;
    const lh0 = Math.exp(Math.log(1.3) + 0.2 * vh);
    const la0 = Math.exp(Math.log(1.3) + 0.2 * va);
    const attA = -(w * (lh0 - hg)) / (w * lh0 + 10);
    const attB = -(w * (la0 - ag)) / (w * la0 + 10);
    const lh1 = lh0 * Math.exp(attA);
    const la1 = la0 * Math.exp(attB);
    const defB = (w * (lh1 - hg)) / (w * lh1 + 10);
    const defA = (w * (la1 - ag)) / (w * la1 + 10);
    const lh2 = lh1 * Math.exp(-defB);
    const la2 = la1 * Math.exp(-defA);
    const comp = -(w * (lh2 - hg + la2 - ag)) / (w * (lh2 + la2) + 20);
    const lh3 = lh2 * Math.exp(comp);
    const la3 = la2 * Math.exp(comp);
    const mu = Math.log(1.3) - (lh3 - hg + la3 - ag) / (lh3 + la3);
    const home = 0.2 - ((lh3 - hg) * vh + (la3 - ag) * va) / (lh3 * vh * vh + la3 * va * va);
    return { attA, attB, defA, defB, comp, mu, home };
  }

  for (const [venue, days, label] of [
    [1, 1 / DAY, "con sede, de hoy"],
    [0, 479, "sin sede, de hace 479 días (peso 1/16)"],
  ] as const) {
    it(`una pasada es un paso de Newton por bloque desde la partida (${label})`, () => {
      const file = fitRatings([game(days, "L|m|a", "L|m|b", 2, 1, venue)], NOW, { ...RATING_PARAMS, sweeps: 1 });
      const step = oneSweep(2, 1, venue, days);
      near(file.teams["L|m|a"][0], step.attA, 1e-4);
      near(file.teams["L|m|b"][0], step.attB, 1e-4);
      near(file.teams["L|m|b"][1], step.defB, 1e-4);
      near(file.teams["L|m|a"][1], step.defA, 1e-4);
      near(file.comps["ENGLAND: Premier League"], step.comp, 1e-4);
      near(file.mu, step.mu, 1e-4);
      near(file.home, step.home, 1e-4);
    });
  }
});

describe("ratings globales (Nivel B): goles esperados de un partido", () => {
  const file: RatingsFile = {
    asOf: "2026-11-20T12:00:00.000Z",
    mu: 0.25,
    home: 0.2,
    teams: { "L|m|a": [0.3, 0.1, 10], "L|m|b": [-0.2, -0.15, 8] },
    comps: { liga: 0.05 },
  };

  it("λ = exp(μ + nivel de la competición + localía + ataque propio − defensa rival)", () => {
    const [lh, la] = ratingLambdas(file, "L|m|a", "L|m|b", "liga") as [number, number];
    near(lh, Math.exp(0.25 + 0.05 + 0.2 + 0.3 + 0.15), 1e-12);
    near(la, Math.exp(0.25 + 0.05 - 0.2 - 0.1), 1e-12);
  });

  it("en sede neutral no hay localía; competición desconocida vale 0", () => {
    const [lh, la] = ratingLambdas(file, "L|m|a", "L|m|b", "otra", true) as [number, number];
    near(lh, Math.exp(0.25 + 0.3 + 0.15), 1e-12);
    near(la, Math.exp(0.25 - 0.2 - 0.1), 1e-12);
  });

  it("sin clave o sin rating de alguno de los dos equipos no hay goles esperados", () => {
    assert.equal(ratingLambdas(file, null, "L|m|b", "liga"), null);
    assert.equal(ratingLambdas(file, "L|m|a", null, "liga"), null);
    assert.equal(ratingLambdas(file, "L|m|a", "L|m|z", "liga"), null);
    assert.equal(ratingLambdas(file, "L|m|z", "L|m|b", "liga"), null);
  });

  it("el país y rama de una clave de equipo son sus dos primeras partes", () => {
    assert.equal(groupOf("ITALY|m|inter"), "ITALY|m");
    assert.equal(groupOf("ITALY|w|inter|x"), "ITALY|w");
    assert.equal(groupOf("suelto|m"), "suelto|m");
  });
});
