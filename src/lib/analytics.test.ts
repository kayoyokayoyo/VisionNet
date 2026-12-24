import { describe, expect, it } from "vitest";
import { blockingStep, buildJourneyFlow, funnel, kpis, sankey, userJourneys, type EventRow } from "./analytics";

const ev = (u: string, t: string, step = "", link: string | null = "l1"): EventRow =>
  ({ saas_id: "s1", link_id: link, event_type: t, external_user_id: u, step, created_at: new Date().toISOString() });

describe("analytics", () => {
  it("conversion = subscriptions / clicks, capped at 100%", () => {
    const k = kpis([{ link_id: "l1", created_at: "" }, { link_id: "l1", created_at: "" }], [ev("a", "signup"), ev("a", "subscription_activated")]);
    expect(k).toMatchObject({ clicks: 2, signups: 1, subscriptions: 1, conversion: 50 });
    const capped = kpis([{ link_id: "l1", created_at: "" }], [ev("a", "subscription_activated"), ev("b", "subscription_activated"), ev("c", "subscription_activated")]);
    expect(capped.conversion).toBe(100);
  });
  it("funnel goes clicks → signups → steps → paid", () => {
    const f = funnel("s1", [{ id: "l1", saas_id: "s1", channel: "facebook", name: "x" }], [{ link_id: "l1", created_at: "" }],
      [ev("a", "signup"), ev("b", "signup"), ev("a", "onboarding_step", "profil"), ev("a", "subscription_activated")]);
    expect(f.map((s) => s.value)).toEqual([1, 2, 1, 1]);
  });
  it("blocking step = most frequent last step of non-subscribers", () => {
    const b = blockingStep("s1", [ev("a", "signup"), ev("a", "onboarding_step", "profil"), ev("b", "signup"), ev("b", "onboarding_step", "profil"), ev("c", "signup")]);
    expect(b).toEqual({ step: "profil", users: 2 });
  });
  it("excludes activated free-plan users from blocking step", () => {
    const b = blockingStep("s1", [
      ev("a", "signup"),
      ev("a", "onboarding_step", "profil"),
      ev("a", "activation"),
    ]);
    expect(b).toBeNull();
  });
  it("sankey builds unique nodes, accurate flow links and per-source summaries", () => {
    const links = [
      { id: "l1", saas_id: "s1", channel: "facebook", name: "FB" },
      { id: "l2", saas_id: "s1", channel: "whatsapp", name: "WA" },
    ];
    const clicks = [
      { link_id: "l1", saas_id: "s1", created_at: "" },
      { link_id: "l1", saas_id: "s1", created_at: "" },
      { link_id: "l2", saas_id: "s1", created_at: "" },
    ];
    const events = [
      ev("u1", "signup", "", "l1"),
      ev("u1", "onboarding_step", "step1", "l1"),
      ev("u1", "subscription_activated", "", "l1"),
    ];
    const flow = sankey(links, clicks, events, (c) => c, "s1", "channel");
    expect(flow.totalVisits).toBe(3);
    expect(flow.totalUsers).toBe(1);
    const fb = flow.sources?.find((s) => s.name === "facebook");
    const wa = flow.sources?.find((s) => s.name === "whatsapp");
    expect(fb).toMatchObject({ visits: 2, signups: 1, activated: 1, paid: 1, cancelled: 0 });
    expect(wa).toMatchObject({ visits: 1, signups: 0, activated: 0, paid: 0, cancelled: 0 });
  });
  it("userJourneys extracts userName and userEmail from event metadata", () => {
    const journeys = userJourneys(
      [],
      [{ ...ev("u_123", "signup"), metadata: { name: "Jean Dupont", email: "jean@example.com" } }],
    );
    expect(journeys[0]).toMatchObject({
      userId: "u_123",
      userName: "Jean Dupont",
      userEmail: "jean@example.com",
    });
  });
  it("resolves real channel from ref_code even if link_id points to system link", () => {
    const links = [
      { id: "sys", saas_id: "s1", code: "sys123", channel: "unknown", name: "Système", system_kind: "unknown" },
      { id: "l_ig", saas_id: "s1", code: "KgNvQ7p", channel: "instagram", name: "IG_Landry", system_kind: null },
    ];
    const events: EventRow[] = [
      { ...ev("u_ig", "signup", "", "sys"), ref_code: "KgNvQ7p" },
    ];
    const journeys = userJourneys(links, events);
    expect(journeys[0]?.channel).toBe("instagram");
    const flow = sankey(links, [], events, (c) => c, "s1", "channel");
    expect(flow.sources?.some((s) => s.name === "instagram" && s.signups === 1)).toBe(true);
  });
  it("buildJourneyFlow aggregates across SaaS and filters by SaaS, source, link, and journeyType", () => {
    const links = [
      { id: "l1", saas_id: "s1", channel: "facebook", name: "FB_Promo" },
      { id: "l2", saas_id: "s2", channel: "whatsapp", name: "WA_Launch" },
    ];
    const clicks = [
      { link_id: "l1", saas_id: "s1", created_at: "" },
      { link_id: "l1", saas_id: "s1", created_at: "" },
      { link_id: "l2", saas_id: "s2", created_at: "" },
    ];
    const events: EventRow[] = [
      ev("u1", "signup", "", "l1"),
      ev("u1", "onboarding_step", "profil", "l1"),
      ev("u1", "subscription_activated", "", "l1"),
      { ...ev("u2", "signup", "", "l2"), saas_id: "s2" },
    ];

    const allFlow = buildJourneyFlow(links, clicks, events, (c) => c, { saasId: "all" });
    expect(allFlow.totalVisits).toBe(3);
    expect(allFlow.totalSignups).toBe(2);
    expect(allFlow.totalActivated).toBe(1);
    expect(allFlow.totalPaid).toBe(1);
    expect(allFlow.totalDropoffs).toBe(2); // 1 visit-only + 1 stopped at signup

    const s1Only = buildJourneyFlow(links, clicks, events, (c) => c, { saasId: "s1" });
    expect(s1Only.totalVisits).toBe(2);
    expect(s1Only.totalSignups).toBe(1);
    expect(s1Only.totalPaid).toBe(1);

    const convertedOnly = buildJourneyFlow(links, clicks, events, (c) => c, {
      saasId: "all",
      journeyType: "converted",
    });
    expect(convertedOnly.totalSignups).toBe(1);
    expect(convertedOnly.totalPaid).toBe(1);
    expect(convertedOnly.totalDropoffs).toBe(0);

    const dropoffOnly = buildJourneyFlow(links, clicks, events, (c) => c, {
      saasId: "all",
      source: "whatsapp",
      journeyType: "dropoff",
    });
    expect(dropoffOnly.totalSignups).toBe(1);
    expect(dropoffOnly.totalPaid).toBe(0);
    expect(dropoffOnly.totalDropoffs).toBe(1);

    const byLink = buildJourneyFlow(links, clicks, events, (c) => c, {
      saasId: "s2",
      linkId: "l2",
      groupBy: "link",
    });
    expect(byLink.sources?.[0]?.name).toBe("WA_Launch");
  });
});
