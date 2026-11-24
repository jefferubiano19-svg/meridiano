import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { shiftDay } from "@/lib/football/clock";
import type { MatchReading } from "@/lib/football/dto";
import { ExportBar } from "@/components/export-bar";
import { kickLabel } from "@/components/match/reading-block";
import { loadDay, loadModelo } from "@/lib/football/pages";
import { useAgendaToday } from "@/lib/football/use-today";
import { MARKET_NAME, VALUE_MAX_EV, VALUE_MIN_EV } from "@/lib/football/valor";
import {
  draftOf,
  houseName,
  housesRead,
  MIN_PROB_LABEL,
  NO_RECORDS,
  nowText,
  num,
  pct,
  readNote,
  recordLines,
  recordsFrom,
  RULE_SINCE_LABEL,
  rowLabel,
  sameMatchCount,
  slipMarket,
  valorRows,
  valorSheet,
  type Now,
  type Records,
  type Row,
} from "@/lib/football/valor-page";
import { betSlip } from "@/lib/store/bet-slip";
import { myBets } from "@/lib/store/mis-apuestas";

export const Route = createFileRoute("/valor")({ component: ValorPage });

/* ---------------------------------------------------------------------------
 * «Valor del día»: selecciones de hoy y mañana donde la mejor cuota de las casas paga más de lo que vale el
 * resultado según el consenso de las casas (reglas en src/lib/football/valor.ts). Regla v2 (5 nov 2026): solo
 * resultados de 40 % o más, y además de 1X2, doble oportunidad y empate no válido. El corte guarda cada selección
 * (data/valor-registro.json) y la revisión automática la mide; la lectura de cada hora dice si sigue con valor.
 * Filas, orden y textos: src/lib/football/valor-page.ts. Esta página solo los muestra.
 * ------------------------------------------------------------------------- */

const ORDERS = [
  { key: "rank" as const, label: "Por probabilidad (1 primero)" },
  { key: "time" as const, label: "Por hora" },
];

