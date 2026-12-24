import {
  boardTotals,
  GUILD_CONTENTS,
  guildOf,
  guildTotals,
  isAway,
  weekState,
  type GuildCount,
  type GuildKey,
  type Hero,
  type Weekly,
} from "@memoa/core";
import type { GuildService } from "../../provider";
import { useState } from "react";
import { GuildSummary } from "./GuildSummary";
import { GuildPicture } from "../../components/GuildCards";
import { art } from "../../artwork";
import { Face, Sprite, Toggle } from "../../components/marks";

const CARDS: Record<GuildKey, { done: string; rest(count: GuildCount): string }> = {
  flag: { done: "완주", rest: (c) => rest(["미완주", c.pending], ["확인 필요", c.unknown]) },
  culvert: { done: "참여", rest: (c) => rest(["기록 없음", c.unknown]) },
  mission: { done: "달성", rest: (c) => rest(["미달성", c.pending], ["확인 필요", c.unknown]) },
};

const rest = (...parts: [string, number][]) =>
  parts
    .filter(([, count]) => count > 0)
    .map(([label, count]) => `${label} ${count}명`)
    .join(" · ");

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
      <button
        type="button"
        className={stale ? "old" : undefined}
        onClick={() => onOpen(hero.id)}
        title={`${hero.name} 현황 보기`}
      >
        <span className="owner">
          <Face job={hero.job} />
          <span className="who">
            <strong>{hero.name}</strong>
            <small>
              {stale && <em>지난 주 기록 · </em>}Lv.{hero.level} {hero.job}
            </small>
          </span>
        </span>
        {!weekly || weekly.guild.length === 0 ? (
          <span className="message">
            {!weekly
              ? "조회한 기록이 없습니다."
              : !isAway(weekly)
                ? "길드 활동 기록이 없습니다."
                : stale
                  ? "접속 전에 조회했습니다."
                  : "이번 주 접속 전입니다."}
          </span>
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
  selected: string | undefined;
  service: GuildService | undefined;
  onExpired(): void;
  connected: boolean;
  heroes: Hero[];
  weeks: Record<string, Weekly>;
  now: number;
  onOpen(id: string): void;
}

export default function GuildBoard({ selected, service, onExpired, connected, heroes, weeks, now, onOpen }: Props) {
  const [mine, setMine] = useState(() => localStorage.getItem("memoa.guildView") !== "guild");
  const [visited, setVisited] = useState(!mine);
  function switchView(personal: boolean) {
    if (!personal) setVisited(true);
    setMine(personal);
    localStorage.setItem("memoa.guildView", personal ? "mine" : "guild");
  }
  const [flagOnly, setFlagOnly] = useState(false);
  const records = heroes.map((hero) => weeks[hero.id]);
  const totals = guildTotals(records, now);
  const { outdated, away } = boardTotals(records, now);
  // 완주가 확인된 캐릭터만 뺀다. 미조회와 지난 주 기록은 아직 뛰었는지 모르므로 남긴다.
  const shown = flagOnly
    ? heroes.filter(({ id }) => {
        const weekly = weeks[id];
        return !weekly || weekState(weekly, now) === "stale" || guildOf(weekly).flag?.done !== true;
      })
    : heroes;
  return (
    <main className="board">
      <div className="guild-nav" role="group" aria-label="길드 보기">
        <button aria-pressed={mine} onClick={() => switchView(true)}>
          <Sprite src={art(mine ? "Guild/character-active" : "Guild/character-inactive")} />내 캐릭터
        </button>
        <button aria-pressed={!mine} onClick={() => switchView(false)}>
          <Sprite src={art(mine ? "Guild/guild-inactive" : "Guild/guild-active")} />
          길드 현황
        </button>
      </div>
      <div hidden={mine}>
        {visited && (
          <GuildSummary
            heroes={heroes}
            selected={selected}
            visible={!mine}
            service={service}
            onExpired={onExpired}
            connected={connected}
            now={now}
          />
        )}
      </div>
      <div hidden={!mine}>
        <div className="board-head">
          <h2>캐릭터별 길드 활동</h2>
          <p>
            목요일 0시 기준
            {away > 0 && <small> · 접속 전 {away}명</small>}
            {outdated > 0 && <small> · 이번 주 기록 없음 {outdated}명</small>}
          </p>
          <Toggle label="플래그 남은 캐릭터만" on={flagOnly} onChange={setFlagOnly} />
        </div>
        <ul className="guild-cards">
          {GUILD_CONTENTS.map(({ key, label }) => {
            const card = CARDS[key];
            return (
              <li key={key}>
                <GuildPicture content={key} />
                <div>
                  <h3>{label}</h3>
                  <p>
                    {card.done} <b>{totals[key].done}</b>명
                  </p>
                  <small>{card.rest(totals[key])}</small>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="guild-head" aria-hidden="true">
          <span>캐릭터</span>
          {GUILD_CONTENTS.map(({ key, label }) => (
            <span key={key}>{label}</span>
          ))}
        </div>
        <ul className="guild-rows">
          {shown.map((hero) => (
            <Row key={hero.id} hero={hero} weekly={weeks[hero.id]} now={now} onOpen={onOpen} />
          ))}
        </ul>
        {shown.length === 0 && <p className="empty">플래그 레이스가 남은 캐릭터가 없습니다.</p>}
      </div>
    </main>
  );
}
