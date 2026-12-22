"""DuskMaple의 작은 도트 PNG를 최근접 방식으로 4배 확대해 웹 리소스로 저장한다.

화면 배율이 125%, 150%여도 도트가 고르게 보이게 하려는 것이며 그림 내용은 바꾸지 않는다.
Memoa 루트에서: python tools/sprites/upscale.py  (Pillow 필요)
"""
from pathlib import Path

from PIL import Image

SCALE = 4
SOURCE = Path("../DuskMaple/src/DuskMaple.App/Assets")
TARGET = Path("apps/web/src/assets")
SPRITES = ["Bosses/*.png", "Events/*.png", "Jobs/*.png", "Scheduler/*.png", "Gauge/light.png", "meso.png"]

count = 0
for pattern in SPRITES:
    for path in sorted(SOURCE.glob(pattern)):
        image = Image.open(path).convert("RGBA")
        size = (image.width * SCALE, image.height * SCALE)
        image.resize(size, Image.Resampling.NEAREST).save(TARGET / path.relative_to(SOURCE), optimize=True)
        count += 1
print(f"{count} sprites x{SCALE}")
