import file from "../../../data/dixon.json";
import homeFile from "../../../data/home-advantage.json";
import strengthFile from "../../../data/market-strength.json";
import { clampLambda, scoreboard } from "./engine";
import { canonicalCompetition } from "./places";
import { fairPrice, type RecentAnalysis } from "./recent-math";

interface TeamRow {
  att: number;
  def: number;
  n: number;
  also: string[];
}

interface LeagueRow {
  home: number;
  rho: number;
  teams: Record<string, TeamRow>;
}

const recentHome = homeFile as Record<string, number>;
const data = file as {
  fetchedAt?: string | null;
  rule?: string;
  leagues: Record<string, LeagueRow>;
  report?: Record<string, { published?: boolean; holdout?: { n: number; rpsModel: number | null; rpsBaseline: number | null; rpsMarket: number | null } | null }>;
};

export const DIXON_RULE = data.rule ?? "";
export const DIXON_FETCHED_AT = data.fetchedAt ?? null;
export const DIXON_REPORT = data.report ?? {};

function findTeam(league: LeagueRow, name: string): TeamRow | null {
  for (const row of Object.values(league.teams)) {
    if (row.also.includes(name)) return row;
  }
  return null;
}

export function dixonLambda(
  homeName: string,
  awayName: string,
  leagueId?: string,
): { lambdaHome: number; lambdaAway: number; rho: number; leagueId: string } | null {
  const entries = leagueId && data.leagues[leagueId] ? [[leagueId, data.leagues[leagueId]] as const] : Object.entries(data.leagues);
  for (const [id, league] of entries) {
    const home = findTeam(league, homeName);
    const away = findTeam(league, awayName);
    if (!home || !away || home.n < 6 || away.n < 6) continue;
    return { ...dixonGoals(id, league, home, away), rho: league.rho, leagueId: id };
  }
  return null;
}

/** Goles esperados de Dixon-Coles: exp(ataque − defensa rival [+ ventaja de local reciente de la liga]), entre 0,20 y 4,00. */
function dixonGoals(leagueId: string, league: LeagueRow, home: TeamRow, away: TeamRow): { lambdaHome: number; lambdaAway: number } {
  const advantage = recentHome[leagueId] ?? league.home;
  return {
    lambdaHome: clampLambda(Math.exp(home.att - away.def + advantage)),
    lambdaAway: clampLambda(Math.exp(away.att - home.def)),
  };
}

/** Tarjeta (1X2, goles, ambos marcan, marcador y cuotas justas) del marcador de Dixon-Coles con estos goles y rho. */
function dixonCard(lambdaHome: number, lambdaAway: number, rho: number): Omit<RecentAnalysis, "level"> {
  const board = scoreboard(lambdaHome, lambdaAway, rho);
  return {
    lambdaHome,
    lambdaAway,
    p1x2: board.p1x2,
    pOver25: board.pOver25,
    pUnder25: 1 - board.pOver25,
    pBttsYes: board.pBttsYes,
    pBttsNo: 1 - board.pBttsYes,
    // El marcador tiene 121 celdas: siempre hay un más probable.
    mostLikely: board.topScores[0],
    matrix: board.matrix,
    fairHome: fairPrice(board.p1x2.home),
    fairDraw: fairPrice(board.p1x2.draw),
    fairAway: fairPrice(board.p1x2.away),
  };
}

export function dixonRecent(homeName: string, awayName: string): RecentAnalysis | null {
  const hit = dixonLambda(homeName, awayName);
  return hit ? dixonCard(hit.lambdaHome, hit.lambdaAway, hit.rho) : null;
}

/* ---------------------------------------------------------------------------
 * Nivel A para partidos de la agenda de Flashscore.
 * Antes el Nivel A solo salía si el partido estaba en la lista fija de ESPN
 * (snapshot.json, hasta el 14 oct). Aquí se conecta cada liga de Flashscore
 * con su modelo Dixon-Coles y cada nombre de equipo con el de football-data.
 * No cambia ningún parámetro: usa los mismos ataques, defensas, rho, ventaja
 * local y la misma mezcla 0,5 con la fuerza de cierres que el Nivel A de siempre.
 * ------------------------------------------------------------------------- */


