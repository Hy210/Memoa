import type { Hero } from "@memoa/core";
import { useEffect, useRef, useState } from "react";
import { jobArt } from "../artwork";
import { Sprite } from "./marks";
import { filterHeroes, NO_FILTER, optionsOf, trackedFirst, type HeroFilter } from "../tracking";

interface Props {
  heroes: Hero[];
  tracked: ReadonlySet<string>;
  /** 저장하지 못하면 false */
  onSave(ids: ReadonlySet<string>): Promise<boolean>;
  onCancel(): void;
}

export function CharacterManager({ heroes, tracked, onSave, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [ordered] = useState(() => trackedFirst(heroes, tracked));
  const [chosen, setChosen] = useState(tracked);
  const [filter, setFilter] = useState<HeroFilter>(NO_FILTER);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const shown = filterHeroes(ordered, chosen, filter);
  const changed = chosen.size !== tracked.size || [...chosen].some((id) => !tracked.has(id));
  const update = (part: Partial<HeroFilter>) => setFilter({ ...filter, ...part });

  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  async function save() {
    setSaving(true);
    const saved = await onSave(chosen);
    if (saved) return;
    setFailed(true);
    setSaving(false);
  }

  function toggle(id: string) {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  }

  return (
    <dialog
      ref={dialog}
      className="manager"
      aria-labelledby="manager-title"
      onCancel={(event) => { event.preventDefault(); onCancel(); }}
    >
      <form
        onSubmit={(event) => { event.preventDefault(); void save(); }}
        // 검색 중 Enter로 저장되지 않게 한다
        onKeyDown={(event) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault(); }}
      >
        <header>
          <h2 id="manager-title">캐릭터 관리</h2>
          <output>추적 {chosen.size}명</output>
          <button type="button" className="filter" aria-pressed={filter.onlyTracked} onClick={() => update({ onlyTracked: !filter.onlyTracked })}>
            추적 중만
          </button>
        </header>
        <div className="filters">
          <input type="search" aria-label="캐릭터 이름 검색" placeholder="캐릭터 이름 검색" value={filter.query} onChange={(e) => update({ query: e.target.value })} />
          <select aria-label="월드" value={filter.world} onChange={(e) => update({ world: e.target.value })}>
            <option value="">전체 월드</option>
            {optionsOf(heroes, "world").map((world) => <option key={world}>{world}</option>)}
          </select>
          <select aria-label="직업" value={filter.job} onChange={(e) => update({ job: e.target.value })}>
            <option value="">전체 직업</option>
            {optionsOf(heroes, "job").map((job) => <option key={job}>{job}</option>)}
          </select>
          <button type="button" className="plain" onClick={() => setFilter(NO_FILTER)}>초기화</button>
        </div>
        <div className="picks">
          {shown.map((hero) => (
            <label key={hero.id}>
              <Sprite className="job" src={jobArt(hero.job).icon} />
              <strong>{hero.name}</strong>
              <span className="world">{hero.world}</span>
              <span className="level">Lv.{hero.level}</span>
              <span className="jobname">{hero.job}</span>
              <input type="checkbox" role="switch" checked={chosen.has(hero.id)} onChange={() => toggle(hero.id)} />
            </label>
          ))}
          {shown.length === 0 && <p className="empty">조건에 맞는 캐릭터가 없습니다.</p>}
        </div>
        <footer>
          {failed ? <output className="unknown">저장하지 못했습니다. 다시 시도하세요.</output> : <output>검색 {shown.length}명 / 보유 {heroes.length}명</output>}
          <button type="button" className="plain" onClick={onCancel}>취소</button>
          <button type="submit" className="primary" disabled={!changed || saving}>선택 저장</button>
        </footer>
      </form>
    </dialog>
  );
}
