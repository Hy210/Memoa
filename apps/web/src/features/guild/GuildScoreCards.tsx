import { noble, type GuildRanking } from "@memoa/core";
import { useState } from "react";
import { art, worldArt } from "../../artwork";
import { Sprite } from "../../components/marks";
import { GuildPicture } from "../../components/GuildCards";

const points = (value: number | null) => (value === null ? "미확인" : value.toLocaleString("ko-KR") + "점");
const sp = (value: number | null) => (value === null ? "—" : value + " SP");

function FlagGauge({ value }: { value: number }) {
  return (
    <div
      className={value === 10000 ? "race-meter complete" : "race-meter"}
      role="progressbar"
      aria-label="플래그 레이스"
      aria-valuenow={value}
      aria-valuemax={10000}
      aria-valuetext={points(value) + " / 10,000점"}
    >
      <div className="race-charge" style={{ width: `calc(100% * ${value} / 10000)` }}>
        {value > 0 && <Sprite src={art("Gauge/light")} />}
      </div>
    </div>
  );
}

export function GuildScoreCards({ guild, calculating }: { guild: GuildRanking; calculating: boolean }) {
  const [mission, setMission] = useState("");
  const result = noble(guild, /^\d+$/.test(mission) ? Number(mission) : null);
  const world = worldArt(guild.world);
  return (
    <>
      <header className="guild-banner">
        <div className="guild-identity">
          {world && <Sprite src={world} />}
          <div>
            <small>{guild.world}</small>
            <h2>{guild.name}</h2>
          </div>
        </div>
        <div className="noble-total">
          <Sprite src={art("Events/challenge")} />
          <div>
            다음 주 예상 노블레스<strong>{sp(result.total)}</strong>
          </div>
        </div>
      </header>
      <div className="guild-values">
        <article>
          <GuildPicture content="flag" />
          <div>
            <h3>
              플래그 레이스 <b>{sp(result.flag)}</b>
            </h3>
            <div className="race-score">
              <strong>{points(guild.flag)}</strong>
              {guild.flag !== null && <span>/ 10,000점</span>}
              <Sprite src={art("Events/flag")} />
            </div>
            {result.flagProgress !== null && <FlagGauge value={result.flagProgress} />}
            <small>
              {result.remaining === null
                ? "랭킹 미확인"
                : result.remaining
                  ? points(result.remaining) + " 남음 · " + result.finishes + "명 더 완주"
                  : "10,000점 달성"}
            </small>
          </div>
        </article>
        <article>
          <GuildPicture content="culvert" />
          <div>
            <h3>
              지하 수로 <b>{sp(result.culvert)}</b>
            </h3>
            <strong>{points(guild.culvert)}</strong>
            <div className="water-rank">
              {guild.rank ? "월드 " + guild.rank.toLocaleString("ko-KR") + "위" : "순위 미확인"}
              {result.percentile !== null && <b>상위 {result.percentile.toFixed(2)}%</b>}
            </div>
            <small>
              {calculating
                ? "월드 상위 비율 계산 중…"
                : result.percentile !== null
                  ? `랭킹 등록 ${guild.rankedGuilds?.toLocaleString("ko-KR")}개 길드 기준`
                  : "상위 비율 미확인 · 점수와 순위만 반영"}
            </small>
          </div>
        </article>
        <article>
          <GuildPicture content="mission" />
          <div>
            <h3>
              주간 미션 <b>{sp(result.weekly)}</b>
            </h3>
            <strong>{mission ? points(Number(mission)) : "합계 미입력"}</strong>
            <label>
              길드 합계{" "}
              <input
                type="number"
                min="0"
                inputMode="numeric"
                placeholder="점"
                value={mission}
                onChange={(e) => setMission(e.target.value)}
              />
            </label>
            <button
              className="mission-max"
              aria-pressed={mission === "200"}
              onClick={() => setMission(mission === "200" ? "" : "200")}
            >
              {mission === "200" ? "200점 가정 해제" : "200점 달성 가정"}
            </button>
          </div>
        </article>
      </div>
      <small className="guild-caption">
        {guild.date} 일별 랭킹 기준 · 미확인 점수는 제외합니다. 상위 비율은 월드별 랭킹 기준 추정치입니다. 미션 입력값은
        저장되지 않아요.
      </small>
    </>
  );
}
