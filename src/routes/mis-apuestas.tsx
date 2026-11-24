import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ExportBar } from "@/components/export-bar";
import { Input } from "@/components/ui/input";
import { loadModelo } from "@/lib/football/pages";
import { useAgendaToday } from "@/lib/football/use-today";
import { followedRules, myBets, useMyBets, type MyBet } from "@/lib/store/mis-apuestas";
import {
  betCardText,
  betFlags,
  betFromForm,
  betGroups,
  betsSheet,
  comparisonText,
  emptyForm,
  formFromDraft,
  formWarnings,
  houseOption,
  HOUSES,
  MARKETS,
  meridianoFrom,
  num,
  RESULTS,
  summaryText,
  type BetForm,
  type Meridiano,
  type Tally,
} from "@/lib/store/mis-apuestas-resumen";

export const Route = createFileRoute("/mis-apuestas")({ component: MisApuestasPage });

/* ---------------------------------------------------------------------------
 * «Mis apuestas»: el usuario anota sus apuestas reales y ve su resultado real contra el de Meridiano.
 * Separa las que siguieron las reglas de «Valor del día» (sola, casa indicada, cuota mínima o más) de las demás,
 * y avisa de combinadas y cuotas debajo de la mínima. Los datos quedan solo en este navegador (localStorage).
 * Resúmenes, avisos, validación y textos: src/lib/store/mis-apuestas-resumen.ts. Esta página solo los muestra.
 * ------------------------------------------------------------------------- */

