import { useEffect, useState, type ReactNode } from "react";
import {
  answerRevenue,
  answerTasks,
  weeksFor,
  type RecordQuery,
  type RevenueAnswer,
  type RevenueQuery,
  type TaskAnswer,
  type TaskQuery,
} from "@memoa/core/assistant";
import { formatKst, formatWeek, type Hero, type TaskItem } from "@memoa/core";
import { meso, revenueNotes } from "../../money";
import type { ToolSource } from "./tools";

const VIEWS = {
  숙제: [
    ["남은것", "남은 숙제"],
    ["캐릭터별", "캐릭터별 보스"],
  ],
  수익: [
    ["합계", "합계"],
    ["비교", "지난주와 비교"],
    ["캐릭터별", "캐릭터별"],
    ["남은금액", "남은 보스"],
  ],
} as const;
const SHOWN = 10;
const names = (heroes: readonly Hero[]) => heroes.map((hero) => hero.name).join(", ");

/** 결과를 그대로 믿으면 안 되는 캐릭터 */
function Gaps({ away, outdated }: Pick<TaskAnswer, "away" | "outdated">) {
  return (
    <>
      {away.length > 0 && <p className="record-gap">이번 주 접속 전이라 뺐어요: {names(away)}</p>}
      {outdated.length > 0 && <p className="record-gap">이번 주에 조회하지 않아 몰라요: {names(outdated)}</p>}
    </>
  );
}

const mark = (item: TaskItem) =>
  item.done === true ? "완료" : item.done === null ? "확인 필요" : item.status || "미완료";
const Items = ({ items }: { items: readonly TaskItem[] }) => (
  <ul>
    {items.map((item) => (
      <li key={item.name}>
        <span>{item.name}</span>
        <small className={item.done === true ? "done" : undefined}>{mark(item)}</small>
      </li>
    ))}
  </ul>
);

/** 찾는 숙제를 한 캐릭터와 안 한 캐릭터로 나눈다. 펼치지 않아도 이름이 보인다. */
function Found({ answer }: { answer: TaskAnswer }) {
  const items = new Map<string, { hero?: Hero; item: TaskItem }[]>();
  const put = (item: TaskItem, hero?: Hero) => items.set(item.name, [...(items.get(item.name) ?? []), { hero, item }]);
  for (const { hero, groups } of answer.rows)
    for (const { items: list } of groups) for (const item of list) put(item, hero);
  for (const item of answer.epic) put(item);
  const parts = [
    ["안 함", (item: TaskItem) => item.done === false],
    ["확인 필요", (item: TaskItem) => item.done === null],
    ["완료", (item: TaskItem) => item.done === true],
  ] as const;
  return (
    <>
      {[...items].map(([name, list]) => (
        <section key={name} className="found">
          <h4>{name}</h4>
          {parts.map(([label, test]) => {
            const some = list.filter(({ item }) => test(item));
            return (
              some.length > 0 && (
                <p key={label}>
                  <b className={label === "완료" ? "done" : "left"}>
                    {label} {some.length > 1 && some.length}
                  </b>{" "}
                  {some
                    .map(({ hero, item }) =>
                      hero ? hero.name : `넥슨 ID 공통${item.status ? ` (${item.status})` : ""}`,
                    )
                    .join(", ")}
                </p>
              )
            );
          })}
        </section>
      ))}
      <Gaps {...answer} />
    </>
  );
}

