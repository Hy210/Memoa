import type { Dashboard, ErrorCode, RefreshPlan, RefreshResult, RefreshTarget } from "@memoa/contracts";

export type Snapshot = Dashboard;

export class ProviderError extends Error {
  override name = "ProviderError";
  constructor(readonly code: ErrorCode | "offline") {
    super(code);
  }
}

/** 화면은 데이터 출처를 모른다. 변경 함수는 저장이 끝난 뒤의 전체 기록을 돌려준다. */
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
    signOut(): Promise<void>;
  };
}
