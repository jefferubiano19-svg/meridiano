/* ---------------------------------------------------------------------------
 * Cierre de Pinnacle con The Odds API (the-odds-api.com, bookmaker `pinnacle`, región eu), desde el 7 dic 2026.
 * Pinnacle es la casa de margen más bajo y la referencia usual del precio justo; medir las selecciones contra su
 * cierre dice si había ventaja mejor que el consenso de las casas colombianas. Solo corre si existe el secret
 * ODDS_API_KEY (scripts/pinnacle.mjs). Cubre solo las ligas de la tabla de abajo; las demás no se adivinan.
 * ------------------------------------------------------------------------- */
import { shin } from "./engine";
import { expectedValue } from "./mercados";
import { selectionOf, stat, type Stat } from "./review";

/** Liga de Flashscore → clave de The Odds API. Se valida contra /v4/sports en cada corrida. */
const SPORT_KEYS: [RegExp, string][] = [
  [/^ENGLAND: Premier League$/, "soccer_epl"],
  [/^ENGLAND: Championship$/, "soccer_efl_champ"],
  [/^ENGLAND: League One$/, "soccer_england_league1"],
  [/^ENGLAND: League Two$/, "soccer_england_league2"],
  [/^ENGLAND: FA Cup/, "soccer_fa_cup"],
  [/^SPAIN: LaLiga EA Sports$/, "soccer_spain_la_liga"],
  [/^SPAIN: LaLiga Hypermotion$/, "soccer_spain_segunda_division"],
  [/^ITALY: Serie A$/, "soccer_italy_serie_a"],
  [/^ITALY: Serie B$/, "soccer_italy_serie_b"],
  [/^GERMANY: Bundesliga$/, "soccer_germany_bundesliga"],
  [/^GERMANY: 2\. Bundesliga$/, "soccer_germany_bundesliga2"],
  [/^FRANCE: Ligue 1$/, "soccer_france_ligue_one"],
  [/^FRANCE: Ligue 2$/, "soccer_france_ligue_two"],
  [/^NETHERLANDS: Eredivisie$/, "soccer_netherlands_eredivisie"],
  [/^PORTUGAL: Liga Portugal$/, "soccer_portugal_primeira_liga"],
  [/^BELGIUM: Jupiler Pro League/, "soccer_belgium_first_div"],
  [/^TURKEY: Süper Lig$/, "soccer_turkey_super_league"],
  [/^SCOTLAND: Premiership$/, "soccer_spl"],
  [/^GREECE: Super League$/, "soccer_greece_super_league"],
  [/^AUSTRIA: Bundesliga/, "soccer_austria_bundesliga"],
  [/^SWITZERLAND: Super League$/, "soccer_switzerland_superleague"],
  [/^DENMARK: Superliga/, "soccer_denmark_superliga"],
  [/^NORWAY: Eliteserien$/, "soccer_norway_eliteserien"],
  [/^SWEDEN: Allsvenskan$/, "soccer_sweden_allsvenskan"],
  [/^POLAND: Ekstraklasa$/, "soccer_poland_ekstraklasa"],
  [/^BRAZIL: Serie A$/, "soccer_brazil_campeonato"],
  [/^BRAZIL: Brasileirao Serie B$/, "soccer_brazil_serie_b"],
  [/^ARGENTINA: Liga Profesional/, "soccer_argentina_primera_division"],
  [/^CHILE: Liga de Primera$/, "soccer_chile_campeonato"],
  [/^MEXICO: Liga MX - /, "soccer_mexico_ligamx"],
  [/^USA: MLS/, "soccer_usa_mls"],
  [/^EUROPE: Champions League - /, "soccer_uefa_champs_league"],
  [/^EUROPE: Europa League - /, "soccer_uefa_europa_league"],
  [/^EUROPE: Conference League - /, "soccer_uefa_europa_conference_league"],
  [/^SOUTH AMERICA: Copa Libertadores/, "soccer_conmebol_copa_libertadores"],
  [/^SOUTH AMERICA: Copa Sudamericana/, "soccer_conmebol_copa_sudamericana"],
  [/^JAPAN: J1 League$/, "soccer_japan_j_league"],
  [/^SOUTH KOREA: K League 1$/, "soccer_korea_kleague1"],
  [/^AUSTRALIA: A-League$/, "soccer_australia_aleague"],
  [/^CHINA: Super League$/, "soccer_china_superleague"],
];

