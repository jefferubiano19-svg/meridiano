import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ExportBar } from "@/components/export-bar";
import { Input } from "@/components/ui/input";
import {
  apuestaSheet,
  comboOf,
  comboText,
  legRow,
  legsOf,
  legText,
  missingOf,
  searchMatches,
  stakeOf,
  type Combo,
  type LegRow,
} from "@/lib/football/apuesta";
import { shiftDay } from "@/lib/football/clock";
import type { MatchReading } from "@/lib/football/dto";
import { loadDay } from "@/lib/football/pages";
import { useAgendaToday } from "@/lib/football/use-today";
import { betSlip, MARKETS, useBetSlip, type Market, type SlipLeg } from "@/lib/store/bet-slip";

export const Route = createFileRoute("/apuesta")({ component: BetCheckPage });

/* ---------------------------------------------------------------------------
 * Revisar una apuesta antes de hacerla: para cada selección, la probabilidad
 * publicada de Meridiano, la cuota justa y si la casa paga más o menos de lo que
 * vale. Para una combinada, la probabilidad de acertarla completa y lo que
 * devuelve en promedio. Las selecciones se agregan desde la ficha de cada partido
 * o desde el buscador y quedan solo en este navegador. No recomienda apostar.
 * Cálculos y textos: src/lib/football/apuesta.ts. Esta página solo los muestra.
 * ------------------------------------------------------------------------- */

