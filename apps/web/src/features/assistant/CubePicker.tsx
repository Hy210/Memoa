import { useEffect, useRef, useState } from "react";
import { cubeOf, cubes, type CubeId } from "@memoa/core/assistant";
import { art } from "../../artwork";
import { Sprite } from "../../components/marks";

/** 윗잠과 에디에 각각 쓸 큐브. 없으면 메소 재설정 */
export interface Chosen {
  main?: CubeId;
  additional?: CubeId;
}
export const cubeArt = (id?: CubeId) => art(id ? "Cubes/" + id : "meso");
export const cubeName = (id?: CubeId) => cubeOf(id)?.name ?? "메소";

interface Props {
  additional: boolean;
  value?: CubeId;
  onChange(id?: CubeId): void;
}
export function CubePicker({ additional, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const side = additional ? "에디" : "윗잠";
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  const options: (CubeId | undefined)[] = [
    undefined,
    ...cubes.filter((c) => c.additional === additional).map((c) => c.id),
  ];
  return (
    <div
      ref={root}
      className="cube-picker"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        // 창 안에서 열었을 때 창까지 닫히지 않게 한다.
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        root.current?.querySelector("button")?.focus();
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${side} 재설정 방법: ${cubeName(value)}`}
        onClick={() => setOpen(!open)}
      >
        <span className="cube-icon">
          <Sprite src={cubeArt(value)} />
        </span>
        <span>
          <small>{side}</small>
          {value ? cubeName(value).replace(" 큐브", "").replace("에디셔널", "에디") : "메소"}
        </span>
      </button>
      {open && (
        <div className="cube-menu" role="group" aria-label={`${side} 재설정 방법`}>
          {options.map((id) => {
            const cube = cubeOf(id);
            return (
              <button
                key={id ?? "meso"}
                type="button"
                aria-pressed={id === value}
                onClick={() => {
                  onChange(id);
                  setOpen(false);
                  root.current?.querySelector("button")?.focus();
                }}
              >
                <span className="cube-icon">
                  <Sprite src={cubeArt(id)} />
                </span>
                <span>
                  {cubeName(id)}
                  <small>
                    {!cube
                      ? "비용을 메소로 계산"
                      : cube.liberated
                        ? "제네시스·데스티니 무기 전용"
                        : `${cube.grade}까지 · 개수로 계산`}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
