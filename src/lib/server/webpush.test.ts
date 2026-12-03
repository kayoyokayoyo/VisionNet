import { describe, expect, it } from "vitest";
import {
  encryptWebPushPayload,
  fromBase64Url,
  generateVapidKeys,
  signVapidJwt,
  toBase64Url,
} from "./webpush.server";

describe("webpush.server RFC 8291 & RFC 8292", () => {
  it("generates valid P-256 VAPID keys and signs ES256 JWT", async () => {
    const { publicKey, privateJwk } = await generateVapidKeys();
    const rawPub = fromBase64Url(publicKey);
    expect(rawPub.byteLength).toBe(65);
    expect(rawPub[0]).toBe(0x04);

    const jwt = await signVapidJwt("https://fcm.googleapis.com", "mailto:admin@visionnet.app", privateJwk);
    const parts = jwt.split(".");
    expect(parts).toHaveLength(3);
    const sig = fromBase64Url(parts[2]!);
    expect(sig.byteLength).toBe(64);
  });

  it("encrypts payload into valid RFC 8188 aes128gcm frame", async () => {
    const uaKp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const uaPub = toBase64Url(await crypto.subtle.exportKey("raw", uaKp.publicKey));
    const auth = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));

    const payload = JSON.stringify({ title: "VisionNet", body: "Test push", badgeCount: 3 });
    const frame = await encryptWebPushPayload(payload, uaPub, auth);

    // Header: 16 (salt) + 4 (rs=4096) + 1 (idlen=65) + 65 (asPub) = 86 bytes + ciphertext
    expect(frame.byteLength).toBeGreaterThan(86 + payload.length);
    expect(frame[20]).toBe(65);
    expect(frame[21]).toBe(0x04);
  });
});
