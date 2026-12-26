import type { Person } from "@memoa/contracts";
import type { Hero, Notice } from "@memoa/core";
import { isSunday } from "@memoa/core";
import {
  defaultStarSettings,
  noEvent,
  shining,
  starEventOf,
  type Records,
  type StarEvent,
  type StarSettings,
} from "@memoa/core/assistant";
import { useEffect, useState } from "react";
import type { LoadLook } from "../../components/HeroLook";
import type { Provider } from "../../provider";
import { explain, isSignedOut } from "../../server/errors";

type Live = NonNullable<Provider["live"]>;

/** 답 카드가 쓰는 기록과 조회 함수. 예시와 모의 서버에는 조회 함수가 없다. */
export interface ToolSource extends Records {
  /** 첫 화면에서 받지 않은 지난 주차 */
  archive: readonly string[];
  loadWeek(week: string): Promise<boolean>;
  events: readonly Notice[];
  eventsAt: number | null;
  /** 이벤트 기록이 오래됐으면 갱신한다. 갱신하지 못하면 false */
  freshEvents(): Promise<boolean>;
  person?: Live["person"];
  sundayImage?: Live["sundayImage"];
  sundayBenefits?: Live["sundayBenefits"];
  /** 내 캐릭터의 실제 모습 */
  look?: LoadLook;
  /** 닉네임으로 찾은 사람의 실제 모습 */
  personLook?: LoadLook;
  /** 도우미에서 고른 캐릭터 */
  me?: Hero;
  onExpired(): void;
}

export type Loaded<T> = { state: "loading" } | { state: "done"; value: T } | { state: "failed"; message: string };

/** 같은 조회를 카드마다 되풀이하지 않는다. 실패는 남기지 않아 다시 시도할 수 있다. */
function keep<T>(minutes: number) {
  const kept = new Map<string, { at: number; value: Promise<T> }>();
  return (key: string, load: () => Promise<T>): Promise<T> => {
    const old = kept.get(key);
    if (old && Date.now() - old.at < minutes * 60_000) return old.value;
    const value = load();
    kept.set(key, { at: Date.now(), value });
    value.catch(() => kept.delete(key));
    return value;
  };
}

