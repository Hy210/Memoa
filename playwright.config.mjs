import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4189";
export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "**/*.pw.mjs",
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
    serviceWorkers: "block",
  },
  webServer: {
    command: "npx vite preview apps/web --outDir dist-server --host 127.0.0.1 --port 4189 --strictPort",
    url: baseURL,
    reuseExistingServer: false,
  },
  projects: [390, 768, 1280].map((width) => ({ name: String(width), use: { viewport: { width, height: 900 } } })),
});
