"""成果文件夹：全工作台一个总位置，只在设置里改。项目文件夹：每个项目在里面占一个，只能在成果文件夹里面挪（spot），放到外面要用户再确认（out）。
每个项目的文件夹里，按「剧本、资产、调色、提示词、视频、剪辑」自动整理好。
图和视频只存一份：成果文件夹里看到的，和软件自己用的，是同一个文件的两个名字（硬链接），不会多占地方。
所以在里面改名、删掉都不会弄坏项目。总位置在别的硬盘上时做不到两个名字，软件会在 Mac 上留一份，拔掉硬盘也能照常用。"""
import filecmp, hashlib, json, os, re, shutil, subprocess, threading, time
from pathlib import Path
import system
import picks, script, talk
from core import BRAND, DATA, OUT, PROGRAM, SOLO, Trouble, copy, free, read, safe, tool, uid, write

NAME = '子牧资产成果' if SOLO else '子牧AIGC成果'
HOME = Path(os.environ.get('ZIMU_RESULTS') or OUT.parent)                        # 默认放在「影片」里
MEDIA = DATA / '素材'; NOTES = DATA / '成果记录'; PAPER = DATA / '剧本文稿'; ITEMS = DATA / '项目.json'
STEPS = dict(asset='资产', color='调色') if SOLO else dict(script='1 剧本', asset='2 资产', color='3 调色', prompt='4 提示词', video='5 视频', film='6 剪辑')
KINDS = {0: '人物', 1: '场景', 2: '道具', 3: '音色'}; FILMS = ('.mp4', '.mov', '.m4v', '.webm')
FINAL, REF, WORK, BEFORE, TAKES = '定稿', '参考图', '过程图', '超分前原图', '过程版本'
LOCK = threading.RLock()

def root():
    """全工作台的总位置。用户在设置里改过就用那个。"""
    r = (read(ITEMS) or {}).get('root'); return Path(r) if r else HOME / NAME
def base_of(p, top=None):
    """这个项目的文件夹。folder 是旧版本里单独指定过的、或正在搬的，照旧用它。top：假如总位置换成这里。"""
    if p.get('folder') and top is None: return Path(p['folder'])
    return (Path(p['out']) if p.get('out') else (top or root()) / p.get('spot', '')) / safe(p['name'])
def there(p):
    if p.get('folder') or p.get('out'): return Path(p.get('folder') or p['out']).is_dir()
    r = root(); return r.is_dir() or r == HOME / NAME and HOME.is_dir()
def ready(p):
    if not there(p) and p.get('out'): raise Trouble('找不到「%s」的项目文件夹。如果在移动硬盘上，请先插上；也可以点左下角「项目文件夹」右边的小图标，放回成果文件夹里。' % p['name'])
    if not there(p): raise Trouble('找不到成果文件夹「%s」。如果在移动硬盘上，请先插上；也可以在「设置」里重新选一个。' % (p.get('folder') or root()))
    return base_of(p)
def check(to, items):
    """选的总位置能不能用。返回要记下来的位置，默认位置记空。"""
    if not to: return ''
    d = Path(to).expanduser().resolve()
    if not d.is_dir(): raise Trouble('这个文件夹不存在，请换一个。')
    if d == (HOME / NAME).resolve(): return ''
    return str(usable(d, items))
def usable(d, items):
    for own in (DATA, OUT):
        if d == own.resolve() or own.resolve() in d.parents: raise Trouble('这里是软件自己用的文件夹，请换一个。')
    if system.WIN and PROGRAM.parent in (d, *d.parents) or any(x.suffix == '.app' for x in (d, *d.parents)): raise Trouble('不能放在软件里面，请换一个。')
    for o in items:
        b = base_of(o).resolve(); inside = [b / s for s in STEPS.values()] if o.get('folder') else [b]
        inside += [x for w, only in o.get('was', []) for x in ([Path(w).resolve() / s for s in STEPS.values()] if only else [Path(w).resolve()])]
        if any(d == x or x in d.parents for x in inside): raise Trouble('这里是「%s」自己的文件夹，请选它外面的位置。' % o['name'])
    try: test = d / ('.' + uid()); test.write_text(''); test.unlink()
    except OSError: raise Trouble('这个文件夹不能写入，请换一个。') from None
    return d
def filled(d):
    """里面有没有真的文件。只有空文件夹（比如上次没搬成留下的）不算。"""
    try: return d.is_dir() and any(x.name != '.DS_Store' and (x.is_symlink() or not x.is_dir()) for x in d.rglob('*'))
    except OSError: return True
def foreign(d):
    """那里已经有一个同名文件夹，而且不是工作台建的。不能占用，否则以后搬家、删除会带走用户自己的东西。"""
    return filled(d) and not any((d / s).is_dir() for s in STEPS.values())
def clash(p, items):
    """两个项目的文件夹不能一个套着另一个，也不能套住成果文件夹。返回挡路的是谁。"""
    low = lambda d: Path(str(d.resolve()).lower()); b, r = low(base_of(p)), low(root())
    if b == r or b in r.parents: return '成果文件夹'
    return next((o['name'] for o in items if o.get('id') != p.get('id') for x in [low(base_of(o))] if b == x or b in x.parents or x in b.parents), '')
