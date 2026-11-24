/* ---------------------------------------------------------------------------
 * Goles esperados de una ficha (partidos de snapshot.json, Niveles A, B y C de la ficha).
 * Funciones puras: reciben los equipos, el contexto prepartido y los modelos ya buscados,
 * y devuelven los goles esperados con la lista de ajustes en el orden en que se aplicaron.
 * Los números son los de siempre (no se cambia ningún parámetro del motor).
 * ------------------------------------------------------------------------- */
import { bounded, clampLambda, type Adjustment } from "./engine";
import { shrinkRate } from "./recent-math";
import type { Split, Team } from "./types";

/** Contexto prepartido de data/match-context.json (solo partidos anteriores al inicio). */
export interface Prematch {
  homeRest: number | null;
  awayRest: number | null;
  homeFor: number | null;
  homeAgainst: number | null;
  homeN: number;
  awayFor: number | null;
  awayAgainst: number | null;
  awayN: number;
  lineupHome: boolean;
  lineupAway: boolean;
  h2hN: number;
  h2hHomeGf: number;
  h2hAwayGf: number;
}

/** xG por partido de temporada de los dos equipos (FotMob) y los partidos con xG de cada uno. */
export interface XgRates {
  homeXg: number;
  homeXga: number;
  awayXg: number;
  awayXga: number;
  homePlayed: number;
  awayPlayed: number;
}

/** xG a favor y en contra por partido de los dos, o null si a alguno le falta el xG o los partidos con xG. */
export function xgRates(home: Team, away: Team): XgRates | null {
  const homePlayed = home.xgPlayed;
  const awayPlayed = away.xgPlayed;
  if (!homePlayed || !awayPlayed || home.xg == null || home.xga == null || away.xg == null || away.xga == null) return null;
  return {
    homeXg: home.xg / homePlayed,
    homeXga: home.xga / homePlayed,
    awayXg: away.xg / awayPlayed,
    awayXga: away.xga / awayPlayed,
    homePlayed,
    awayPlayed,
  };
}

export interface GoalsInput {
  home: Team;
  away: Team;
  /** Equipos de la liga con partidos: dan la media de goles y la ventaja de local. */
  pool: Team[];
  /** Goles por equipo y partido en la liga (1,25 si no hay partidos). */
  avg: number;
  /** Null si falta el xG de alguno de los dos. */
  xg: XgRates | null;
  /** El partido es posterior a la tabla de temporada (la tabla no lo incluye). */
  seasonUsable: boolean;
  neutral: boolean;
  /** Menos de seis partidos de alguno y sin xG. */
  thin: boolean;
  ctx: Prematch | undefined;
  /** Selecciones o Champions: entra el ajuste acotado por Elo. */
  eloTilt: boolean;
  /** Dixon-Coles de la liga (Nivel A), si los dos equipos están. */
  levelA: { lambdaHome: number; lambdaAway: number; rho: number } | null;
  /** Fuerza de los cierres de los dos equipos en la liga del Nivel A. */
  implied: { home: number; away: number } | null;
  /** Modelo de selecciones (Elo), si el partido de la agenda lo tiene. */
  nation: { lambdaHome: number; lambdaAway: number; eloHome: number; eloAway: number; fit: string; n: number } | null;
}

export interface Goals {
  lambdaHome: number;
  lambdaAway: number;
  rho: number;
  level: "A" | "B" | "C";
  adjustments: Adjustment[];
}

const BASE_ADJUSTMENTS: Adjustment[] = [
  { key: "bajas", value: 0, note: "Sin bajas confirmadas en este corte. Ajuste 0." },
  { key: "tecnico", value: 0, note: "Sin cambio de técnico publicado. Ajuste 0." },
  { key: "rotacion", value: 0, note: "Sin rotación confirmada. Ajuste 0." },
];

/** Muestra corta: alguno de los dos con menos de seis partidos de temporada y sin xG de los dos. */
export function thinSample(home: Team, away: Team, xg: XgRates | null): boolean {
  return Math.min(home.gp, away.gp) < 6 && !xg;
}