const strength = strengthFile as {
  weight?: number;
  leagues: Record<string, Record<string, { homeFor: number; homeAgainst: number; awayFor: number; awayAgainst: number }>>;
};

/** Liga de Flashscore (país: nombre) → liga del modelo. Solo coincidencia exacta, con o sin fase (" - Clausura"). */
const COMPETITION_TO_LEAGUE: [string, string][] = [
  ["ENGLAND: Premier League", "epl"],
  ["ENGLAND: Championship", "championship"],
  ["ENGLAND: National League", "conference"],
  ["GERMANY: 2. Bundesliga", "bundesliga2"],
  ["ITALY: Serie A", "seriea"],
  ["SPAIN: LaLiga2", "laliga2"],
  ["NETHERLANDS: Eredivisie", "eredivisie"],
  ["BELGIUM: Jupiler Pro League", "belgium"],
  ["PORTUGAL: Liga Portugal", "portugal"],
  ["TURKEY: Super Lig", "turkey"],
  ["ARGENTINA: Liga Profesional", "argentina"],
  ["BRAZIL: Serie A Betano", "brazil"],
  ["BRAZIL: Serie A", "brazil"],
  ["CHINA: Super League", "china"],
  ["ROMANIA: Superliga", "romania"],
  ["SWITZERLAND: Super League", "switzerland"],
  ["USA: MLS", "usa"],
];

/** Nombres de Flashscore que no coinciden solos con football-data. Verificados uno por uno. */
const TEAM_ALIASES: Record<string, Record<string, string>> = {
  epl: { Nottingham: "Nottingham Forest" },
  championship: { "Sheffield Utd": "Sheffield United", "Sheffield Wed": "Sheffield Weds" },
  conference: { "Solihull Moors": "Solihull" },
  bundesliga2: {
    "SG Dynamo Dresden": "Dresden",
    "Arminia Bielefeld": "Bielefeld",
    "Hertha Berlin": "Hertha",
    "Karlsruher SC": "Karlsruhe",
  },
  laliga2: { "Real Sociedad B": "Sociedad B", Gijon: "Sp Gijon", "Celta Vigo B": "Celta B" },
  eredivisie: { PSV: "PSV Eindhoven", "G.A. Eagles": "Go Ahead Eagles", Sittard: "For Sittard" },
  portugal: { Braga: "Sp Braga", "Sporting CP": "Sp Lisbon", "Vitoria Guimaraes": "Guimaraes" },
  belgium: {
    "Cercle Brugge KSV": "Cercle Brugge",
    "St. Liege": "Standard",
    "Royale Union SG": "St. Gilloise",
    Leuven: "Oud-Heverlee Leuven",
  },
  turkey: { Basaksehir: "Buyuksehyr", Goztepe: "Goztep" },
  // Nombres de Flashscore en español.
  seriea: { "Nápoles": "Napoli", Bolonia: "Bologna", Roma: "AS Roma" },
};

const STOP_WORDS = new Set([
  "fc", "cf", "ac", "sc", "afc", "cd", "ud", "sd", "ca", "club", "de", "the", "fk", "sk", "as", "ss", "us", "calcio",
  "cfc", "bk", "kv", "krc", "rsc", "sv", "vfl", "vfb", "tsv", "fsv", "ssv", "1", "ec", "se", "cr", "esporte", "clube",
  "futebol", "atletico", "sl", "sporting",
]);

function teamKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\butd\b/g, "united")
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((word) => word && !STOP_WORDS.has(word))
    .join(" ");
}

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LEAGUE_PATTERNS = COMPETITION_TO_LEAGUE.map(
  ([competition, id]) => [new RegExp(`^${escapeRe(competition)}(?: - .*)?$`, "i"), id] as const,
);

