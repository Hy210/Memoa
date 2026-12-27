import { createApp } from "./app";
import type { Bindings, Runtime } from "./env";
import { notifyGuilds } from "./push";
import { PURGE_CRON, purgeReports } from "./report";

const now = () => Date.now();
const runtime: Runtime = {
  transport: (request) => fetch(request),
  mock: async (request) => (await import("./mock")).mockTransport(now)(request),
  now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const app = createApp(runtime);
export default {
  fetch: app.fetch,
  scheduled: ({ cron }: ScheduledController, env: Bindings) =>
    cron === PURGE_CRON ? purgeReports(env, runtime) : notifyGuilds(env, runtime),
};
