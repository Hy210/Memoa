import { noble, rankingDate, type GuildRanking, type Hero } from "@memoa/core";
import { useEffect, useState } from "react";
import { alertHero, canPush, changeAlert, loadGuild } from "../server/guild";
import "../styles/guild-summary.css";

type Props = {
  heroes: Hero[];
  selected: string | undefined;
  now: number;
  connected: boolean;
  live: boolean;
};

const points = (value: number | null) => value === null ? "미확인" : value.toLocaleString("ko-KR") + "점";
const sp = (value: number | null) => value === null ? "—" : value + " SP";

function Estimate({ guild }: { guild: GuildRanking }) {
  const [mission, setMission] = useState("");
  const [top, setTop] = useState("");
  const result = noble(guild, /^\d+$/.test(mission) ? Number(mission) : null, +top > 0 && +top <= 100 ? +top : null);
  return <>
    <div className="guild-line">
      <h2>{guild.world} · {guild.name}</h2>
      <small>{guild.date} 일별 랭킹 · 실시간 점수와 다를 수 있어요</small>
    </div>
    <div className="guild-values">
      <div>플래그 레이스<strong>{points(guild.flag)}</strong>
        <small>{sp(result.flag)}{result.remaining !== null && (result.remaining ? " · " + points(result.remaining) + " 남음" : " · 목표 달성")}</small>
      </div>
      <div>지하 수로<strong>{points(guild.culvert)}</strong>
        <small>{sp(result.culvert)}{guild.rank && " · " + guild.rank.toLocaleString("ko-KR") + "위"}</small>
      </div>
      <div>주간 미션<strong>{sp(result.weekly)}</strong><small>20점당 1 SP · 최대 10</small></div>
      <div>다음 주 노블레스<strong>{sp(result.total)}</strong><small>현재 점수 기준 최소 예상치</small></div>
    </div>
    <details>
      <summary>미션 점수와 수로 상위 비율 반영하기</summary>
      <div className="guild-line">
        <label>길드 주간 미션 합계 <input type="number" min="0" inputMode="numeric" placeholder="점" value={mission} onChange={e => setMission(e.target.value)} /></label>
        <label>수로 상위 <input type="number" min="0.01" max="100" step="any" inputMode="decimal" placeholder="%" value={top} onChange={e => setTop(e.target.value)} /></label>
      </div>
      <small>입력값은 저장되지 않아요. 미입력 시 미션은 제외하고 수로는 점수와 순위만 반영합니다.</small>
    </details>
  </>;
}

function Scores({ hero, date, live }: { hero: Hero; date: string | null; live: boolean }) {
  const [guild, setGuild] = useState<GuildRanking | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function fetchScores() {
    setBusy(true);
    setError(false);
    try { setGuild(await loadGuild(hero.id)); }
    catch { setError(true); }
    finally { setBusy(false); }
  }
  if (!date) return <p>목요일 정산 후 첫 랭킹은 금요일 오전 9시 30분부터 조회할 수 있어요.</p>;
  const shown = live ? guild : { name: "아침숲", world: hero.world, date, flag: 8000, culvert: 54320, rank: 138 };
  return <>
    {live && <div className="guild-line"><button className="primary" disabled={busy} onClick={fetchScores}>{busy ? "조회 중…" : "길드 점수 조회"}</button>
      <small>{date} 기준 · 조회 결과는 15분간 유지돼요.</small>
    </div>}
    {shown && (shown.flag === null || shown.culvert === null) && <small>랭킹에 없거나 조회하지 못한 점수는 합계에서 제외합니다.</small>}
    {error && <p role="alert">랭킹을 불러오지 못했어요. 잠시 뒤 다시 조회해 주세요.</p>}
    {shown === null && <p>가입한 길드가 없어요.</p>}
    {shown && <Estimate key={shown.world + shown.name} guild={shown} />}
  </>;
}

export function GuildSummary({ heroes, selected, now, connected, live }: Props) {
  const [choice, setChoice] = useState(selected);
  const hero = heroes.find(h => h.id === choice) ?? heroes[0]!;
  const date = rankingDate(now);
  const [active, setActive] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const enabled = live && connected && canPush();
  const [busy, setBusy] = useState(enabled);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void alertHero().then(id => {
      if (current) {
        setActive(id);
        if (id) setChoice(id);
      }
    }).catch(() => { if (current) setMessage("알림 설정을 확인하지 못했어요."); })
      .finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [enabled]);

  async function toggle() {
    setBusy(true);
    setMessage("");
    const next = active === hero.id ? null : hero.id;
    try {
      await changeAlert(next);
      setActive(next);
    } catch {
      setMessage(Notification.permission === "denied" ? "기기와 브라우저 설정에서 메모아 알림을 허용해 주세요." : "알림 설정에 실패했어요. 권한과 연결을 확인해 주세요.");
    } finally { setBusy(false); }
  }

  return <section className="guild-summary">
    <div className="guild-line">
      <h2>소속 길드{!live && " · 예시"}</h2>
      <select aria-label="길드 기준 캐릭터" value={hero.id} onChange={e => setChoice(e.target.value)}>
        {heroes.map(h => <option key={h.id} value={h.id}>{h.name} · {h.world}</option>)}
      </select>
    </div>
    {live && !connected ? <p>넥슨 키를 연결하면 길드 점수를 조회할 수 있어요.</p> :
      <Scores key={hero.id + date} hero={hero} date={date} live={live} />}
    <div className="guild-line reminder">
      <div>수요일 플래그 알림
        <small>오전 10시부터 당일 랭킹이 10,000점 미만이면 기기당 한 번 알려드려요.</small>
        {active && <small>알림 기준 · {heroes.find(h => h.id === active)?.name ?? "추적 중지"}</small>}
      </div>
      {enabled ? <button className="small" disabled={busy} onClick={toggle}>
        {active === hero.id ? "알림 끄기" : active ? "이 캐릭터로 변경" : "이 기기에서 켜기"}
      </button> : <small>{!live ? "실계정 연결 후 설정 가능" : !connected ? "연결 필요" : "웹 푸시 지원 브라우저 또는 홈 화면 앱에서 열어 주세요."}</small>}
    </div>
    {message && <p role="status">{message}</p>}
  </section>;
}
