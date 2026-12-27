import { REPORT_REASONS, type AssistantReport } from "@memoa/contracts";
import { useState } from "react";
import { ProviderError, type Provider } from "../../provider";
import { isSignedOut } from "../../server/errors";
import type { ReportDraft } from "./report";

interface Props {
  report: NonNullable<NonNullable<Provider["live"]>["report"]>;
  /** 지금 화면에서 보낼 내용을 만든다 */
  draft(scope: ReportDraft["scope"]): ReportDraft;
  onExpired(): void;
}
const scopes = { 답변: "이 답변만", 전체: "대화 전체" } as const;
const version = (import.meta.env.VITE_BUILD as string | undefined) ?? "알 수 없음";

/** 틀린 답을 운영진에게 보낸다. 보낼 내용은 보내기 전에 그대로 보여 준다 */
export function Feedback({ report, draft, onExpired }: Props) {
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const [reason, setReason] = useState<AssistantReport["reason"]>();
  const [note, setNote] = useState("");
  const [content, setContent] = useState<ReportDraft>();
  if (status === "sent") return <small role="status">신고를 보냈어요. 고마워요!</small>;
  function send() {
    if (!reason || !content) return;
    setStatus("sending");
    setError("");
    void report({ ...content, reason, note: note.trim(), version }).then(
      () => setStatus("sent"),
      (e) => {
        if (isSignedOut(e)) return onExpired();
        setStatus("idle");
        setError(
          e instanceof ProviderError && e.code === "too_many"
            ? "신고를 너무 많이 보냈어요. 나중에 다시 보내 주세요."
            : "보내지 못했어요. 신고는 저장되지 않았으니 다시 보내 주세요.",
        );
      },
    );
  }
  return (
    <details
      className="assist-feedback"
      onToggle={(e) => {
        if (e.target === e.currentTarget) setContent(e.currentTarget.open ? draft("답변") : undefined);
      }}
    >
      <summary>답변 오류 신고</summary>
      {content && (
        <div className="report">
          <div className="suggestions" role="group" aria-label="무엇이 문제인가요?">
            {REPORT_REASONS.map((x) => (
              <button key={x} aria-pressed={reason === x} onClick={() => setReason(x)}>
                {x}
              </button>
            ))}
          </div>
          <div className="suggestions" role="group" aria-label="보낼 범위">
            {(["답변", "전체"] as const).map((x) => (
              <button key={x} aria-pressed={content.scope === x} onClick={() => setContent(draft(x))}>
                {scopes[x]}
              </button>
            ))}
          </div>
          <input
            aria-label="의견"
            maxLength={200}
            placeholder="어떤 점이 틀렸나요? (선택)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <details>
            <summary>보낼 내용 보기 ({content.turns.length}개)</summary>
            <div className="report-preview">
              {content.turns.map((turn, i) => (
                <div key={i}>
                  <b>{turn.question}</b>
                  <span>{turn.read}</span>
                  <p>{turn.answer}</p>
                </div>
              ))}
            </div>
          </details>
          <small>
            {content.scope === "답변" && content.turns.length > 1 && "바로 앞 대화도 함께 보내요. "}
            운영진의 비공개 디스코드 채널로 보내고 30일 뒤 지워요. 캐릭터 이름은 가리지만 길드, 장비, 수익이 들어갈 수
            있어요.
          </small>
          {error && <small role="alert">{error}</small>}
          <button className="primary" disabled={!reason || status === "sending"} onClick={send}>
            {status === "sending" ? "보내는 중" : "보내기"}
          </button>
        </div>
      )}
    </details>
  );
}
