import { art, jobArt } from "../artwork";

interface SpriteProps {
  src: string;
  alt?: string;
  className?: string;
}

/**
 * 도트 이미지. 파일은 원본의 4배 크기라 4x로 알려 원본 크기로 표시한다.
 * CSS로 크기를 바꿀 때는 원본의 정수배만 쓴다.
 */
export const Sprite = ({ src, alt = "", className }: SpriteProps) => (
  <img srcSet={`${src} 4x`} alt={alt} title={alt || undefined} className={className} />
);

/** 직업 일러스트의 얼굴. 일러스트가 없는 직업은 직업군 아이콘이나 단풍잎 */
export function Face({ job }: { job: string }) {
  const { face, icon } = jobArt(job);
  return <span className="avatar" aria-hidden="true">{face ? <img src={face} alt="" loading="lazy" decoding="async" /> : <Sprite src={icon} />}</span>;
}

/** 스케줄러 완료 도장에서 체크 부분(28×28)만 잘라 쓴다. */
export const Check = ({ boss = false }: { boss?: boolean }) => (
  <span
    className="check"
    aria-hidden="true"
    style={{
      backgroundImage: `url(${art(boss ? "Scheduler/completeBoss" : "Scheduler/complete")})`,
      backgroundPosition: boss ? "-15px -4px" : "-297px -4px",
      backgroundSize: boss ? "351px 36px" : "350px 36px",
    }}
  />
);

/** DuskMaple Theme.xaml의 왕관 */
export const Crown = () => (
  <svg className="crown" viewBox="0 0 14 13" aria-hidden="true">
    <path d="M0 3 4.5 6 7 0 9.5 6 14 3 12 10 2 10ZM2 11H12V13H2Z" />
  </svg>
);

/** 목록을 거르는 스위치 */
export const Toggle = ({ label, on, onChange }: { label: string; on: boolean; onChange(on: boolean): void }) => (
  <label className="switch">{label}
    <input type="checkbox" role="switch" checked={on} onChange={() => onChange(!on)} />
  </label>
);