function BetCheckPage() {
  const today = useAgendaToday();
  const [matches, setMatches] = useState<MatchReading[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const slip = useBetSlip();
  const [stakeText, setStakeText] = useState("10000");

  useEffect(() => {
    let live = true;
    setLoading(true);
    void Promise.all([loadDay({ data: { day: today } }), loadDay({ data: { day: shiftDay(today, 1) } })])
      .then(([a, b]) => {
        if (live) setMatches([...a.matches, ...b.matches].filter((match) => match.published));
      })
      .catch(() => {
        if (live) setMatches([]);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [today]);

  const byId = useMemo(() => new Map(matches.map((match) => [match.id, match])), [matches]);
  const legs = legsOf(slip, byId);
  const missing = missingOf(slip, byId, loading);
  const found = useMemo(() => searchMatches(query, matches, legs), [query, matches, legs]);
  const rows = legs.map(legRow);
  const combo = comboOf(rows);

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] uppercase tracking-[0.18em] text-subtle">Antes de apostar</p>
        <h1 className="mt-2 font-display text-4xl tracking-tight">Revisar mi apuesta</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
          Agrega los partidos de tu boleta, elige lo que apostaste y escribe la cuota de la casa. Meridiano te dice
          cuántas veces se cumple cada selección, si la casa la paga por encima o por debajo de lo que vale y qué
          pasa al juntarlas en una combinada. También puedes agregarlos desde la ficha de cada partido con los
          botones 1 · X · 2. Tu apuesta queda solo en este navegador. No es una recomendación.
        </p>
        {rows.length ? (
          <div className="mt-4">
            <ExportBar filename="meridiano-mi-apuesta" title="Revisar mi apuesta" build={() => apuestaSheet(rows, combo)} />
          </div>
        ) : null}
      </header>

      <section className="rounded-xl bg-surface p-5 shadow-[var(--shadow-border)]">
        <h2 className="font-display text-xl">1 · Agrega los partidos</h2>
        <Input
          className="mt-3 md:max-w-md"
          placeholder={loading ? "Cargando partidos de hoy y mañana…" : "Busca un equipo (hoy o mañana)"}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Buscar partido"
        />
        <Found found={found} empty={query.trim().length >= 2 && !loading} onPick={() => setQuery("")} />
      </section>

      <Missing missing={missing} />

      {rows.length ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl">2 · Tus selecciones</h2>
            <button type="button" className="text-xs text-muted underline" onClick={() => betSlip.clear()}>
              Vaciar
            </button>
          </div>
          {rows.map((row) => (
            <LegCard key={row.leg.match.id} row={row} />
          ))}
        </section>
      ) : null}

      {rows.length > 1 ? <ComboSection combo={combo} stakeText={stakeText} setStakeText={setStakeText} /> : null}
    </div>
  );
}

function Found({ found, empty, onPick }: { found: MatchReading[]; empty: boolean; onPick: () => void }) {
  if (!found.length) {
    return empty ? <p className="mt-3 text-sm text-muted">Ningún partido de hoy o mañana con probabilidad coincide.</p> : null;
  }
  return (
    <ul className="mt-3 space-y-2">
      {found.map((match) => (
        <li key={match.id}>
          <button
            type="button"
            className="w-full rounded-lg bg-elevated px-3 py-2 text-left text-sm hover:ring-1 hover:ring-border"
            onClick={() => {
              betSlip.put(match.id, "home", `${match.home} — ${match.away}`);
              onPick();
            }}
          >
            <span className="block text-[11px] uppercase tracking-wide text-subtle">{match.competition}</span>
            {match.home} — {match.away}
            <span className="text-muted"> · {match.kickoff.slice(5, 16).replace("T", " ")}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Missing({ missing }: { missing: SlipLeg[] }) {
  if (!missing.length) return null;
  return (
    <section className="rounded-xl bg-surface p-4 text-sm text-muted shadow-[var(--shadow-border)]">
      {missing.map((item) => (
        <p key={item.id} className="flex items-center justify-between gap-3">
          <span>{item.label}: ya empezó o salió de la agenda de hoy y mañana.</span>
          <button type="button" className="text-xs underline" onClick={() => betSlip.remove(item.id)}>
            Quitar
          </button>
        </p>
      ))}
    </section>
  );
}

function LegCard({ row }: { row: LegRow }) {
  const { match, market, odds } = row.leg;
  const text = legText(row);
  const update = (change: { market?: Market; odds?: string }) => betSlip.update(match.id, change);
  return (
    <div className="rounded-xl bg-surface p-4 shadow-[var(--shadow-border)]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-wide text-subtle">{match.competition}</p>
          <p className="font-medium">
            {match.home} — {match.away}
          </p>
        </div>
        <button type="button" className="text-xs text-muted underline" onClick={() => betSlip.remove(match.id)}>
          Quitar
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          className="h-10 rounded-lg bg-elevated px-2 text-sm"
          value={market}
          onChange={(event) => update({ market: event.target.value as Market })}
          aria-label="Lo que apostaste"
        >
          {MARKETS.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
        <Input
          className="h-10 w-28"
          inputMode="decimal"
          placeholder="Cuota"
          value={odds}
          onChange={(event) => update({ odds: event.target.value })}
          aria-label="Cuota de la casa"
        />
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <Cell label="Se cumple">{text.p}</Cell>
        <Cell label="Cuota justa">{text.fair}</Cell>
        <Cell label="La casa paga">{text.odds}</Cell>
        <Cell label="Por cada $100" className={text.evClass}>
          {text.ev}
        </Cell>
      </dl>
      {text.best ? <p className="mt-2 text-xs text-muted">{text.best}</p> : null}
      {text.verdict ? <p className={`mt-2 text-xs ${text.verdict.className}`}>{text.verdict.text}</p> : null}
      {text.risky ? (
        <p className="mt-1 text-xs text-warn">Se cumple menos de 55 % de las veces: falla casi una de cada dos.</p>
      ) : null}
      {match.revisar ? (
        <p className="mt-1 text-xs text-warn">El modelo y las casas no coinciden en este partido («revisar»).</p>
      ) : null}
    </div>
  );
}

function Cell({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-wide text-subtle">{label}</dt>
      <dd className={className}>{children}</dd>
    </div>
  );
}

function ComboSection({ combo, stakeText, setStakeText }: { combo: Combo | null; stakeText: string; setStakeText: (text: string) => void }) {
  return (
    <section className="rounded-xl bg-surface p-5 shadow-[var(--shadow-border)]">
      <h2 className="font-display text-xl">3 · Si las juntas en una combinada</h2>
      {combo ? (
        <ComboResult combo={combo} stakeText={stakeText} setStakeText={setStakeText} />
      ) : (
        <p className="mt-2 text-sm text-muted">Escribe la cuota de todas las selecciones para ver el resultado.</p>
      )}
    </section>
  );
}

function ComboResult({ combo, stakeText, setStakeText }: { combo: Combo; stakeText: string; setStakeText: (text: string) => void }) {
  const text = comboText(combo, stakeOf(stakeText));
  return (
    <>
      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <ComboCell label="Acertar todas">{text.all}</ComboCell>
        <ComboCell label="Se gana">{text.oneIn}</ComboCell>
        <ComboCell label="Cuota total">{text.odds}</ComboCell>
        <ComboCell label="Cuota justa total">{text.fair}</ComboCell>
      </dl>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="stake" className="text-muted">
          Si apuestas
        </label>
        <Input id="stake" className="h-10 w-36" inputMode="numeric" value={stakeText} onChange={(event) => setStakeText(event.target.value)} />
      </div>
      <p className={`mt-3 text-sm ${text.className}`}>{text.result}</p>
      <p className="mt-2 text-xs leading-relaxed text-muted">
        Cada partido que agregas multiplica la probabilidad hacia abajo y el margen de la casa hacia arriba. Se
        asume que los partidos no dependen entre sí.
      </p>
    </>
  );
}

function ComboCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-elevated px-3 py-3">
      <dt className="text-[10px] uppercase tracking-wide text-subtle">{label}</dt>
      <dd className="mt-1 font-medium">{children}</dd>
    </div>
  );
}