function useLoaded<T>(key: string | null, load: () => Promise<T>, onExpired: () => void): Loaded<T> {
  const [result, setResult] = useState<{ key: string; loaded: Loaded<T> }>();
  useEffect(() => {
    if (key === null) return;
    let current = true;
    load().then(
      (value) => current && setResult({ key, loaded: { state: "done", value } }),
      (error: unknown) => {
        if (!current) return;
        if (isSignedOut(error)) onExpired();
        else setResult({ key, loaded: { state: "failed", message: explain(error) } });
      },
    );
    return () => {
      current = false;
    };
    // 무엇을 조회하는지는 key가 정한다
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return result && result.key === key ? result.loaded : { state: "loading" };
}

const people = keep<Person>(5);
export type Who = { id: string } | { name: string };
type Need = Parameters<NonNullable<Live["person"]>>[1];
export const loadPerson = (person: NonNullable<Live["person"]>, who: Who, need: Need) =>
  people(JSON.stringify([who, need]), () => person(who, need));

/** 조회할 수 없는 화면이거나 누구인지 모르면 null */
export function usePerson(source: ToolSource, who: Who | null, need: Need): Loaded<Person> | null {
  const { person } = source;
  const ready = person && who;
  const loaded = useLoaded(
    ready ? JSON.stringify([who, need]) : null,
    () => loadPerson(person!, who!, need),
    source.onExpired,
  );
  return ready ? loaded : null;
}

const WIDTH = 640;
const HEIGHT = 800;
const STEP = 720;
const MOST = 8;

/** 긴 공지는 줄이면 글자를 놓치므로 조금씩 겹치게 나눈다. */
async function slice(url: string): Promise<string[]> {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.referrerPolicy = "no-referrer";
  image.src = url;
  await image.decode();
  const scale = WIDTH / image.naturalWidth;
  const total = Math.round(image.naturalHeight * scale);
  const count = Math.max(1, Math.ceil((total - HEIGHT) / STEP) + 1);
  if (count > MOST) throw new Error("공지가 너무 깁니다");
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  const context = canvas.getContext("2d")!;
  return Array.from({ length: count }, (_, index) => {
    const top = index * STEP;
    canvas.height = Math.min(HEIGHT, total - top);
    context.drawImage(image, 0, -top, WIDTH, total);
    return canvas.toDataURL("image/jpeg", 0.7).split(",")[1]!;
  });
}

const benefits = keep<string[] | null>(60);

/** 썬데이 공지의 혜택. 처음 한 번만 AI가 읽고 다음부터는 저장된 것을 쓴다. 읽지 못하면 null */
export function useBenefits(source: ToolSource, notice: Notice | null | undefined): Loaded<string[] | null> | null {
  const { sundayBenefits, sundayImage } = source;
  const ready = notice && sundayBenefits && sundayImage;
  const loaded = useLoaded(
    ready ? String(notice.id) : null,
    () =>
      benefits(String(notice!.id), async () => {
        const saved = await sundayBenefits!(notice!.id);
        if (saved) return saved;
        const url = await sundayImage!(notice!.id);
        const found = url && (await sundayBenefits!(notice!.id, await slice(url)));
        // 읽지 못한 결과는 기억하지 않는다
        if (!found) throw new Error("혜택을 읽지 못했습니다");
        return found;
      }),
    source.onExpired,
  );
  return ready ? loaded : null;
}

export const starEvents = {
  자동: "오늘 썬데이 자동",
  없음: "이벤트 없음",
  샤타: "샤이닝 스타포스",
  비용: "비용 30% 할인만",
  파괴: "파괴 30% 감소만",
} as const;
export interface Settings extends StarSettings {
  event: keyof typeof starEvents;
}
const SAVED = "memoa.starforce";

export function useSettings(): [Settings, (change: Partial<Settings>) => void] {
  const [settings, set] = useState<Settings>(() => {
    const base: Settings = { ...defaultStarSettings, event: "자동" };
    try {
      return { ...base, ...(JSON.parse(localStorage.getItem(SAVED) ?? "{}") as Partial<Settings>) };
    } catch {
      return base;
    }
  });
  return [
    settings,
    (change) => {
      const next = { ...settings, ...change };
      set(next);
      localStorage.setItem(SAVED, JSON.stringify(next));
    },
  ];
}

export interface AppliedEvent {
  event: StarEvent;
  /** 화면에 보여 줄 설명 */
  note: string;
  /** 오늘 혜택을 확인하는 중 */
  loading: boolean;
}

interface Today {
  state: "off" | "checking" | "none" | "reading" | "unknown" | "ready";
  benefits: readonly string[];
}
const waiting = (state: Today["state"]): Today => ({ state, benefits: [] });

/** 지금 진행 중인 썬데이 메이플의 혜택. on이 아니면 확인하지 않는다 */
function useToday(source: ToolSource, on: boolean): Today {
  const { events, now } = source;
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (!on || checked) return;
    let current = true;
    void source.freshEvents().then(() => current && setChecked(true));
    return () => {
      current = false;
    };
  }, [on, checked, source]);
  const sunday = on ? events.find((notice) => isSunday(notice) && notice.start <= now && now < notice.end) : undefined;
  const loaded = useBenefits(source, sunday);
  if (!on) return waiting("off");
  if (!checked) return waiting("checking");
  if (!sunday) return waiting("none");
  if (loaded?.state === "loading") return waiting("reading");
  if (loaded?.state !== "done" || !loaded.value) return waiting("unknown");
  return { state: "ready", benefits: loaded.value };
}

/** 오늘이 미라클 타임인지. 등업을 계산할 때만 확인한다 */
export function useMiracle(source: ToolSource, on: boolean): boolean {
  const today = useToday(source, on);
  return today.benefits.some((line) => /미라클\s*타임/.test(line));
}

/** 설정에서 고른 이벤트. 자동이면 지금 진행 중인 썬데이 공지의 혜택을 쓴다. */
export function useStarEvent(source: ToolSource, mode: Settings["event"]): AppliedEvent {
  const today = useToday(source, mode === "자동");
  const plain = (note: string, loading = false): AppliedEvent => ({ event: noEvent, note, loading });
  if (mode === "샤타") return { event: shining, note: "샤이닝 스타포스 기준", loading: false };
  if (mode === "비용") return { event: { ...noEvent, cost: true }, note: "강화 비용 30% 할인 기준", loading: false };
  if (mode === "파괴") return { event: { ...noEvent, destroy: true }, note: "파괴 확률 30% 감소 기준", loading: false };
  if (today.state === "off") return plain("이벤트 없이 계산");
  if (today.state === "checking") return plain("오늘 이벤트를 확인하고 있어요.", true);
  if (today.state === "none") return plain("오늘은 썬데이 메이플이 없어요.");
  if (today.state === "reading") return plain("오늘 썬데이 혜택을 읽고 있어요.", true);
  if (today.state === "unknown")
    return plain("오늘 썬데이 혜택을 읽지 못해 이벤트 없이 계산했어요. 혜택을 직접 골라 주세요.");
  const event = starEventOf(today.benefits);
  const names = [
    event.cost && "비용 30% 할인",
    event.destroy && "21성 이하 파괴 30% 감소",
    event.restore && "복구 메소 20% 할인",
    event.double && "10성 이하 1+1",
  ].filter(Boolean);
  return {
    event,
    note: names.length ? `오늘 썬데이 적용: ${names.join(", ")}` : "오늘 썬데이에는 스타포스 혜택이 없어요.",
    loading: false,
  };
}
