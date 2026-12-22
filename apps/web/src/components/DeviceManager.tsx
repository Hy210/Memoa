import type { Device, DeviceCode } from "@memoa/contracts";
import { formatKst } from "@memoa/core";
import { useEffect, useRef, useState } from "react";
import { ProviderError } from "../provider";
import { createDeviceCode, explain, loadDevices, removeDevice } from "../server/auth";

interface Props {
  onClose(): void;
  onSignOut(): void;
  /** 세션이 끝났을 때 */
  onExpired(): void;
}

export function DeviceManager({ onClose, onSignOut, onExpired }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [issued, setIssued] = useState<DeviceCode | null>(null);
  /** 한 번 더 눌러야 지우는 기기 */
  const [confirming, setConfirming] = useState<string | null>(null);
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

  return (
    <dialog ref={dialog} className="manager devices" aria-labelledby="devices-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header>
        <h2 id="devices-title">등록한 기기</h2>
        <output className="unknown">{message}</output>
        <button type="button" className="plain" onClick={onClose}>닫기</button>
      </header>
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
