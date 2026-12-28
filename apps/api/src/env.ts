import type { Transport } from "./nexon";

export type AiPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

export interface Bindings {
  DB: D1Database;
  AI?: {
    run(model: string, input: {
      messages: { role: string; content: string | AiPart[] }[];
      chat_template_kwargs: { enable_thinking: false };
      max_tokens: number;
      temperature: number;
    }): Promise<{
      choices?: { message?: { content?: string | null } }[];
      usage?: { neurons?: number };
    }>;
  };
  /** 넥슨 키를 암호화하는 32바이트(base64). 없으면 키를 연결할 수 없다 */
  KEY_SECRET?: string;
  /** 계정의 AI 사용량을 읽는 토큰. Account Analytics Read 권한만 준다. 없으면 앱이 센 값을 보여 준다 */
  CF_ANALYTICS_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  /** 오류 신고를 올릴 디스코드 봇과 포럼 채널. 둘 다 없으면 신고 버튼을 보여 주지 않는다 */
  DISCORD_BOT_TOKEN?: string;
  DISCORD_REPORT_CHANNEL?: string;
  /** 로그인 전 요청의 횟수 제한. 로컬에는 없다 */
  ENTRY_LIMIT?: RateLimit;
  /** 전체 API의 횟수 제한 */
  API_LIMIT?: RateLimit;
}

/** 테스트에서 시계와 외부 호출을 바꾼다. */
export interface Runtime {
  /** 실제 넥슨 */
  transport: Transport;
  /** 모의 계정이 쓰는 가짜 넥슨 */
  mock: Transport;
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface Connection {
  id: string;
  mock: string | null;
  /** 암호화된 키 */
  credential: string | null;
}

export interface Session {
  /** 쿠키 값의 해시. 기기 목록에서 이 로그인을 가리킨다 */
  id: string;
  user: string;
  mock: boolean;
  /** 기기 목록에 보이는 이름 */
  name: string;
  /** 기한을 마지막으로 늘린 때 */
  usedAt: number;
  /** 아직 넥슨을 연결하지 않았으면 null */
  connection: Connection | null;
}
