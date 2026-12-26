import type { NexonFailure } from "@memoa/contracts";
import { InvalidResponseError } from "@memoa/core";
import type { Runtime } from "../env";
import { guildPopulation, guildRanking } from "../guild";
import { body, fail, type App } from "../http";
import { sha256 } from "../code";
import { NexonError } from "../nexon";
import { keys, pushEndpoint } from "../push";
import { seal } from "../vault";

export function failureOf(error: unknown): NexonFailure | undefined {
  if (error instanceof NexonError) return { code: error.code, retryAt: error.retryAt };
  return error instanceof InvalidResponseError ? { code: "invalid_response", retryAt: null } : undefined;
}

export function guildRoutes(app: App, runtime: Runtime) {
  app.post("/guild/population", async (c) => {
    const { id, date } = await body(c);
    if (typeof id !== "string" || typeof date !== "string") return fail(c, "bad_request");
    try {
      return c.json(await guildPopulation(c.env, runtime, c.var.connection, id, date));
    } catch (error) {
      return fail(c, "unavailable", failureOf(error));
    }
  });

  app.post("/guild", async (c) => {
    const { id } = await body(c);
    if (typeof id !== "string") return fail(c, "bad_request");
    try {
      return c.json(await guildRanking(c.env, runtime, c.var.connection, id));
    } catch (error) {
      return fail(c, "unavailable", failureOf(error));
    }
  });

  app.post("/guild/alert", async (c) => {
    const { DB: db, KEY_SECRET: secret } = c.env;
    const connection = c.var.connection;
    if (!secret || !connection.credential || connection.mock) return fail(c, "forbidden");
    const { endpoint, id, action } = await body(c);
    if (action === "key") return c.json({ key: (await keys(db, secret)).public_key });
    if (!pushEndpoint(endpoint)) return fail(c, "bad_request");
    const hash = await sha256(endpoint);
    if (action === "status") {
      const current = await db
        .prepare("SELECT hero_id FROM guild_alerts WHERE connection_id = ? AND endpoint_hash = ?")
        .bind(connection.id, hash)
        .first<string>("hero_id");
      return c.json({ id: current });
    }
    if (action === "off") {
      await db
        .prepare("DELETE FROM guild_alerts WHERE connection_id = ? AND endpoint_hash = ?")
        .bind(connection.id, hash)
        .run();
    } else if (action === "on" && typeof id === "string") {
      const saved = await db
        .prepare(
          `INSERT INTO guild_alerts(endpoint_hash, sealed, connection_id, hero_id, origin)
        SELECT ?1, ?2, connection_id, id, ?5 FROM heroes WHERE connection_id = ?3 AND id = ?4 AND tracked = 1 AND listed = 1
        ON CONFLICT(endpoint_hash) DO UPDATE SET hero_id = excluded.hero_id, sealed = excluded.sealed, origin = excluded.origin
        WHERE guild_alerts.connection_id = excluded.connection_id RETURNING hero_id`,
        )
        .bind(hash, await seal(secret, hash, endpoint), connection.id, id, new URL(c.req.url).origin)
        .first();
      if (!saved) return fail(c, "bad_request");
    } else return fail(c, "bad_request");
    return c.body(null, 204);
  });
}
