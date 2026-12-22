import type { ConnectOutcome, Dashboard, Device, DeviceCode } from "@memoa/contracts";
import { formatKst } from "@memoa/core";
import { useEffect, useState } from "react";
import { renderSVG } from "uqr";
import { useModal } from "../dialog";
import { installGuide, isInstalled, useInstall } from "../install";
import { createDeviceCode, inviteLink, loadDevices, removeDevice, signOutOthers } from "../server/auth";
import { explain, isSignedOut } from "../server/errors";
import { LOCAL } from "../server/request";
import { ConnectForm } from "./ConnectForm";

/** 섹션이 공유하는 실행 상태. confirming은 한 번 더 눌러야 실행하는 버튼의 이름이다. */
interface Work {
  busy: boolean;
  confirming: string | null;
  attempt(work: () => Promise<string | void>): void;
  confirm(name: string, work: () => Promise<string | void>): void;
}

interface ConnectionProps {
  source: Dashboard["source"];
  connected: boolean;
  onConnect(key: string, replace: boolean): Promise<ConnectOutcome>;
  onDisconnect(records: boolean): Promise<void>;
  /** 지금 기기를 등록해 두었는지 */
  registered: boolean;
  onExpired(): void;
}

function Connection({ source, connected, onConnect, onDisconnect, registered, onExpired, busy, confirming, confirm }: ConnectionProps & Work) {
  const [editing, setEditing] = useState(false);
  if (source !== "nexon")
    return <section><h3>넥슨 연결</h3><p>{source === "mock" ? "모의 계정은 가짜 넥슨 응답을 씁니다." : "연결한 계정이 없습니다."}</p></section>;
  return (
    <section>
      <h3>넥슨 연결</h3>
      <p>{connected ? "키를 암호화해 보관하고 있습니다." : "키가 없어 새로 조회할 수 없습니다. 이전 기록은 남아 있습니다."}</p>
      <div className="actions">
        <button type="button" className="small" onClick={() => setEditing(!editing)}>{connected ? "키 바꾸기" : "키 연결"}</button>
        {connected && (
          <button type="button" className="small" disabled={busy} onClick={() => confirm("key", () => onDisconnect(false))}>
            {confirming === "key" ? "정말 키 지우기" : "키만 지우기"}
          </button>
        )}
        <button type="button" className="small" disabled={busy} onClick={() => confirm("records", () => onDisconnect(true))}>
          {confirming === "records" ? "되돌릴 수 없습니다. 모두 지우기" : "키와 기록 모두 지우기"}
        </button>
      </div>
      {confirming === "records" && !registered && <p className="unknown">기기를 등록하지 않아서, 기록까지 지우고 나가면 시작 링크가 있어야 다시 들어올 수 있습니다.</p>}
      {editing && (
        <ConnectForm
          action="확인하고 연결"
          onExpired={onExpired}
          connect={async (key, replace) => {
            const outcome = await onConnect(key, replace);
            if (outcome.status === "connected") setEditing(false);
            return outcome;
          }}
        />
      )}
    </section>
  );
}

function Invite({ issued, attempt }: { issued: DeviceCode } & Pick<Work, "attempt">) {
  const link = inviteLink(issued.code);
  return (
    <div className="code">
      {LOCAL
        ? <p>지금 주소는 이 PC에서만 열립니다. 휴대폰은 메모아를 인터넷에 배포한 뒤에 추가할 수 있습니다.</p>
        : <><p>새 기기의 카메라로 찍으세요.</p><span className="qr" role="img" aria-label="기기 등록 QR" dangerouslySetInnerHTML={{ __html: renderSVG(link, { border: 2 }) }} /></>}
      <button type="button" className="small" onClick={() => attempt(async () => { await navigator.clipboard.writeText(link); return "링크를 복사했습니다."; })}>등록 링크 복사</button>
      <small>{formatKst(issued.expiresAt)}까지 한 번만 쓸 수 있습니다. 링크를 다른 사람에게 보내지 마세요.</small>
    </div>
  );
}

