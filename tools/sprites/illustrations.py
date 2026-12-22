"""DuskMaple의 일러스트와 배경을 WebP로 옮기고, 캐릭터 목록에 쓸 직업별 얼굴 그림을 자른다.

Memoa 루트에서: python tools/sprites/illustrations.py  (Pillow 필요)
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

SOURCE = Path("../DuskMaple/src/DuskMaple.App/Assets")
TARGET = Path("apps/web/src/assets")
SCENES = ["stars", "town", "cloud", "sunset", "moon", "flags", "leaf"]
LARGE = {"town", "sunset"}

# 일러스트를 168x140으로 줄여 놓고 잰 얼굴 중심. 새 직업을 넣을 때 추가한다.
FACES = {
    110: (82, 40), 120: (92, 43), 130: (66, 42), 210: (84, 42), 220: (94, 48), 230: (85, 45), 310: (78, 48), 320: (74, 60),
    330: (86, 50), 410: (77, 60), 420: (68, 47), 430: (86, 62), 510: (56, 60), 520: (72, 67), 530: (77, 57), 1100: (80, 40),
    1200: (78, 52), 1300: (84, 54), 1400: (74, 50), 1500: (70, 50), 2100: (90, 42), 2200: (76, 49), 2300: (106, 52),
    2400: (49, 74), 2500: (87, 44), 2700: (85, 49), 3100: (66, 46), 3101: (44, 49), 3200: (69, 52), 3300: (69, 30),
    3500: (110, 36), 3600: (68, 64), 3700: (56, 46), 5100: (74, 48), 6100: (57, 28), 6300: (100, 46), 6400: (86, 41),
    6500: (100, 44), 10100: (83, 66), 12200: (52, 74), 13100: (70, 53), 13500: (93, 58), 14200: (66, 53), 15100: (82, 40),
    15200: (77, 33), 15400: (90, 40), 15500: (78, 53), 16100: (83, 53), 16200: (99, 50), 16400: (84, 58), 19200: (78, 32),
}
# 얼굴이 화면을 꽉 채우는 직업은 덜 확대한다.
WIDE = {12200, 13100, 13500}
FACE = (252, 174)  # 목록에서는 84x58, 보스 통합에서는 줄 높이를 채운다


def save(name: str) -> None:
    """큰 그림은 눈으로 구분되지 않는 품질로 줄이고, 나머지는 화소를 그대로 둔다."""
    path = TARGET / f"{name}.webp"
    path.parent.mkdir(parents=True, exist_ok=True)
    options = {"quality": 92, "alpha_quality": 100} if name.startswith("Portraits/") or name in LARGE else {"lossless": True}
    Image.open(SOURCE / f"{name}.png").convert("RGBA").save(path, "WEBP", method=6, **options)


def face(image: Image.Image, key: int) -> Image.Image:
    zoom = 0.675 if key in WIDE else 1.08
    width, height = FACE[0] / zoom, FACE[1] / zoom
    left = FACES[key][0] / 168 * image.width - width / 2
    top = max(0, FACES[key][1] / 140 * image.height - height * 0.52)
    cut = image.transform((round(width), round(height)), Image.Transform.AFFINE, (1, 0, left, 0, 1, top))
    return cut.resize(FACE, Image.Resampling.LANCZOS)


def portrait(stem: str) -> None:
    save(f"Portraits/{stem}")
    target = TARGET / "Faces" / f"{stem}.webp"
    target.parent.mkdir(exist_ok=True)
    face(Image.open(SOURCE / "Portraits" / f"{stem}.png").convert("RGBA"), int(stem)).save(target, "WEBP", quality=88, method=6)


if __name__ == "__main__":
    stems = sorted(path.stem for path in (SOURCE / "Portraits").glob("*.png"))
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(save, SCENES))
        list(pool.map(portrait, stems))
    print(f"{len(SCENES)} scenes, {len(stems)} portraits and faces")
