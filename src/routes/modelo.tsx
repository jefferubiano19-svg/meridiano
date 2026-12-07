import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { ExportBar } from "@/components/export-bar";
import type { ModeloBundle } from "@/lib/football/dto";
import {
  dixonRows,
  exportRows,
  fix,
  hoursSince,
  interval,
  LIGHT_CLASS,
  LIGHT_TEXT,
  lastCutText,
  lightCards,
  marketText,
  statusClass,
  statusOf,
  tables,
  tablesText,
  valueText,
  verdict,
} from "@/lib/football/modelo-page";
import { loadModelo } from "@/lib/football/pages";
import { ruleKText } from "@/lib/football/regla-k-page";
import type { Light, Review } from "@/lib/football/review";

export const Route = createFileRoute("/modelo")({ component: ModelPage });

/* Estado, mediciones y textos de esta página: src/lib/football/modelo-page.ts. Esta página solo los muestra. */

function Section({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="rounded-xl bg-surface p-5 shadow-[var(--shadow-border)]">
      <h2 className="font-display text-xl">{title}</h2>
      {note ? <p className="mt-2 text-sm leading-relaxed text-muted">{note}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function LightCard({ label, light, detail }: { label: string; light: Light; detail: string }) {
  return (
    <div className="rounded-lg bg-elevated p-4">
      <p className="text-[11px] uppercase tracking-[0.14em] text-subtle">{label}</p>
      <p className={`mt-1 font-display text-lg ${LIGHT_CLASS[light]}`}>{LIGHT_TEXT[light]}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">{detail}</p>
    </div>
  );
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-[11px] uppercase tracking-wide text-subtle">
          <tr>
            {head.map((cell) => (
              <th key={cell} className="whitespace-nowrap py-2 pr-4 font-normal">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-t border-border">
              {row.map((cell, column) => (
                <td key={column} className={`whitespace-nowrap py-2 pr-4 ${column > 0 ? "tabular-nums" : ""}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ModelPage() {
  const [bundle, setBundle] = useState<ModeloBundle | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    setNow(Date.now());
    void loadModelo()
      .then((next) => {
        if (live) setBundle(next);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, []);

  if (!bundle) {
    return <p className="text-sm text-muted">{failed ? "No se pudo cargar el modelo." : "Cargando el modelo…"}</p>;
  }

  const { lastCut, review } = bundle;
  const hours = hoursSince(lastCut, now);
  const status = statusOf(lastCut, review, hours);

  return (
    <div className="space-y-8">
      <header>
        <p className="text-[11px] uppercase tracking-[0.18em] text-subtle">Transparencia</p>
        <h1 className="mt-2 font-display text-4xl tracking-tight">Cómo estima Meridiano</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
          Las probabilidades las calcula código, sin modelo de lenguaje. Tres cortes al día (00:15, 12:00 y 17:00,
          hora de Bogotá) leen Flashscore, guardan una predicción por partido antes del inicio y, al otro día, la comparan con
          el resultado. Esta página se arma con lo que escribió el último corte.
        </p>
        <div className="mt-4">
          <ExportBar
            filename="meridiano-modelo"
            title="Modelo"
            build={() => ({
              name: "Modelo",
              headers: ["Apartado", "Detalle"],
              rows: exportRows(lastCut, review),
              note: "RPS: error de la probabilidad 1X2 (0 es perfecto; más bajo es mejor). IC 95 %: intervalo de confianza.",
            })}
          />
        </div>
      </header>

      <Section title="Estado">
        <p className={`text-sm ${statusClass(status.light)}`}>{status.text}</p>
        <p className="mt-1 text-xs text-subtle">
          {lastCutText(lastCut, hours)} Próximos: 00:15,
          12:00 y 17:00, hora de Bogotá.
        </p>
      </Section>

      <Section title="¿«Valor del día» gana?">
        <ValueSection review={review} />
      </Section>

      <Section title="Regla K (en prueba)">
        <RuleKSection ruleK={bundle.ruleK} />
      </Section>

      {bundle.stageOne ? (
        <Section title="Etapa 1 (hasta el 7 dic 2026, archivada)">
          <div className="space-y-2 text-sm leading-relaxed text-muted">
            <p>
              Desde el 7 dic 2026 a las 12:00 la medición empieza de cero con el código nuevo: las cifras de arriba son solo de
              la etapa 2. Lo anterior quedó guardado sin cambios; este es su resultado final.
            </p>
            <p>{bundle.stageOne.v2}</p>
            <p>{bundle.stageOne.k}</p>
          </div>
        </Section>
      ) : null}

      {bundle.pinnacle ? (
        <Section title="Contra el cierre de Pinnacle">
          <div className="space-y-2 text-sm leading-relaxed text-muted">
            <p>Pinnacle es la casa de margen más bajo: su cierre es la mejor estimación del precio justo. Solo ligas grandes.</p>
            <p>{bundle.pinnacle.v2}</p>
            <p>{bundle.pinnacle.k}</p>
          </div>
        </Section>
      ) : null}

      <HowSection />

      <details className="rounded-xl bg-surface p-5 shadow-[var(--shadow-border)]">
        <summary className="cursor-pointer font-display text-xl">Detalle técnico</summary>
        <p className="mt-2 text-sm text-muted">
          Mediciones automáticas de cada corte. Sirven para detectar fallas; no cambian ninguna probabilidad.
        </p>
        <div className="mt-6 space-y-8">
          {review && review.evaluation ? <Technical review={review} ev={review.evaluation} /> : null}
          <Section title="Nivel A por liga" note={bundle.dixonRule}>
            <Table head={["Liga", "Estado", "RPS modelo", "RPS tabla", "RPS cierre", "Partidos"]} rows={dixonRows(bundle.dixon)} />
          </Section>
          <SourcesSection tables={tablesText(bundle.tables)} />
        </div>
      </details>
    </div>
  );
}

function ValueSection({ review }: { review: Review | null }) {
  // Las «marcas de valor» (otra regla, más estricta) se siguen midiendo en review.json → valueResults, pero ya no se
  // muestran: llevaban −77 % y se confundían con «Valor del día», que es la que se usa.
  const text = valueText(review);
  if (!text) return <p className="text-sm text-muted">Se mide desde el próximo corte.</p>;
  return (
    <div className="space-y-2 text-sm leading-relaxed text-muted">
      <p>
        <strong className="text-fg">Veredicto:</strong> {text.verdict}
      </p>
      <p>{text.close}</p>
      <p>{text.roi}</p>
      <p>
        <strong className="text-fg">Favorito con valor (medición interna desde el 05/11/2026; ya no se muestra en la Agenda):</strong>{" "}
        {text.favorite}{" "}
        No entra en «Valor del día» hasta que tenga 100 jugados con resultado positivo.
        Con pocas apuestas este número varía muchísimo; por eso manda la comparación con el cierre.
      </p>
    </div>
  );
}

function RuleKSection({ ruleK }: { ruleK: ModeloBundle["ruleK"] }) {
  const text = ruleKText(ruleK);
  if (!text) return <p className="text-sm text-muted">Se mide desde el próximo corte.</p>;
  return (
    <div className="space-y-2 text-sm leading-relaxed text-muted">
      <p>
        <strong className="text-fg">{text.warning}</strong>
      </p>
      <p>{text.count}</p>
      <p>{text.close}</p>
      <p>{text.roi}</p>
    </div>
  );
}

function HowSection() {
  return (
    <Section title="Cómo se calcula">
      <ul className="space-y-2 text-sm leading-relaxed text-muted">
        <li>
          Cada partido recibe la probabilidad del mejor modelo que tenga datos para los dos equipos:
        </li>
        <li>
          <strong className="text-fg">Nivel A</strong>: modelo propio de cada una de 16 ligas principales, ajustado con
          sus resultados y cuotas de cierre.
        </li>
        <li>
          <strong className="text-fg">Nivel B</strong>: fuerza de ataque y defensa de cada equipo, calculada con todos
          sus resultados recientes y teniendo en cuenta contra quién los logró. Se actualiza en cada corte.
        </li>
        <li>
          <strong className="text-fg">Nivel C</strong>: respaldo con los goles recientes, cuando el equipo no tiene
          suficientes datos para el Nivel B.
        </li>
        <li>
          <strong className="text-fg">Selecciones</strong>: Elo de eloratings.net.
        </li>
        <li>
          <strong className="text-fg">Nivel M</strong>: equipos sin datos pero con cuotas: se muestra la probabilidad
          del mercado, sin el margen de la casa.
        </li>
        <li>
          <strong className="text-fg">Torneos internacionales de clubes</strong> (Champions, Libertadores, AFC…):
          el modelo no sabe cuánto vale una liga frente a otra, así que no se usa. Se muestra solo el mercado cuando el
          corte lee las cuotas; antes de eso, no hay probabilidad.
        </li>
        <li>
          <strong className="text-fg">Probabilidad publicada</strong>: con 3 o más casas, el consenso de las casas sin
          margen (en 257 partidos acertó más que mezclado con el modelo). Con solo Wplay, 80 % Wplay y 20 % modelo.
          Sin cuotas, solo el modelo.
        </li>
        <li>
          Marca de valor: solo cuando una casa paga más que el consenso de las demás (3 % o más). El modelo solo nunca
          marca valor.
        </li>
        <li>
          No entran: bajas, rotaciones ni cambio de técnico (no hay fuente estable), clasificación global en
          eliminatorias, Kings League, fútbol sala, playa y fútbol 7. Juveniles y reservas no van a la combinada.
        </li>
        <li>Ninguna probabilidad es una garantía.</li>
      </ul>
    </Section>
  );
}

function Technical({ review, ev }: { review: Review; ev: Review["evaluation"] }) {
  const rows = tables(review, ev);
  const market = marketText(review);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {lightCards(review, ev).map((card) => (
          <LightCard key={card.label} label={card.label} light={card.light} detail={card.detail} />
        ))}
      </div>
      <Section
        title="Precisión"
        note={
          <>
            RPS mide el error de la probabilidad 1X2: 0 es perfecto, más bajo es mejor. La comparación justa es en
            los mismos partidos que tienen consenso. Etapas: menos de 150 comparables, muestra insuficiente; 150 a
            499, lectura preliminar; 500 o más, medición formal.
          </>
        }
      >
        <p className="text-sm text-muted">
          Evaluados {ev.evaluated}. Comparables con consenso {ev.comparable} de {ev.goal}. RPS en esos partidos:
          modelo {fix(ev.rpsModel)}, publicada {fix(ev.rpsPublished)}, consenso {fix(ev.rpsConsensus)}.
        </p>
        <p className="mt-2 text-sm text-muted">
          Distancia publicada − consenso: {interval(ev.distance)}. {verdict(ev.distance, 150)}
        </p>
        <div className="mt-4">
          <Table head={["Nivel", "Evaluados", "RPS", "Con consenso", "Dist.", "IC 95 %"]} rows={rows.levels} />
        </div>
      </Section>

      <Section
        title="Mercado y sombras"
        note="Diferencia de RPS contra la publicada en los mismos partidos. Negativa: la variante acierta más."
      >
        <p className="text-sm text-muted">
          {market.blend}
          Wplay como mercado (publicada contra modelo solo): {market.wplay}{" "}
          {verdict(review.wplayMarket.diff, 150)}
          {market.excluded}
        </p>
        <div className="mt-4">
          <Table head={["Sombra", "Partidos", "Dif.", "IC 95 %", "Lectura"]} rows={rows.shadows} />
        </div>
      </Section>

      <Section
        title="Calibración"
        note="Probabilidad publicada del favorito contra la frecuencia con que ganó. Calibrado: las dos columnas parecidas."
      >
        <Table head={["Favorito", "Casos", "Esperado", "Real"]} rows={rows.calibration} />
      </Section>

      <Section title="Cortes de los últimos 7 días">
        <Table head={["Inicio", "Corte", "Retraso", "Predicciones", "Con consenso", "Fallos"]} rows={rows.cuts} />
      </Section>

      <Section title="Anomalías de datos">
        <ul className="space-y-2 text-sm text-muted">
          {review.anomalies.items.map((item) => (
            <li key={item.key}>
              <span className={item.count > 0 ? "text-warn" : "text-value"}>{item.count}</span> · {item.label}
              {item.examples.length ? <span className="block text-xs text-subtle">{item.examples.slice(0, 3).join(" · ")}</span> : null}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

function SourcesSection({ tables: automatic }: { tables: string | null }) {
  return (
    <Section title="Fuentes">
      <ul className="space-y-2 text-sm text-muted">
        <li>Flashscore (www y versión Lite): agenda, resultados, tablas, cuotas por casa y fichas. Se respeta su robots.txt.</li>
        <li>football-data.co.uk: resultados y cuotas de cierre para el ajuste del Nivel A.</li>
        <li>eloratings.net: Elo de selecciones.</li>
        <li>Archivo de la Liga BetPlay 2026 cargado por el usuario: solo para la sombra de temporada.</li>
        {automatic ? (
          <li>
            Tablas automáticas:{" "}
            {automatic}
          </li>
        ) : null}
      </ul>
    </Section>
  );
}
