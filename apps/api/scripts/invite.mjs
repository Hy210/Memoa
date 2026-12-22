// 비상용: 넥슨 키로도 들어올 수 없을 때 기기를 등록할 링크를 만든다. DB에는 해시만 넣는다.
// 지금은 로컬 DB만 지원한다. 운영 DB 옵션은 배포 단계에서 정한다.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { cleanCode, newCode, OWNER, sha256 } from "../src/code.ts";

const HOURS = 24;
const code = newCode();
const expires = Date.now() + HOURS * 3_600_000;
const sql = [
  `INSERT INTO users (id) VALUES ('${OWNER}') ON CONFLICT DO NOTHING`,
  `DELETE FROM invites WHERE user_id = '${OWNER}'`,
  `INSERT INTO invites (code_hash, user_id, expires_at) VALUES ('${await sha256(cleanCode(code))}', '${OWNER}', ${expires})`,
].join("; ");
const wrangler = new URL("../../../node_modules/wrangler/bin/wrangler.js", import.meta.url);
const run = (...args) =>
  spawnSync(process.execPath, [fileURLToPath(wrangler), "d1", ...args], {
    cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8", env: { ...process.env, CI: "1" },
  });
for (const args of [["migrations", "apply", "DB", "--local"], ["execute", "DB", "--local", "--command", sql]]) {
  const { status, stdout, stderr } = run(...args);
  if (status !== 0) {
    console.error(stdout, stderr);
    process.exit(1);
  }
}
console.log(`\n기기 등록 링크: http://localhost:8787/#register=${code}\n${HOURS}시간 안에 한 번만 쓸 수 있습니다. 새로 만들면 이전 링크는 무효가 됩니다.\n`);
