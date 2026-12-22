import type { Dashboard, Device, DeviceCode } from "@memoa/contracts";
import { formatKst } from "@memoa/core";
import { useEffect, useRef, useState } from "react";
import { ProviderError } from "../provider";
import { createDeviceCode, disconnectNexon, explain, loadDevices, removeDevice } from "../server/auth";
import { ConnectForm } from "./ConnectForm";

interface Props {
  source: Dashboard["source"];
  connected: boolean;
  /** 넥슨 연결이 바뀐 뒤의 기록 */
  onChanged(dashboard: Dashboard): void;
  onClose(): void;
  onSignOut(): void;
  /** 세션이 끝났을 때 */
  onExpired(): void;
}

export function Settings({ source, connected, onChanged, onClose, onSignOut, onExpired }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [issued, setIssued] = useState<DeviceCode | null>(null);
  /** 한 번 더 눌러야 실행하는 버튼. 기기 ID이거나 key, records */
  const [confirming, setConfirming] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await work();
    } catch (error) {
      if (error instanceof ProviderError && error.code === "unauthorized") return onExpired();
      setMessage(explain(error));
    }
    setBusy(false);
  }

  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    element?.showModal();
    void attempt(async () => setDevices(await loadDevices()));
    return () => {
      element?.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  function remove(device: Device) {
    if (confirming !== device.id) return setConfirming(device.id);
    void attempt(async () => {
      await removeDevice(device.id);
      if (device.current) return onExpired();
      setConfirming(null);
      setDevices(await loadDevices());
    });
  }

  function disconnect(target: "key" | "records") {
    if (confirming !== target) return setConfirming(target);
    void attempt(async () => {
      const dashboard = await disconnectNexon(target === "records");
      setConfirming(null);
      onChanged(dashboard);
    });
  }

  return (
    <dialog ref={dialog} className="manager settings" aria-labelledby="settings-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header>
        <h2 id="settings-title">설정</h2>
        <output className="unknown">{message}</output>
        <button type="button" className="plain" onClick={onClose}>닫기</button>
      </header>
      <section>
        <h3>넥슨 연결</h3>
        {source === "mock" ? <p>모의 계정은 가짜 넥슨 응답을 씁니다.</p>
          : source === null ? <p>연결한 계정이 없습니다.</p>
          : <p>{connected ? "키를 암호화해 보관하고 있습니다." : "키가 없어 새로 조회할 수 없습니다. 이전 기록은 남아 있습니다."}</p>}
        {source === "nexon" && (
          <div className="actions">
            <button type="button" className="small" onClick={() => setEditing(!editing)}>{connected ? "키 바꾸기" : "키 연결"}</button>
            {connected && <button type="button" className="small" disabled={busy} onClick={() => disconnect("key")}>{confirming === "key" ? "정말 키 지우기" : "키만 지우기"}</button>}
            <button type="button" className="small" disabled={busy} onClick={() => disconnect("records")}>
              {confirming === "records" ? "되돌릴 수 없습니다. 모두 지우기" : "키와 기록 모두 지우기"}
            </button>
          </div>
        )}
        {source === "nexon" && editing && <ConnectForm onExpired={onExpired} onConnected={(dashboard) => { setEditing(false); onChanged(dashboard); }} />}
      </section>
      <h3>등록한 기기</h3>
      <ul>
        {devices?.map((device) => (
          <li key={device.id}>
            <div>
              <strong>{device.name}</strong>{device.current && <small className="here">지금 이 기기</small>}
              <small>마지막 로그인 {formatKst(device.usedAt)} · 등록 {formatKst(device.createdAt)}</small>
            </div>
            {devices.length > 1 && (
              <button type="button" className="small" disabled={busy} onClick={() => remove(device)}>
                {confirming === device.id ? "정말 삭제" : "삭제"}
              </button>
            )}
          </li>
        ))}
        {devices?.length === 0 && <li>모의 계정에는 기기를 등록할 수 없습니다.</li>}
      </ul>
      {issued && (
        <p className="code">
          새 기기에서 메모아를 열고 이 코드를 입력하세요.
          <strong>{issued.code}</strong>
          <small>{formatKst(issued.expiresAt)}까지 한 번만 쓸 수 있습니다.</small>
        </p>
      )}
      <footer>
        <button type="button" className="plain" onClick={onSignOut}>나가기</button>
        <button type="button" className="primary" disabled={busy || !devices?.length} onClick={() => attempt(async () => setIssued(await createDeviceCode()))}>
          {issued ? "코드 다시 만들기" : "기기 추가"}
        </button>
      </footer>
    </dialog>
  );
}
