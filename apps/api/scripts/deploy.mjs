// 운영에 올린다. 처음이면 DB와 암호화 비밀도 만든다. 먼저 `npx wrangler login`이 필요하다.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { wrangler } from "./run.mjs";

const PRODUCTION = ["--env", "production"];
const config = new URL("../wrangler.jsonc", import.meta.url);

const text = readFileSync(config, "utf8");
if (text.includes('"database_id": "TODO"')) {
  const found = JSON.parse(wrangler(["d1", "list", "--json"])).find((db) => db.name === "memoa");
  if (!found) wrangler(["d1", "create", "memoa", "--location", "apac"]);
  const id = (found ?? JSON.parse(wrangler(["d1", "list", "--json"])).find((db) => db.name === "memoa")).uuid;
  writeFileSync(config, text.replace('"database_id": "TODO"', `"database_id": "${id}"`));
  console.log("운영 DB를 연결했습니다. 바뀐 wrangler.jsonc를 커밋하세요.");
}

// 코드보다 먼저 적용하므로 마이그레이션은 이전 코드도 읽을 수 있어야 한다
wrangler(["d1", "migrations", "apply", "DB", "--remote", ...PRODUCTION], { show: true });
wrangler(["deploy", ...PRODUCTION], { show: true });

// 비밀은 화면과 파일에 남기지 않고 바로 넘긴다. 이미 있으면 바꾸지 않는다
const secrets = new Set(JSON.parse(wrangler(["secret", "list", "--format", "json", ...PRODUCTION])).map(({ name }) => name));
if (!secrets.has("KEY_SECRET")) {
  wrangler(["secret", "put", "KEY_SECRET", ...PRODUCTION], { input: randomBytes(32).toString("base64") });
  console.log("넥슨 키를 암호화할 운영 비밀을 만들었습니다.");
}

// AI 사용량 조회와 신고 봇의 값은 로컬 설정에 있을 때만 옮긴다. 토큰을 바꾸면 `wrangler secret put`으로 직접 넣는다
const local = new URL("../.dev.vars", import.meta.url);
const lines = existsSync(local) ? readFileSync(local, "utf8").split(/\r?\n/) : [];
for (const name of ["CF_ANALYTICS_TOKEN", "CF_ACCOUNT_ID", "DISCORD_BOT_TOKEN", "DISCORD_REPORT_CHANNEL"]) {
  const value = lines.findLast((line) => line.startsWith(name + "="))?.slice(name.length + 1).replace(/^"|"$/g, "");
  if (!value || secrets.has(name)) continue;
  wrangler(["secret", "put", name, ...PRODUCTION], { input: value });
  console.log(`${name}을 운영에 넣었습니다.`);
}