function Tasks({ query, answer }: { query: TaskQuery; answer: TaskAnswer }) {
  const { rows, epic, finished, empty, away, outdated } = answer;
  if (answer.unmatched)
    return (
      <>
        <p>이번 주에 조회한 숙제에서 ‘{query.find}’을(를) 찾지 못했어요. 등록하지 않은 보스는 보이지 않아요.</p>
        <Gaps {...answer} />
      </>
    );
  if (query.find && query.view !== "캐릭터별") return <Found answer={answer} />;
  if (query.view === "캐릭터별")
    return (
      <>
        <p className="record-key">
          {rows.length > 0
            ? `주간 보스가 남은 캐릭터 ${rows.length}명`
            : finished.length > 0
              ? "확인한 캐릭터는 주간 보스를 모두 끝냈어요."
              : "이번 주에 확인한 주간 보스가 없어요."}
        </p>
        <ul>
          {rows.map(({ hero, progress }) => (
            <li key={hero.id}>
              <span>{hero.name}</span>
              <b>
                {progress.cleared} / {progress.total}
              </b>
            </li>
          ))}
        </ul>
        {finished.length > 0 && <p>모두 끝냄: {names(finished)}</p>}
        {empty.length > 0 && <p>등록한 주간 보스 없음: {names(empty)}</p>}
        <Gaps away={away} outdated={outdated} />
      </>
    );
  const nothing = rows.length === 0 && epic.length === 0;
  const open = rows.length <= 2;
  return (
    <>
      {nothing && (
        <p className="record-key">
          {finished.length > 0 ? "확인한 캐릭터는 남은 것이 없어요." : "보여 줄 숙제 기록이 없어요."}
        </p>
      )}
      {rows.map(({ hero, groups }) => (
        <details key={hero.id} open={open}>
          <summary>
            <b>{hero.name}</b>
            <small>{groups.map(({ name, items }) => `${name} ${items.length}`).join(" · ")}</small>
          </summary>
          <Items items={groups.flatMap((group) => group.items)} />
        </details>
      ))}
      {epic.length > 0 && (
        <details open={open}>
          <summary>
            <b>에픽 던전</b>
            <small>넥슨 ID 공통 {epic.length}</small>
          </summary>
          <Items items={epic} />
        </details>
      )}
      {!nothing && finished.length > 0 && <p>남은 것 없음: {names(finished)}</p>}
      <Gaps away={away} outdated={outdated} />
    </>
  );
}

