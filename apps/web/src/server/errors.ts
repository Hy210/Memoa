import { ProviderError } from "../provider";

const SERVER: Partial<Record<ProviderError["code"], string>> = {
  invalid_code: "등록 링크의 기한이 지났거나 이미 썼습니다. 새로 만들어 주세요.",
  passkey: "등록된 기기인지 확인하지 못했습니다. 다시 시도하거나 넥슨 키로 들어오세요.",
  cancelled: "기기 등록을 취소했습니다. 설정에서 언제든 등록할 수 있습니다.",
  too_many: "요청이 너무 잦습니다. 1분 뒤 다시 시도하세요.",
  bad_request: "입력한 값을 확인하세요.",
  offline: "메모아 서버에 연결하지 못했습니다.",
};

export const isSignedOut = (error: unknown): boolean => error instanceof ProviderError && error.code === "unauthorized";

export function explain(error: unknown): string {
  if (error instanceof ProviderError) return SERVER[error.code] ?? "요청을 처리하지 못했습니다.";
  if ((error as { code?: unknown } | null)?.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") return "이미 등록된 기기입니다.";
  if (error instanceof Error && error.name === "NotAllowedError") return "취소했거나 이 기기에 등록 정보가 없습니다.";
  return "이 브라우저나 주소에서는 패스키를 쓸 수 없습니다.";
}
