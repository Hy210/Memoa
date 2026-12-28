import { rankingDate, type Hero } from "@memoa/core";
import { useState } from "react";
import type { GuildService } from "../../provider";
import { useGuildRanking } from "./useGuildRanking";
import { GuildScoreCards } from "./GuildScoreCards";
import "../../styles/guild-summary.css";

type Props = {
  heroes: Hero[];
  selected: string | undefined;
  now: number;
  connected: boolean;
  service: GuildService | undefined;
  visible: boolean;
  onExpired(): void;
};

function Scores({
  hero,
  date,
  service,
  visible,
  onExpired,
}: Pick<Props, "service" | "visible" | "onExpired"> & { hero: Hero; date: string | null }) {
  const { guild, busy, error, refresh } = useGuildRanking(service, hero.id, visible && !!date, onExpired);
  const live = !!service;
  if (!date) return <p>목요일 정산 후 첫 랭킹은 금요일 오전 9시 30분부터 조회할 수 있어요.</p>;
  const shown = live
    ? guild
    : { name: "아침숲", world: hero.world, date, flag: 8000, culvert: 54320, rank: 138, rankedGuilds: 2100 };
  return (
    <>
      {live && (
        <button className="small guild-reload" disabled={busy} title="조회 결과는 15분 간 유지됩니다" onClick={refresh}>
          {busy ? "조회 중…" : "새로고침"}
        </button>
      )}
      {busy && !shown && <p role="status">길드 점수와 월드 수로 랭킹을 확인하고 있어요…</p>}
      {error && <p role="alert">{error}</p>}
      {shown === null && <p>가입한 길드가 없어요. 다른 캐릭터를 선택해 주세요.</p>}
      {shown && <GuildScoreCards calculating={busy && !!shown.rank} key={shown.world + shown.name} guild={shown} />}
    </>
  );
}

export function GuildSummary({ heroes, selected, now, connected, service, visible, onExpired }: Props) {
  const [choice, setChoice] = useState<string>();
  const hero = heroes.find((h) => h.id === (choice ?? selected)) ?? heroes[0]!;
  const date = rankingDate(now);
  const live = !!service;
  return (
    <section className="guild-summary">
      <div className="guild-line guild-picker">
        <label htmlFor="guild-hero">기준 캐릭터{!live && " · 예시"}</label>
        <select
          id="guild-hero"
          aria-label="길드 기준 캐릭터"
          value={hero.id}
          onChange={(e) => setChoice(e.target.value)}
        >
          {heroes.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name} · {h.world}
            </option>
          ))}
        </select>
      </div>
      {live && !connected ? (
        <p>넥슨 키를 연결하면 길드 점수를 조회할 수 있어요.</p>
      ) : (
        <Scores
          key={hero.id + date}
          hero={hero}
          date={date}
          service={service}
          visible={visible}
          onExpired={onExpired}
        />
      )}
    </section>
  );
}
