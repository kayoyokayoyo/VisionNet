import { useMemo, useState } from "react";
import { geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { feature } from "topojson-client";
import worldAtlas from "world-atlas/countries-110m.json";
import { Globe, Info, MapPin, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { StatCard } from "@/components/app/stat-card";
import type { GeoSummary } from "@/lib/analytics-intelligence";
import { countryFlag, countryNameFr, NUMERIC_TO_ISO2 } from "@/lib/geo-codes";
import { cn } from "@/lib/utils";

type MapFeature = {
  id: string;
  iso2: string | null;
  d: string;
  name: string;
};

type CountryFeature = GeoPermissibleObjects & {
  id?: string | number;
  properties?: { name?: string } | null;
};

const WIDTH = 820;
const HEIGHT = 420;

export function GeoPanel({ data, loading }: { data: GeoSummary; loading: boolean }) {
  const [hovered, setHovered] = useState<{ iso2: string | null; name: string; count: number; share: number } | null>(null);
  const [selectedIso2, setSelectedIso2] = useState<string | null>(null);

  const mapFeatures = useMemo<MapFeature[]>(() => {
    const topo = worldAtlas as unknown as Parameters<typeof feature>[0] & {
      objects: { countries: Parameters<typeof feature>[1] };
    };
    const geo = feature(topo, topo.objects.countries) as unknown as {
      type: "FeatureCollection";
      features: CountryFeature[];
    };
    const projection = geoNaturalEarth1().fitSize([WIDTH, HEIGHT], geo as unknown as GeoPermissibleObjects);
    const pathGen = geoPath(projection);
    const out: MapFeature[] = [];
    for (const f of geo.features) {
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
  }, []);

  const byIso2 = useMemo(() => new Map(data.countries.map((c) => [c.code, c])), [data.countries]);
  const maxCount = data.countries[0]?.count ?? 0;

  const fillOpacity = (count: number) => {
    if (count <= 0 || maxCount <= 0) return 0;
    return 0.25 + (count / maxCount) * 0.75;
  };

  const filteredRegions = selectedIso2 ? data.regions.filter((r) => r.countryCode === selectedIso2) : data.regions;
  const filteredCities = selectedIso2 ? data.cities.filter((c) => c.countryCode === selectedIso2) : data.cities;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Pays identifiés" value={data.countries.length} icon={Globe} loading={loading} />
        <StatCard label="Régions identifiées" value={data.regions.length} icon={MapPin} loading={loading} />
        <StatCard label="Villes identifiées" value={data.cities.length} icon={MapPin} loading={loading} />
      </div>

      {!loading && data.unknownTotal > 0 && (
        <div className="flex items-start gap-2.5 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" />
          <span>
            {data.unknownTotal} visite{data.unknownTotal > 1 ? "s" : ""} n'ont pas d'en-tête géographique fourni par le proxy/CDN (Cloudflare/Vercel). Seules les localisations réellement détectées sont affichées.
          </span>
        </div>
      )}

      <Card className="gap-0 p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium">Carte mondiale des visiteurs</h2>
            <p className="text-xs text-muted-foreground">
              Survolez un pays pour voir son détail. Cliquez pour filtrer les régions et villes.
            </p>
          </div>
          {selectedIso2 && (
            <Button variant="outline" size="sm" onClick={() => setSelectedIso2(null)} className="h-7 gap-1.5 text-xs">
              <span>{countryFlag(selectedIso2)} {countryNameFr(selectedIso2)}</span>
              <X className="size-3.5" />
            </Button>
          )}
        </div>

        {loading ? (
          <Skeleton className="h-72 w-full" />
        ) : (
          <div className="relative overflow-hidden rounded-lg border bg-muted/20">
            <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full select-none" role="img" aria-label="Carte du monde des visiteurs">
              {mapFeatures.map((f) => {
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
                        count,
                        share: stat?.share ?? 0,
                      })
                    }
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => {
                      if (f.iso2 && count > 0) setSelectedIso2(isSelected ? null : f.iso2);
                    }}
                    className={cn(
                      "transition-colors duration-150 stroke-background stroke-[0.5]",
                      count > 0 ? "cursor-pointer" : "fill-muted-foreground/15",
                      isSelected && "stroke-foreground stroke-[1.25]",
                    )}
                    style={count > 0 ? { fill: "var(--primary)", fillOpacity: fillOpacity(count) } : undefined}
                  />
                );
              })}
            </svg>

            {hovered && (
              <div className="pointer-events-none absolute top-3 left-3 rounded-lg border bg-popover/95 px-3 py-2 text-xs shadow-sm backdrop-blur">
                <div className="font-medium">
                  {hovered.iso2 ? `${countryFlag(hovered.iso2)} ` : ""}
                  {hovered.name}
                </div>
                <div className="text-muted-foreground tabular-nums">
                  {hovered.count > 0
                    ? `${hovered.count} visite${hovered.count > 1 ? "s" : ""} · ${hovered.share}%`
                    : "Aucune visite enregistrée"}
                </div>
              </div>
            )}

            {data.countries.length > 0 && (
              <div className="absolute right-3 bottom-3 flex items-center gap-2 rounded-md border bg-popover/90 px-2.5 py-1 text-[10px] text-muted-foreground backdrop-blur">
                <span>0</span>
                <div className="h-2 w-16 rounded-full" style={{ background: "linear-gradient(to right, color-mix(in oklch, var(--primary) 20%, transparent), var(--primary))" }} />
                <span className="tabular-nums">{maxCount}</span>
              </div>
            )}
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="gap-0 p-5 sm:p-6">
          <h2 className="mb-4 text-sm font-medium">Pays</h2>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : !data.countries.length ? (
            <EmptyState icon={Globe} title="Aucun pays enregistré" description="Dès qu'un clic ou une visite contient un code pays CDN, il apparaît ici." />
          ) : (
            <div className="space-y-2.5">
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
                    <div className="flex items-center justify-between text-xs">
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

        <Card className="gap-0 p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium">Régions</h2>
            {selectedIso2 && <Badge variant="outline">{selectedIso2}</Badge>}
          </div>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : !filteredRegions.length ? (
            <EmptyState icon={MapPin} title="Aucune région enregistrée" description="Les régions sont capturées automatiquement via les en-têtes CDN (cf-region, x-vercel-ip-country-region)." />
          ) : (
            <div className="space-y-2">
              {filteredRegions.map((r) => (
                <div key={`${r.countryCode}:${r.name}`} className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{r.name}</div>
                    <div className="text-muted-foreground">{countryFlag(r.countryCode)} {r.countryName}</div>
                  </div>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    <strong className="text-foreground">{r.count}</strong> · {r.share}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="gap-0 p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium">Villes</h2>
            {selectedIso2 && <Badge variant="outline">{selectedIso2}</Badge>}
          </div>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : !filteredCities.length ? (
            <EmptyState icon={MapPin} title="Aucune ville enregistrée" description="Les villes sont capturées automatiquement via les en-têtes CDN (cf-ipcity, x-vercel-ip-city)." />
          ) : (
            <div className="space-y-2">
              {filteredCities.map((c) => (
                <div key={`${c.countryCode}:${c.name}`} className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{c.name}</div>
                    <div className="text-muted-foreground">{countryFlag(c.countryCode)} {c.countryName}</div>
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
