/** 헷갈리는 0, O, 1, I를 뺀 32자. 12자리면 60비트다. */
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export const OWNER = "owner";

export function newCode(): string {
  const text = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => ALPHABET[byte % 32]).join("");
  return text.match(/.{4}/g)!.join("-");
}

/** 대소문자와 구분 기호는 무시한다. */
export const cleanCode = (input: string): string => input.toUpperCase().replace(/[^0-9A-Z]/g, "");

export async function sha256(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
