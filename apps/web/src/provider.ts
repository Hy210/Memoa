import type { ConnectResult, Dashboard, ErrorCode, RefreshPlan, RefreshResult, RefreshTarget } from "@memoa/contracts";

export type Snapshot = Dashboard;

export class ProviderError extends Error {
  override name = "ProviderError";
  constructor(readonly code: ErrorCode | "offline" | "cancelled") {
    super(code);
  }
}

/** 화면은 데이터 출처를 모른다. 변경 함수는 저장이 끝난 뒤의 기록을 돌려준다. */
export interface Provider {
  now(): number;
  /** 저장된 기록만 읽는다. */
  load(): Promise<Snapshot>;
  saveTracked(ids: string[]): Promise<Snapshot>;
  saveParty(week: string, id: string, name: string, size: number): Promise<Snapshot>;
  /** 예시 모드에는 없다. */
  live?: {
    plan(): Promise<RefreshPlan>;
    refresh(target: RefreshTarget): Promise<RefreshResult>;
    connect(key: string, replace: boolean): Promise<ConnectResult>;
    disconnect(records: boolean): Promise<Snapshot>;
    /** 지금 기기를 패스키로 등록한다. 지문이나 PIN 창이 뜬다. */
    registerDevice(): Promise<Snapshot>;
    signOut(): Promise<void>;
  };
}

/** 응답 순서가 뒤바뀌어도 더 새로운 기록을 남기고, 한 주만 온 수익은 나머지 주와 합친다. */
export function mergeSnapshot(shown: Snapshot, next: Snapshot): Snapshot {
  if (next.now < shown.now) return shown;
  return next.ledgerWeek === null ? next : { ...next, ledger: { ...shown.ledger, ...next.ledger } };
}
