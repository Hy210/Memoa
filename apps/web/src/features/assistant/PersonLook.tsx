import { HeroLook } from "../../components/HeroLook";
import { Face } from "../../components/marks";
import type { ToolSource } from "./tools";

interface Props {
  source: ToolSource;
  /** 내 캐릭터의 id */
  id?: string;
  /** 다른 사람의 닉네임 */
  name?: string;
  job: string;
  scale: number;
}

/** 내 캐릭터나 닉네임으로 찾은 캐릭터의 실제 모습. 받지 못하면 직업 그림 */
export const PersonLook = ({ source, id, name, job, scale }: Props) => (
  <HeroLook id={name ?? id ?? ""} load={name ? source.personLook : id ? source.look : undefined} scale={scale}>
    <Face job={job} />
  </HeroLook>
);
