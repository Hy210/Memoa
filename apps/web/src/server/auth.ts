import type { ConnectResult, Dashboard, Device, DeviceCode, MockAccount } from "@memoa/contracts";
import { startAuthentication, startRegistration, WebAuthnError } from "@simplewebauthn/browser";
import { ProviderError } from "../provider";
import { read, request } from "./request";

export async function signIn(): Promise<void> {
  const response = await startAuthentication({ optionsJSON: await read("POST", "/auth/login/options") });
  await request("POST", "/auth/login", { response });
}

export async function registerDevice(code: string, name: string): Promise<void> {
  const response = await startRegistration({ optionsJSON: await read("POST", "/auth/register/options", { code }) });
  await request("POST", "/auth/register", { response, name });
}

export const enterMock = (account: MockAccount) => request("POST", "/mock/session", { account });
export const loadDevices = () => read<Device[]>("GET", "/devices");
export const createDeviceCode = () => read<DeviceCode>("POST", "/devices/code");
export const removeDevice = (id: string) => request("DELETE", `/devices/${encodeURIComponent(id)}`);

export const connectNexon = (key: string, replace: boolean) => read<ConnectResult>("POST", "/connection", { key, replace });
export const disconnectNexon = (records: boolean) => read<Dashboard>("DELETE", "/connection", { records });

export function explain(error: unknown): string {
  if (error instanceof ProviderError) {
    if (error.code === "invalid_code") return "등록 코드가 틀렸거나 기한이 지났습니다.";
    if (error.code === "passkey") return "등록된 기기인지 확인하지 못했습니다. 다시 시도하거나 등록 코드로 기기를 등록하세요.";
    if (error.code === "bad_request") return "입력한 값을 확인하세요.";
    if (error.code === "offline") return "메모아 서버에 연결하지 못했습니다.";
    return "요청을 처리하지 못했습니다.";
  }
  if (error instanceof WebAuthnError && error.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED")
    return "이미 등록된 기기입니다. 패스키로 들어오세요.";
  if (error instanceof Error && error.name === "NotAllowedError") return "취소했거나 시간이 지났습니다.";
  return "이 브라우저나 주소에서는 패스키를 쓸 수 없습니다.";
}

/** 등록할 때 채워 둘 기기 이름. 사용자가 고칠 수 있다. */
export function guessDevice(agent: string): string {
  if (/iPhone/.test(agent)) return "아이폰";
  if (/iPad/.test(agent)) return "아이패드";
  if (/Android/.test(agent)) return "안드로이드 휴대폰";
  if (/Windows/.test(agent)) return "Windows PC";
  return /Mac OS/.test(agent) ? "Mac" : "내 기기";
}
