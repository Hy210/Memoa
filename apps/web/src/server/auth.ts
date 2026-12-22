import type { ConnectOutcome, Device, DeviceCode, EntryStatus, MockAccount } from "@memoa/contracts";
import { startAuthentication, startRegistration, type PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { ProviderError } from "../provider";
import { read, request } from "./request";

export const entryStatus = () => read<EntryStatus>("GET", "/auth/status");

/** 등록 링크의 #register= 값을 꺼내고 주소에서 지운다. # 뒤는 서버로 전송되지 않는다. */
export function takeInvite(): string | null {
  const code = /^#register=([\w-]+)$/.exec(location.hash)?.[1] ?? null;
  if (code) history.replaceState(null, "", location.pathname);
  return code;
}
export const inviteLink = (code: string): string => `${location.origin}/#register=${code}`;

export async function signIn(): Promise<void> {
  const response = await startAuthentication({ optionsJSON: await read("POST", "/auth/login/options") });
  await request("POST", "/auth/login", { response });
}

/** 코드가 없으면 지금 들어와 있는 사용자의 기기로 등록한다. */
export async function registerDevice(code?: string): Promise<void> {
  const optionsJSON = await read<PublicKeyCredentialCreationOptionsJSON>("POST", "/auth/register/options", { code });
  const response = await startRegistration({ optionsJSON }).catch((error: unknown) => {
    throw error instanceof Error && error.name === "NotAllowedError" ? new ProviderError("cancelled") : error;
  });
  await request("POST", "/auth/register", { response, name: guessDevice(navigator.userAgent) });
}

/** code는 시작 링크의 코드. 공개 주소에서 처음 시작할 때만 필요하다. */
export const enterWithKey = (key: string, code: string | null) => read<ConnectOutcome>("POST", "/auth/key", { key, ...(code && { code }) });
export const enterMock = (account: MockAccount) => request("POST", "/mock/session", { account });
export const loadDevices = () => read<Device[]>("GET", "/devices");
export const createDeviceCode = () => read<DeviceCode>("POST", "/devices/code");
export const signOutOthers = () => request("DELETE", "/sessions");
export const removeDevice = (id: string) => request("DELETE", `/devices/${encodeURIComponent(id)}`);

/** 설정의 기기 목록에 보일 이름 */
export function guessDevice(agent: string): string {
  if (/iPhone/.test(agent)) return "아이폰";
  if (/iPad/.test(agent)) return "아이패드";
  if (/Android/.test(agent)) return "안드로이드 휴대폰";
  if (/Windows/.test(agent)) return "Windows PC";
  return /Mac OS/.test(agent) ? "Mac" : "내 기기";
}
