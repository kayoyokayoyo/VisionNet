import { describe, expect, it } from "vitest";
import { conversionRate, directLinkUrl, generateCode } from "./channels";

describe("tracking links", () => {
  it("uses the SaaS domain directly with vn_ref, not a redirect", () => {
    expect(directLinkUrl("https://marketnet.app", "CODE234")).toBe("https://marketnet.app/?vn_ref=CODE234");
  });
  it("keeps the destination path and its query parameters", () => {
    expect(directLinkUrl("https://marketnet.app", "CODE234", "/signup?plan=pro")).toBe("https://marketnet.app/signup?plan=pro&vn_ref=CODE234");
  });
  it("generates codes accepted by the DB constraint (4-16 url-safe chars)", () => {
    for (let i = 0; i < 50; i++) expect(generateCode()).toMatch(/^[A-Za-z0-9_-]{4,16}$/);
  });
  it("conversion = signups / clicks, 0 when no click, capped at 100%", () => {
    expect(conversionRate(5, 20)).toBe(25);
    expect(conversionRate(3, 0)).toBe(0);
    expect(conversionRate(5, 1)).toBe(100);
  });
});
