import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";
import type { Bindings } from "../src/env";

const TABLES = ["assistant_reports", "push_key", "guild_alerts", "attempts", "party", "income", "calls", "cache", "heroes", "sessions", "challenges", "invites", "credentials", "connections", "users"];

/** 실행할 때와 같은 설정의 로컬 D1을 메모리에만 만들고 모든 마이그레이션을 적용한다. */
export async function openDatabase() {
  const platform = await getPlatformProxy<Bindings & Record<string, unknown>>({
    configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)), persist: false,
  });
  const db = platform.env.DB;
  const folder = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(folder).sort()) {
    const sql = readFileSync(new URL(file, folder), "utf8").replace(/--.*$/gm, "");
    await db.batch(sql.split(";").filter((part) => part.trim()).map((part) => db.prepare(part)));
  }
  return {
    db,
    clear: () => db.batch(TABLES.map((table) => db.prepare(`DELETE FROM ${table}`))),
    close: () => platform.dispose(),
  };
}
