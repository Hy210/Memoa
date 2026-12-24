import type { ErrorBody } from "@memoa/contracts";
import { ProviderError } from "../provider";

/** 이 PC에서만 열리는 주소인지 */
export const LOCAL = ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname);

export async function request(method: string, path: string, body?: unknown): Promise<Response> {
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
  throw new ProviderError(error?.code ?? "internal", error?.nexon);
}

export const read = async <T>(...args: Parameters<typeof request>): Promise<T> => (await request(...args)).json() as Promise<T>;
