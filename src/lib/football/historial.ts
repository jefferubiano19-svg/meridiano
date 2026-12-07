import { canonicalCompetition } from "./places";
import { fromLambdas, type RecentAnalysis } from "./recent-math";
import { ratingLambdas, type RatingGame, type RatingsFile } from "./ratings";

/* ---------------------------------------------------------------------------
 * Historial de cada equipo (Nivel C), partidos de los ratings (Nivel B) y la cadena de niveles A → B → C,
 * sin leer archivos: recent.ts les pasa la agenda, las fichas leídas y la tabla de la temporada.
 *
 * agenda-read.json es la última lectura completa de fichas (fija). El corte diario actualiza agenda.json con los
 * resultados nuevos. El historial de un partido es: la lectura de fichas más reciente de ese equipo, más los
 * resultados de agenda.json posteriores a esa lectura y anteriores al inicio del partido. Nunca entra un partido
 * jugado después del inicio.
 * ------------------------------------------------------------------------- */

export interface RecentGame {
  ts: number | null;
  competition: string;
  opponent: string | null;
  goalsFor: number;
  goalsAgainst: number;
}

export interface SideRead {
  /** true si la base del historial es la tabla de la temporada (Nivel B). */
  fromTable?: boolean;
  n: number;
  gf: number;
  ga: number;
  games: RecentGame[];
}

/** Lado leído de una ficha: [inicio en segundos, competición, rival, goles a favor, goles en contra]. */
export interface RawSide {
  n: number;
  gf: number;
  ga: number;
  games: [number | null, string, string | null, number, number][];
}

export type RawGame = RawSide["games"][number];

/** Fichas leídas por partido: local y visita. */
export type ReadsById = Record<string, { h: RawSide | null; a: RawSide | null }>;

/** Fila de agenda.json: id, inicio, competición, local, visita, estado, goles local, goles visita… */
export type AgendaRow = [string, string, string, string, string, string, number | null, number | null, unknown, unknown];

export interface Recent {
  home: SideRead | null;
  away: SideRead | null;
}

/** Fila de la tabla de la temporada con la hora en que se leyó. */
export interface TableRow {
  gp: number;
  gf: number;
  ga: number;
  readMs: number;
}

export type TableLookup = (competition: string, team: string) => TableRow | null;

interface TeamHistory {
  /** Resultados de agenda.json: [ms, juego]. */
  results: [number, RawGame][];
  /** Lecturas de fichas: [inicio del partido leído, lado leído]. */
  reads: [number, RawSide][];
}

/** Agenda con sus índices: fila por id, países posibles de cada nombre e historial de cada equipo. */
export interface AgendaIndex {
  rows: AgendaRow[];
  byId: ReadsById;
  rowById: Map<string, AgendaRow>;
  places: Map<string, Set<string>>;
  teams: Map<string, TeamHistory>;
}

const REGION_PREFIX =
  /^(WORLD|EUROPE|ASIA|AFRICA|ÁFRICA|SOUTH AMERICA|NORTH & CENTRAL AMERICA|MUNDIAL|INTERNATIONAL|OCEANIA)$/i;
const WOMEN = /women|femenin|féminine|feminine|frauen|\bliga f\b|\bwsl\b|\bnwsl\b|damallsvenskan|\bw\b/i;
const YOUTH = /sub[-\s]?\d+|\bu1[5-9]\b|\bu2[0-3]\b|juvenil|youth|primavera|reserves?|reservas?|\bii\b|\bb team\b/i;
const HOUR_MS = 60 * 60 * 1000;

export const INCOMPATIBLE = /kings league|futsal|fútbol sala|futbol sala|beach soccer|fútbol playa|futbol playa|fútbol 7|futbol 7/i;

/** Un lado leído con al menos un partido. */
function hasGames(raw: RawSide | null | undefined): raw is RawSide {
  return Boolean(raw && raw.n >= 1);
}

function readOf(raw: RawSide): SideRead {
  return {
    n: raw.n,
    gf: raw.gf,
    ga: raw.ga,
    games: raw.games.map(([ts, competition, opponent, goalsFor, goalsAgainst]) => ({
      ts,
      competition,
      opponent,
      goalsFor,
      goalsAgainst,
    })),
  };
}

export function sideOf(raw: RawSide | null): SideRead | null {
  return hasGames(raw) ? readOf(raw) : null;
}

export function hasPair(byId: ReadsById, id: string): boolean {
  const row = byId[id];
  return hasGames(row?.h) && hasGames(row?.a);
}