def nook(p, to, items):
    """项目文件夹想放到 to 里面。在成果文件夹里就记相对位置，换总位置时跟着走；在外面就记完整位置。"""
    q = {k: v for k, v in p.items() if k not in ('folder', 'whole', 'spot', 'out', 'was')}
    if to:
        d = Path(to).expanduser().resolve(); r = root().resolve()
        if not d.is_dir(): raise Trouble('这个文件夹不存在，请换一个。')
        if d != r: usable(d, items); q.update(spot=str(d.relative_to(r))) if r in d.parents else q.update(out=str(d))
    b = base_of(q); hit = clash(q, items); same = b.resolve() == base_of(p).resolve()
    if hit: raise Trouble('这里会和「%s」的文件夹套在一起，请换一个位置。' % hit)
    if not same and filled(b): raise Trouble('那里已经有一个叫「%s」的文件夹，里面有东西。请换一个位置。' % b.name)
    return q, b, same
def rename(p, name):
    """改项目名：成果文件夹跟着改名；旧版本里单独指定的文件夹不动。调用的人会存档。"""
    with LOCK:
        old, first = base_of(p), p.get('first') or p['name']; new = base_of(dict(p, name=name)); note = ledger(p, old)
        if old != new and not (new.exists() and old.exists() and new.samefile(old)) and foreign(new): raise Trouble('项目文件夹旁边已经有一个叫「%s」的文件夹，里面是别的东西。请换一个名称。' % new.name)
        if old != new and old.is_dir() and (not new.exists() or new.samefile(old)): old.rename(new); note.is_file() and os.replace(note, ledger(p, new))
        p.update(name=name, first=first)                                       # first：预演视频的原件一直在最初那个名字的文件夹里
def shown(d):
    home = str(Path.home()); names = {'Movies': '影片', 'Videos': '视频', 'Desktop': '桌面', 'Documents': '文稿', 'Downloads': '下载', 'Pictures': '图片'}; d = Path(d)
    return ' › '.join([names.get(x, x) if i == 0 else x for i, x in enumerate(d.relative_to(home).parts)] if str(d).startswith(home + os.sep) else [x for x in d.parts if x not in ('/', 'Volumes')])
def place(p=None):
    """给界面看：总位置在哪；带上项目，就再说这个项目的文件夹在哪。"""
    r = root(); behind = sum(bool(o.get('folder') or any(Path(d).is_dir() for d, _ in o.get('was', []))) for o in (read(ITEMS) or {}).get('items', []))      # 还有几个项目的旧文件留在别处
    out = dict(behind=behind, root=str(r), rootShow=shown(r), rootName=r.name, custom=r != HOME / NAME, ok=r.is_dir() or r == HOME / NAME and HOME.is_dir())
    out['away'] = sum(bool(o.get('out')) for o in (read(ITEMS) or {}).get('items', []))                                   # 有几个项目放在成果文件夹外面
    if p: d = base_of(p); out.update(moved=bool(p.get('out') or p.get('spot')), outside=bool(p.get('out')), project=p['id'], title=p['name'], path=str(d), show=shown(d), name=d.name, apart=bool(p.get('folder')), ok=there(p))
    return out

# ---- 每一步该有哪些文件。返回 {相对位置: 原件路径 或 文字}；None 表示这一步读不到，原来整理好的先不动 ----
def book(path):
    """读存档。文件在却读不出来时报错，绝不能当成空的，不然会把整理好的都清掉。"""
    v = read(path)
    if v is None and Path(path).exists(): raise Trouble('存档暂时读不到：' + Path(path).name)
    return v or {}
class Box(dict):
    def put(self, rel, value):
        p = Path(rel); n = 2; low = {k.lower() for k in self}
        while str(rel).lower() in low: rel = str(p.with_name('%s_%d%s' % (p.stem, n, p.suffix))); n += 1
        self[str(rel)] = value
def scripts(p):
    out = Box(); t = book(DATA / '讨论.json').get(p['id'])
    if t and t['scenes']: out.put('入选剧本.md', talk.script_text(t, p['name']))
    if t and (t['msgs'] or t['brain'].strip()): out.put('剧本讨论.md', talk.chat_text(t, p['name']))
    if not p.get('script'): return out
    d = book(DATA / '剧本.json').get('drafts', {}).get(p['script'])
    if not d: return None
    d = d['data']; f = PAPER / (safe(p['script']) + '.md'); text = f.read_text('utf-8') if f.is_file() else d.get('sourceText') or d.get('intro') or ''
    if text.strip(): out.put('剧本.md', text)
    for s in d.get('shots', []):
        for n, k in enumerate((s.get('storyboardImages') or [])[:1]):
            try: src = script.board(k)
            except Trouble: continue
            out.put('分镜图/镜%s%s' % (safe(s.get('id') or '未编号'), src.suffix or '.jpg'), src)
        src = script.move_file(s.get('moveRef'))
        if src: out.put('运镜参考/镜%s%s' % (safe(s.get('id') or '未编号'), src.suffix), src)
    d = OUT / safe(p.get('first') or p['name']) / '预演'
    for f in sorted(d.iterdir()) if d.is_dir() else []:
        if f.suffix.lower() in FILMS: out.put('预演视频/' + f.name, f)
    return out
