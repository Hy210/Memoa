import type { JobGroup } from "./jobs";

const JOB_PATHS: Record<JobGroup, string> = {
  warrior: "M17 3l4 0 0 4-9.5 9.5-4-4zM5.5 13.5l5 5M8 16l-4 4",
  mage: "M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z",
  archer: "M6 3c9 1 14 6 15 15M6 3l15 15M3 21l11-11M14 10h-4M14 10v4",
  thief: "M12 2l3 7-3 13-3-13zM5 9h14",
  pirate: "M12 7v14M12 7a2 2 0 100-4 2 2 0 000 4zM8 10h8M4 14c1 5 4 7 8 7s7-2 8-7",
  hybrid: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 8v8M8.5 10l7 4M15.5 10l-7 4",
  unknown: "M12 4a4 4 0 110 8 4 4 0 010-8zM4 21c1-5 4-7 8-7s7 2 8 7",
};

export function JobIcon({ group }: { group: JobGroup }) {
  return (
    <span className={`job job-${group}`} aria-hidden="true">
      <svg viewBox="0 0 24 24"><path d={JOB_PATHS[group]} /></svg>
    </span>
  );
}

export const Check = () => (
  <svg className="check" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5.5 5.5L20 6.5" /></svg>
);

export const Crown = () => (
  <svg className="crown" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7l5 4 4-7 4 7 5-4-2 12H5z" /></svg>
);

/** 공통 야경. 게임 원본 이미지의 공개 권한을 확인하기 전까지 직접 그린 배경을 쓴다. */
export function NightScene() {
  return (
    <svg className="scene" viewBox="0 0 480 180" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
      <circle className="halo" cx="372" cy="58" r="62" />
      <circle className="moon" cx="372" cy="58" r="30" />
      <g className="stars">
        {[[226, 34, 1.4], [262, 72, 1], [294, 26, 1.8], [318, 96, 1.1], [432, 28, 1.5], [452, 82, 1.1], [184, 58, 1], [414, 112, 1]].map(
          ([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} />,
        )}
      </g>
      <path className="far" d="M120 180l70-42 44 18 52-40 58 34 46-28 90 40v18z" />
      <path className="near" d="M200 180v-12h30v-18l17-16 17 16v14h22v-34l12-22 12 22v26h26v-20l20-18 20 18v24h22v-40l14-24 14 24v36h54v24z" />
      <g className="windows">
        {[[243, 152], [295, 138], [342, 146], [350, 146], [410, 132], [410, 146]].map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="5" height="7" rx="1" />
        ))}
      </g>
    </svg>
  );
}
