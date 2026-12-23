import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Full authenticated layout skeleton shown while session verification runs,
 * preventing any blank screen or jarring layout shift.
 */
export function AppShellSkeleton() {
  return (
    <div className="flex min-h-screen w-full bg-background">
      <aside className="hidden w-64 shrink-0 border-r bg-sidebar p-4 md:flex md:flex-col md:gap-6">
        <div className="flex items-center gap-2.5 px-2 py-1">
          <Skeleton className="size-7 rounded-lg" />
          <Skeleton className="h-5 w-24" />
        </div>
        <div className="space-y-2 px-1">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-2 py-1.5">
              <Skeleton className="size-4 rounded-sm" />
              <Skeleton className={cn("h-4", i % 2 === 0 ? "w-28" : "w-20")} />
            </div>
          ))}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center gap-3 border-b px-4 sm:px-8">
          <Skeleton className="size-7 rounded-md" />
          <div className="ml-auto flex items-center gap-2">
            <Skeleton className="hidden h-4 w-36 sm:block" />
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-8 sm:py-10 lg:px-10">
          <div className="space-y-2">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-4 w-72 max-w-full" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} className="gap-0 p-5">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="size-4 rounded-sm" />
                </div>
                <Skeleton className="mt-3 h-8 w-20" />
              </Card>
            ))}
          </div>
          <Card className="p-6">
            <div className="mb-4 space-y-1.5">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-3.5 w-64 max-w-full" />
            </div>
            <ChartSkeleton className="h-64" />
          </Card>
        </main>
      </div>
    </div>
  );
}

/** Subtle bar-chart silhouette skeleton for analytics cards. */
export function ChartSkeleton({ className }: { className?: string }) {
  const heights = [38, 62, 48, 78, 56, 86, 68, 92, 60, 74, 84, 52];
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex h-56 w-full items-end gap-2 rounded-lg border border-dashed bg-muted/20 p-4",
        className,
      )}
    >
      {heights.map((h, i) => (
        <Skeleton
          key={i}
          className="flex-1 rounded-t-sm rounded-b-none"
          style={{ height: `${h}%` }}
        />
      ))}
    </div>
  );
}

/** Skeleton grid matching SaaS / integration cards. */
export function CardGridSkeleton({
  count = 3,
  className,
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {Array.from({ length: count }).map((_, i) => (
        <Card key={i} className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-3.5 w-24" />
            </div>
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <div className="space-y-2 pt-2">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-2/3" />
          </div>
          <div className="flex items-center justify-between pt-2">
            <Skeleton className="h-8 w-24 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
          </div>
        </Card>
      ))}
    </div>
  );
}

/** Skeleton rows matching events, journeys, and activity logs. */
export function ListRowsSkeleton({
  count = 5,
  className,
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div className={cn("space-y-2.5", className)}>
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="flex items-center justify-between gap-4 rounded-xl border p-3.5"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Skeleton className="size-8 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className={cn("h-4", i % 2 === 0 ? "w-44 max-w-full" : "w-32 max-w-full")} />
              <Skeleton className="h-3 w-56 max-w-full" />
            </div>
          </div>
          <Skeleton className="hidden h-5 w-16 rounded-full sm:block" />
        </div>
      ))}
    </div>
  );
}
