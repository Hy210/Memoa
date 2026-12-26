import { countdown, formatDay, type Notice } from "@memoa/core";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { art } from "../artwork";
import { useModal } from "../dialog";
import { isSignedOut } from "../server/errors";

export interface SundayProps {
  notice: Notice;
  now: number;
  /** 공지의 혜택 그림 주소를 찾는다. 예시 모드에는 없다 */
  loadSunday: ((id: number) => Promise<string | null>) | undefined;
  onExpired(): void;
}

/** 공지 그림에서 로고와 기간이 끝나고 혜택이 시작하는 높이. 그림 너비에 대한 비율이다 */
const BENEFITS = 0.72;

const official = (url: string) => url.startsWith("https://");

export function SundayNotice({ notice, load, onClose, onExpired }: { notice: Notice; load(id: number): Promise<string | null>; onClose(): void; onExpired(): void }) {
  const dialog = useModal();
  const sheet = useRef<HTMLDivElement>(null);
  /** undefined는 찾는 중, null은 그림을 보여 줄 수 없음 */
  const [image, setImage] = useState<string | null>();
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    let current = true;
    load(notice.id).then(
      (url) => current && setImage(url),
      (error: unknown) => {
        if (!current) return;
        if (isSignedOut(error)) onExpired();
        else setImage(null);
      },
    );
    return () => {
      current = false;
    };
  }, [load, notice.id, onExpired]);

  /** 누른 곳이 화면 가운데에 오도록 원본 크기로 키우거나 되돌린다 */
  function zoom(event: MouseEvent<HTMLButtonElement>) {
    const view = sheet.current!;
    const box = event.currentTarget.getBoundingClientRect();
    // 키보드로 누르면 좌표가 없으므로 보고 있던 곳을 기준으로 한다
    const pointer = event.detail > 0;
    const area = view.getBoundingClientRect();
    const x = ((pointer ? event.clientX : area.left + area.width / 2) - box.left) / box.width;
    const y = ((pointer ? event.clientY : area.top + area.height / 2) - box.top) / box.height;
    setZoomed(!zoomed);
    requestAnimationFrame(() => view.scrollTo(x * view.scrollWidth - view.clientWidth / 2, y * view.scrollHeight - view.clientHeight / 2));
  }

  return (
    <dialog ref={dialog} className="manager sunday-notice" aria-labelledby="sunday-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header>
        <h2 id="sunday-title">{notice.title}</h2>
        {official(notice.url) && <a href={notice.url} target="_blank" rel="noreferrer">공식 공지</a>}
        <button type="button" className="plain" onClick={onClose}>닫기</button>
      </header>
      <div className="sheet" ref={sheet}>
        {image ? (
          <button type="button" className={zoomed ? "zoomed" : undefined} aria-label={zoomed ? "화면에 맞추기" : "원본 크기로 보기"} onClick={zoom}>
            <img
              src={image}
              alt={`${notice.title} 혜택 안내`}
              referrerPolicy="no-referrer"
              onLoad={(event) => sheet.current?.scrollTo(0, event.currentTarget.clientWidth * BENEFITS)}
              onError={() => setImage(null)}
            />
          </button>
        ) : (
          <p role="status">{image === undefined ? "공지를 불러오는 중입니다." : "공지 그림을 불러오지 못했습니다. 공식 공지에서 확인해 주세요."}</p>
        )}
      </div>
    </dialog>
  );
}

export function SundayBanner({ notice, now, loadSunday, onExpired }: SundayProps) {
  const [open, setOpen] = useState(false);
  const special = notice.title.includes("스페셜");
  return (
    <section className={special ? "sunday special" : "sunday"} aria-label={notice.title}>
      <img src={art(special ? "specialSunday" : "sunday")} alt="" />
      <div>
        <p><strong>{formatDay(notice.start)}</strong>{countdown(notice, now)}</p>
        {loadSunday
          ? <button type="button" onClick={() => setOpen(true)}>혜택 보기</button>
          : official(notice.url) && <a href={notice.url} target="_blank" rel="noreferrer">공식 공지</a>}
      </div>
      {open && loadSunday && <SundayNotice notice={notice} load={loadSunday} onClose={() => setOpen(false)} onExpired={onExpired} />}
    </section>
  );
}
