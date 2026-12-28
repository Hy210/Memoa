import type { Hero } from "@memoa/core";
import { useState } from "react";
import type { GuildService } from "../../provider";
import { useGuildNotification } from "./useGuildNotification";

interface Props {
  /** 관리 중인 캐릭터 */
  heroes: Hero[];
  /** 넥슨 키가 연결되어 있을 때만 있다 */
  service: GuildService | undefined;
  onExpired(): void;
}

/** 설정의 알림 칸. 기기마다 캐릭터 한 명의 길드만 알려 준다. */
export function FlagAlert({ heroes, service, onExpired }: Props) {
  const { active, message, enabled, busy, change } = useGuildNotification(service, onExpired);
  const [choosing, setChoosing] = useState(false);
  const [choice, setChoice] = useState<string>();
  const picked = (heroes.find((hero) => hero.id === (choice ?? active)) ?? heroes[0])?.id ?? null;
  const usable = enabled && heroes.length > 0;
  return (
    <section>
      <h3>알림</h3>
      <div className="row">
        <div>
          <strong>수요일 플래그 알림</strong>
          <small>
            {!service
              ? "넥슨 키를 연결하면 받을 수 있습니다."
              : !enabled
                ? "이 브라우저에서는 받을 수 없습니다. 홈 화면에 추가한 앱에서 열어 주세요."
                : heroes.length === 0
                  ? "먼저 관리할 캐릭터를 고르세요."
                  : "오전 10시부터 길드 플래그가 10,000점 미만이면 이 기기로 한 번 알려 줍니다."}
          </small>
        </div>
        {usable && (
          <button
            type="button"
            className="small"
            disabled={busy}
            aria-expanded={choosing}
            onClick={() => {
              setChoice(undefined);
              setChoosing(!choosing);
            }}
          >
            {choosing ? "닫기" : active ? "바꾸기" : "알림 받기"}
          </button>
        )}
      </div>
      {active && (
        <div className="row">
          <div>
            <strong>{heroes.find((hero) => hero.id === active)?.name ?? "관리하지 않는 캐릭터"}</strong>
            <span className="here">알림 받는 중</span>
          </div>
          <button type="button" className="small" disabled={busy} onClick={() => void change(null)}>
            알림 끄기
          </button>
        </div>
      )}
      {usable && choosing && (
        <form
          className="alert-hero"
          onSubmit={async (event) => {
            event.preventDefault();
            if (picked === active || (await change(picked))) setChoosing(false);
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
          <button type="submit" className="small" disabled={busy}>
            {active ? "변경" : "켜기"}
          </button>
        </form>
      )}
      {message && (
        <p role="status" className="unknown">
          {message}
        </p>
      )}
    </section>
  );
}