def assets(p):
    if not p.get('asset'): return {}
    pr = next((x for x in book(DATA / '资产.json').get('projects', []) if x['id'] == p['asset']), None)
    if not pr: return None
    out = Box(); lines = []; toned = picks.tones(dict(projects=[pr]), pr['id'], book(DATA / '调色.json'), p.get('color')) if p.get('color') else {}
    for x in pr.get('assets', []):
        kind = KINDS.get(x.get('type'), '其他'); name = safe(x['name']); looks = {k['id']: k for k in x.get('looks') or []}; main = {x.get('final'), x.get('portraitFinal'), *(k.get(w) for k in looks.values() for w in ('final', 'face')), *(x.get('more') or []), *(i for k in looks.values() for i in k.get('more') or [])} - {None, ''}; done = False; n = 0
        for m in x.get('items') or []:
            if not m.get('file') or m.get('template'): continue
            src = MEDIA / Path(m['file']).name; what = safe(m.get('output') or '', ''); ref = m.get('kind') == '参考'; full = name + ('_' + safe(looks[m['look']]['name']) if m.get('look') in looks else '') + ('_' + what if what and not ref else '')
            tone = toned.get(m['id']) and Path(toned[m['id']][1]['path'])                    # 调好色并定稿的，定稿里放调好色的那张；原来那张放进过程图
            if m['id'] in main and not m.get('archived'):
                done = True; out.put('%s/%s/%s%s' % (FINAL, kind, full, (tone or src).suffix), tone or src)
                if tone: out.put('%s/%s/%s_调色前%s' % (WORK, kind, full, src.suffix), src)
            else: n += 1; out.put('%s/%s/%s%s_%02d%s' % (REF if ref else WORK, kind, '已收起/' if m.get('archived') else '', full, n, src.suffix), src)
            for f in dict.fromkeys([m.get('raw'), *(m.get('ups') or [])]):       # 超分前的那张，也算过程图
                if f and Path(f).name != src.name: old = MEDIA / Path(f).name; out.put('%s/%s/%s_超分前%s' % (WORK, kind, full, old.suffix), old)
        lines.append((x.get('type', 9), '- **%s**（%s）%s' % (x['name'], '已定稿' if done else '还没定稿', re.sub(r'\s+', ' ', str(x.get('description') or '')))))
    if lines: out['资产清单.md'] = '# %s · 资产清单\n' % p['name'] + ''.join('\n## %s\n\n%s\n' % (KINDS.get(k, '其他'), '\n'.join(t for c, t in lines if c == k)) for k in sorted({k for k, _ in lines}))
    return out
def colors(p):
    if not p.get('color'): return {}
    db = book(DATA / '调色.json'); images = {i['id']: i for i in db.get('images', [])}; out = Box()
    own = next((x for x in db.get('projects') or [] if x['id'] == p['color']), None)
    if own is None: return None
    for k in own.get('refs') or []:
        if (images.get(k) or {}).get('path'): f = Path(images[k]['path']); out.put('%s/%s%s' % (REF, safe(Path(images[k].get('name') or f.name).stem), f.suffix), f)
    for a in db.get('assets', []):
        if a.get('project') != p['color']: continue
        name = safe((a.get('relay') or {}).get('name') or a.get('name') or '图片')
        for v in a.get('versions', []):
            im = images.get(v.get('image')) or {}; old = images.get(v.get('before')) or {}
            if v.get('removed') or v.get('trial') or not im.get('path') or v.get('label') in ('原图', '参考图') and not v.get('star') and not old: continue
            if old.get('path'): f = Path(old['path']); out.put('%s/%s_%s%s' % (BEFORE, name, safe(v.get('label') or '调色'), f.suffix), f)      # 超分后的顶替了原位置，原来那张收在这里
            f = Path(im['path']); out.put('%s/%s_%s%s' % (FINAL if v.get('star') else WORK, name, safe(picks.label(v)), f.suffix), f)
    return out
def plan(p):
    if not p.get('video'): return []
    t = book(DATA / '视频/编辑内容.json').get('writerScriptV2:' + p['video'])
    return (json.loads(t) if isinstance(t, str) else t or {}).get('parts') or []
def part_name(n, d): return '第%02d段 %s' % (n, safe(re.sub(r'^第\d+段\s*', '', str(d or '')), '未命名'))
def title(x):
    """段名和页面上一致：先用提示词里的，没写就用剧本里这一段第一镜的名字。"""
    m = re.search(r'^###[^\n｜]*｜([^\n]+)', x.get('text') or '', re.M); return (x.get('draft') or {}).get('title') or (m[1].strip() if m else '')
def prompts(p):
    out = Box(); whole = []
    for n, x in enumerate(plan(p), 1):
        d = x.get('draft') or {}; text = (d.get('prompt') or '').strip()
        if not text: continue
        name = part_name(n, title(x)); used = '、'.join('%s %s' % (s.get('label') or '', re.sub(r' · .*', '', s.get('name') or '')) for s in d.get('slots') or [])
        fits = d.get('model') or ''; out.put(name + (safe('（适用 %s）' % fits) if fits else '') + '.txt', text + '\n')
        whole.append('## %s（%s）\n\n%s%s%s' % (name, '，'.join(t for t in ('适用 ' + fits if fits else '', '%s 秒' % d['duration'] if d.get('duration') else '', '已定稿' if x.get('done') else '还没定稿') if t), '参考图：%s\n\n' % used if used else '', '**分镜**\n\n%s\n\n**提示词**\n\n' % d['storyboard'].strip() if (d.get('storyboard') or '').strip() else '', text))
    if p.get('video'):
        logs=book(DATA / '视频/state.json').get('jobs',{})
        for jobid,j in logs.items():
            if j.get('project')!=p['video'] or j.get('deletedAt') or not j.get('submittedPrompt'):continue
            rows=[str(j.get('title') or '视频')+'　'+str(j.get('provider') or '')+' · '+str(j.get('model') or ''),'任务　'+str(jobid)]
            for r in j.get('referenceMedia') or []:
                rows.append('%s　%s%s　%s' % (r.get('label',''),r.get('name',''),(' · '+str(r['duration'])+'秒') if r.get('duration') else '',r.get('id','')))
            rows.extend(['','实际提交稿',j['submittedPrompt']])
            out.put('实际提交稿/'+safe(str(j.get('title') or '视频')+'-'+str(jobid)[:12])+'.txt','\n'.join(rows)+'\n')
    if whole: out['全部提示词.md'] = '# %s · 视频提示词\n\n' % p['name'] + '\n\n'.join(whole) + '\n'
    return out
