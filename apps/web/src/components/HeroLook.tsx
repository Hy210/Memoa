import { useEffect, useState, type ReactNode } from "react";

export type LoadLook = (id: string) => Promise<Blob | null>;

interface Picture {
  src: string;
  width: number;
  height: number;
}

/** 캐릭터 둘레의 빈 곳을 잘라낸다. 다른 도트 이미지처럼 4배로 키워 둔다. */
async function trim(blob: Blob): Promise<Picture | null> {
  const image = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);
  let [left, top, right, bottom] = [image.width, image.height, -1, -1];
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++)
      if (data[(y * image.width + x) * 4 + 3]) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = y;
      }
  if (right < 0) return null;
  const width = right - left + 1;
  const height = bottom - top + 1;
  canvas.width = width * 4;
  canvas.height = height * 4;
  context.imageSmoothingEnabled = false;
  context.drawImage(image, left, top, width, height, 0, 0, canvas.width, canvas.height);
  return { src: canvas.toDataURL(), width, height };
}

interface Props {
  id: string;
  /** 없으면 처음부터 직업 일러스트를 쓴다 */
  load: LoadLook | undefined;
  /** 이 안에 들어가는 가장 큰 정수배로 보여 준다 */
  room: { width: number; height: number };
  /** 실제 모습을 받지 못했을 때 보여 줄 그림 */
  children: ReactNode;
}

/** 코디를 반영한 실제 캐릭터 */
export function HeroLook({ id, load, room, children }: Props) {
  const [shown, setShown] = useState<{ id: string; picture: Picture | null }>();
  useEffect(() => {
    if (!load) return;
    let current = true;
    load(id).then((blob) => blob && trim(blob)).catch(() => null).then((picture) => {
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
  const scale = Math.max(1, Math.floor(Math.min(room.width / width, room.height / height)));
  return <img className="look" src={src} width={width * scale} height={height * scale} alt="" />;
}
