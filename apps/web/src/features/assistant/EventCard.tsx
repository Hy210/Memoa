import { countdown, formatDay, type Notice } from "@memoa/core";
import { answerEvents, eventName, isSundayWord, type EventQuery } from "@memoa/core/assistant";
import { lazy, Suspense, useEffect, useState } from "react";
import { eventIcon } from "../../artwork";
import { Sprite } from "../../components/marks";
import { useBenefits, type ToolSource } from "./tools";

const SundayNotice = lazy(() => import("../../components/SundayBanner").then((m) => ({ default: m.SundayNotice })));
const views = [
  ["마감", "곧 끝나는 이벤트"],
  ["진행중", "진행 중"],
  ["예정", "예정"],
] as const;
const titles = { 마감: "7일 안에 끝나는 이벤트", 진행중: "진행 중인 이벤트", 예정: "시작할 이벤트" };
const official = (url: string) => url.startsWith("https://");

function Sunday({ notice, source }: { notice: Notice; source: ToolSource }) {
  const loaded = useBenefits(source, notice);
  const [open, setOpen] = useState(false);
  return (
    <>
      <p className="record-key">
        <strong>{formatDay(notice.start)}</strong>
        <span>{countdown(notice, source.now)}</span>
      </p>
      {loaded?.state === "loading" && <p role="status">공지에서 혜택을 읽고 있어요.</p>}
      {loaded?.state === "done" && loaded.value && (
        <>
          <ul className="plain-list">
            {loaded.value.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <small>AI가 공지 그림에서 읽었어요. 자세한 조건은 공지를 확인해 주세요.</small>
        </>
      )}
      {(loaded === null || loaded.state === "failed") && <p>혜택을 읽지 못했어요. 공지에서 확인해 주세요.</p>}
      <div className="suggestions">
        {source.sundayImage && <button onClick={() => setOpen(true)}>공지 그림 보기</button>}
        {official(notice.url) && (
          <a href={notice.url} target="_blank" rel="noreferrer">
            공식 공지
          </a>
        )}
      </div>
      {open && source.sundayImage && (
        <Suspense>
          <SundayNotice
            notice={notice}
            load={source.sundayImage}
            onClose={() => setOpen(false)}
            onExpired={source.onExpired}
          />
        </Suspense>
      )}
    </>
  );
}

export function EventCard({
  query,
  source,
  onChange,
}: {
  query: EventQuery;
  source: ToolSource;
  onChange(query: EventQuery): void;
}) {
  const [checked, setChecked] = useState<boolean>();
  useEffect(() => {
    let current = true;
    void source.freshEvents().then((fresh) => current && setChecked(fresh));
    return () => {
      current = false;
    };
    // 답을 만들 때 한 번만 확인한다
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { sunday, groups } = answerEvents(query, source.events, source.now);
  const wantsSunday = query.view === "찾기" && isSundayWord(query.find);
  const title =
    query.view === "찾기" ? (wantsSunday ? "썬데이 메이플" : `‘${query.find ?? ""}’ 이벤트`) : titles[query.view];
  return (
    <article className="potential-result record" aria-label={title}>
      <h3>{title}</h3>
      {checked === undefined ? (
        <p role="status">이벤트 목록을 확인하고 있어요.</p>
      ) : (
        <>
          {!checked && <p className="record-gap">최신 목록을 받지 못해 저장된 기록으로 답했어요.</p>}
          {sunday && <Sunday notice={sunday} source={source} />}
          {!sunday && groups.length === 0 && (
            <p>
              {wantsSunday
                ? "아직 올라온 썬데이 메이플 공지가 없어요. 보통 금요일에 올라와요."
                : "해당하는 이벤트가 없어요."}
            </p>
          )}
          {groups.map((group) => (
            <section key={`${group.upcoming}${group.at}`} className="event-group">
              <small>
                {formatDay(group.at, !group.upcoming)} {group.upcoming ? "시작" : "까지"} ·{" "}
                {countdown(group.items[0]!, source.now)}
              </small>
              <ul>
                {group.items.map((notice) => (
                  <li key={notice.id}>
                    <span className="event-name">
                      <Sprite src={eventIcon(notice.title)} />
                      {official(notice.url) ? (
                        <a href={notice.url} target="_blank" rel="noreferrer">
                          {eventName(notice)}
                        </a>
                      ) : (
                        eventName(notice)
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
      <div className="suggestions">
        {views.map(([view, label]) => (
          <button key={view} aria-pressed={query.view === view} onClick={() => onChange({ tool: "이벤트", view })}>
            {label}
          </button>
        ))}
        <button aria-pressed={wantsSunday} onClick={() => onChange({ tool: "이벤트", view: "찾기", find: "썬데이" })}>
          썬데이
        </button>
      </div>
    </article>
  );
}