def videos(p):
    if not p.get('video'): return {}
    db = book(DATA / '视频/state.json'); out = Box(); marks = db.get('assets') or {}; at = {x.get('scene'): (n, title(x)) for n, x in enumerate(plan(p), 1) if x.get('scene')}
    if p['video'] not in (db.get('projects') or {}): return None
    for j in sorted((db.get('jobs') or {}).values(), key=lambda j: j.get('created') or ''):
        if j.get('project') != p['video'] or j.get('kind') != 'video' or j.get('deletedAt') or not j.get('videos') or not Path(j['out']).is_dir(): continue
        f = next((f for f in sorted(Path(j['out']).iterdir()) if f.suffix.lower() in FILMS), None); star = any((marks.get(v) or {}).get('approved') for v in j['videos'])
        if f: name = part_name(*at[j['sceneId']]) if j.get('sceneId') in at else safe(j.get('title') or '视频'); out.put('%s/%s_第%s版%s' % (FINAL if star else TAKES, name, j.get('version') or 1, f.suffix), f)
    return out
def films(p):
    out = Box(); d = DATA / '剪辑' / p['id']
    for t in (book(DATA / '剪辑.json').get(p['id']) or {}).get('takes', []): out.put('成片_第%d版.mp4' % t['n'], d / t['file'])
    return out
MAKERS = dict(script=scripts, asset=assets, color=colors, prompt=prompts, video=videos, film=films)

# ---- 整理 ----
def stamp(f): s = Path(f).stat(); return [s.st_size, s.st_mtime_ns]
def cloud(d):
    """iCloud 和各种网盘会自己搬动文件，那里不用「两个名字」，改放一份克隆。"""
    if system.WIN: return any(Path(os.environ[k]) in (Path(d), *Path(d).parents) for k in ('OneDrive', 'OneDriveConsumer', 'OneDriveCommercial') if os.environ.get(k))
    home = Path.home(); d = Path(d); sync = home / 'Library/Mobile Documents/com~apple~CloudDocs'
    return any(home / 'Library' / x in d.parents for x in ('Mobile Documents', 'CloudStorage')) or any(home / x in (d, *d.parents) and (sync / x).exists() for x in ('Desktop', 'Documents'))
def linkable(src, base):
    """只有软件自己存的原件才这样放；用户从别处导入的原图不去碰它。"""
    src = Path(src); return (DATA in src.parents or OUT in src.parents) and src.stat().st_dev == base.stat().st_dev and not cloud(base)
def put(value, dest, link=True):
    """先写到旁边再改名，不会留下半个文件。返回是不是和原件同一个文件。"""
    dest.parent.mkdir(parents=True, exist_ok=True); tmp = dest.with_name('.' + uid() + '.tmp'); one = False
    try:
        if isinstance(value, str): tmp.write_text(value, 'utf-8')
        else:
            if link:
                try: os.link(value, tmp); one = True
                except OSError: pass
            if not one: copy(value, tmp)
        os.replace(tmp, dest); return one
    finally: tmp.unlink(missing_ok=True)
def ledger(p, base): return NOTES / ('%s-%s.json' % (p['id'], hashlib.sha1(str(base).encode()).hexdigest()[:8]))
def seen(p, src, step=''):
    """只翻记录，不整理：这个原件在成果文件夹里是哪个文件。调好色的定稿在「资产」和「调色」里都有，step 说先指哪一边。"""
    base = base_of(p); old = read(ledger(p, base), {}); hits = [k for k, e in old.items() if e['sig'].startswith(str(src) + '|') and (base / e['at']).is_file()]
    k = next((k for k in hits if k.startswith(STEPS.get(step, '?') + '/')), hits[0] if hits else None); return k and base / old[k]['at']
def twin(p, src, step=''):
    """软件里的一个原件，在成果文件夹里对应的那一份；文件夹找不到、或没整理进去时返回 None。"""
    try: sync(p)
    except (Trouble, OSError): return None
    return seen(p, src, step)
def visible(src, tidy=True, step=''):
    """「在访达中显示」用：一律指给用户看成果文件夹里的那个文件。先看正开着的项目，再看别的。"""
    db = read(ITEMS) or {}; rows = sorted(db.get('items', []), key=lambda p: p['id'] != db.get('current'))
    src = Path(src); hit = tidy and rows and twin(rows[0], src, step) or next((f for f in (seen(p, src, step) for p in rows) if f), None)
    if hit or not src.is_file() or src.suffix.lower() in FILMS or MEDIA in src.parents: return hit or src
    same = MEDIA / (hashlib.sha256(src.read_bytes()).hexdigest()[:32] + src.suffix.lower())      # 生图任务、调色页手里的是同一张图的另一份，按内容找回来
    return visible(same, False, step) if same.is_file() else src
