import type { Hero } from "@memoa/core";
import { useState } from "react";
import { Fold } from "../../components/Fold";
import type { GuildService } from "../../provider";
import { useGuildNotification } from "./useGuildNotification";

interface Props {
  /** 관리 중인 캐릭터 */
  heroes: Hero[];
  /** 넥슨 키가 연결되어 있을 때만 있다 */
  service: GuildService | undefined;
  onExpired(): void;
}

/** 설정의 알림 줄. 기기마다 캐릭터 한 명의 길드만 알려 준다. */
export function FlagAlert({ heroes, service, onExpired }: Props) {
  const { active, message, enabled, busy, change } = useGuildNotification(service, onExpired);
  const [choice, setChoice] = useState<string>();
  const picked = (heroes.find((hero) => hero.id === (choice ?? active)) ?? heroes[0])?.id ?? null;
  const name = heroes.find((hero) => hero.id === active)?.name ?? "켜짐";
  const blocked = !service
    ? "넥슨 키를 연결하면 받을 수 있습니다."
    : !enabled
      ? "이 브라우저에서는 받을 수 없습니다. 홈 화면에 추가한 앱에서 열어 주세요."
      : heroes.length === 0
        ? "먼저 관리할 캐릭터를 고르세요."
        : null;
  return (
    <Fold title="플래그 알림" state={active ? name : busy ? "" : "꺼짐"}>
      <p>{blocked ?? "수요일 오전 10시부터 길드 플래그가 10,000점 미만이면 이 기기로 한 번 알려 줍니다."}</p>
      {!blocked && (
        <form
          className="alert-hero"
          onSubmit={(event) => {
            event.preventDefault();
            void change(picked);
          }}
        >
          <select
            aria-label="알림 받을 캐릭터"
            value={picked ?? ""}
            onChange={(event) => setChoice(event.target.value)}
          >
            {heroes.map((hero) => (
              <option key={hero.id} value={hero.id}>
                {hero.name} · {hero.world} · Lv.{hero.level}
              </option>
            ))}
          </select>
          <button type="submit" className="small" disabled={busy || picked === active}>
            {active ? "변경" : "켜기"}
          </button>
        </form>
      )}
      {active && (
        <button type="button" className="small" disabled={busy} onClick={() => void change(null)}>
          알림 끄기
        </button>
      )}
      {message && (
        <p role="status" className="unknown">
          {message}
        </p>
      )}
    </Fold>
  );
}
