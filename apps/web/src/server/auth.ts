import type { ConnectOutcome, Device, DeviceCode, EntryStatus, MockAccount } from "@memoa/contracts";
import { read, request } from "./request";

export const entryStatus = () => read<EntryStatus>("GET", "/auth/status");

/** QR이나 시작 링크의 #register= 값을 꺼내고 주소에서 지운다. # 뒤는 서버로 전송되지 않는다. */
export function takeInvite(): string | null {
  const code = /^#register=([\w-]+)$/.exec(location.hash)?.[1] ?? null;
  if (code) history.replaceState(null, "", location.pathname);
  return code;
}
export const inviteLink = (code: string): string => `${location.origin}/#register=${code}`;

export const enterWithCode = (code: string) => request("POST", "/auth/code", { code });
/** code는 시작 링크의 코드. 공개 주소에서 처음 시작할 때만 필요하다. */
export const enterWithKey = (key: string, code: string | null) => read<ConnectOutcome>("POST", "/auth/key", { key, ...(code && { code }) });
export const enterMock = (account: MockAccount) => request("POST", "/mock/session", { account });
export const loadDevices = () => read<Device[]>("GET", "/devices");
export const createDeviceCode = () => read<DeviceCode>("POST", "/devices/code");
export const signOutOthers = () => request("DELETE", "/sessions");
export const removeDevice = (id: string) => request("DELETE", `/devices/${encodeURIComponent(id)}`);
