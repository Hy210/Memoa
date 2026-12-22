import { useState } from "react";

const HIDDEN = "memoa.device-hint";

/** 기기를 등록하지 않고 들어왔을 때 한 줄로 알린다. 닫으면 이 브라우저에서는 다시 띄우지 않고 설정에서만 안내한다. */
export function DeviceHint({ onRegister }: { onRegister(): void }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDDEN) !== null);
  if (hidden) return null;
  return (
    <aside className="hint" aria-label="기기 등록 안내">
      <p>이 기기를 등록하지 않았습니다. 로그인은 30일 유지되고, 그 뒤에는 <b>넥슨 키를 다시 넣어야</b> 합니다.</p>
      <button type="button" className="small refresh" onClick={onRegister}>지문·PIN 등록</button>
      <button type="button" className="small" onClick={() => { localStorage.setItem(HIDDEN, "1"); setHidden(true); }}>괜찮아요</button>
    </aside>
  );
}
