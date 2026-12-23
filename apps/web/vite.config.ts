import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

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
