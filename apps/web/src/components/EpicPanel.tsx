import type { TaskItem } from "@memoa/core";
import { ContentRow } from "./ContentRow";

export function EpicPanel({ items }: { items: TaskItem[] }) {
  return (
    <details className="epic" open>
      <summary><h2>에픽 던전</h2><span>넥슨 ID 공통</span></summary>
      {items.length > 0 ? (
        <ul className="rows">
          {items.map((item) => <ContentRow key={item.name} item={item} />)}
        </ul>
      ) : (
        <p className="empty">이번 주에 조회한 기록이 없습니다.</p>
      )}
    </details>
  );
}
