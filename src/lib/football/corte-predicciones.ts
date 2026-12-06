/* ---------------------------------------------------------------------------
 * Paso «predicciones» del corte (scripts/corte.mjs → main): qué partidos de hoy se predicen, la fila que se guarda en
 * data/predictions.json (no se edita después) y qué filas van a la combinada del día. La tarjeta la calcula
 * card.ts → buildCard en el corte; aquí solo las decisiones alrededor.
 * ------------------------------------------------------------------------- */

import { PREMATCH_MS } from "./cierre-plan";
import { playable } from "./corte-cuotas";
import { clockOf, type LiteRow } from "./lite";

/** Máximo de partidos en la combinada del día. */
export const COMBO_SIZE = 20;

/**
 * Partidos de hoy por jugar, que el motor modela y con hora. Elegible si faltaban 10+ minutos al empezar el corte:
 * todos los datos que usa se leyeron antes del inicio.
 */
export function predictionTargets(today: LiteRow[], todayName: string, cutStartedMs: number): { row: LiteRow; kickoff: string }[] {
  const out: { row: LiteRow; kickoff: string }[] = [];
  for (const row of today) {
    if (row.klass !== "sched" || row.suspended || !playable(row)) continue;
    const clock = clockOf(row);
    if (!clock) continue;
    const kickoff = `${todayName}T${clock}:00-05:00`;
    const kickoffMs = Date.parse(kickoff);
    if (!Number.isFinite(kickoffMs) || kickoffMs - cutStartedMs < PREMATCH_MS) continue;
    out.push({ row, kickoff });
  }
  return out;
}

/** Lo que usa la fila de la tarjeta calculada (card.ts → buildCard). */
export interface CardLike {
  level: unknown;
  lambdaHome: unknown;
  lambdaAway: unknown;
  model: unknown;
  consensus: unknown;
  published: { home: number; draw: number; away: number };
  marketWeight: unknown;
  marketSource: unknown;
  probabilities: unknown;
  shadow: unknown;
}

export interface RecordInput {
  row: LiteRow;
  kickoff: string;
  /** Competición de la agenda (o la de la Lite si el partido no está). */
  competition: unknown;
  card: CardLike;
  /** Hora del corte en Bogotá. */
  started: string;
  engine: unknown;
  /** Cuota 1X2 de Wplay de la Lite que pasó el filtro, o null. */
  wplay: number[] | null;
}

/** Fila de predictions.json, con los campos en el orden de siempre. El favorito: el resultado más probable publicado. */
export function predictionRecord({ row, kickoff, competition, card, started, engine, wplay }: RecordInput) {
  const sides: [string, string, number][] = [
    ["home", row.home, card.published.home],
    ["draw", "Empate", card.published.draw],
    ["away", row.away, card.published.away],
  ];
  sides.sort((a, b) => b[2] - a[2]);
  return {
    id: `${row.id}@${started}`,
    matchId: row.id,
    home: row.home,
    away: row.away,
    competition,
    kickoff,
    calculatedAt: started,
    origin: "corte",
    level: card.level,
    engine,
    lambdaHome: card.lambdaHome,
    lambdaAway: card.lambdaAway,
    model: card.model,
    consensus: card.consensus,
    published: card.published,
    marketWeight: card.marketWeight,
    marketSource: card.marketSource,
    probabilities: card.probabilities,
    pick: { key: sides[0][0], name: sides[0][1], probability: sides[0][2] },
    shadow: card.shadow,
    verifiedOdds: wplay ? { source: "m.flashscore.co/?d=0&s=5", readAtBogota: started, wplay1x2: wplay } : null,
    history: "mismo motor que la app: niveles A/B/C/M, Elo de selecciones y mezcla 80/20",
    afterKickoff: false,
    locked: true,
  };
}

/** Combinada del día: por hora de inicio, una por competición, 20 como máximo. Marca esas filas con origin «combo». */
export function comboOf<T extends { competition: unknown; kickoff: string; origin: string }>(fresh: T[]): T[] {
  const seen = new Set<unknown>();
  const combo: T[] = [];
  for (const row of [...fresh].sort((a, b) => a.kickoff.localeCompare(b.kickoff))) {
    if (combo.length >= COMBO_SIZE || seen.has(row.competition)) continue;
    seen.add(row.competition);
    combo.push(row);
    row.origin = "combo";
  }
  return combo;
}
