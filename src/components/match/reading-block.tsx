import { MISSING, type MatchReading } from "@/lib/football/dto";
import { bestOddsText, levelText, marketRow, metaText, spanishText, valueRows, wayText } from "@/lib/football/ficha";
import { betSlip, MARKETS, useBetSlip } from "@/lib/store/bet-slip";

/* Ficha de un partido. Textos: src/lib/football/ficha.ts (wayText y kickLabel viven allí). */


export function ReadingBlock({ match }: { match: MatchReading }) {
  const market = marketRow(match);
  return (
    <dl className="mt-3 grid gap-2 text-sm">
      <Row stack k="Probabilidad publicada" v={wayText(match.published)} />
      <Row stack k="Modelo puro" v={wayText(match.model)} />
      <Row stack k={market.k} v={market.v} />
      {match.bestOdds ? <BestOdds best={match.bestOdds} /> : null}
      <Row k="Nivel" v={levelText(match.level)} />
      <Row k="Confianza" v={match.confidence || "baja"} />
      {match.revisar ? (
        <div className="flex flex-wrap items-center gap-2">
          <dt className="text-[10px] uppercase tracking-wide text-subtle">Aviso</dt>
          <dd className="rounded-full bg-[#314033] px-2 py-0.5 text-xs text-fg ring-1 ring-[#b7c7b0]/60">revisar</dd>
        </div>
      ) : null}
      {match.value ? (
        <>
          {valueRows(match.value).map((row) => (
            <Row key={row.k} k={row.k} v={row.v} />
          ))}
          <p className="text-xs text-muted">No es una recomendación.</p>
        </>
      ) : (
        <p className="text-sm text-muted">Sin marca de valor</p>
      )}
    </dl>
  );
}

function BestOdds({ best }: { best: NonNullable<MatchReading["bestOdds"]> }) {
  const text = bestOddsText(best);
  return (
    <>
      <Row stack k={text.k} v={text.v} />
      <Row k="Margen con la mejor cuota" v={text.margin} />
    </>
  );
}

function Row({ k, v, stack = false }: { k: string; v: string; stack?: boolean }) {
  if (stack && v !== MISSING) {
    return (
      <div className="grid gap-0.5">
        <dt className="text-[10px] uppercase tracking-wide text-subtle">{k}</dt>
        <dd className="tabular-nums text-fg">{v}</dd>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <dt className="text-[10px] uppercase tracking-wide text-subtle">{k}</dt>
      <dd className="text-right tabular-nums text-fg">{v}</dd>
    </div>
  );
}

export function MatchReadingCard({
  match,
  extra,
  rank,
}: {
  match: MatchReading;
  extra?: string;
  /** Puesto en una lista (1 = mejor), si la lista lo usa. */
  rank?: { position: number; total: number } | null;
}) {
  const body = <CardBody match={match} extra={extra} rank={rank} />;
  return (
    <article className="block rounded-xl bg-surface p-4 shadow-[var(--shadow-border)]">
      {match.href ? (
        <a href={match.href} className="block">
          {body}
        </a>
      ) : (
        body
      )}
      <AddToBet match={match} />
    </article>
  );
}

function CardBody({ match, extra, rank }: { match: MatchReading; extra?: string; rank?: { position: number; total: number } | null }) {
  const spanish = spanishText(match);
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] uppercase tracking-[0.14em] text-subtle">{match.competition || MISSING}</p>
        {rank ? (
          <span
            className="shrink-0 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold tabular-nums text-accent-fg"
            title={`Puesto ${rank.position} de ${rank.total} por probabilidad`}
          >
            #{rank.position}
          </span>
        ) : null}
      </div>
      <h2 className="mt-1 font-display text-2xl tracking-tight">
        {match.home} — {match.away}
      </h2>
      {spanish ? <p className="mt-0.5 text-xs text-muted">{spanish}</p> : null}
      <p className="mt-1 text-xs text-muted">{metaText(match)}</p>
      <Badges badges={match.badges} />
      {extra ? <p className="mt-2 text-sm text-fg">{extra}</p> : null}
      <ReadingBlock match={match} />
    </>
  );
}

function Badges({ badges }: { badges: MatchReading["badges"] }) {
  if (!badges?.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {badges.map((badge) => (
        <span
          key={badge.key}
          className={`rounded-full px-2 py-0.5 text-[11px] ring-1 ${
            badge.key === "valor" ? "bg-accent text-accent-fg ring-transparent" : "bg-elevated text-fg ring-border"
          }`}
        >
          {badge.label}
        </span>
      ))}
    </div>
  );
}

/** Agregar el partido a "Mi apuesta" sin salir de la ficha. Solo partidos por jugar con probabilidad. */
export function AddToBet({ match }: { match: MatchReading }) {
  const slip = useBetSlip();
  const kick = Date.parse(match.kickoff);
  const open = match.status === "por-jugar" && (!Number.isFinite(kick) || kick > Date.now());
  if (!open || !match.published) return null;
  const chosen = slip.find((leg) => leg.id === match.id);
  const label = `${match.home} — ${match.away}`;
  return (
    <div className="mt-3 border-t border-border pt-3">
      <p className="text-[10px] uppercase tracking-wide text-subtle">Agregar a mi apuesta</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {MARKETS.slice(0, 5).map((market) => {
          const active = chosen?.market === market.key;
          return (
            <button
              key={market.key}
              type="button"
              title={market.label}
              aria-pressed={active}
              onClick={() => (active ? betSlip.remove(match.id) : betSlip.put(match.id, market.key, label))}
              className={
                active
                  ? "h-9 min-w-11 rounded-full bg-accent px-3 text-sm font-medium text-accent-fg"
                  : "h-9 min-w-11 rounded-full bg-elevated px-3 text-sm text-muted ring-1 ring-border hover:text-fg"
              }
            >
              {market.short}
            </button>
          );
        })}
        {slip.length ? (
          <a href="/apuesta" className="ml-auto text-xs text-fg underline">
            Ver mi apuesta ({slip.length})
          </a>
        ) : null}
      </div>
    </div>
  );
}