function ValorPage() {
  const today = useAgendaToday();
  const navigate = useNavigate();
  const [matches, setMatches] = useState<MatchReading[] | null>(null);
  const [records, setRecords] = useState<Records>(NO_RECORDS);
  const [order, setOrder] = useState<"rank" | "time">("rank");

  useEffect(() => {
    let live = true;
    void Promise.all([
      loadDay({ data: { day: today } }),
      loadDay({ data: { day: shiftDay(today, 1) } }),
    ])
      .then(([a, b]) => {
        if (live) setMatches([...a.matches, ...b.matches]);
      })
      .catch(() => {
        if (live) setMatches([]);
      });
    void loadModelo()
      .then((bundle) => {
        if (live) setRecords(recordsFrom(bundle.review));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [today]);

  const rows = useMemo(() => valorRows(matches ?? [], Date.now(), order), [matches, order]);
  const anotar = (row: Row) => {
    myBets.setDraft(draftOf(row));
    void navigate({ to: "/mis-apuestas" });
  };

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] uppercase tracking-[0.18em] text-subtle">
          Cada día · hoy y mañana
        </p>
        <h1 className="mt-2 font-display text-4xl tracking-tight">Valor del día</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
          Selecciones donde la casa que mejor paga da más de lo que vale el resultado según el
          consenso de las casas (entre +{pct(VALUE_MIN_EV)} y +{pct(VALUE_MAX_EV)} por apuesta).
          Desde el {RULE_SINCE_LABEL} solo entran resultados que se
          cumplen <strong className="text-fg">{MIN_PROB_LABEL} o más</strong> de las veces, y
          se buscan también en <strong className="text-fg">doble oportunidad</strong> (dos
          resultados a la vez) y <strong className="text-fg">empate no válido</strong> (si empata,
          se devuelve lo apostado). No es una recomendación: la decisión sobre apostar se toma al
          llegar a 300 selecciones resueltas.
        </p>
        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Orden">
          {ORDERS.map((option) => (
            <button
              key={option.key}
              type="button"
              role="tab"
              aria-selected={order === option.key}
              onClick={() => setOrder(option.key)}
              className={`h-9 rounded-full px-4 text-sm ring-1 ring-border ${order === option.key ? "bg-fg text-bg" : "bg-elevated text-fg"}`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="mt-2 max-w-2xl text-xs text-muted">
          #1 es la selección con más probabilidad de ganarse entre las que siguen con valor. Cada
          selección nueva llega por correo y la cuota se revisa cada hora. Juntarlas en combinada
          multiplica las probabilidades hacia abajo.
        </p>
        <div className="mt-4">
          <ExportBar filename="meridiano-valor-del-dia" title="Valor del día" build={() => valorSheet(rows, records.v2)} />
        </div>
      </header>

      <RecordsSection records={records} />
      <HowTo />
      <PickList matches={matches} rows={rows} onDraft={anotar} />
    </div>
  );
}

function RecordsSection({ records }: { records: Records }) {
  const text = recordLines(records);
  return (
    <section className="rounded-xl bg-surface p-4 text-sm shadow-[var(--shadow-border)]">
      <h2 className="font-display text-lg">¿Han ganado hasta ahora?</h2>
      <div className="mt-2 space-y-2 text-muted">
        <p>
          <strong className="text-fg">Regla actual</strong> (desde el{" "}
          {RULE_SINCE_LABEL}, la prueba limpia):{" "}
          {text.v2}
        </p>
        {text.lines.length ? (
          <ul className="list-disc space-y-0.5 pl-5 text-xs">
            {text.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : null}
        <p className="text-xs">
          Antes de la regla, las de {MIN_PROB_LABEL} o más:{" "}
          {text.before}. Todas las selecciones desde el
          18/10:{" "}
          {text.all}
          .
        </p>
      </div>
    </section>
  );
}

function HowTo() {
  return (
    <section className="rounded-xl bg-surface p-4 text-sm leading-relaxed text-muted shadow-[var(--shadow-border)]">
      <h2 className="font-display text-lg text-fg">Cómo usarlo</h2>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>
          Busca el partido en la casa indicada (no en otra) y el mercado indicado: resultado,
          doble oportunidad o empate no válido.
        </li>
        <li>
          Apuesta solo si esa casa paga la cuota mínima o más. Si paga menos, ya no tiene valor:
          no se apuesta.
        </li>
        <li>
          <strong className="text-fg">Cada selección sola, nunca en combinada</strong>, una por
          partido y siempre la misma cantidad pequeña.
        </li>
        <li>
          Aun con 40 % o más se pierden varias: el valor aparece después de muchas apuestas
          iguales.
        </li>
      </ol>
    </section>
  );
}

function PickList({ matches, rows, onDraft }: { matches: MatchReading[] | null; rows: Row[]; onDraft: (row: Row) => void }) {
  if (matches == null) return <p className="text-sm text-muted">Cargando partidos de hoy y mañana…</p>;
  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted">
        Hoy y mañana no hay ninguna selección de {MIN_PROB_LABEL} o más con valor. No apostar
        también es una decisión válida: es lo que dice la regla.
      </p>
    );
  }
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {rows.map((row) => (
        <PickCard
          key={`${row.match.id}-${row.pick.market}-${row.pick.outcomeIndex}`}
          row={row}
          sameMatch={sameMatchCount(rows, row)}
          onDraft={onDraft}
        />
      ))}
    </div>
  );
}

function Stat({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-wide text-subtle">{label}</dt>
      <dd className={className}>{children}</dd>
    </div>
  );
}

function PickCard({ row, sameMatch, onDraft }: { row: Row; sameMatch: number; onDraft: (row: Row) => void }) {
  const { match, pick, now, rank, total } = row;
  return (
    <article className={`rounded-xl bg-surface p-4 shadow-[var(--shadow-border)] ${now && !now.still ? "opacity-60" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] uppercase tracking-[0.14em] text-subtle">
          {match.competition}
        </p>
        {rank ? (
          <span
            className="shrink-0 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold tabular-nums text-accent-fg"
            title={`Puesto ${rank} de ${total} por probabilidad de ganarse`}
          >
            #{rank}
          </span>
        ) : null}
      </div>
      <h2 className="mt-1 font-display text-xl tracking-tight">
        {match.home} — {match.away}
      </h2>
      <p className="mt-1 text-xs text-muted">{kickLabel(match.kickoff)}</p>
      <p className="mt-3 text-[11px] uppercase tracking-wide text-subtle">
        {MARKET_NAME[pick.market]}
      </p>
      <p className="text-base text-fg">
        <strong>{rowLabel(row)}</strong>
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <Stat label="Se gana">
          {pct(pick.prob)}
          {pick.market === "dnb" ? (
            <span className="text-xs text-muted">
              {" "}
              · empate {pct(pick.pDraw)} (se devuelve)
            </span>
          ) : null}
        </Stat>
        <Stat label="Cuota justa">{num(pick.fair)}</Stat>
        <Stat label="Mejor cuota">
          {num(pick.odds)} · {houseName(pick.house)}
        </Stat>
        <Stat label="Cuota mínima" className="text-value">{num(pick.minOdds)}</Stat>
        <Stat label="Por cada $100" className="text-value">+${(pick.ev * 100).toFixed(1).replace(".", ",")}</Stat>
        <Stat label="Casas leídas">{housesRead(row)}</Stat>
      </dl>
      <div className="mt-3 rounded-lg bg-elevated p-3 text-xs leading-relaxed text-fg ring-1 ring-border">
        <p>
          <strong>
            Solo en {houseName(pick.house)}, mercado «{MARKET_NAME[pick.market]}», a{" "}
            {num(pick.minOdds)} o más.
          </strong>{" "}
          En otra casa o con menos cuota ya no tiene valor: no se apuesta.
        </p>
        <p className="mt-1">
          <strong>Sola, nunca en combinada.</strong> El valor medido es de apuestas
          sueltas.
        </p>
        {sameMatch > 1 ? (
          <p className="mt-1">
            <strong>
              Este partido tiene {sameMatch} selecciones: juega solo una (la de puesto más
              alto).
            </strong>
          </p>
        ) : null}
      </div>
      {now ? <NowLine now={now} /> : null}
      <p className="mt-2 text-xs text-muted">{readNote(row)}</p>
      <PickActions row={row} onDraft={onDraft} />
    </article>
  );
}

function NowLine({ now }: { now: Now }) {
  const text = nowText(now);
  return (
    <p className={`mt-2 rounded-lg px-3 py-2 text-xs ${now.still ? "bg-elevated text-fg" : "bg-elevated text-danger"}`}>
      <strong>{text.title}</strong> {text.body}
    </p>
  );
}

function PickActions({ row, onDraft }: { row: Row; onDraft: (row: Row) => void }) {
  const slip = slipMarket(row.pick);
  const { match } = row;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className="h-9 rounded-full bg-accent px-3 text-xs text-accent-fg" onClick={() => onDraft(row)}>
        Anotar mi apuesta
      </button>
      {slip ? (
        <button
          type="button"
          className="mt-3 h-9 rounded-full bg-elevated px-3 text-xs text-fg ring-1 ring-border"
          onClick={() => betSlip.put(match.id, slip, `${match.home} — ${match.away}`)}
        >
          Revisar en Apuesta
        </button>
      ) : null}
    </div>
  );
}
