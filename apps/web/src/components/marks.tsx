import { art } from "../artwork";

/** 스케줄러 완료 도장에서 체크 부분(28×28)만 잘라 쓴다. */
export const Check = ({ boss = false }: { boss?: boolean }) => (
  <span
    className="check"
    aria-hidden="true"
    style={{
      backgroundImage: `url(${art(boss ? "Scheduler/completeBoss" : "Scheduler/complete")})`,
      backgroundPosition: boss ? "-15px -4px" : "-297px -4px",
    }}
  />
);

/** DuskMaple Theme.xaml의 왕관 */
export const Crown = () => (
  <svg className="crown" viewBox="0 0 14 13" aria-hidden="true">
    <path d="M0 3 4.5 6 7 0 9.5 6 14 3 12 10 2 10ZM2 11H12V13H2Z" />
  </svg>
);
