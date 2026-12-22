import {
  formatKst, formatWeek, priceDate, revenueOf, revenueTotal, salesOf, weekOf, weeksOf,
  type Hero, type Ledger, type Revenue, type SaleLine,
} from "@memoa/core";
import { useState } from "react";
import { art, bossIcon, difficultyArt, jobArt } from "../artwork";
import { Sprite } from "./marks";

const meso = (value: number) => `${value.toLocaleString("ko-KR")} 메소`;

export const revenueNotes = (revenue: Revenue): string =>
  [
    revenue.unknown > 0 && `가격 미확인 ${revenue.unknown}마리 제외`,
    revenue.reference > 0 && `참고가 ${revenue.reference}마리 포함`,
  ].filter(Boolean).join(" · ");

function Line({ line, onParty }: { line: SaleLine; onParty(size: number): void }) {
  const difficulty = difficultyArt(line.difficulty);
  return (
    <li>
      <span className="tile"><Sprite src={bossIcon(line.boss)} /></span>
      <span className="sale-name">
        {difficulty ? <Sprite src={difficulty} alt={line.difficulty} className="difficulty" /> : line.difficulty && <span className="difficulty">{line.difficulty}</span>}
        <span>{line.boss}</span>
      </span>
      <select aria-label={`${line.name} 파티 인원`} value={line.party} onChange={(e) => onParty(Number(e.target.value))}>
        {Array.from({ length: Math.max(line.maxParty, line.party) }, (_, i) => <option key={i} value={i + 1}>{i + 1}인</option>)}
      </select>
      <span className="share">
        {line.share === null || line.price === null ? <span className="unknown">가격 미확인</span> : <>
          {meso(line.share)}
          {(line.party > 1 || line.reference) && (
            <small>{[line.reference && "참고가", line.party > 1 && `전체 ${line.price.toLocaleString("ko-KR")}`].filter(Boolean).join(" · ")}</small>
          )}
        </>}
      </span>
    </li>
  );
}

interface Props {
  heroes: Hero[];
  ledger: Ledger;
  now: number;
  /** 처음에 펼쳐 둘 캐릭터 */
  selected: string | undefined;
  onOpen(id: string): void;
  onParty(week: string, id: string, name: string, size: number): void;
}

export function IncomeBoard({ heroes, ledger, now, selected, onOpen, onParty }: Props) {
  // null이면 이번 주를 따라가므로 목요일 0시에 새 주로 넘어간다
  const [picked, setPicked] = useState<string | null>(null);
  const current = weekOf(now);
  const week = picked ?? current;
  const total = revenueTotal(ledger, week, heroes.map((hero) => hero.id));
  const notes = revenueNotes(total);
  return (
    <main className="board">
      <div className="board-head">
        <h2>결정 수익</h2>
        <select className="week" aria-label="주차" value={week} onChange={(e) => setPicked(e.target.value === current ? null : e.target.value)}>
          {weeksOf(ledger, now).map((key) => <option key={key} value={key}>{formatWeek(key)}{key === current && " (이번 주)"}</option>)}
        </select>
      </div>
      <section className="income-total" aria-label="예상 수익 합계">
        <Sprite src={art("meso")} />
        <div>
          <p>예상 수익 합계 <small>추적 {heroes.length}명 중 기록 있는 {total.recorded}명</small></p>
          <output>{total.recorded > 0 ? meso(total.total) : "기록 없음"}</output>
          {notes && <small className="unknown">{notes}</small>}
        </div>
      </section>
      <p className="note">
        완료한 주간 보스로 추정한 금액이며 실제 판매 여부와 판매 한도는 반영하지 않습니다.{" "}
        {week === current ? `${priceDate} 가격표 기준입니다.` : "그 주에 기록한 가격을 그대로 씁니다."}
      </p>
      <div className="incomes">
        {heroes.map((hero) => {
          const revenue = revenueOf(ledger, week, hero.id);
          const lines = salesOf(ledger, week, hero.id);
          const entry = ledger[week]?.[hero.id];
          return (
            <details key={hero.id} open={hero.id === selected || undefined}>
              <summary>
                <Sprite className="job" src={jobArt(hero.job).icon} />
                <span className="who">
                  <strong>{hero.name}</strong>
                  <small>{entry ? `${lines.length}마리 · ${formatKst(entry.fetchedAt)} 조회` : `${hero.world} · Lv.${hero.level}`}</small>
                </span>
                <b className={revenue ? undefined : "none"}>{revenue ? meso(revenue.total) : "기록 없음"}</b>
              </summary>
              {lines.length > 0 ? (
                <ul className="sales">
                  {lines.map((line) => <Line key={line.name} line={line} onParty={(size) => onParty(week, hero.id, line.name, size)} />)}
                </ul>
              ) : (
                <p className="note">{revenue ? "완료한 주간 보스가 없습니다." : "이 주에 조회한 기록이 없습니다."}</p>
              )}
              <button type="button" className="small" onClick={() => onOpen(hero.id)}>현황 보기</button>
            </details>
          );
        })}
      </div>
    </main>
  );
}
