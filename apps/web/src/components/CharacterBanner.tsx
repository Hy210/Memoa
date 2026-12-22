import { formatKst, progressOf, type Hero, type Progress, type Revenue, type Weekly, type WeekState } from "@memoa/core";
import type { CSSProperties } from "react";
import { NightScene } from "../icons";
import { jobGroup } from "../jobs";

function Gauge({ progress }: { progress: Progress }) {
  const { cleared, total, unknown, complete } = progress;
  return (
    <div
      className={complete ? "gauge full" : "gauge"}
      style={{ "--total": total, "--ratio": cleared / total } as CSSProperties}
      role="img"
      aria-label={`주간 보스 ${total}마리 중 ${cleared}마리 완료${unknown ? `, ${unknown}마리 확인 필요` : ""}`}
    >
      <div className="track">
        <div className="fill" />
        <div className="ticks" />
      </div>
      {cleared > 0 && <svg className="spark" viewBox="-10 -10 20 20"><path d="M0-10L1.5-2 8 0 1.5 2 0 10-1.5 2-8 0-1.5-2z" /></svg>}
    </div>
  );
}

function Income({ state, revenue }: { state: WeekState; revenue: Revenue | null }) {
  if (state === "unfetched") return null;
  if (!revenue) return <p className="income">이번 주 예상 수익 <b className="none">기록 없음</b></p>;
  const notes = [
    revenue.unknown > 0 && `가격 미확인 ${revenue.unknown}마리 제외`,
    revenue.reference > 0 && `참고가 ${revenue.reference}마리 포함`,
  ].filter(Boolean);
  return (
    <p className="income">
      이번 주 예상 수익 <b>{revenue.total.toLocaleString("ko-KR")} 메소</b>
      {notes.length > 0 && <small>{notes.join(" · ")}</small>}
    </p>
  );
}

interface Props {
  hero: Hero;
  weekly: Weekly | undefined;
  state: WeekState;
  revenue: Revenue | null;
}

export function CharacterBanner({ hero, weekly, state, revenue }: Props) {
  const progress = weekly && progressOf(weekly.bosses);
  return (
    <section className={`banner tone-${jobGroup(hero.job)}`} aria-label={`${hero.name} 현황`}>
      <NightScene />
      <p className="meta">{hero.world} · Lv.{hero.level} {hero.job}</p>
      <h2>{hero.name}</h2>
      <p className="count">
        {!progress ? "아직 조회하지 않은 캐릭터입니다"
          : progress.total === 0 ? "등록한 주간 보스가 없습니다"
          : <>{state === "stale" && "지난 주 "}주간 보스 <b>{progress.cleared} / {progress.total}</b></>}
        {progress && progress.unknown > 0 && <em>확인 필요 {progress.unknown}</em>}
        {weekly && <time dateTime={new Date(weekly.fetchedAt).toISOString()}>{formatKst(weekly.fetchedAt)} 조회</time>}
      </p>
      {progress && progress.total > 0 && state !== "stale" && <Gauge progress={progress} />}
      {state === "stale" && <p className="warn">초기화 전 기록입니다. 이번 주 진행 상황이 아닙니다.</p>}
      <Income state={state} revenue={revenue} />
    </section>
  );
}
