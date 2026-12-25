import { useSyncExternalStore } from "react";

export const ROUTES = [
  { path: "home", label: "캐릭터 현황", icon: "Events/character" },
  { path: "board", label: "보스 통합", icon: "Events/arena" },
  { path: "guild", label: "길드", icon: "Events/guild" },
  { path: "income", label: "결정 수익", icon: "meso" },
  { path: "assistant", label: "도우미", icon: "Events/item" },
] as const;
export type Route = (typeof ROUTES)[number]["path"];

const read = (): Route => ROUTES.find(({ path }) => location.hash === `#/${path}`)?.path ?? "home";

function subscribe(notify: () => void) {
  addEventListener("hashchange", notify);
  return () => removeEventListener("hashchange", notify);
}

/** 정적 호스팅에서도 새로고침과 뒤로 가기가 되도록 주소의 # 뒤를 쓴다. */
export const useRoute = (): Route => useSyncExternalStore(subscribe, read);

export function go(route: Route) {
  location.hash = `#/${route}`;
}
