import { useState, type ReactNode } from "react";
import { installGuide, isInstalled, useInstall } from "../install";

interface HintProps {
  /** 닫은 것을 이 브라우저에 기억할 이름 */
  name: string;
  label: string;
  children: ReactNode;
}

/** 한 줄 안내. 닫으면 이 브라우저에서는 다시 띄우지 않고 설정에서만 안내한다. */
function Hint({ name, label, children }: HintProps) {
  const [hidden, setHidden] = useState(() => localStorage.getItem(name) !== null);
  if (hidden) return null;
  return (
    <aside className="hint" aria-label={label}>
      {children}
      <button type="button" className="small" onClick={() => { localStorage.setItem(name, "1"); setHidden(true); }}>괜찮아요</button>
    </aside>
  );
}

/** 휴대폰 브라우저로 열었을 때 */
export function InstallHint() {
  const install = useInstall();
  if (isInstalled() || !/Android|iPhone|iPad/.test(navigator.userAgent)) return null;
  return (
    <Hint name="memoa.install-hint" label="앱으로 추가 안내">
      <p><b>홈 화면에 추가</b>하면 주소창 없이 앱처럼 열립니다.{!install && ` ${installGuide(navigator.userAgent)}`}</p>
      {install && <button type="button" className="small refresh" onClick={() => void install()}>앱으로 추가</button>}
    </Hint>
  );
}
