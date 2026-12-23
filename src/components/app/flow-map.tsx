import { useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import type { FlowData, FlowLink, FlowNode } from "@/lib/analytics";
import { Button } from "@/components/ui/button";

const COL_LABELS = ["Source", "Acquisition", "Activation", "Conversion"];

const KIND_HEX: Record<string, string> = {
  source: "#6366f1",
  visit: "#6366f1",
  signup: "#06b6d4",
  active: "#10b981",
  paid: "#22c55e",
  cancelled: "#f97316",
  dropoff: "#94a3b8",
};

const LEGEND_ITEMS = [
  { kind: "source", label: "Source" },
  { kind: "signup", label: "Compte créé" },
  { kind: "active", label: "Activé" },
  { kind: "paid", label: "Abonné actif" },
  { kind: "cancelled", label: "Annulé" },
  { kind: "dropoff", label: "Perte / Arrêt" },
];

function pct(val: number, total: number) {
  if (total <= 0) return "0%";
  const p = Math.min(100, (val / total) * 100);
  return `${p >= 10 || p === 0 ? Math.round(p) : p.toFixed(1)}%`;
}

type NodeLayout = {
  idx: number;
  node: FlowNode;
  col: number;
  x: number;
  y: number;
  w: number;
  h: number;
  value: number;
  color: string;
};

type LinkLayout = {
  id: string;
  link: FlowLink;
  sy0: number;
  sy1: number;
  ty0: number;
  ty1: number;
  sx: number;
  tx: number;
  path: string;
  sColor: string;
  tColor: string;
};

type HoverTarget =
  | { type: "node"; idx: number }
  | { type: "link"; link: LinkLayout }
  | null;

export function FlowMap({
  data,
  topPages,
}: {
  data: FlowData;
  topPages?: { path: string; views: number }[];
}) {
  const { nodes, links, totalVisits, totalUsers, sources } = data;
  const [hovered, setHovered] = useState<HoverTarget>(null);
  const [selectedNode, setSelectedNode] = useState<number | null>(null);

  const layout = useMemo(() => {
    if (!nodes.length || !links.length) return null;

    const width = 940;
    const padLeft = 155;
    const padRight = 175;
    const padTop = 64;
    const padBottom = 24;
    const nodeW = 14;
    const nodeGap = 46;
    const minNodeH = 24;

    const colXs = [0, 1, 2, 3].map(
      (c) => padLeft + (c * (width - padLeft - padRight - nodeW)) / 3,
    );

    // Compute value of each node = max(inflow, outflow)
    const nodeValues = nodes.map((_, i) => {
      const inflow = links.filter((l) => l.target === i).reduce((s, l) => s + l.value, 0);
      const outflow = links.filter((l) => l.source === i).reduce((s, l) => s + l.value, 0);
      return Math.max(inflow, outflow);
    });

    // Group and sort nodes per column (positive stages first, dropoffs at bottom)
    const colIndices: number[][] = [[], [], [], []];
    nodes.forEach((n, i) => {
      if (nodeValues[i]! <= 0) return;
      colIndices[Math.min(n.col, 3)]!.push(i);
    });
    for (const arr of colIndices) {
      arr.sort((a, b) => {
        const ka = nodes[a]!.kind === "dropoff" ? 1 : 0;
        const kb = nodes[b]!.kind === "dropoff" ? 1 : 0;
        if (ka !== kb) return ka - kb;
        return (nodeValues[b] ?? 0) - (nodeValues[a] ?? 0);
      });
    }

    // Determine scale so tallest column fits cleanly
    const maxColVal = Math.max(
      1,
      ...colIndices.map((arr) => arr.reduce((s, i) => s + nodeValues[i]!, 0)),
    );
    const maxColCount = Math.max(1, ...colIndices.map((arr) => arr.length));
    const targetDataHeight = Math.max(200, maxColCount * 36);
    const pxPerUnit = targetDataHeight / maxColVal;

    // Height of each column to center vertically
    const colHeights = colIndices.map((arr) => {
      if (!arr.length) return 0;
      const sumH = arr.reduce((s, i) => s + Math.max(minNodeH, nodeValues[i]! * pxPerUnit), 0);
      return sumH + (arr.length - 1) * nodeGap;
    });
    const innerHeight = Math.max(240, ...colHeights);
    const totalHeight = padTop + innerHeight + padBottom;

    const nodeMap = new Map<number, NodeLayout>();
    colIndices.forEach((arr, c) => {
      const colH = colHeights[c]!;
      let curY = padTop + (innerHeight - colH) / 2;
      for (const idx of arr) {
        const val = nodeValues[idx]!;
        const h = Math.max(minNodeH, val * pxPerUnit);
        const n = nodes[idx]!;
        nodeMap.set(idx, {
          idx,
          node: n,
          col: c,
          x: colXs[c]!,
          y: curY,
          w: nodeW,
          h,
          value: val,
          color: KIND_HEX[n.kind ?? "source"] ?? "#6366f1",
        });
        curY += h + nodeGap;
      }
    });

    // Sort links to minimize crossings: by source Y then target Y
    const sortedLinks = [...links].sort((a, b) => {
      const sa = nodeMap.get(a.source)?.y ?? 0;
      const sb = nodeMap.get(b.source)?.y ?? 0;
      if (sa !== sb) return sa - sb;
      return (nodeMap.get(a.target)?.y ?? 0) - (nodeMap.get(b.target)?.y ?? 0);
    });

    const srcOffsets = new Map<number, number>();
    const tgtOffsets = new Map<number, number>();
    // Compute total outgoing & incoming per node to scale thickness proportionally inside node height
    const srcTotals = new Map<number, number>();
    const tgtTotals = new Map<number, number>();
    for (const l of sortedLinks) {
      srcTotals.set(l.source, (srcTotals.get(l.source) ?? 0) + l.value);
      tgtTotals.set(l.target, (tgtTotals.get(l.target) ?? 0) + l.value);
    }

    const linkLayouts: LinkLayout[] = [];
    for (const l of sortedLinks) {
      const sNode = nodeMap.get(l.source);
      const tNode = nodeMap.get(l.target);
      if (!sNode || !tNode || l.value <= 0) continue;

      const sTot = srcTotals.get(l.source) || 1;
      const tTot = tgtTotals.get(l.target) || 1;
      const sThick = (l.value / sTot) * sNode.h;
      const tThick = (l.value / tTot) * tNode.h;

      const sy0 = sNode.y + (srcOffsets.get(l.source) ?? 0);
      const sy1 = sy0 + sThick;
      srcOffsets.set(l.source, (srcOffsets.get(l.source) ?? 0) + sThick);

      const ty0 = tNode.y + (tgtOffsets.get(l.target) ?? 0);
      const ty1 = ty0 + tThick;
      tgtOffsets.set(l.target, (tgtOffsets.get(l.target) ?? 0) + tThick);

      const sx = sNode.x + sNode.w;
      const tx = tNode.x;
      const mx = (sx + tx) / 2;

      const path = [
        `M ${sx} ${sy0}`,
        `C ${mx} ${sy0}, ${mx} ${ty0}, ${tx} ${ty0}`,
        `L ${tx} ${ty1}`,
        `C ${mx} ${ty1}, ${mx} ${sy1}, ${sx} ${sy1}`,
        "Z",
      ].join(" ");

      linkLayouts.push({
        id: `${l.source}-${l.target}`,
        link: l,
        sy0,
        sy1,
        ty0,
        ty1,
        sx,
        tx,
        path,
        sColor: sNode.color,
        tColor: tNode.color,
      });
    }

    return {
      width,
      height: totalHeight,
      padTop,
      colXs,
      nodeW,
      nodes: [...nodeMap.values()],
      nodeMap,
      links: linkLayouts,
    };
  }, [nodes, links]);

  const activeNodeIdx =
    hovered?.type === "node" ? hovered.idx : selectedNode;

  // Connected set for highlighting (must run unconditionally before early return)
  const { activeNodes, activeLinks } = useMemo(() => {
    const nSet = new Set<number>();
    const lSet = new Set<string>();
    if (!layout) return { activeNodes: nSet, activeLinks: lSet };
    if (hovered?.type === "link") {
      lSet.add(hovered.link.id);
      nSet.add(hovered.link.link.source);
      nSet.add(hovered.link.link.target);
      return { activeNodes: nSet, activeLinks: lSet };
    }
    if (activeNodeIdx !== null) {
      nSet.add(activeNodeIdx);
      const qFwd = [activeNodeIdx];
      while (qFwd.length) {
        const cur = qFwd.shift()!;
        for (const l of layout.links) {
          if (l.link.source === cur) {
            lSet.add(l.id);
            if (!nSet.has(l.link.target)) {
              nSet.add(l.link.target);
              qFwd.push(l.link.target);
            }
          }
        }
      }
      const qBwd = [activeNodeIdx];
      while (qBwd.length) {
        const cur = qBwd.shift()!;
        for (const l of layout.links) {
          if (l.link.target === cur) {
            lSet.add(l.id);
            if (!nSet.has(l.link.source)) {
              nSet.add(l.link.source);
              qBwd.push(l.link.source);
            }
          }
        }
      }
    }
    return { activeNodes: nSet, activeLinks: lSet };
  }, [hovered, activeNodeIdx, layout]);

  if (!layout) return null;

  const hasFocus = hovered !== null || selectedNode !== null;

  const selectedSummary =
    selectedNode !== null
      ? sources?.find((s) => s.nodeIdx === selectedNode) ?? null
      : null;

  const selectedLayout =
    selectedNode !== null ? layout.nodeMap.get(selectedNode) ?? null : null;

  const conversionGlobal = totalVisits > 0 ? pct(totalUsers, totalVisits) : "0%";

  return (
    <div className="space-y-4">
      {/* Top summary & legend */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span>
            <span className="font-semibold tabular-nums text-foreground">{totalVisits}</span>{" "}
            visite{totalVisits !== 1 ? "s" : ""}
          </span>
          <span>·</span>
          <span>
            <span className="font-semibold tabular-nums text-foreground">{totalUsers}</span>{" "}
            utilisateur{totalUsers !== 1 ? "s" : ""} inscrit{totalUsers !== 1 ? "s" : ""}{" "}
            <span className="text-xs">({conversionGlobal})</span>
          </span>
          {selectedNode !== null && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 px-2 text-xs"
              onClick={() => setSelectedNode(null)}
            >
              <RotateCcw className="size-3" />
              Tout afficher
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          {LEGEND_ITEMS.map((item) => (
            <span key={item.kind} className="flex items-center gap-1.5">
              <span
                className="inline-block size-2.5 rounded-full"
                style={{ backgroundColor: KIND_HEX[item.kind] }}
              />
              {item.label}
            </span>
          ))}
        </div>
      </div>

      {/* Interactive SVG Sankey */}
      <div className="relative overflow-x-auto rounded-lg border bg-muted/15 p-2 sm:p-3">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="h-auto w-full min-w-[680px] select-none"
          role="img"
          aria-label="Cartographie interactive du parcours utilisateur"
        >
          <defs>
            {layout.links.map((l) => (
              <linearGradient
                key={l.id}
                id={`grad-${l.id}`}
                gradientUnits="userSpaceOnUse"
                x1={l.sx}
                y1={0}
                x2={l.tx}
                y2={0}
              >
                <stop offset="0%" stopColor={l.sColor} />
                <stop offset="100%" stopColor={l.tColor} />
              </linearGradient>
            ))}
          </defs>

          {/* Column guides & headers */}
          {layout.colXs.map((cx, i) => (
            <g key={COL_LABELS[i]}>
              <line
                x1={cx + layout.nodeW / 2}
                y1={28}
                x2={cx + layout.nodeW / 2}
                y2={layout.height - 10}
                stroke="currentColor"
                className="text-border"
                strokeDasharray="3 4"
                strokeOpacity={0.6}
              />
              <text
                x={cx + layout.nodeW / 2}
                y={16}
                textAnchor="middle"
                className="fill-muted-foreground text-[11px] font-semibold uppercase tracking-wider"
              >
                {COL_LABELS[i]}
              </text>
            </g>
          ))}

          {/* Flow ribbons */}
          <g>
            {layout.links.map((l) => {
              const highlighted = activeLinks.has(l.id);
              const opacity = !hasFocus ? 0.32 : highlighted ? 0.68 : 0.08;
              return (
                <path
                  key={l.id}
                  d={l.path}
                  fill={`url(#grad-${l.id})`}
                  fillOpacity={opacity}
                  className="cursor-pointer transition-opacity duration-200"
                  onMouseEnter={() => setHovered({ type: "link", link: l })}
                  onMouseLeave={() => setHovered(null)}
                />
              );
            })}
          </g>

          {/* Nodes & crisp labels */}
          <g>
            {layout.nodes.map((n) => {
              const highlighted = activeNodes.has(n.idx);
              const isSelected = selectedNode === n.idx;
              const nodeOpacity = !hasFocus ? 1 : highlighted ? 1 : 0.25;
              const isLeft = n.col === 0;
              const isRight = n.col === 3;
              const colTotal =
                layout.nodes
                  .filter((x) => x.col === n.col)
                  .reduce((s, x) => s + x.value, 0) || 1;
              const share = pct(n.value, colTotal);

              return (
                <g
                  key={n.idx}
                  opacity={nodeOpacity}
                  className="cursor-pointer transition-opacity duration-200"
                  onMouseEnter={() => setHovered({ type: "node", idx: n.idx })}
                  onMouseLeave={() => setHovered(null)}
                  onClick={() =>
                    setSelectedNode((prev) => (prev === n.idx ? null : n.idx))
                  }
                >
                  {/* Selection ring */}
                  {isSelected && (
                    <rect
                      x={n.x - 3}
                      y={n.y - 3}
                      width={n.w + 6}
                      height={n.h + 6}
                      rx={6}
                      fill="none"
                      stroke={n.color}
                      strokeWidth={2}
                    />
                  )}

                  {/* Node bar */}
                  <rect
                    x={n.x}
                    y={n.y}
                    width={n.w}
                    height={n.h}
                    rx={4}
                    fill={n.color}
                  />

                  {/* Labels */}
                  {isLeft ? (
                    <g>
                      <text
                        x={n.x - 10}
                        y={n.y + n.h / 2 - 3}
                        textAnchor="end"
                        className="fill-foreground text-[12px] font-medium"
                      >
                        {n.node.name}
                      </text>
                      <text
                        x={n.x - 10}
                        y={n.y + n.h / 2 + 12}
                        textAnchor="end"
                        className="fill-muted-foreground text-[11px] tabular-nums"
                      >
                        {n.value} ({share})
                      </text>
                    </g>
                  ) : isRight ? (
                    <g>
                      <text
                        x={n.x + n.w + 10}
                        y={n.y + n.h / 2 - 3}
                        textAnchor="start"
                        className="fill-foreground text-[12px] font-medium"
                      >
                        {n.node.name}
                      </text>
                      <text
                        x={n.x + n.w + 10}
                        y={n.y + n.h / 2 + 12}
                        textAnchor="start"
                        className="fill-muted-foreground text-[11px] tabular-nums"
                      >
                        {n.value} ({share})
                      </text>
                    </g>
                  ) : (() => {
                    const pillLabel = `${n.node.name} · ${n.value} (${share})`;
                    const pillW = Math.max(136, pillLabel.length * 6.3 + 22);
                    return (
                      /* Middle columns: clean pill label centered above the node */
                      <g transform={`translate(${n.x + n.w / 2}, ${n.y - 8})`}>
                        <rect
                          x={-pillW / 2}
                          y={-20}
                          width={pillW}
                          height={21}
                          rx={6}
                          className="fill-card stroke-border"
                          strokeWidth={1}
                        />
                        <text
                          x={0}
                          y={-6}
                          textAnchor="middle"
                          className="fill-foreground text-[11px] font-medium tabular-nums"
                        >
                          {pillLabel}
                        </text>
                      </g>
                    );
                  })()}
                </g>
              );
            })}
          </g>
        </svg>

        {/* Floating hover bar inside card */}
        {hovered && (
          <div className="pointer-events-none mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card/95 px-3 py-1.5 text-xs shadow-sm">
            {hovered.type === "link" ? (
              (() => {
                const sN = layout.nodeMap.get(hovered.link.link.source);
                const tN = layout.nodeMap.get(hovered.link.link.target);
                const rate = sN ? pct(hovered.link.link.value, sN.value) : "0%";
                return (
                  <>
                    <span className="font-medium text-foreground">
                      {sN?.node.name} → {tN?.node.name}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      <strong className="text-foreground">{hovered.link.link.value}</strong>{" "}
                      ({rate} de {sN?.node.name})
                    </span>
                  </>
                );
              })()
            ) : (
              (() => {
                const n = layout.nodeMap.get(hovered.idx);
                if (!n) return null;
                return (
                  <>
                    <span className="font-medium text-foreground">{n.node.name}</span>
                    <span className="tabular-nums text-muted-foreground">
                      <strong className="text-foreground">{n.value}</strong> · Cliquer pour isoler ce parcours
                    </span>
                  </>
                );
              })()
            )}
          </div>
        )}
      </div>

      {/* Interactive detail panel when a node is clicked */}
      {selectedSummary ? (
        <div className="rounded-lg border bg-card p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className="size-2.5 rounded-full"
                style={{ backgroundColor: KIND_HEX["source"] }}
              />
              <span className="text-sm font-semibold">
                Parcours détaillé — {selectedSummary.name}
              </span>
            </div>
            <span className="text-xs text-muted-foreground">
              Cliquez à nouveau sur le nœud pour fermer
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <DetailStat label="Visites" value={selectedSummary.visits} sub="100% de la source" />
            <DetailStat
              label="Comptes créés"
              value={selectedSummary.signups}
              sub={`${pct(selectedSummary.signups, selectedSummary.visits)} des visites`}
            />
            <DetailStat
              label="Activés"
              value={selectedSummary.activated}
              sub={`${pct(selectedSummary.activated, selectedSummary.signups)} des inscrits`}
            />
            <DetailStat
              label="Abonnés actifs"
              value={selectedSummary.paid}
              sub={
                selectedSummary.cancelled > 0
                  ? `${selectedSummary.cancelled} annulé${selectedSummary.cancelled > 1 ? "s" : ""}`
                  : `${pct(selectedSummary.paid, selectedSummary.visits)} des visites`
              }
            />
          </div>
        </div>
      ) : selectedLayout ? (
        <div className="rounded-lg border bg-card p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className="size-2.5 rounded-full"
                style={{ backgroundColor: selectedLayout.color }}
              />
              <span className="text-sm font-semibold">
                Détail — {selectedLayout.node.name} ({selectedLayout.value})
              </span>
            </div>
            <span className="text-xs text-muted-foreground">
              Cliquez à nouveau sur le nœud pour fermer
            </span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Provenance
              </div>
              <div className="space-y-1 text-sm">
                {layout.links
                  .filter((l) => l.link.target === selectedLayout.idx)
                  .map((l) => {
                    const src = layout.nodeMap.get(l.link.source);
                    return (
                      <div key={l.id} className="flex items-center justify-between tabular-nums">
                        <span>{src?.node.name}</span>
                        <span className="font-medium">
                          {l.link.value}{" "}
                          <span className="text-xs text-muted-foreground">
                            ({pct(l.link.value, selectedLayout.value)})
                          </span>
                        </span>
                      </div>
                    );
                  })}
                {!layout.links.some((l) => l.link.target === selectedLayout.idx) && (
                  <span className="text-xs text-muted-foreground">Point d'entrée</span>
                )}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Suite du parcours
              </div>
              <div className="space-y-1 text-sm">
                {layout.links
                  .filter((l) => l.link.source === selectedLayout.idx)
                  .map((l) => {
                    const tgt = layout.nodeMap.get(l.link.target);
                    return (
                      <div key={l.id} className="flex items-center justify-between tabular-nums">
                        <span>{tgt?.node.name}</span>
                        <span className="font-medium">
                          {l.link.value}{" "}
                          <span className="text-xs text-muted-foreground">
                            ({pct(l.link.value, selectedLayout.value)})
                          </span>
                        </span>
                      </div>
                    );
                  })}
                {!layout.links.some((l) => l.link.source === selectedLayout.idx) && (
                  <span className="text-xs text-muted-foreground">Fin de parcours</span>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Survolez un flux pour voir le taux de passage ou cliquez sur une source pour afficher son détail.
        </p>
      )}
    </div>
  );
}

function DetailStat({ label, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <div className="rounded-md border bg-muted/20 p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-semibold tabular-nums">{value}</div>
      <div className="text-[11px] text-muted-foreground">{sub}</div>
    </div>
  );
}
