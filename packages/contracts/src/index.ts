import type { GearItem, Hero, Ledger, Notice, Profile, Weekly } from "@memoa/core";
export type RelationAnswer = { relation: "비교" | "동시" | "대안" | "변경" | null };
/** Gemma가 만든 JSON. 화면은 core의 crossCheck를 거친 조건만 쓴다. */
export type ReadingAnswer = { answer: unknown };
/** 오늘(UTC) 쓴 Workers AI 사용량과 하루 한도. 단위는 Neurons. account가 아니면 메모아가 쓴 양만 센 값이다 */
/** reports는 오류 신고를 받을 수 있는지다 */
export type AiUsage = { used: number; limit: number; account: boolean; reports: boolean };
/** 캐릭터 정보. 요청한 것만 들어 있다 */
export interface Person {
  profile: Profile;
  /** 응답에 전투력이 없으면 null */
  power?: number | null;
  gear?: GearItem[];
}
/** 썬데이 메이플 공지 그림에서 읽은 혜택 제목. 아직 읽지 않았으면 null */
export type SundayBenefits = { benefits: string[] | null };
export const REPORT_REASONS = ["질문을 잘못 이해함", "숫자가 틀림", "기타"] as const;
/** 신고에 담는 질문 하나. 캐릭터 이름은 화면이 번호로 가린다 */
export interface ReportTurn {
  question: string;
  /** 도우미가 이해한 조건 */
  read: string;
  /** 화면에 나온 답 */
  answer: string;
}
export interface AssistantReport {
  reason: (typeof REPORT_REASONS)[number];
  scope: "답변" | "전체";
  note: string;
  version: string;
  /** turns에서 신고한 답의 순서 */
  target: number;
  turns: ReportTurn[];
}

/** 저장된 기록. 이 응답을 만들 때는 넥슨을 호출하지 않는다. */
export interface Dashboard {
  /** 서버 시각. 화면의 시계는 여기에 맞춘다. */
  now: number;
  /** 기록의 출처. 넥슨을 연결한 적이 없으면 null */
  source: "nexon" | "mock" | null;
  /** 지금 새로 조회할 수 있는지. 키만 지우고 기록을 남겼으면 false */
  connected: boolean;
  /** 지금 기기를 등록해 두었는지. 아니면 세션이 끝났을 때 넥슨 키가 다시 필요하다. 모의 계정은 항상 true */
  deviceRegistered: boolean;
  /** 보유 캐릭터 전체. 레벨 내림차순. id는 서버가 만든 내부 ID이고 ocid는 보내지 않는다. */
  heroes: Hero[];
  tracked: string[];
  weeks: Record<string, Weekly>;
  events: Notice[];
  /** 이벤트를 조회한 적이 없으면 null */
  eventsAt: number | null;
  ledger: Ledger;
  /** 첫 응답에서 상세를 생략한 과거 주차 */
  archive?: string[];
}

/** 바뀐 부분만 담은 기록. weeks와 ledger는 캐릭터와 주차별로 합치고 나머지는 바꿔 끼운다. */
export type DashboardPatch = Pick<Dashboard, "now"> & Partial<Pick<Dashboard, "heroes" | "tracked" | "weeks" | "events" | "eventsAt" | "ledger">>;

export type RefreshTarget = { kind: "roster" } | { kind: "events" } | { kind: "hero"; id: string };

/** 전체 새로고침에서 조회할 항목. 실제 조회는 항목마다 따로 요청한다. */
export interface RefreshPlan {
  targets: RefreshTarget[];
  /** 대기 중이면 다시 시도할 수 있는 시각 */
  retryAt: number | null;
}

export type FailureCode =
  /** 같은 항목을 다른 곳에서 조회 중이거나 방금 실패했다 */
  | "waiting"
  /** 넥슨이 429로 호출을 막았다 */
  | "rate_limited"
  /** 24시간 자체 한도를 다 썼다 */
  | "quota"
  | "not_found"
  | "invalid_response"
  /** 넥슨이 연결 정보를 거부했다. 메모아 세션 만료(401)와 다르다 */
  | "credential"
  /** 넥슨이 아직 데이터를 준비 중이다 */
  | "preparing"
  /** 게임이나 API 점검 중 */
  | "maintenance"
  | "unavailable";

export type RefreshOutcome =
  | { status: "updated" }
  | { status: "cached" }
  | {
      status: "failed";
      code: FailureCode;
      retryAt: number | null;
      /** true면 남은 항목도 조회하지 않아야 한다 */
      stop: boolean;
    };

export interface RefreshResult {
  outcome: RefreshOutcome;
  /** 요청한 항목의 저장된 기록. 실패했으면 이전 기록이다 */
  patch: DashboardPatch;
}

export type ConnectOutcome =
  | { status: "connected" }
  /** 기존 기록과 겹치는 캐릭터가 없다. replace로 다시 요청하면 이전 기록을 지우고 바꾼다 */
  | { status: "different_account" }
  /** 보유 캐릭터가 없어 어느 계정인지 확인할 수 없다 */
  | { status: "no_characters" }
  /** 로그인 전: 이 메모아를 쓰는 계정의 키가 아니다 */
  | { status: "not_owner" }
  /** 로그인 전: 공개 주소인데 아직 주인이 없다. 시작 링크로만 처음 들어온다 */
  | { status: "closed" }
  | { status: "failed"; code: FailureCode; retryAt: number | null };

export interface ConnectResult {
  outcome: ConnectOutcome;
  dashboard: Dashboard;
}

export interface PartyChange {
  week: string;
  heroId: string;
  name: string;
  size: number;
}

export interface Device {
  id: string;
  name: string;
  createdAt: number;
  usedAt: number;
  /** 지금 쓰는 기기인지 */
  current: boolean;
}

export interface EntryStatus {
  /** 등록된 기기가 하나라도 있는지. 없으면 넥슨 키 입력부터 안내한다 */
  registered: boolean;
  /** 넥슨 키로 들어올 수 있는지. 공개 주소에서는 주인이 정해진 뒤에만 연다 */
  keyEntry: boolean;
}

export interface DeviceCode {
  code: string;
  expiresAt: number;
}

export type ErrorCode =
  | "unauthorized"
  /** 같은 곳에서 너무 자주 요청했다 */
  | "too_many"
  /** 등록 코드가 틀렸거나 만료됐다 */
  | "invalid_code"
  /** 패스키 응답을 확인하지 못했거나 등록되지 않은 기기다 */
  | "passkey"
  | "forbidden" | "not_found" | "bad_request" | "unavailable" | "internal";
/** 넥슨에서 조회하지 못한 이유 */
export interface NexonFailure {
  code: FailureCode;
  retryAt: number | null;
}

export interface ErrorBody {
  code: ErrorCode;
  nexon?: NexonFailure;
}

/** 모의 서버에서 고를 수 있는 가짜 계정 */
export const MOCK_ACCOUNTS = ["a", "b"] as const;
export type MockAccount = (typeof MOCK_ACCOUNTS)[number];

/** 썬데이 메이플 공지의 혜택 그림. 공지에 그림이 없으면 null */
export interface NoticeImage {
  image: string | null;
}

/** 월드 집계는 요청마다 최대 한 페이지를 추가로 확인한다. */
export interface GuildPopulation {
  total: number | null;
  pending: boolean;
}
