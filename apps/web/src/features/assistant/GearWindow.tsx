import type { GearItem, Hero } from "@memoa/core";
import { art } from "../../artwork";
import { HeroLook, type LoadLook } from "../../components/HeroLook";
import { Face } from "../../components/marks";

/** 게임 장비창의 자리. 넥슨 응답의 slot 이름과 [줄, 칸] */
const places: Record<string, [row: number, column: number]> = {
  반지4: [1, 1],
  얼굴장식: [1, 2],
  모자: [1, 6],
  망토: [1, 7],
  반지3: [2, 1],
  눈장식: [2, 2],
  상의: [2, 6],
  장갑: [2, 7],
  반지2: [3, 1],
  귀고리: [3, 2],
  하의: [3, 6],
  신발: [3, 7],
  반지1: [4, 1],
  펜던트2: [4, 2],
  어깨장식: [4, 6],
  훈장: [4, 7],
  벨트: [5, 1],
  펜던트: [5, 2],
  무기: [5, 3],
  보조무기: [5, 4],
  엠블렘: [5, 5],
  "기계 심장": [5, 6],
  뱃지: [5, 7],
  "포켓 아이템": [6, 1],
};
const grades: Record<string, string> = { 레전드리: "legendary", 유니크: "unique", 에픽: "epic", 레어: "rare" };
const SCALE = matchMedia("(max-width: 719px)").matches ? 1 : 2;

interface Props {
  gear: readonly GearItem[];
  owner: string;
  /** 내 캐릭터면 실제 모습을 가운데에 보여 준다 */
  hero?: Hero;
  /** 다른 사람이면 직업 그림을 쓴다 */
  job?: string;
  look?: LoadLook;
  /** 고른 자리 */
  slot?: string;
  /** 고를 수 없는 이유. 없으면 고를 수 있다 */
  block(item: GearItem): string | null;
  onPick(item: GearItem): void;
}

/** 게임 장비창처럼 착용 장비를 늘어놓고 눌러서 고르게 한다. */
export function GearWindow({ gear, owner, hero, job, look, slot, block, onPick }: Props) {
  return (
    <div className="gear-window" role="group" aria-label={`${owner} 착용 장비`}>
      <div className="gear-hero" aria-hidden="true" style={{ backgroundImage: `url(${art("town")})` }}>
        {hero ? (
          <HeroLook id={hero.id} load={look} scale={SCALE}>
            <Face job={hero.job} />
          </HeroLook>
        ) : (
          job && <Face job={job} />
        )}
        <small>{owner}</small>
      </div>
      {Object.entries(places).map(([name, [gridRow, gridColumn]]) => {
        const item = gear.find((x) => x.slot === name);
        const reason = item && block(item);
        return item ? (
          <button
            key={name}
            type="button"
            style={{ gridRow, gridColumn }}
            className={`gear-slot ${grades[item.potential?.grade ?? ""] ?? ""}`}
            aria-label={`${name} ${item.name}${item.star ? ` ${item.star}성` : ""}`}
            title={[item.name, item.star && `★${item.star}`, reason].filter(Boolean).join(" · ")}
            aria-pressed={slot === name}
            disabled={!!reason}
            onClick={() => onPick(item)}
          >
            {item.icon ? (
              <img src={item.icon} alt="" loading="lazy" referrerPolicy="no-referrer" />
            ) : (
              <span>{name}</span>
            )}
            {item.star > 0 && <b>★{item.star}</b>}
          </button>
        ) : (
          <span key={name} className="gear-slot empty" style={{ gridRow, gridColumn }} aria-hidden="true">
            {name.replace(" 아이템", "")}
          </span>
        );
      })}
    </div>
  );
}
