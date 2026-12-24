/** 완료 true / 미완료 false / 확인 필요 null. 미조회는 이 값이 아니라 기록 자체의 부재로 나타낸다. */
export type Done = boolean | null;

export interface TaskItem {
  name: string;
  status: string;
  done: Done;
}

export interface BossItem extends TaskItem {
  /** 난이도를 뺀 이름. 표시용이며 저장과 가격 조회에는 난이도를 포함한 name을 쓴다. */
  boss: string;
  difficulty: string;
}

export interface Schedule {
  bosses: BossItem[];
  monthly: BossItem[];
  guild: TaskItem[];
  quests: TaskItem[];
  epic: TaskItem[];
}

/** 이번 주 결과로 읽히지 않게 완료 여부는 남기지 않는다. */
export type PastBoss = Pick<BossItem, "name" | "boss" | "difficulty">;

/** 지난 주차에 등록했던 보스 */
export interface PastBosses {
  week: string;
  bosses: PastBoss[];
}

/** 한 캐릭터를 fetchedAt(UTC 밀리초)에 조회한 결과 */
export interface Weekly extends Schedule {
  fetchedAt: number;
  /** 이번 주 접속 전이라 목록이 비어 있을 때만 있다 */
  past?: PastBosses;
}

export interface Hero {
  id: string;
  name: string;
  world: string;
  job: string;
  level: number;
  /** 넥슨 명단에서 메이플ID의 순서. 같은 값이면 같은 메이플ID다 */
  account: number;
}

export interface Notice {
  id: number;
  title: string;
  url: string;
  start: number;
  end: number;
}
