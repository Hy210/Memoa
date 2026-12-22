import { MOCK_ACCOUNTS, type MockAccount } from "@memoa/contracts";
import { art } from "../artwork";

const NAMES: Record<MockAccount, string> = { a: "모의 계정 가", b: "모의 계정 나" };

/** 모의 서버의 입구. 실제 입장 방식은 개인 인증 단계에서 만든다. */
export function Entry({ busy, message, onEnter }: { busy: boolean; message: string; onEnter(account: MockAccount): void }) {
  return (
    <main className="entry">
      <h1><img src={art("leaf")} alt="" />memoa</h1>
      <p>내 PC에서만 도는 모의 서버입니다. 가짜 넥슨 응답을 쓰며 실제 계정과 관계없습니다.</p>
      {MOCK_ACCOUNTS.map((account) => (
        <button key={account} type="button" className="primary" disabled={busy} onClick={() => onEnter(account)}>{NAMES[account]}로 시작</button>
      ))}
      <p role="status" className="unknown">{message}</p>
    </main>
  );
}