function Devices({ mock, registered, onRegister, onExpired, busy, confirming, attempt, confirm }: { mock: boolean; registered: boolean; onRegister(): Promise<void>; onExpired(): void } & Work) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [issued, setIssued] = useState<DeviceCode | null>(null);
  const load = async () => setDevices(await loadDevices());
  useEffect(() => attempt(load), []);

  const remove = (device: Device) => confirm(device.id, async () => {
    await removeDevice(device.id);
    if (device.current) onExpired();
    else await load();
  });

  return (
    <>
      <h3>등록한 기기</h3>
      <ul>
        {devices?.map((device) => (
          <li key={device.id}>
            <div>
              <strong>{device.name}</strong>{device.current && <small className="here">지금 이 기기</small>}
              <small>마지막 로그인 {formatKst(device.usedAt)} · 등록 {formatKst(device.createdAt)}</small>
            </div>
            {devices.length > 1 && (
              <button type="button" className="small" disabled={busy} onClick={() => remove(device)}>{confirming === device.id ? "정말 삭제" : "삭제"}</button>
            )}
          </li>
        ))}
        {devices?.length === 0 && <li>{mock ? "모의 계정에는 기기를 등록할 수 없습니다." : "등록한 기기가 없습니다. 등록하면 다음부터 넥슨 키 없이 지문이나 PIN으로 들어옵니다."}</li>}
      </ul>
      {!mock && devices && (
        <div className="actions">
          {!registered && (
            <button type="button" className="small refresh" disabled={busy} onClick={() => attempt(async () => { await onRegister(); await load(); })}>이 기기 등록</button>
          )}
          <button type="button" className="small" disabled={busy} onClick={() => attempt(async () => setIssued(await createDeviceCode()))}>
            {issued ? "QR 다시 만들기" : "휴대폰이나 다른 기기 추가"}
          </button>
          <button type="button" className="small" disabled={busy} onClick={() => attempt(async () => { await signOutOthers(); return "다른 곳에서 모두 로그아웃했습니다."; })}>다른 곳 모두 로그아웃</button>
        </div>
      )}
      {issued && <Invite issued={issued} attempt={attempt} />}
    </>
  );
}

function Install() {
  const install = useInstall();
  if (isInstalled()) return null;
  return (
    <section>
      <h3>앱으로 쓰기</h3>
      <p>홈 화면에 추가하면 주소창 없이 앱처럼 열립니다.{!install && ` ${installGuide(navigator.userAgent)}`}</p>
      {install && <div className="actions"><button type="button" className="small refresh" onClick={() => void install()}>앱으로 추가</button></div>}
    </section>
  );
}

interface Props extends ConnectionProps {
  onClose(): void;
  onSignOut(): void;
  onRegister(): Promise<void>;
}

export default function Settings({ onClose, onSignOut, onRegister, ...connection }: Props) {
  const dialog = useModal();
  const { source, registered, onExpired } = connection;
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  async function run(work: () => Promise<string | void>) {
    setBusy(true);
    setMessage("");
    try {
      setMessage((await work()) ?? "");
    } catch (error) {
      if (isSignedOut(error)) return onExpired();
      setMessage(explain(error));
    }
    setBusy(false);
  }

  const work: Work = {
    busy,
    confirming,
    attempt: (action) => void run(action),
    confirm(name, action) {
      if (confirming !== name) return setConfirming(name);
      setConfirming(null);
      void run(action);
    },
  };

  return (
    <dialog ref={dialog} className="manager settings" aria-labelledby="settings-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header>
        <h2 id="settings-title">설정</h2>
        <output className="unknown">{message}</output>
        <button type="button" className="plain" onClick={onClose}>닫기</button>
      </header>
      <Connection {...connection} {...work} />
      <Install />
      <Devices mock={source === "mock"} registered={registered} onRegister={onRegister} onExpired={onExpired} {...work} />
      <footer>
        <button type="button" className="plain" onClick={onSignOut}>나가기</button>
        {!registered && <small>다시 들어올 때 넥슨 키가 필요합니다.</small>}
      </footer>
    </dialog>
  );
}