def sweep(d):
    """只收掉因此空出来的那一层，用户自己建的空文件夹不碰；六个子文件夹一直留着。"""
    while d.name not in STEPS.values() and d != d.parent:
        try:
            if [x.name for x in d.iterdir()] == ['.DS_Store']: (d / '.DS_Store').unlink()      # 访达自己放的小文件，不算内容
            d.rmdir()
        except OSError: break
        d = d.parent
def sync(p):
    """把一个项目整理到最新。只碰自己放进去、而且没被人改过的文件；用户自己放的、改过的，一律不动。
    记录里的 at 一般是相对位置；选过「不迁移」的旧文件记的是完整位置，继续留在原处用。"""
    with LOCK:
        base = ready(p); base.mkdir(parents=True, exist_ok=True); note = ledger(p, base); old = read(note, {}); new = {}; left = set()
        for x in STEPS.values(): (base / x).mkdir(exist_ok=True)               # 六个子文件夹一直都在
        same = lambda e: (base / e['at']).is_file() and stamp(base / e['at']) == e['mark']                    # 还是我放的那份，没人改过
        far = lambda e: os.path.isabs(e['at'])
        for step, folder in STEPS.items():
            mine = {k: e for k, e in old.items() if k.startswith(folder + '/')}
            try: want = MAKERS[step](p)
            except (Trouble, OSError, ValueError, KeyError, TypeError) as e: print('整理成果：', p['name'], step, repr(e), flush=True); want = None
            if want is None: new.update(mine); continue
            for rel, value in want.items():
                rel = folder + '/' + rel; e = mine.pop(rel, None); words = isinstance(value, str)
                if words: sig = hashlib.sha1(value.encode()).hexdigest()
                elif Path(value).is_file(): sig = '%s|%s' % (value, stamp(value))
                else:
                    if e: new[rel] = e
                    continue
                link = not words and linkable(value, base)
                if e and e['sig'] == sig and far(e) and not Path(e['at']).parent.is_dir(): new[rel] = e; continue     # 旧位置的硬盘没插，先等着
                if e and e['sig'] == sig and (base / e['at']).is_file():
                    if link and not far(e) and not e.get('apart') and same(e) and not (base / e['at']).samefile(value):    # 旧版本放的是另存的一份，换成同一个文件
                        e = dict(e, apart=not put(value, base / e['at'])); e['mark'] = stamp(base / e['at'])
                    new[rel] = e; continue
                mineown = e and same(e) and not far(e); dest = base / (e['at'] if mineown else rel)
                if dest.exists() and not mineown:
                    twin = dest.is_file() and (dest.read_bytes() == value.encode() if words else filecmp.cmp(value, dest, shallow=False))
                    if twin: new[rel] = dict(at=str(dest.relative_to(base)), sig=sig, mark=stamp(dest)); continue
                    dest = free(dest)
                if e and far(e) and same(e) and not words: mine['·' + rel] = e       # 换了内容的旧文件，等下一起收走
                one = put(value, dest, link); new[rel] = dict(at=str(dest.relative_to(base)), sig=sig, mark=stamp(dest), **({} if words or one else dict(apart=True)))
            for e in mine.values():                                               # 取消定稿、删掉的：只收走这里的名字，原件还在软件里
                f = base / e['at']
                if same(e) and not any(x['at'] == e['at'] for x in new.values()): f.unlink(); left.add(f.parent)
        for d in left: sweep(d)
        if new != old: write(note, new)
        return base
def folder(p, step=None):
    base = sync(p); return base / STEPS[step] if step in STEPS else base

# ---- 换总位置 ----
def carry(pairs, note):
    """把一批文件搬过去：[(原来的, 新的)]。中途出错就全部放回，不会一半在这边一半在那边。"""
    done = []; far = [a for a, b in pairs if a.lstat().st_dev != near(b).stat().st_dev]
    if far:
        need = sum(a.lstat().st_size for a in far); left = shutil.disk_usage(near(pairs[0][1])).free
        if need * 1.02 + 2e8 > left: raise Trouble('新位置的空间不够：要 %.1f GB，只剩 %.1f GB。' % (need / 1e9, left / 1e9))
    try:
        for n, (a, b) in enumerate(pairs, 1):
            b.parent.mkdir(parents=True, exist_ok=True)
            if a in far:
                note('正在搬 %d/%d' % (n, len(pairs))); done.append((a, b, True)); shutil.copy2(a, b, follow_symlinks=False)
                if a.lstat().st_size != b.lstat().st_size: raise OSError('没有写完整：' + b.name)
            else: os.rename(a, b); done.append((a, b, False))
    except OSError as e:
        for a, b, copied in reversed(done):
            if copied: b.unlink(missing_ok=True)
            else: a.parent.mkdir(parents=True, exist_ok=True); os.rename(b, a)
        raise Trouble('没有搬成功，文件都还在原来的位置：%s' % (e.strerror or e)) from None
    for a, b, copied in done:
        if copied: a.unlink()                                                    # 全部写完、核对过大小，才删旧的
def near(d):
    d = Path(d)
    while not d.exists(): d = d.parent
    return d
