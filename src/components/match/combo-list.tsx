import { useEffect, useMemo, useState } from "react";
import { ExportBar } from "@/components/export-bar";
import { MatchReadingCard } from "@/components/match/reading-block";
import { readingsSheet } from "@/lib/export/reading-rows";
import {
  extraText,
  frozenText,
  groupsOf,
  headingText,
  historyRows,
  JOINT_NOTE,
  jointText,
  listMatches,
  poolText,
  ranksOf,
  sheetNote,
  strongText,
  withRankColumns,
  type Mode,
  type Order,
  type Which,
} from "@/lib/football/combo-page";
import { MISSING, type ComboBoard, type ComboMatch } from "@/lib/football/dto";
import { loadCombo } from "@/lib/football/pages";

/* «Partido hoy» y «Partido»: puestos, grupos, textos y orden en src/lib/football/combo-page.ts. */

const MODES = [
  { key: "seguro" as const, label: "Favorito o empate (más seguro)" },
  { key: "gana" as const, label: "Gana el favorito" },
];
const ORDERS = [
  { key: "rank" as const, label: "Por probabilidad (1 a 20)" },
  { key: "time" as const, label: "Por hora" },
];

/** Carga la lista del día (hoy o mañana); failed si no se pudo. */
function useComboBoard(which: Which): { board: ComboBoard | null; failed: boolean } {
  const [board, setBoard] = useState<ComboBoard | null>(null);
  const [failed, setFailed] = useState(false);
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
  return { board, failed };
}

export function ComboList({ which }: { which: Which }) {
  const { board, failed } = useComboBoard(which);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<Order>("rank");
  // «Seguro»: cada partido como «favorito o empate» (doble oportunidad). Es lo que más se acierta.
  const [mode, setMode] = useState<Mode>("seguro");
  const ranks = useMemo(() => ranksOf(board?.matches ?? [], mode), [board, mode]);
  const matches = useMemo(() => (board ? listMatches(board.matches, query, order, ranks) : []), [board, query, order, ranks]);

  return (
    <div className="space-y-8">
      <ComboHeader which={which} board={board} matches={matches} ranks={ranks} />

      {!board ? (
        <p className="text-sm text-muted">{failed ? "No se pudo cargar la lista." : "Cargando los partidos…"}</p>
      ) : (
        <ComboBody
          which={which}
          board={board}
          matches={matches}
          ranks={ranks}
          mode={mode}
          setMode={setMode}
          order={order}
          setOrder={setOrder}
          query={query}
          setQuery={setQuery}
        />
      )}
    </div>
  );
}

function ComboHeader({ which, board, matches, ranks }: { which: Which; board: ComboBoard | null; matches: ComboMatch[]; ranks: Map<string, number> }) {
  const heading = headingText(which, board?.day ?? "");
  return (
    <header>
      <p className="text-[11px] uppercase tracking-[0.18em] text-subtle">{heading.kicker}</p>
      <h1 className="mt-2 font-display text-4xl tracking-tight">{heading.title}</h1>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
        Lista de hasta 20 partidos individuales de {heading.dayWord}, cada uno con su
        probabilidad. No es una apuesta combinada. Entran solo partidos que una casa ofrece y se
        eligen los de favorito más probable. El lado de cada fila es el más probable según la probabilidad
        publicada (mercado y modelo juntos). Si falta, dice {MISSING}.
      </p>
      {board ? (
        <div className="mt-4">
          <ExportBar
            filename={which === "hoy" ? "meridiano-combo" : "meridiano-manana"}
            title={which === "hoy" ? "Partido hoy" : "Partido"}
            build={() => withRankColumns(readingsSheet("Partidos", matches, sheetNote(board.joint)), matches, ranks)}
          />
        </div>
      ) : null}
    </header>
  );
}

interface BodyProps {
  which: Which;
  board: ComboBoard;
  matches: ComboMatch[];
  ranks: Map<string, number>;
  mode: Mode;
  setMode: (mode: Mode) => void;
  order: Order;
  setOrder: (order: Order) => void;
  query: string;
  setQuery: (query: string) => void;
}

