import type { LucideIcon } from "lucide-react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer } from "recharts";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function KpiSparkCard({
  label,
  value,
  delta,
  icon: Icon,
  color,
  sparkData,
  loading,
  id,
}: {
  label: string;
  value: string | number;
  delta?: number | null;
  icon: LucideIcon;
  color: string;
  sparkData: number[];
  loading?: boolean;
  id: string;
}) {
  const chartData = sparkData.map((v, i) => ({ i, v }));
  const hasSpark = sparkData.some((v) => v > 0);
  const gradId = `spark-grad-${id}`;

  return (
    <Card className="group relative flex min-w-0 flex-col justify-between gap-2 overflow-hidden p-4 transition-colors hover:border-primary/30 sm:p-5">
      <div className="flex items-center gap-2.5">
        <div
          className="grid size-8 shrink-0 place-items-center rounded-lg"
          style={{
            backgroundColor: `color-mix(in oklch, ${color} 15%, transparent)`,
            color,
          }}
        >
          <Icon className="size-4" />
        </div>
        <span className="truncate text-xs font-medium text-muted-foreground sm:text-sm">
          {label}
        </span>
      </div>

      {loading ? (
        <div className="mt-1 space-y-2">
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-4 w-16" />
        </div>
      ) : (
        <div className="animate-fade-in mt-1 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <div className="whitespace-nowrap text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">
              {value}
            </div>
            {delta !== undefined && delta !== null ? (
              <div
                className={cn(
                  "mt-1 inline-flex items-center gap-1 text-xs font-medium tabular-nums",
                  delta > 0
                    ? "text-success"
                    : delta < 0
                      ? "text-destructive"
                      : "text-muted-foreground",
                )}
              >
                {delta > 0 ? (
                  <TrendingUp className="size-3.5 shrink-0" />
                ) : delta < 0 ? (
                  <TrendingDown className="size-3.5 shrink-0" />
                ) : null}
                <span>
                  {delta > 0 ? "+" : ""}
                  {delta.toFixed(1)}%
                </span>
              </div>
            ) : (
              <div className="mt-1 h-4" />
            )}
          </div>

          {hasSpark ? (
            <div className="h-9 w-full shrink-0 sm:h-12 sm:w-24">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={color} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={color} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <Area
                    type="monotone"
                    dataKey="v"
                    stroke={color}
                    strokeWidth={2}
                    fill={`url(#${gradId})`}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}