def move(p, old, apart, new, note=lambda t: None, was=()):
    """一个项目整个搬到新位置，用户自己放在里面的文件也一起走。apart：旧版本单独指定的文件夹，只搬六个子文件夹。
    was：以前选「不迁移」时留下的旧位置，这次一起带上。"""
    book_ = read(ledger(p, old), {}); mine = {str(old / e['at']): k for k, e in book_.items()}; same = {k: (old / e['at']).is_file() and stamp(old / e['at']) == e['mark'] for k, e in book_.items()}
    files, dirs, pairs, taken, gone = [], [], [], set(), []
    for home, only in [(old, apart)] + [(Path(d), o) for d, o in was]:
        if home == new or not home.is_dir(): continue
        for t in [home / s for s in STEPS.values()] if only else [x for x in home.iterdir() if x != new and x not in new.parents]:
            if t.is_dir() and not t.is_symlink(): dirs += [(home, d) for d in (t, *t.rglob('*')) if d.is_dir() and not d.is_symlink()]; files += [(f, new / f.relative_to(home)) for f in t.rglob('*') if f.is_symlink() or not f.is_dir()]
            elif t.is_symlink() or t.exists(): files.append((t, new / t.relative_to(home)))
    at = {}
    for a, b in files:
        if a.name == '.DS_Store': gone.append(a); continue
        k = mine.get(str(a))
        if a == b:                                                               # 本来就留在要搬去的地方，不用动
            at[k] = b; continue
        if b.exists() and b.is_file() and a.is_file() and filecmp.cmp(a, b, shallow=False): gone.append(a)
        else:
            n = 2; want = b
            while b.exists() or b in taken: b = want.with_name('%s_%d%s' % (want.stem, n, want.suffix)); n += 1
            taken.add(b); pairs.append((a, b))
        if k: at[k] = b
    if pairs: carry(pairs, note)
    for a in gone: a.unlink(missing_ok=True)
    for home, d in dirs: (new / d.relative_to(home)).mkdir(parents=True, exist_ok=True)
    for d in sorted((d for _, d in dirs), key=lambda d: -len(d.parts)):
        try: d.rmdir()
        except OSError: pass
    for home, only in [(old, apart)] + [(Path(d), o) for d, o in was]:
        try: only or home == new or home.rmdir()
        except OSError: pass
    write(ledger(p, new), {k: dict({x: y for x, y in e.items() if x != 'apart'}, at=str(at[k].relative_to(new)), mark=stamp(at[k]) if same[k] else e['mark']) if k in at and at[k].exists() else e for k, e in book_.items()})
    if ledger(p, old) != ledger(p, new): ledger(p, old).unlink(missing_ok=True)
def back_in(p, top):
    """成果文件夹换到了把它也包进去的地方：它就不再算「在外面」。"""
    o = p.get('out') and Path(p['out']).resolve(); t = top.resolve()
    if o and (o == t or t in o.parents): del p['out']; o != t and p.update(spot=str(o.relative_to(t)))
def nest(projects, pid, to, sure=False, note=lambda t: None):
    """只挪一个项目的文件夹，里面的文件一起走。to 为空就是放回成果文件夹。要放到外面，必须是用户再确认过的（sure）。"""
    with LOCK:
        db = projects.load(); p = next((x for x in db['items'] if x['id'] == pid), None)
        if not p: raise Trouble('找不到这个项目。')
        q, new, same = nook(p, to, db['items'] + [g for g in db.get('gone', []) if not g.get('trashed')])
        if q.get('out') and not sure: raise Trouble('这个位置在成果文件夹外面，要先确认。')
        if same: return place(p)
        if not there(p): raise Trouble('项目文件夹现在找不到。如果在移动硬盘上，请先插上再换位置。')
        old, apart = base_of(p), bool(p.get('folder')) and not p.get('whole'); was = p.get('was', [])
        def swap(more):
            def one(db): x = next(x for x in db['items'] if x['id'] == pid); [x.pop(k, None) for k in ('folder', 'whole', 'spot', 'out', 'was')]; x.update({k: v for k, v in more.items() if k in ('folder', 'whole', 'spot', 'out', 'was')})
            projects.edit(one)
        swap(dict(q, folder=str(old), **({} if apart else dict(whole=True)), **(dict(was=was) if was else {})))      # 先记住原来在哪，搬到一半停电也找得到
        note('正在搬「%s」' % p['name'])
        try: new.parent.mkdir(parents=True, exist_ok=True); move(p, old, apart, new, note, was)
        except Trouble: swap(p); raise
        left = [w for w in was if w[1] is False and Path(w[0]).is_dir() and any(Path(w[0]).iterdir())]; swap(dict(q, **(dict(was=left) if left else {})))
        sync(dict(q, **(dict(was=left) if left else {}))); return place(q)
