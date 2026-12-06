import { formatOdds, formatPct } from "@/lib/football/format";
import { leadOf } from "@/lib/football/ficha";
import type { ThreeWay } from "@/lib/football/types";
import { cn } from "@/lib/utils";

export function ProbabilityBar({
  p,
  fair,
  compact,
}: {
  p: ThreeWay;
  fair?: { home: number; draw: number; away: number };
  compact?: boolean;
}) {
  const lead = leadOf(p);
  const cells = [
    ["1", p.home, fair?.home],
    ["X", p.draw, fair?.draw],
    ["2", p.away, fair?.away],
  ] as const;
  return (
    <div className="space-y-2">
      <div className="flex h-2.5 gap-1">
        <span className="rounded-full bg-[#f4f5f0]" style={{ width: `${(p.home * 100).toFixed(2)}%` }} />
        <span className="rounded-full bg-[#8d9384]" style={{ width: `${(p.draw * 100).toFixed(2)}%` }} />
        <span className="rounded-full bg-[#b7c7b0]" style={{ width: `${(p.away * 100).toFixed(2)}%` }} />
      </div>
      <div className={cn("grid grid-cols-3 gap-2", compact ? "text-xs" : "text-sm")}>
        {cells.map(([label, prob, odds]) => (
          <Cell key={label} label={label} prob={prob} odds={odds} lead={label === lead} />
        ))}
      </div>
    </div>
  );
}

function Cell({ label, prob, odds, lead }: { label: string; prob: number; odds: number | undefined; lead: boolean }) {
  return (
    <div className={cn("rounded-xl px-2 py-2", lead ? "bg-[#314033] ring-1 ring-[#b7c7b0]" : "bg-elevated/90")}>
      <p className="text-[10px] uppercase tracking-wider text-subtle">{label}</p>
      <p className="font-medium tabular-nums">{formatPct(prob)}</p>
      {odds ? <p className="text-xs text-muted tabular-nums">justa {formatOdds(odds)}</p> : null}
    </div>
  );
}
