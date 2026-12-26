import { useEffect, useState, type ReactNode } from "react";

export type LoadLook = (id: string) => Promise<Blob | null>;

interface Picture {
  src: string;
  width: number;
  height: number;
}

/** 다른 도트 이미지처럼 4배로 키워 둔다. 무기나 이펙트가 커도 몸 크기와 발 위치는 같으므로 여백을 자르지 않는다. */
async function enlarge(blob: Blob): Promise<Picture> {
  const image = await createImageBitmap(blob);
  const { width, height } = image;
  const canvas = document.createElement("canvas");
  canvas.width = width * 4;
  canvas.height = height * 4;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingEnabled = false;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { src: canvas.toDataURL(), width, height };
}

interface Props {
  id: string;
  /** 없으면 처음부터 직업 일러스트를 쓴다 */
  load: LoadLook | undefined;
  /** 원본의 몇 배로 보여 줄지. 캐릭터마다 달라지지 않게 정수로 고정한다 */
  scale: number;
  /** 실제 모습을 받지 못했을 때 보여 줄 그림 */
  children: ReactNode;
}

/** 코디를 반영한 실제 캐릭터. 발이 놓일 자리는 쓰는 곳의 CSS에서 left와 top으로 정한다 */
export function HeroLook({ id, load, scale, children }: Props) {
  const [shown, setShown] = useState<{ id: string; picture: Picture | null }>();
  useEffect(() => {
    if (!load) return;
    let current = true;
    load(id).then((blob) => blob && enlarge(blob)).catch(() => null).then((picture) => {
      if (current) setShown({ id, picture });
    });
    return () => {
      current = false;
    };
  }, [id, load]);
  if (!load) return children;
  // 받는 동안 직업 일러스트가 잠깐 보였다 바뀌지 않게 비워 둔다
  if (shown?.id !== id) return null;
  if (!shown.picture) return children;
  const { src, width, height } = shown.picture;
  return <img className="look" src={src} width={width * scale} height={height * scale} alt="" />;
}