def settle(projects, to, bring, note=lambda t: None):
    """换总位置。bring=True 把已有项目都搬过去；False 旧文件留在原处继续用，从现在起新做的存到新位置。"""
    with LOCK:
        db = projects.load(); spot = check(to, db['items']); before = {p['id']: (base_of(p), bool(p.get('folder')) and not p.get('whole')) for p in db['items']}; lost = [p['name'] for p in db['items'] if not there(p)]
        gone = {p['id'] for p in db['items'] if p.get('out') and not p.get('folder') and not there(p)}; lost = [p['name'] for p in db['items'] if p['name'] in lost and p['id'] not in gone]      # 单独放在外面的项目不跟着搬，它的硬盘没插也不碍事
        if bring and lost: raise Trouble('「%s」原来的文件夹现在找不到。如果在移动硬盘上，请先插上再迁移，或者选「不迁移」。' % '」「'.join(lost[:3]))
        target = Path(spot) if spot else HOME / NAME; target.mkdir(parents=True, exist_ok=True)
        if target.resolve() != root().resolve():
            taken = next((p['name'] for p in db['items'] if not p.get('out') and base_of(p, target) not in (before[p['id']][0], *(Path(w) for w, _ in p.get('was', []))) and foreign(base_of(p, target))), '')
            if taken: raise Trouble('新位置里已经有一个叫「%s」的文件夹，里面是别的东西。请换一个位置，或新建一个空文件夹来放。' % safe(taken))
        def pin(db):                                                             # 先全部记住现在在哪，再换总位置：搬到一半停电，每个项目也都找得到
            for p in db['items']:
                if p['id'] in before and p['id'] not in gone: p['folder'] = str(before[p['id']][0]); before[p['id']][1] or p.update(whole=True)
            db['root'] = spot
        if bring:
            size = sum(f.lstat().st_size for k, (o, _) in before.items() if not next(p for p in db['items'] if p['id'] == k).get('out') if o.is_dir() and o.stat().st_dev != target.stat().st_dev for f in o.rglob('*') if not f.is_dir()); left = shutil.disk_usage(target).free
            if size * 1.02 + 2e8 > left and size: raise Trouble('新位置的空间不够：要 %.1f GB，只剩 %.1f GB。什么都没有动。' % (size / 1e9, left / 1e9))
        projects.edit(pin)
        for n, p in enumerate(db['items'], 1):
            if p['id'] in gone: continue
            old, apart = before[p['id']]; new = base_of(p, target); say = lambda t: note('%s · 第 %d/%d 个项目「%s」' % (t, n, len(db['items']), p['name']))
            was = [w for w in p.get('was', []) if Path(w[0]) != new]
            if old != new or bring and was:
                if bring:
                    say('正在搬')
                    try: move(p, old, apart, new, say, was); was = [w for w in was if w[1] is False and Path(w[0]).is_dir() and any(Path(w[0]).iterdir())]
                    except Trouble as e: raise Trouble('搬到第 %d 个项目「%s」停下了。前面的已经搬好；这个和后面的都还在原处，照常能用。%s' % (n, p['name'], e)) from None
                else:
                    at = lambda f: str(f.relative_to(new)) if new in f.parents else str(f)      # 换回原来的位置：那些文件本来就在
                    e = read(ledger(p, old), {}) if p['name'] not in lost else {}; write(ledger(p, new), {k: dict(v, at=at(old / v['at'])) for k, v in e.items()}); ledger(p, old).unlink(missing_ok=True); was = was + [[str(old), apart]] if any(f.is_file() and f.name != '.DS_Store' for f in old.rglob('*')) else was
            def unpin(db):
                for x in db['items']:
                    if x['id'] == p['id']: x.pop('folder', None); x.pop('whole', None); x.pop('was', None); was and x.update(was=was); back_in(x, target)
            projects.edit(unpin); back_in(p, target); old != HOME / NAME / p['name'] or old.parent == target or quiet(old.parent); note('正在整理「%s」' % p['name']); sync({k: v for k, v in p.items() if k != 'folder'})
        return place()

# ---- 删除项目 ----
def dirs_of(p):
    """这个项目在成果文件夹里占的那几个文件夹。旧版本单独指定的，只算自动建的五个。"""
    d = base_of(p); own = [d / s for s in STEPS.values()] if p.get('folder') else [d]
    for w, only in p.get('was', []): own += [Path(w) / s for s in STEPS.values()] if only else [Path(w)]
    return [x for x in own if x.is_dir() and x not in (HOME, HOME / NAME, root(), Path.home())]
def weigh(p):
    files = [f for d in dirs_of(p) for f in d.rglob('*') if f.is_file() and f.name != '.DS_Store']; return dict(count=len(files), size=sum(f.stat().st_size for f in files), show=shown(base_of(p)))
def inner(p, others):
    """软件内部只有这个项目在用的文件。别的项目也用到的一律不列。"""
    A, S, C, V = (book(DATA / n) for n in ('资产.json', '剧本.json', '调色.json', '视频/state.json')); mine, rest = [], []; dead = {g.get(k) for g in (read(ITEMS) or {}).get('gone', []) if g.get('trashed') for k in ('script', 'asset', 'color', 'video')} - {None}      # 以前删掉的项目不算还在用
    for x in A.get('projects', []): x['id'] in dead - {p.get('asset')} or (mine if x['id'] == p.get('asset') else rest).append(x)
    for k, x in S.get('drafts', {}).items(): k in dead - {p.get('script')} or (mine if k == p.get('script') else rest).append(x)
    pics = {i['id']: i for i in C.get('images', [])}; keys = lambda own: {k for a in C.get('assets', []) if (a.get('project') == p.get('color') if own else a.get('project') not in dead | {p.get('color')}) for v in a.get('versions', []) for k in (v.get('image'), v.get('before'))} | {k for x in C.get('projects', []) if (x['id'] == p.get('color') if own else x['id'] not in dead | {p.get('color')}) for k in x.get('refs') or []}
    rest += [pics[k] for k in keys(False) if k in pics]; own = [Path(pics[k]['path']) for k in keys(True) if k in pics]
    rest += [j for j in V.get('jobs', {}).values() if j.get('project') not in dead | {p.get('video')}]; words = json.dumps(rest, ensure_ascii=False)
    text = json.dumps(mine, ensure_ascii=False); out = [MEDIA / n for n in set(re.findall(r'[0-9a-f]{32}\.\w{3,4}', text))] + [DATA / '分镜图' / (k + '.jpg') for k in set(re.findall(r'(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])', text))] + [script.MOVES / (k + '.mp4') for k in set(re.findall(r'(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])', text))] + [f for f in own if OUT in f.parents]
    out = [f for f in out if f.is_file() and f.stem not in words]; used = {safe(x) for o in others for x in (o['name'], o.get('first')) if x}
    out += [d for n in {safe(x) for x in (p['name'], p.get('first')) if x} - used - {'视频'} for d in [OUT / n] if d.is_dir()]
    d = (V.get('projects', {}).get(p.get('video')) or {}).get('path'); d = d and Path(d)
    if d and OUT / '视频' in d.parents and d.is_dir(): out.append(d)
    if (DATA / '剪辑' / p['id']).is_dir(): out.append(DATA / '剪辑' / p['id'])
    return [f for f in out if not any(d in f.parents for d in out if d.is_dir())]
