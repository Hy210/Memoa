import { progressOf, weekState, type Hero, type Weekly } from "@memoa/core";
import { useEffect, useRef } from "react";
import { jobArt } from "../artwork";
import { Crown, Sprite } from "./marks";

/** 직업 일러스트의 얼굴. 모르는 직업은 단풍잎 */
function Face({ job }: { job: string }) {
  const { face, icon } = jobArt(job);
  return <span className="face-strip" aria-hidden="true">{face ? <img src={face} alt="" /> : <Sprite src={icon} />}</span>;
}

function Badge({ weekly, now }: { weekly: Weekly | undefined; now: number }) {
  const state = weekState(weekly, now);
  if (!weekly || state === "unfetched") return <span className="badge muted">미조회</span>;
  if (state === "stale") return <span className="badge muted">지난 주</span>;
  if (state === "empty") return <span className="badge muted">등록 없음</span>;
  const { cleared, total } = progressOf(weekly.bosses);
  return (
    <span className={state === "complete" ? "badge crowned" : "badge"}>
      {state === "complete" && <Crown />}
      <span className="sr-only">주간 보스 {state === "complete" ? "모두 완료" : "완료"} </span>
      {cleared}/{total}
    </span>
  );
}

interface Props {
  heroes: Hero[];
  weeks: Record<string, Weekly>;
  now: number;
  selected: string | undefined;
  onSelect(id: string): void;
  onManage(): void;
}

export function Roster({ heroes, weeks, now, selected, onSelect, onManage }: Props) {
  const list = useRef<HTMLUListElement>(null);
  // 좁은 화면의 가로 목록에서 선택한 캐릭터가 보이게 한다. 페이지 자체는 움직이지 않는다.
  useEffect(() => {
    const ul = list.current;
    const item = ul?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!ul || !item) return;
    const [outer, inner] = [ul.getBoundingClientRect(), item.getBoundingClientRect()];
    if (inner.left < outer.left || inner.right > outer.right)
      ul.scrollLeft += inner.left - outer.left - (outer.width - inner.width) / 2;
  }, [selected]);

  return (
    <nav className="roster" aria-label="내 캐릭터">
      <div className="heading">
        <h2>내 캐릭터 <b>{heroes.length}</b></h2>
        <button type="button" className="small" onClick={onManage}>관리</button>
      </div>
      <ul ref={list}>
        {heroes.map((hero) => (
          <li key={hero.id}>
            <button type="button" aria-pressed={hero.id === selected} onClick={() => onSelect(hero.id)}>
              <Face job={hero.job} />
              <span className="who">
                <strong title={hero.name}>{hero.name}</strong>
                <small>Lv.{hero.level} {hero.job}</small>
              </span>
              <Badge weekly={weeks[hero.id]} now={now} />
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