/** Ventaja de local de la liga (goles de local por partido sobre goles por partido), entre 0,90 y 1,15. */
export function leagueHomeFactor(pool: Team[]): number {
  let gp = 0;
  let gf = 0;
  let homeGp = 0;
  let homeGf = 0;
  for (const team of pool) {
    gp += team.gp;
    gf += team.gf;
    homeGp += team.home.gp;
    homeGf += team.home.gf;
  }
  if (homeGp < 20 || gp < 40 || gf <= 0) return 1;
  return Math.min(1.15, Math.max(0.9, homeGf / homeGp / (gf / gp)));
}

/** Tasa de la sede (local o visita) si tiene 6+ partidos; si no, la de toda la temporada (sin partidos: la media). */
function venueRate(team: Team, split: Split, field: "gf" | "ga", avg: number): number {
  // shrinkRate devuelve la media cuando no hay partidos, así que 0/0 no llega a usarse.
  return split.gp >= 6 ? shrinkRate(split[field] / split.gp, split.gp, avg, 6) : shrinkRate(team[field] / team.gp, team.gp, avg, 6);
}

type Base = Pick<Goals, "lambdaHome" | "lambdaAway" | "adjustments">;

/** Sin tabla útil: los dos parten de la media de la liga, con la nota que dice por qué. */
function leagueAverage(input: GoalsInput, adjustment: Adjustment): Base {
  return { lambdaHome: input.avg, lambdaAway: input.avg, adjustments: [{ ...adjustment }] };
}

const LEAK: Adjustment = {
  key: "fuga",
  value: 0,
  note: "La tabla de temporada puede incluir este partido o uno posterior. No entra en el cálculo.",
};

const THIN: Adjustment = {
  key: "muestra",
  value: 0,
  note: "Menos de seis partidos y sin xG. Se parte del promedio de la liga.",
};

function xgGoals(input: GoalsInput): Base {
  const { avg } = input;
  const xg = input.xg as XgRates;
  const lambdaHome = (shrinkRate(xg.homeXg, xg.homePlayed, avg, 6) + shrinkRate(xg.awayXga, xg.awayPlayed, avg, 6)) / 2;
  const lambdaAway = (shrinkRate(xg.awayXg, xg.awayPlayed, avg, 6) + shrinkRate(xg.homeXga, xg.homePlayed, avg, 6)) / 2;
  if (input.neutral) return { lambdaHome, lambdaAway, adjustments: [] };
  const factor = leagueHomeFactor(input.pool);
  return {
    lambdaHome: bounded(lambdaHome, factor).next,
    lambdaAway: bounded(lambdaAway, 1 / factor).next,
    adjustments: [
      {
        key: "local",
        value: Number((factor - 1).toFixed(3)),
        note: `Ventaja de local de la liga ${factor.toFixed(2)}, porque el xG publicado es global. Tope ±15%.`,
      },
    ],
  };
}

function splitGoals(input: GoalsInput): Base {
  const { home, away, avg } = input;
  const homeFor = venueRate(home, home.home, "gf", avg);
  const homeAgainst = venueRate(home, home.home, "ga", avg);
  const awayFor = venueRate(away, away.away, "gf", avg);
  const awayAgainst = venueRate(away, away.away, "ga", avg);
  return {
    lambdaHome: avg > 0 ? (homeFor * awayAgainst) / avg : homeFor,
    lambdaAway: avg > 0 ? (awayFor * homeAgainst) / avg : awayFor,
    adjustments: [
      { key: "local", value: 0, note: "El corte local/visita ya trae la sede. No se multiplica otra ventaja." },
    ],
  };
}

/** Base de la temporada: la primera regla que aplica, en este orden. */
const SEASON_RULES: [(input: GoalsInput) => boolean, (input: GoalsInput) => Base][] = [
  [(input) => !input.seasonUsable, (input) => leagueAverage(input, LEAK)],
  [(input) => input.thin, (input) => leagueAverage(input, THIN)],
  [(input) => input.xg != null, xgGoals],
  [() => true, splitGoals],
];

