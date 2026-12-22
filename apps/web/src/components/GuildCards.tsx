import { GUILD_CONTENTS, guildOf, type GuildKey, type Weekly } from "@memoa/core";
import { art } from "../artwork";
import { Check, Sprite } from "./marks";

const PICTURES: Record<GuildKey, string> = { flag: "Guild/flag", culvert: "Guild/culvert", mission: "Events/quest" };

/** 주간 미션은 작은 아이콘이라 정수배인 2배로 키운다. */
export const GuildPicture = ({ content }: { content: GuildKey }) => (
  <span className="picture"><Sprite className={content === "mission" ? "twice" : undefined} src={art(PICTURES[content])} /></span>
);

/** 한 캐릭터의 길드 콘텐츠. 길드 화면과 같은 순서와 그림을 쓴다. */
export function GuildCards({ weekly, pendingOnly }: { weekly: Weekly; pendingOnly: boolean }) {
  const items = guildOf(weekly);
  return (
    <ul className="guild-cards mine">
      {GUILD_CONTENTS.map(({ key, label }) => {
        const item = items[key];
        if (pendingOnly && (!item || item.done)) return null;
        return (
          <li key={key} className={item?.done ? "done" : undefined}>
            <GuildPicture content={key} />
            <div>
              <h3>{label}</h3>
              <p className={!item || item.done === null ? "none" : item.done ? "yes" : undefined}>{item?.status ?? "기록 없음"}</p>
            </div>
            {item?.done && <Check />}
          </li>
        );
      })}
    </ul>
  );
}
