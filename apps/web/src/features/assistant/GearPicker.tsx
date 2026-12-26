import type { Person } from "@memoa/contracts";
import type { GearItem } from "@memoa/core";
import { items, level, partOf, type Equipment } from "@memoa/core/assistant";
import { useState } from "react";
import { boxArt, itemArt } from "../../artwork";
import { Sprite } from "../../components/marks";
import { GearWindow } from "./GearWindow";
import type { Loaded, ToolSource } from "./tools";

const of =
  (...ids: number[]) =>
  (item: Equipment) =>
    !item.set && ids.includes(partOf(item));
const shelves = [
  { name: "무기·보조·엠블렘", has: of(1, 2, 3) },
  { name: "모자", has: of(6) },
  { name: "상의·하의", has: of(7, 8, 9) },
  { name: "어깨장식", has: of(14) },
  { name: "장갑", has: of(11) },
  { name: "신발", has: of(10) },
  { name: "망토", has: of(12) },
  { name: "칠흑", has: (item: Equipment) => item.set === "칠흑" },
  { name: "여명", has: (item: Equipment) => item.set === "여명" },
  { name: "그 외 장신구", has: of(13, 15, 16, 17, 18, 19, 20) },
].map(({ name, has }) => ({
  name,
  half: ["어깨장식", "장갑", "신발", "망토"].includes(name),
  items: items.filter(has).sort((a, b) => level(b) - level(a)),
}));

interface Props {
  source: ToolSource;
  /** 착용 장비 조회 결과. 조회할 수 없는 화면이면 null */
  loaded: Loaded<Person> | null;
  /** 내 캐릭터가 아니면 닉네임 */
  name?: string;
  heroId?: string;
  /** 끼지 않은 장비를 고친다면 그 칸부터 연다 */
  startOther: boolean;
  /** 고른 착용 장비의 자리 */
  slot?: string;
  /** 고른 목록 장비의 이름 */
  picked?: string;
  /** 부위와 레벨로 고르는 중이면 그 부위와 레벨 */
  custom: { on: boolean; part: number; level: number };
  /** 직업군별 그림 */
  line?: number;
  has(item: Equipment): boolean;
  block(item: GearItem): string | null;
  onWorn(item: GearItem): void;
  onItem(item: Equipment): void;
  onCustom(): void;
}

/** 착용 장비나 다른 장비를 고르는 칸. 잠재능력과 스타포스 창이 함께 쓴다. */
export function GearPicker({
  source,
  loaded,
  name,
  heroId,
  startOther,
  slot,
  picked,
  custom,
  line,
  has,
  block,
  onWorn,
  onItem,
  onCustom,
}: Props) {
  const [chosen, setOther] = useState<boolean>();
  // 착용 장비를 조회하지 못하면 고를 수 있는 쪽을 먼저 보여 준다
  const other = chosen ?? (startOther || loaded?.state === "failed");
  const hero = name ? undefined : source.heroes.find(({ id }) => id === heroId);
  const showWorn = loaded !== null && !other;
  return (
    <section className="shelves" aria-label="장비">
      {loaded !== null && (
        <div className="sides" role="group" aria-label="장비 종류">
          <button type="button" aria-pressed={!other} onClick={() => setOther(false)}>
            착용 중인 장비
          </button>
          <button type="button" aria-pressed={other} onClick={() => setOther(true)}>
            다른 장비
          </button>
        </div>
      )}
      {showWorn && loaded.state === "loading" && <p role="status">착용 장비를 확인하고 있어요.</p>}
      {loaded?.state === "failed" && <p className="record-gap">착용 장비를 조회하지 못했어요. {loaded.message}</p>}
      {showWorn && loaded.state === "done" && (
        <GearWindow
          gear={loaded.value.gear ?? []}
          owner={name ?? hero?.name ?? loaded.value.profile.name}
          source={source}
          id={hero?.id}
          name={name}
          job={loaded.value.profile.job}
          slot={slot}
          block={block}
          onPick={(item) => onWorn(item)}
        />
      )}
      {!showWorn && (
        <>
          {shelves.map((shelf) => {
            const list = shelf.items.filter(has);
            return (
              list.length > 0 && (
                <div
                  key={shelf.name}
                  role="group"
                  aria-label={shelf.name}
                  className={shelf.half ? "shelf half" : "shelf"}
                >
                  <h3>{shelf.name}</h3>
                  <div>
                    {list.map((item) => (
                      <button
                        key={item.name}
                        type="button"
                        aria-label={item.name}
                        title={item.name}
                        aria-pressed={!slot && !custom.on && picked === item.name}
                        onClick={() => onItem(item)}
                      >
                        <span className="item-icon">
                          <Sprite src={itemArt(item, line)} />
                        </span>
                        {item.short}
                      </button>
                    ))}
                  </div>
                </div>
              )
            );
          })}
          <div className="shelf" role="group" aria-label="목록에 없는 장비">
            <h3>목록에 없는 장비</h3>
            <div>
              <button type="button" className="wide" aria-pressed={!slot && custom.on} onClick={onCustom}>
                <span className="item-icon">
                  <Sprite src={boxArt(custom.part, custom.level)} />
                </span>
                부위와 레벨로 고르기
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
