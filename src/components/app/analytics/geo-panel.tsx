import { useMemo, useRef, useState } from "react";
import { geoNaturalEarth1, geoOrthographic, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { feature } from "topojson-client";
import worldAtlas from "world-atlas/countries-110m.json";
import { Globe, Map as MapIcon, MapPin, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { StatCard } from "@/components/app/stat-card";
import type { GeoSummary } from "@/lib/analytics-intelligence";
import { countryFlag, countryNameFr, NUMERIC_TO_ISO2 } from "@/lib/geo-codes";
import { cn } from "@/lib/utils";

type CountryFeature = GeoPermissibleObjects & {
  id?: string | number;
  properties?: { name?: string } | null;
};

type ViewMode = "globe" | "flat";

const WIDTH = 820;
const HEIGHT = 420;
const MIN_ZOOM = 1;
const MAX_ZOOM = 8;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export function GeoPanel({ data, loading }: { data: GeoSummary; loading: boolean }) {
  const [mode, setMode] = useState<ViewMode>("globe");
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState<[number, number]>([-15, -5]); // centered toward Africa/Europe
  const [pan, setPan] = useState<[number, number]>([0, 0]);
  const [selectedIso2, setSelectedIso2] = useState<string | null>(null);
  const [hovered, setHovered] = useState<{
    iso2: string | null;
    name: string;
    detail: string;
  } | null>(null);

  const dragRef = useRef<{
    active: boolean;
    x: number;
    y: number;
    moved: boolean;
    rot: [number, number];
    pan: [number, number];
  }>({ active: false, x: 0, y: 0, moved: false, rot: [-15, -5], pan: [0, 0] });

  const countries = useMemo<CountryFeature[]>(() => {
    const topo = worldAtlas as unknown as Parameters<typeof feature>[0] & {
      objects: { countries: Parameters<typeof feature>[1] };
    };
    const geo = feature(topo, topo.objects.countries) as unknown as {
      type: "FeatureCollection";
      features: CountryFeature[];
    };
    return geo.features;
  }, []);

  const projection = useMemo(() => {
    if (mode === "globe") {
      const baseScale = Math.min(WIDTH, HEIGHT) * 0.45;
      return geoOrthographic()
        .scale(baseScale * zoom)
        .translate([WIDTH / 2 + pan[0], HEIGHT / 2 + pan[1]])
        .rotate([rotation[0], rotation[1], 0])
        .clipAngle(90);
    }
    const geo = { type: "FeatureCollection", features: countries } as unknown as GeoPermissibleObjects;
    const base = geoNaturalEarth1().fitSize([WIDTH, HEIGHT], geo);
    const currentScale = base.scale();
    const [tx, ty] = base.translate();
    return base.scale(currentScale * zoom).translate([tx + pan[0], ty + pan[1]]);
  }, [mode, zoom, rotation, pan, countries]);

  const pathGen = useMemo(() => geoPath(projection), [projection]);

  const renderedFeatures = useMemo(() => {
    const out: { id: string; iso2: string | null; d: string; name: string }[] = [];
    for (const f of countries) {
      const numId = String(f.id ?? "").padStart(3, "0");
      const iso2 = NUMERIC_TO_ISO2[numId] ?? null;
      const d = pathGen(f) ?? "";
      if (!d) continue;
      out.push({
        id: numId,
        iso2,
        d,
        name: iso2 ? countryNameFr(iso2) : String(f.properties?.name ?? "Autre"),
      });
    }
    return out;
  }, [countries, pathGen]);

  const renderedCities = useMemo(() => {
    return data.cityPoints
      .map((pt) => {
        const coords = projection([pt.longitude, pt.latitude]);
        if (!coords) return null;
        return { ...pt, x: coords[0], y: coords[1] };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [data.cityPoints, projection]);

  const byIso2 = useMemo(() => new Map(data.countries.map((c) => [c.code, c])), [data.countries]);
  const maxCount = data.countries[0]?.count ?? 0;

  const fillOpacity = (count: number) => {
    if (count <= 0 || maxCount <= 0) return 0;
    return 0.28 + (count / maxCount) * 0.72;
  };

  const resetView = () => {
    setZoom(1);
    setPan([0, 0]);
    setRotation([-15, -5]);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      x: e.clientX,
      y: e.clientY,
      moved: false,
      rot: rotation,
      pan,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true;
    if (mode === "globe") {
      const sensitivity = 0.28 / Math.sqrt(zoom);
      setRotation([
        dragRef.current.rot[0] + dx * sensitivity,
        clamp(dragRef.current.rot[1] - dy * sensitivity, -80, 80),
      ]);
    } else {
      setPan([dragRef.current.pan[0] + dx, dragRef.current.pan[1] + dy]);
    }
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.2 : 0.85;
    setZoom((z) => clamp(Math.round(z * factor * 100) / 100, MIN_ZOOM, MAX_ZOOM));
  };

  const filteredRegions = selectedIso2 ? data.regions.filter((r) => r.countryCode === selectedIso2) : data.regions;
  const filteredCities = selectedIso2 ? data.cities.filter((c) => c.countryCode === selectedIso2) : data.cities;

  const spherePath = useMemo(() => (mode === "globe" ? pathGen({ type: "Sphere" }) ?? "" : ""), [mode, pathGen]);

  return (
    <div className="min-w-0 space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <StatCard label="Pays identifiés" value={data.countries.length} icon={Globe} loading={loading} />
        <StatCard label="Régions identifiées" value={data.regions.length} icon={MapPin} loading={loading} />
        <StatCard label="Villes identifiées" value={data.cities.length} icon={MapPin} loading={loading} />
      </div>

      <Card className="min-w-0 gap-0 overflow-hidden p-4 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-medium">Carte interactive</h2>
            <Badge variant="outline" className="tabular-nums text-[11px]">
              {zoom.toFixed(1)}×
            </Badge>
            {selectedIso2 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedIso2(null)}
                className="h-7 gap-1.5 px-2 text-xs"
              >
                <span>
                  {countryFlag(selectedIso2)} {countryNameFr(selectedIso2)}
                </span>
                <X className="size-3.5" />
              </Button>
            )}
          </div>

          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant={mode === "globe" ? "default" : "outline"}
              size="sm"
              className="h-8 gap-1.5 px-2.5 text-xs"
              onClick={() => {
                setMode("globe");
                resetView();
              }}
            >
              <Globe className="size-3.5" />
              3D
            </Button>
            <Button
              type="button"
              variant={mode === "flat" ? "default" : "outline"}
              size="sm"
              className="h-8 gap-1.5 px-2.5 text-xs"
              onClick={() => {
                setMode("flat");
                resetView();
              }}
            >
              <MapIcon className="size-3.5" />
              2D
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8"
              aria-label="Zoom avant"
              onClick={() => setZoom((z) => clamp(Math.round(z * 1.4 * 100) / 100, MIN_ZOOM, MAX_ZOOM))}
            >
              <ZoomIn className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8"
              aria-label="Zoom arrière"
              onClick={() => setZoom((z) => clamp(Math.round(z * 0.72 * 100) / 100, MIN_ZOOM, MAX_ZOOM))}
            >
              <ZoomOut className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8"
              aria-label="Réinitialiser la vue"
              onClick={resetView}
            >
              <RotateCcw className="size-3.5" />
            </Button>
          </div>
        </div>

        {loading ? (
          <Skeleton className="h-72 w-full" />
        ) : (
          <div className="relative overflow-hidden rounded-lg border bg-muted/20">
            <svg
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              className="h-auto w-full touch-none select-none cursor-grab active:cursor-grabbing"
              role="img"
              aria-label="Carte interactive des visiteurs"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onWheel={handleWheel}
            >
              {mode === "globe" && spherePath && (
                <path
                  d={spherePath}
                  className="fill-primary/5 stroke-border stroke-[1]"
                />
              )}

              {renderedFeatures.map((f) => {
                const stat = f.iso2 ? byIso2.get(f.iso2) : undefined;
                const count = stat?.count ?? 0;
                const isSelected = !!f.iso2 && selectedIso2 === f.iso2;
                return (
                  <path
                    key={f.id}
                    d={f.d}
                    onMouseEnter={() =>
                      setHovered({
                        iso2: f.iso2,
                        name: f.name,
                        detail:
                          count > 0
                            ? `${count} visite${count > 1 ? "s" : ""} · ${stat?.share ?? 0}%`
                            : "Aucune visite",
                      })
                    }
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => {
                      if (dragRef.current.moved) return;
                      if (f.iso2 && count > 0) setSelectedIso2(isSelected ? null : f.iso2);
                    }}
                    className={cn(
                      "stroke-background stroke-[0.5] transition-colors duration-150",
                      count > 0 ? "cursor-pointer" : "fill-muted-foreground/20",
                      isSelected && "stroke-foreground stroke-[1.25]",
                    )}
                    style={count > 0 ? { fill: "var(--primary)", fillOpacity: fillOpacity(count) } : undefined}
                  />
                );
              })}

              {renderedCities.map((pt) => {
                const radius = clamp(3 + Math.log2(pt.count + 1) * 2, 3, 10) / Math.sqrt(Math.max(1, zoom * 0.45));
                return (
                  <g
                    key={`${pt.countryCode}:${pt.city}`}
                    className="cursor-pointer"
                    onMouseEnter={() =>
                      setHovered({
                        iso2: pt.countryCode,
                        name: pt.city,
                        detail: `${pt.countryName} · ${pt.count} visite${pt.count > 1 ? "s" : ""}`,
                      })
                    }
                    onMouseLeave={() => setHovered(null)}
                  >
                    <circle cx={pt.x} cy={pt.y} r={radius * 1.8} className="fill-primary/25" />
                    <circle cx={pt.x} cy={pt.y} r={radius} className="fill-primary stroke-background stroke-[0.8]" />
                  </g>
                );
              })}
            </svg>

            {hovered && (
              <div className="pointer-events-none absolute top-3 left-3 rounded-lg border bg-popover/95 px-3 py-2 text-xs shadow-sm backdrop-blur">
                <div className="font-medium">
                  {hovered.iso2 ? `${countryFlag(hovered.iso2)} ` : ""}
                  {hovered.name}
                </div>
                <div className="tabular-nums text-muted-foreground">{hovered.detail}</div>
              </div>
            )}

            {data.countries.length > 0 && (
              <div className="absolute right-3 bottom-3 flex items-center gap-2 rounded-md border bg-popover/90 px-2.5 py-1 text-[10px] text-muted-foreground backdrop-blur">
                <span>0</span>
                <div
                  className="h-2 w-16 rounded-full"
                  style={{
                    background:
                      "linear-gradient(to right, color-mix(in oklch, var(--primary) 20%, transparent), var(--primary))",
                  }}
                />
                <span className="tabular-nums">{maxCount}</span>
              </div>
            )}
          </div>
        )}
      </Card>

      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="min-w-0 gap-0 overflow-hidden p-4 sm:p-6">
          <h2 className="mb-3 text-sm font-medium">Pays</h2>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : !data.countries.length ? (
            <EmptyState icon={Globe} title="Aucun pays" />
          ) : (
            <div className="space-y-2">
              {data.countries.slice(0, 12).map((c) => {
                const active = selectedIso2 === c.code;
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => setSelectedIso2(active ? null : c.code)}
                    className={cn(
                      "w-full rounded-lg border p-2.5 text-left transition-colors",
                      active ? "border-primary bg-primary/5" : "hover:bg-muted/40",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium">
                        {countryFlag(c.code)} {c.name}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        <strong className="text-foreground">{c.count}</strong> · {c.share}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(4, c.share)}%` }} />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="min-w-0 gap-0 overflow-hidden p-4 sm:p-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium">Régions</h2>
            {selectedIso2 && <Badge variant="outline">{selectedIso2}</Badge>}
          </div>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : !filteredRegions.length ? (
            <EmptyState icon={MapPin} title="Aucune région" />
          ) : (
            <div className="space-y-2">
              {filteredRegions.map((r) => (
                <div
                  key={`${r.countryCode}:${r.name}`}
                  className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{r.name}</div>
                    <div className="text-muted-foreground">
                      {countryFlag(r.countryCode)} {r.countryName}
                    </div>
                  </div>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    <strong className="text-foreground">{r.count}</strong> · {r.share}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="min-w-0 gap-0 overflow-hidden p-4 sm:p-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium">Villes</h2>
            {selectedIso2 && <Badge variant="outline">{selectedIso2}</Badge>}
          </div>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : !filteredCities.length ? (
            <EmptyState icon={MapPin} title="Aucune ville" />
          ) : (
            <div className="space-y-2">
              {filteredCities.map((c) => (
                <div
                  key={`${c.countryCode}:${c.name}`}
                  className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{c.name}</div>
                    <div className="text-muted-foreground">
                      {countryFlag(c.countryCode)} {c.countryName}
                    </div>
                  </div>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    <strong className="text-foreground">{c.count}</strong> · {c.share}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
