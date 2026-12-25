import { guildService } from "./guild";
import type { ConnectResult, NoticeImage, RefreshPlan, RefreshResult } from "@memoa/contracts";
import type { Patch, Provider, Snapshot } from "../provider";
import { read, request } from "./request";

/** 같은 출처의 메모아 서버. 시계는 마지막 응답의 서버 시각을 따른다. */
export function serverProvider(): Provider {
  let offset = 0;
  const sync = <T extends { now: number }>(answer: T): T => {
    offset = answer.now - Date.now();
    return answer;
  };
  return {
    now: () => Date.now() + offset,
    load: async () => sync(await read<Snapshot>("GET", "/dashboard")),
    saveTracked: async (ids) => sync(await read<Patch>("PUT", "/tracked", { ids })),
    saveParty: async (week, heroId, name, size) => sync(await read<Patch>("PATCH", "/revenue/party", { week, heroId, name, size })),
    live: {
      guild: guildService,
      feedback: async reason => void (await request("POST", "/assistant/feedback", { reason })),
      suggest: phrase => read<import("@memoa/contracts").RelationAnswer>("POST", "/assistant/relation", { phrase }),
      aiUsage: () => read<import("@memoa/contracts").AiUsage>("GET", "/assistant/usage"),
      readQuestion: (question, last) => read<import("@memoa/contracts").ReadingAnswer>("POST", "/assistant/read", { question, last }),
      sundayImage: async (id) => (await read<NoticeImage>("POST", "/sunday", { id })).image,
      loadWeek: async week => sync(await read<Patch>("GET", "/revenue/" + encodeURIComponent(week))),
      plan: () => read<RefreshPlan>("POST", "/refresh/plan"),
      refresh: async (target) => {
        const result = await read<RefreshResult>("POST", "/refresh", target);
        sync(result.patch);
        return result;
      },
      connect: async (key, replace) => {
        const result = await read<ConnectResult>("POST", "/connection", { key, replace });
        sync(result.dashboard);
        return result;
      },
      disconnect: async (records) => sync(await read<Snapshot>("DELETE", "/connection", { records })),
      registerDevice: async () => {
        await (await import("./auth")).registerDevice();
        return sync(await read<Snapshot>("GET", "/dashboard"));
      },
      signOut: async () => void (await request("DELETE", "/session")),
    },
  };
}
