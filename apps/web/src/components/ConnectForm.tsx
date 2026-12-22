import type { ConnectOutcome } from "@memoa/contracts";
import { useState } from "react";
import { describe } from "../refresh";
import { explain, isSignedOut } from "../server/errors";

interface Props {
  /** 버튼에 쓸 말 */
  action: string;
  /** 키를 서버로 보낸다. replace는 다른 계정으로 바꾸겠다고 확인했을 때만 true */
  connect(key: string, replace: boolean): Promise<ConnectOutcome>;
  onExpired?: () => void;
}

/** 키는 이 입력칸에만 있다가 서버로 한 번 보낸다. 브라우저에 저장하지 않는다. */
export function ConnectForm({ action, connect, onExpired }: Props) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [different, setDifferent] = useState(false);

  async function submit() {
    setBusy(true);
    setMessage("");
    try {
      const outcome = await connect(key, different);
      if (outcome.status === "connected") return;
      if (outcome.status === "different_account") {
        setDifferent(true);
        setMessage("지금 기록과 겹치는 캐릭터가 없는 다른 계정의 키입니다. 계속하면 이전 계정의 기록을 모두 지웁니다.");
      } else if (outcome.status === "not_owner") setMessage("이 메모아에 연결된 넥슨 계정의 키가 아닙니다.");
      else if (outcome.status === "closed") setMessage("아직 시작하지 않은 메모아입니다. 배포할 때 받은 시작 링크로 여세요.");
      else if (outcome.status === "no_characters") setMessage("이 계정에는 메이플스토리 캐릭터가 없습니다.");
      else if (outcome.code === "waiting") setMessage("키를 여러 번 확인했습니다. 잠시 뒤 다시 시도하세요.");
      else setMessage(describe({ ...outcome, stop: true }));
    } catch (error) {
      if (onExpired && isSignedOut(error)) return onExpired();
      setMessage(explain(error));
    }
    setBusy(false);
  }

  return (
    <form className="connect" autoComplete="off" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <label>넥슨 Open API 키
        <input
          type="password" value={key} required autoComplete="off" spellCheck={false}
          onChange={(e) => { setKey(e.target.value); setDifferent(false); setMessage(""); }}
        />
      </label>
      <p role="status" className="unknown">{message}</p>
      <button type="submit" className="primary" disabled={busy}>
        {busy ? "확인하는 중" : different ? "이전 기록을 지우고 연결" : action}
      </button>
      <small>
        <a href="https://openapi.nexon.com/" target="_blank" rel="noreferrer">넥슨 Open API</a>에서 본인 계정으로 발급한 키를 넣으세요.
        키는 암호화해 서버에 보관하고 화면에 다시 보여 주지 않습니다. 언제든 설정에서 지울 수 있습니다.
      </small>
    </form>
  );
}
