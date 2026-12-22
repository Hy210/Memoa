import type { TaskItem } from "@memoa/core";
import { Check } from "../icons";

export function EpicPanel({ items }: { items: TaskItem[] }) {
  return (
    <details className="epic" open>
      <summary><h2>에픽 던전</h2><span>넥슨 ID 공통</span></summary>
      {items.length > 0 ? (
        <ul className="rows">
          {items.map((item) => (
            <li key={item.name} className={item.done ? "done" : undefined}>
              <span className="name">{item.name}</span>
              <span className={item.done === null ? "status unknown" : "status"}>{item.status}</span>
              {item.done && <Check />}
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">이번 주에 조회한 기록이 없습니다.</p>
      )}
    </details>
  );
}
