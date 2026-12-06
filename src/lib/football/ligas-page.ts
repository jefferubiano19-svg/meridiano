import type { LeagueCard, MatchReading } from "./dto";
import { filterByText } from "./texto";
import type { League } from "./types";

/* Lo que muestran «Ligas» (/ligas) y la página de una liga, sin React: filtros, textos de cada tarjeta y la hoja. */

/** Ligas cuyo nombre, país o sigla contiene lo escrito. */
export function filterLeagues(leagues: League[], query: string): League[] {
  return filterByText(leagues, query, (league) => `${league.name} ${league.country} ${league.short}`);
}

/** Textos de la tarjeta de una liga con lo que trajo el corte (si ya cargó). */
export function leagueCardText(card: LeagueCard | undefined): { counts: string; leader: string | null } {
  return {
    counts: card ? `${card.teams} equipos · ${card.upcoming} partidos en agenda` : "Cargando…",
    leader: card?.leader ? `Referencia de tabla: ${card.leader}${card.leaderPts != null ? ` · ${card.leaderPts} pts` : ""}` : null,
  };
}

/** Hoja de PDF y Excel de las ligas que se ven. */
export function leaguesSheet(leagues: League[], byId: Map<string, LeagueCard>) {
  return {
    name: "Ligas",
    headers: ["Liga", "Pais", "Equipos", "Partidos por jugar", "Lider"],
    rows: leagues.map((league) => {
      const card = byId.get(league.id);
      return [league.name, league.country, card?.teams ?? "", card?.upcoming ?? "", card?.leader ?? ""];
    }),
    note: "Cobertura del corte. Sin goles esperados no hay cuota justa.",
  };
}

/** Partidos de una liga cuyo local o visita contiene lo escrito. */
export function filterLeagueMatches(matches: MatchReading[], query: string): MatchReading[] {
  return filterByText(matches, query, (match) => `${match.home} ${match.away}`);
}
