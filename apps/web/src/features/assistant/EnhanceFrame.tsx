import type { GearItem } from "@memoa/core";
import { useState, type ReactNode } from "react";
import { useModal } from "../../dialog";
import { GearTooltip } from "./GearTooltip";

interface FrameProps {
  title: string;
  /** 좁은 화면에서는 장비와 목표를 한 단계씩 보여 준다 */
  step: "item" | "goal";
  /** 장비를 고르는 왼쪽 칸 */
  picker: ReactNode;
  /** 아래에 보여 줄 계산 결과나 아직 계산하지 못하는 이유 */
  summary: ReactNode;
  ready: boolean;
  onSubmit(): void;
  /** 강화 종류를 다시 고른다 */
  onBack(): void;
  onClose(): void;
  children: ReactNode;
}

/** 잠재능력과 스타포스 창이 함께 쓰는 틀. 왼쪽에서 장비, 오른쪽에서 목표를 고른다. */
export function EnhanceFrame({ title, step, picker, summary, ready, onSubmit, onBack, onClose, children }: FrameProps) {
  const dialog = useModal();
  return (
    <dialog
      ref={dialog}
      className="manager manual"
      aria-labelledby="enhance-frame-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form
        data-step={step}
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) onSubmit();
        }}
      >
        <header>
          <button type="button" className="small" onClick={onBack}>
            ← 강화
          </button>
          <h2 id="enhance-frame-title">{title}</h2>
          <button type="button" className="small" onClick={onClose}>
            닫기
          </button>
        </header>
        <div className="manual-panes">
          {picker}
          <section className="target" aria-label="목표">
            {children}
          </section>
        </div>
        <footer>
          <output aria-live="polite">{summary}</output>
          <button className="primary" disabled={!ready}>
            자세히 보기
          </button>
        </footer>
      </form>
    </dialog>
  );
}

interface ChosenProps {
  /** 목록에서 고른 장비의 그림. 착용 장비는 실제 아이콘을 쓴다 */
  icon: ReactNode;
  name: string;
  note: ReactNode;
  worn?: GearItem | null;
  onReselect(): void;
}

/** 지금 고른 장비. 착용 장비면 전체 옵션을 툴팁으로 볼 수 있다. */
export function ChosenItem({ icon, name, note, worn, onReselect }: ChosenProps) {
  const [shown, setShown] = useState(false);
  return (
    <div className="chosen">
      <span className="item-icon">
        {worn?.icon ? <img src={worn.icon} alt="" referrerPolicy="no-referrer" /> : icon}
      </span>
      <div>
        <strong>{name}</strong>
        <small>{note}</small>
      </div>
      {worn && (
        <button type="button" className="small" onClick={() => setShown(true)}>
          옵션 보기
        </button>
      )}
      <button type="button" className="small back" onClick={onReselect}>
        장비 바꾸기
      </button>
      {shown && worn && <GearTooltip item={worn} onClose={() => setShown(false)} />}
    </div>
  );
}
