import type { ErrorBody, MockAccount, RefreshPlan, RefreshResult } from "@memoa/contracts";
import { ProviderError, type Provider, type Snapshot } from "../provider";

async function request(method: string, path: string, body?: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ProviderError("offline");
  }
  if (response.ok) return response;
  const error = (await response.json().catch(() => null)) as ErrorBody | null;
  throw new ProviderError(error?.code ?? "internal");
}

const read = async <T>(...args: Parameters<typeof request>): Promise<T> => (await request(...args)).json() as Promise<T>;

export const enterMock = (account: MockAccount) => request("POST", "/mock/session", { account });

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
      signOut: async () => void (await request("DELETE", "/session")),
    },
  };
}
