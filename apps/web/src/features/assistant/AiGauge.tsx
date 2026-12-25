import { useEffect, useRef, useState } from "react";
import type { AiUsage } from "@memoa/contracts";
import { fmt } from "./format";

/** 오늘 남은 AI 사용량. 누르면 자세한 수치를 보여 준다. */
export function AiGauge({ usage }: { usage: AiUsage }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const left = Math.max(0, usage.limit - usage.used);
  // 조금이라도 쓰면 100%로, 조금이라도 남으면 0%로 보이지 않게 한다.
  const exact = (left / usage.limit) * 100;
  const percent = exact > 50 ? Math.floor(exact) : Math.ceil(exact);
  return (
    <div ref={root} className="ai-gauge">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`오늘 남은 AI 사용량 ${percent}%`}
        className={percent <= 20 ? "low" : undefined}
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="15.5" />
          <circle cx="18" cy="18" r="15.5" pathLength={100} strokeDasharray={`${percent} 100`} />
        </svg>
        <span>{percent}</span>
      </button>
      {open && (
        <div role="status">
          <strong>오늘 남은 AI 사용량 {percent}%</strong>
          <span>
            {fmt(Math.floor(left))} / {fmt(usage.limit)} Neurons
          </span>
          <small>
            {usage.account
              ? "Cloudflare 계정 전체의 사용량이에요. 집계가 조금 늦을 수 있어요."
              : "계정 사용량을 확인하지 못해 메모아에서 쓴 양만 셌어요."}{" "}
            매일 오전 9시에 다시 채워지고, 다 써도 규칙 계산은 계속 돼요.
          </small>
        </div>
      )}
    </div>
  );
}
