import type { GuildRanking } from "@memoa/core";
import type { GuildPopulation } from "@memoa/contracts";
import { RECORD_TTL } from "@memoa/core";
import type { ConnectResult, Dashboard, DashboardPatch, ErrorCode, NexonFailure, RefreshPlan, RefreshResult, RefreshTarget } from "@memoa/contracts";

export type Snapshot = Dashboard;
export type Patch = DashboardPatch;

export class ProviderError extends Error {
  override name = "ProviderError";
  constructor(readonly code: ErrorCode | "offline" | "cancelled", readonly nexon?: NexonFailure) {
    super(code);
  }
}

/** 화면은 데이터 출처를 모른다. 변경 함수는 저장이 끝난 뒤 바뀐 부분만 돌려준다. */
export interface GuildService {
  load(id: string): Promise<GuildRanking | null>;
  population(id: string, date: string): Promise<GuildPopulation>;
  canPush(): boolean;
  alertHero(): Promise<string | null>;
  changeAlert(id: string | null): Promise<void>;
}

export interface Provider {
  now(): number;
  /** 저장된 기록만 읽는다. */
  load(): Promise<Snapshot>;
  saveTracked(ids: string[]): Promise<Patch>;
  saveParty(week: string, id: string, name: string, size: number): Promise<Patch>;
  /** 예시 모드에는 없다. */
  live?: {
    guild: GuildService;
    feedback?(reason: import("@memoa/contracts").AssistantIssue): Promise<void>;
    suggest?(phrase: string): Promise<import("@memoa/contracts").RelationAnswer>;
    /** 오늘 쓴 AI 사용량. AI를 쓸 수 없는 서버에서는 실패한다 */
    aiUsage?(): Promise<import("@memoa/contracts").AiUsage>;
    /** 질문을 어느 도구로 답할지. 캐릭터 이름은 번호로 바꿔 보낸다 */
    routeQuestion?(question: string, last: { question: string; answer: string } | null): Promise<import("@memoa/contracts").ReadingAnswer>;
    /** 규칙이 못 읽은 질문의 해석. last는 직전 계산 조건 */
    readQuestion?(question: string, last: string | null): Promise<import("@memoa/contracts").ReadingAnswer>;
    /** 썬데이 메이플 공지의 그림 주소. 공지에 그림이 없으면 null */
    sundayImage(id: number): Promise<string | null>;
    /** 캐릭터의 실제 모습(PNG). 서버가 하루에 한 번만 새로 받는다. 없으면 null */
    look?(id: string): Promise<Blob | null>;
    /** 닉네임으로 찾은 다른 사람의 실제 모습 */
    personLook?(name: string): Promise<Blob | null>;
    /** 캐릭터 공개 정보. 내 캐릭터는 id, 다른 사람은 닉네임으로 찾는다 */
    person?(who: { id: string } | { name: string }, need: "power" | "gear" | "profile"): Promise<import("@memoa/contracts").Person>;
    /** 썬데이 공지의 혜택. 그림 조각을 보내면 AI가 읽고 서버가 저장한다 */
    sundayBenefits?(id: number, parts?: string[]): Promise<string[] | null>;
    loadWeek(week: string): Promise<Patch>;
    plan(): Promise<RefreshPlan>;
    refresh(target: RefreshTarget): Promise<RefreshResult>;
    connect(key: string, replace: boolean): Promise<ConnectResult>;
    disconnect(records: boolean): Promise<Snapshot>;
    /** 지금 기기를 패스키로 등록한다. 지문이나 PIN 창이 뜬다. */
    registerDevice(): Promise<Snapshot>;
    signOut(): Promise<void>;
  };
}

/** 바뀐 부분을 합친다. 캐릭터별 기록과 주차별 수익은 요청한 것만 바꾸고 나머지는 그대로 둔다. */
export function mergePatch(shown: Snapshot, patch: Patch): Snapshot {
  const ledger = { ...shown.ledger };
  for (const [week, heroes] of Object.entries(patch.ledger ?? {})) ledger[week] = { ...ledger[week], ...heroes };
  const weeks = { ...shown.weeks, ...patch.weeks };
  const cutoff = patch.now - RECORD_TTL;
  for (const [id, item] of Object.entries(weeks)) if (item.fetchedAt <= cutoff) delete weeks[id];
  const result = { ...shown, ...patch, weeks, ledger };
  if (result.eventsAt !== null && result.eventsAt <= cutoff) return { ...result, events: [], eventsAt: null };
  return result;
}
