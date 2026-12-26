import type { GearItem } from "@memoa/core";
import {
  estimateStars,
  gearBlock,
  items,
  level,
  maxStars,
  namedEquipment,
  partOf,
  restoreAdvice,
  starBlock,
  wornItems,
  type StarPlan,
  type StarQuery,
} from "@memoa/core/assistant";
import { useMemo } from "react";
import { usePerson, useStarEvent, type Settings, type ToolSource } from "./tools";

const goals = [12, 15, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30];
/** 목록 장비 가운데 스타포스를 올릴 수 있는 것 */
export const listed = items.filter((item) => ![2, 3].includes(partOf(item)) && !starBlock(item.name));

export interface Target {
  key: string;
  name: string;
  level: number;
  star: number;
  worn?: GearItem;
}
export const fromGear = (worn: GearItem): Target => ({
  key: "@" + worn.slot,
  name: worn.name,
  level: worn.level,
  star: worn.star,
  worn,
});

/** 질문의 장비를 착용 장비에서 먼저 찾고, 없으면 목록과 부위로 찾는다. */
function findTarget(said: string | undefined, gear: readonly GearItem[]): Target | null {
  if (said?.startsWith("@")) {
    const worn = gear.find(({ slot }) => slot === said.slice(1));
    return worn ? fromGear(worn) : null;
  }
  const text = said?.replace(/^#/, "");
  if (!text) return null;
  const worn = said!.startsWith("#") ? [] : wornItems(gear, text);
  // 반지처럼 여러 개면 아직 덜 올린 것부터 보여 준다
  const [best] = worn.filter((item) => !gearBlock(item)).sort((a, b) => a.star - b.star);
  if (best ?? worn[0]) return fromGear((best ?? worn[0])!);
  const item = namedEquipment(text);
  return item && { key: "#" + item.name, name: item.name, level: level(item), star: 0 };
}

/** 질문이나 창에서 고른 조건으로 스타포스를 계산한다. 답 카드와 강화 창이 함께 쓴다. */
export function useStars(query: StarQuery, source: ToolSource, settings: Settings) {
  const mine = query.name ? undefined : (source.heroes.find(({ id }) => id === query.hero) ?? source.me);
  const loaded = usePerson(source, query.name ? { name: query.name } : mine ? { id: mine.id } : null, "gear");
  const gear = loaded?.state === "done" ? (loaded.value.gear ?? []) : [];
  const { event, note, loading } = useStarEvent(source, settings.event);
  const target = findTarget(query.item, gear);
  const top = target ? maxStars(target.level) : 0;
  const from = Math.min(query.from ?? target?.star ?? 0, Math.max(0, top - 1));
  const to = Math.min(
    query.to && query.to > from ? query.to : (goals.find((x) => x > from && x >= 17) ?? from + 1),
    top,
  );
  const block = target && (target.worn ? gearBlock(target.worn) : starBlock(target.name));
  const plan: StarPlan | null =
    target && !block && from < to
      ? { name: target.name, level: target.level, from, to, spare: query.spare, budget: query.budget }
      : null;
  const key = JSON.stringify([plan, settings, event]);
  // 모의 강화가 들어 있어 조건이 바뀔 때만 다시 계산한다
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const result = useMemo(() => plan && estimateStars(plan, settings, event), [key]);
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const advice = useMemo(() => (plan ? restoreAdvice(plan, settings, event) : []), [key]);
  const owner = query.name ?? mine?.name ?? "";
  return { owner, loaded, gear, target, top, from, to, block, result, advice, note, loading };
}