/** País de la competición ("ENGLAND"), o "" si es de una región o no lo dice. */
export function placeOf(raw: string): string {
  const competition = canonicalCompetition(raw);
  const cut = competition.indexOf(":");
  const prefix = cut > 0 ? competition.slice(0, cut).trim().toUpperCase() : "";
  return REGION_PREFIX.test(prefix) ? "" : prefix;
}

function tierOf(competition: string, name: string): string {
  const text = `${competition} ${name}`;
  return `${WOMEN.test(text) ? "w" : "m"}${YOUTH.test(text) ? "y" : ""}`;
}

/** Nombres que Flashscore en español traduce y en inglés no (ya sin tildes ni mayúsculas). */
const EXONYMS: Record<string, string> = {
  "atletico de madrid": "atl. madrid",
  "club brujas": "club brugge",
  napoles: "napoli",
  bolonia: "bologna",
  genova: "genoa",
  "slavia praga": "slavia prague",
  "sparta praga": "sparta prague",
  "estrella roja": "crvena zvezda",
  "bayern munich": "bayern munich",
  "1860 munich": "1860 munich",
  duisburgo: "duisburg",
  augsburgo: "augsburg",
  "augsburgo ii": "augsburg ii",
  colonia: "fc koln",
  oporto: "fc porto",
  monaco: "monaco",
  marsella: "marseille",
  niza: "nice",
  estrasburgo: "strasbourg",
  "stade rennais": "rennes",
  "sporting de lisboa": "sporting cp",
  "copenhague": "fc copenhagen",
  "basilea": "basel",
  "ginebra": "servette",
  "salzburgo": "salzburg",
  "bucarest": "bucharest",
  "estambul basaksehir": "basaksehir",
};

/** Nombre sin tildes ni mayúsculas ni país entre paréntesis: "Cúcuta" y "Cucuta" son el mismo equipo. */
function plainName(name: string): string {
  const plain = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s*\([a-z]{2,4}\)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return EXONYMS[plain] ?? plain;
}

/** Siglas de forma jurídica que Flashscore pone o quita según el idioma: "Club Brugge KV" y "Club Brujas" son el mismo. */
const LEGAL_TOKENS = new Set(["fc", "cf", "sc", "ac", "afc", "kv", "ksv", "krc", "sk", "fk", "bk", "cd", "ud", "sd", "sv", "ssc", "jk", "nk", "if", "ik"]);

/** Nombre canónico del equipo: sin tildes, sin país entre paréntesis, con exónimo y sin siglas jurídicas. */
function canonName(name: string): string {
  const plain = plainName(name);
  const words = plain.split(" ").filter((word) => !LEGAL_TOKENS.has(word));
  const stripped = words.length ? words.join(" ") : plain;
  return EXONYMS[stripped] ?? stripped;
}

function onlyPlace(places: Set<string> | undefined): string {
  return places?.size === 1 ? [...places][0] : "";
}

/**
 * Clave "PAÍS|rama|nombre" de un equipo. En competiciones de región (Champions, Libertadores) el país sale de las
 * ligas en que juega ese nombre (si es uno solo) o, si no, del país que se da de respaldo; sin país no hay clave.
 */
export function teamKeyFor(
  places: Map<string, Set<string>>,
  rawName: string,
  competition: string,
  fallbackPlace: string | null = null,
): string | null {
  const name = canonName(rawName);
  const tier = tierOf(competition, rawName);
  const place = placeOf(competition) || onlyPlace(places.get(`${tier}|${name}`)) || fallbackPlace;
  return place ? `${place}|${tier}|${name}` : null;
}

function placesByName(rows: AgendaRow[]): Map<string, Set<string>> {
  const places = new Map<string, Set<string>>();
  for (const row of rows) {
    const place = placeOf(row[2]);
    if (!place) continue;
    for (const name of [row[3], row[4]]) {
      const key = `${tierOf(row[2], name)}|${canonName(name)}`;
      places.set(key, (places.get(key) ?? new Set<string>()).add(place));
    }
  }
  return places;
}

type FinishedRow = AgendaRow & { 6: number; 7: number };

function finished(row: AgendaRow): row is FinishedRow {
  return row[5] === "finalizado" && typeof row[6] === "number" && typeof row[7] === "number";
}

