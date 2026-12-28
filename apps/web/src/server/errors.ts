import { ProviderError } from "../provider";
import { describeFailure } from "../refresh";

const SERVER: Partial<Record<ProviderError["code"], string>> = {
  invalid_code: "QR이나 링크의 기한이 지났거나 이미 썼습니다. 새로 만들어 주세요.",
  too_many: "요청이 너무 잦습니다. 1분 뒤 다시 시도하세요.",
  bad_request: "입력한 값을 확인하세요.",
  offline: "메모아 서버에 연결하지 못했습니다.",
};

export const isSignedOut = (error: unknown): boolean => error instanceof ProviderError && error.code === "unauthorized";

export function explain(error: unknown): string {
  if (error instanceof ProviderError && error.nexon) return describeFailure(error.nexon);
  return (error instanceof ProviderError && SERVER[error.code]) || "요청을 처리하지 못했습니다.";
}
