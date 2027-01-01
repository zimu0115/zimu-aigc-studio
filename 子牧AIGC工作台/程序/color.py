"""调色页后台：照参考图调色、加氛围交给 AI；现成颜色在本机算（不联网、不花额度、不重画）；高清超分用自带的高保真模型（enlarge.py）。"""
import json, re, shutil, time, uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import enlarge, grab, picks, results
from core import copy, DATA, DOWNLOADS, OUT, PROGRAM, Book, Trouble, free, place, read, reveal, safe, show, size, thumb, tool, uid, write

BOOK = Book('调色'); SKILL = PROGRAM / 'rules/zimu-color-atmosphere'; TYPES = {'.png', '.jpg', '.jpeg', '.webp'}
LOOKS = dict(film='暖调胶片', night='冷蓝夜色', teal='电影青橙', fresh='清新日光', faded='复古褪色', grey='高级灰')

FIT = 1                                          # 「贴合」这一档：底图先去色，出图后再在本机校一次色
def fade_of(j): return max(0, min(100, int(80 if j.get('fade') is None else j['fade']))) if j.get('kind') == 'ref' and j.get('force') == FIT else 0

def info(path):
    path = Path(path); s = path.stat(); d = size(path)
    return dict(id=str(uuid.uuid4()), name=path.name, path=str(path), size=s.st_size, mtime=s.st_mtime, w=d['w'], h=d['h'])
def output_name(j):
    if j['kind'] == 'up': return '%s×高清' % j['scale']
    if j['kind'] == 'look': return LOOKS[j['look']]
    if j['kind'] == 'ref': return '参考调色'
    return safe('_'.join(j['settings'].get('tags') or []), '氛围')
def sheet(look):
    if look not in LOOKS: raise Trouble('没有这个颜色。')
    return PROGRAM / 'web/color/looks' / (look + '.png')

RATIOS = ('1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9')
def near(path):
    """和原图最接近的标准画幅。"""
    s = size(path); k = s['w'] / s['h']; return min(RATIOS, key=lambda r: abs(int(r.split(':')[0]) / int(r.split(':')[1]) / k - 1))