export function seasonGoals(input: GoalsInput): Goals {
  const [, rule] = SEASON_RULES.find(([applies]) => applies(input)) as (typeof SEASON_RULES)[number];
  const base = rule(input);
  return {
    lambdaHome: base.lambdaHome,
    lambdaAway: base.lambdaAway,
    rho: -0.08,
    level: input.seasonUsable && !input.thin ? "B" : "C",
    // Copias: cada ficha tiene sus propios objetos (nada compartido entre fichas).
    adjustments: [...BASE_ADJUSTMENTS.map((item) => ({ ...item })), ...base.adjustments],
  };
}

function adjusted(goals: Goals, change: Partial<Goals>, adjustment: Adjustment): Goals {
  return { ...goals, ...change, adjustments: [...goals.adjustments, adjustment] };
}

function neutralNote(goals: Goals, input: GoalsInput): Goals {
  if (!input.neutral) return goals;
  return adjusted(goals, {}, { key: "sede", value: 0, note: "Sede neutral: ventaja de local en cero." });
}

type DecayCtx = Prematch & { homeFor: number; homeAgainst: number; awayFor: number; awayAgainst: number };

function hasDecay(ctx: Prematch | undefined): ctx is DecayCtx {
  return Boolean(
    ctx &&
      ctx.homeFor != null &&
      ctx.homeAgainst != null &&
      ctx.awayFor != null &&
      ctx.awayAgainst != null &&
      ctx.homeN >= 4 &&
      ctx.awayN >= 4,
  );
}

/** Goles anteriores al inicio con vida media de 120 días: mitad y mitad con la temporada, o solos si la temporada no sirve. */
function decayBlend(goals: Goals, input: GoalsInput): Goals {
  const ctx = input.ctx;
  if (!hasDecay(ctx)) return goals;
  const { avg } = input;
  const decayHome = clampLambda((shrinkRate(ctx.homeFor, ctx.homeN, avg, 8) + shrinkRate(ctx.awayAgainst, ctx.awayN, avg, 8)) / 2);
  const decayAway = clampLambda((shrinkRate(ctx.awayFor, ctx.awayN, avg, 8) + shrinkRate(ctx.homeAgainst, ctx.homeN, avg, 8)) / 2);
  if (input.seasonUsable && !input.thin) {
    return adjusted(
      goals,
      { lambdaHome: (goals.lambdaHome + decayHome) / 2, lambdaAway: (goals.lambdaAway + decayAway) / 2 },
      {
        key: "decaimiento",
        value: 0.5,
        note: "Mitad temporada publicada y mitad goles anteriores al partido, vida media 120 días. No hay xG por fecha.",
      },
    );
  }
  return adjusted(
    goals,
    { lambdaHome: decayHome, lambdaAway: decayAway },
    { key: "decaimiento", value: 1, note: "Solo goles de partidos anteriores al inicio, con vida media de 120 días." },
  );
}

const REST_SIDES = [
  { rest: "homeRest", lambda: "lambdaHome", key: "descanso-local", who: "local" },
  { rest: "awayRest", lambda: "lambdaAway", key: "descanso-visita", who: "visitante" },
] as const;

/** Menos de 4 días de descanso: −3 % a los goles de ese lado. `onLevelA` cambia solo la nota. */
function restCut(goals: Goals, ctx: Prematch | undefined, onLevelA: boolean): Goals {
  let next = goals;
  for (const side of REST_SIDES) {
    const rest = ctx?.[side.rest];
    if (rest == null || rest >= 4) continue;
    const days = rest.toFixed(1);
    next = adjusted(next, { [side.lambda]: bounded(next[side.lambda], 0.97).next }, {
      key: side.key,
      value: -0.03,
      note: onLevelA
        ? `Descanso ${side.who} de ${days} días, aplicado sobre el Nivel A. Ajuste −3%.`
        : `Descanso ${side.who} de ${days} días. Ajuste acotado de −3%.`,
    });
  }
  return next;
}

function restNote(goals: Goals, input: GoalsInput): Goals {
  return restCut(goals, input.ctx, false);
}

