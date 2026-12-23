import { flagReminder, rankingDate } from "@memoa/core";
import { toBase64Url } from "./base64";
import { sha256 } from "./code";
import type { Bindings, Connection, Runtime } from "./env";
import { guildRanking } from "./guild";
import { body, fail, type App } from "./http";
import { seal, unseal } from "./vault";

type Keys = { public_key: string; sealed: string };
const curve = { name: "ECDSA", namedCurve: "P-256" };

async function keys(db: D1Database, secret: string): Promise<Keys> {
  const read = () => db.prepare("SELECT * FROM push_key WHERE id = 1").first<Keys>();
  const existing = await read();
  if (existing) return existing;
  const pair = await crypto.subtle.generateKey(curve, true, ["sign", "verify"]) as CryptoKeyPair;
  const publicKey = toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey) as ArrayBuffer));
  const privateKey = JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey));
  await db.prepare("INSERT OR IGNORE INTO push_key VALUES (1, ?, ?)").bind(publicKey, await seal(secret, "vapid", privateKey)).run();
  return (await read())!;
}

export function pushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048 || !URL.canParse(value)) return false;
  const url = new URL(value);
  return !url.username && !url.password && !url.hash && (
    (url.origin === "https://fcm.googleapis.com" && /^\/wp\/|^\/fcm\/send\//.test(url.pathname)) ||
    (url.origin === "https://updates.push.services.mozilla.com" && url.pathname.startsWith("/wpush/")) ||
    url.origin === "https://web.push.apple.com" ||
    /^https:\/\/[a-z0-9-]+\.notify\.windows\.com$/.test(url.origin)
  );
}

export function guildRoutes(app: App, runtime: Runtime) {
  app.post("/guild", async c => {
    const { id } = await body(c);
    if (typeof id !== "string") return fail(c, "bad_request");
    try {
      return c.json(await guildRanking(c.env, runtime, c.var.connection, id));
    } catch { return fail(c, "unavailable"); }
  });

  app.post("/guild/alert", async c => {
    const { DB: db, KEY_SECRET: secret } = c.env;
    const connection = c.var.connection;
    if (!secret || !connection.credential || connection.mock) return fail(c, "forbidden");
    const { endpoint, id, action } = await body(c);
    if (action === "key") return c.json({ key: (await keys(db, secret)).public_key });
    if (!pushEndpoint(endpoint)) return fail(c, "bad_request");
    const hash = await sha256(endpoint);
    if (action === "status") {
      const current = await db.prepare("SELECT hero_id FROM guild_alerts WHERE connection_id = ? AND endpoint_hash = ?")
        .bind(connection.id, hash).first<string>("hero_id");
      return c.json({ id: current });
    }
    if (action === "off") {
      await db.prepare("DELETE FROM guild_alerts WHERE connection_id = ? AND endpoint_hash = ?").bind(connection.id, hash).run();
    } else if (action === "on" && typeof id === "string") {
      const saved = await db.prepare(`INSERT INTO guild_alerts(endpoint_hash, sealed, connection_id, hero_id, origin)
        SELECT ?1, ?2, connection_id, id, ?5 FROM heroes WHERE connection_id = ?3 AND id = ?4 AND tracked = 1 AND listed = 1
        ON CONFLICT(endpoint_hash) DO UPDATE SET hero_id = excluded.hero_id, sealed = excluded.sealed, origin = excluded.origin
        WHERE guild_alerts.connection_id = excluded.connection_id RETURNING hero_id`)
        .bind(hash, await seal(secret, hash, endpoint), connection.id, id, new URL(c.req.url).origin).first();
      if (!saved) return fail(c, "bad_request");
    } else return fail(c, "bad_request");
    return c.body(null, 204);
  });
}

const encode = (value: object) => toBase64Url(new TextEncoder().encode(JSON.stringify(value)));

// RFC 8292. 본문 없는 푸시로 길드와 캐릭터 정보를 알림 서비스에 보내지 않는다.
async function authorization(pair: Keys, secret: string, endpoint: string, origin: string, now: number) {
  const jwk = await unseal(secret, "vapid", pair.sealed);
  if (!jwk) throw new Error("vapid");
  const key = await crypto.subtle.importKey("jwk", JSON.parse(jwk), curve, false, ["sign"]);
  const data = encode({ typ: "JWT", alg: "ES256" }) + "." + encode({
    aud: new URL(endpoint).origin, sub: origin, exp: Math.floor(now / 1000) + 3600,
  });
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(data));
  return "vapid t=" + data + "." + toBase64Url(new Uint8Array(signature)) + ", k=" + pair.public_key;
}

type Alert = Connection & { sent: string | null; endpoint_hash: string; sealed: string; hero_id: string; origin: string };

export async function notifyGuilds(env: Bindings, runtime: Runtime) {
  const { DB: db, KEY_SECRET: secret } = env;
  if (!secret) return;
  const rows = await db.prepare(`SELECT a.*, c.id, c.mock, c.credential FROM guild_alerts a JOIN connections c ON c.id = a.connection_id
    JOIN heroes h ON h.connection_id = c.id AND h.id = a.hero_id
    WHERE c.credential IS NOT NULL AND c.mock IS NULL AND h.tracked = 1 AND h.listed = 1`).all<Alert>();
  for (const row of rows.results) {
    if (row.sent === rankingDate(runtime.now())) continue;
    const hash = row.endpoint_hash;
    try {
      const guild = await guildRanking(env, runtime, row, row.hero_id, true);
      if (!guild || !flagReminder(runtime.now(), guild.date, guild.flag)) continue;
      const endpoint = await unseal(secret, hash, row.sealed);
      if (!pushEndpoint(endpoint)) continue;
      const auth = await authorization(await keys(db, secret), secret, endpoint, row.origin, runtime.now());
      const claim = await db.prepare("UPDATE guild_alerts SET sent = ?1 WHERE endpoint_hash = ?2 AND hero_id = ?3 AND sent IS NOT ?1 RETURNING sent")
        .bind(guild.date, hash, row.hero_id).first();
      if (!claim) continue;
      const result = await runtime.transport(new Request(endpoint, {
        method: "POST", redirect: "manual", headers: { Authorization: auth, TTL: "10800", Urgency: "high" },
      })).catch(() => null);
      if (result?.status === 404 || result?.status === 410)
        await db.prepare("DELETE FROM guild_alerts WHERE endpoint_hash = ?").bind(hash).run();
      else if (!result?.ok)
        await db.prepare("UPDATE guild_alerts SET sent = NULL WHERE endpoint_hash = ? AND sent = ?").bind(hash, guild.date).run();
    } catch { console.warn("길드 알림 조회 또는 발송 실패"); }
  }
}
