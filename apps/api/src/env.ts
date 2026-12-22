import type { Transport } from "./nexon";

export interface Bindings {
  DB: D1Database;
  /** "mock"일 때만 동작한다. 실제 넥슨 호출은 아직 구현하지 않았다. */
  NEXON?: string;
}

/** 테스트에서 시계와 외부 호출을 바꾼다. */
export interface Runtime {
  transport: Transport;
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface Session {
  user: string;
  /** 이 세션을 연 패스키. 모의 계정이면 null */
  credential: string | null;
  connection: Connection;
}

export interface Connection {
  id: string;
  mock_account: string;
}
