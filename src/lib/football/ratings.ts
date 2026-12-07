/* ---------------------------------------------------------------------------
 * Nivel B: ratings globales de ataque y defensa.
 * Un solo modelo de Poisson para todos los equipos del feed, ajustado con todos los
 * resultados conocidos antes del corte (agenda y fichas leídas). A diferencia del
 * promedio de goles del Nivel C, corrige por la fuerza del rival: un 3-0 contra el
 * último no pesa igual que contra el primero. Los equipos se conectan entre ligas por
 * copas y torneos internacionales. Cada competición tiene su propio nivel de goles.
 *
 *   log λ_local  = μ + g_comp + H·sede + ataque_local  − defensa_visita
 *   log λ_visita = μ + g_comp + H·sede' + ataque_visita − defensa_local
 *
 * Partidos con sede conocida: sede = 1, sede' = 0. Partidos de fichas sin sede: ambas
 * 0,5. Peso por antigüedad con vida media de 120 días. Penalización L2 (ridge) a
 * ataques/defensas (10) y a niveles de competición (20), elegida por backtest.
 *
 * Backtest sin mirar el futuro (ajuste cada día solo con partidos anteriores), 4.428
 * partidos del 4 al 12 oct 2026 que el motor anterior también cubría: RPS 0,2148 contra
 * 0,2253 (−0,0105; error estándar ≈ 0,0014). Igual en la mitad de ajuste y en la de prueba.
 * Además cubre 279 partidos que antes quedaban sin probabilidad (RPS 0,233, mejor que una
 * probabilidad fija por resultado, 0,239).
 *
 * Probado y NO adoptado: nivel de fuerza por país (ridgeGroup). En 306 partidos entre equipos de
 * países distintos bajó el RPS 0,005, pero la muestra es chica y deja resultados poco creíbles en
 * partidos grandes de Europa. Queda apagado (0) hasta tener más partidos internacionales.
 * ------------------------------------------------------------------------- */

export interface RatingGame {
  /** Inicio en milisegundos. */
  ts: number;
  home: string;
  away: string;
  hg: number;
  ag: number;
  /** 1 si se sabe quién fue local; 0 si no. */
  venue: 0 | 1;
  comp: string;
}

export interface RatingsFile {
  asOf: string | null;
  rule?: string;
  params?: RatingParams;
  mu: number;
  home: number;
  /** [ataque, defensa, partidos con peso] por equipo (ya incluye la fuerza de su país). */
  teams: Record<string, [number, number, number]>;
  comps: Record<string, number>;
  groups?: Record<string, [number, number]>;
  games?: number;
}

export interface RatingParams {
  halfLifeDays: number;
  ridgeTeam: number;
  ridgeComp: number;
  unknownVenue: number;
  sweeps: number;
  /** Penalización de la fuerza de cada país (ataque y defensa comunes a sus equipos). 0 = sin nivel de país. */
  ridgeGroup: number;
}

export const RATING_PARAMS: RatingParams = {
  halfLifeDays: 120,
  ridgeTeam: 10,
  ridgeComp: 20,
  unknownVenue: 0.5,
  sweeps: 120,
  ridgeGroup: 0,
};

/** País y rama ("ITALY|m") de una clave de equipo "ITALY|m|inter". */
export function groupOf(teamKey: string): string {
  const parts = teamKey.split("|");
  return parts.length >= 3 ? `${parts[0]}|${parts[1]}` : teamKey;
}

const DAY_MS = 86_400_000;

/** Partidos del ajuste como índices y vectores: una posición por partido. */
interface Design {
  n: number;
  teams: Map<string, number>;
  comps: Map<string, number>;
  groups: Map<string, number>;
  teamGroup: Int32Array;
  /** Local, visita y competición de cada partido; país de local y visita. */
  hi: Int32Array;
  ai: Int32Array;
  ci: Int32Array;
  ghi: Int32Array;
  gai: Int32Array;
  /** Peso por antigüedad, sede de cada lado y goles. */
  w: Float64Array;
  vh: Float64Array;
  va: Float64Array;
  yh: Float64Array;
  ya: Float64Array;
}

/** Parámetros en ajuste, goles esperados de cada partido y la derivada y curvatura del bloque en curso. */
interface Fit {
  mu: number;
  home: number;
  att: Float64Array;
  def: Float64Array;
  gAtt: Float64Array;
  gDef: Float64Array;
  comp: Float64Array;
  lh: Float64Array;
  la: Float64Array;
  g: Float64Array;
  h: Float64Array;
}

