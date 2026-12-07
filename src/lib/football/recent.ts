import agendaFile from "../../../data/agenda.json";
import data from "../../../data/agenda-read.json";
import ratingsData from "../../../data/ratings.json";
import { levelAForAgenda } from "./dixon";
import { tableRow } from "./standings";
import { leagueRate } from "./league-rate";
import { analyzeCounts, analyzeLevelC, type RecentAnalysis } from "./recent-math";
import type { RatingGame, RatingsFile } from "./ratings";
import {
  cached,
  crossCountry,
  hasPair,
  indexAgenda,
  levelBOf,
  levelFor,
  ratingGamesOf,
  recentOf,
  type AgendaIndex,
  type AgendaRow,
  type LevelSources,
  type ReadsById,
  type Recent,
  type SideRead,
} from "./historial";

/* ---------------------------------------------------------------------------
 * Niveles B y C de la agenda con los datos del repositorio. La lógica vive en historial.ts (pura, con pruebas);
 * aquí solo se leen agenda.json, agenda-read.json y ratings.json y se guardan los resultados ya calculados.
 * ------------------------------------------------------------------------- */

export type { RecentAnalysis, SideRead };
export type { RecentGame } from "./historial";
export { INCOMPATIBLE } from "./historial";

const BY_ID = data.byId as unknown as ReadsById;
const AGENDA_ROWS = (agendaFile as unknown as { matches: AgendaRow[] }).matches;

let INDEX: AgendaIndex | null = null;
const agendaIndex = (): AgendaIndex => (INDEX ??= indexAgenda(AGENDA_ROWS, BY_ID));

export function hasRecentPair(id: string): boolean {
  return hasPair(BY_ID, id);
}

/** Todos los resultados conocidos para los ratings globales (Nivel B). */
export function ratingGames(): RatingGame[] {
  return ratingGamesOf(agendaIndex());
}

let RATINGS = ratingsData as unknown as RatingsFile;
const SIDE_CACHE = new Map<string, Recent>();

/** El corte calcula los ratings y los pasa aquí antes de guardar predicciones (el JSON importado sería el anterior). */
export function useRatings(file: RatingsFile): void {
  RATINGS = file;
  SIDE_CACHE.clear();
}

export function recentFor(id: string): Recent | undefined {
  return cached(SIDE_CACHE, id, () => recentOf(agendaIndex(), id, tableRow));
}

function levelC(home: SideRead, away: SideRead, kickoffMs: number, competition: string): RecentAnalysis | null {
  const league = leagueRate(competition, kickoffMs);
  return analyzeLevelC(home.games, away.games, kickoffMs, {
    neutral: /neutral/i.test(competition),
    prior: league.prior,
    homeFactor: league.homeFactor,
    awayFactor: league.awayFactor,
  });
}

export function analyzeRecent(home: SideRead, away: SideRead, kickoff?: string, competition = ""): RecentAnalysis | null {
  const kickoffMs = kickoff ? Date.parse(kickoff) : Number.NaN;
  if (Number.isFinite(kickoffMs)) return levelC(home, away, kickoffMs, competition);
  return analyzeCounts(home.n, home.gf, home.ga, away.n, away.gf, away.ga);
}

const SOURCES: LevelSources = {
  match: (id) => agendaIndex().rowById.get(id),
  crossCountry: (match, label) => crossCountry(agendaIndex().places, match, label),
  levelA: (match, label, kickoffMs) => levelAForAgenda(match[3], match[4], label, kickoffMs),
  levelB: (match, label, kickoffMs) => levelBOf(RATINGS, agendaIndex().places, match, label, kickoffMs),
  recent: recentFor,
  levelC,
};

/** Modelo de la tarjeta de un partido de la agenda: Nivel A, B o C (ver levelFor en historial.ts). */
export function levelCFor(id: string, kickoff: string, competition = ""): RecentAnalysis | null {
  return levelFor(SOURCES, id, kickoff, competition);
}