function ComboBody({ which, board, matches, ranks, mode, setMode, order, setOrder, query, setQuery }: BodyProps) {
  return (
    <>
      {board.frozen ? <FrozenSection board={board} frozen={board.frozen} mode={mode} /> : null}
      <PoolSection board={board} />
      {which === "hoy" ? <HistorySection history={board.history} /> : null}
      <Tabs label="Qué se apuesta en cada partido" options={MODES} value={mode} onChange={setMode} active="bg-accent text-accent-fg" />
      <Tabs label="Orden de la lista" options={ORDERS} value={order} onChange={setOrder} active="bg-fg text-bg" />
      <p className="-mt-2 text-xs text-muted">
        «Favorito o empate» (doble oportunidad) es lo que más se acierta: cuando Meridiano dijo 85–90 %, pasó el 89 %; cuando
        dijo 90–95 %, el 94 % (1.917 partidos ya jugados). La casa lo paga poco: compara con la cuota justa.{" "}
        #1 es el partido cuyo resultado más probable tiene la probabilidad más alta de la lista; #{board.matches.length} el
        más bajo. Más alto no significa que pague más: la cuota de esos favoritos suele ser baja.
      </p>
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Filtrar equipo o liga"
        aria-label="Filtrar equipo o liga"
        className="h-11 w-full max-w-xs rounded-lg bg-elevated px-3 text-sm outline-none"
      />
      {groupsOf(matches).map((group) => (
        <section key={group.key} className="space-y-3">
          <div>
            <h2 className="font-display text-2xl tracking-tight">
              {group.title} <span className="text-muted">({group.list.length})</span>
            </h2>
            <p className="text-sm text-muted">{group.note}</p>
          </div>
          <div className={`grid gap-3 md:grid-cols-2 ${group.key === "debiles" ? "opacity-80" : ""}`}>
            {group.list.map((match) => (
              <ComboCard key={match.id} match={match} ranks={ranks} total={board.matches.length} mode={mode} />
            ))}
          </div>
        </section>
      ))}
      {matches.length === 0 ? <p className="text-sm text-muted">Ningún partido coincide con el filtro.</p> : null}
    </>
  );
}

function ComboCard({ match, ranks, total, mode }: { match: ComboMatch; ranks: Map<string, number>; total: number; mode: Mode }) {
  const position = ranks.get(match.id);
  return (
    <MatchReadingCard match={match} rank={position != null ? { position, total } : null} extra={extraText(match, mode)} />
  );
}

function FrozenSection({ board, frozen, mode }: { board: ComboBoard; frozen: NonNullable<ComboBoard["frozen"]>; mode: Mode }) {
  const strong = strongText(board.matches, mode);
  return (
    <section className="rounded-xl bg-surface p-5 shadow-[var(--shadow-border)]">
      <h2 className="font-display text-xl">Lista fija de hoy</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        Publicada a las {frozen.savedAt.slice(11, 16)} y no cambia en el día: los partidos que ya empezaron
        siguen en la lista y se marcan ✔ o ✘ al terminar.
      </p>
      <p className="mt-2 text-base">{frozenText(frozen, mode)}</p>
      {strong ? <p className="mt-1 text-sm text-muted">{strong}</p> : null}
    </section>
  );
}

function PoolSection({ board }: { board: ComboBoard }) {
  const n = board.matches.length;
  return (
    <section className="rounded-xl bg-surface p-5 shadow-[var(--shadow-border)]">
      <h2 className="font-display text-xl">{n} partidos, cada uno por separado</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        {poolText(board)}{" "}
        Aquí se listan los {n} con el favorito más probable, numerados de 1 a {n} por
        probabilidad y separados en «confiables» (favorito de 60 % o más) y «menos seguros». Cada
        probabilidad es de ese partido solo.
      </p>
      <dl className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg bg-elevated px-3 py-3">
          <dt className="text-[10px] uppercase tracking-wide text-subtle">Partidos</dt>
          <dd className="mt-1 font-medium tabular-nums">{n}</dd>
        </div>
        <div className="rounded-lg bg-elevated px-3 py-3">
          <dt className="text-[10px] uppercase tracking-wide text-subtle">Probabilidad conjunta</dt>
          <dd className="mt-1 font-medium tabular-nums">{jointText(board.joint)}</dd>
        </div>
      </dl>
      <p className="mt-4 text-sm text-muted">{JOINT_NOTE}</p>
    </section>
  );
}

function HistorySection({ history }: { history: ComboBoard["history"] }) {
  return (
    <section className="rounded-xl bg-surface p-5 shadow-[var(--shadow-border)]">
      <h2 className="font-display text-xl">¿Cómo le fue a esta lista los días anteriores?</h2>
      {history && history.length ? (
        <>
          <table className="mt-3 w-full max-w-lg text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wide text-subtle">
              <tr>
                <th className="py-1 font-normal">Día</th>
                <th className="py-1 font-normal">Gana el favorito</th>
                <th className="py-1 font-normal">Esperado</th>
                <th className="py-1 font-normal">Favorito o empate</th>
                <th className="py-1 font-normal">Confiables (60 %+)</th>
                <th className="py-1 font-normal">Sin resultado</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {historyRows(history).map((row) => (
                <tr key={row.day}>
                  {row.cells.map((cell, index) => (
                    <td key={index} className="py-1">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted">
            Lista guardada en la madrugada de cada día (corte de la noche). «Esperado» es la suma de las probabilidades
            de la lista: si se acerca a lo acertado, los porcentajes dicen la verdad. Ninguna lista acierta las 20.
          </p>
        </>
      ) : (
        <p className="mt-2 text-sm text-muted">
          Las listas se guardan desde el 4 de noviembre de 2026; el primer resultado aparece al día siguiente.
        </p>
      )}
    </section>
  );
}

function Tabs<K extends string>({
  label,
  options,
  value,
  onChange,
  active,
}: {
  label: string;
  options: { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
  active: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          role="tab"
          aria-selected={value === option.key}
          onClick={() => onChange(option.key)}
          className={`h-9 rounded-full px-4 text-sm ring-1 ring-border ${value === option.key ? active : "bg-elevated text-fg"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
