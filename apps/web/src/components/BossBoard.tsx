import { boardTotals, formatKst, pendingOf, progressOf, weekState, type BossItem, type Hero, type Weekly } from "@memoa/core";
import { useState } from "react";
import { bossIcon, difficultyArt, jobArt } from "../artwork";
import { Check, Crown, Sprite } from "./marks";

const SHORT: Record<string, string> = {
  "감시자 칼로스": "칼로스",
  "선택받은 세렌": "세렌",
  "가디언 엔젤 슬라임": "가엔슬",
  "최초의 대적자": "대적자",
  "찬란한 흉성": "흉성",
  "시즌 보스 힐데": "힐데",
  "검은 마법사": "검마",
};

function Tile({ item }: { item: BossItem }) {
  const difficulty = difficultyArt(item.difficulty);
  return (
    <li className={item.done ? "done" : undefined} title={`${item.name} · ${item.status}`}>
      <span className="sr-only">{item.name} {item.status}</span>
      <span className="face" aria-hidden="true">
        <span className="tile"><Sprite src={bossIcon(item.boss)} />{item.done && <Check boss />}</span>
        <span className="short">{SHORT[item.boss] ?? item.boss}</span>
        {difficulty ? <Sprite src={difficulty} className="difficulty" /> : <span className="difficulty">{item.difficulty}</span>}
        {item.done === null && <b className="question">?</b>}
      </span>
    </li>
  );
}

interface StripProps {
  hero: Hero;
  weekly: Weekly | undefined;
  now: number;
  pendingOnly: boolean;
  onOpen(id: string): void;
}

function Strip({ hero, weekly, now, pendingOnly, onOpen }: StripProps) {
  const state = weekState(weekly, now);
  const pick = (items: BossItem[]) => (pendingOnly ? pendingOf(items) : items);
  const bosses = pick(weekly?.bosses ?? []);
  const monthly = pick(weekly?.monthly ?? []);
  const progress = progressOf(weekly?.bosses ?? []);
  return (
    <li className={`strip ${state}`}>
      <button type="button" className="strip-head" onClick={() => onOpen(hero.id)} title={`${hero.name} 현황 보기`}>
        <Sprite className="job" src={jobArt(hero.job).icon} />
        <span className="who">
          <strong>{hero.name}</strong>
          <small>{hero.world} · Lv.{hero.level} {hero.job}</small>
        </span>
        {weekly && <time dateTime={new Date(weekly.fetchedAt).toISOString()}>{formatKst(weekly.fetchedAt)} 조회</time>}
        <span className={state === "complete" ? "badge crowned" : "badge"}>
          {state === "unfetched" ? "미조회"
            : state === "stale" ? "지난 주"
            : state === "empty" ? "등록 없음"
            : <>{state === "complete" && <Crown />}{progress.cleared}/{progress.total}</>}
        </span>
      </button>
      {state === "stale" && <p className="warn">초기화 전 기록입니다. 이번 주 진행 상황이 아닙니다.</p>}
      {!weekly ? (
        <p className="note">조회한 기록이 없습니다.</p>
      ) : (
        <div className="lanes">
          {bosses.length > 0 ? (
            <ul className="lane" aria-label="주간 보스">{bosses.map((item, i) => <Tile key={`${item.name}-${i}`} item={item} />)}</ul>
          ) : (
            <p className="note">{progress.total === 0 ? "등록한 주간 보스가 없습니다."
                : state === "stale" ? "지난 주에 남은 보스가 없습니다."
                : "주간 보스를 모두 완료했습니다."}</p>
          )}
          {monthly.length > 0 && (
            <div className="monthly">
              <small>월간</small>
              <ul className="lane" aria-label="월간 보스">{monthly.map((item) => <Tile key={item.name} item={item} />)}</ul>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

interface Props {
  heroes: Hero[];
  weeks: Record<string, Weekly>;
  now: number;
  onOpen(id: string): void;
}

export function BossBoard({ heroes, weeks, now, onOpen }: Props) {
  const [pendingOnly, setPendingOnly] = useState(false);
  const { cleared, total, outdated } = boardTotals(heroes.map((hero) => weeks[hero.id]), now);
  return (
    <main className="board">
      <div className="board-head">
        <h2>보스 통합</h2>
        <p>
          이번 주 완료 <b>{cleared} / {total}</b>
          {outdated > 0 && <small>이번 주 기록 없음 {outdated}명</small>}
        </p>
        <button type="button" className="filter" aria-pressed={pendingOnly} onClick={() => setPendingOnly(!pendingOnly)}>
          남은 보스만
        </button>
      </div>
      <ul className="strips">
        {heroes.map((hero) => (
          <Strip key={hero.id} hero={hero} weekly={weeks[hero.id]} now={now} pendingOnly={pendingOnly} onOpen={onOpen} />
        ))}
      </ul>
    </main>
  );
}
