import { execSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** 신고에 적을 버전. git이 없는 곳에서도 빌드할 수 있다 */
function build() {
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}
process.env.VITE_BUILD ??= build();

export default defineConfig(({ mode, command, isPreview }) => {
  const live = mode === "server" && command === "serve" && !isPreview;
  return {
    plugins: [react()],
    build: { assetsInlineLimit: 0 },
    server: {
      port: live ? 5174 : 5173,
      strictPort: true,
      proxy: live ? { "/api": { target: "http://127.0.0.1:8787", changeOrigin: true } } : undefined,
    },
  };
});