function indexOf(index: Map<string, number>, key: string): number {
  if (!index.has(key)) index.set(key, index.size);
  return index.get(key) as number;
}

function designOf(games: RatingGame[], nowMs: number, params: RatingParams): Design {
  const windowMs = 4 * params.halfLifeDays * DAY_MS;
  const train = games.filter((game) => game.ts < nowMs && nowMs - game.ts <= windowMs);
  const n = train.length;
  const xi = Math.log(2) / params.halfLifeDays;
  const byGame = {
    n,
    teams: new Map<string, number>(),
    comps: new Map<string, number>(),
    hi: new Int32Array(n),
    ai: new Int32Array(n),
    ci: new Int32Array(n),
    w: new Float64Array(n),
    vh: new Float64Array(n),
    va: new Float64Array(n),
    yh: new Float64Array(n),
    ya: new Float64Array(n),
  };
  train.forEach((game, i) => {
    byGame.hi[i] = indexOf(byGame.teams, game.home);
    byGame.ai[i] = indexOf(byGame.teams, game.away);
    byGame.ci[i] = indexOf(byGame.comps, game.comp);
    byGame.w[i] = Math.exp((-xi * (nowMs - game.ts)) / DAY_MS);
    byGame.vh[i] = game.venue ? 1 : params.unknownVenue;
    byGame.va[i] = game.venue ? 0 : params.unknownVenue;
    byGame.yh[i] = game.hg;
    byGame.ya[i] = game.ag;
  });
  const groups = new Map<string, number>();
  const teamGroup = new Int32Array(byGame.teams.size);
  for (const [key, t] of byGame.teams) teamGroup[t] = indexOf(groups, groupOf(key));
  const ghi = byGame.hi.map((t) => teamGroup[t]);
  const gai = byGame.ai.map((t) => teamGroup[t]);
  return { ...byGame, groups, teamGroup, ghi, gai };
}

function startFit(d: Design): Fit {
  const size = Math.max(d.teams.size, d.comps.size, d.groups.size);
  return {
    mu: Math.log(1.3),
    home: 0.2,
    att: new Float64Array(d.teams.size),
    def: new Float64Array(d.teams.size),
    gAtt: new Float64Array(d.groups.size),
    gDef: new Float64Array(d.groups.size),
    comp: new Float64Array(d.comps.size),
    lh: new Float64Array(d.n),
    la: new Float64Array(d.n),
    g: new Float64Array(size),
    h: new Float64Array(size),
  };
}

/** Goles esperados de cada partido con los parámetros de ahora. */
function refresh(d: Design, f: Fit): void {
  for (let i = 0; i < d.n; i += 1) {
    const base = f.mu + f.comp[d.ci[i]];
    const H = d.hi[i];
    const A = d.ai[i];
    const ah = f.att[H] + f.gAtt[d.teamGroup[H]];
    const aa = f.att[A] + f.gAtt[d.teamGroup[A]];
    const dh = f.def[H] + f.gDef[d.teamGroup[H]];
    const da = f.def[A] + f.gDef[d.teamGroup[A]];
    f.lh[i] = Math.exp(base + f.home * d.vh[i] + ah - da);
    f.la[i] = Math.exp(base + f.home * d.va[i] + aa - dh);
  }
}

/**
 * Derivada y curvatura de un bloque de lado: los goles del local cuentan para `first` y los de la visita para `second`.
 * Ataque: first = local, second = visita, signo +. Defensa: first = visita, second = local, signo − (la defensa resta).
 */
function sideGradients(d: Design, f: Fit, first: Int32Array, second: Int32Array, sign: 1 | -1): void {
  const { g, h, lh, la } = f;
  for (let i = 0; i < d.n; i += 1) {
    g[first[i]] += sign * (d.w[i] * (lh[i] - d.yh[i]));
    h[first[i]] += d.w[i] * lh[i];
    g[second[i]] += sign * (d.w[i] * (la[i] - d.ya[i]));
    h[second[i]] += d.w[i] * la[i];
  }
}

function compGradients(d: Design, f: Fit): void {
  const { g, h, lh, la } = f;
  for (let i = 0; i < d.n; i += 1) {
    g[d.ci[i]] += d.w[i] * (lh[i] - d.yh[i] + la[i] - d.ya[i]);
    h[d.ci[i]] += d.w[i] * (lh[i] + la[i]);
  }
}

