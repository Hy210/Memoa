// 로컬에서 넥슨 키를 암호화할 비밀을 처음 한 번만 만든다. 이미 있으면 바꾸지 않는다.
// 이 파일은 커밋되지 않으며, 지우면 저장된 키를 풀 수 없어 다시 연결해야 한다.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const file = new URL("../.dev.vars", import.meta.url);
const current = existsSync(file) ? readFileSync(file, "utf8") : "";
if (!/^KEY_SECRET=/m.test(current)) {
  appendFileSync(file, `${current && !current.endsWith("\n") ? "\n" : ""}KEY_SECRET="${randomBytes(32).toString("base64")}"\n`, { mode: 0o600 });
  console.log("넥슨 키를 암호화할 로컬 비밀을 apps/api/.dev.vars에 만들었습니다.");
}