/** El resultado de una fila de la agenda visto por el local y por la visita (null si no ha terminado). */
function resultsOf(row: AgendaRow, ms: number): [RawGame, RawGame] | [null, null] {
  if (!finished(row)) return [null, null];
  const ts = Math.round(ms / 1000);
  return [
    [ts, row[2], row[4], row[6], row[7]],
    [ts, row[2], row[3], row[7], row[6]],
  ];
}

function addSide(teams: Map<string, TeamHistory>, key: string | null, ms: number, result: RawGame | null, read: RawSide | null | undefined): void {
  if (!key) return;
  const entry = teams.get(key) ?? { results: [], reads: [] };
  teams.set(key, entry);
  if (result) entry.results.push([ms, result]);
  if (read) entry.reads.push([ms, read]);
}

function teamHistories(rows: AgendaRow[], byId: ReadsById, places: Map<string, Set<string>>): Map<string, TeamHistory> {
  const teams = new Map<string, TeamHistory>();
  for (const row of rows) {
    const ms = Date.parse(row[1]);
    if (!Number.isFinite(ms)) continue;
    const read = byId[row[0]];
    const [home, away] = resultsOf(row, ms);
    addSide(teams, teamKeyFor(places, row[3], row[2]), ms, home, read?.h);
    addSide(teams, teamKeyFor(places, row[4], row[2]), ms, away, read?.a);
  }
  return teams;
}

export function indexAgenda(rows: AgendaRow[], byId: ReadsById): AgendaIndex {
  const places = placesByName(rows);
  return {
    rows,
    byId,
    rowById: new Map(rows.map((row) => [row[0], row])),
    places,
    teams: teamHistories(rows, byId, places),
  };
}

/* ---------------------------------------------------------------------------
 * Partidos de los ratings globales (Nivel B).
 * ------------------------------------------------------------------------- */

/** Un mismo partido (misma hora y mismos equipos) entra una vez; el de la agenda, con sede, no se reemplaza. */
function keep(seen: Map<string, RatingGame>, game: RatingGame | null): void {
  if (!game) return;
  const id = `${Math.floor(game.ts / 3600000)}|${[game.home, game.away].sort().join("|")}`;
  if (seen.get(id)?.venue) return;
  seen.set(id, game);
}

function agendaGame(places: Map<string, Set<string>>, row: AgendaRow): RatingGame | null {
  if (!finished(row)) return null;
  const ts = Date.parse(row[1]);
  const home = teamKeyFor(places, row[3], row[2]);
  const away = teamKeyFor(places, row[4], row[2]);
  if (!Number.isFinite(ts) || !home || !away) return null;
  return { ts, home, away, hg: row[6], ag: row[7], venue: 1, comp: canonicalCompetition(row[2]) };
}

/** Las fichas guardan el inicio en segundos o en milisegundos. */
function msOf(ts: number): number {
  return ts > 1e12 ? ts : ts * 1000;
}

function readGame(places: Map<string, Set<string>>, team: string, raw: RawGame, rowCompetition: string): RatingGame | null {
  const [ts, competition, opponent, gf, ga] = raw;
  if (ts == null || !opponent) return null;
  const other = teamKeyFor(places, opponent, competition || rowCompetition, team.split("|")[0]);
  if (!other || other === team) return null;
  return { ts: msOf(ts), home: team, away: other, hg: gf, ag: ga, venue: 0, comp: canonicalCompetition(competition || "") };
}

function sideGames(places: Map<string, Set<string>>, read: RawSide | null, name: string, competition: string): (RatingGame | null)[] {
  const team = read ? teamKeyFor(places, name, competition) : null;
  if (!read || !team) return [];
  return read.games.map((raw) => readGame(places, team, raw, competition));
}

/**
 * Todos los resultados conocidos para los ratings globales (Nivel B): los de la agenda (con sede)
 * y los de las fichas leídas de cada equipo (sin sede). Un mismo partido no entra dos veces.
 */
export function ratingGamesOf(index: AgendaIndex): RatingGame[] {
  const seen = new Map<string, RatingGame>();
  for (const row of index.rows) keep(seen, agendaGame(index.places, row));
  for (const row of index.rows) {
    const read = index.byId[row[0]];
    if (!read) continue;
    for (const game of sideGames(index.places, read.h, row[3], row[2])) keep(seen, game);
    for (const game of sideGames(index.places, read.a, row[4], row[2])) keep(seen, game);
  }
  return [...seen.values()];
}

/* ---------------------------------------------------------------------------
 * Historial de un equipo antes de un partido (Nivel C).
 * ------------------------------------------------------------------------- */

