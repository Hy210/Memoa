import { formatKst, isAway, progressOf, type Hero, type Progress, type Revenue, type Weekly, type WeekState } from "@memoa/core";
import type { CSSProperties } from "react";
import { art, jobArt } from "../artwork";
import { meso, revenueNotes } from "../money";
import { awayNote } from "../past";
import { HeroLook, type LoadLook } from "./HeroLook";
import { Sprite } from "./marks";

function Gauge({ progress }: { progress: Progress }) {
  const { cleared, total, unknown, complete } = progress;
  return (
    <div
      className={complete ? "gauge full" : "gauge"}
      style={{ "--total": total, "--ratio": cleared / total, "--art": `url(${art(complete ? "Gauge/clear" : "Gauge/active")})` } as CSSProperties}
      role="img"
      aria-label={`주간 보스 ${total}마리 중 ${cleared}마리 완료${unknown ? `, ${unknown}마리 확인 필요` : ""}`}
    >
      <div className="track">
        <div className="fill" />
        <div className="ticks" />
      </div>
      {cleared > 0 && !complete && <Sprite className="light" src={art("Gauge/light")} />}
    </div>
  );
}

function Income({ state, revenue }: { state: WeekState; revenue: Revenue | null }) {
  if (state === "unfetched") return null;
  if (!revenue) return <p className="income"><Sprite src={art("meso")} />이번 주 예상 수익 <b className="none">기록 없음</b></p>;
  const notes = revenueNotes(revenue);
  return (
    <p className="income">
      <Sprite src={art("meso")} />
      이번 주 예상 수익 <b>{meso(revenue.total)}</b>
      {notes && <small>{notes}</small>}
    </p>
  );
}

interface Props {
  hero: Hero;
  weekly: Weekly | undefined;
  state: WeekState;
  revenue: Revenue | null;
  look: LoadLook | undefined;
}

const ROOM = { width: 200, height: 164 };

export function CharacterBanner({ hero, weekly, state, revenue, look }: Props) {
  const progress = weekly && progressOf(weekly.bosses);
  const { role, portrait } = jobArt(hero.job);
  return (
    <section className={`banner role-${role}`} aria-label={`${hero.name} 현황`}>
      <div className="scene" aria-hidden="true">
        <img className="stars" src={art("stars")} alt="" />
        <img className="cloud" src={art("cloud")} alt="" />
        <img className="moon" src={art("moon")} alt="" />
        <img className="town" src={art("town")} alt="" />
        <HeroLook id={hero.id} load={look} room={ROOM}>
          {portrait && <img className="portrait" key={portrait} src={portrait} alt="" />}
        </HeroLook>
      </div>
      <p className="meta">{hero.world} · Lv.{hero.level} {hero.job}</p>
      <h2>{hero.name}</h2>
      <p className="count">
        {!progress ? "아직 조회하지 않은 캐릭터입니다"
          : isAway(weekly) ? (state === "stale" ? "지난 주 접속 전 기록입니다" : "이번 주 접속 전입니다")
          : progress.total === 0 ? "등록한 주간 보스가 없습니다"
          : <>{state === "stale" && "지난 주 "}주간 보스 <b>{progress.cleared} / {progress.total}</b></>}
        {progress && progress.unknown > 0 && <em>확인 필요 {progress.unknown}</em>}
        {weekly && <time dateTime={new Date(weekly.fetchedAt).toISOString()}>{formatKst(weekly.fetchedAt)} 조회</time>}
      </p>
      {progress && progress.total > 0 && state !== "stale" && <Gauge progress={progress} />}
      {state === "stale" && <p className="warn">초기화 전 기록입니다. 이번 주 진행 상황이 아닙니다.</p>}
      {state === "away" && <p className="warn">{awayNote(state)}</p>}
      <Income state={state} revenue={revenue} />
    </section>
  );
}
