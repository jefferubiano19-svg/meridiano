/* ---------------------------------------------------------------------------
 * Lector de la versión Lite de Flashscore (m.flashscore.co) que usa el corte (scripts/corte.mjs): agenda de hoy y de
 * mañana, resultados de ayer y anteayer y cuotas 1X2 de Wplay. Funciones puras sobre el HTML ya descargado.
 * ------------------------------------------------------------------------- */

/** Una fila de partido de la Lite. */
export interface LiteRow {
  league: string;
  clock: string;
  home: string;
  away: string;
  id: string;
  klass: string;
  score: string;
  suspended: boolean;
  odds: number[] | null;
}

export function parseLite(html: string): LiteRow[] {
  const start = html.indexOf('id="score-data"');
  if (start < 0) return [];
  const rows: LiteRow[] = [];
  for (const league of html.slice(start).split("<h4>").slice(1)) {
    const end = league.indexOf("</h4>");
    if (end < 0) continue;
    const name = league.slice(0, end).split("<")[0].replace(/\s+/g, " ").trim();
    rows.push(...leagueRows(name, league.slice(end)));
  }
  return rows;
}

/**
 * Filas de una liga. Primero todas las filas con su posición: la caja de cuotas de un partido solo se busca entre ese
 * partido y el siguiente. Antes se buscaba en los 2.500 caracteres siguientes y, si el partido no traía cuotas, se
 * quedaba con las del partido de abajo (error del 13 oct 2026).
 */
function leagueRows(name: string, body: string): LiteRow[] {
  const match = /<span(?: class="live")?>([\s\S]*?)<\/span>\s*([\s\S]*?)<a href="\/partido\/([A-Za-z0-9]+)\/[^"]*" class="([^"]*)">([\s\S]*?)<\/a>/g;
  const found = [...body.matchAll(match)];
  const rows: LiteRow[] = [];
  found.forEach((row, index) => {
    const nextStart = index + 1 < found.length ? found[index + 1].index : body.length;
    const clock = row[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const teams = row[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    if (!teams.includes(" - ")) return;
    const [home, away] = teams.split(" - ").map((side) => side.trim());
    const score = row[5].replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\u00a0/g, " ").trim();
    const odds = boxOdds(body.slice(row.index + row[0].length, nextStart));
    rows.push({
      league: name,
      clock,
      home,
      away,
      id: row[3],
      klass: row[4].split(" ")[0],
      score,
      suspended: clock.includes("Suspendido") || row[4].includes("canceled"),
      odds: odds.length >= 3 ? odds.slice(0, 3) : null,
    });
  });
  return rows;
}

/** Cuotas de la caja «mobi-odds» que sigue a un partido. */
function boxOdds(tail: string): number[] {
  const box = tail.match(/class="mobi-odds">\s*\[([\s\S]*?)\]/);
  return box ? [...box[1].matchAll(/>([0-9]+(?:\.[0-9]+)?)</g)].map((number) => Number(number[1])) : [];
}

/** Marcador final [local, visita] de un partido terminado y no suspendido. */
export function finalScore(row: LiteRow | null | undefined): [number, number] | null {
  if (!row || row.suspended || row.klass !== "fin") return null;
  const pair = row.score.replace(/\s/g, "").match(/^(\d+)-(\d+)$/);
  return pair ? [Number(pair[1]), Number(pair[2])] : null;
}

/** Hora de inicio HH:MM, o null si la fila muestra otra cosa (minuto de juego, «FT»). */
export function clockOf(row: LiteRow): string | null {
  const clock = row.clock.slice(0, 5);
  return /^\d{2}:\d{2}$/.test(clock) ? clock : null;
}

/** Estado del partido como se guarda en la agenda. */
export function statusOf(row: LiteRow): "cancelado" | "finalizado" | "en-juego" | "por-jugar" {
  if (row.suspended) return "cancelado";
  if (finalScore(row)) return "finalizado";
  if (row.klass === "live") return "en-juego";
  return "por-jugar";
}

/** Margen de la casa en una cuota 1X2 (suma de 1 ÷ cuota menos 1). */
export function liteMargin(odds: readonly number[]): number {
  return odds.reduce((sum, price) => sum + 1 / price, 0) - 1;
}
