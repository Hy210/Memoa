import type { Runtime } from "./env";
import { BODY_LIMIT, fail, newApp } from "./http";
import { authRoutes } from "./routes/auth";
import { recordRoutes } from "./routes/records";
import { SUNDAY_LIMIT } from "./sunday";

const LOOPBACK = /(^|\.)localhost$|^127\.0\.0\.1$/;

export function createApp(runtime: Runtime) {
  const app = newApp();

  app.use(async (c, next) => {
    c.header("Cache-Control", "no-store");
    const url = new URL(c.req.url);
    if (url.protocol === "http:" && !LOOPBACK.test(url.hostname)) return fail(c, "forbidden");
    // 다른 사이트에서 보낸 변경 요청을 막는다
    if (c.req.method !== "GET") {
      if (Number(c.req.header("Content-Length") ?? 0) > (url.pathname === "/api/assistant/sunday" ? SUNDAY_LIMIT : BODY_LIMIT)) return fail(c, "bad_request");
      const site = c.req.header("Sec-Fetch-Site");
      if (site ? site !== "same-origin" : c.req.header("Origin") !== url.origin) return fail(c, "forbidden");
    }
    const limiter = url.pathname.startsWith("/api/auth/") ? c.env.ENTRY_LIMIT : c.env.API_LIMIT;
    if (limiter && !(await limiter.limit({ key: c.req.header("CF-Connecting-IP") ?? "local" })).success) return fail(c, "too_many");
    await next();
  });

  authRoutes(app, runtime);
  // 여기부터는 로그인해야 한다
  recordRoutes(app, runtime);

  app.notFound((c) => fail(c, "not_found"));
  app.onError((error, c) => {
    console.error(error.name, error.message);
    return fail(c, "internal");
  });
  return app;
}
