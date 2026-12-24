import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  ArrowDownRight,
  ArrowRight,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import type { FlowLink, FlowNode, JourneyFlowResult } from "@/lib/analytics";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const COL_LABELS = ["Source", "Acquisition", "Activation", "Conversion"];

// Theme-aware colors using VisionNet CSS tokens (oklch in light & dark modes)
const KIND_COLOR: Record<string, string> = {
  source: "var(--chart-1)",
  visit: "var(--chart-1)",
  signup: "var(--chart-2)",
  active: "var(--chart-3)",
  paid: "var(--success)",
  cancelled: "var(--warning)",
  dropoff: "var(--muted-foreground)",
};

const LEGEND_ITEMS = [
  { kind: "source", label: "Source" },
  { kind: "signup", label: "Compte créé" },
  { kind: "active", label: "Activé" },
  { kind: "paid", label: "Abonné actif" },
  { kind: "cancelled", label: "Annulé" },
  { kind: "dropoff", label: "Abandon" },
] as const;

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.6;

function pct(val: number, total: number) {
  if (total <= 0) return "0%";
  const p = Math.min(100, (val / total) * 100);
  return `${p >= 10 || p === 0 ? Math.round(p) : p.toFixed(1)}%`;
}

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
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
  mx: number;
  my: number;
  path: string;
  sColor: string;
  tColor: string;
  isDropoff: boolean;
};

type HoverTarget =
  | { type: "node"; idx: number }
  | { type: "link"; id: string }
  | null;

type SelectionTarget =
  | { type: "node"; idx: number }
  | { type: "link"; id: string }
  | null;

