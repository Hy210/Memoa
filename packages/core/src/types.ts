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

/** 한 캐릭터를 fetchedAt(UTC 밀리초)에 조회한 결과 */
export interface Weekly extends Schedule {
  fetchedAt: number;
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
