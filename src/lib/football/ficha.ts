import { MISSING, type MatchReading, type Way } from "./dto";
import { formatOdds, formatPct } from "./format";

/* ---------------------------------------------------------------------------
 * Textos de la ficha de un partido (MatchReadingCard y ReadingBlock en components/match/reading-block.tsx), sin
 * React: probabilidades, hora, marcador, mercado, mejor cuota, nivel y marca de valor.
 * ------------------------------------------------------------------------- */

const SIDE = { home: "local", draw: "empate", away: "visita" } as const;

const LEVELS: Record<string, string> = {
  A: "A · Dixon-Coles de la liga",
  B: "B · ratings globales",
  C: "C · goles recientes",
  "5.4": "Selecciones · Elo",
  M: "M · solo mercado",
};

/** «Local 25.1% · Empate 25.5% · Visita 49.4%». */
export function wayText(way: Way | null): string {
  if (!way) return MISSING;
  return `Local ${formatPct(way.home)} · Empate ${formatPct(way.draw)} · Visita ${formatPct(way.away)}`;
}

/** Hora de inicio en Bogotá: «lun, 23 de nov, 02:45 p. m.». */
export function kickLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || MISSING;
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** Margen de la casa que queda tomando la mejor cuota de cada resultado. Negativo: las casas se contradicen. */
export function marginText(margin: number): string {
  const value = `${(Math.abs(margin) * 100).toFixed(1).replace(".", ",")} %`;
  return margin >= 0 ? value : `−${value} (las casas no coinciden: revisa que las cuotas sigan vigentes)`;
}

export function levelText(level: string | null | undefined): string {
  if (!level) return MISSING;
  return LEVELS[level] ?? level;
}

/** Fila del mercado: el consenso de 3+ casas o, si no hay y se usó, Wplay sola. */
export function marketRow(match: MatchReading): { k: string; v: string } {
  if (match.consensus || !match.wplay) return { k: "Consenso del mercado", v: wayText(match.consensus) };
  return { k: "Mercado (solo Wplay)", v: wayText(match.wplay) };
}

/** Mejor cuota de cada resultado: título y «1 3.95 Wplay · X 3.70 Wplay · 2 1.95 Betano». */
export function bestOddsText(best: NonNullable<MatchReading["bestOdds"]>): { k: string; v: string; margin: string } {
  return {
    k: `Mejor cuota (${best.houses} casas)`,
    v: `1 ${formatOdds(best.home.odds)} ${best.home.house} · X ${formatOdds(best.draw.odds)} ${best.draw.house} · 2 ${formatOdds(best.away.odds)} ${best.away.house}`,
    margin: marginText(best.margin),
  };
}

/** Filas de la marca de valor. */
export function valueRows(value: NonNullable<MatchReading["value"]>): { k: string; v: string }[] {
  return [
    { k: "Marca", v: `valor · ${SIDE[value.side]}` },
    { k: "Casa", v: value.house || MISSING },
    { k: "Cuota", v: formatOdds(value.odds) },
    { k: "Hora de lectura", v: value.readAt || MISSING },
  ];
}

/** «En español: Equipo — Otro», solo si hay nombres en español. */
export function spanishText(match: MatchReading): string | null {
  if (!match.homeEs && !match.awayEs) return null;
  return `En español: ${match.homeEs || match.home} — ${match.awayEs || match.away}`;
}

/** Resultado más probable: «1», «X» o «2» (a igual probabilidad gana el local, luego la visita). */
export function leadOf(p: { home: number; draw: number; away: number }): "1" | "X" | "2" {
  if (p.home >= p.draw && p.home >= p.away) return "1";
  return p.away >= p.draw ? "2" : "X";
}

/** Hora, marcador y estado: «lun, 23 de nov, 02:45 p. m. · 2–1 · finalizado». */
export function metaText(match: MatchReading): string {
  const score = match.homeScore != null && match.awayScore != null ? ` · ${match.homeScore}–${match.awayScore}` : "";
  return `${kickLabel(match.kickoff)}${score}${match.status ? ` · ${match.status}` : ""}`;
}