function Revenue({ query, answer }: { query: RevenueQuery; answer: RevenueAnswer }) {
  const { total, missing, before, heroes, remaining } = answer;
  if (remaining) {
    const { lines, gain } = remaining;
    const unknown = lines.filter((line) => line.share === null).length;
    return (
      <>
        <p className="record-key">
          {lines.length > 0 ? (
            <>
              <span>남은 주간 보스를 모두 잡으면</span>
              <strong>+{meso(gain)}</strong>
            </>
          ) : (
            "확인한 캐릭터에 남은 주간 보스가 없어요."
          )}
        </p>
        <ul>
          {lines.slice(0, SHOWN).map((line) => (
            <li key={line.hero.id + line.name}>
              <span>
                {line.name}
                <small>
                  {[
                    line.hero.name,
                    line.party > 1 && `${line.party}인`,
                    line.reference && "참고가",
                    line.over && "판매 한도 초과",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
              <b>{line.share === null ? "가격 미확인" : meso(line.share)}</b>
            </li>
          ))}
        </ul>
        {lines.length > SHOWN && (
          <p>
            비싼 순으로 {SHOWN}개만 보여 줘요. 모두 {lines.length}개예요.
          </p>
        )}
        {unknown > 0 && <p className="record-gap">가격 미확인 {unknown}마리는 합계에서 뺐어요.</p>}
        <Gaps {...remaining} />
      </>
    );
  }
  const notes = total && revenueNotes(total);
  const diff = before?.total && total ? total.total - before.total.total : null;
  return (
    <>
      <p className="record-key">
        {total ? (
          <>
            <span>예상 수익</span>
            <strong>{meso(total.total)}</strong>
          </>
        ) : (
          "이 주에 저장한 수익 기록이 없어요."
        )}
      </p>
      {before && (
        <>
          <ul>
            <li>
              <span>지난주</span>
              <b>{before.total ? meso(before.total.total) : "기록 없음"}</b>
            </li>
            {diff !== null && (
              <li>
                <span>차이</span>
                <b>
                  {diff > 0 && "+"}
                  {meso(diff)}
                </b>
              </li>
            )}
          </ul>
          <p>이번 주는 아직 끝나지 않았어요.</p>
          {before.missing > 0 && <p className="record-gap">지난주 기록이 없는 캐릭터 {before.missing}명은 뺐어요.</p>}
        </>
      )}
      {query.view === "캐릭터별" && (
        <ul>
          {heroes.map(({ hero, revenue }) => (
            <li key={hero.id}>
              <span>{hero.name}</span>
              <b>{meso(revenue.total)}</b>
            </li>
          ))}
        </ul>
      )}
      {notes && <p className="record-gap">{notes}</p>}
      {total && missing > 0 && <p className="record-gap">기록이 없는 캐릭터 {missing}명은 뺐어요.</p>}
    </>
  );
}

interface Props {
  query: RecordQuery;
  source: ToolSource;
  /** 내 캐릭터에서 찾지 못한 이름 */
  missing?: string;
  onChange(query: RecordQuery): void;
}

/** 저장된 기록으로 답한다. 이해한 내용을 위에 보여 주고 바로 바꿀 수 있게 한다. */
export function RecordCard({ query, source, missing, onChange }: Props) {
  const { heroes, ledger, archive, now, loadWeek } = source;
  const [failed, setFailed] = useState<string>();
  const needed = weeksFor(query, now).find((week) => !ledger[week] && archive.includes(week));
  useEffect(() => {
    if (!needed || failed === needed) return;
    let current = true;
    void loadWeek(needed).then((loaded) => {
      if (current && !loaded) setFailed(needed);
    });
    return () => {
      current = false;
    };
    // loadWeek는 그릴 때마다 새로 만들어진다
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [needed, failed]);
  const change = (next: Partial<RecordQuery>) => onChange({ ...query, ...next } as RecordQuery);
  const hero = heroes.find(({ id }) => id === query.hero);
  const weekly = query.tool === "수익" && (query.view === "합계" || query.view === "캐릭터별");

  let content: ReactNode;
  let asOf: number | null = null;
  let title: string;
  if (query.tool === "숙제") {
    const answer = answerTasks(query.find && query.view === "남은것" ? { ...query, view: "확인" } : query, source);
    asOf = answer.asOf;
    content = <Tasks query={query} answer={answer} />;
    title =
      query.view === "확인"
        ? `${query.find ?? "숙제"}`
        : query.view === "캐릭터별"
          ? "캐릭터별 주간 보스"
          : query.find
            ? `남은 ${query.find}`
            : "남은 숙제";
  } else {
    const answer = answerRevenue(query, source);
    asOf = answer.asOf;
    content = (
      <>
        {answer.ignored && <p className="record-gap">‘{answer.ignored}’만 따로 계산하지는 못해 전체를 보여 줘요.</p>}
        <Revenue query={query} answer={answer} />
      </>
    );
    title = { 합계: "보스 수익", 비교: "지난주와 수익 비교", 캐릭터별: "캐릭터별 수익", 남은금액: "남은 보스 수익" }[
      query.view
    ];
  }
  const past = query.tool === "수익" && weekly && query.week === "지난주";
  return (
    <article className="potential-result record" aria-label={title}>
      <small>
        {past ? "지난주" : "이번 주"}{" "}
        {formatWeek(weeksFor({ tool: "수익", view: "합계", week: past ? "지난주" : "이번주" }, now)[0]!)}
      </small>
      <h3>
        {title} · {hero?.name ?? "전체 캐릭터"}
      </h3>
      {missing && <p className="record-gap">‘{missing}’은(는) 관리 중인 캐릭터에 없어서 전체를 보여 줘요.</p>}
      {query.tool === "숙제" && query.week === "지난주" && (
        <p className="record-gap">지난주 완료 여부는 남아 있지 않아 이번 주를 보여 줘요.</p>
      )}
      {heroes.length === 0 ? (
        <p>관리 중인 캐릭터가 없어요. 캐릭터 현황에서 먼저 골라 주세요.</p>
      ) : needed && failed !== needed ? (
        <p role="status">지난 기록을 불러오고 있어요.</p>
      ) : needed ? (
        <p>지난 기록을 불러오지 못했어요.</p>
      ) : (
        content
      )}
      <div className="suggestions">
        {VIEWS[query.tool].map(([view, label]) => (
          <button
            key={view}
            aria-pressed={query.view === view}
            onClick={() => change({ view, find: undefined } as Partial<RecordQuery>)}
          >
            {label}
          </button>
        ))}
        {weekly && (
          <button onClick={() => change({ week: past ? "이번주" : "지난주" })}>
            {past ? "이번 주로" : "지난주로"}
          </button>
        )}
        {heroes.length > 1 && (
          <select
            aria-label="캐릭터"
            value={hero?.id ?? ""}
            onChange={(e) => change({ hero: e.target.value || undefined })}
          >
            <option value="">전체 캐릭터</option>
            {heroes.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        )}
      </div>
      {asOf !== null && (
        <small>
          {heroes.length > 1 && !hero ? "가장 오래된 조회" : "조회"} {formatKst(asOf)}. 최신 기록은 새로고침한 뒤 확인해
          주세요.
        </small>
      )}
    </article>
  );
}
