import { describe, expect, it } from "vitest";
import {
  computeDevices,
  computeGeo,
  computeIntelligence,
  computeRealtime,
  computeRetention,
} from "./analytics-intelligence";
import type { RawClickRow, VisitEventRow } from "./analytics-data";
import type { EventRow, LinkMeta } from "./analytics";
import { extractGeoHeaders, extractPath, extractSourceHost, parseUserAgent } from "./user-agent";

const links: LinkMeta[] = [
  { id: "l1", saas_id: "s1", code: "fb1", channel: "facebook", name: "Campagne FB" },
  { id: "l2", saas_id: "s1", code: "ig1", channel: "instagram", name: "Campagne IG" },
];

describe("user-agent & url helpers", () => {
  it("parses desktop, mobile, tablet, OS and browsers accurately", () => {
    expect(
      parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"),
    ).toEqual({ deviceType: "mobile", os: "iOS", browser: "Safari" });

    expect(
      parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0"),
    ).toEqual({ deviceType: "desktop", os: "Windows", browser: "Edge" });

    expect(
      parseUserAgent("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"),
    ).toEqual({ deviceType: "tablet", os: "iOS", browser: "Safari" });

    expect(parseUserAgent("")).toEqual({ deviceType: "unknown", os: "Inconnu", browser: "Inconnu" });
  });

  it("extracts paths, source hosts, and proxy geo headers", () => {
    expect(extractPath("https://app.example.com/pricing?plan=pro")).toBe("/pricing");
    expect(extractSourceHost("https://www.google.com/search?q=test")).toBe("google.com");
    expect(extractSourceHost(null)).toBe("Direct");

    const h = new Headers({
      "cf-ipcountry": "cd",
      "cf-region": "Kinshasa",
      "cf-ipcity": "Kinshasa",
    });
    expect(extractGeoHeaders(h)).toEqual({
      country: "CD",
      region: "Kinshasa",
      city: "Kinshasa",
      latitude: null,
      longitude: null,
    });
  });
});

describe("analytics-intelligence (real data only)", () => {
  it("computeRealtime returns zero counts with no recent activity", () => {
    const res = computeRealtime(links, [], [], [], Date.now());
    expect(res.active5m).toBe(0);
    expect(res.active30m).toBe(0);
    expect(res.pages).toEqual([]);
    expect(res.sources).toEqual([]);
    expect(res.feed).toEqual([]);
    expect(res.minuteSeries).toHaveLength(30);
  });

  it("computeRealtime counts active visitors in 5m and 30m windows", () => {
    const now = new Date("2026-12-22T12:00:00Z").getTime();
    const visitEvents: VisitEventRow[] = [
      {
        saas_id: "s1",
        link_id: "l1",
        event_type: "visit",
        external_user_id: "v1",
        visitor_id: "v1",
        step: "12:l1",
        created_at: new Date(now - 2 * 60_000).toISOString(),
        metadata: { url: "https://saas.io/home", page_path: "/home" },
      },
      {
        saas_id: "s1",
        link_id: "l2",
        event_type: "visit",
        external_user_id: "v2",
        visitor_id: "v2",
        step: "11:l2",
        created_at: new Date(now - 20 * 60_000).toISOString(),
        metadata: { url: "https://saas.io/pricing", page_path: "/pricing" },
      },
    ];
    const res = computeRealtime(links, [], visitEvents, [], now);
    expect(res.active5m).toBe(1);
    expect(res.active30m).toBe(2);
    expect(res.pages.length).toBe(2);
    expect(res.sources.length).toBe(2);
  });

  it("computeIntelligence disables forecast with fewer than 4 active days", () => {
    const from = new Date("2026-12-01T00:00:00Z");
    const to = new Date("2026-12-10T00:00:00Z");
    const res = computeIntelligence(from, to, links, [], [], [], [], "s1");
    expect(res.hasEnoughForForecast).toBe(false);
    expect(res.anomalies).toEqual([]);
  });

  it("computeRetention identifies new vs returning visitors and median delay", () => {
    const from = new Date("2026-12-01T00:00:00Z");
    const to = new Date("2026-12-10T00:00:00Z");
    const visitEvents: VisitEventRow[] = [
      { saas_id: "s1", link_id: "l1", event_type: "visit", external_user_id: "v1", visitor_id: "v1", step: "1", created_at: "2026-12-01T10:00:00Z" },
      { saas_id: "s1", link_id: "l1", event_type: "visit", external_user_id: "v1", visitor_id: "v1", step: "2", created_at: "2026-12-03T10:00:00Z" },
      { saas_id: "s1", link_id: "l1", event_type: "visit", external_user_id: "v2", visitor_id: "v2", step: "3", created_at: "2026-12-02T10:00:00Z" },
    ];
    const events: EventRow[] = [
      { saas_id: "s1", link_id: "l1", event_type: "signup", external_user_id: "u1", visitor_id: "v1", step: "", created_at: "2026-12-01T11:00:00Z" },
      { saas_id: "s1", link_id: "l1", event_type: "subscription_activated", external_user_id: "u1", visitor_id: "v1", step: "", created_at: "2026-12-01T13:00:00Z" },
    ];
    const res = computeRetention(from, to, [], visitEvents, events);
    expect(res.uniqueVisitors).toBe(2);
    expect(res.returningVisitors).toBe(1);
    expect(res.newVisitors).toBe(1);
    expect(res.retentionRate).toBe(50);
    expect(res.medianHoursToSubscribe).toBe(2);
  });

  it("computeDevices and computeGeo aggregate strictly collected records", () => {
    const rawClicks: RawClickRow[] = [
      {
        id: "c1",
        link_id: "l1",
        country: "CD",
        user_agent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36",
        referrer: null,
        ip_hash: "h1",
        created_at: "2026-12-05T10:00:00Z",
      },
      {
        id: "c2",
        link_id: "l1",
        country: null,
        user_agent: null,
        referrer: null,
        ip_hash: "h2",
        created_at: "2026-12-05T11:00:00Z",
      },
    ];
    const visitEvents: VisitEventRow[] = [
      {
        saas_id: "s1",
        link_id: "l1",
        event_type: "visit",
        external_user_id: "v1",
        visitor_id: "v1",
        step: "1",
        created_at: "2026-12-05T12:00:00Z",
        metadata: { device_type: "desktop", os: "macOS", browser: "Safari", country: "FR", region: "Île-de-France", city: "Paris" },
      },
    ];

    const dev = computeDevices(rawClicks, visitEvents);
    expect(dev.knownTotal).toBe(2);
    expect(dev.unknownTotal).toBe(1);
    expect(dev.devices.map((d) => d.key)).toContain("mobile");
    expect(dev.devices.map((d) => d.key)).toContain("desktop");

    const geo = computeGeo(rawClicks, visitEvents);
    expect(geo.knownCountriesTotal).toBe(2);
    expect(geo.unknownTotal).toBe(1);
    expect(geo.countries.map((c) => c.code).sort()).toEqual(["CD", "FR"]);
    expect(geo.regions[0]?.name).toBe("Île-de-France");
    expect(geo.cities[0]?.name).toBe("Paris");
  });
});
