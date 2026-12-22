// 기기 등록 링크를 만든다. 공개 주소에 처음 들어갈 때나, 키로도 기기로도 들어올 수 없을 때 쓴다.
// npm run invite                              로컬
// npm run invite -- https://memoa.x.workers.dev  배포한 주소
import { cleanCode, newCode, OWNER, sha256 } from "../src/code.ts";
import { wrangler } from "./run.mjs";

const HOURS = 24;
const origin = process.argv[2] ? new URL(process.argv[2]).origin : null;
const target = origin ? ["--remote", "--env", "production"] : ["--local"];
const code = newCode();
const sql = [
  `INSERT INTO users (id) VALUES ('${OWNER}') ON CONFLICT DO NOTHING`,
  `DELETE FROM invites WHERE user_id = '${OWNER}'`,
  `INSERT INTO invites (code_hash, user_id, expires_at) VALUES ('${await sha256(cleanCode(code))}', '${OWNER}', ${Date.now() + HOURS * 3_600_000})`,
].join("; ");
wrangler(["d1", "migrations", "apply", "DB", ...target]);
wrangler(["d1", "execute", "DB", ...target, "--command", sql]);
console.log(`\n기기 등록 링크: ${origin ?? "http://localhost:8787"}/#register=${code}`);
console.log(`${HOURS}시간 안에 한 번만 쓸 수 있습니다. 다른 사람에게 보내지 마세요. 새로 만들면 이전 링크는 무효가 됩니다.\n`);
