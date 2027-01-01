"""从 Eagle 选图。只读：直接看资料库文件夹，不改、不移动里面的任何东西，Eagle 开没开着都能用。
自动匹配在本机完成：先对名称、标签、文件夹、备注，再用 Mac 自带的看图能力认画面（有没有正脸、是什么地方），不联网、不花额度。"""
import json, re, subprocess, threading, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import system
from core import DATA, ENV, Trouble, read, tool, write

NOTE, SEEN = DATA / 'Eagle.json', DATA / 'Eagle看图.json'                      # 选过哪个资料库；每张图看过的结果，看一次就记住
KINDS = {'jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'tif', 'tiff', 'bmp', 'avif'}
LOCK = threading.RLock(); BOOKS = {}                                         # 资料库 -> {图的编号: (改动时间, 这张图)}
LOOK = dict(on=False, seen=None, root='', want=[])

# 同一个意思的几种说法。右边是 Mac 看图能力会给出的英文名和常见英文标签。
WORDS = [('女 女性 女人 女生 女孩 女士 姑娘 母亲 妈妈 奶奶 阿姨 婆婆 姐姐 妹妹', 'woman women girl female lady'), ('男 男性 男人 男生 男孩 先生 父亲 爸爸 爷爷 叔叔 大叔 哥哥 弟弟', 'man men boy male'),
         ('老人 老年 老奶奶 老爷爷 六十 七十 八十 白发', 'elderly old senior'), ('儿童 小孩 孩子 少年 少女 幼儿', 'child kid baby teen'), ('中年 四十 五十', 'middle-aged'),
         ('短发', 'short_hair'), ('长发', 'long_hair'), ('卷发', 'curly'), ('胡子 胡茬 络腮胡', 'beard'), ('眼镜', 'eyeglasses glasses'), ('帽子 帽', 'hat cap'),
         ('街 街道 街头 老街 巷 巷子 马路 路口', 'street road alley sidewalk crosswalk'), ('面馆 餐馆 餐厅 饭店 小吃 食堂 店内', 'restaurant diner'), ('咖啡馆 咖啡店 咖啡厅', 'cafe coffee restaurant'), ('厨房 灶台', 'kitchen stove'),
         ('商店 店铺 便利店 超市 门店 门口', 'store storefront shop supermarket'), ('办公室 公司 工位', 'office computer desk'), ('教室 学校 校园', 'classroom school'), ('医院 病房 诊所', 'hospital'),
         ('卧室 床', 'bedroom bed'), ('客厅 家里 屋里 室内 房间 大堂 大厅', 'interior_room living_room indoor furniture'), ('车站 站台 地铁 火车', 'train_station subway train platform railroad'), ('车内 汽车 车里', 'car vehicle automobile'),
         ('海 海边 大海 海岸 沙滩 码头', 'ocean beach shore sea coast harbor pier'), ('灯塔', 'lighthouse'), ('河 河边 湖 湖边 江边', 'river lake water waterways'), ('山 山顶 山谷 雪山', 'mountain hill cliff'), ('森林 树林 林间', 'forest tree jungle'),
         ('天台 屋顶 楼顶', 'rooftop roof skyline cityscape'), ('城市 高楼 都市', 'city cityscape skyscraper building'), ('建筑 楼 小区 院子 老房子', 'building house structure'), ('田野 草地 草原 乡村', 'field grass land meadow farm'),
         ('夜 夜晚 夜里 深夜 夜景 霓虹', 'night night_sky neon'), ('黄昏 日落 傍晚 日出 清晨', 'sunset_sunrise sunset sunrise dusk dawn'), ('雨 雨夜 下雨 雨天 雨后', 'rain umbrella wet'), ('雪 雪地 下雪', 'snow blizzard'), ('雾 大雾', 'fog haze mist'), ('天空 云', 'sky cloudy blue_sky')]
CALL = {e: a.split()[0] for a, b in reversed(WORDS) for e in b.split()}               # 页面上用中文说明哪里对上了
WORDS = [(set(a.split()), set(a.split()) | set(b.split())) for a, b in WORDS]
ROOMS = {'interior_room', 'living_room', 'bedroom', 'kitchen', 'bathroom', 'restaurant', 'office', 'corridor', 'stairs'}   # 对不上具体的词，但看得出是实景，排在后面供挑选
PLACES = {'outdoor', 'land', 'street', 'road', 'building', 'cityscape', 'mountain', 'hill', 'ocean', 'beach', 'shore', 'water', 'forest', 'field', 'sunset_sunrise', 'night_sky', 'bridge', 'alley', 'grass'}
PLAIN = {'图片', '人物', '场景', '参考', '素材', '截图', 'screenshot', 'image', 'img', 'photo', '未命名', 'outdoor', 'people', 'adult', 'material', 'structure', 'conveyance', 'art', 'on', 'of', 'by', 'the', 'and'}

def ask(what):
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open('http://127.0.0.1:41595/api/library/' + what, timeout=.6) as r: return json.loads(r.read(3_000_000))['data']
def running():
    """Eagle 开着的话，用它正打开的那个资料库。"""
    try: return usable(ask('info')['library']['path'])
    except (OSError, ValueError, KeyError, TypeError): return None
def recent():
    """Eagle 开着的话，它最近用过的资料库也列出来。"""
    try: return [p for p in map(usable, ask('history')) if p]
    except (OSError, ValueError, KeyError, TypeError): return []
def usable(p):
    try: p = Path(p); return p if (p / 'metadata.json').is_file() and (p / 'images').is_dir() else None
    except (OSError, TypeError, ValueError): return None
def around():
    """这台 Mac 上有哪些 Eagle 资料库。"""
    if system.WIN: rows = system.libraries()
    else:
     try: rows = subprocess.run(['/usr/bin/mdfind', 'kMDItemFSName == "*.library"'], capture_output=True, timeout=8, env=ENV).stdout.decode(errors='replace').splitlines()
     except (OSError, subprocess.SubprocessError): rows = []
    return [p for p in map(usable, rows) if p]
def root():
    p = usable((read(NOTE) or {}).get('path')) or running()                     # 用户在工作台里选过哪个就用哪个
    if p: return p
    all_ = around(); return max(all_, key=lambda p: (p / 'metadata.json').stat().st_mtime) if all_ else None
def libraries():
    """左下角「素材库」列表：现在这个、以前选过的、Eagle 最近用的、这台 Mac 上找到的。"""
    now = root(); seen = {}
    for p in [now, *map(usable, (read(NOTE) or {}).get('all') or []), running(), *recent(), *around()]:
        if p and '/.Trash/' not in p.as_posix() and '$RECYCLE' not in str(p).upper(): seen.setdefault(str(p), p)
    return [dict(path=k, name=p.stem, where=p.parent.name, now=p == now) for k, p in seen.items()]
def choose(path):
    """用户自己指了一个。指到外面一层也认。"""
    d = Path(path); hit = usable(d) or next((p for p in map(usable, sorted(d.glob('*.library'))) if p), None) if d.is_dir() else None
    try: next(d.iterdir(), None)
    except PermissionError: raise Trouble('系统没让工作台看这个文件夹。请到「系统设置 → 隐私与安全性 → 文件与文件夹」，给子牧AIGC工作台打开对应的开关，再选一次。')
    except OSError: pass
    if not hit: raise Trouble('这里没有 Eagle 素材库。请选名字以 .library 结尾的那个文件夹。')
    old = (read(NOTE) or {}); write(NOTE, dict(path=str(hit), all=list(dict.fromkeys([str(hit), *(old.get('all') or []), *filter(None, [old.get('path')])]))[:20])); return hit

def book(p):
    """资料库里能用的图。只重读改动过的，第二次打开是瞬间的。"""
    with LOCK:
        old = BOOKS.get(str(p), {}); names = {}
        def walk(rows, up=''):
            for f in rows or []: names[f.get('id')] = (up + ' ' + (f.get('name') or '')).strip(); walk(f.get('children'), names[f.get('id')])
        walk((read(p / 'metadata.json') or {}).get('folders'))
        def one(d):
            try:
                f = d / 'metadata.json'; at = f.stat().st_mtime; key = d.name[:-5]
                if key in old and old[key][0] == at: return key, old[key]
                m = json.loads(f.read_text('utf-8')); ext = str(m.get('ext') or '').lower(); pic = d / ('%s.%s' % (m.get('name'), m.get('ext')))
                if m.get('isDeleted') or ext not in KINDS: return key, (at, None)
                if not pic.is_file(): pic = next((x for x in d.iterdir() if x.suffix[1:].lower() == ext and not x.stem.endswith('_thumbnail')), None)
                if not pic: return key, (at, None)
                small = next((x for x in d.glob('*_thumbnail.*')), pic)
                return key, (at, dict(id=key, name=str(m.get('name') or ''), tags=[str(t) for t in m.get('tags') or []], folders=list(m.get('folders') or []), note=str(m.get('annotation') or ''), w=m.get('width') or 0, h=m.get('height') or 0,
                                      time=m.get('modificationTime') or 0, file=str(pic), small=str(small)))
            except (OSError, ValueError, TypeError): return None
        try: dirs = [d for d in (p / 'images').iterdir() if d.name.endswith('.info')]
        except PermissionError: raise Trouble('没有权限读取这个 Eagle 素材库。请到「系统设置 → 隐私与安全性 → 文件与文件夹」里，允许子牧AIGC工作台访问它所在的位置。') from None
        with ThreadPoolExecutor(16) as ex: BOOKS[str(p)] = {k: v for k, v in filter(None, ex.map(one, dirs))}
        return {k: dict(m, where=' '.join(names.get(f, '') for f in m['folders']).strip()) for k, (at, m) in BOOKS[str(p)].items() if m}
def shelf(p, all_):
    """资料库自己的文件夹层级，每层带张数（连里面的子文件夹一起算）。"""
    own = {}
    for m in all_:
        for f in m['folders']: own.setdefault(f, set()).add(m['id'])
    def walk(rows):
        out, every = [], set()
        for f in rows or []:
            kids, got = walk(f.get('children')); got = got | own.get(f.get('id'), set()); every |= got
            out.append(dict(id=str(f.get('id')), name=str(f.get('name') or '未命名'), n=len(got), kids=kids))
        return out, every
    tree, filed = walk((read(p / 'metadata.json') or {}).get('folders'))
    return tree, len(all_) - len(filed)
def inside(p, key):
    """这个文件夹，连同里面所有子文件夹的编号。"""
    def names(f): return {f.get('id')}.union(*map(names, f.get('children') or []))
    def find(rows):
        for f in rows or []:
            hit = names(f) if f.get('id') == key else find(f.get('children'))
            if hit: return hit
    return find((read(p / 'metadata.json') or {}).get('folders')) or set()
def inside_all(p):
    def names(rows): return {f.get('id') for f in rows or []}.union(*(names(f.get('children')) for f in rows or []))
    return names((read(p / 'metadata.json') or {}).get('folders'))
def picture(key, small=True):
    if not re.fullmatch(r'\w+', key or ''): raise Trouble('图片编号不对。')
    hit = next((b[key][1] for b in list(BOOKS.values()) if b.get(key) and b[key][1]), None); p = None if hit else root()   # 换了素材库，之前选的图照样拿得到
    if not hit and p: hit = book(p).get(key)
    if not hit or not Path(hit['file']).is_file(): raise Trouble('这张图在 Eagle 里已经找不到了。')
    return Path(hit['small' if small else 'file'])

def looked():
    if LOOK['seen'] is None: LOOK['seen'] = read(SEEN) or {}
    return LOOK['seen']
def sign(p, m): return '%s/%s/%s' % (p.name, m['id'], m['time'])
def study(p, rows):
    """后台把还没看过的图看一遍。每次只看一小批，不占满电脑。"""
    with LOCK:
        LOOK['want'] = [(sign(p, m), m['small']) for m in rows if sign(p, m) not in looked()]
        if LOOK['on'] or not LOOK['want']: return len(LOOK['want'])
        LOOK['on'] = True
    def work():
        try:
            while True:
                with LOCK: some = LOOK['want'][:24]
                if not some: return
                try: got = json.loads(tool('look', *[f for _, f in some], timeout=120))
                except (Trouble, OSError, ValueError, subprocess.SubprocessError): got = [dict(n=-1)] * len(some)
                with LOCK:
                    looked().update({k: g for (k, _), g in zip(some, got)}); done = {k for k, _ in some}; LOOK['want'] = [r for r in LOOK['want'] if r[0] not in done]; write(SEEN, looked())
        finally: LOOK['on'] = False
    threading.Thread(target=work, daemon=True).start(); return len(LOOK['want'])

def split(text): return {t for t in re.split(r'[\s,，、。．.;；:：/／\\|｜·\-—()（）【】\[\]“”"\'「」《》#]+', str(text or '').lower()) if len(t) > 1 or '\u4e00' <= t <= '\u9fff'}
def widen(text):
    """设定里的话 -> 可能写在标签里、或看图能认出来的词。"""
    out = set()
    for heads, whole in WORDS:
        if any(h in text for h in heads if len(h) > 1) or any(len(h) == 1 and re.search(h + r'(?:性|人|生|孩|边|夜|天|里|上|后|景|街|道|$|，|。|、|\s)', text) for h in heads): out |= whole
    return out
def match(kind, words, m, see, text):
    """这张图和设定有多像。返回（分数，对上了哪些词）。"""
    hit, score = [], 0
    def take(rows, worth):
        nonlocal score
        for t in rows:
            if t in PLAIN: continue
            if t in words or len(t) > 1 and '\u4e00' <= t[0] <= '\u9fff' and t in text:
                score += worth
                t = CALL.get(t, t)
                if t not in hit: hit.append(t)
    take([t.lower() for t in m['tags']], 4); take(split(m['where']), 3); take(split(m['name']), 2); take(split(m['note']), 2)
    take([t.lower() for t in see.get('labels', [])], 2 if kind == 'person' else 3)
    n, tall = see.get('n', -1), see.get('tall', 0)
    if kind == 'person':
        front = n == 1 and tall > .16 and see.get('yaw', 1) < .4 and see.get('roll', 1) < .35
        mine = split(' '.join(m['tags']) + ' ' + m['where'] + ' ' + m['name']); girl, boy = WORDS[0][1], WORDS[1][1]
        if words & girl and not words & boy and mine & (boy - girl) and not mine & girl or words & boy and not words & girl and mine & (girl - boy) and not mine & boy: score -= 12
        score += 10 if front else 3 if n == 1 and tall > .1 else -20
        if front: hit.insert(0, '正脸')
    elif kind == 'scene':
        if n > 0 and tall > .2: score -= 8                                    # 大头照不是场景
        if m['w'] > m['h'] * 1.2 and hit: score += 1
        labels = set(see.get('labels', []))
        if not hit and n <= 0 and not labels & {'illustrations', 'document', 'chart', 'diagram', 'screenshot', 'toy', 'figurine'} and labels & (ROOMS | PLACES): hit, score = ['室内实景' if labels & ROOMS else '室外实景'], 1
    return score, hit
def rows(b):
    """kind：person / scene / prop / style。text 是设定，find 是用户自己搜的字。没搜字时按设定自动匹配。"""
    p = root()
    if not p: return dict(ok=False)
    whole = all_ = list(book(p).values()); at = max(0, int(b.get('at') or 0)); side = {}; spot = str(b.get('dir') or '')
    if not at: tree, loose = shelf(p, whole); side = dict(tree=tree, loose=loose)
    if spot == '-': known = inside_all(p); all_ = [m for m in whole if not known & set(m['folders'])]
    elif spot: mine = inside(p, spot); all_ = [m for m in whole if mine & set(m['folders'])]
    find = str(b.get('find') or '').strip().lower(); kind = b.get('kind'); text = str(b.get('text') or '').lower(); left = 0
    if find:
        need = split(find) or {find}; got = [m for m in all_ if all(t in ' '.join([m['name'], *m['tags'], m['where'], m['note']]).lower() for t in need)]
        got = [dict(m, why=[]) for m in sorted(got, key=lambda m: -m['time'])]
    elif b.get('auto') and kind in ('person', 'scene', 'prop'):
        some = sorted(all_, key=lambda m: -m['time'])[:1500]; left = study(p, some); words = widen(text); got = []
        for m in some:
            see = looked().get(sign(p, m))
            if see is None: continue
            s, hit = match(kind, words, m, see, text)
            if hit and s > 0: got.append((s, m['time'], dict(m, why=hit)))
        got = [m for *_, m in sorted(got, key=lambda r: (-r[0], -r[1]))]
    else: got = [dict(m, why=[]) for m in sorted(all_, key=lambda m: -m['time'])]
    page = got[at:at + 60]
    return dict(ok=True, library=p.stem, path=str(p), total=len(whole), count=len(got), left=left, at=at, **side, rows=[dict(id=m['id'], name=m['name'], tags=m['tags'][:4], why=m['why'][:3], w=m['w'], h=m['h']) for m in page])
def take(ids):
    """选中的图，复制一份进项目。Eagle 里的原图不动。"""
    return [(m, Path(m)) for m in (picture(i, small=False) for i in ids[:30])]
