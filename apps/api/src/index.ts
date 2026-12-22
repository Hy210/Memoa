import { createApp } from "./app";
import { mockTransport } from "./mock";

const now = () => Date.now();

export default createApp({
  transport: mockTransport(now),
  now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});