export function sportKeyFor(competition: string): string | null {
  return SPORT_KEYS.find(([pattern]) => pattern.test(competition))?.[1] ?? null;
}

const GENERIC = new Set(["fc", "cf", "sc", "ac", "afc", "cd", "ca", "club", "de", "del", "la", "the"]);
const ALIAS: Record<string, string> = { utd: "united" };

/** Palabras del nombre sin tildes, sin el país entre paréntesis ni siglas de club. */
export function teamTokens(name: string): string[] {
  return name
    .replace(/\([^)]*\)/g, " ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !GENERIC.has(word))
    .map((word) => ALIAS[word] ?? word);
}

/** Mismo equipo: todas las palabras del nombre más corto están en el otro. */
export function sameTeam(a: string, b: string): boolean {
  const [short, long] = [teamTokens(a), teamTokens(b)].sort((x, y) => x.length - y.length);
  return short.length > 0 && short.every((word) => long.includes(word));
}

export interface OddsApiEvent {
  id: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers?: { key: string; markets?: { key: string; last_update?: string; outcomes?: { name: string; price: number }[] }[] }[];
}

const MATCH_WINDOW_MS = 20 * 60 * 1000;

/** El evento del partido: mismos equipos (local y visita) y hora de inicio a 20 min o menos. */
export function matchEvent(events: readonly OddsApiEvent[], match: { home: string; away: string; kickoff: string }): OddsApiEvent | null {
  const kickoff = Date.parse(match.kickoff);
  return (
    events.find(
      (event) => Math.abs(Date.parse(event.commence_time) - kickoff) <= MATCH_WINDOW_MS && sameTeam(event.home_team, match.home) && sameTeam(event.away_team, match.away),
    ) ?? null
  );
}

/** Cuotas 1X2 de Pinnacle [local, empate, visita]; null si no las trae completas. */
export function pinnacleOdds(event: OddsApiEvent): { odds: [number, number, number]; lastUpdate: string | null } | null {
  const market = h2hOf(event);
  if (!market) return null;
  const price = (name: string) => market.outcomes?.find((outcome) => outcome.name === name)?.price ?? 0;
  const odds: [number, number, number] = [price(event.home_team), price("Draw"), price(event.away_team)];
  if (!odds.every((value) => value > 1)) return null;
  return { odds, lastUpdate: market.last_update ?? null };
}

/** Mercado 1X2 (h2h) de Pinnacle en el evento. */
function h2hOf(event: OddsApiEvent) {
  const book = event.bookmakers?.find((item) => item.key === "pinnacle");
  return book?.markets?.find((item) => item.key === "h2h") ?? null;
}

export interface PickForClosing {
  matchId: string;
  competition: string;
  home: string;
  away: string;
  kickoff: string;
}

/** Partidos con selección que empiezan entre 10 y 130 min (la ventana del cierre), uno por partido, con su liga. */
export function closingTargets(picks: readonly PickForClosing[], now: number): (PickForClosing & { sportKey: string })[] {
  const out = new Map<string, PickForClosing & { sportKey: string }>();
  for (const pick of picks) {
    const left = Date.parse(pick.kickoff) - now;
    const sportKey = sportKeyFor(pick.competition);
    if (!sportKey || out.has(pick.matchId) || left <= 10 * 60 * 1000 || left > 130 * 60 * 1000) continue;
    out.set(pick.matchId, { ...pick, sportKey });
  }
  return [...out.values()];
}