def trash(paths):
    """放进系统废纸篓，不直接抹掉。"""
    spot = os.environ.get('ZIMU_TRASH')                                          # 测试时放到指定的地方，不碰真的废纸篓
    if spot:
        for f in paths: Path(spot).mkdir(parents=True, exist_ok=True); shutil.move(str(f), str(free(Path(spot) / Path(f).name)))
    elif paths: tool('trash', *paths)
def discard(p, others, more=()):
    """把一个项目的文件移到废纸篓：成果文件夹里的，和软件内部只有它在用的。"""
    with LOCK:
        files = inner(p, others) + [Path(f) for f in more if Path(f).exists()]; trash(dirs_of(p)); ledger(p, base_of(p)).unlink(missing_ok=True)
        if files:
            d = DATA / '待清理' / (safe(p['name']) + ' · 过程文件'); d = free(d); d.mkdir(parents=True)
            for f in files: os.rename(f, free(d / f.name))
            trash([d])

def quiet(d):
    try: d.rmdir()                                                               # 默认位置搬空了，就不留一个空文件夹
    except OSError: pass
# ---- 给硬盘瘦身：旧版本把同一张图整份存了好几遍，换成克隆，内容和位置都不变 ----
def slim():
    mark = NOTES / '瘦身.json'
    if mark.exists(): return 0
    size = {}; saved = 0
    for top in (MEDIA, DATA / '分镜图', DATA / '任务', DATA / '拖入', OUT):
        for f in top.rglob('*') if top.is_dir() else []:
            if f.is_file() and not f.is_symlink() and f.suffix.lower() in ('.png', '.jpg', '.jpeg', '.webp', '.wav', *FILMS) and f.stat().st_size > 20000: size.setdefault(f.stat().st_size, []).append(f)
    for rows in size.values():
        kept = {}
        for f in rows if len(rows) > 1 else []:
            try:
                key = hashlib.sha256(f.read_bytes()).digest(); a = kept.setdefault(key, f); s = f.stat()
                if a is f or a.samefile(f) or a.stat().st_dev != s.st_dev: continue
                tmp = f.with_name('.' + uid() + '.tmp')
                try: copy(a, tmp); os.utime(tmp, ns=(s.st_atime_ns, s.st_mtime_ns)); os.chmod(tmp, s.st_mode & 0o777); os.replace(tmp, f); saved += s.st_size
                finally: tmp.unlink(missing_ok=True)
            except OSError: continue
    write(mark, dict(time=time.time(), saved=saved)); return saved
def tuck():
    """「影片」里那个软件自己用的文件夹，在访达里藏起来，免得和成果文件夹搞混。位置不变，里面的东西一样能用。"""
    if system.WIN: OUT.is_dir() and OUT == system.movies() / BRAND and subprocess.run(['attrib', '+h', str(OUT)], capture_output=True); return
    if OUT.is_dir() and OUT == Path.home() / 'Movies' / BRAND and not OUT.stat().st_flags & 0x8000: os.chflags(OUT, OUT.stat().st_flags | 0x8000)

def look(items):
    files = [DATA / (n + '.json') for n in ('剧本', '讨论', '资产', '调色', '剪辑', '项目')] + [DATA / '视频/state.json', DATA / '视频/编辑内容.json', PAPER, *OUT.glob('*/预演')]; out = [there(p) for p in items]
    for f in files:
        try: out.append(f.stat().st_mtime_ns)
        except OSError: out.append(0)
    return out
def watch(projects, pause=4):
    """后台盯着：有变化，等停下来再整理，不抢正在做的事。"""
    done = last = None; since = time.time()
    try: tuck(); slim()
    except OSError as e: print('整理成果：', repr(e), flush=True)
    while True:
        try:
            items = projects.load()['items']; now = look(items)
            if now != done and (now == last or time.time() - since > 40):
                for old in items:
                    with LOCK:                                                    # 逐个重新读：中途改了名，就照新名字整理
                        p = next((x for x in projects.load()['items'] if x['id'] == old['id']), None)
                        if p and there(p): sync(p)                          # 硬盘没插的先跳过，不耽误别的项目
                done = now; since = time.time()
            elif now == done: since = time.time()
            last = now
        except Exception as e: print('整理成果：', repr(e), flush=True); done = last
        time.sleep(pause)