/** Partidos de la base, hasta cuándo cubre y si es la tabla de la temporada. */
interface Basis {
  games: RawGame[];
  cutoffMs: number;
  fromTable: boolean;
}

function lastTs(raw: RawSide): number {
  let best = -Infinity;
  for (const game of raw.games) if (game[0] != null && game[0] > best) best = game[0];
  return best;
}

/** Lectura base: la que llega más cerca del inicio, sin pasarlo (o la del propio partido). */
function baseRead(own: RawSide | null | undefined, reads: [number, RawSide][], kickoffMs: number): RawSide | null {
  let base = hasGames(own) ? own : null;
  for (const [ms, read] of reads) {
    if (ms >= kickoffMs || !hasGames(read)) continue;
    if (!base || lastTs(read) > lastTs(base)) base = read;
  }
  return base;
}

function readBasis(base: RawSide | null, kickoffMs: number): Basis {
  return {
    games: (base?.games ?? []).filter((game) => game[0] == null || game[0] * 1000 < kickoffMs),
    cutoffMs: base ? lastTs(base) * 1000 + HOUR_MS : -Infinity,
    fromTable: false,
  };
}

/** La tabla de la temporada como base: un partido promedio por fecha jugada, una por semana hacia atrás. */
function tableBasis(row: TableRow | null, competition: string, kickoffMs: number): Basis | null {
  if (!(row && row.readMs < kickoffMs && row.gp >= 3)) return null;
  const readSec = Math.round(row.readMs / 1000);
  return {
    games: Array.from({ length: row.gp }, (_, i): RawGame => [readSec - i * 7 * 24 * 3600, competition, null, row.gf / row.gp, row.ga / row.gp]),
    cutoffMs: row.readMs,
    fromTable: true,
  };
}

/** Sin lectura de fichas útil (menos de 3 partidos): la tabla de la temporada hace de base, si se leyó antes del partido. */
function basisFor(base: RawSide | null, kickoffMs: number, competition: string, table: () => TableRow | null): Basis {
  const fromReads = readBasis(base, kickoffMs);
  if (fromReads.games.length >= 3) return fromReads;
  return tableBasis(table(), competition, kickoffMs) ?? fromReads;
}

function resultsBetween(results: [number, RawGame][], afterMs: number, kickoffMs: number): RawGame[] {
  return results
    .filter(([ms]) => ms > afterMs && ms < kickoffMs - HOUR_MS)
    .sort((a, b) => b[0] - a[0])
    .map(([, game]) => game);
}

function totals(games: RawGame[]): RawSide {
  let gf = 0;
  let ga = 0;
  for (const game of games) {
    gf += game[3];
    ga += game[4];
  }
  return { n: games.length, gf, ga, games };
}

const NO_HISTORY: TeamHistory = { results: [], reads: [] };

function teamOf(index: AgendaIndex, name: string, competition: string): TeamHistory {
  const key = teamKeyFor(index.places, name, competition);
  return (key ? index.teams.get(key) : undefined) ?? NO_HISTORY;
}

/** Más reciente primero; los partidos sin hora, al final. */
function newestFirst(a: RawGame, b: RawGame): number {
  return (b[0] ?? 0) - (a[0] ?? 0);
}

export function historyOf(
  index: AgendaIndex,
  name: string,
  competition: string,
  kickoffMs: number,
  own: RawSide | null | undefined,
  tableRow: TableLookup,
): SideRead | null {
  const team = teamOf(index, name, competition);
  const basis = basisFor(baseRead(own, team.reads, kickoffMs), kickoffMs, competition, () => tableRow(competition, name));
  const all = [...resultsBetween(team.results, basis.cutoffMs, kickoffMs), ...basis.games].sort(newestFirst);
  return all.length ? { ...readOf(totals(all)), fromTable: basis.fromTable } : null;
}

function historiesOf(index: AgendaIndex, match: AgendaRow, read: ReadsById[string] | undefined, tableRow: TableLookup): Recent | undefined {
  const kickoffMs = Date.parse(match[1]);
  if (!Number.isFinite(kickoffMs)) return undefined;
  const value = {
    home: historyOf(index, match[3], match[2], kickoffMs, read?.h, tableRow),
    away: historyOf(index, match[4], match[2], kickoffMs, read?.a, tableRow),
  };
  return value.home || value.away || read ? value : undefined;
}

