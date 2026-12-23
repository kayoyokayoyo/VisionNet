import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type FunnelStep = {
  label: string;
  value: number;
  compareValue?: number;
  dropOffCount?: number;
  dropOffRate?: number | null;
  progressRate?: number | null;
  overallRate?: number;
  isBiggestDropOff?: boolean;
};

export function FunnelChart({
  steps,
  compareLabel,
  primaryLabel,
}: {
  steps: FunnelStep[];
  compareLabel?: string;
  primaryLabel?: string;
}) {
  const max = Math.max(
    1,
    ...steps.map((s) => Math.max(s.value, s.compareValue ?? 0)),
  );
  const showCompare = steps.some((s) => typeof s.compareValue === "number");

  return (
    <div className="space-y-3.5">
      {showCompare && (
        <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-primary" />
            {primaryLabel ?? "Sélection"}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-chart-2" />
            {compareLabel ?? "Comparaison"}
          </span>
        </div>
      )}

      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1]?.value ?? 0 : 0;
        const rate =
          s.progressRate !== undefined
            ? s.progressRate
            : i > 0 && prev > 0
              ? Math.min(100, Math.max(0, Math.round(((s.value / prev) * 100) * 10) / 10))
              : null;
        const dropCount =
          s.dropOffCount !== undefined ? s.dropOffCount : i > 0 ? Math.max(0, prev - s.value) : 0;
        const dropRate =
          s.dropOffRate !== undefined
            ? s.dropOffRate
            : i > 0 && prev > 0
              ? Math.max(0, Math.min(100, Math.round((((prev - s.value) / prev) * 100) * 10) / 10))
              : null;
        const widthPct = Math.max(s.value > 0 ? 2 : 0, (s.value / max) * 100);
        const cmpPct =
          typeof s.compareValue === "number"
            ? Math.max(s.compareValue > 0 ? 2 : 0, (s.compareValue / max) * 100)
            : 0;

        return (
          <div
            key={`${s.label}-${i}`}
            className={cn(
              "space-y-1.5 rounded-lg p-2 transition-colors",
              s.isBiggestDropOff && "border border-destructive/25 bg-destructive/5",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="flex min-w-0 items-center gap-2">
                <span className="grid size-5 shrink-0 place-items-center rounded-md bg-muted text-[11px] font-semibold tabular-nums text-muted-foreground">
                  {i + 1}
                </span>
                <span className="truncate font-medium">{s.label}</span>
                {s.isBiggestDropOff && (
                  <Badge
                    variant="destructive"
                    className="h-5 gap-1 px-1.5 text-[10px] font-medium"
                  >
                    <AlertTriangle className="size-3" />
                    Plus fort abandon
                  </Badge>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2.5 text-xs tabular-nums">
                <span className="text-sm font-semibold text-foreground">
                  {s.value.toLocaleString("fr-FR")}
                </span>
                {rate !== null && (
                  <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-medium text-emerald-700 dark:text-emerald-400">
                    {rate.toFixed(1)}%
                  </span>
                )}
                {dropRate !== null && dropCount > 0 && (
                  <span className="rounded bg-destructive/10 px-1.5 py-0.5 font-medium text-destructive">
                    −{dropCount} (−{dropRate.toFixed(1)}%)
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    s.isBiggestDropOff ? "bg-destructive/80" : "bg-primary",
                  )}
                  style={{ width: `${widthPct}%`, opacity: s.isBiggestDropOff ? 1 : Math.max(0.45, 1 - i * 0.1) }}
                />
              </div>
              {showCompare && typeof s.compareValue === "number" && (
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-chart-2 transition-all"
                      style={{ width: `${cmpPct}%` }}
                    />
                  </div>
                  <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                    {s.compareValue.toLocaleString("fr-FR")}
                  </span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
