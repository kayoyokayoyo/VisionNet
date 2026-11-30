import type { FlowData } from "@/lib/analytics";

const COL_LABELS = ["Source", "Acquisition", "Activation", "Conversion"];

const KIND_COLOR: Record<string, string> = {
  source: "var(--chart-1)",
  signup: "var(--chart-2)",
  active: "var(--chart-3)",
  paid: "var(--chart-4, #22c55e)",
  cancelled: "var(--chart-5, #f97316)",
  dropoff: "var(--muted-foreground)",
  visit: "var(--chart-1)",
};

const KIND_BG: Record<string, string> = {
  source: "bg-chart-1/15",
  signup: "bg-chart-2/15",
  active: "bg-chart-3/15",
  paid: "bg-green-500/15",
  cancelled: "bg-orange-500/15",
  dropoff: "bg-muted/60",
  visit: "bg-chart-1/10",
};

function pct(val: number, total: number) {
  if (total === 0) return "0%";
  return `${Math.round(Math.min(100, (val / total) * 100))}%`;
}

export function FlowMap({ data }: { data: FlowData }) {
  const { nodes, links, totalVisits, totalUsers } = data;
  if (!links.length) return null;

  // Group nodes per column
  const cols: { node: (typeof nodes)[number]; idx: number; inflow: number; outflow: number }[][] = [[], [], [], []];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    const col = Math.min(n.col, 3);
    const inflow = links.filter((l) => l.target === i).reduce((s, l) => s + l.value, 0);
    const outflow = links.filter((l) => l.source === i).reduce((s, l) => s + l.value, 0);
    cols[col]!.push({ node: n, idx: i, inflow, outflow });
  }

  const totalForCol = (col: number) =>
    cols[col]!.reduce((s, { inflow, outflow }) => s + Math.max(inflow, outflow), 0);

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
        <span>
          <span className="font-semibold tabular-nums text-foreground">{totalVisits}</span> visite{totalVisits !== 1 ? "s" : ""}
        </span>
        <span>·</span>
        <span>
          <span className="font-semibold tabular-nums text-foreground">{totalUsers}</span> utilisateur{totalUsers !== 1 ? "s" : ""} attribué{totalUsers !== 1 ? "s" : ""}
        </span>
      </div>

      {/* Column headers */}
      <div className="grid grid-cols-4 gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {COL_LABELS.map((label, i) => (
          <div key={label} className={i === 0 ? "" : "text-center"}>
            {label}
          </div>
        ))}
      </div>

      {/* Flow rows — one row per unique source node */}
      <div className="space-y-6">
        {cols[0]!.map(({ node: srcNode, idx: srcIdx }) => {
          // Find all paths from this source
          const srcLinks = links.filter((l) => l.source === srcIdx);
          if (!srcLinks.length) return null;

          const srcTotal = srcLinks.reduce((s, l) => s + l.value, 0);
          const colTotal0 = totalForCol(0) || 1;

          return (
            <div key={srcIdx} className="space-y-2">
              {/* Source row */}
              <div className="grid grid-cols-4 items-start gap-2">
                {/* Col 0 — Source */}
                <FlowNodeCard
                  name={srcNode.name}
                  kind={srcNode.kind ?? "source"}
                  value={srcTotal}
                  pctLabel={pct(srcTotal, colTotal0)}
                  barPct={Math.min(100, (srcTotal / colTotal0) * 100)}
                />

                {/* Col 1 — Acquisition */}
                <div className="space-y-1.5">
                  {srcLinks.map((sl) => {
                    const col1Node = nodes[sl.target];
                    if (!col1Node || col1Node.col !== 1) return null;
                    const col2Links = links.filter((l) => l.source === sl.target);
                    return (
                      <FlowNodeCard
                        key={sl.target}
                        name={col1Node.name}
                        kind={col1Node.kind ?? "signup"}
                        value={sl.value}
                        pctLabel={pct(sl.value, srcTotal)}
                        barPct={Math.min(100, (sl.value / srcTotal) * 100)}
                        sub={col2Links.length === 0}
                      />
                    );
                  })}
                </div>

                {/* Col 2 — Activation */}
                <div className="space-y-1.5">
                  {srcLinks.flatMap((sl) => {
                    const col1Total = sl.value;
                    return links
                      .filter((l) => l.source === sl.target && nodes[l.target]?.col === 2)
                      .map((l2) => {
                        const col2Node = nodes[l2.target];
                        if (!col2Node) return null;
                        return (
                          <FlowNodeCard
                            key={l2.target}
                            name={col2Node.name}
                            kind={col2Node.kind ?? "active"}
                            value={l2.value}
                            pctLabel={pct(l2.value, col1Total)}
                            barPct={Math.min(100, (l2.value / col1Total) * 100)}
                          />
                        );
                      });
                  })}
                </div>

                {/* Col 3 — Conversion */}
                <div className="space-y-1.5">
                  {srcLinks.flatMap((sl) =>
                    links
                      .filter((l) => l.source === sl.target && nodes[l.target]?.col === 2)
                      .flatMap((l2) => {
                        const col2Total = l2.value;
                        return links
                          .filter((l) => l.source === l2.target && nodes[l.target]?.col === 3)
                          .map((l3) => {
                            const col3Node = nodes[l3.target];
                            if (!col3Node) return null;
                            return (
                              <FlowNodeCard
                                key={l3.target}
                                name={col3Node.name}
                                kind={col3Node.kind ?? "paid"}
                                value={l3.value}
                                pctLabel={pct(l3.value, col2Total)}
                                barPct={Math.min(100, (l3.value / col2Total) * 100)}
                              />
                            );
                          });
                      }),
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FlowNodeCard({
  name,
  kind,
  value,
  pctLabel,
  barPct,
  sub = false,
}: {
  name: string;
  kind: string;
  value: number;
  pctLabel: string;
  barPct: number;
  sub?: boolean;
}) {
  const color = KIND_COLOR[kind] ?? "var(--chart-1)";
  const opacity = sub ? "opacity-50" : "";
  return (
    <div className={`rounded-md border p-2.5 text-xs ${opacity}`}>
      <div className="flex items-center justify-between gap-1 font-medium leading-tight">
        <span className="min-w-0 truncate">{name}</span>
        <span className="shrink-0 tabular-nums text-muted-foreground">{pctLabel}</span>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full transition-all"
            style={{ width: `${barPct}%`, background: color }}
          />
        </div>
        <span className="shrink-0 font-semibold tabular-nums text-foreground">
          {value}
        </span>
      </div>
    </div>
  );
}
