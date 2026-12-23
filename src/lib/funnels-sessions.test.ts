import { describe, expect, it } from "vitest";
import { buildDefaultFunnel, computeFunnel, discoverOnboardingSteps } from "./funnels";
import { buildSessions, maskSensitiveText, maskVisitorId, sanitizeMetadata } from "./sessions";
import type { EventRow, LinkMeta } from "./analytics";
import type { VisitEventRow } from "./analytics-data";

const links: LinkMeta[] = [
  { id: "l1", saas_id: "s1", code: "fb1", channel: "facebook", name: "FB" },
  { id: "l2", saas_id: "s1", code: "ig1", channel: "instagram", name: "IG" },
];

describe("funnels", () => {
  it("computes progression, drop-off, biggest drop-off and channel filters", () => {
    const events: EventRow[] = [
      { saas_id: "s1", link_id: "l1", event_type: "signup", external_user_id: "u1", step: "", created_at: "2026-12-10T10:00:00Z" },
      { saas_id: "s1", link_id: "l1", event_type: "signup", external_user_id: "u2", step: "", created_at: "2026-12-10T10:01:00Z" },
      { saas_id: "s1", link_id: "l2", event_type: "signup", external_user_id: "u3", step: "", created_at: "2026-12-10T10:02:00Z" },
      { saas_id: "s1", link_id: "l1", event_type: "onboarding_step", external_user_id: "u1", step: "profil", created_at: "2026-12-10T10:05:00Z" },
      { saas_id: "s1", link_id: "l1", event_type: "subscription_activated", external_user_id: "u1", step: "", created_at: "2026-12-10T10:10:00Z" },
    ];
    const clicks = [
      { link_id: "l1", saas_id: "s1", created_at: "2026-12-10T09:59:00Z" },
      { link_id: "l1", saas_id: "s1", created_at: "2026-12-10T09:59:10Z" },
      { link_id: "l1", saas_id: "s1", created_at: "2026-12-10T09:59:20Z" },
      { link_id: "l2", saas_id: "s1", created_at: "2026-12-10T09:59:30Z" },
    ];

    expect(discoverOnboardingSteps(events)).toEqual(["profil"]);
    const def = buildDefaultFunnel(events);
    const res = computeFunnel(def, links, clicks, events, "all");
    expect(res.entered).toBe(4);
    expect(res.converted).toBe(1);
    expect(res.overallConversion).toBe(25);
    expect(res.biggestDropOff?.label).toBe("profil");
    expect(res.biggestDropOff?.dropOffCount).toBe(2);

    const igOnly = computeFunnel(def, links, clicks, events, "instagram");
    expect(igOnly.entered).toBe(1);
    expect(igOnly.converted).toBe(0);
  });
});

describe("sessions & privacy masking", () => {
  it("masks emails, long numbers and sensitive metadata keys", () => {
    expect(maskSensitiveText("Contact jean@example.com id 123456789")).toBe("Contact j***@e***.com id 12***89");
    expect(maskVisitorId("abcdef1234567890")).toBe("abcd…7890");
    expect(
      sanitizeMetadata({
        password: "secret",
        api_token: "abc",
        email: "x@y.com",
        plan: "pro",
        device_type: "mobile",
      }),
    ).toEqual({ plan: "pro", device_type: "mobile" });
  });

  it("splits sessions by 30m inactivity and classifies conversion vs bounce", () => {
    const visits: VisitEventRow[] = [
      {
        saas_id: "s1",
        link_id: "l1",
        event_type: "visit",
        external_user_id: "v1",
        visitor_id: "v1",
        step: "1",
        created_at: "2026-12-10T10:00:00Z",
        metadata: { page_path: "/", device_type: "mobile", os: "iOS", browser: "Safari", country: "CD", city: "Kinshasa" },
      },
      {
        saas_id: "s1",
        link_id: "l1",
        event_type: "visit",
        external_user_id: "v1",
        visitor_id: "v1",
        step: "2",
        created_at: "2026-12-10T12:00:00Z",
        metadata: { page_path: "/pricing", device_type: "mobile", os: "iOS", browser: "Safari", country: "CD", city: "Kinshasa" },
      },
    ];
    const events: EventRow[] = [
      {
        saas_id: "s1",
        link_id: "l1",
        event_type: "signup",
        external_user_id: "u1",
        visitor_id: "v1",
        step: "",
        created_at: "2026-12-10T10:05:00Z",
      },
    ];
    const sessions = buildSessions(links, [], visits, events);
    expect(sessions).toHaveLength(2);
    expect(sessions[0]?.sessionType).toBe("bounce");
    expect(sessions[1]?.sessionType).toBe("conversion");
    expect(sessions[1]?.locationLabel).toContain("Kinshasa");
  });
});
