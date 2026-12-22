// 운영에 올린다. 처음이면 DB와 암호화 비밀도 만든다. 먼저 `npx wrangler login`이 필요하다.
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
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
if (!JSON.parse(wrangler(["secret", "list", "--format", "json", ...PRODUCTION])).some(({ name }) => name === "KEY_SECRET")) {
  wrangler(["secret", "put", "KEY_SECRET", ...PRODUCTION], { input: randomBytes(32).toString("base64") });
  console.log("넥슨 키를 암호화할 운영 비밀을 만들었습니다.");
}
