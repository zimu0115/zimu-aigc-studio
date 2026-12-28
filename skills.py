"""你在 Codex 里装的、做的 skill，换到反重力或 Claude 也能用：缺哪个就装哪个。
装的是链接，不是复制：在 Codex 里改了，另一边自动跟着变。对方已有同名的，一律不动。"""
import os, re, threading
from pathlib import Path
HOME = Path(os.environ.get('ZIMU_SKILL_HOME') or Path.home())
FROM = ('.codex/skills', '.agents/skills')                                  # Codex 从这两处读
TO = {'agy': '.gemini/config/skills', 'claude': '.claude/skills'}           # 装到哪
SEES = {'agy': ('.gemini/config/skills', '.agents/skills'), 'claude': ('.claude/skills',)}      # 它自己本来就会读哪

LOCK = threading.Lock()                                                     # 开机检查和手动切换可能同时发生
def title(d):
    """skill 的正式名字写在 SKILL.md 开头，文件夹名不一定一样。"""
    try: m = re.search(r'^name:\s*["\']?([^"\'\n]+)', (d / 'SKILL.md').read_text('utf-8', 'replace')[:3000], re.M)
    except OSError: return d.name
    return m[1].strip() if m else d.name
def rows(places):
    out = {}
    for p in places:
        folder = HOME / p
        for d in sorted(folder.iterdir()) if folder.is_dir() else []:
            if not d.name.startswith('.') and (d / 'SKILL.md').is_file(): out.setdefault(title(d), d)      # 点开头的是 Codex 自带的，不搬
    return out
def share(k):
    """返回（你一共有几个，这次新装了哪些，没装上的）。"""
    if k not in TO: return dict(all=[], added=[], bad=[])
    with LOCK: return put(k)
def put(k):
    mine, have, added, bad = rows(FROM), rows(SEES[k]), [], []; folder = HOME / TO[k]
    for name, d in mine.items():
        if name in have: continue
        spot = folder / d.name
        try:
            if spot.exists() or spot.is_symlink(): raise FileExistsError                 # 同名但内容不一样：不覆盖
            folder.mkdir(parents=True, exist_ok=True); spot.symlink_to(d.resolve(), target_is_directory=True); added.append(name)
        except OSError: bad.append(name)
    return dict(all=list(mine), added=added, bad=bad)
