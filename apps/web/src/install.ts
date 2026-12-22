import { useSyncExternalStore } from "react";

/** 크롬 계열이 앱으로 설치할 수 있을 때 보내는 이벤트. 표준 타입에는 없다 */
interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

let waiting: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const change = (next: InstallPrompt | null) => {
  waiting = next;
  for (const listener of listeners) listener();
};

/** 화면을 그리기 전에 불러야 이벤트를 놓치지 않는다. */
export function watchInstall(): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    change(event as InstallPrompt);
  });
  window.addEventListener("appinstalled", () => change(null));
}

/** 이미 주소창 없이 앱으로 열렸는지 */
export const isInstalled = (): boolean =>
  matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** 브라우저가 바로 설치해 줄 수 있으면 그 동작, 아니면 null */
export function useInstall(): (() => Promise<void>) | null {
  const prompt = useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => waiting);
  return prompt && (async () => {
    await prompt.prompt();
    change(null);
  });
}

/** 직접 추가하는 방법. 설치 버튼을 쓸 수 없는 브라우저에서 보여 준다 */
export function installGuide(agent: string): string {
  if (/iPhone|iPad/.test(agent)) return "사파리에서 열고 아래쪽 공유 버튼 → ‘홈 화면에 추가’를 누르세요.";
  if (/Android/.test(agent)) return "크롬이나 삼성 인터넷에서 열고 메뉴 → ‘홈 화면에 추가’를 누르세요. 네이버나 카카오톡 안에서는 추가할 수 없습니다.";
  return "크롬이나 엣지 주소창 오른쪽의 설치 아이콘을 누르세요.";
}
