// Server-only Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID ES256) using Web Crypto.
// Zero external dependencies: compatible with Node, Bun, and edge/workerd runtimes.
import { decrypt, encrypt } from "./crypto";

export type StoredPushSubscription = {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string | undefined;
  createdAt: string;
};

export type WebPushConfig = {
  publicKey: string;
  privateJwk: JsonWebKey;
  subject: string;
  subscriptions: StoredPushSubscription[];
  unreadCount?: number | undefined;
};

export type WebPushPayload = {
  title: string;
  body: string;
  url?: string | undefined;
  tag?: string | undefined;
  incrementBadge?: boolean | undefined;
};

type Db = any;

const enc = new TextEncoder();

export function toBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(str: string): Uint8Array {
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

async function hmacSha256(keyBytes: Uint8Array, msg: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength) as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    msg.buffer.slice(msg.byteOffset, msg.byteOffset + msg.byteLength) as ArrayBuffer,
  );
  return new Uint8Array(sig);
}

export async function generateVapidKeys(): Promise<{ publicKey: string; privateJwk: JsonWebKey }> {
  const kp = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const rawPub = await crypto.subtle.exportKey("raw", kp.publicKey);
  const privateJwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  return {
    publicKey: toBase64Url(rawPub),
    privateJwk,
  };
}

export async function signVapidJwt(
  audience: string,
  subject: string,
  privateJwk: JsonWebKey,
  expSeconds = Math.floor(Date.now() / 1000) + 12 * 3600,
): Promise<string> {
  const header = toBase64Url(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = toBase64Url(enc.encode(JSON.stringify({ aud: audience, exp: expSeconds, sub: subject })));
  const unsigned = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    "jwk",
    privateJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    enc.encode(unsigned),
  );
  return `${unsigned}.${toBase64Url(sig)}`;
}

/** Encrypts a Web Push payload according to RFC 8291 (aes128gcm). */
export async function encryptWebPushPayload(
  plaintext: string,
  uaPublicB64: string,
  authSecretB64: string,
): Promise<Uint8Array> {
  const uaPublicBytes = fromBase64Url(uaPublicB64);
  const authSecret = fromBase64Url(authSecretB64);

  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    uaPublicBytes.buffer.slice(uaPublicBytes.byteOffset, uaPublicBytes.byteOffset + uaPublicBytes.byteLength) as ArrayBuffer,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );

  const asKeyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const asPublicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", asKeyPair.publicKey));
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaPublicKey }, asKeyPair.privateKey, 256),
  );

  const salt = crypto.getRandomValues(new Uint8Array(16));

  // RFC 8291 Section 3.3
  const prkKey = await hmacSha256(authSecret, sharedSecret);
  const keyInfo = concatBytes(enc.encode("WebPush: info\0"), uaPublicBytes, asPublicBytes);
  const ikm = await hmacSha256(prkKey, concatBytes(keyInfo, new Uint8Array([0x01])));

  // RFC 8291 Section 3.4 / RFC 8188
  const prk = await hmacSha256(salt, ikm);
  const cek = (await hmacSha256(prk, concatBytes(enc.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([0x01])))).slice(0, 16);
  const nonce = (await hmacSha256(prk, concatBytes(enc.encode("Content-Encoding: nonce\0"), new Uint8Array([0x01])))).slice(0, 12);

  const cekKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const padded = concatBytes(enc.encode(plaintext), new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce },
      cekKey,
      padded.buffer.slice(padded.byteOffset, padded.byteOffset + padded.byteLength) as ArrayBuffer,
    ),
  );

  // RFC 8188 header: salt(16) || rs(4, 4096) || idlen(1, 65) || asPublic(65)
  const header = new Uint8Array(16 + 4 + 1 + asPublicBytes.byteLength);
  header.set(salt, 0);
  header[16] = 0x00;
  header[17] = 0x00;
  header[18] = 0x10;
  header[19] = 0x00;
  header[20] = asPublicBytes.byteLength;
  header.set(asPublicBytes, 21);

  return concatBytes(header, ciphertext);
}

export async function loadWebPush(db: Db): Promise<WebPushConfig | null> {
  const { data } = await db
    .from("integrations")
    .select("config_encrypted")
    .eq("type", "webpush")
    .maybeSingle();
  if (!data?.config_encrypted) return null;
  try {
    const parsed = JSON.parse(await decrypt(data.config_encrypted)) as WebPushConfig;
    if (!parsed?.publicKey || !parsed?.privateJwk) return null;
    return {
      ...parsed,
      subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
      unreadCount: typeof parsed.unreadCount === "number" ? parsed.unreadCount : 0,
    };
  } catch {
    return null;
  }
}

export async function saveWebPush(db: Db, config: WebPushConfig, status = "active"): Promise<void> {
  const { error } = await db
    .from("integrations")
    .upsert(
      {
        type: "webpush",
        status,
        config_encrypted: await encrypt(JSON.stringify(config)),
      },
      { onConflict: "type" },
    );
  if (error) throw new Error(error.message);
}

