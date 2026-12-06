import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ExportBar } from "@/components/export-bar";
import { kickLabel } from "@/lib/football/ficha";
import type { ComboBoard } from "@/lib/football/dto";
import { boardDayLabel } from "@/lib/football/format";
import { loadCombo, loadModelo } from "@/lib/football/pages";
import {
  cardText,
  rivalRows,
  rivalSheet,
  summaryText,
  tiersOf,
  trackFrom,
  trackText,
  type RivalMatch,
  type Track,
} from "@/lib/football/rival-page";

export const Route = createFileRoute("/rival")({ component: RivalPage });

/* ---------------------------------------------------------------------------
 * «El rival marca»: de los partidos de «Partido hoy» y «Partido» (mañana), la probabilidad de que el no
 * favorito haga al menos un gol. Sale de la misma probabilidad 1X2 publicada (goles esperados que la
 * reproducen, Poisson con rho; engine.ts → rivalScores). La revisión automática la mide contra los resultados.
 * Grupos, medición y textos: src/lib/football/rival-page.ts. Esta página solo los muestra.
 * ------------------------------------------------------------------------- */

function RivalPage() {
  const [which, setWhich] = useState<"hoy" | "manana">("hoy");
  const [board, setBoard] = useState<ComboBoard | null>(null);
  const [failed, setFailed] = useState(false);
  const [track, setTrack] = useState<Track | null>(null);

  useEffect(() => {
    let live = true;
    setBoard(null);
    setFailed(false);
    void loadCombo({ data: { which } })
      .then((next) => {
        if (live) setBoard(next);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [which]);

  useEffect(() => {
    void loadModelo()
      .then((bundle) => setTrack(trackFrom(bundle.review)))
      .catch(() => undefined);
  }, []);

  const rows = useMemo(() => rivalRows(board), [board]);

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] uppercase tracking-[0.18em] text-subtle">
          {board?.day ? boardDayLabel(board.day) : "Día en Bogotá"} · de la lista de Partido
        </p>
        <h1 className="mt-2 font-display text-4xl tracking-tight">El rival marca</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
          Para cada partido de la lista, la probabilidad de que el equipo no favorito haga al menos un gol (en las casas:
          «total de goles del equipo, más de 0,5»). Sale de la misma probabilidad publicada del partido. Separado en tres grupos según
          lo que se ha cumplido en la realidad.
        </p>
        <div className="mt-4">
          <ExportBar filename={`meridiano-rival-marca-${which}`} title="El rival marca" build={() => rivalSheet(rows, track)} />
        </div>
        <div className="mt-4 flex gap-2" role="tablist">
          {(["hoy", "manana"] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={which === key}
              onClick={() => setWhich(key)}
              className={`h-9 rounded-full px-4 text-sm ring-1 ring-border ${which === key ? "bg-fg text-bg" : "bg-elevated text-fg"}`}
            >
              {key === "hoy" ? "Hoy" : "Mañana"}
            </button>
          ))}
        </div>
      </header>

      <TrackSection track={track} />

      <section className="rounded-xl bg-surface p-4 text-sm leading-relaxed text-muted shadow-[var(--shadow-border)]">
        <h2 className="font-display text-lg text-fg">Antes de apostar</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            <strong className="text-fg">Cuota justa</strong> = 1 ÷ probabilidad. Solo tiene valor si la casa paga{" "}
            <strong className="text-fg">más</strong> que la cuota justa (mejor aún, usando la columna «Pasó»).
          </li>
          <li>Este mercado no tiene cuotas leídas por Meridiano ni medición de valor: no es «Valor del día».</li>
          <li>Cada partido por separado, nunca en combinada.</li>
        </ul>
      </section>

      <RivalList board={board} failed={failed} rows={rows} track={track} />
    </div>
  );
}

