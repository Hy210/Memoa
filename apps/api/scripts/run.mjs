import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const bin = fileURLToPath(new URL("../../../node_modules/wrangler/bin/wrangler.js", import.meta.url));

/** wrangler를 묻지 않는 방식으로 실행한다. 실패하면 출력을 보여 주고 멈춘다. */
export function wrangler(args, { input, show = false } = {}) {
  const result = spawnSync(process.execPath, [bin, ...args], {
    cwd, encoding: "utf8", input, env: { ...process.env, CI: "1", WRANGLER_HIDE_BANNER: "true" },
  });
  if (result.status !== 0) {
    console.error(result.stdout, result.stderr);
    process.exit(1);
  }
  if (show) console.log(result.stdout.trim());
  return result.stdout;
}