export function JourneyMapCanvas({
  data,
  saasNames,
  showSaasBreakdown,
  className,
}: {
  data: JourneyFlowResult;
  saasNames: Map<string, string>;
  showSaasBreakdown: boolean;
  className?: string;
}) {
  const { nodes, links, sources, nodeBreakdowns } = data;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerSize, setContainerSize] = useState({ width: 1100, height: 600 });

  const [hovered, setHovered] = useState<HoverTarget>(null);
  const [selected, setSelected] = useState<SelectionTarget>(null);

  // Pan & zoom state (screen-space transform applied to the SVG viewport wrapper)
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Compute spacious SVG Sankey layout
  const layout = useMemo(() => {
    if (!nodes.length || !links.length) return null;

    const width = 1280;
    const padLeft = 200;
    const padRight = 210;
    const padTop = 76;
    const padBottom = 42;
    const nodeW = 16;
    const nodeGap = 54;
    const minNodeH = 28;

    const colXs = [0, 1, 2, 3].map(
      (c) => padLeft + (c * (width - padLeft - padRight - nodeW)) / 3,
    );

    // Value of each node = max(inflow, outflow)
    const nodeValues = nodes.map((_, i) => {
      const inflow = links
        .filter((l) => l.target === i)
        .reduce((s, l) => s + l.value, 0);
      const outflow = links
        .filter((l) => l.source === i)
        .reduce((s, l) => s + l.value, 0);
      return Math.max(inflow, outflow);
    });

    // Group & sort nodes per column (positive stages first, drop-offs at bottom)
    const colIndices: number[][] = [[], [], [], []];
    nodes.forEach((n, i) => {
      if ((nodeValues[i] ?? 0) <= 0) return;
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

    const maxColVal = Math.max(
      1,
      ...colIndices.map((arr) => arr.reduce((s, i) => s + (nodeValues[i] ?? 0), 0)),
    );
    const maxColCount = Math.max(1, ...colIndices.map((arr) => arr.length));
    const targetDataHeight = Math.max(320, maxColCount * 54);
    const pxPerUnit = targetDataHeight / maxColVal;

    const colHeights = colIndices.map((arr) => {
      if (!arr.length) return 0;
      const sumH = arr.reduce(
        (s, i) => s + Math.max(minNodeH, (nodeValues[i] ?? 0) * pxPerUnit),
        0,
      );
      return sumH + (arr.length - 1) * nodeGap;
    });

    const innerHeight = Math.max(360, ...colHeights);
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
          color: KIND_COLOR[n.kind ?? "source"] ?? "var(--chart-1)",
        });
        curY += h + nodeGap;
      }
    });

    // Sort links to minimize crossings
    const sortedLinks = [...links].sort((a, b) => {
      const sa = nodeMap.get(a.source)?.y ?? 0;
      const sb = nodeMap.get(b.source)?.y ?? 0;
      if (sa !== sb) return sa - sb;
      return (nodeMap.get(a.target)?.y ?? 0) - (nodeMap.get(b.target)?.y ?? 0);
    });

    const srcOffsets = new Map<number, number>();
    const tgtOffsets = new Map<number, number>();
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
      const my = (sy0 + sy1 + ty0 + ty1) / 4;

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
        mx,
        my,
        path,
        sColor: sNode.color,
        tColor: tNode.color,
        isDropoff: tNode.node.kind === "dropoff",
      });
    }

    const colTotals = [0, 1, 2, 3].map((c) =>
      [...nodeMap.values()]
        .filter((n) => n.col === c)
        .reduce((s, n) => s + n.value, 0),
    );

    return {
      width,
      height: totalHeight,
      padTop,
      colXs,
      colTotals,
      nodeW,
      nodes: [...nodeMap.values()],
      nodeMap,
      links: linkLayouts,
      linkMap: new Map(linkLayouts.map((l) => [l.id, l])),
    };
  }, [nodes, links]);

  // Measure container for crisp fit-to-view
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset selection if selected node/link no longer exists after filter change
  useEffect(() => {
    if (!layout || !selected) return;
    if (selected.type === "node" && !layout.nodeMap.has(selected.idx)) {
      setSelected(null);
    } else if (selected.type === "link" && !layout.linkMap.has(selected.id)) {
      setSelected(null);
    }
  }, [layout, selected]);

  const fitToView = useCallback(() => {
    if (!layout) return;
    const padX = containerSize.width < 640 ? 12 : 28;
    const padY = containerSize.height < 500 ? 16 : 32;
    const availW = Math.max(120, containerSize.width - padX * 2);
    const availH = Math.max(120, containerSize.height - padY * 2);
    const rawScale = Math.min(availW / layout.width, availH / layout.height);
    // Keep mobile legible (don't shrink below 0.58; user can pan freely)
    const scale = clamp(
      containerSize.width < 640 ? Math.max(rawScale, 0.58) : Math.min(rawScale, 1.35),
      MIN_ZOOM,
      MAX_ZOOM,
    );
    const x = (containerSize.width - layout.width * scale) / 2;
    const y = Math.max(12, (containerSize.height - layout.height * scale) / 2);
    setTransform({ x, y, scale });
  }, [layout, containerSize]);

  // Fit on initial load or when dimensions/layout shape change meaningfully
  const layoutKey = layout ? `${layout.width}x${layout.height}:${layout.nodes.length}:${layout.links.length}` : "";
  useEffect(() => {
    fitToView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, containerSize.width < 640]);

  const zoomAt = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const px = clientX !== undefined ? clientX - rect.left : rect.width / 2;
      const py = clientY !== undefined ? clientY - rect.top : rect.height / 2;

      setTransform((prev) => {
        const nextScale = clamp(prev.scale * factor, MIN_ZOOM, MAX_ZOOM);
        const ratio = nextScale / prev.scale;
        return {
          scale: nextScale,
          x: px - (px - prev.x) * ratio,
          y: py - (py - prev.y) * ratio,
        };
      });
    },
    [],
  );

  // Keyboard shortcuts when canvas is mounted
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "Escape") {
        setSelected(null);
      } else if (e.key === "0") {
        fitToView();
      } else if (e.key === "+" || e.key === "=") {
        zoomAt(1.18);
      } else if (e.key === "-") {
        zoomAt(1 / 1.18);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fitToView, zoomAt]);

  // Active highlight calculation
  const focusTarget = hovered ?? selected;
  const { activeNodes, activeLinks } = useMemo(() => {
    const nSet = new Set<number>();
    const lSet = new Set<string>();
    if (!layout || !focusTarget) return { activeNodes: nSet, activeLinks: lSet };

    if (focusTarget.type === "link") {
      const lk = layout.linkMap.get(focusTarget.id);
      if (lk) {
        lSet.add(lk.id);
        nSet.add(lk.link.source);
        nSet.add(lk.link.target);
      }
      return { activeNodes: nSet, activeLinks: lSet };
    }

    const startIdx = focusTarget.idx;
    nSet.add(startIdx);
    const qFwd = [startIdx];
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
    const qBwd = [startIdx];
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
    return { activeNodes: nSet, activeLinks: lSet };
  }, [focusTarget, layout]);

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    // Allow smooth zooming on wheel inside the dedicated canvas
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    zoomAt(factor, e.clientX, e.clientY);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    // Ignore drags starting on interactive buttons/controls
    if ((e.target as HTMLElement).closest("[data-canvas-ui]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: transform.x,
      originY: transform.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) d.moved = true;
    setTransform((prev) => ({
      ...prev,
      x: d.originX + dx,
      y: d.originY + dy,
    }));
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer already released
    }
    // If it was a plain click on empty canvas background, clear selection
    if (!d.moved && !(e.target as Element).closest("[data-flow-item]")) {
      setSelected(null);
    }
  };

  if (!layout) return null;

  const hasFocus = focusTarget !== null;
  const hoveredLink = hovered?.type === "link" ? layout.linkMap.get(hovered.id) ?? null : null;
  const hoveredNode = hovered?.type === "node" ? layout.nodeMap.get(hovered.idx) ?? null : null;

  const selectedNode = selected?.type === "node" ? layout.nodeMap.get(selected.idx) ?? null : null;
  const selectedLink = selected?.type === "link" ? layout.linkMap.get(selected.id) ?? null : null;
  const selectedSourceSummary = selectedNode
    ? sources?.find((s) => s.nodeIdx === selectedNode.idx) ?? null
    : null;
  const selectedBreakdown = selectedNode ? nodeBreakdowns[selectedNode.idx] ?? null : null;

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("[data-canvas-ui]")) return;
        fitToView();
      }}
      className={cn(
        "relative flex-1 overflow-hidden select-none rounded-xl border bg-background",
        "bg-[radial-gradient(var(--border)_1px,transparent_1px)] [background-size:24px_24px]",
        isDragging ? "cursor-grabbing" : "cursor-grab",
        className,
      )}
      style={{ touchAction: "none" }}
      role="region"
      aria-label="Carte interactive des parcours utilisateurs"
    >
      {/* Transformed SVG Layer */}
      <div
        className="absolute top-0 left-0 origin-top-left will-change-transform"
        style={{
          transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`,
          width: layout.width,
          height: layout.height,
        }}
      >
        <svg
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="overflow-visible"
          role="img"
          aria-label="Visualisation Sankey des parcours"
        >
          <defs>
            {layout.links.map((l) => (
              <linearGradient
                key={l.id}
                id={`vn-flow-grad-${l.id}`}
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

          {/* Subtle vertical column guides & headers */}
          {layout.colXs.map((cx, i) => (
            <g key={COL_LABELS[i]}>
              <line
                x1={cx + layout.nodeW / 2}
                y1={42}
                x2={cx + layout.nodeW / 2}
                y2={layout.height - 14}
                stroke="currentColor"
                className="text-border"
                strokeDasharray="3 5"
                strokeOpacity={0.7}
              />
              <text
                x={cx + layout.nodeW / 2}
                y={22}
                textAnchor="middle"
                className="fill-muted-foreground text-[11px] font-semibold uppercase tracking-[0.12em]"
              >
                {COL_LABELS[i]}
              </text>
              {layout.colTotals[i]! > 0 && (
                <text
                  x={cx + layout.nodeW / 2}
                  y={36}
                  textAnchor="middle"
                  className="fill-muted-foreground/75 text-[10px] tabular-nums"
                >
                  {layout.colTotals[i]!.toLocaleString("fr-FR")}
                </text>
              )}
            </g>
          ))}

          {/* Flow ribbons */}
          <g>
            {layout.links.map((l) => {
              const highlighted = activeLinks.has(l.id);
              const isSelected = selected?.type === "link" && selected.id === l.id;
              const baseOpacity = l.isDropoff ? 0.22 : 0.34;
              const fillOpacity = !hasFocus
                ? baseOpacity
                : highlighted
                  ? isSelected
                    ? 0.8
                    : 0.68
                  : 0.06;

              return (
                <g
                  key={l.id}
                  data-flow-item="link"
                  className="cursor-pointer"
                  onMouseEnter={() => setHovered({ type: "link", id: l.id })}
                  onMouseLeave={() => setHovered(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelected((prev) =>
                      prev?.type === "link" && prev.id === l.id
                        ? null
                        : { type: "link", id: l.id },
                    );
                  }}
                >
                  <path
                    d={l.path}
                    fill={`url(#vn-flow-grad-${l.id})`}
                    fillOpacity={fillOpacity}
                    stroke={isSelected ? "var(--foreground)" : "none"}
                    strokeWidth={isSelected ? 1.2 : 0}
                    strokeOpacity={0.35}
                    className="transition-[fill-opacity] duration-200"
                  />
                  {/* Inline transition rate pill when focused */}
                  {highlighted && hasFocus && (
                    <g transform={`translate(${l.mx}, ${l.my})`} className="pointer-events-none">
                      <rect
                        x={-34}
                        y={-10}
                        width={68}
                        height={20}
                        rx={10}
                        className="fill-card stroke-border"
                        strokeWidth={1}
                      />
                      <text
                        x={0}
                        y={3.5}
                        textAnchor="middle"
                        className="fill-foreground text-[10px] font-semibold tabular-nums"
                      >
                        {l.link.value} ·{" "}
                        {pct(
                          l.link.value,
                          layout.nodeMap.get(l.link.source)?.value ?? 0,
                        )}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* Nodes & labels */}
          <g>
            {layout.nodes.map((n) => {
              const highlighted = activeNodes.has(n.idx);
              const isSelected = selected?.type === "node" && selected.idx === n.idx;
              const nodeOpacity = !hasFocus ? 1 : highlighted ? 1 : 0.2;
              const isLeft = n.col === 0;
              const isRight = n.col === 3;
              const colTotal = layout.colTotals[n.col] || 1;
              const share = pct(n.value, colTotal);

              return (
                <g
                  key={n.idx}
                  data-flow-item="node"
                  opacity={nodeOpacity}
                  className="cursor-pointer transition-opacity duration-200"
                  onMouseEnter={() => setHovered({ type: "node", idx: n.idx })}
                  onMouseLeave={() => setHovered(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelected((prev) =>
                      prev?.type === "node" && prev.idx === n.idx
                        ? null
                        : { type: "node", idx: n.idx },
                    );
                  }}
                >
                  {/* Selection halo */}
                  {isSelected && (
                    <rect
                      x={n.x - 4}
                      y={n.y - 4}
                      width={n.w + 8}
                      height={n.h + 8}
                      rx={7}
                      fill="none"
                      stroke={n.color}
                      strokeWidth={2}
                      strokeOpacity={0.9}
                    />
                  )}

                  {/* Node bar */}
                  <rect
                    x={n.x}
                    y={n.y}
                    width={n.w}
                    height={n.h}
                    rx={5}
                    fill={n.color}
                  />

                  {/* Labels */}
                  {isLeft ? (
                    <g>
                      <text
                        x={n.x - 14}
                        y={n.y + n.h / 2 - 3}
                        textAnchor="end"
                        className="fill-foreground text-[13px] font-medium"
                      >
                        {n.node.name}
                      </text>
                      <text
                        x={n.x - 14}
                        y={n.y + n.h / 2 + 13}
                        textAnchor="end"
                        className="fill-muted-foreground text-[11px] tabular-nums"
                      >
                        {n.value.toLocaleString("fr-FR")} · {share}
                      </text>
                    </g>
                  ) : isRight ? (
                    <g>
                      <text
                        x={n.x + n.w + 14}
                        y={n.y + n.h / 2 - 3}
                        textAnchor="start"
                        className="fill-foreground text-[13px] font-medium"
                      >
                        {n.node.name}
                      </text>
                      <text
                        x={n.x + n.w + 14}
                        y={n.y + n.h / 2 + 13}
                        textAnchor="start"
                        className="fill-muted-foreground text-[11px] tabular-nums"
                      >
                        {n.value.toLocaleString("fr-FR")} · {share}
                      </text>
                    </g>
                  ) : (() => {
                    const labelText = `${n.node.name} · ${n.value.toLocaleString("fr-FR")} (${share})`;
                    const pillW = Math.max(152, labelText.length * 6.5 + 24);
                    return (
                      <g transform={`translate(${n.x + n.w / 2}, ${n.y - 10})`}>
                        <rect
                          x={-pillW / 2}
                          y={-22}
                          width={pillW}
                          height={24}
                          rx={8}
                          className="fill-card stroke-border"
                          strokeWidth={1}
                        />
                        <text
                          x={0}
                          y={-6.5}
                          textAnchor="middle"
                          className="fill-foreground text-[11.5px] font-medium tabular-nums"
                        >
                          {labelText}
                        </text>
                      </g>
                    );
                  })()}
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      {/* Top-center floating hover readout */}
      {(hoveredLink || hoveredNode) && !isDragging && (
        <div
          data-canvas-ui
          className="pointer-events-none absolute top-3 left-1/2 z-10 flex max-w-[92%] -translate-x-1/2 items-center gap-2.5 rounded-full border bg-card/95 px-3.5 py-1.5 text-xs shadow-sm backdrop-blur"
        >
          {hoveredLink ? (
            <>
              <span className="truncate font-medium text-foreground">
                {layout.nodeMap.get(hoveredLink.link.source)?.node.name}
              </span>
              <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
              <span className="truncate font-medium text-foreground">
                {layout.nodeMap.get(hoveredLink.link.target)?.node.name}
              </span>
              <span className="shrink-0 border-l pl-2.5 tabular-nums text-muted-foreground">
                <strong className="font-semibold text-foreground">
                  {hoveredLink.link.value.toLocaleString("fr-FR")}
                </strong>{" "}
                ({pct(hoveredLink.link.value, layout.nodeMap.get(hoveredLink.link.source)?.value ?? 0)})
              </span>
            </>
          ) : hoveredNode ? (
            <>
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: hoveredNode.color }}
              />
              <span className="truncate font-medium text-foreground">
                {hoveredNode.node.name}
              </span>
              <span className="shrink-0 border-l pl-2.5 tabular-nums text-muted-foreground">
                <strong className="font-semibold text-foreground">
                  {hoveredNode.value.toLocaleString("fr-FR")}
                </strong>{" "}
                · {pct(hoveredNode.value, layout.colTotals[hoveredNode.col] || 1)}
              </span>
            </>
          ) : null}
        </div>
      )}

      {/* Bottom-left minimal legend (hidden on very small phones to maximize space) */}
      <div
        data-canvas-ui
        className="pointer-events-none absolute bottom-3 left-3 z-10 hidden flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-card/90 px-3 py-1.5 text-[11px] text-muted-foreground shadow-sm backdrop-blur sm:flex"
      >
        {LEGEND_ITEMS.map((item) => (
          <span key={item.kind} className="flex items-center gap-1.5">
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: KIND_COLOR[item.kind] }}
            />
            {item.label}
          </span>
        ))}
      </div>

      {/* Bottom-right zoom & pan controls */}
      <div
        data-canvas-ui
        className="absolute right-3 bottom-3 z-10 flex items-center gap-1 rounded-lg border bg-card/95 p-1 shadow-sm backdrop-blur"
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label="Dézoomer"
          onClick={() => zoomAt(1 / 1.2)}
        >
          <Minus className="size-3.5" />
        </Button>
        <span className="w-11 text-center text-[11px] font-medium tabular-nums text-muted-foreground">
          {Math.round(transform.scale * 100)}%
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label="Zoomer"
          onClick={() => zoomAt(1.2)}
        >
          <Plus className="size-3.5" />
        </Button>
        <div className="mx-0.5 h-4 w-px bg-border" />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label="Ajuster à l'écran"
          title="Ajuster à l'écran (0)"
          onClick={fitToView}
        >
          <Maximize2 className="size-3.5" />
        </Button>
        {selected && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Réinitialiser la sélection"
            title="Tout afficher (Échap)"
            onClick={() => setSelected(null)}
          >
            <RotateCcw className="size-3.5" />
          </Button>
        )}
      </div>

      {/* Contextual Detail Panel (right drawer on desktop, bottom overlay on mobile) */}
      {(selectedNode || selectedLink) && (
        <aside
          data-canvas-ui
          className="animate-fade-in absolute inset-x-3 bottom-14 z-20 max-h-[52%] overflow-y-auto rounded-xl border bg-card/95 p-4 shadow-lg backdrop-blur md:inset-x-auto md:top-3 md:right-3 md:bottom-14 md:max-h-none md:w-80"
        >
          {selectedLink ? (
            <LinkDetailPanel
              link={selectedLink}
              layout={layout}
              onClose={() => setSelected(null)}
              onSelectNode={(idx) => setSelected({ type: "node", idx })}
            />
          ) : selectedNode ? (
            <NodeDetailPanel
              node={selectedNode}
              layout={layout}
              sourceSummary={selectedSourceSummary}
              breakdown={selectedBreakdown}
              saasNames={saasNames}
              showSaasBreakdown={showSaasBreakdown}
              onClose={() => setSelected(null)}
              onSelectNode={(idx) => setSelected({ type: "node", idx })}
            />
          ) : null}
        </aside>
      )}
    </div>
  );
}

function LinkDetailPanel({
  link,
  layout,
  onClose,
  onSelectNode,
}: {
  link: LinkLayout;
  layout: {
    nodeMap: Map<number, NodeLayout>;
  };
  onClose: () => void;
  onSelectNode: (idx: number) => void;
}) {
  const src = layout.nodeMap.get(link.link.source);
  const tgt = layout.nodeMap.get(link.link.target);
  const rateFromSrc = src ? pct(link.link.value, src.value) : "0%";
  const shareOfTgt = tgt ? pct(link.link.value, tgt.value) : "0%";

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {link.isDropoff ? "Abandon" : "Transition"}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm font-semibold">
            <button
              type="button"
              onClick={() => src && onSelectNode(src.idx)}
              className="hover:text-primary hover:underline"
            >
              {src?.node.name}
            </button>
            <ArrowRight className="size-3.5 text-muted-foreground" />
            <button
              type="button"
              onClick={() => tgt && onSelectNode(tgt.idx)}
              className="hover:text-primary hover:underline"
            >
              {tgt?.node.name}
            </button>
          </div>
        </div>
        <Button variant="ghost" size="icon" className="size-7 shrink-0" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <MiniStat
          label="Volume"
          value={link.link.value.toLocaleString("fr-FR")}
          sub={link.isDropoff ? "arrêtés ici" : "utilisateurs"}
        />
        <MiniStat
          label="Taux de passage"
          value={rateFromSrc}
          sub={`de ${src?.node.name ?? "source"}`}
        />
      </div>

      <div className="rounded-lg border bg-muted/25 p-3 text-xs">
        <div className="flex items-center justify-between text-muted-foreground">
          <span>Part dans {tgt?.node.name}</span>
          <strong className="font-semibold tabular-nums text-foreground">{shareOfTgt}</strong>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${tgt && tgt.value > 0 ? Math.min(100, (link.link.value / tgt.value) * 100) : 0}%`,
              backgroundColor: link.tColor,
            }}
          />
        </div>
      </div>
    </div>
  );
}

function NodeDetailPanel({
  node,
  layout,
  sourceSummary,
  breakdown,
  saasNames,
  showSaasBreakdown,
  onClose,
  onSelectNode,
}: {
  node: NodeLayout;
  layout: {
    links: LinkLayout[];
    nodeMap: Map<number, NodeLayout>;
    colTotals: number[];
  };
  sourceSummary: {
    visits: number;
    signups: number;
    activated: number;
    paid: number;
    cancelled: number;
  } | null;
  breakdown: {
    topSteps: { step: string; users: number }[];
    saasBreakdown: { saasId: string; count: number }[];
  } | null;
  saasNames: Map<string, string>;
  showSaasBreakdown: boolean;
  onClose: () => void;
  onSelectNode: (idx: number) => void;
}) {
  const incoming = layout.links
    .filter((l) => l.link.target === node.idx)
    .sort((a, b) => b.link.value - a.link.value);
  const outgoing = layout.links
    .filter((l) => l.link.source === node.idx)
    .sort((a, b) => b.link.value - a.link.value);

  const dropoffOut = outgoing
    .filter((l) => l.isDropoff)
    .reduce((s, l) => s + l.link.value, 0);

  const colTotal = layout.colTotals[node.col] || 1;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: node.color }}
            />
            <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              {COL_LABELS[node.col]}
            </span>
          </div>
          <h3 className="mt-1 truncate text-sm font-semibold">{node.node.name}</h3>
        </div>
        <Button variant="ghost" size="icon" className="size-7 shrink-0" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>

      {/* Key numbers */}
      {sourceSummary ? (
        <div className="grid grid-cols-2 gap-2">
          <MiniStat
            label="Visites"
            value={sourceSummary.visits.toLocaleString("fr-FR")}
            sub={`${pct(node.value, colTotal)} du trafic`}
          />
          <MiniStat
            label="Comptes créés"
            value={sourceSummary.signups.toLocaleString("fr-FR")}
            sub={`${pct(sourceSummary.signups, sourceSummary.visits)} des visites`}
          />
          <MiniStat
            label="Activés"
            value={sourceSummary.activated.toLocaleString("fr-FR")}
            sub={`${pct(sourceSummary.activated, sourceSummary.signups)} des inscrits`}
          />
          <MiniStat
            label="Abonnés actifs"
            value={sourceSummary.paid.toLocaleString("fr-FR")}
            sub={
              sourceSummary.cancelled > 0
                ? `${sourceSummary.cancelled} annulé${sourceSummary.cancelled > 1 ? "s" : ""}`
                : `${pct(sourceSummary.paid, sourceSummary.visits)} conv.`
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <MiniStat
            label="Volume"
            value={node.value.toLocaleString("fr-FR")}
            sub={`${pct(node.value, colTotal)} de l'étape`}
          />
          {dropoffOut > 0 ? (
            <MiniStat
              label="Abandons"
              value={dropoffOut.toLocaleString("fr-FR")}
              sub={`${pct(dropoffOut, node.value)} sortants`}
            />
          ) : (
            <MiniStat
              label="Transitions"
              value={String(incoming.length + outgoing.length)}
              sub={`${incoming.length} entr. · ${outgoing.length} sort.`}
            />
          )}
        </div>
      )}

      {/* Incoming */}
      {incoming.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Provenance
          </div>
          <ul className="space-y-1">
            {incoming.map((l) => {
              const src = layout.nodeMap.get(l.link.source);
              return (
                <li key={l.id}>
                  <button
                    type="button"
                    onClick={() => src && onSelectNode(src.idx)}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted/60"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: src?.color }}
                      />
                      <span className="truncate font-medium">{src?.node.name}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      <strong className="text-foreground">{l.link.value}</strong>{" "}
                      ({pct(l.link.value, node.value)})
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Outgoing */}
      {outgoing.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Suite du parcours
          </div>
          <ul className="space-y-1">
            {outgoing.map((l) => {
              const tgt = layout.nodeMap.get(l.link.target);
              return (
                <li key={l.id}>
                  <button
                    type="button"
                    onClick={() => tgt && onSelectNode(tgt.idx)}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted/60"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {l.isDropoff ? (
                        <ArrowDownRight className="size-3 shrink-0 text-muted-foreground" />
                      ) : (
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: tgt?.color }}
                        />
                      )}
                      <span className="truncate font-medium">{tgt?.node.name}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      <strong className="text-foreground">{l.link.value}</strong>{" "}
                      ({pct(l.link.value, node.value)})
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Real onboarding steps breakdown */}
      {breakdown && breakdown.topSteps.length > 0 && (
        <div className="space-y-1.5 border-t pt-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Étapes observées
          </div>
          <div className="space-y-2">
            {breakdown.topSteps.map((s) => (
              <div key={s.step} className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{s.step}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {s.users}
                  </span>
                </div>
                <div className="h-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, (s.users / Math.max(1, node.value)) * 100)}%`,
                      backgroundColor: node.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SaaS breakdown when viewing all SaaS */}
      {showSaasBreakdown && breakdown && breakdown.saasBreakdown.length > 1 && (
        <div className="space-y-1.5 border-t pt-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Répartition par SaaS
          </div>
          <ul className="space-y-1 text-xs">
            {breakdown.saasBreakdown.slice(0, 6).map((item) => (
              <li
                key={item.saasId}
                className="flex items-center justify-between gap-2 tabular-nums"
              >
                <span className="truncate">{saasNames.get(item.saasId) ?? "SaaS"}</span>
                <span className="shrink-0 font-medium">
                  {item.count}{" "}
                  <span className="text-muted-foreground">
                    ({pct(item.count, node.value)})
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-lg border bg-muted/25 px-2.5 py-2">
      <div className="text-[10px] font-medium text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-base font-semibold tabular-nums leading-tight">{value}</div>
      <div className="truncate text-[10px] text-muted-foreground">{sub}</div>
    </div>
  );
}