function TrackSection({ track }: { track: Track | null }) {
  const text = trackText(track);
  return (
    <section className="rounded-xl bg-surface p-4 text-sm leading-relaxed shadow-[var(--shadow-border)]">
      <h2 className="font-display text-lg">¿Se cumple?</h2>
      {text ? (
        <div className="mt-2 space-y-2 text-muted">
          <p>
            Medido en {text.n} partidos ya jugados: el no favorito marcó en el{" "}
            {text.rate}. Error (Brier) {text.brier} contra{" "}
            {text.constant} de decir siempre el promedio: mejor, pero por poco.
          </p>
          <table className="w-full max-w-md text-left text-xs">
            <thead className="text-subtle">
              <tr>
                <th className="py-1 font-normal">Dice</th>
                <th className="py-1 font-normal">Partidos</th>
                <th className="py-1 font-normal">Esperado</th>
                <th className="py-1 font-normal">Pasó</th>
              </tr>
            </thead>
            <tbody className="tabular-nums text-fg">
              {text.rows.map((row) => (
                <tr key={row.label}>
                  <td className="py-1">{row.label}</td>
                  <td className="py-1">{row.n}</td>
                  <td className="py-1">{row.expected}</td>
                  <td className="py-1">{row.observed}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Por encima de 80 % la probabilidad exagera: se cumple menos de lo que dice. Usa la columna «Pasó» como
            referencia real.
          </p>
        </div>
      ) : (
        <p className="mt-2 text-muted">La medición aparece después del próximo corte.</p>
      )}
    </section>
  );
}

function RivalList({ board, failed, rows, track }: { board: ComboBoard | null; failed: boolean; rows: RivalMatch[]; track: Track | null }) {
  if (!board) return <p className="text-sm text-muted">{failed ? "No se pudo cargar la lista." : "Cargando los partidos…"}</p>;
  if (rows.length === 0) return <p className="text-sm text-muted">No hay partidos con probabilidad publicada para este día.</p>;
  const summary = summaryText(rows);
  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-surface p-4 text-sm shadow-[var(--shadow-border)]">
        <h2 className="font-display text-lg">{summary.title}</h2>
        <p className="mt-1 text-muted">{summary.body}</p>
      </section>
      {tiersOf(rows)
        .filter((tier) => tier.rows.length > 0)
        .map((tier) => (
          <section key={tier.key} className="space-y-3">
            <div>
              <h2 className="font-display text-2xl tracking-tight">
                {tier.title} <span className="text-muted">({tier.rows.length})</span>
              </h2>
              <p className="text-sm text-muted">{tier.note}</p>
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {tier.rows.map((match) => (
                <RivalCard key={match.id} match={match} track={track} />
              ))}
            </div>
          </section>
        ))}
    </div>
  );
}

function RivalCard({ match, track }: { match: RivalMatch; track: Track | null }) {
  const text = cardText(match, track);
  return (
    <article className="rounded-xl bg-surface p-4 shadow-[var(--shadow-border)]">
      <p className="text-[11px] uppercase tracking-[0.14em] text-subtle">{match.competition}</p>
      <h2 className="mt-1 font-display text-xl tracking-tight">
        {match.home} — {match.away}
      </h2>
      <p className="mt-1 text-xs text-muted">{kickLabel(match.kickoff)}</p>
      <p className="mt-3 text-base text-fg">
        <strong>{match.rival.team}</strong> marca al menos 1 gol{" "}
        <span className="text-muted">{text.side}</span>
      </p>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt className="text-[10px] uppercase tracking-wide text-subtle">Probabilidad</dt>
          <dd className="tabular-nums">{text.p}</dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase tracking-wide text-subtle">Cuota justa</dt>
          <dd className="tabular-nums">{text.fair}</dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase tracking-wide text-subtle">Pasó (histórico)</dt>
          <dd className="tabular-nums">{text.observed}</dd>
        </div>
      </dl>
      <p className="mt-2 text-xs text-muted">{text.favorite}</p>
    </article>
  );
}