export function leagueForCompetition(competition: string): string | null {
  const canonical = canonicalCompetition(competition).trim();
  for (const [pattern, id] of LEAGUE_PATTERNS) if (pattern.test(canonical)) return id;
  return null;
}

const TEAM_INDEX = new Map<string, Map<string, string>>();

function teamIndex(leagueId: string): Map<string, string> {
  const cached = TEAM_INDEX.get(leagueId);
  if (cached) return cached;
  const index = new Map<string, string>();
  const league = data.leagues[leagueId];
  if (league) {
    for (const [key, row] of Object.entries(league.teams)) {
      for (const name of [key, ...row.also]) {
        const k = teamKey(name);
        if (k && !index.has(k)) index.set(k, key);
      }
    }
  }
  TEAM_INDEX.set(leagueId, index);
  return index;
}

function resolveTeam(leagueId: string, name: string): { key: string; row: TeamRow } | null {
  const league = data.leagues[leagueId];
  if (!league) return null;
  const alias = TEAM_ALIASES[leagueId]?.[name];
  const key = alias && league.teams[alias] ? alias : teamIndex(leagueId).get(teamKey(name));
  if (!key) return null;
  const row = league.teams[key];
  return row ? { key, row } : null;
}

function strengthOf(leagueId: string, key: string, row: TeamRow) {
  const table = strength.leagues[leagueId];
  if (!table) return null;
  for (const name of [key, ...row.also]) if (table[name]) return table[name];
  return null;
}

const DIXON_ASOF_MS = Date.parse(`${(file as { asof?: string }).asof ?? "2026-10-04"}T00:00:00-05:00`);

type Resolved = { key: string; row: TeamRow };

/** Los dos equipos de la liga, distintos y con al menos 6 partidos en el modelo; si no, null. */
function levelATeams(leagueId: string, homeName: string, awayName: string): [Resolved, Resolved] | null {
  const home = resolveTeam(leagueId, homeName);
  const away = resolveTeam(leagueId, awayName);
  if (!home || !away || home.key === away.key || home.row.n < 6 || away.row.n < 6) return null;
  return [home, away];
}

/** Mezcla con la fuerza de los cierres (peso 0,5), si los dos equipos la tienen. */
function withStrength(leagueId: string, goals: { lambdaHome: number; lambdaAway: number }, home: Resolved, away: Resolved) {
  const hs = strengthOf(leagueId, home.key, home.row);
  const as = strengthOf(leagueId, away.key, away.row);
  if (!hs || !as) return goals;
  const w = strength.weight ?? 0.5;
  return {
    lambdaHome: goals.lambdaHome * (1 - w) + ((hs.homeFor + as.awayAgainst) / 2) * w,
    lambdaAway: goals.lambdaAway * (1 - w) + ((as.awayFor + hs.homeAgainst) / 2) * w,
  };
}

/**
 * Nivel A para un partido de la agenda: liga conectada, los dos equipos con al menos
 * 6 partidos en el modelo y partido posterior a la fecha de ajuste (sin mirar el futuro).
 */
export function levelAForAgenda(
  homeName: string,
  awayName: string,
  competition: string,
  kickoffMs: number,
): (RecentAnalysis & { level: "A"; leagueId: string }) | null {
  if (!Number.isFinite(kickoffMs) || kickoffMs < DIXON_ASOF_MS) return null;
  const leagueId = leagueForCompetition(competition);
  const teams = leagueId ? levelATeams(leagueId, homeName, awayName) : null;
  if (!leagueId || !teams) return null;
  const league = data.leagues[leagueId];
  const [home, away] = teams;
  const goals = withStrength(leagueId, dixonGoals(leagueId, league, home.row, away.row), home, away);
  return { level: "A", leagueId, ...dixonCard(goals.lambdaHome, goals.lambdaAway, league.rho) };
}
