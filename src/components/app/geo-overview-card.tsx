import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { feature } from "topojson-client";
import worldAtlas from "world-atlas/countries-110m.json";
import { ArrowRight, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import type { GeoSummary } from "@/lib/analytics-intelligence";
import { countryFlag, countryNameFr, NUMERIC_TO_ISO2 } from "@/lib/geo-codes";

type CountryFeature = GeoPermissibleObjects & {
  id?: string | number;
  properties?: { name?: string } | null;
};

const WIDTH = 640;
const HEIGHT = 320;

export function GeoOverviewCard({
  data,
  loading,
}: {
  data: GeoSummary;
  loading: boolean;
}) {
  const [hovered, setHovered] = useState<{
    name: string;
    detail: string;
  } | null>(null);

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
    const geo = {
      type: "FeatureCollection",
      features: countries,
    } as unknown as GeoPermissibleObjects;
    return geoNaturalEarth1().fitSize([WIDTH, HEIGHT], geo);
  }, [countries]);

  const pathGen = useMemo(() => geoPath(projection), [projection]);

  const byIso2 = useMemo(
    () => new Map(data.countries.map((c) => [c.code, c])),
    [data.countries],
  );
  const maxCount = data.countries[0]?.count ?? 0;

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

  const totalCountries = data.countries.reduce((n, c) => n + c.count, 0);
  const topCountries = data.countries.slice(0, 4);
  const othersCount = data.countries
    .slice(4)
    .reduce((n, c) => n + c.count, 0);

  return (
    <Card className="min-w-0 gap-0 p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
            <Globe className="size-4" />
          </div>
          <h2 className="text-sm font-medium">Répartition géographique</h2>
        </div>
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-muted-foreground"
        >
          <Link to="/analytique" search={{ tab: "geo" }}>
            Voir plus <ArrowRight />
          </Link>
        </Button>
      </div>

      {loading ? (
        <Skeleton className="h-56 w-full rounded-lg sm:h-64" />
      ) : data.countries.length === 0 ? (
        <EmptyState icon={Globe} title="Aucune donnée géographique" />
      ) : (
        <div className="animate-fade-in grid items-center gap-4 sm:grid-cols-12">
          <div className="relative min-w-0 sm:col-span-8">
            <svg
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              className="h-auto w-full select-none"
              role="img"
              aria-label="Carte mondiale de répartition des visiteurs"
            >
              {renderedFeatures.map((f) => {
                const match = f.iso2 ? byIso2.get(f.iso2) : undefined;
                const count = match?.count ?? 0;
                const opacity =
                  count > 0 && maxCount > 0
                    ? 0.3 + (count / maxCount) * 0.7
                    : 1;
                return (
                  <path
                    key={f.id}
                    d={f.d}
                    fill={
                      count > 0
                        ? "var(--color-primary)"
                        : "color-mix(in oklch, var(--muted-foreground) 18%, transparent)"
                    }
                    fillOpacity={opacity}
                    stroke="var(--color-card)"
                    strokeWidth={0.5}
                    className="transition-opacity duration-150 hover:opacity-100"
                    onMouseEnter={() => {
                      const share =
                        totalCountries > 0
                          ? ((count / totalCountries) * 100).toFixed(1)
                          : "0";
                      setHovered({
                        name: f.iso2
                          ? `${countryFlag(f.iso2)} ${f.name}`
                          : f.name,
                        detail:
                          count > 0
                            ? `${count.toLocaleString("fr-FR")} visite${count > 1 ? "s" : ""} (${share}%)`
                            : "Aucune visite",
                      });
                    }}
                    onMouseLeave={() => setHovered(null)}
                  />
                );
              })}

              {renderedCities.map((pt, i) => (
                <g key={`${pt.city}-${i}`}>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={6}
                    fill="var(--color-chart-2)"
                    fillOpacity={0.28}
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={2.5}
                    fill="var(--color-chart-2)"
                    onMouseEnter={() =>
                      setHovered({
                        name: pt.city,
                        detail: `${pt.count.toLocaleString("fr-FR")} visite${pt.count > 1 ? "s" : ""}`,
                      })
                    }
                    onMouseLeave={() => setHovered(null)}
                  />
                </g>
              ))}
            </svg>

            {hovered ? (
              <div className="pointer-events-none absolute bottom-2 left-2 rounded-md border bg-popover/95 px-2.5 py-1.5 text-xs shadow-sm backdrop-blur">
                <div className="font-medium text-popover-foreground">
                  {hovered.name}
                </div>
                <div className="text-muted-foreground">{hovered.detail}</div>
              </div>
            ) : null}
          </div>

          <ul className="space-y-2.5 text-xs sm:col-span-4 sm:text-sm">
            {topCountries.map((c) => {
              const share =
                totalCountries > 0
                  ? ((c.count / totalCountries) * 100).toFixed(1)
                  : "0.0";
              return (
                <li
                  key={c.code}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="truncate font-medium">
                    <span className="mr-1.5">{countryFlag(c.code)}</span>
                    {countryNameFr(c.code)}
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {share}%
                  </span>
                </li>
              );
            })}
            {othersCount > 0 ? (
              <li className="flex items-center justify-between gap-2 text-muted-foreground">
                <span className="truncate">Autres</span>
                <span className="shrink-0 tabular-nums">
                  {((othersCount / totalCountries) * 100).toFixed(1)}%
                </span>
              </li>
            ) : null}
          </ul>
        </div>
      )}
    </Card>
  );
}
