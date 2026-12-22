export type JobGroup = "warrior" | "mage" | "archer" | "thief" | "pirate" | "hybrid" | "unknown";

const GROUPS: Record<Exclude<JobGroup, "unknown">, string[]> = {
  warrior: ["히어로", "팔라딘", "다크나이트", "소울마스터", "아란", "데몬슬레이어", "데몬어벤져", "블래스터", "미하일", "카이저", "제로", "아델", "렌"],
  mage: ["아크메이지(불,독)", "아크메이지(썬,콜)", "비숍", "플레임위자드", "에반", "루미너스", "배틀메이지", "키네시스", "일리움", "라라", "레테", "린"],
  archer: ["보우마스터", "신궁", "패스파인더", "윈드브레이커", "메르세데스", "와일드헌터", "카인"],
  thief: ["나이트로드", "섀도어", "듀얼블레이더", "듀얼블레이드", "나이트워커", "팬텀", "카데나", "칼리", "호영"],
  pirate: ["바이퍼", "캡틴", "캐논마스터", "캐논슈터", "스트라이커", "은월", "메카닉", "엔젤릭버스터", "아크"],
  hybrid: ["제논"],
};
const byJob = new Map(Object.entries(GROUPS).flatMap(([group, jobs]) => jobs.map((job) => [job, group as JobGroup])));

/** 모르는 직업은 중립 아이콘과 공통 배경을 쓴다. */
export const jobGroup = (job: string): JobGroup => byJob.get(job.replace(/\s/g, "")) ?? "unknown";
