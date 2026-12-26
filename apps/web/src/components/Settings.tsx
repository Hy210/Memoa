import type { ConnectOutcome, Dashboard, Device, DeviceCode } from "@memoa/contracts";
import { formatKst } from "@memoa/core";
import { useEffect, useState, type ReactNode } from "react";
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

/** 왼쪽에 이름과 설명, 오른쪽에 버튼 하나를 두는 줄 */
function Row({ title, note, children }: { title: ReactNode; note: ReactNode; children?: ReactNode }) {
  return (
    <div className="row">
      <div><strong>{title}</strong><small>{note}</small></div>
      {children}
    </div>
  );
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

function Connection({ source, connected, onConnect, onExpired }: Pick<ConnectionProps, "source" | "connected" | "onConnect" | "onExpired">) {
  const [editing, setEditing] = useState(false);
  if (source !== "nexon")
    return <section><h3>넥슨 연결</h3><p>{source === "mock" ? "모의 계정은 가짜 넥슨 응답을 씁니다." : "연결한 계정이 없습니다."}</p></section>;
  return (
    <section>
      <h3>넥슨 연결</h3>
      <Row
        title={<>넥슨 키{connected && <span className="here">연결됨</span>}</>}
        note={connected ? "암호화해 보관하고 있습니다." : "키가 없어 새로 조회할 수 없습니다. 이전 기록은 남아 있습니다."}
      >
        <button type="button" className="small" aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? "닫기" : connected ? "바꾸기" : "연결"}</button>
      </Row>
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

function Erase({ connected, registered, onDisconnect, busy, confirming, confirm }: Pick<ConnectionProps, "connected" | "registered" | "onDisconnect"> & Work) {
  return (
    <details>
      <summary>데이터 삭제</summary>
      {connected && (
        <Row title="넥슨 키만" note="기록은 남고 새로 조회할 수 없습니다.">
          <button type="button" className="small" disabled={busy} onClick={() => confirm("key", () => onDisconnect(false))}>
            {confirming === "key" ? "정말 지우기" : "지우기"}
          </button>
        </Row>
      )}
      <Row title="키와 기록 모두" note="되돌릴 수 없습니다.">
        <button type="button" className="small danger" disabled={busy} onClick={() => confirm("records", () => onDisconnect(true))}>
          {confirming === "records" ? "정말 모두 지우기" : "모두 지우기"}
        </button>
      </Row>
      {confirming === "records" && !registered && <p className="unknown">기기를 등록하지 않아서, 기록까지 지우고 나가면 시작 링크가 있어야 다시 들어올 수 있습니다.</p>}
    </details>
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
    <section>
      <h3>로그인과 기기</h3>
      {mock && <p>모의 계정에는 기기를 등록할 수 없습니다.</p>}
      {!mock && devices && !registered && (
        <Row title="이 기기 등록" note="넥슨 키 없이 지문이나 PIN으로 들어옵니다.">
          <button type="button" className="small refresh" disabled={busy} onClick={() => attempt(async () => { await onRegister(); await load(); })}>등록</button>
        </Row>
      )}
      {devices?.map((device) => (
        <Row
          key={device.id}
          title={<>{device.name}{device.current && <span className="here">지금 이 기기</span>}</>}
          note={`마지막 로그인 ${formatKst(device.usedAt)} · 등록 ${formatKst(device.createdAt)}`}
        >
          {devices.length > 1 && (
            <button type="button" className="small" disabled={busy} onClick={() => remove(device)}>{confirming === device.id ? "정말 삭제" : "삭제"}</button>
          )}
        </Row>
      ))}
      {!mock && devices && (
        <Row title="다른 기기 추가" note="휴대폰에서 QR을 찍어 등록합니다.">
          <button type="button" className="small" disabled={busy} onClick={() => attempt(async () => setIssued(await createDeviceCode()))}>
            {issued ? "다시 만들기" : "QR 만들기"}
          </button>
        </Row>
      )}
      {issued && <Invite issued={issued} attempt={attempt} />}
    </section>
  );
}

function Install() {
  const install = useInstall();
  if (isInstalled()) return null;
  return (
    <section>
      <h3>앱</h3>
      <Row title="앱으로 쓰기" note={`주소창 없이 앱처럼 열립니다.${install ? "" : ` ${installGuide(navigator.userAgent)}`}`}>
        {install && <button type="button" className="small" onClick={() => void install()}>추가</button>}
      </Row>
    </section>
  );
}

function SignOut({ mock, registered, onSignOut, busy, attempt }: { mock: boolean; registered: boolean; onSignOut(): void } & Work) {
  return (
    <section>
      <h3>로그아웃</h3>
      <Row title="이 기기" note={mock ? "모의 계정에서 나갑니다." : registered ? "지문이나 PIN으로 다시 들어올 수 있습니다." : "다시 들어올 때 넥슨 키가 필요합니다."}>
        <button type="button" className="small" onClick={onSignOut}>나가기</button>
      </Row>
      {!mock && (
        <Row title="다른 곳 모두" note="이 기기만 로그인된 채로 둡니다.">
          <button type="button" className="small" disabled={busy} onClick={() => attempt(async () => { await signOutOthers(); return "다른 곳에서 모두 로그아웃했습니다."; })}>로그아웃</button>
        </Row>
      )}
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
  const mock = source === "mock";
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
      <Devices mock={mock} registered={registered} onRegister={onRegister} onExpired={onExpired} {...work} />
      <Connection {...connection} />
      <Install />
      <SignOut mock={mock} registered={registered} onSignOut={onSignOut} {...work} />
      {source === "nexon" && <Erase {...connection} {...work} />}
    </dialog>
  );
}
