import { activeEvents, countdown, formatKst, isSunday, type Notice } from "@memoa/core";
import type { CSSProperties, ReactNode } from "react";
import { art, eventIcon } from "../artwork";
import { Sprite } from "./marks";

const DAY = 86_400_000;

function Title({ notice, children }: { notice: Notice; children: ReactNode }) {
  return /^https:\/\//.test(notice.url)
    ? <a href={notice.url} target="_blank" rel="noreferrer">{children}</a>
    : <>{children}</>;
}

interface Props {
  events: Notice[];
  now: number;
  /** 서버에서 다시 조회할 수 있을 때만 있다 */
  live?: { busy: boolean; checkedAt: number | null; onRefresh(): void } | undefined;
}

export function EventPanel({ events, now, live }: Props) {
  const active = activeEvents(events, now);
  const sunday = active.find(isSunday);
  const list = active.filter((notice) => !isSunday(notice));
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
      <h2>이벤트 <b>{list.length}</b><small>종료일순</small></h2>
      {list.length > 0 ? (
        <ul>
          {list.map((notice) => (
            <li key={notice.id}>
              <Sprite src={eventIcon(notice.title)} />
              <strong><Title notice={notice}>{notice.title}</Title></strong>
              <span className={notice.end - now < DAY ? "left soon" : "left"}>{countdown(notice, now)}</span>
              <time dateTime={new Date(notice.end).toISOString()}>{formatKst(notice.end)} 종료</time>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">{live && live.checkedAt === null ? "이벤트를 조회한 적이 없습니다." : "진행 중인 이벤트가 없습니다."}</p>
      )}
      {live && (
        <p className="checked">
          {live.checkedAt !== null && <small>{formatKst(live.checkedAt)} 조회</small>}
          <button type="button" className="small" disabled={live.busy} onClick={live.onRefresh}>이벤트 갱신</button>
        </p>
      )}
    </aside>
  );
}
