import type { FailureCode } from "@memoa/contracts";
import { InvalidResponseError } from "@memoa/core";

const BASE = "https://open.api.nexon.com/maplestory/v1/";
const TIMEOUT = 15_000;
const DEFAULT_BLOCK = 15 * 60_000;

export const PATHS = {
  roster: "character/list",
  events: "notice-event",
  basic: (ocid: string) => `character/basic?ocid=${encodeURIComponent(ocid)}`,
  notice: (id: number) => `notice-event/detail?notice_id=${id}`,
  person: (name: string) => `id?character_name=${encodeURIComponent(name)}`,
  stat: (ocid: string) => `character/stat?ocid=${encodeURIComponent(ocid)}`,
  gear: (ocid: string) => `character/item-equipment?ocid=${encodeURIComponent(ocid)}`,
  schedule: (ocid: string) => `scheduler/character-state?ocid=${encodeURIComponent(ocid)}`,
};

/** fetch와 모양이 같다. 모의 계정에서는 가짜 구현을 쓴다. */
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

/** 400과 503은 본문의 코드로만 구분된다. https://openapi.nexon.com/ko/guide/request-api/ */
const ERRORS: Record<string, FailureCode> = {
  OPENAPI00002: "credential",
  OPENAPI00003: "not_found",
  // 없는 닉네임이나 지워진 캐릭터
  OPENAPI00004: "not_found",
  OPENAPI00005: "credential",
  OPENAPI00009: "preparing",
  OPENAPI00010: "maintenance",
  OPENAPI00011: "maintenance",
};

function reasonOf(status: number, body: string): FailureCode {
  const name = /"name"\s*:\s*"(OPENAPI\d+)"/.exec(body)?.[1] ?? "";
  return ERRORS[name] ?? (status === 404 ? "not_found" : status === 401 || status === 403 ? "credential" : "unavailable");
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
  if (!response.ok) throw new NexonError(reasonOf(response.status, body));
  try {
    return JSON.parse(body);
  } catch {
    throw new InvalidResponseError("JSON이 아닙니다");
  }
}
