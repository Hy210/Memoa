import type { Hero, Notice, Weekly } from "@memoa/core";

export interface Snapshot {
  /** 보유 캐릭터 전체. 레벨 내림차순 */
  heroes: Hero[];
  tracked: string[];
  /** 캐릭터 ID별 마지막 기록. 조회한 적 없으면 키가 없다. */
  weeks: Record<string, Weekly>;
  events: Notice[];
}

/** 화면은 데이터 출처를 모른다. 이후 서버 API 제공자로 교체한다. */
export interface Provider {
  now(): number;
  snapshot(): Snapshot;
  saveTracked(ids: string[]): void;
}
