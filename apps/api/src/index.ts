import { createApp } from "./app";

const now = () => Date.now();

export default createApp({
  transport: (request) => fetch(request),
  mock: async (request) => (await import("./mock")).mockTransport(now)(request),
  now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});