/** Historial de los dos equipos de un partido; fuera de la agenda, el de la ficha leída tal cual. */
export function recentOf(index: AgendaIndex, id: string, tableRow: TableLookup): Recent | undefined {
  const match = index.rowById.get(id);
  const read = index.byId[id];
  if (match) return historiesOf(index, match, read, tableRow);
  return read ? { home: sideOf(read.h), away: sideOf(read.a) } : undefined;
}

/** Lo guardado para la clave o, si no hay, lo calculado (se guarda solo si hay algo). */
export function cached<V>(cache: Map<string, V>, key: string, compute: () => V | undefined): V | undefined {
  const hit = cache.get(key);
  if (hit) return hit;
  const value = compute();
  if (value) cache.set(key, value);
  return value;
}

/* ---------------------------------------------------------------------------
 * Niveles B y C y la cadena A → B → C.
 * ------------------------------------------------------------------------- */

function tagged(analysis: RecentAnalysis | null, level: "B" | "C"): RecentAnalysis | null {
  return analysis ? { ...analysis, level } : null;
}

/** Ratings calculados antes del partido. */
function ratedBefore(file: RatingsFile | null, kickoffMs: number): file is RatingsFile {
  return Boolean(file?.teams && file.asOf && Date.parse(file.asOf) < kickoffMs);
}

/** Nivel B: ratings globales, si ya se calcularon antes del partido y los dos equipos tienen partidos. */
export function levelBOf(
  file: RatingsFile | null,
  places: Map<string, Set<string>>,
  match: AgendaRow,
  label: string,
  kickoffMs: number,
): RecentAnalysis | null {
  if (!ratedBefore(file, kickoffMs)) return null;
  const lambdas = ratingLambdas(
    file,
    teamKeyFor(places, match[3], match[2]),
    teamKeyFor(places, match[4], match[2]),
    canonicalCompetition(label),
    /neutral/i.test(label),
  );
  return lambdas ? tagged(fromLambdas(lambdas[0], lambdas[1]), "B") : null;
}

/**
 * Partido internacional entre clubes de países distintos (Champions, Libertadores, AFC…).
 * Los niveles B y C no saben cuánto vale una liga frente a otra: un líder de Tailandia y uno de
 * Japón quedan parecidos. Ahí el modelo puede errar por 30 puntos o más, así que no se usa:
 * con cuotas se publica el mercado (Nivel M); sin cuotas, no hay probabilidad.
 */
export function crossCountry(places: Map<string, Set<string>>, match: AgendaRow, label: string): boolean {
  if (placeOf(label)) return false;
  const home = teamKeyFor(places, match[3], match[2]);
  const away = teamKeyFor(places, match[4], match[2]);
  if (!home || !away) return true;
  return home.split("|")[0] !== away.split("|")[0];
}

/** Lo que la cadena de niveles necesita de afuera (datos del repositorio y modelos de cada nivel). */
export interface LevelSources {
  match(id: string): AgendaRow | undefined;
  crossCountry(match: AgendaRow, label: string): boolean;
  levelA(match: AgendaRow, label: string, kickoffMs: number): RecentAnalysis | null;
  levelB(match: AgendaRow, label: string, kickoffMs: number): RecentAnalysis | null;
  recent(id: string): Recent | undefined;
  levelC(home: SideRead, away: SideRead, kickoffMs: number, competition: string): RecentAnalysis | null;
}

function recentLevel(src: LevelSources, id: string, kickoffMs: number, competition: string): RecentAnalysis | null {
  const recent = src.recent(id);
  if (!recent?.home || !recent.away) return null;
  return tagged(src.levelC(recent.home, recent.away, kickoffMs, competition), "C");
}

/**
 * Modelo de la tarjeta de un partido de la agenda: Nivel A si la liga y los dos equipos están en el Dixon-Coles;
 * si no, Nivel B (ratings globales); si no, Nivel C (goles recientes). Nada para fútbol sala, Kings League y
 * parecidos, ni para clubes de países distintos.
 */
export function levelFor(src: LevelSources, id: string, kickoff: string, competition: string): RecentAnalysis | null {
  if (INCOMPATIBLE.test(competition)) return null;
  const kickoffMs = Date.parse(kickoff);
  if (!Number.isFinite(kickoffMs)) return null;
  const match = src.match(id);
  if (!match) return recentLevel(src, id, kickoffMs, competition);
  const label = competition || match[2];
  if (src.crossCountry(match, label)) return null;
  return src.levelA(match, label, kickoffMs) || src.levelB(match, label, kickoffMs) || recentLevel(src, id, kickoffMs, competition);
}
