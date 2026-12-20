"""Score only local, packaged English. No user input enters the build."""
import json
from collections import defaultdict
from pathlib import Path
from pronunciada.core import phones_for

def bucket(s):
    h = 0x811C9DC5
    for b in s.encode("utf8"):
        h = ((h ^ b) * 0x01000193) & 0xffffffff
    return f"{h:08x}"[:2]

business=json.loads(Path("src/study/business.json").read_text())
work=json.loads(Path("src/study/work.json").read_text())
groups=defaultdict(set)
for pair in work.values():
    text=pair.split("｜")[0].strip()
    groups[bucket(text)].add(text)
words=set()
for f in Path('public/atlas/entries').glob('*.json'):
    for e in json.loads(f.read_text()):
        words.add(e['w'].strip())
        for text in [e['w'], *[s.split('｜')[0] for s in e['col']+business.get(e['id'],[])], *[x['en'] for x in e['ex']]]:
            text=text.strip()
            groups[bucket(text)].add(text)
out=Path("public/pronunciation/targets")
out.mkdir(parents=True,exist_ok=True)
count=0
missing=[]
for k, texts in sorted(groups.items()):
    table={}
    for text in sorted(texts):
        target=phones_for(text,'en')
        if target['words']: table[text]=target
        else: missing.append(text)
    count+=len(table)
    (out/(k+'.json')).write_text(json.dumps(table,ensure_ascii=False,separators=(',',':')))
print(count,'scoring targets;',len(words),'words;',len(missing),'unavailable',missing[:8])
assert len(words)>=7200 and count>44000 and not words.intersection(missing)