class Color:
    def __init__(self, engine, fake=False):
        self.engine = engine; self.fake = fake; self.paths = {}; self.picks = {}; self.running = {}; self.seen = None
    # ---- 图片登记 ----
    def path(self, key):
        f = BOOK.path; stamp = f.stat().st_mtime_ns if f.exists() else 0
        if key not in self.paths and stamp != self.seen: self.paths.update({i['id']: i['path'] for i in BOOK.load().get('images', [])}); self.seen = stamp
        p = Path(self.paths.get(key, ''))
        if not key or not p.is_file(): raise Trouble('图片已移动或不存在。')
        return p
    def note(self, im): self.paths[im['id']] = im['path']; return im
    def folder(self, pid, name=None):
        name = name or next((p['name'] for p in BOOK.load().get('projects', []) if p['id'] == pid), '默认项目')
        d = OUT / safe(name) / '调色'; d.mkdir(parents=True, exist_ok=True); return d

    def offer(self, paths):
        paths = [Path(p) for p in paths]; token = uid(); self.picks[token] = paths
        return dict(token=token, folders=[p.name for p in paths if p.is_dir()], count=sum(p.is_file() for p in paths))
    def imported(self, token, deep):
        files, skipped, out = [], 0, []
        for p in self.picks.get(token, []): files += [f for f in sorted(p.rglob('*') if deep else p.iterdir()) if f.is_file() and not any(x.startswith('.') for x in f.relative_to(p).parts)] if p.is_dir() else [p]
        def one(f):
            try: return self.note(info(f)) if f.suffix.lower() in TYPES else None
            except (Trouble, OSError): return False
        with ThreadPoolExecutor(6) as pool:
            for r in pool.map(one, files[:2000]):
                if r: out.append(r)
                elif r is False: skipped += 1
        return dict(images=out, skipped=skipped)

    # ---- 出成图 ----
    def rules(self, s):
        tags = set(s.get('tags') or []); pages = ['grade'] if tags & {'暖金胶片', '青蓝灰', '清新夏日'} else []
        rows = [l for l in (SKILL / 'references/effects.md').read_text('utf-8').splitlines() if l.startswith('- ') and l[2:].split('｜')[0].strip() in tags]
        cams = {l[2:].split('｜')[0].strip() for l in (SKILL / 'references/effects.md').read_text('utf-8').split('## 摄像机镜头')[-1].splitlines() if l.startswith('- ')} & tags
        text = [(SKILL / 'references' / (p + '.md')).read_text('utf-8') for p in pages + ([] if cams and cams == tags else ['light-air']) + ['surface']]      # 只选了镜头就不带布光写法，免得自己加窗影
        if cams: rows.append('「%s」是一部电影的名字，这里只借它那套机身和镜头的成像质感：清晰度、景深过渡、虚化、光晕、颗粒、明暗过渡和色调倾向。构图、视角、画幅、人物、物体、文字全部照底图不动，背景的东西和光从哪边来也照底图，不另加窗影、光斑、烟雾、灯具和雨雪，不出现那部电影里的人物、场景、道具和字样，也不在画面上标型号。有参考图时，颜色以参考图为准，只取镜头质感。' % '、'.join(cams))
        return '\n\n'.join([(SKILL / 'SKILL.md').read_text('utf-8')] + text + (['## 已选效果\n以下行依次为名称、视觉提示与条件，忽略用户已从要求中去掉的项。\n' + '\n'.join(rows)] if rows else []))
    def ref_job(self, j):
        """照参考图调色：图1 只管内容，图2 只管颜色。"""
        level, how = {.3: ('轻微', '只修正最明显的一处色偏或反差差别，保留图1原来的色相分布。'), .5: ('适中', '亮部色温、阴影偏色和中灰接近图2，物体本来的颜色仍清楚。'),
            FIT: ('贴合', '图1管内容，图2管最终色彩与成像，阴影、中间调、高光逐层对上图2，过渡、暗部密度和颗粒也一致。')}.get(j['force'], ('明显', '主辅色、黑白场、饱和度和局部反差都向图2靠近，收住图1里过于抢眼的颜色。'))
        fade = fade_of(j)
        mood = j.get('mood') or {}
        prompt = '\n\n'.join(['图1是唯一底图，图2只是色彩样片。' + ('先调色，再加氛围：' if mood else '只做调色：') + '把图2的色彩关系、明暗反差和冷暖用到图1上，输出一张完整图片。',
            '匹配强度：%s。%s%s' % (level, how, '图1已在本机去色%d%%，请按图2恢复目标色彩，不要再次去色，也不要照搬它现在的灰淡感。' % fade if fade else '底图未去色。'),
            '分区处理：人物肤色、天空、灯光与高光、阴影、主要物体分别判断，肤色保持自然，高光和暗部都要留住细节，颜色过渡干净，不要整张蒙一层颜色。',
            '图1的画幅、构图、人物身份与五官、姿态、服装样式、物体的位置和数量、纹理、文字全部保持不变。不要把图2里的人物、物体、场景、纹理或构图带进来，不要拼图，不要对比图。' + ('除了下面选的氛围效果，' if mood else '') + '图1原来没有的光源、晚霞、灯光和反光一律不添加，时间和天气也不改，只改已有内容的颜色和明暗。'] + ([mood['text']] if mood else []))
        text = '\n\n'.join((SKILL / p).read_text('utf-8') for p in ('SKILL.md', 'references/grade.md', 'references/surface.md'))
        return prompt, text + ('\n\n' + self.rules(mood) if mood else '')
    def record(self, jid): return DATA / '调色记录' / (re.sub(r'[^\w-]', '', jid) + '.json')

    def kept(self, j):
        """调色时用的参考图另存一份小图跟着记录走：原文件以后挪了、删了，详情里照样看得到。"""
        out = self.record(j['id']).with_suffix('.jpg'); src = Path((j.get('ref') or {}).get('path') or '')
        if not out.is_file() and src.is_file(): out.parent.mkdir(parents=True, exist_ok=True); copy(thumb(src, 1600), out)
        return out if out.is_file() else None
    def story(self, tile, v):
        """这一版是怎么调出来的，从第一步排到最后一步。照着某一版接着加氛围的，前面那一步也列上。"""
        rows, all_, seen = [], {x['id']: x for x in tile.get('versions', [])}, set()
        while v and v['id'] not in seen and v.get('label') != '原图':
            seen.add(v['id']); j = v.get('job') or {}; s = j.get('mood') or j.get('settings') or v.get('settings') or {}; text = str(s.get('text') or j.get('prompt') or '')
            if j.get('kind') != 'up':
                ref = j.get('kind') == 'ref'; pic = self.kept(j) if ref else None
                rows.append(dict(kind=j.get('kind') or '', name=LOOKS.get(j.get('look')) or v.get('label') or '', job=j.get('id') or '', force=j.get('force'), fade=fade_of(j), time=v.get('time'),
                                 tags=[str(t) for t in s.get('tags') or []], note=(text.split('补充要求\n', 1)[1] if '补充要求\n' in text else str(s.get('note') or '')).strip(),
                                 ref=dict(name=(j.get('ref') or {}).get('name') or '参考图', kept=bool(pic)) if ref else None))
            v = all_.get(j.get('parent')) if j.get('kind') != 'ref' else None
        return rows[::-1]
    def sample(self, look, key, force):
        """把一个现成颜色套在这张图的小图上，给「现成颜色」当样板。"""
        src = thumb(self.path(key), 480); out = src.with_name('%s_%s_%d.jpg' % (src.stem, look, force * 100))
        if not out.exists():
            tmp = out.with_name(uid() + '.png')
            try: tool('grade', src, sheet(look), force, tmp); shutil.copyfile(thumb(tmp, 480), out)
            finally: tmp.unlink(missing_ok=True)
        return out

    def run(self, j, note):
        self.running[j['id']] = True
        try:
            rec = read(self.record(j['id']), {})
            if rec.get('image') and Path(rec['image']['path']).is_file(): return dict(image=self.note(rec['image']))
            rec = {k: j.get(k) for k in ('id', 'kind', 'prompt', 'settings', 'source', 'ref', 'project', 'projectName', 'look', 'force', 'fade', 'mood')}; rec['time'] = time.time(); write(self.record(j['id']), rec)
            src = Path(j['source']['path'])
            if not src.is_file(): raise Trouble('原图已移动或删除，请重新上传。')
            tmp = DATA / '临时' / (uid() + '.png'); tmp.parent.mkdir(parents=True, exist_ok=True)
            try:
                if j['kind'] == 'up': tmp = enlarge.enlarge(src, tmp, j['scale'], note)
                elif j['kind'] == 'look': tool('grade', src, sheet(j['look']), j['force'], tmp)
                elif j['kind'] == 'ref':
                    if not Path(j['ref']['path']).is_file(): raise Trouble('参考图已移动或删除，请重新上传。')
                    self.kept(j)
                if j['kind'] in ('ref', 'mood'):
                    doing = '照参考图调色' if j['kind'] == 'ref' else '加氛围'; note('正在' + doing)
                    prompt, rules = self.ref_job(j) if j['kind'] == 'ref' else (j['prompt'], self.rules(j['settings']))
                    base = src; fade = fade_of(j)
                    if fade: note('正在本机给底图去色 %d%%' % fade); base = DATA / '临时' / (re.sub(r'[^\w-]', '', j['id']) + '_去色.png'); tool('fade', src, fade, base)
                    jid = self.engine.hand('image', dict(prompt=prompt, rules=rules + '\n保持图1的宽高比和内容。', ratio=near(src), keep=True, refs=[str(base)] + ([j['ref']['path']] if j['kind'] == 'ref' else []), timeout=600), j['id'],
                                             page=j['id'], step='image', desk='调色', title=j['label'], project=j.get('projectName'))
                    r = self.engine.wait(jid, lambda t: note(self.engine.get(jid)['model'] + ' 正在' + doing + ' · ' + t))
                    if r['state'] != '完成': raise Trouble(r['why'])
                    tool('fade', r['result'][0], 0, tmp)
                    if base != src: base.unlink(missing_ok=True)
                    if j['kind'] == 'ref' and j['force'] == FIT:                     # 本机校色没成也不浪费这张，直接用 AI 出的
                        note('正在按参考图校色'); near_ref = tmp.with_name(uid() + '.png')
                        try: tool('grade', tmp, j['ref']['path'], .35 if j.get('mood') else .6, near_ref); near_ref.replace(tmp)
                        except Trouble: near_ref.unlink(missing_ok=True)
                if j['kind'] not in ('up', 'look', 'ref', 'mood'): raise Trouble('没有这种处理。')
                dest = place(tmp, self.folder(j['project'], j.get('projectName')) / (output_name(j) + tmp.suffix))
            finally: tmp.unlink(missing_ok=True)
            rec['image'] = self.note(info(dest)); write(self.record(j['id']), rec); return dict(image=rec['image'])
        finally: self.running.pop(j['id'], None)

    def grab(self, b, note):
        """网上找参考图：登记好的图先放着，用户挑中哪张才成为参考图。同一次确认断了再来，接着原来的，不多花额度。"""
        r = grab.find(self.engine, b, self.path(b['image']) if b.get('image') else None, self.folder(b['project'], b.get('projectName')) / '网上参考图', note)
        for x in r['list']: x['image'] = self.note(info(x.pop('path')))
        return r
    def visible(self, key):
        """这张图在成果文件夹里的那一份；没有就用软件里的原件。"""
        return results.visible(self.path(key), step='color')

    # ---- 资产定稿自动带过来 ----
    def finals(self, source):
        out = []
        for o in picks.finals(read(DATA / '资产.json', {}), source):
            if o['type'] not in (0, picks.SCENE): continue                             # 主要调场景；人物也列着，不调也照样进视频。道具不来
            src = DATA / '素材' / Path(o['file']).name; dest = OUT / safe(o['label']) / '资产定稿' / ('%s_%s%s' % (safe(o['name']), src.stem[:6], src.suffix))
            if not src.is_file(): continue
            if not dest.exists(): dest.parent.mkdir(parents=True, exist_ok=True); copy(src, dest)
            out.append(dict(image=dict(self.note(info(dest)), name=o['name'] + src.suffix), origin=o))
        return out

    def call(self, op, b):
        if op == 'boot':
            return dict(db=BOOK.load(), up=enlarge.ready(), running=list(self.running))
        if op == 'save': return BOOK.save(json.dumps(b['db'], ensure_ascii=False))
        if op in ('pick', 'drop'): return self.offer(b.get('paths') or []) if b.get('paths') else None
        if op == 'readImport': return self.imported(b['token'], b.get('recursive'))
        if op == 'recover':
            rec = read(self.record(b['job']['id']), {})
            if rec.get('image') and Path(rec['image']['path']).is_file(): return dict(image=self.note(rec['image']))
            past = self.engine.find(page=b['job']['id'])
            if past and past[-1]['state'] == '完成' and b['job']['kind'] != 'up': return self.run(b['job'], lambda t: None)
            return dict(error=past[-1]['why'] if past and past[-1]['why'] else '上次退出时这张还没做完，请再点一次。')
        if op == 'reveal': f = self.visible(b['img']['id']); return str(f) if self.fake else reveal(f)
        if op == 'export': p = self.path(b['img']['id']); d = place(p, DOWNLOADS / (safe(b.get('name') or p.stem) + p.suffix)); self.fake or reveal(d); return str(d)
        if op == 'exportGroup':
            d = free(DOWNLOADS / safe(b['name'])); d.mkdir(parents=True)
            for i in b['images']: p = self.path(i['id']); place(p, d / (safe(i.get('as') or p.stem) + p.suffix))
            self.fake or show(d); return dict(count=len(b['images']), folder=d.name)
        if op == 'imagePaste':
            d = DATA / '临时' / uid(); d.mkdir(parents=True); paths = json.loads(tool('paste', d)); out = []
            for p in map(Path, paths):
                if p.suffix.lower() not in TYPES: continue
                if d in p.parents: p = place(p, self.folder(b['project']) / '素材' / p.name)
                out.append(self.note(info(p)))
            if not out: raise Trouble('剪贴板里没有可用的图片。')
            return out
        if op == 'finals': return self.finals(b['source'])
        if op == 'outline': return picks.outline(read(DATA / '资产.json', {}), b['source'])
        raise Trouble('操作不存在：' + op)
