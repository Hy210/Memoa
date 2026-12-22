import type {
  AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON,
} from "@simplewebauthn/server";

type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();
const join = (...parts: (Uint8Array | number[])[]): Bytes => Uint8Array.from(parts.flatMap((part) => [...part]));
export const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (bytes: Bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
const cborBytes = (bytes: Uint8Array) => join([0x59, bytes.length >> 8, bytes.length & 255], bytes);
const cborText = (text: string) => join([0x60 + text.length], encoder.encode(text));

function der(signature: Uint8Array): Bytes {
  const integer = (part: Uint8Array) => {
    let start = 0;
    while (start < part.length - 1 && part[start] === 0) start++;
    const value = part.slice(start);
    const body = value[0]! & 0x80 ? join([0], value) : value;
    return join([2, body.length], body);
  };
  const body = join(integer(signature.slice(0, 32)), integer(signature.slice(32)));
  return join([0x30, body.length], body);
}

export interface Tamper {
  origin?: string;
  rpId?: string;
  challenge?: string;
  /** false면 지문이나 PIN 확인 없이 응답한다 */
  verified?: boolean;
}

/** 지문 확인에 성공한 기기를 흉내 내는 테스트용 인증기. 패스키 하나를 가진다. */
export async function createAuthenticator(origin: string) {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const id = crypto.getRandomValues(new Uint8Array(16));
  const credentialId = encode(id);
  let user = "";
  let count = 0;

  const client = (type: string, challenge: string, tamper: Tamper) =>
    encoder.encode(JSON.stringify({ type, challenge: tamper.challenge ?? challenge, origin: tamper.origin ?? origin, crossOrigin: false }));
  const head = async (tamper: Tamper, attested: boolean) => {
    count++;
    const flags = 1 | (tamper.verified === false ? 0 : 4) | (attested ? 0x40 : 0);
    return join(await sha256(encoder.encode(tamper.rpId ?? new URL(origin).hostname)), [flags, count >>> 24, (count >> 16) & 255, (count >> 8) & 255, count & 255]);
  };

  return {
    id: credentialId,
    async create(options: PublicKeyCredentialCreationOptionsJSON, tamper: Tamper = {}): Promise<RegistrationResponseJSON> {
      user = options.user.id;
      const point = new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer);
      const cose = join([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32], point.slice(1, 33), [0x22, 0x58, 32], point.slice(33));
      const data = join(await head(tamper, true), new Uint8Array(16), [0, id.length], id, cose);
      const attestation = join([0xa3], cborText("fmt"), cborText("none"), cborText("attStmt"), [0xa0], cborText("authData"), cborBytes(data));
      return {
        id: credentialId, rawId: credentialId, type: "public-key", clientExtensionResults: {},
        response: { clientDataJSON: encode(client("webauthn.create", options.challenge, tamper)), attestationObject: encode(attestation), transports: ["internal"] },
      };
    },
    async get(options: PublicKeyCredentialRequestOptionsJSON, tamper: Tamper = {}): Promise<AuthenticationResponseJSON> {
      const json = client("webauthn.get", options.challenge, tamper);
      const data = await head(tamper, false);
      const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, join(data, await sha256(json)));
      return {
        id: credentialId, rawId: credentialId, type: "public-key", clientExtensionResults: {},
        response: { clientDataJSON: encode(json), authenticatorData: encode(data), signature: encode(der(new Uint8Array(signature))), userHandle: user },
      };
    },
  };
}
