import type { ErrorBody } from "@memoa/contracts";
import { ProviderError } from "../provider";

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
  throw new ProviderError(error?.code ?? "internal");
}

export const read = async <T>(...args: Parameters<typeof request>): Promise<T> => (await request(...args)).json() as Promise<T>;
