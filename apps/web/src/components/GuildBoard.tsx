import {
  boardTotals, formatKst, GUILD_CONTENTS, guildOf, guildTotals, weekState,
  type GuildCount, type GuildKey, type Hero, type Weekly,
} from "@memoa/core";
import { useState } from "react";
import { art, jobArt } from "../artwork";
import { Sprite } from "./marks";

const CARDS: Record<GuildKey, { picture: string; done: string; rest(count: GuildCount): string }> = {
  flag: { picture: "Guild/flag", done: "완주", rest: (c) => rest(["미완주", c.pending], ["확인 필요", c.unknown]) },
  culvert: { picture: "Guild/culvert", done: "참여", rest: (c) => rest(["기록 없음", c.unknown]) },
  mission: { picture: "Events/quest", done: "달성", rest: (c) => rest(["미달성", c.pending], ["확인 필요", c.unknown]) },
};

const rest = (...parts: [string, number][]) =>
  parts.filter(([, count]) => count > 0).map(([label, count]) => `${label} ${count}명`).join(" · ");

interface RowProps {
  hero: Hero;
  weekly: Weekly | undefined;
  now: number;
  onOpen(id: string): void;
}

function Row({ hero, weekly, now, onOpen }: RowProps) {
  const items = guildOf(weekly);
  const stale = weekState(weekly, now) === "stale";
  return (
    <li>
      <button type="button" className={stale ? "old" : undefined} onClick={() => onOpen(hero.id)} title={`${hero.name} 현황 보기`}>
        <span className="owner">
          <Sprite className="job" src={jobArt(hero.job).icon} />
          <span className="who">
            <strong>{hero.name}</strong>
            <small>{weekly ? `${stale ? "지난 주 기록 · " : ""}${formatKst(weekly.fetchedAt)} 조회` : `${hero.world} · Lv.${hero.level}`}</small>
          </span>
        </span>
        {!weekly || weekly.guild.length === 0 ? (
          <span className="message">{weekly ? "길드 활동 기록이 없습니다." : "조회한 기록이 없습니다."}</span>
        ) : (
          GUILD_CONTENTS.map(({ key, label }) => {
            const item = items[key];
            return (
              <span key={key} className={`cell ${!item || item.done === null ? "none" : item.done ? "yes" : ""}`}>
                <i>{label}</i>
                <span className="sr-only">{label} </span>
                {item?.status ?? "—"}
              </span>
            );
          })
        )}
      </button>
    </li>
  );
}

interface Props {
  heroes: Hero[];
  weeks: Record<string, Weekly>;
  now: number;
  onOpen(id: string): void;
}

export function GuildBoard({ heroes, weeks, now, onOpen }: Props) {
  const [flagOnly, setFlagOnly] = useState(false);
  const records = heroes.map((hero) => weeks[hero.id]);
  const totals = guildTotals(records, now);
  const { outdated } = boardTotals(records, now);
  // 완주가 확인된 캐릭터만 뺀다. 미조회와 지난 주 기록은 아직 뛰었는지 모르므로 남긴다.
  const shown = flagOnly
    ? heroes.filter(({ id }) => {
        const weekly = weeks[id];
        return weekState(weekly, now) === "stale" || !weekly || guildOf(weekly).flag?.done === false || guildOf(weekly).flag?.done === null;
      })
    : heroes;
  return (
    <main className="board">
      <div className="board-head">
        <h2>길드</h2>
        <p>목요일 0시 기준{outdated > 0 && <small> · 이번 주 기록 없음 {outdated}명</small>}</p>
        <button type="button" className="filter" aria-pressed={flagOnly} onClick={() => setFlagOnly(!flagOnly)}>
          플래그 남은 캐릭터만
        </button>
      </div>
      <ul className="guild-cards">
        {GUILD_CONTENTS.map(({ key, label }) => {
          const card = CARDS[key];
          return (
            <li key={key}>
              <span className="picture"><Sprite src={art(card.picture)} /></span>
              <div>
                <h3>{label}</h3>
                <p>{card.done} <b>{totals[key].done}</b>명</p>
                <small>{card.rest(totals[key])}</small>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="guild-head" aria-hidden="true">
        <span>캐릭터</span>
        {GUILD_CONTENTS.map(({ key, label }) => <span key={key}>{label}</span>)}
      </div>
      <ul className="guild-rows">
        {shown.map((hero) => <Row key={hero.id} hero={hero} weekly={weeks[hero.id]} now={now} onOpen={onOpen} />)}
      </ul>
      {shown.length === 0 && <p className="empty">플래그 레이스가 남은 캐릭터가 없습니다.</p>}
    </main>
  );
}