/** Un paso de Newton con penalización L2 para un bloque de parámetros. */
function newtonStep(d: Design, f: Fit, values: Float64Array, ridge: number, gradients: () => void): void {
  const size = values.length;
  refresh(d, f);
  f.g.fill(0, 0, size);
  f.h.fill(0, 0, size);
  gradients();
  for (let k = 0; k < size; k += 1) values[k] -= (f.g[k] + ridge * values[k]) / (f.h[k] + ridge);
}

/** μ y localía: sin penalización. */
function globalStep(d: Design, f: Fit): void {
  refresh(d, f);
  const { lh, la } = f;
  const { w, yh, ya, vh, va } = d;
  let gm = 0;
  let hm = 0;
  let gh = 0;
  let hh = 0;
  for (let i = 0; i < d.n; i += 1) {
    gm += w[i] * (lh[i] - yh[i] + la[i] - ya[i]);
    hm += w[i] * (lh[i] + la[i]);
    gh += w[i] * ((lh[i] - yh[i]) * vh[i] + (la[i] - ya[i]) * va[i]);
    hh += w[i] * (lh[i] * vh[i] * vh[i] + la[i] * va[i] * va[i]);
  }
  if (hm > 0) f.mu -= gm / hm;
  if (hh > 0) f.home -= gh / hh;
}

function sweep(d: Design, f: Fit, params: RatingParams): void {
  newtonStep(d, f, f.att, params.ridgeTeam, () => sideGradients(d, f, d.hi, d.ai, 1));
  newtonStep(d, f, f.def, params.ridgeTeam, () => sideGradients(d, f, d.ai, d.hi, -1));
  if (params.ridgeGroup > 0) {
    // Fuerza de cada país: la identifican los partidos entre equipos de países distintos.
    newtonStep(d, f, f.gAtt, params.ridgeGroup, () => sideGradients(d, f, d.ghi, d.gai, 1));
    newtonStep(d, f, f.gDef, params.ridgeGroup, () => sideGradients(d, f, d.gai, d.ghi, -1));
  }
  newtonStep(d, f, f.comp, params.ridgeComp, () => compGradients(d, f));
  globalStep(d, f);
}

const r4 = (value: number) => Math.round(value * 10000) / 10000;

function fileOf(d: Design, f: Fit, nowMs: number, params: RatingParams): RatingsFile {
  const played = new Float64Array(d.teams.size);
  for (let i = 0; i < d.n; i += 1) {
    played[d.hi[i]] += d.w[i];
    played[d.ai[i]] += d.w[i];
  }
  const teams: RatingsFile["teams"] = {};
  for (const [key, t] of d.teams) {
    const k = d.teamGroup[t];
    teams[key] = [r4(f.att[t] + f.gAtt[k]), r4(f.def[t] + f.gDef[k]), Math.round(played[t] * 10) / 10];
  }
  const groups: Record<string, [number, number]> = {};
  for (const [key, k] of d.groups) groups[key] = [r4(f.gAtt[k]), r4(f.gDef[k])];
  const comps: RatingsFile["comps"] = {};
  for (const [key, c] of d.comps) comps[key] = r4(f.comp[c]);
  return { asOf: new Date(nowMs).toISOString(), params, mu: r4(f.mu), home: r4(f.home), teams, comps, groups, games: d.n };
}

/** Ajuste por Newton en bloques (ataques, defensas, competiciones, μ y localía). Convexo: converge solo. */
export function fitRatings(games: RatingGame[], nowMs: number, params: RatingParams = RATING_PARAMS): RatingsFile {
  const d = designOf(games, nowMs, params);
  const f = startFit(d);
  for (let s = 0; s < params.sweeps; s += 1) sweep(d, f, params);
  return fileOf(d, f, nowMs, params);
}

/** Goles esperados de un partido, o null si falta alguno de los dos equipos. */
export function ratingLambdas(
  file: RatingsFile,
  homeKey: string | null,
  awayKey: string | null,
  competition: string,
  neutral = false,
): [number, number] | null {
  if (!homeKey || !awayKey) return null;
  const h = file.teams[homeKey];
  const a = file.teams[awayKey];
  if (!h || !a) return null;
  const base = file.mu + (file.comps[competition] ?? 0);
  const lh = Math.exp(base + (neutral ? 0 : file.home) + h[0] - a[1]);
  const la = Math.exp(base + a[0] - h[1]);
  return [lh, la];
}
