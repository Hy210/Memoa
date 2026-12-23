import { noble, rankingDate, type GuildRanking, type Hero } from "@memoa/core";
import { useEffect, useState } from "react";
import { alertHero, canPush, changeAlert, loadGuild } from "../server/guild";
import { art, worldArt } from "../artwork";
import { Sprite } from "./marks";
import { GuildPicture } from "./GuildCards";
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


function FlagGauge({ value }: { value: number }) {
  return (
    <div className={value === 10000 ? "race-meter complete" : "race-meter"}
      role="progressbar" aria-label="플래그 레이스" aria-valuenow={value} aria-valuemax={10000}
      aria-valuetext={points(value) + " / 10,000점"}>
      <div className="race-charge" style={{ width: `calc(100% * ${value} / 10000)` }}>
        {value > 0 && <Sprite src={art("Gauge/light")} />}
      </div>
    </div>
  );
}

function Estimate({ guild }: { guild: GuildRanking }) {
  const [mission, setMission] = useState("");
  const result = noble(guild, /^\d+$/.test(mission) ? Number(mission) : null);
  const world = worldArt(guild.world);
  return <>
    <header className="guild-banner">
      <div className="guild-identity">
        {world && <Sprite src={world} />}
        <div><small>{guild.world}</small><h2>{guild.name}</h2></div>
      </div>
      <div className="noble-total">
        <Sprite src={art("Events/challenge")} />
        <div>다음 주 예상 노블레스<strong>{sp(result.total)}</strong></div>
      </div>
    </header>
    <div className="guild-values">
      <article>
        <GuildPicture content="flag" />
        <div><h3>플래그 레이스 <b>{sp(result.flag)}</b></h3>
          <div className="race-score">
            <strong>{points(guild.flag)}</strong>
            {guild.flag !== null && <span>/ 10,000점</span>}
            <Sprite src={art("Events/flag")} />
          </div>
          {result.flagProgress !== null && <FlagGauge value={result.flagProgress} />}
          <small>{result.remaining === null ? "랭킹 미확인" : result.remaining ?
            points(result.remaining) + " 남음 · " + result.finishes + "명 더 완주" : "10,000점 달성"}</small>
        </div>
      </article>
      <article>
        <GuildPicture content="culvert" />
        <div><h3>지하 수로 <b>{sp(result.culvert)}</b></h3>
          <strong>{points(guild.culvert)}</strong>
          <div className="water-rank">
            {guild.rank ? "월드 " + guild.rank.toLocaleString("ko-KR") + "위" : "순위 미확인"}
            {result.percentile !== null && <b>상위 {result.percentile.toFixed(2)}%</b>}
          </div>
          <small>{result.percentile !== null ? `랭킹 등록 ${guild.rankedGuilds?.toLocaleString("ko-KR")}개 길드 기준` : "상위 비율 미확인 · 점수와 순위만 반영"}</small>
        </div>
      </article>
      <article>
        <GuildPicture content="mission" />
        <div><h3>주간 미션 <b>{sp(result.weekly)}</b></h3>
          <strong>{mission ? points(Number(mission)) : "합계 미입력"}</strong>
          <label>길드 합계 <input type="number" min="0" inputMode="numeric" placeholder="점" value={mission} onChange={e => setMission(e.target.value)} /></label>
          <button className="mission-max" aria-pressed={mission === "200"} onClick={() => setMission(mission === "200" ? "" : "200")}>
            {mission === "200" ? "200점 가정 해제" : "200점 달성 가정"}
          </button>
        </div>
      </article>
    </div>
    <small className="guild-caption">{guild.date} 일별 랭킹 기준 · 미확인 점수는 제외합니다. 상위 비율은 월드별 랭킹 기준 추정치입니다. 미션 입력값은 저장되지 않아요.</small>
  </>;
}

function Scores({ hero, date, live }: { hero: Hero; date: string | null; live: boolean }) {
  const [guild, setGuild] = useState<GuildRanking | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!live || !date) return;
    let current = true;
    const timer = setTimeout(() => {
      setBusy(true);
      setError(false);
      void loadGuild(hero.id).then(value => { if (current) setGuild(value); })
        .catch(() => { if (current) setError(true); })
        .finally(() => { if (current) setBusy(false); });
    }, 150);
    return () => { current = false; clearTimeout(timer); };
  }, [hero.id, live, date, attempt]);
  if (!date) return <p>목요일 정산 후 첫 랭킹은 금요일 오전 9시 30분부터 조회할 수 있어요.</p>;
  const shown = live ? guild : { name: "아침숲", world: hero.world, date, flag: 8000, culvert: 54320, rank: 138, rankedGuilds: 2100 };
  return <>
    {live && <button className="small guild-reload" disabled={busy} title="조회 결과는 15분 간 유지됩니다" onClick={() => setAttempt(n => n + 1)}>
      {busy ? "조회 중…" : "새로고침"}
    </button>}
    {busy && !shown && <p role="status">길드 점수와 월드 수로 랭킹을 확인하고 있어요…</p>}
    {error && <p role="alert">랭킹을 불러오지 못했어요. 잠시 뒤 다시 조회해 주세요.</p>}
    {shown === null && <p>가입한 길드가 없어요. 다른 캐릭터를 선택해 주세요.</p>}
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
        if (id && heroes.some(h => h.id === id)) setChoice(id);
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
    <div className="guild-line guild-picker">
      <label htmlFor="guild-hero">기준 캐릭터{!live && " · 예시"}</label>
      <select id="guild-hero" aria-label="길드 기준 캐릭터" value={hero.id} onChange={e => setChoice(e.target.value)}>
        {heroes.map(h => <option key={h.id} value={h.id}>{h.name} · {h.world}</option>)}
      </select>
    </div>
    {live && !connected ? <p>넥슨 키를 연결하면 길드 점수를 조회할 수 있어요.</p> :
      <Scores key={hero.id + date} hero={hero} date={date} live={live} />}
    <div className="guild-line reminder">
      <div><b>수요일 플래그 알림</b>
        <small>오전 10시부터 플래그 10,000점 미만일 때 한 번 알려드려요.</small>
        {active && <small>알림 기준 · {heroes.find(h => h.id === active)?.name ?? "추적 중지"}</small>}
      </div>
      {enabled ? <button className="small" disabled={busy} aria-pressed={active === hero.id} onClick={toggle}>
        {active === hero.id ? "알림 끄기" : active ? "이 캐릭터로 변경" : "이 기기에서 켜기"}
      </button> : <small>{!live ? "실계정 연결 후 설정 가능" : !connected ? "연결 필요" : "웹 푸시 지원 브라우저 또는 홈 화면 앱에서 열어 주세요."}</small>}
    </div>
    {message && <p role="status">{message}</p>}
  </section>;
}
