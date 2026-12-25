"""Convert reviewed Korean potential search rows to compact numeric distributions."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / 'packages/core/src/assistant'
SOURCE = Path(sys.argv[1])
NAMES = {'STR':'힘','DEX':'덱','INT':'인','LUK':'럭','올스탯':'올','공격력':'공','마력':'마',
         '보스 몬스터 데미지':'보','몬스터 방어율 무시':'방','최대 HP':'HP',
         '메소 획득량':'메','아이템 드롭률':'드','크리티컬 데미지':'크','스킬 재사용 대기시간':'쿨'}

def option(name):
    if name.startswith('<쓸만한'): return 'skill'
    if name.startswith('피격 후 무적'): return 'invincible'
    if name.startswith('피격 시'):
        # 최대 두 줄 제한은 비율로 무시하는 옵션에만 있다.
        if re.search(r'데미지의 \d+% 무시', name): return 'ignore'
        if name.endswith('의 데미지 무시'): return 'other'
        if '무적' in name: return 'chance'
        raise ValueError(name)
    match = re.fullmatch(r'(.+) [+-](\d+)(%|초)', name)
    if match and match[1] in NAMES:
        return NAMES[match[1]] + match[2]
    return 'other'

def distribution(row):
    result = {}
    for name, percent in row:
        key = option(name)
        value = float(percent.removesuffix('%'))
        if not 0 < value <= 100: raise ValueError(percent)
        result[key] = round(result.get(key, 0) + value, 10)
    if abs(sum(result.values()) - 100) > 0.002: raise ValueError(row)
    return result

# 확률표 종류와 결과 등급. black·addi는 메소와 블랙·화이트 에디셔널 큐브가 함께 쓴다.
GRADES = {'black': 4, 'addi': 4, 'gold': 4, 'silver': 3, 'bronze': 2}
def load(kind, part, level):
    path = SOURCE/f'{kind}-{GRADES[kind]}-{part}-{level}.json'
    if not path.exists(): return None
    rows = json.loads(path.read_text('utf8'))
    if len(rows) != 3: raise ValueError(path.name)
    return [distribution(row) for row in rows]

# 120~200과 201 이상은 구간 안에서 표가 같다. 그 아래는 목록에 있는 장비의 레벨만 쓴다.
bracket = lambda level: 100 if level < 120 else 200 if level <= 200 else 250
items = [tuple(map(int, x['table'].split('-'))) for x in json.loads((ROOT/'items.json').read_text('utf8'))]
keys = {(part, level) for part in range(1, 21) for level in (200, 250)} | {(p, bracket(l)) for p, l in items}
tables, index = [], {}
for part, level in sorted(keys):
    for kind in GRADES:
        rows = load(kind, part, level)
        if rows is None: continue  # 공식 페이지에 표가 없는 구간
        if rows not in tables: tables.append(rows)
        index[f'{kind}-{part}-{level}'] = tables.index(rows)
# 받아 둔 다른 레벨의 표가 모두 자기 구간의 표와 같은지 확인한다.
for path in SOURCE.glob('*-*-*-*.json'):
    kind, grade, part, level = path.stem.split('-')
    if GRADES.get(kind) != int(grade): continue
    key = f'{kind}-{part}-{bracket(int(level))}'
    if int(level) >= 120 or (int(part), int(level)) in items:
        if load(kind, part, level) != tables[index[key]]: raise ValueError(path.name)
text = json.dumps({'index': index, 'tables': tables}, ensure_ascii=False, indent=1)
text = re.sub(r'\{\s+("[^{}]*?)\s+\}', lambda m: '{' + re.sub(r'\s*\n\s*', ' ', m[1]) + '}', text)
(ROOT/'rates.json').write_text(text+'\n', encoding='utf8', newline='\n')
