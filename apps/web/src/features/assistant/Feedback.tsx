import { useState } from "react";
import type { Provider } from "../../provider";
import { isSignedOut } from "../../server/errors";

interface Props {
  feedback?: NonNullable<Provider["live"]>["feedback"];
  onExpired(): void;
}

/** 틀린 답의 유형만 고르게 한다. 질문과 답변은 보내지 않는다 */
export function Feedback({ feedback, onExpired }: Props) {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  if (!feedback) return null;
  if (status === "sent") return <small>오류 유형을 보냈어요.</small>;
  return (
    <details className="assist-feedback">
      <summary>답변 오류 신고</summary>
      <small>
        {status === "error"
          ? "전송에 실패했어요. 다시 선택해 주세요."
          : "유형을 누르면 해당 건수만 집계해요. 질문과 답변은 보내지 않아요."}
      </small>
      <div className="suggestions">
        {(["장비", "옵션", "수치", "맥락", "계산"] as const).map((reason) => (
          <button
            key={reason}
            disabled={status === "sending"}
            onClick={() => {
              setStatus("sending");
              void feedback(reason).then(
                () => setStatus("sent"),
                (e) => {
                  if (isSignedOut(e)) onExpired();
                  else setStatus("error");
                },
              );
            }}
          >
            {reason}
          </button>
        ))}
      </div>
    </details>
  );
}
