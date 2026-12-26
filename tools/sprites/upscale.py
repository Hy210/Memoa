"""DuskMaple의 작은 도트 PNG를 최근접 방식으로 4배 확대해 웹 리소스로 저장한다.

화면 배율이 125%, 150%여도 도트가 고르게 보이게 하려는 것이며 그림 내용은 바꾸지 않는다.
Memoa 루트에서: python tools/sprites/upscale.py  (Pillow 필요)
"""
import json
import sys
from pathlib import Path

from PIL import Image

SCALE = 4
SOURCE = Path("../DuskMaple/src/DuskMaple.App/Assets")
TARGET = Path("apps/web/src/assets")
# 인게임 이벤트 목록과 대조해 Memoa에서 바꾼 아이콘. DuskMaple 것으로 덮지 않는다
KEEP = {"arcs", "winter", "snow", "meka", "sos", "shop"}
SPRITES = ["Bosses/*.png", "Events/*.png", "Jobs/*.png", "Scheduler/*.png", "Gauge/light.png", "meso.png"]

# MapleAssets 출력 폴더에서 월드 선택, 길드 탭, 장비 툴팁 그림을 추가한다.
GUILD_TABS = {
    f"UI/UITotalMenu.img/quickMenu/menu/{number}/{state}/0": f"Guild/{name}-{variant}.png"
    for number, name in [(0, "character"), (26, "guild")]
    for state, variant in [("mouseOver", "active"), ("pressed", "inactive")]
}
# 장비 툴팁의 배경과 아이콘. 제네시스와 데스티니 배경, 에디 아이콘은 이것과 같은 그림이라 넣지 않는다
EQUIP = "UI/UIToolTip.img/Item/Equip/"
TOOLTIP = {
    **{f"{EQUIP}frame/common/{part}": f"Tooltip/{part}.png" for part in ("top", "mid", "btm", "line")},
    **{f"{EQUIP}frame/common/category/{part}": f"Tooltip/category-{part}.png" for part in "wce"},
    **{f"{EQUIP}textIcon/starForce/{part}": f"Tooltip/star-{part}.png" for part in ("star", "empty", "blue")},
    **{f"{EQUIP}textIcon/potential/{part}/{grade}": f"Tooltip/{part}-{grade}.png"
       for part in ("title", "detail") for grade in ("rare", "epic", "unique", "legendary")},
    f"{EQUIP}itemIcon/base": "Tooltip/icon.png",
    f"{EQUIP}imgFont/atkPow/equipped": "Tooltip/equipped.png",
}
# 강화 메뉴의 스타포스. 스타캐치 미니게임의 별이다
MENU = {"UI/UIWindow4.img/enchantUI/miniGame/star/STAR": "starforce.png"}
EXTRA = {**GUILD_TABS, **TOOLTIP, **MENU}
if len(sys.argv) == 2:
    folder = Path(sys.argv[1])
    sources = TARGET / "sources.json"
    items = json.loads(sources.read_text(encoding="utf-8"))
    for entry in json.loads((folder / "manifest.json").read_text(encoding="utf-8-sig")):
        node = entry["path"]
        number = node.removeprefix("UI/Login.img/CharSelect/selectedWorld/icon/")
        if number.isdecimal() and int(number) <= 57:
            file = f"World/{number}.png"
        elif node in EXTRA:
            file = EXTRA[node]
        else:
            continue
        (TARGET / file).parent.mkdir(exist_ok=True)
        image = Image.open(folder / entry["file"]).convert("RGBA")
        image.resize((image.width * SCALE, image.height * SCALE), Image.Resampling.NEAREST).save(TARGET / file, optimize=True)
        if not any(item["file"] == file for item in items):
            items.append({"file": file, "path": node})
    sources.write_text(json.dumps(items, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    sys.exit()

count = 0
for pattern in SPRITES:
    for path in sorted(SOURCE.glob(pattern)):
        if path.parent.name == "Events" and path.stem in KEEP:
            continue
        image = Image.open(path).convert("RGBA")
        size = (image.width * SCALE, image.height * SCALE)
        image.resize(size, Image.Resampling.NEAREST).save(TARGET / path.relative_to(SOURCE), optimize=True)
        count += 1
print(f"{count} sprites x{SCALE}")
