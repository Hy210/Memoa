import { art } from "../../artwork";
import { Sprite } from "../../components/marks";
import { useModal } from "../../dialog";
import { cubeArt } from "./CubePicker";

/** 강화 종류를 고르는 첫 화면 */
export function EnhanceMenu({ onPick, onClose }: { onPick(kind: "잠재능력" | "스타포스"): void; onClose(): void }) {
  const dialog = useModal();
  return (
    <dialog
      ref={dialog}
      className="manager enhance"
      aria-labelledby="enhance-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id="enhance-title">강화</h2>
        <button type="button" className="small" onClick={onClose}>
          닫기
        </button>
      </header>
      <div className="enhance-kinds">
        <button type="button" onClick={() => onPick("잠재능력")}>
          <span className="item-icon">
            <Sprite src={cubeArt("black")} />
          </span>
          <strong>잠재능력</strong>
          <small>원하는 옵션을 띄우는 비용</small>
        </button>
        <button type="button" onClick={() => onPick("스타포스")}>
          <span className="item-icon">
            <Sprite src={art("starforce")} />
          </span>
          <strong>스타포스</strong>
          <small>목표 성급까지 올리는 비용</small>
        </button>
      </div>
    </dialog>
  );
}
