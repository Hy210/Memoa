import type { ConnectResult, RefreshPlan, RefreshResult } from "@memoa/contracts";
import type { Provider, Snapshot } from "../provider";
import { read, request } from "./request";

/** 같은 출처의 메모아 서버. 시계는 마지막 응답의 서버 시각을 따른다. */
export function serverProvider(): Provider {
  let offset = 0;
  const sync = (snapshot: Snapshot) => {
    offset = snapshot.now - Date.now();
    return snapshot;
  };
  return {
    now: () => Date.now() + offset,
    load: async () => sync(await read("GET", "/dashboard")),
    saveTracked: async (ids) => sync(await read("PUT", "/tracked", { ids })),
    saveParty: async (week, heroId, name, size) => sync(await read("PATCH", "/revenue/party", { week, heroId, name, size })),
    live: {
      plan: () => read<RefreshPlan>("POST", "/refresh/plan"),
      refresh: async (target) => {
        const result = await read<RefreshResult>("POST", "/refresh", target);
        sync(result.dashboard);
        return result;
      },
      connect: async (key, replace) => {
        const result = await read<ConnectResult>("POST", "/connection", { key, replace });
        sync(result.dashboard);
        return result;
      },
      disconnect: async (records) => sync(await read("DELETE", "/connection", { records })),
      registerDevice: async () => {
        await (await import("./auth")).registerDevice();
        return sync(await read("GET", "/dashboard"));
      },
      signOut: async () => void (await request("DELETE", "/session")),
    },
  };
}
