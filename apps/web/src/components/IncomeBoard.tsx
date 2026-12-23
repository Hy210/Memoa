import {
  formatWeek, priceDate, SALE_LIMIT, settle, weekOf, weeksOf,
  type Hero, type Ledger, type SaleLine, type SaleQuota,
} from "@memoa/core";
import { useState } from "react";
import { art, bossIcon, difficultyArt } from "../artwork";
import { meso } from "../money";
import { Face, Sprite } from "./marks";

/** 메이플ID나 월드가 나뉠 때만 이름을 붙인다. */
function quotaName(quota: SaleQuota, all: readonly SaleQuota[]): string {
  const accounts = [...new Set(all.map((item) => item.account))].sort((a, b) => a - b);
  return [
    accounts.length > 1 && `ID ${accounts.indexOf(quota.account) + 1}`,
    all.some((item) => item.group !== "일반") && quota.group,
  ].filter(Boolean).join(" ") || "결정";
}

function Line({ line, onParty }: { line: SaleLine; onParty(size: number): void }) {
  const difficulty = difficultyArt(line.difficulty);
  return (
    <li className={line.over ? "over" : undefined}>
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
          {(line.over || line.party > 1 || line.reference) && (
            <small>{[line.over && "한도 초과", line.reference && "참고가", line.party > 1 && `전체 ${line.price.toLocaleString("ko-KR")}`].filter(Boolean).join(" · ")}</small>
          )}
        </>}
      </span>
    </li>
  );
}

interface Props {
  heroes: Hero[];
  ledger: Ledger;
  archive?: string[];
  loadWeek(week: string): Promise<boolean>;
  now: number;
  /** 처음에 펼쳐 둘 캐릭터 */
  selected: string | undefined;
  onOpen(id: string): void;
  onParty(week: string, id: string, name: string, size: number): void;
}

export function IncomeBoard({ heroes, ledger, archive, loadWeek, now, selected, onOpen, onParty }: Props) {
  // null이면 이번 주를 따라가므로 목요일 0시에 새 주로 넘어간다
  const [picked, setPicked] = useState<string | null>(null);
  const current = weekOf(now);
  const week = picked ?? current;
  const [loading, setLoading] = useState(false);
  async function choose(next: string) {
    if (!ledger[next] && archive?.includes(next)) {
      setLoading(true);
      const loaded = await loadWeek(next);
      setLoading(false);
      if (!loaded) return;
    }
    setPicked(next === current ? null : next);
  }
  const { heroes: settled, total, quotas } = settle(ledger, week, heroes);
  const missing = heroes.length - total.recorded;
  // 합계를 그대로 믿으면 안 될 때만 알린다
  const notes = [
    total.recorded > 0 && missing > 0 && `${missing}명 기록 없음`,
    total.unknown > 0 && `가격 미확인 ${total.unknown}마리 제외`,
  ].filter(Boolean).join(" · ");
  return (
    <main className="board">
      <div className="board-head">
        <h2>결정 수익</h2>
        <select className="week" aria-label="주차" value={week} disabled={loading} onChange={(e) => void choose(e.target.value)}>
          {weeksOf(ledger, now, archive).map((key) => <option key={key} value={key}>{formatWeek(key)}{key === current && " (이번 주)"}</option>)}
        </select>
        {loading && <small role="status">주차 기록을 불러오는 중…</small>}
      </div>
      <section className="income-total" aria-label="예상 수익 합계">
        <Sprite src={art("meso")} />
        <div>
          <p>예상 수익 합계</p>
          <output>{total.recorded > 0 ? meso(total.total) : "기록 없음"}</output>
          {notes && <small className="unknown">{notes}</small>}
        </div>
        {quotas.length > 0 && (
          <dl className="quotas" aria-label="결정 판매 한도">
            {quotas.map((quota) => (
              <div key={`${quota.account}:${quota.group}`} className={quota.count > SALE_LIMIT ? "full" : undefined}>
                <dt>{quotaName(quota, quotas)}</dt>
                <dd><b>{quota.count}</b> / {SALE_LIMIT}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      <div className="incomes">
        {heroes.map((hero) => {
          const { revenue = null, lines = [] } = settled[hero.id] ?? {};
          return (
            <details key={hero.id} open={hero.id === selected || undefined}>
              <summary>
                <Face job={hero.job} />
                <span className="who">
                  <strong>{hero.name}</strong>
                  <small>Lv.{hero.level} {hero.job}{lines.length > 0 && ` · ${lines.length}마리`}</small>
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
      <details className="basis">
        <summary>계산 기준</summary>
        <p>완료한 주간 보스로 추정하며 실제 판매 여부는 알 수 없습니다. 결정이 메이플ID당 {SALE_LIMIT}개를 넘으면 비싼 것부터 더합니다.</p>
        <p>{week === current ? `${priceDate} 가격표를 씁니다.` : "그 주에 기록한 가격을 씁니다."}</p>
      </details>
    </main>
  );
}
