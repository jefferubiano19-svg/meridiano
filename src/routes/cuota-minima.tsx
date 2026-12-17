import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { kickLabel } from "@/lib/football/ficha";
import { CUOTA_MINIMA, cuotaRows, rowText, type CuotaRow } from "@/lib/football/cuota-minima";
import type { DayBoard } from "@/lib/football/dto";
import { boardDayLabel } from "@/lib/football/format";
import { loadDay } from "@/lib/football/pages";

export const Route = createFileRoute("/cuota-minima")({ component: CuotaMinimaPage });

/* «Cuota 1,20+»: filas y textos en src/lib/football/cuota-minima.ts. Esta página solo los muestra. */

const MIN_TEXT = CUOTA_MINIMA.toFixed(2).replace(".", ",");

function CuotaMinimaPage() {
  const [board, setBoard] = useState<DayBoard | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void loadDay({ data: {} })
      .then((next) => {
        if (live) setBoard(next);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, []);

  const rows = useMemo(() => (board ? cuotaRows(board.matches, Date.now()) : []), [board]);

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] uppercase tracking-[0.18em] text-subtle">
          {board?.day ? boardDayLabel(board.day) : "Día en Bogotá"} · partidos por jugar
        </p>
        <h1 className="mt-2 font-display text-4xl tracking-tight">Cuota {MIN_TEXT} o más</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
          Partidos de hoy que faltan por jugar en los que el favorito paga {MIN_TEXT} o más en alguna de las casas que lee
          Meridiano. Ordenados de mayor a menor probabilidad.
        </p>
      </header>

      <section className="rounded-xl bg-surface p-4 text-sm leading-relaxed text-muted shadow-[var(--shadow-border)]">
        <h2 className="font-display text-lg text-fg">Antes de apostar</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            Esto <strong className="text-fg">no es «Valor del día»</strong>: una cuota de {MIN_TEXT} o más no dice que valga la
            pena. Solo tiene valor si la casa paga <strong className="text-fg">más</strong> que la cuota justa (1 ÷ probabilidad).
          </li>
          <li>La cuota es la del último corte o cierre: revisa en la casa que siga igual antes de apostar.</li>
          <li>Cada partido por separado, nunca en combinada.</li>
        </ul>
      </section>

      <CuotaList board={board} failed={failed} rows={rows} />
    </div>
  );
}

function CuotaList({ board, failed, rows }: { board: DayBoard | null; failed: boolean; rows: CuotaRow[] }) {
  if (!board) return <p className="text-sm text-muted">{failed ? "No se pudieron cargar los partidos." : "Cargando los partidos…"}</p>;
  if (rows.length === 0) {
    return <p className="text-sm text-muted">Ahora no hay partidos por jugar con el favorito a {MIN_TEXT} o más.</p>;
  }
  return (
    <section className="space-y-3">
      <h2 className="font-display text-2xl tracking-tight">
        Partidos <span className="text-muted">({rows.length})</span>
      </h2>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((row) => (
          <CuotaCard key={row.id} row={row} />
        ))}
      </div>
    </section>
  );
}

function CuotaCard({ row }: { row: CuotaRow }) {
  const text = rowText(row);
  return (
    <article className="rounded-xl bg-surface p-4 shadow-[var(--shadow-border)]">
      <p className="text-[11px] uppercase tracking-[0.14em] text-subtle">{row.competition}</p>
      <h2 className="mt-1 font-display text-xl tracking-tight">
        <Link to={row.href} className="hover:underline">
          {row.home} — {row.away}
        </Link>
      </h2>
      <p className="mt-1 text-xs text-muted">{kickLabel(row.kickoff)}</p>
      <p className="mt-3 text-base text-fg">
        Favorito: <strong>{row.pick}</strong>
      </p>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt className="text-[10px] uppercase tracking-wide text-subtle">Probabilidad</dt>
          <dd className="tabular-nums">{text.probability}</dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase tracking-wide text-subtle">Mejor cuota</dt>
          <dd className="tabular-nums">{text.odds}</dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase tracking-wide text-subtle">Cuota justa</dt>
          <dd className="tabular-nums">{text.fair}</dd>
        </div>
      </dl>
      <p className={`mt-2 text-xs ${text.above ? "text-fg" : "text-muted"}`}>{text.edge}</p>
    </article>
  );
}
