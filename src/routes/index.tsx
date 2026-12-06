import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ExportBar } from "@/components/export-bar";
import { MatchReadingCard } from "@/components/match/reading-block";
import { Input } from "@/components/ui/input";
import { readingsSheet } from "@/lib/export/reading-rows";
import { boardDayLabel } from "@/lib/football/format";
import type { DayBoard, MatchReading } from "@/lib/football/dto";
import { loadDay } from "@/lib/football/pages";
import { useAgendaToday } from "@/lib/football/use-today";
import { agendaView, emptyText, levelChips, oddsChips, topNote, yesterdayText, type View } from "@/lib/football/agenda-page";
import { TOP_SOURCE } from "@/lib/football/top-leagues";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  const today = useAgendaToday();
  const { board, failed } = useDayBoard(today);
  const [query, setQuery] = useState("");
  const [onlyReview, setOnlyReview] = useState(false);
  const [onlyOdds, setOnlyOdds] = useState(true);
  // 3+ casas (consenso): es lo más confiable (favorito de 65 %+ acertó 79,3 % contra 76,7 % con solo modelo).
  const [onlyConsensus, setOnlyConsensus] = useState(true);
  const [count, setCount] = useState(24);
  const [view, setView] = useState<View>("todos");
  const [level, setLevel] = useState<string>("todos");

  const filters = { view, query, level, onlyReview, onlyOdds, onlyConsensus };
  const agenda = useMemo(
    () => agendaView(board?.matches ?? [], { view, query, level, onlyReview, onlyOdds, onlyConsensus }),
    [board, view, query, level, onlyReview, onlyOdds, onlyConsensus],
  );
  const { filtered, topCount } = agenda;
  const chips = oddsChips(agenda);
  const shown = filtered.slice(0, count);

  return (
    <div className="space-y-4">
      <section className="sheet flex flex-wrap items-end justify-between gap-3 px-4 py-4 pl-5 md:px-5">
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-[0.2em] text-subtle">
            Tablero · {boardDayLabel(today)}
          </p>
          <h1 className="mt-1 font-display text-3xl leading-none tracking-tight">La ficha de cada partido</h1>
          <p className="mt-2 max-w-xl text-sm text-muted">
            Primero los que faltan por jugar, por hora. «Con cuota en casas» deja solo los partidos que una casa de
            apuestas ofrece; «Mejores ligas», los 20 de mayor nivel del día; «Nivel», cómo se calculó cada ficha. Los
            ya jugados están en Consulta.
          </p>
          <span className="mt-3 block h-0.5 w-28 rounded-full bg-[#b7c7b0]" />
        </div>
        <ExportBar
          filename="meridiano-agenda"
          title="Agenda"
          build={() =>
            readingsSheet(
              "Agenda",
              shown,
              "Partidos del día que se están mostrando. No es una promesa de resultado.",
            )
          }
        />
      </section>

      {board?.yesterday ? <Yesterday yesterday={board.yesterday} /> : null}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Qué partidos ver">
        <FilterChip
          active={view === "todos"}
          onClick={() => {
            setView("todos");
            setCount(24);
          }}
        >
          Todos los partidos
        </FilterChip>
        <FilterChip
          active={view === "top"}
          onClick={() => {
            setView("top");
            setCount(24);
          }}
        >
          {`Mejores ligas (${topCount})`}
        </FilterChip>
      </div>
      {view === "top" ? (
        <p className="max-w-3xl text-xs text-muted">
          {topNote(topCount)} {TOP_SOURCE}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2" aria-label="Filtrar por nivel">
        <span className="text-[11px] uppercase tracking-[0.2em] text-subtle">Nivel</span>
        {levelChips(agenda.levelCounts).map((item) => (
          <FilterChip
            key={item.key}
            active={level === item.key}
            onClick={() => {
              setLevel(item.key);
              setCount(24);
            }}
          >
            {item.label}
          </FilterChip>
        ))}
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <Input
          placeholder="Buscar equipo o competición"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setCount(24);
          }}
          className="md:max-w-xs"
          aria-label="Buscar equipo o competición"
        />
        <div className="flex flex-wrap gap-2">
          {view === "todos" ? (
            <>
              <FilterChip
                active={agenda.consensusFilter}
                onClick={() => {
                  setOnlyConsensus(!onlyConsensus);
                  setCount(24);
                }}
              >
                {chips.consensus}
              </FilterChip>
              <FilterChip
                active={agenda.oddsFilter}
                onClick={() => {
                  setOnlyOdds(!onlyOdds);
                  setCount(24);
                }}
              >
                {chips.odds}
              </FilterChip>
            </>
          ) : null}
          <FilterChip
            active={!onlyReview}
            onClick={() => {
              setOnlyReview(false);
              setCount(24);
            }}
          >
            Todos
          </FilterChip>
          <FilterChip
            active={onlyReview}
            onClick={() => {
              setOnlyReview(true);
              setCount(24);
            }}
          >
            revisar o valor
          </FilterChip>
        </div>
      </div>

      <MatchGrid board={board} failed={failed} shown={shown} empty={emptyText(filters)} />

      {count < filtered.length ? (
        <button
          type="button"
          onClick={() => setCount((value) => value + 24)}
          className="mx-auto flex h-11 items-center rounded-full bg-elevated px-5 text-sm text-fg"
        >
          Ver más partidos ({filtered.length - count} restantes)
        </button>
      ) : null}
    </div>
  );
}

/** Carga el tablero del día; failed si no se pudo. */
function useDayBoard(today: string): { board: DayBoard | null; failed: boolean } {
  const [board, setBoard] = useState<DayBoard | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setBoard(null);
    setFailed(false);
    void loadDay({ data: { day: today } })
      .then((next) => {
        if (live) setBoard(next);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [today]);
  return { board, failed };
}

function Yesterday({ yesterday }: { yesterday: NonNullable<DayBoard["yesterday"]> }) {
  const text = yesterdayText(yesterday);
  return (
    <section className="rounded-xl bg-surface px-4 py-3 text-sm shadow-[var(--shadow-border)]">
      <strong>Ayer ({boardDayLabel(yesterday.day)}):</strong> el favorito de cada partido ganó{" "}
      {text.hits};
      Meridiano esperaba {text.expected}.{" "}
      <span className="text-muted">{text.verdict}</span>
    </section>
  );
}

function MatchGrid({ board, failed, shown, empty }: { board: DayBoard | null; failed: boolean; shown: MatchReading[]; empty: string }) {
  if (!board) return <p className="text-sm text-muted">{failed ? "No se pudo cargar el día." : "Cargando los partidos del día…"}</p>;
  if (shown.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {shown.map((match) => (
        <MatchReadingCard key={match.id} match={match} />
      ))}
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "h-9 shrink-0 rounded-full px-3 text-xs ring-1 transition",
        active ? "bg-accent text-accent-fg ring-transparent" : "bg-elevated/70 text-muted ring-border hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}
