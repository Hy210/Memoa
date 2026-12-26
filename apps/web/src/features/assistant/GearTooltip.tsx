import { formatKst, type GearItem, type GearStat, type Potential } from "@memoa/core";
import { gearBlock, maxStars } from "@memoa/core/assistant";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { art } from "../../artwork";
import { Sprite } from "../../components/marks";
import { useModal } from "../../dialog";

const grades: Record<string, string> = { 레어: "rare", 에픽: "epic", 유니크: "unique", 레전드리: "legendary" };
const url = (key: string) => `url(${art("Tooltip/" + key)})`;

/** 별은 다섯 개씩 묶고 한 줄에 열다섯 개까지 둔다. */
function Stars({ item }: { item: GearItem }) {
  // 더 올릴 수 없는 장비는 빈 별을 보여 주지 않는다
  const size = gearBlock(item) ? item.star : Math.max(item.star, maxStars(item.level));
  if (!size) return null;
  const full = item.scroll ? "star-blue" : "star-star";
  return (
    <div className="tip-stars" role="img" aria-label={`스타포스 ${item.star}성`}>
      {Array.from({ length: Math.ceil(size / 5) }, (_, group) => (
        <span key={group}>
          {Array.from({ length: Math.min(5, size - group * 5) }, (_, index) => (
            <Sprite key={index} src={art("Tooltip/" + (group * 5 + index < item.star ? full : "star-empty"))} />
          ))}
        </span>
      ))}
    </div>
  );
}

function Stat({ stat }: { stat: GearStat }) {
  const unit = stat.percent ? "%" : "";
  const parts = [
    ["added", stat.added],
    ["scroll", stat.scroll],
    ["star", stat.star],
  ] as const;
  return (
    <div>
      <dt>{stat.name}</dt>
      <dd>
        <b>
          +{stat.total.toLocaleString("ko-KR")}
          {unit}
        </b>
        {parts.some(([, value]) => value !== 0) && (
          <small>
            {" "}
            ({stat.base}
            {unit}
            {parts
              .filter(([, value]) => value !== 0)
              .map(([kind, value]) => (
                <span key={kind} className={kind}>
                  {" "}
                  {value > 0 && "+"}
                  {value}
                  {unit}
                </span>
              ))}
            )
          </small>
        )}
      </dd>
    </div>
  );
}

/** 넥슨이 줄마다의 등급은 주지 않아 전체 등급으로 표시한다. */
function Options({ title, value }: { title: string; value: Potential | null }) {
  const grade = value && grades[value.grade];
  if (!value || !grade) return null;
  return (
    <section className={grade}>
      <h4>
        <Sprite src={art(`Tooltip/title-${grade}`)} /> {title} : {value.grade}
      </h4>
      {value.lines.map((line, index) => (
        <p key={index}>
          <Sprite src={art(`Tooltip/detail-${grade}`)} /> {line}
        </p>
      ))}
    </section>
  );
}

const images = {
  "--top": url("top"),
  "--mid": url("mid"),
  "--btm": url("btm"),
  "--line": url("line"),
  "--category": url("category-c"),
} as CSSProperties;

/** 게임 툴팁 모양의 장비 옵션. 그림은 모두 게임 리소스다 */
export function GearDetail({ item }: { item: GearItem }) {
  const facts = [
    item.level > 0 && ["요구 레벨", `Lv. ${item.level}`],
    (item.upgraded > 0 || item.upgradable > 0) && [
      "주문서",
      `강화 ${item.upgraded}회 · 남은 횟수 ${item.upgradable}회`,
    ],
    item.exceptional > 0 && ["익셉셔널", `${item.exceptional}회 강화`],
    item.ring > 0 && ["특수 스킬", `${item.ring}레벨`],
    item.cuts !== null && ["가위 사용", `${item.cuts}회 남음`],
    item.expires && [
      "유효 기간",
      Number.isNaN(Date.parse(item.expires)) ? item.expires : `${formatKst(Date.parse(item.expires))}까지`,
    ],
  ].filter((fact): fact is [string, string] => !!fact);
  return (
    <div className="gear-detail" style={images}>
      <Stars item={item} />
      <h3>{item.name}</h3>
      <div className="tip-head">
        <span className="tip-icon" style={{ backgroundImage: url("icon") }}>
          {item.icon && <img src={item.icon} alt="" referrerPolicy="no-referrer" />}
        </span>
        <div>
          <span className="tip-category">
            <Sprite src={art("Tooltip/category-w")} />
            <span>{item.kind || item.slot}</span>
            <Sprite src={art("Tooltip/category-e")} />
          </span>
          <Sprite src={art("Tooltip/equipped")} alt="현재 장착 중인 장비" />
        </div>
      </div>
      {(item.stats.length > 0 || facts.length > 0) && (
        <section>
          <dl>
            {item.stats.map((stat) => (
              <Stat key={stat.name + stat.percent} stat={stat} />
            ))}
            {facts.map(([name, value]) => (
              <div key={name} className="fact">
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <Options title="잠재능력" value={item.potential} />
      <Options title="에디셔널 잠재능력" value={item.additional} />
      {item.soul && (
        <section>
          <h4>{item.soul.name}</h4>
          <p>{item.soul.option}</p>
        </section>
      )}
    </div>
  );
}

const GAP = 10;

interface Props {
  item: GearItem;
  /** 누른 장비의 위치. 넓은 화면에서는 그 옆에 띄운다 */
  at?: DOMRect;
  onClose(): void;
  /** 툴팁 아래의 버튼 */
  children?: ReactNode;
}

/** 눌러서 여는 장비 툴팁. 바깥을 누르거나 Esc를 누르면 닫힌다. */
export function GearTooltip({ item, at, onClose, children }: Props) {
  const dialog = useModal();
  const [place, setPlace] = useState<CSSProperties>();
  // useModal이 창을 연 다음에 크기를 잰다
  useEffect(() => {
    const element = dialog.current;
    // 창을 열면 아래쪽 버튼에 초점이 가서 긴 툴팁이 내려가 있다
    element?.scrollTo(0, 0);
    if (!element || !at || innerWidth < 720) return;
    // 그림을 받으면 높이가 늘어나므로 크기가 바뀔 때마다 화면 안으로 옮긴다
    const observer = new ResizeObserver(() => {
      const { offsetWidth: width, offsetHeight: height } = element;
      const right = at.right + GAP;
      const left = right + width + GAP <= innerWidth ? right : Math.max(GAP, at.left - GAP - width);
      setPlace({ margin: 0, left, top: Math.max(GAP, Math.min(at.top, innerHeight - height - GAP)) });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [dialog, at]);
  return (
    <dialog
      ref={dialog}
      className="gear-tooltip"
      style={place}
      aria-label={`${item.name} 옵션`}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <GearDetail item={item} />
      <div className="tip-actions">
        {children}
        <button type="button" onClick={onClose}>
          닫기
        </button>
      </div>
    </dialog>
  );
}
