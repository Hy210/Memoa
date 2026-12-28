import type { ConnectOutcome, Dashboard, Device, DeviceCode } from "@memoa/contracts";
import { formatKst, sinceUse, type Hero } from "@memoa/core";
import { useEffect, useState, type ReactNode } from "react";
import { renderSVG } from "uqr";
import { useModal } from "../dialog";
import { FlagAlert } from "../features/guild/FlagAlert";
import { installGuide, isInstalled, useInstall } from "../install";
import type { GuildService } from "../provider";
import { createDeviceCode, inviteLink, loadDevices, removeDevice, signOutOthers } from "../server/auth";
import { explain, isSignedOut } from "../server/errors";
import { LOCAL } from "../server/request";
import { ConnectForm } from "./ConnectForm";
import { Fold } from "./Fold";

/** 줄마다 공유하는 실행 상태. confirming은 한 번 더 눌러야 실행하는 버튼의 이름이다. */
interface Work {
  busy: boolean;
  confirming: string | null;
  attempt(work: () => Promise<string | void>): void;
  confirm(name: string, work: () => Promise<string | void>): void;
}

/** 왼쪽에 이름과 설명, 오른쪽에 버튼 하나를 두는 줄 */
function Row({ title, note, children }: { title: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className="row">
      <div><strong>{title}</strong>{note && <small>{note}</small>}</div>
      {children}
    </div>
  );
}

interface ConnectionProps {
  source: Dashboard["source"];
  connected: boolean;
  onConnect(key: string, replace: boolean): Promise<ConnectOutcome>;
  onDisconnect(records: boolean): Promise<void>;
  onExpired(): void;
}

function Connection({ source, connected, onConnect, onExpired }: Pick<ConnectionProps, "source" | "connected" | "onConnect" | "onExpired">) {
  /** 연결하면 줄을 새로 그려 접고 입력칸을 비운다 */
  const [done, setDone] = useState(0);
  return (
    <Fold key={done} title="넥슨 키" state={source === "mock" ? "모의 계정" : connected ? "연결됨" : "연결 안 됨"}>
      {source === "mock" ? (
        <p>모의 계정은 가짜 넥슨 응답을 씁니다.</p>
      ) : (
        <>
          {source === "nexon" && !connected && <p>키가 없어 새로 조회할 수 없습니다. 이전 기록은 남아 있습니다.</p>}
          <ConnectForm
            action={connected ? "확인하고 바꾸기" : "확인하고 연결"}
            onExpired={onExpired}
            connect={async (key, replace) => {
              const outcome = await onConnect(key, replace);
              if (outcome.status === "connected") setDone(done + 1);
              return outcome;
            }}
          />
        </>
      )}
    </Fold>
  );
}

function Erase({ connected, onDisconnect, busy, confirming, confirm }: Pick<ConnectionProps, "connected" | "onDisconnect"> & Work) {
  return (
    <Fold title="데이터 삭제">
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
      {confirming === "records" && !LOCAL && <p className="unknown">기록까지 지우고 로그아웃하면 시작 링크가 있어야 다시 들어올 수 있습니다.</p>}
    </Fold>
  );
}

function Invite({ issued, attempt }: { issued: DeviceCode } & Pick<Work, "attempt">) {
  const link = inviteLink(issued.code);
  return (
    <div className="code">
      {LOCAL
        ? <p>지금 주소는 이 PC에서만 열립니다. 휴대폰은 메모아를 인터넷에 배포한 뒤에 추가할 수 있습니다.</p>
        : <><p>새 기기의 카메라로 찍으세요.</p><span className="qr" role="img" aria-label="기기 추가 QR" dangerouslySetInnerHTML={{ __html: renderSVG(link, { border: 2 }) }} /></>}
      <button type="button" className="small" onClick={() => attempt(async () => { await navigator.clipboard.writeText(link); return "링크를 복사했습니다."; })}>링크 복사</button>
      <small>{formatKst(issued.expiresAt)}까지 한 번만 쓸 수 있습니다. 링크를 열면 바로 로그인되니 다른 사람에게 보내지 마세요.</small>
    </div>
  );
}

function Devices({ now, busy, confirming, attempt, confirm }: { now: number } & Work) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [issued, setIssued] = useState<DeviceCode | null>(null);
  const load = async () => setDevices(await loadDevices());
  useEffect(() => attempt(load), []);

  const remove = (device: Device) => confirm(device.id, async () => {
    await removeDevice(device.id);
    await load();
  });

  return (
    <Fold title="로그인된 기기" state={devices && `${devices.length}대`}>
      {devices?.map((device) => (
        <Row
          key={device.id}
          title={device.name}
          note={device.current ? <span className="here">지금 이 기기</span> : `마지막 사용 ${sinceUse(device.usedAt, now)}`}
        >
          {!device.current && (
            <button type="button" className="small" disabled={busy} onClick={() => remove(device)}>{confirming === device.id ? "정말 로그아웃" : "로그아웃"}</button>
          )}
        </Row>
      ))}
      {devices && devices.length > 2 && (
        <Row title="다른 기기 모두">
          <button type="button" className="small" disabled={busy} onClick={() => confirm("others", async () => { await signOutOthers(); await load(); })}>{confirming === "others" ? "정말 로그아웃" : "모두 로그아웃"}</button>
        </Row>
      )}
      {devices && (
        <Row title="기기 추가" note="휴대폰에서 QR을 찍으면 바로 들어옵니다.">
          <button type="button" className="small" disabled={busy} onClick={() => attempt(async () => setIssued(await createDeviceCode()))}>
            {issued ? "다시 만들기" : "QR 만들기"}
          </button>
        </Row>
      )}
      {issued && <Invite issued={issued} attempt={attempt} />}
    </Fold>
  );
}

function Install() {
  const install = useInstall();
  if (isInstalled()) return null;
  return (
    <Fold title={/Android|iPhone|iPad/.test(navigator.userAgent) ? "홈 화면에 추가" : "앱 설치"}>
      <p>주소창 없이 앱처럼 열립니다.{!install && ` ${installGuide(navigator.userAgent)}`}</p>
      {install && <button type="button" className="small" onClick={() => void install()}>추가하기</button>}
    </Fold>
  );
}

const SignOut = ({ mock, onSignOut }: { mock: boolean; onSignOut(): void }) => (
  <Fold title="로그아웃">
    <p>{mock ? "모의 계정에서 나갑니다." : "이 기기에서 나갑니다. 다시 들어올 때 넥슨 키나 다른 기기의 QR이 필요합니다."}</p>
    <button type="button" className="small" onClick={onSignOut}>이 기기 로그아웃</button>
  </Fold>
);

interface Props extends ConnectionProps {
  now: number;
  /** 관리 중인 캐릭터 */
  heroes: Hero[];
  guild: GuildService | undefined;
  onClose(): void;
  onSignOut(): void;
}

export default function Settings({ now, heroes, guild, onClose, onSignOut, ...connection }: Props) {
  const dialog = useModal();
  const { source, onExpired } = connection;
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
      {/* 다른 줄을 열면 한 번 더 눌러야 하는 버튼을 처음으로 되돌린다 */}
      <div className="folds" onClick={(event) => { if ((event.target as Element).closest("summary")) setConfirming(null); }}>
        {source === "nexon" && <FlagAlert heroes={heroes} service={guild} onExpired={onExpired} />}
        {!mock && <Devices now={now} {...work} />}
        <Connection {...connection} />
        <Install />
        <hr />
        <SignOut mock={mock} onSignOut={onSignOut} />
        {source === "nexon" && <Erase {...connection} {...work} />}
      </div>
    </dialog>
  );
}
