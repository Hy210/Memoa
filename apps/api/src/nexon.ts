import type { FailureCode } from "@memoa/contracts";
import { InvalidResponseError } from "@memoa/core";

const BASE = "https://open.api.nexon.com/maplestory/v1/";
const TIMEOUT = 15_000;
const DEFAULT_BLOCK = 15 * 60_000;

export const PATHS = {
  roster: "character/list",
  events: "notice-event",
  schedule: (ocid: string) => `scheduler/character-state?ocid=${encodeURIComponent(ocid)}`,
};

/** 실제 fetch와 모양이 같다. 이 단계에는 가짜 구현만 있다. */
export type Transport = (request: Request) => Promise<Response>;

export class NexonError extends Error {
  override name = "NexonError";
  constructor(readonly code: FailureCode, readonly retryAt: number | null = null) {
    super(code);
  }
}

function retryAfter(header: string | null, now: number): number {
  const seconds = header?.trim() ? Number(header) : NaN;
  const at = Number.isNaN(seconds) ? Date.parse(header ?? "") : now + seconds * 1000;
  return at > now ? at : now + DEFAULT_BLOCK;
}

/** 넥슨 응답 본문은 오류에 담지 않는다. */
export async function callNexon(transport: Transport, credential: string, path: string, now: () => number): Promise<unknown> {
  const request = new Request(BASE + path, {
    headers: { "x-nxopen-api-key": credential },
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT),
  });
  let response: Response;
  let body: string;
  try {
    response = await transport(request);
    body = await response.text();
  } catch {
    throw new NexonError("unavailable");
  }
  if (response.status === 429) throw new NexonError("rate_limited", retryAfter(response.headers.get("retry-after"), now()));
  if (response.status === 404) throw new NexonError("not_found");
  if (response.status === 401 || response.status === 403) throw new NexonError("credential");
  if (!response.ok) throw new NexonError("unavailable");
  try {
    return JSON.parse(body);
  } catch {
    throw new InvalidResponseError("JSON이 아닙니다");
  }
}
