"""Convert reviewed Korean legendary search rows to compact numeric distributions."""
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
        if '무시' in name: return 'ignore'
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

data = {}
for key in sorted(set(x['table'] for x in json.loads((ROOT/'items.json').read_text('utf8')))):
    for kind in ['black', 'addi']:
        rows = json.loads((SOURCE/f'{kind}-4-{key}.json').read_text('utf8'))
        if len(rows) != 3: raise ValueError(key)
        data[f'{kind}-{key}'] = [distribution(row) for row in rows]
(ROOT/'rates.json').write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
