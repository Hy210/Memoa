import type { TaskItem } from "@memoa/core";
import { art, contentArt } from "../artwork";
import { Check, Sprite } from "./marks";

/** 에픽 던전과 주간 콘텐츠 한 줄. 전용 그림이 없는 항목은 퀘스트 아이콘을 쓴다. */
export function ContentRow({ item }: { item: TaskItem }) {
  const picture = contentArt(item.name);
  return (
    <li className={item.done ? "content done" : "content"}>
      <span className="scenery"><Sprite src={picture ?? art("Events/quest")} /></span>
      <span className="name">
        {item.name}
        <small className={item.done === null ? "unknown" : undefined}>{item.status}</small>
      </span>
      {item.done && <Check />}
    </li>
  );
}
