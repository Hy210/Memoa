import type { FailureCode, NexonFailure, RefreshOutcome, RefreshTarget } from "@memoa/contracts";
import { formatKstSeconds } from "@memoa/core";

const REASON: Record<FailureCode, string> = {
  waiting: "방금 요청한 항목입니다",
  rate_limited: "넥슨이 요청을 잠시 막았습니다",
  quota: "24시간 조회 한도를 모두 썼습니다",
  not_found: "넥슨에 기록이 없습니다",
  invalid_response: "넥슨 응답을 읽지 못했습니다",
  credential: "넥슨이 키를 받아들이지 않았습니다. 키를 확인하거나 다시 발급하세요",
  preparing: "넥슨이 데이터를 준비하고 있습니다",
  maintenance: "넥슨이 점검 중입니다",
  unavailable: "넥슨에 연결하지 못했습니다",
};

export function describeFailure({ code, retryAt }: NexonFailure): string {
  const retry = retryAt === null ? "" : ` ${formatKstSeconds(retryAt)} 이후 다시 조회할 수 있습니다.`;
  return `${REASON[code]}.${retry}`;
}

/** 성공하면 빈 문구다. 바뀐 화면과 조회 시각으로 충분하다. */
export function describe(outcome: RefreshOutcome): string {
  if (outcome.status === "updated") return "";
  if (outcome.status === "cached") return "최근에 조회한 기록입니다.";
  return describeFailure(outcome);
}

/**
 * 하나씩 순서대로 조회한다. 한 항목의 실패는 건너뛰고, 전체에 걸린 실패를 만나면 남은 항목을 요청하지 않는다.
 * 이미 성공한 항목은 onStep에서 반영되므로 그대로 남는다.
 */
export async function refreshAll(
  targets: readonly RefreshTarget[],
  refresh: (target: RefreshTarget) => Promise<RefreshOutcome>,
  onStep: (done: number) => void = () => {},
): Promise<string> {
  let missed = 0;
  for (const [index, target] of targets.entries()) {
    onStep(index);
    const outcome = await refresh(target);
    if (outcome.status !== "failed") continue;
    if (outcome.stop) return `${describe(outcome)} 남은 항목은 조회하지 않았습니다.`;
    missed++;
  }
  return missed > 0 ? `${missed}개 항목을 조회하지 못했습니다. 마지막 조회 시각을 확인하세요.` : "";
}