/** Valor de cada selección contra la probabilidad sin margen (Shin) del cierre de Pinnacle. */
export function pinnacleEdge(
  picks: readonly { matchId: string; market?: string | null; outcomeIndex: number; odds: number }[],
  closings: Readonly<Record<string, { odds: [number, number, number] } | undefined>>,
): Stat {
  const values: number[] = [];
  for (const pick of picks) {
    const odds = closings[pick.matchId]?.odds;
    const fair = odds && shin(odds[0], odds[1], odds[2]);
    if (fair) values.push(expectedValue(selectionOf(pick), [fair.home, fair.draw, fair.away], pick.odds));
  }
  return stat(values);
}

export type FetchLike = (url: string) => Promise<Response>;

export interface ClosingRead {
  byMatch: Record<string, { kickoff: string; readAt: string; odds: [number, number, number]; lastUpdate: string | null; event: string; sportKey: string }>;
  notFound: string[];
  inactive: string[];
  errors: string[];
  remaining: number | null;
}

const API = "https://api.the-odds-api.com/v4/sports";
const isoSeconds = (time: number) => new Date(time).toISOString().replace(/\.\d{3}Z$/, "Z");

/** Una liga: una llamada y los partidos encontrados en `result`. */
async function readSport(sportKey: string, group: readonly (PickForClosing & { sportKey: string })[], key: string, now: number, fetchFn: FetchLike, result: ClosingRead) {
  const url = `${API}/${sportKey}/odds/?apiKey=${key}&bookmakers=pinnacle&markets=h2h&oddsFormat=decimal&commenceTimeFrom=${isoSeconds(now)}&commenceTimeTo=${isoSeconds(now + 150 * 60 * 1000)}`;
  const response = await fetchFn(url);
  const remaining = response.headers.get("x-requests-remaining");
  if (remaining != null && Number.isFinite(Number(remaining))) result.remaining = Number(remaining);
  if (!response.ok) {
    result.errors.push(`${sportKey}: HTTP ${response.status}`);
    return;
  }
  const events = (await response.json()) as OddsApiEvent[];
  for (const target of group) {
    const event = matchEvent(events, target);
    const price = event && pinnacleOdds(event);
    if (event && price) result.byMatch[target.matchId] = { kickoff: target.kickoff, readAt: isoSeconds(now), odds: price.odds, lastUpdate: price.lastUpdate, event: event.id, sportKey };
    else result.notFound.push(target.matchId);
  }
}

/** Ligas activas en The Odds API (la lista no gasta créditos). */
async function activeSports(key: string, fetchFn: FetchLike): Promise<Set<string>> {
  const response = await fetchFn(`${API}/?apiKey=${key}`);
  if (!response.ok) throw new Error(`lista de ligas: HTTP ${response.status}`);
  const list = (await response.json()) as { key: string; active?: boolean }[];
  return new Set(list.filter((sport) => sport.active !== false).map((sport) => sport.key));
}

/**
 * Lee el cierre de Pinnacle de los partidos dados: una llamada por liga (1 crédito: un mercado, una casa). Ventana de
 * inicio: de ahora a 150 min. Una falla en una liga no detiene las demás.
 */
export async function readClosings(targets: readonly (PickForClosing & { sportKey: string })[], key: string, now: number, fetchFn: FetchLike): Promise<ClosingRead> {
  const result: ClosingRead = { byMatch: {}, notFound: [], inactive: [], errors: [], remaining: null };
  if (!targets.length) return result;
  const active = await activeSports(key, fetchFn);
  const bySport = new Map<string, (PickForClosing & { sportKey: string })[]>();
  for (const target of targets) bySport.set(target.sportKey, [...(bySport.get(target.sportKey) ?? []), target]);
  for (const [sportKey, group] of bySport) {
    if (active.has(sportKey)) await readSport(sportKey, group, key, now, fetchFn, result);
    else result.inactive.push(sportKey);
  }
  return result;
}

/** ¿La clave funciona? Usa la lista de ligas, que no gasta créditos. */
export async function checkKey(key: string, fetchFn: FetchLike): Promise<{ ok: true; active: number } | { ok: false; error: string }> {
  try {
    return { ok: true, active: (await activeSports(key, fetchFn)).size };
  } catch (error) {
    return { ok: false, error: String((error as Error)?.message ?? error) };
  }
}
