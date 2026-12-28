import type { ReactNode } from "react";

/** 이름과 지금 상태만 보이고 누르면 그 자리에서 펼쳐지는 설정 줄. 한 번에 하나만 열린다. */
export const Fold = ({ title, state, children }: { title: string; state?: ReactNode; children: ReactNode }) => (
  <details name="settings">
    <summary>
      <span>{title}</span>
      {state && <small>{state}</small>}
    </summary>
    <div className="fold">{children}</div>
  </details>
);