function MisApuestasPage() {
  const today = useAgendaToday();
  const bets = useMyBets();
  const [form, setForm] = useState(() => emptyForm(today));
  const [meridiano, setMeridiano] = useState<Meridiano>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const draft = myBets.takeDraft();
    if (draft) setForm(formFromDraft(today, draft));
  }, [today]);

  useEffect(() => {
    let live = true;
    void loadModelo()
      .then((bundle) => {
        if (live) setMeridiano(meridianoFrom(bundle.review));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const groups = useMemo(() => betGroups(bets), [bets]);

  function submit() {
    setError(null);
    const out = betFromForm(form, today);
    if ("error" in out) return setError(out.error);
    myBets.add(out.bet);
    setForm(emptyForm(today));
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-2xl">
          <p className="text-[11px] uppercase tracking-[0.18em] text-subtle">Tu registro</p>
          <h1 className="mt-2 font-display text-4xl tracking-tight">Mis apuestas</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Anota cada apuesta real: casa, cuota, monto y resultado. Aquí se ve tu resultado de verdad y se separa
            lo que siguió las reglas de «Valor del día» (sola, en la casa indicada, a la cuota mínima o más) de lo
            que no. Los datos quedan <strong className="text-fg">solo en este navegador</strong>: si borras los datos
            del navegador se pierden; descarga el Excel para guardarlos.
          </p>
        </div>
        <ExportBar filename="meridiano-mis-apuestas" title="Mis apuestas" build={() => betsSheet(bets, groups.all)} />
      </header>

      <section className="grid gap-3 md:grid-cols-3">
        <Summary title="Todas" tally={groups.all} />
        <Summary title="Siguiendo las reglas" tally={groups.rules} tone="good" />
        <Summary title="Sin seguir las reglas" tally={groups.other} tone="warn" />
      </section>

      <Comparison text={comparisonText(meridiano, groups)} />

      <section className="rounded-xl bg-surface p-4 shadow-[var(--shadow-border)]">
        <h2 className="font-display text-lg">Anotar una apuesta</h2>
        <ValorNote form={form} />
        <BetFields form={form} setForm={setForm} />
        <FormMessages warnings={formWarnings(form)} error={error} />
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={submit} className="h-10 rounded-full bg-accent px-5 text-sm text-accent-fg">
            Guardar apuesta
          </button>
          <button
            type="button"
            onClick={() => setForm(emptyForm(today))}
            className="h-10 rounded-full bg-elevated px-4 text-sm text-fg ring-1 ring-border"
          >
            Limpiar
          </button>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg">Apuestas anotadas ({bets.length})</h2>
        {bets.length === 0 ? (
          <p className="text-sm text-muted">Todavía no hay apuestas anotadas en este navegador.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {bets.map((bet) => (
              <BetCard key={bet.id} bet={bet} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function Comparison({ text }: { text: ReturnType<typeof comparisonText> }) {
  return (
    <section className="rounded-xl bg-surface p-4 text-sm leading-relaxed text-muted shadow-[var(--shadow-border)]">
      <h2 className="font-display text-lg text-fg">Tú contra Meridiano</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>
          Meridiano, regla actual de «Valor del día» (misma cantidad a cada selección):{" "}
          {text.meridiano}
        </li>
        <li>
          Tú, siguiendo las reglas:{" "}
          {text.rules}
        </li>
        <li>
          Tú, sin seguir las reglas:{" "}
          {text.other}
        </li>
        {text.combos ? <li className="text-danger">{text.combos}</li> : null}
        {text.below ? <li className="text-danger">{text.below}</li> : null}
      </ul>
      <p className="mt-2 text-xs">
        Con menos de 100 apuestas resueltas el resultado depende sobre todo de la suerte. Con selecciones de 50 %, en
        100 apuestas hay una racha de 6 o más pérdidas seguidas el 55 % de las veces, y de 5 o más el 81 %: perder
        varias seguidas no prueba que el método falle.
      </p>
    </section>
  );
}

function ValorNote({ form }: { form: BetForm }) {
  if (!form.valor) return null;
  return (
    <p className="mt-1 text-xs text-muted">
      De «Valor del día»: casa indicada <strong className="text-fg">{form.valor.house}</strong>, cuota mínima{" "}
      <strong className="text-fg">{num(form.valor.minOdds)}</strong>, se gana{" "}
      {(form.valor.prob * 100).toFixed(1).replace(".", ",")} %. Escribe la cuota que te dio la casa.
    </p>
  );
}

function BetFields({ form, setForm }: { form: BetForm; setForm: (form: BetForm) => void }) {
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Fecha">
        <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
      </Field>
      <Field label="Partido">
        <Input value={form.match} placeholder="Local — Visita" onChange={(e) => setForm({ ...form, match: e.target.value })} />
      </Field>
      <Field label="Mercado">
        <Select value={form.market} options={MARKETS} onChange={(value) => setForm({ ...form, market: value })} />
      </Field>
      <Field label="Selección">
        <Input value={form.selection} placeholder="Ej.: Local, 1X" onChange={(e) => setForm({ ...form, selection: e.target.value })} />
      </Field>
      <Field label="Casa">
        <Select value={houseOption(form.house)} options={HOUSES} onChange={(value) => setForm({ ...form, house: value })} />
      </Field>
      <Field label="Cuota">
        <Input inputMode="decimal" value={form.oddsText} placeholder="1,85" onChange={(e) => setForm({ ...form, oddsText: e.target.value })} />
      </Field>
      <Field label="Monto (COP)">
        <Input inputMode="numeric" value={form.stake} placeholder="10000" onChange={(e) => setForm({ ...form, stake: e.target.value })} />
      </Field>
      <div className="block text-xs text-subtle">
        <span className="mb-1 block uppercase tracking-wide">Combinada</span>
        <div className="flex h-11 items-center gap-2">
          <input
            id="combo"
            type="checkbox"
            checked={form.combo}
            onChange={(e) => setForm({ ...form, combo: e.target.checked })}
            className="h-5 w-5"
          />
          <label htmlFor="combo" className="text-sm">
            Sí
          </label>
          {form.combo ? (
            <Input
              inputMode="numeric"
              value={form.legsText}
              placeholder="N.º selecciones"
              onChange={(e) => setForm({ ...form, legsText: e.target.value })}
              className="h-9"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function FormMessages({ warnings, error }: { warnings: string[]; error: string | null }) {
  return (
    <>
      {warnings.length ? (
        <ul className="mt-3 space-y-1 text-xs text-danger">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="mt-2 text-xs text-danger">{error}</p> : null}
    </>
  );
}

function BetCard({ bet }: { bet: MyBet }) {
  const text = betCardText(bet);
  return (
    <article className="rounded-xl bg-surface p-4 text-sm shadow-[var(--shadow-border)]">
      <p className="text-[11px] uppercase tracking-[0.14em] text-subtle">{text.heading}</p>
      <h3 className="mt-1 font-display text-lg tracking-tight">{bet.match}</h3>
      <p className="text-muted">
        {bet.selection ? <strong className="text-fg">{bet.selection}</strong> : null}
        {bet.selection ? " · " : ""}
        {text.details}
      </p>
      <BetFlags bet={bet} />
      <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Resultado">
        {RESULTS.map((option) => (
          <button
            key={option.key}
            type="button"
            onClick={() => myBets.update(bet.id, { result: option.key })}
            className={`h-8 rounded-full px-3 text-xs ring-1 ring-border ${bet.result === option.key ? "bg-fg text-bg" : "bg-elevated text-fg"}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className={text.tone}>{text.profit}</span>
        <button type="button" onClick={() => myBets.remove(bet.id)} className="text-xs text-muted underline underline-offset-2">
          Borrar
        </button>
      </div>
    </article>
  );
}

function BetFlags({ bet }: { bet: MyBet }) {
  const flags = betFlags(bet);
  if (flags.length) {
    return (
      <p className="mt-1 flex flex-wrap gap-1.5">
        {flags.map((flag) => (
          <span key={flag} className="rounded-full bg-elevated px-2 py-0.5 text-[11px] text-danger ring-1 ring-border">
            {flag}
          </span>
        ))}
      </p>
    );
  }
  if (!followedRules(bet)) return null;
  return (
    <p className="mt-1">
      <span className="rounded-full bg-elevated px-2 py-0.5 text-[11px] text-fg ring-1 ring-border">Siguió las reglas</span>
    </p>
  );
}

function Summary({ title, tally: t, tone }: { title: string; tally: Tally; tone?: "good" | "warn" }) {
  const text = summaryText(t);
  return (
    <div className="rounded-xl bg-surface p-4 text-sm shadow-[var(--shadow-border)]">
      <p className={`text-[11px] uppercase tracking-[0.16em] ${tone === "warn" ? "text-danger" : "text-subtle"}`}>{title}</p>
      <p className="mt-1 font-display text-2xl tabular-nums">{text.total}</p>
      <p className="text-muted">{text.counts}</p>
      <p className="text-muted">{text.staked}</p>
      {text.valor != null ? <p className="text-xs text-muted">{text.valor}</p> : null}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-xs text-subtle">
      <span className="mb-1 block uppercase tracking-wide">{label}</span>
      {children}
    </label>
  );
}

function Select({ value, options, onChange }: { value: string; options: string[]; onChange: (value: string) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-11 w-full rounded-md bg-elevated px-3 text-sm text-fg shadow-[var(--shadow-border)]"
    >
      {options.map((option) => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  );
}
