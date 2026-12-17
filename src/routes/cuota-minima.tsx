import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { kickLabel, levelText } from "@/lib/football/ficha";
import { bestPicks, CUOTA_MINIMA, cuotaRows, dayFor, hasValue, MIN_HOUSES, PICKS, rowText, summaryText, type CuotaRow } from "@/lib/football/cuota-minima";
import type { DayBoard, SeisBoard } from "@/lib/football/dto";
import type { SeisPick } from "@/lib/football/seis";
import { boardDayLabel } from "@/lib/football/format";
import { loadDay, loadSeis } from "@/lib/football/pages";

export const Route = createFileRoute("/cuota-minima")({ component: CuotaMinimaPage });

/* «Cuota 1,20+»: candidatos, las 6 y textos en src/lib/football/cuota-minima.ts. Esta página solo los muestra. */

const MIN_TEXT = CUOTA_MINIMA.toFixed(2).replace(".", ",");

function CuotaMinimaPage() {
  const [which, setWhich] = useState<"hoy" | "manana">("hoy");
  const [board, setBoard] = useState<DayBoard | null>(null);
  const [failed, setFailed] = useState(false);
  const [seis, setSeis] = useState<SeisBoard | null>(null);

  useEffect(() => {
    void loadSeis()
      .then(setSeis)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let live = true;
    setBoard(null);
    setFailed(false);
    void loadDay({ data: { day: dayFor(which, Date.now()) } })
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

  const rows = useMemo(() => (board ? cuotaRows(board.matches, Date.now()) : []), [board]);
  const live = useMemo(() => bestPicks(rows), [rows]);
  // Hoy, si un corte ya dejó fija la lista, se muestra esa (es la que se mide).
  const frozen = which === "hoy" && seis?.today && seis.day === board?.day ? seis.today : null;
  const picks: (CuotaRow | SeisPick)[] = frozen ? frozen.picks : live;

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] uppercase tracking-[0.18em] text-subtle">
          {board?.day ? boardDayLabel(board.day) : "Día en Bogotá"} · partidos por jugar
        </p>
        <h1 className="mt-2 font-display text-4xl tracking-tight">
          Las {PICKS} del día a {MIN_TEXT} o más
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
          Las {PICKS} apuestas al favorito con cuota de {MIN_TEXT} o más que mejor salen del análisis completo de Meridiano.
        </p>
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

      <section className="rounded-xl bg-surface p-4 text-sm leading-relaxed text-muted shadow-[var(--shadow-border)]">
        <h2 className="font-display text-lg text-fg">Cómo se eligen</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>El favorito de cada partido según la probabilidad publicada (modelo y mercado juntos).</li>
          <li>La mejor cuota de las casas leídas es de {MIN_TEXT} o más.</li>
          <li>Hay {MIN_HOUSES} casas o más, confianza media o alta y sin aviso «revisar» (modelo y mercado no se separan más de 10 puntos).</li>
          <li>La cuota no paga más de 15 % sobre lo justo: más que eso casi siempre es una cuota vieja o mal leída.</li>
          <li>
            Primero las que la casa paga <strong className="text-fg">por encima</strong> de la cuota justa (1 ÷ probabilidad), de mayor a
            menor probabilidad. Si no alcanzan {PICKS}, se completan con las que menos pierden, marcadas «sin valor».
          </li>
        </ol>
        <p className="mt-2">
          No es «Valor del día» y todavía no está medida: no hay pruebas de que gane plata. Cada una sola, nunca en combinada, y revisa
          en la casa que la cuota siga igual.
        </p>
      </section>

      <section className="rounded-xl bg-surface p-4 text-sm leading-relaxed shadow-[var(--shadow-border)]">
        <h2 className="font-display text-lg">¿Cómo les ha ido?</h2>
        <p className="mt-2 text-muted">{seis ? summaryText(seis.summary) : "Cargando la medición…"}</p>
        <p className="mt-1 text-xs text-muted">
          La lista de cada día queda fija con el primer corte que la tiene y no se edita. Gana si el favorito gana; empate o derrota
          pierden. Con menos de 300 jugadas el resultado es sobre todo suerte.
        </p>
      </section>

      {frozen ? <p className="text-sm text-muted">Lista de hoy fija desde las {frozen.savedAt.slice(11, 16)}: es la que se mide.</p> : null}
      <PickList board={board} failed={failed} rows={rows} picks={picks} />
    </div>
  );
}

