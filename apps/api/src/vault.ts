import { isoBase64URL } from "@simplewebauthn/server/helpers";

const VERSION = "v1";

async function load(secret: string): Promise<CryptoKey> {
  const bytes = Uint8Array.from(atob(secret), (char) => char.charCodeAt(0));
  if (bytes.length !== 32) throw new Error("KEY_SECRET은 base64로 적은 32바이트여야 합니다");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** 다른 연결의 행으로 옮기면 풀리지 않게 연결 ID를 함께 인증한다. */
const params = (iv: Uint8Array<ArrayBuffer>, connection: string) =>
  ({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(`memoa:${connection}`) });

export async function seal(secret: string, connection: string, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(params(iv, connection), await load(secret), new TextEncoder().encode(text));
  return [VERSION, isoBase64URL.fromBuffer(iv), isoBase64URL.fromBuffer(new Uint8Array(sealed))].join(".");
}

/** 비밀이 바뀌었거나 값이 변조됐으면 null. 키를 다시 연결해야 한다. */
export async function unseal(secret: string | undefined, connection: string, sealed: string): Promise<string | null> {
  const [version, iv = "", data = ""] = sealed.split(".");
  if (!secret || version !== VERSION) return null;
  try {
    const plain = await crypto.subtle.decrypt(params(isoBase64URL.toBuffer(iv), connection), await load(secret), isoBase64URL.toBuffer(data));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}
