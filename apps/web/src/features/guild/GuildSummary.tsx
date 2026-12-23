import { rankingDate, type Hero } from "@memoa/core";
import { useState } from "react";
import type { GuildService } from "../../provider";
import { useGuildNotification } from "./useGuildNotification";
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
      {error && <p role="alert">랭킹을 불러오지 못했어요. 잠시 뒤 다시 조회해 주세요.</p>}
      {shown === null && <p>가입한 길드가 없어요. 다른 캐릭터를 선택해 주세요.</p>}
      {shown && <GuildScoreCards calculating={busy && !!shown.rank} key={shown.world + shown.name} guild={shown} />}
    </>
  );
}

export function GuildSummary({ heroes, selected, now, connected, service, visible, onExpired }: Props) {
  const [choice, setChoice] = useState<string>();
  const { active, message, enabled, busy, toggle } = useGuildNotification(connected ? service : undefined, onExpired);
  const hero = heroes.find((h) => h.id === (choice ?? active ?? selected)) ?? heroes[0]!;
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
      <div className="guild-line reminder">
        <div>
          <b>수요일 플래그 알림</b>
          <small>오전 10시부터 플래그 10,000점 미만일 때 한 번 알려드려요.</small>
          {active && <small>알림 기준 · {heroes.find((h) => h.id === active)?.name ?? "추적 중지"}</small>}
        </div>
        {enabled ? (
          <button
            className="small"
            disabled={busy}
            aria-pressed={active === hero.id}
            onClick={() => void toggle(hero.id)}
          >
            {active === hero.id ? "알림 끄기" : active ? "이 캐릭터로 변경" : "이 기기에서 켜기"}
          </button>
        ) : (
          <small>
            {!live
              ? "실계정 연결 후 설정 가능"
              : !connected
                ? "연결 필요"
                : "웹 푸시 지원 브라우저 또는 홈 화면 앱에서 열어 주세요."}
          </small>
        )}
      </div>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
