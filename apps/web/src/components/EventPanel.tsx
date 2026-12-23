import { activeEvents, countdown, eventTitle, formatDay, formatKst, groupEvents, isSunday, type EventGroup, type Notice } from "@memoa/core";
import type { CSSProperties, ReactNode } from "react";
import { art, eventIcon } from "../artwork";
import { Sprite } from "./marks";

const DAY = 86_400_000;
/** 이만큼 펼치고 나머지 묶음은 접어 둔다 */
const OPEN_ROWS = 8;

function Title({ notice, children }: { notice: Notice; children: ReactNode }) {
  return notice.url.startsWith("https://")
    ? <a href={notice.url} target="_blank" rel="noreferrer">{children}</a>
    : <>{children}</>;
}

function Row({ notice, now }: { notice: Notice; now: number }) {
  const { category, name } = eventTitle(notice.title);
  const fresh = now >= notice.start && now - notice.start < 3 * DAY;
  return (
    <li>
      <Sprite src={eventIcon(notice.title)} />
      <div><Title notice={notice}>
        {(category || fresh) && <span className="tags">{category && <i>{category}</i>}{fresh && <b>NEW</b>}</span>}
        <strong>{name}</strong>
      </Title></div>
    </li>
  );
}

function Group({ group, now, open }: { group: EventGroup; now: number; open: boolean }) {
  const { at, upcoming, items } = group;
  const soon = !upcoming && at - now < 3 * DAY;
  return (
    <details open={open || undefined}>
      <summary>
        <strong>{formatDay(at, !upcoming)} {upcoming ? "시작" : "종료"}</strong>
        <small>{items.length}</small>
        <span className={soon ? "left soon" : "left"}>{countdown(items[0]!, now)}</span>
      </summary>
      <ul>{items.map((notice) => <Row key={notice.id} notice={notice} now={now} />)}</ul>
    </details>
  );
}

interface Props {
  events: Notice[];
  now: number;
  /** 서버에서 다시 조회할 수 있을 때만 있다 */
  live?: { busy: boolean; checkedAt: number | null; onRefresh(): void } | undefined;
}

export function EventPanel({ events, now, live }: Props) {
  const sunday = activeEvents(events, now).find(isSunday);
  const groups = groupEvents(events.filter((notice) => !isSunday(notice)), now);
  const count = groups.reduce((sum, group) => sum + group.items.length, 0);
  let shown = 0;
  return (
    <aside className="events" aria-label="이벤트">
      {sunday && (
        <section className="sunday" style={{ "--art": `url(${art("sunset")})` } as CSSProperties}>
          <img src={art("flags")} alt="" />
          <small>SUNDAY MAPLE</small>
          <h2><Title notice={sunday}>{sunday.title}</Title></h2>
          <p>{now < sunday.start ? "예고" : "진행 중"} · {countdown(sunday, now)}</p>
        </section>
      )}
      <div className="heading">
        <h2>이벤트 <b>{count}</b></h2>
        {live && (
          <>
            {live.checkedAt !== null && <small>{formatKst(live.checkedAt)} 조회</small>}
            <button type="button" className="small" disabled={live.busy} onClick={live.onRefresh}>갱신</button>
          </>
        )}
      </div>
      {groups.map((group) => {
        const open = shown < OPEN_ROWS;
        shown += group.items.length;
        return <Group key={`${group.upcoming}-${group.at}`} group={group} now={now} open={open} />;
      })}
      {count === 0 && <p className="empty">{live?.checkedAt === null ? "이벤트를 조회한 적이 없습니다." : "진행 중인 이벤트가 없습니다."}</p>}
    </aside>
  );
}