/** Selecciones o copa: ajuste acotado (±15 %) por la diferencia de Elo publicada. */
function eloTilt(goals: Goals, input: GoalsInput): Goals {
  const { home, away } = input;
  if (!input.eloTilt || home.elo == null || away.elo == null) return goals;
  const raw = 1 + (0.08 * (home.elo - away.elo)) / 400;
  const capped = Math.min(1.15, Math.max(0.85, raw));
  return adjusted(
    goals,
    { lambdaHome: bounded(goals.lambdaHome, raw).next, lambdaAway: bounded(goals.lambdaAway, 1 / capped).next },
    {
      key: "fuerza-relativa",
      value: Number((capped - 1).toFixed(3)),
      note: "Ajuste acotado por Elo publicado de selecciones o copa. No sustituye los goles.",
    },
  );
}

/** Tres o más enfrentamientos de los tres años previos: 15 % (solo si no hay Nivel A). */
function headToHead(goals: Goals, input: GoalsInput): Goals {
  const ctx = input.ctx;
  if (!ctx || ctx.h2hN < 3 || input.levelA) return goals;
  const h2hHome = shrinkRate(ctx.h2hHomeGf / ctx.h2hN, ctx.h2hN, input.avg, 8);
  const h2hAway = shrinkRate(ctx.h2hAwayGf / ctx.h2hN, ctx.h2hN, input.avg, 8);
  return adjusted(
    goals,
    { lambdaHome: goals.lambdaHome * 0.85 + h2hHome * 0.15, lambdaAway: goals.lambdaAway * 0.85 + h2hAway * 0.15 },
    { key: "h2h", value: 0.15, note: `${ctx.h2hN} enfrentamientos de los tres años previos. Peso 15%, no más.` },
  );
}

function clamped(goals: Goals): Goals {
  return { ...goals, lambdaHome: clampLambda(goals.lambdaHome), lambdaAway: clampLambda(goals.lambdaAway) };
}

function marketBlend(goals: Goals, implied: GoalsInput["implied"]): Goals {
  if (!implied) return goals;
  return adjusted(
    goals,
    { lambdaHome: goals.lambdaHome * 0.5 + implied.home * 0.5, lambdaAway: goals.lambdaAway * 0.5 + implied.away * 0.5 },
    {
      key: "fuerza-cierre",
      value: 0.5,
      note: "Mitad Dixon-Coles y mitad fuerza de los cierres. El peso 0,5 se eligió en 2025/26.",
    },
  );
}

/** Nivel A: el Dixon-Coles de la liga reemplaza lo anterior; luego descanso y la mitad de la fuerza de cierres. */
function levelAOverride(goals: Goals, input: GoalsInput): Goals {
  const levelA = input.levelA;
  if (!levelA) return goals;
  const replaced = adjusted(
    goals,
    { lambdaHome: levelA.lambdaHome, lambdaAway: levelA.lambdaAway, rho: levelA.rho, level: "A" },
    {
      key: "nivel-a",
      value: levelA.rho,
      note: `Nivel A: Dixon-Coles de football-data.co.uk, ajustado solo con partidos anteriores al 4 oct 2026. Rho ${levelA.rho.toFixed(3)}.`,
    },
  );
  return marketBlend(restCut(replaced, input.ctx, true), input.implied);
}

/** Selecciones de la agenda: el Elo de eloratings.net sustituye la tabla de liga. */
function nationOverride(goals: Goals, input: GoalsInput): Goals {
  const nation = input.nation;
  if (!nation) return goals;
  return adjusted(
    goals,
    { lambdaHome: nation.lambdaHome, lambdaAway: nation.lambdaAway, rho: -0.08, level: "B" },
    {
      key: "elo-5.4",
      value: nation.eloHome - nation.eloAway,
      note: `Sección 5.4: Elo de eloratings.net ${nation.eloHome} contra ${nation.eloAway}. Sustituye la tabla de liga. Regresión de ${nation.fit}, ${nation.n} partidos anteriores al 5 oct 2026.`,
    },
  );
}

/** Pasos en orden, después de la base de temporada. */
const STEPS: ((goals: Goals, input: GoalsInput) => Goals)[] = [
  neutralNote,
  decayBlend,
  restNote,
  eloTilt,
  headToHead,
  clamped,
  levelAOverride,
  nationOverride,
];

export function expectedGoals(input: GoalsInput): Goals {
  return STEPS.reduce((goals, step) => step(goals, input), seasonGoals(input));
}
