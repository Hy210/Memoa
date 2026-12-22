import { createApp } from "./app";
import { mockTransport } from "./mock";

const now = () => Date.now();

export default createApp({
  transport: (request) => fetch(request),
  mock: mockTransport(now),
  now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});
