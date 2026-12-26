import type { GearItem, Potential } from "@memoa/core";
import {
  gearBlock,
  toEquipment,
  wornItems,
  type AssistantQuery,
  type Equipment,
  type PersonQuery,
} from "@memoa/core/assistant";
import { useState } from "react";
import { GearWindow } from "./GearWindow";
import { PersonLook } from "./PersonLook";
import { usePerson, type ToolSource } from "./tools";

const views = [
  ["요약", "요약"],
  ["장비", "장비"],
] as const;

/** 1억 2,345만 6,789 */
export function power(value: number): string {
  const parts = [
    [Math.floor(value / 1e8), "억"],
    [Math.floor((value % 1e8) / 1e4), "만"],
    [value % 1e4, ""],
  ] as const;
  return (
    parts
      .filter(([n]) => n > 0)
      .map(([n, unit]) => n.toLocaleString("ko-KR") + unit)
      .join(" ") || "0"
  );
}

const Lines = ({ label, value }: { label: string; value: Potential | null }) =>
  value && (
    <small>
      <b>
        {label} {value.grade}
      </b>{" "}
      {value.lines.join(" / ")}
    </small>
  );

interface Props {
  query: PersonQuery;
  source: ToolSource;
  onChange(query: AssistantQuery): void;
  onPotential(item: Equipment): void;
}

function Gear({ gear, query, onChange, onPotential, source, job }: { gear: readonly GearItem[]; job: string } & Props) {
  const [slot, setSlot] = useState<string>();
  const mine = query.name ? undefined : (source.heroes.find(({ id }) => id === query.hero) ?? source.me);
  const found = query.find ? wornItems(gear, query.find) : gear.filter((item) => item.slot === slot);
  const who = { ...(query.hero && { hero: query.hero }), ...(query.name && { name: query.name }) };
  if (!gear.length) return <p>착용한 장비가 없어요.</p>;
  if (query.find && !found.length) return <p>착용 장비에서 ‘{query.find}’을(를) 찾지 못했어요.</p>;
  return (
    <>
      {!query.find && (
        <GearWindow
          gear={gear}
          owner={query.name ?? mine?.name ?? ""}
          source={source}
          id={mine?.id}
          name={query.name}
          job={job}
          slot={slot}
          block={() => null}
          onPick={(item) => setSlot(item.slot)}
        />
      )}
      {!query.find && !slot && <p>장비를 누르면 옵션을 볼 수 있어요.</p>}
      <ul className="gear">
        {found.map((item) => {
          const equipment = toEquipment(item);
          return (
            <li key={item.slot}>
              <span className="item-icon">
                {item.icon && <img src={item.icon} alt="" loading="lazy" referrerPolicy="no-referrer" />}
              </span>
              <div>
                <span>
                  {item.name} {item.star > 0 && <b className="stars">★{item.star}</b>}
                </span>
                <Lines label="윗잠" value={item.potential} />
                <Lines label="에디" value={item.additional} />
                <div className="suggestions">
                  {!gearBlock(item) && (
                    <button onClick={() => onChange({ tool: "스타포스", view: "비용", ...who, item: "@" + item.slot })}>
                      스타포스
                    </button>
                  )}
                  {equipment && item.potential && <button onClick={() => onPotential(equipment)}>잠재능력</button>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** 내 캐릭터나 닉네임으로 찾은 캐릭터의 공개 정보 */
export function PersonCard({ query, source, onChange, onPotential }: Props) {
  const mine = query.name ? undefined : (source.heroes.find(({ id }) => id === query.hero) ?? source.me);
  const who = query.name ? { name: query.name } : mine ? { id: mine.id } : null;
  // 전투력을 물어도 요약에서 함께 답한다
  const view = query.view === "장비" ? "장비" : "요약";
  const loaded = usePerson(source, who, view === "장비" ? "gear" : "power");
  const profile = loaded?.state === "done" ? loaded.value.profile : mine && { ...mine, guild: null };
  const name = query.name ?? mine?.name ?? "캐릭터";
  return (
    <article className="potential-result record" aria-label={`${name} ${view}`}>
      {profile && (
        <small>
          {[profile.world, `Lv.${profile.level}`, profile.job, profile.guild && `길드 ${profile.guild}`]
            .filter(Boolean)
            .join(" · ")}
        </small>
      )}
      <h3>
        {profile?.name ?? name} · {view === "요약" ? "캐릭터 정보" : view}
      </h3>
      {profile && view === "요약" && (
        <div className="person-look" aria-hidden="true">
          <PersonLook source={source} id={mine?.id} name={query.name} job={profile.job} scale={1} />
        </div>
      )}
      {!who ? (
        <p>어느 캐릭터인지 알려 주세요.</p>
      ) : loaded === null ? (
        <p>전투력과 장비는 실제 넥슨 계정으로 들어오면 볼 수 있어요.</p>
      ) : loaded.state === "loading" ? (
        <p role="status">캐릭터 정보를 찾고 있어요.</p>
      ) : loaded.state === "failed" ? (
        <p>
          {loaded.message}{" "}
          {query.name && "닉네임이 맞는지 확인해 주세요. 오래 접속하지 않은 캐릭터는 조회되지 않을 수 있어요."}
        </p>
      ) : (
        <>
          {view === "요약" && (
            <p className="record-key">
              <span>전투력</span>
              <strong>{loaded.value.power == null ? "정보 없음" : power(loaded.value.power)}</strong>
            </p>
          )}
          {view === "장비" && (
            <Gear
              gear={loaded.value.gear ?? []}
              job={loaded.value.profile.job}
              source={source}
              query={query}
              onChange={onChange}
              onPotential={onPotential}
            />
          )}
        </>
      )}
      <div className="suggestions">
        {views.map(([key, label]) => (
          <button
            key={key}
            aria-pressed={view === key}
            onClick={() => onChange({ ...query, view: key, find: undefined })}
          >
            {label}
          </button>
        ))}
      </div>
      {loaded?.state === "done" && <small>마지막으로 접속을 종료했을 때의 정보일 수 있어요.</small>}
    </article>
  );
}
