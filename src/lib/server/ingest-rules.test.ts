import { describe, expect, it } from "vitest";
import { checkBrowserEvent, freshTimestamp, parseTimestamp, sameSite, signedPayload } from "./ingest-rules";

describe("public collect rules", () => {
  it("refuses revenue events from the browser", () => {
    expect(checkBrowserEvent("subscription_activated")).toMatchObject({ ok: false, status: 403 });
    expect(checkBrowserEvent("subscription_cancelled")).toMatchObject({ ok: false, status: 403 });
  });
  it("accepts visit, signup and activation", () => {
    for (const e of ["visit", "signup", "activation"]) expect(checkBrowserEvent(e).ok).toBe(true);
    expect(checkBrowserEvent("hack").ok).toBe(false);
  });
  it("origin must be the SaaS site (or a subdomain)", () => {
    expect(sameSite("https://www.marketnet.app", "https://marketnet.app")).toBe(true);
    expect(sameSite("https://app.marketnet.app", "https://marketnet.app")).toBe(true);
    expect(sameSite("https://evil.com", "https://marketnet.app")).toBe(false);
    expect(sameSite("https://marketnet.app.evil.com", "https://marketnet.app")).toBe(false);
  });
});

describe("signed server events", () => {
  it("new format signs timestamp.body, legacy signs body", () => {
    expect(signedPayload("site", "{}", "123")).toBe("123.{}");
    expect(signedPayload("legacy", "{}", "123")).toBe("{}");
  });
  it("timestamp must be within 5 minutes", () => {
    const now = 1_800_000_000_000;
    expect(freshTimestamp(parseTimestamp(now / 1000), now)).toBe(true);
    expect(freshTimestamp(parseTimestamp(String(now - 6 * 60_000)), now)).toBe(false);
    expect(freshTimestamp(parseTimestamp("nope"), now)).toBe(false);
  });
});