function PickList({ board, failed, rows, picks }: { board: DayBoard | null; failed: boolean; rows: CuotaRow[]; picks: (CuotaRow | SeisPick)[] }) {
  if (!board) return <p className="text-sm text-muted">{failed ? "No se pudieron cargar los partidos." : "Cargando los partidos…"}</p>;
  if (picks.length === 0) {
    return (
      <p className="text-sm text-muted">
        Ahora no hay partidos por jugar que pasen el análisis con cuota de {MIN_TEXT} o más. Las cuotas del día siguiente llegan con el
        corte de las 00:15.
      </p>
    );
  }
  const others = Math.max(0, rows.length - picks.length);
  return (
    <section className="space-y-3">
      <h2 className="font-display text-2xl tracking-tight">
        Las {picks.length} del día{" "}
        <span className="text-muted">
          ({picks.filter(hasValue).length} con valor)
        </span>
      </h2>
      {picks.length < PICKS ? (
        <p className="text-sm text-muted">
          Solo {picks.length} partidos pasan el análisis: no se completan {PICKS} con partidos que no lo pasan.
        </p>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {picks.map((row, index) => (
          <PickCard key={row.id} row={row} rank={index + 1} />
        ))}
      </div>
      {others > 0 ? <p className="text-sm text-muted">Otros {others} partidos pasan el análisis pero quedan detrás.</p> : null}
    </section>
  );
}

function PickCard({ row, rank }: { row: CuotaRow | SeisPick; rank: number }) {
  const text = rowText(row);
  const result = "result" in row ? row.result : null;
  return (
    <article className="rounded-xl bg-surface p-4 shadow-[var(--shadow-border)]">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] uppercase tracking-[0.14em] text-subtle">
          #{rank} · {row.competition}
        </p>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] ring-1 ${text.above ? "bg-accent/10 text-fg ring-accent" : "text-muted ring-border"}`}
        >
          {text.above ? "Con valor" : "Sin valor"}
        </span>
      </div>
      <h2 className="mt-1 font-display text-xl tracking-tight">
        <Link to={row.href} className="hover:underline">
          {row.home} — {row.away}
        </Link>
      </h2>
      <p className="mt-1 text-xs text-muted">{kickLabel(row.kickoff)}</p>
      <p className="mt-3 text-base text-fg">
        Apuesta: <strong>{row.pickKey === "draw" ? "Empate" : `gana ${row.pick}`}</strong>, a {text.odds}
      </p>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt className="text-[10px] uppercase tracking-wide text-subtle">Probabilidad</dt>
          <dd className="tabular-nums">{text.probability}</dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase tracking-wide text-subtle">Cuota justa</dt>
          <dd className="tabular-nums">{text.fair}</dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase tracking-wide text-subtle">Casas</dt>
          <dd className="tabular-nums">{row.houses}</dd>
        </div>
      </dl>
      <p className={`mt-2 text-xs ${text.above ? "text-fg" : "text-muted"}`}>{text.edge}</p>
      <p className="mt-1 text-xs text-muted">
        Nivel {levelText(row.level)} · confianza {row.confidence}
      </p>
      {result ? (
        <p className="mt-2 text-sm font-medium text-fg">
          {result === "gano" ? "Ganó" : "Perdió"} · {"score" in row ? row.score : ""}
        </p>
      ) : null}
    </article>
  );
}