export async function ensureWebPushConfig(db: Db): Promise<WebPushConfig> {
  const existing = await loadWebPush(db);
  if (existing) return existing;
  const { publicKey, privateJwk } = await generateVapidKeys();
  const created: WebPushConfig = {
    publicKey,
    privateJwk,
    subject: "mailto:admin@visionnet.app",
    subscriptions: [],
    unreadCount: 0,
  };
  await saveWebPush(db, created, "active");
  return created;
}

export async function upsertPushSubscription(db: Db, sub: StoredPushSubscription): Promise<number> {
  const cfg = await ensureWebPushConfig(db);
  const filtered = cfg.subscriptions.filter((s) => s.endpoint !== sub.endpoint);
  const next = [...filtered, sub].slice(-25); // Keep up to 25 devices
  await saveWebPush(db, { ...cfg, subscriptions: next }, "active");
  return next.length;
}

export async function removePushSubscription(db: Db, endpoint: string): Promise<void> {
  const cfg = await loadWebPush(db);
  if (!cfg) return;
  const next = cfg.subscriptions.filter((s) => s.endpoint !== endpoint);
  await saveWebPush(db, { ...cfg, subscriptions: next }, "active");
}

export async function resetWebPushBadge(db: Db): Promise<void> {
  const cfg = await loadWebPush(db);
  if (!cfg || !cfg.unreadCount) return;
  await saveWebPush(db, { ...cfg, unreadCount: 0 }, "active");
}

export async function sendWebPushToAll(
  db: Db,
  payload: WebPushPayload,
): Promise<{ sent: number; failed: number; pruned: number }> {
  const cfg = await loadWebPush(db);
  if (!cfg || cfg.subscriptions.length === 0) {
    return { sent: 0, failed: 0, pruned: 0 };
  }

  const nextUnread = payload.incrementBadge === false
    ? (cfg.unreadCount ?? 0)
    : (cfg.unreadCount ?? 0) + 1;

  const bodyJson = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url ?? "/evenements",
    tag: payload.tag ?? `vn-${Date.now()}`,
    badgeCount: nextUnread,
  });

  const expiredEndpoints = new Set<string>();
  let sent = 0;
  let failed = 0;

  await Promise.all(
    cfg.subscriptions.map(async (sub) => {
      try {
        const audience = new URL(sub.endpoint).origin;
        const jwt = await signVapidJwt(audience, cfg.subject, cfg.privateJwk);
        const encrypted = await encryptWebPushPayload(bodyJson, sub.keys.p256dh, sub.keys.auth);

        const res = await fetch(sub.endpoint, {
          method: "POST",
          headers: {
            Authorization: `vapid t=${jwt}, k=${cfg.publicKey}`,
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            TTL: "86400",
            Urgency: "high",
          },
          body: encrypted as BodyInit,
        });

        if (res.status === 201 || res.status === 200 || res.status === 202) {
          sent += 1;
        } else if (res.status === 404 || res.status === 410) {
          expiredEndpoints.add(sub.endpoint);
        } else {
          failed += 1;
        }
      } catch {
        failed += 1;
      }
    }),
  );

  const remaining = cfg.subscriptions.filter((s) => !expiredEndpoints.has(s.endpoint));
  if (expiredEndpoints.size > 0 || nextUnread !== (cfg.unreadCount ?? 0)) {
    await saveWebPush(
      db,
      {
        ...cfg,
        subscriptions: remaining,
        unreadCount: nextUnread,
      },
      "active",
    ).catch(() => undefined);
  }

  return { sent, failed, pruned: expiredEndpoints.size };
}

const PUSH_EVENT_TITLES: Record<string, string> = {
  signup: "Nouvelle inscription",
  activation: "Onboarding terminé (Offre gratuite)",
  subscription_activated: "Nouvel abonnement payant",
  subscription_cancelled: "Abonnement annulé",
};

/** Called after a real non-duplicate event is stored. Never throws. */
export async function notifyWebPushEvent(
  db: Db,
  ev: {
    saas_id: string;
    event_type: string;
    external_user_id: string;
    step: string;
    metadata: Record<string, unknown>;
  },
): Promise<void> {
  try {
    const title = PUSH_EVENT_TITLES[ev.event_type];
    if (!title) return;

    const { data: saas } = await db.from("saas").select("name").eq("id", ev.saas_id).maybeSingle();
    const saasName = saas?.name ?? "VisionNet";
    const meta = ev.metadata ?? {};
    const displayName =
      (typeof meta["name"] === "string" && meta["name"].trim()) ||
      (typeof meta["full_name"] === "string" && meta["full_name"].trim()) ||
      (typeof meta["user_name"] === "string" && meta["user_name"].trim()) ||
      (typeof meta["email"] === "string" && meta["email"].trim()) ||
      null;
    const userLabel =
      displayName ??
      (ev.external_user_id.length > 24 ? `${ev.external_user_id.slice(0, 20)}…` : ev.external_user_id);

    await sendWebPushToAll(db, {
      title,
      body: `${saasName} · ${userLabel}${ev.step ? ` (${ev.step})` : ""}`,
      url: "/evenements",
      tag: `vn-${ev.event_type}-${Date.now()}`,
      incrementBadge: true,
    });
  } catch (e) {
    console.error("webpush notify failed", e instanceof Error ? e.message : e);
  }
}
