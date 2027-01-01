#!/usr/bin/env python3
"""子牧AIGC工作台的统一后台：四个工作台的页面、存档、任务中心、项目登记和接力都从这里走。只监听本机。"""
import system, argparse, json, mimetypes, os, re, shutil, signal, subprocess, sys, threading, time, traceback, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
sys.dont_write_bytecode = True
from core import BRAND, DATA, DOWNLOADS, ENV, OUT, PROGRAM, SOLO, Trouble, place, read, reveal, safe, show, thumb, tool, uid, write
import asset, channels, color, eagle, film, kit, picks, quota, results, script, skills, studio, talk, tasks, update

FAKE = os.environ.get('ZIMU_FAKE') == '1'
if FAKE: ENV.setdefault('ZIMU_LIBTV', str(PROGRAM / ('tests/bin/libtv.exe' if system.WIN else 'tests/bin/libtv'))); ENV.setdefault('ZIMU_LIBTV_STATE', str(DATA / '视频/假LibTV.json'))   # 测试版绝不碰真的 LibTV，否则会花掉积分
REAL = dict({channels.AIS[k][1]: w() for k, w in channels.WRITERS.items()}, **{'codex-image': channels.CodexImage(), 'agy': channels.Agy(), 'libtv': channels.LibTV(), 'jimeng': channels.Jimeng()})
LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}))       # 本机通信不走代理

class Flows:
    """需要等的事：先给网页一个编号，网页来问进度。网页刷新、切换页面都不影响后台。"""
    def __init__(self): self.rows = {}; self.lock = threading.Lock()
    def start(self, fn):
        key = uid(); row = dict(notes=[], done=False, value=None, error=None, time=time.time())
        with self.lock:
            for k in [k for k, r in self.rows.items() if r['done'] and time.time() - r['time'] > 7200]: del self.rows[k]
            self.rows[key] = row
        def go():
            try: row['value'] = fn(lambda text: row['notes'].append(text))
            except Trouble as e: row['error'] = str(e)
            except Exception as e: traceback.print_exc(); row['error'] = '本机处理出错：' + (str(e) or type(e).__name__)[:200]
            row['done'] = True; row['time'] = time.time()
        threading.Thread(target=go, daemon=True).start(); return key
    def look(self, key, after):
        row = self.rows.get(key)
        if not row: return dict(done=True, notes=[], error='后台重新启动过。任务没有丢，请在任务里查看结果。')
        return dict(done=row['done'], notes=row['notes'][after:], value=row['value'] if row['done'] else None, error=row['error'])

class Video:
    """视频工作台原样保留，作为一个独立小后台跑在旁边的端口。"""
    def __init__(self): self.process = None; self.lock = threading.Lock(); self.naming = threading.Lock(); self.origin = ''; self.data = DATA / '视频'
    def url(self): return (read(self.data / 'runtime.json') or {}).get('url', '')
    def ping(self):
        u = self.url()
        if not re.fullmatch(r'http://127\.0\.0\.1:\d+', u): return False
        try: return b'csrf' in LOCAL.open(u + '/api/bootstrap', timeout=8).read()
        except OSError: return False
    def start(self, origin):
        with self.lock:
            if self.process and self.process.poll() is None and self.ping(): return self.url()
            env = dict(ENV, ZIMU_VIDEO_DATA=str(self.data), ZIMU_VIDEO_OUT=str(OUT / '视频'), ZIMU_DATA=str(DATA),
                       ZIMU_SKILLS=str(PROGRAM / 'rules'), ZIMU_SHELL=origin, PYTHONDONTWRITEBYTECODE='1')
            self.data.mkdir(parents=True, exist_ok=True); (self.data / 'runtime.json').unlink() if (self.data / 'runtime.json').exists() else None
            log = open(DATA / '视频后台.log', 'ab')
            self.process = subprocess.Popen([sys.executable, str(PROGRAM / ('tests/fake_video.py' if FAKE else 'video/server.py')), '--port', os.environ.get('ZIMU_VIDEO_PORT', '8860' if SOLO else '8840'), '--parent', str(os.getpid())], stdin=subprocess.DEVNULL, stdout=log, stderr=log, env=env, cwd=str(PROGRAM / 'video'))
            for _ in range(150):
                if self.process.poll() is not None: raise Trouble('视频后台没有启动成功，请查看「视频后台.log」。')
                if self.url() and self.ping(): return self.url()
                time.sleep(.1)
            raise Trouble('视频后台启动太慢，请稍后再试。')
    def ask(self, path, timeout=20, **body):
        u = self.url(); token = json.loads(LOCAL.open(u + '/api/bootstrap', timeout=20).read())['csrf']
        req = urllib.request.Request(u + '/api/' + path, json.dumps(body).encode(), {'Content-Type': 'application/json', 'X-Workbench-Token': token})
        try: return json.loads(LOCAL.open(req, timeout=timeout).read())
        except urllib.error.HTTPError as e: raise Trouble(json.loads(e.read()).get('error') or '视频后台没有完成这一步。') from None
    def project(self, name): return self.ask('seedance/project', name=name)['id']
    def stop(self):
        if self.process and self.process.poll() is None: self.process.terminate()

class Projects:
    """一个项目贯穿四个环节：记住它在每个工作台里对应哪一份。"""
    path = DATA / '项目.json'; lock = threading.RLock()
    def load(self): return read(self.path) or dict(current=None, items=[])
    def edit(self, fn):
        with self.lock: db = self.load(); r = fn(db); write(self.path, db); return r
    def call(self, op, b):
        def one(db): 
            r = next((p for p in db['items'] if p['id'] == b.get('id')), None)
            if not r: raise Trouble('找不到这个项目。')
            return r
        def add(db):
            name = safe(b.get('name') or '新项目'); base, n = name, 2
            rows = db['items'] + [g for g in db.get('gone', []) if not g['trashed']]
            while name in {x for p in rows for x in (p['name'], p.get('first'))} or results.clash(dict(name=name), rows) or results.foreign(results.base_of(dict(name=name))): name = '%s %d' % (base, n); n += 1
            r = dict(id=uid(), name=name, created=time.time()); r.update({k: b[k] for k in ('script', 'asset', 'color', 'video') if b.get(k)})
            db['items'].insert(0, r); db['current'] = r['id']; return r
        def bind(db):
            if b['stage'] not in ('script', 'asset', 'color', 'video'): raise Trouble('环节无效。')
            for p in db['items']:
                if p.get(b['stage']) == b['key'] and p['id'] != b['id']: raise Trouble('「%s」已经在用这份内容。' % p['name'])
            r = one(db); r[b['stage']] = b['key']; return r
        def go(db): r = one(db); db['current'] = r['id']; return r
        def look(db):                                                          # auto 跟随系统，light 浅色，dark 深色
            if b['look'] not in ('auto', 'light', 'dark'): raise Trouble('没有这种外观。')
            db['look'] = b['look']; db.pop('dark', None)
        def drop(db):                                                         # 从列表里拿掉；trashed 表示文件也进了废纸篓，不能再找回
            r = one(db); db['items'].remove(r); db['gone'] = ([dict(r, trashed=bool(b.get('files')), left=time.time())] + db.get('gone', []))[:200]
            if db['current'] == r['id']: db['current'] = db['items'][0]['id'] if db['items'] else None
            return r
        def back(db):
            r = next((x for x in db.get('gone', []) if x['id'] == b['id'] and not x['trashed']), None)
            if not r: raise Trouble('这个项目已经找不回来了。')
            db['gone'].remove(r); r = {k: v for k, v in r.items() if k not in ('trashed', 'left')}; db['items'].insert(0, r); return r
        def rename(db):                                                       # 只改名字和成果文件夹；软件自己用的原件还在原处
            r = one(db); name = safe(b.get('name') or '', '')
            if not name: raise Trouble('名称不能为空。')
            if name == r['name']: return r
            if any(name in (p['name'], p.get('first')) for p in db['items'] + [g for g in db.get('gone', []) if not g['trashed']] if p is not r): raise Trouble('已经有一个项目叫「%s」了，请换一个名称。' % name)
            rows = db['items'] + [g for g in db.get('gone', []) if not g['trashed']]; hit = results.clash(dict(r, name=name), rows)
            if hit: raise Trouble('这个名称会和「%s」的文件夹套在一起，请换一个名称。' % hit)
            results.rename(r, name); return r
        if op == 'list': return self.load()
        if op == 'place': return results.place(one(self.load()) if b.get('id') else None)
        if op == 'checkPlace': return results.check(b.get('to'), self.load()['items']) or str(results.HOME / results.NAME)      # 先看能不能用，再问要不要迁移
        if op == 'checkNest':                                                 # 项目文件夹想挪到这里：在不在成果文件夹里面
            db = self.load(); q, d, same = results.nook(one(db), b.get('to'), db['items'] + [g for g in db.get('gone', []) if not g['trashed']])
            return dict(outside=bool(q.get('out')), same=same, show=results.shown(d))
        if op == 'weigh': return results.weigh(one(self.load()))
        if op == 'drop':
            p = one(self.load()); names = {p['name'], p.get('first')}
            if any(j['state'] in ('排队', '生成中') and (j.get('project') in names or j.get('project') == p.get('video')) for j in job_rows() + clip_rows()): raise Trouble('「%s」还有任务在做。等它做完，或先停止，再删除。' % p['name'])
            with results.LOCK:
                r = self.edit(drop)
                if b.get('files'):
                    try: results.discard(p, self.load()['items'] + [g for g in self.load().get('gone', []) if not g['trashed']], ENGINE.forget(names))
                    except (Trouble, OSError) as e: raise Trouble('项目已经从列表里删掉，但有些文件没能放进废纸篓：%s' % e) from None
            return r
        if op == 'tidy': return str(results.sync(one(self.load())))
        if op == 'folder':                                                    # 先整理到最新，再打开这一步的文件夹
            d = results.folder(next(p for p in self.load()['items'] if p['id'] == b['id']), b.get('step')); FAKE or show(d); return str(d)
        if op != 'rename': return self.edit(dict(add=add, bind=bind, open=go, look=look, back=back)[op])
        with results.LOCK: r = self.edit(rename)
        if r.get('video'):
            try: VIDEO.start(VIDEO.origin); VIDEO.ask('seedance/rename', project=r['video'], name=r['name'])
            except (Trouble, OSError, AttributeError): pass                   # 视频后台没开也不影响改名，只是打包时用旧名字
        return r

ENGINE = tasks.Engine({k: (channels.FakeText() if k.endswith('-text') else REAL[k] if k == 'libtv' else channels.Fake()) for k in REAL} if FAKE else REAL)
DESKS = dict(script=script.Script(), asset=asset.Asset(ENGINE, FAKE), color=color.Color(ENGINE, FAKE)); DESKS['script'].quiet = FAKE
OWNER = {}
FLOWS, VIDEO, PROJECTS = Flows(), Video(), Projects()
DESKS['studio'] = studio.Studio(ENGINE, PROJECTS, FAKE); DESKS['talk'] = talk.Talk(ENGINE, PROJECTS); DESKS['film'] = film.Film(ENGINE, PROJECTS, FAKE)
def video_key(p, origin):
    """这个项目在视频台里的编号，没有就建。资产页和视频页都从这里拿，不会建出两份。"""
    VIDEO.start(origin)
    with VIDEO.naming:
        now = next(x for x in PROJECTS.load()['items'] if x['id'] == p['id'])
        if not now.get('video'): now['video'] = VIDEO.project(now['name']); PROJECTS.call('bind', dict(id=now['id'], stage='video', key=now['video']))
        return now['video']
def canvas(asset_pid, rows=1):
    """这个项目的 LibTV 画布。资产、声音、视频都用同一张。"""
    p = next((x for x in PROJECTS.load()['items'] if x.get('asset') == asset_pid), None)
    if not p: raise Trouble('请先从左上角打开这个项目，再用 LibTV 生成。')
    return VIDEO.ask('libtv/ensure', 120, project=video_key(p, VIDEO.origin), rows=rows)['canvas']
DESKS['asset'].canvas = DESKS['studio'].canvas = canvas
def jimeng(op, **more): VIDEO.start(VIDEO.origin); return VIDEO.ask('online/' + op, 180, id='jimeng', **more)
DESKS['asset'].jimeng = jimeng
ACCOUNT = dict(time=0, rows=[])
def deck(op, k): VIDEO.start(VIDEO.origin); return VIDEO.ask('online/' + op, 60, **(dict(id=k) if k else {}))
QUOTA = quota.Quota(deck, lambda: ENGINE.find(), lambda: cached(DATA / '视频/state.json').get('jobs', {}).values())

def share():
    """换到别的 AI 时，把 Codex 里有、它没有的 skill 装过去。测试模式不碰真的文件夹。"""
    return skills.share(channels.who()) if not FAKE or os.environ.get('ZIMU_SKILL_HOME') else skills.share('')
# ZIMU-PERSON-google start
def google_status(code, output):
    if tasks.google_verification(output):
        return dict(state='verify', text='Google账号需要验证')
    if code == 0:
        try:
            data, _ = json.JSONDecoder().raw_decode(output.lstrip())
            groups = data['command']['data']['groups']
            if isinstance(groups, list) and groups:
                return dict(state='ready', text='Google额度查询已通过')
        except (ValueError, KeyError, TypeError):
            pass
    return dict(state='unknown', text='暂时无法确认Google额度，请稍后重新检查')


def verify_google(open_page):
    """只查工作台使用的通道。验证地址仅在本人点击时交给浏览器，不回传给页面。"""
    if FAKE:
        return dict(state='unknown', text='测试模式下不连接Google')
    try:
        r = subprocess.run([channels.agy(), 'usage', '--json'], env=ENV, stdin=subprocess.DEVNULL,
                           capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=25)
    except (Trouble, OSError, subprocess.SubprocessError):
        return dict(state='unknown', text='无法查询Google额度，请在「全部任务」检查账号登录状态')
    ACCOUNT['time'] = 0
    output = r.stdout + '\n' + r.stderr
    status = google_status(r.returncode, output)
    if not open_page or status['state'] != 'verify':
        return status
    # 不使用历史日志里的过期地址。不接受前端传入网址，不打开任意外链。
    for link in re.findall(r"""https://accounts\.google\.com/[^\s"'<>\x00-\x1f]+""", output):
        link = link.rstrip('.,)。')
        dest = urllib.parse.urlsplit(link)
        if (dest.scheme == 'https' and dest.netloc == 'accounts.google.com' and
                dest.path == '/v3/signin/continue' and dest.query and '\\' not in link):
            try:
                system.launch(link)
            except OSError:
                status['text'] = '未能打开Google验证页，请稍后再试'
            else:
                status['text'] = '请用工作台同一账号完成验证，再点「重新检查」'
            return status
    status['text'] = 'Google未提供可用的验证链接，请稍后重新检查'
    return status
# ZIMU-PERSON-google end
def accounts(force=False):
    """只看登录状态和额度，不碰任何密钥。"""
    if FAKE: return [dict(name='测试模式', ok=True, text='不会真的生成图片')]
    who = {channels.who(), channels.who('talk')}
    if not force and time.time() - ACCOUNT['time'] < 300: return ACCOUNT['rows']
    def ask(*cmd):
        try: r = subprocess.run(cmd, capture_output=True, text=True, timeout=25, env=ENV, stdin=subprocess.DEVNULL); return r.returncode, r.stdout + r.stderr
        except (OSError, subprocess.SubprocessError): return 1, ''
    def job(k, *cmd):
        if k in channels.HIDDEN: return None, ''
        try: return ask(getattr(channels, k)(), *cmd)
        except Trouble as e: return None, str(e)
    with ThreadPoolExecutor(5) as ex: g, u, c, a, tv = [f.result() for f in [ex.submit(job, *x) for x in (('agy', 'login', '--status'), ('agy', 'usage', '--json'), ('codex', 'login', 'status'), ('claude', 'auth', 'status'), ('libtv', 'account', 'info'))]]
    rows = []
    if g[0] is not None:
        code, out = g; mail = re.search(r'[\w.+-]+@[\w.-]+', out); left = ''
        if code == 0:
            try: left = '　'.join('%s剩 %d%%' % ({'gemini-5h': '近 5 小时', 'gemini-weekly': '本周'}[x['id']], round(x['remaining_fraction'] * 100))
                                 for g in json.loads(u[1])['command']['data']['groups'] for x in g['buckets'] if x['id'].startswith('gemini-'))
            except (ValueError, KeyError, TypeError): pass
        rows.append(dict(name='反重力（Gemini 和 Nano Banana 都用它）', ok=code == 0, text=(mail.group() if mail else '已登录') + ('　' + left if left else '') if code == 0 else '还没有登录', login='agy'))
        # ZIMU-PERSON-account start
        if code == 0:
            status = google_status(*u)
            rows[-1]['google'] = status['state']
            if status['state'] != 'ready': rows[-1].update(ok=False, login=None, text=status['text'])
        # ZIMU-PERSON-account end
    else: rows.append(dict(name='反重力（Gemini 和 Nano Banana 都用它）', ok=False, text='还没有安装'))
    for k in ('trae', 'kimi', 'buddy'):
        path = kit.find(k)
        if path or k in who: ok = path and kit.login_ok(k, path)[0]; rows.append(dict(name=kit.KITS[k]['name'], ok=bool(ok), text='已登录' if ok else '还没有登录' if path else '还没有安装', login=k if path else None, idle=k not in who))
    for k, name, (code, out) in (('codex', 'Codex', c), ('claude', 'Claude', a)):
        if k in channels.HIDDEN: continue
        if code is None: rows.append(dict(name=name, ok=False, text=out, idle=k not in who)); continue
        ok = code == 0 if k == 'codex' else '"loggedIn": true' in out
        rows.append(dict(name=name, ok=ok, text='已登录' if ok else '还没有登录', login=k, idle=k not in who))
    key = (Path.home() / '.config/seedance-chat/api_key').is_file()          # 只看有没有，不读内容
    if key: rows.append(dict(name='火山方舟·Seedance（视频，备用）', ok=True, text='密钥已填写'))      # 默认走 LibTV，没填就不提，免得以为非填不可
    code, out = tv; name = re.search(r'"memberName":\s*"([^"]+)"', out or '')
    rows.append(dict(name='在线画布 · LibTV', ok=code == 0, text='已登录' + ('　' + name[1] if name else '') if code == 0 else '还没有登录。用别的平台就不用管' if code is not None else '还没有安装'))
    ACCOUNT.update(time=time.time(), rows=rows); return rows

def local(url):
    """网页上一张图的地址 → 它在电脑里的原文件。右键菜单用。"""
    path = urllib.parse.unquote(urllib.parse.urlparse(str(url)).path)
    m = re.fullmatch(r'/asset/media/([\w.]+)', path)
    if m: return asset.media(m[1])
    m = re.fullmatch(r'/color/img/\w+/([\w-]+)', path)
    if m: return DESKS['color'].path(m[1])
    m = re.fullmatch(r'/script/board/([0-9a-f]{64})', path)
    if m: return script.board(m[1])
    m = re.fullmatch(r'/job/(\w+)', path)
    if m: return Path(ENGINE.get(m[1])['result'][0])
    raise Trouble('这张图没有对应的原文件。')
def picture(b):
    f = Path(local(b['url'])); act = b['act']; home = 'asset' if 'at=asset' in str(b['url']) else 'color' if '/color/' in str(b['url']) else ''
    if not f.is_file(): raise Trouble('图片已经移动或不存在。')
    if act == 'copy': tool('copy', f); return '已复制，可以直接粘贴'
    if act == 'save':
        name = safe(b.get('name') or ('分镜图' if re.fullmatch('[0-9a-f]{32,}', f.stem) else f.stem)); dest = DOWNLOADS / (name + f.suffix)
        if dest.exists() and dest.read_bytes() == f.read_bytes(): return '「下载」里已经有这张了'
        place(f, dest); return '已存到「下载」'
    if FAKE: return str(results.visible(f, step=home) if act == 'reveal' else f)
    if act == 'reveal': return reveal(results.visible(f, step=home))
    if act == 'open': system.view(f); return None
    raise Trouble('操作不存在。')

def progress(pid):
    p = next((p for p in PROJECTS.load()['items'] if p['id'] == pid), None)
    if not p: return None
    clips = sum(j.get('project') == p.get('video') and j.get('status') == 'completed' and bool(j.get('videos')) for j in (read(DATA / '视频/state.json') or {}).get('jobs', {}).values()) if p.get('video') else 0
    return dict(picks.progress(read(DATA / '资产.json', {}), p.get('asset'), read(DATA / '调色.json', {}), p.get('color')), clips=clips)
def tones(aid):
    p = next((p for p in PROJECTS.load()['items'] if aid and p.get('asset') == aid), {})
    return {k: dict(image=v['image'], hd=v.get('hd') or 0, plain=v.get('label') == '原图' or '高清' in str(v.get('label'))) for k, (v, _) in picks.tones(read(DATA / '资产.json', {}), aid, read(DATA / '调色.json', {}), p.get('color')).items()}
def tone_story(aid, item):
    p = next((p for p in PROJECTS.load()['items'] if aid and p.get('asset') == aid), {}); db = read(DATA / '调色.json', {})
    hit = picks.tones(read(DATA / '资产.json', {}), aid, db, p.get('color')).get(item)
    if not hit: raise Trouble('这张定稿现在没有用调色的版本。')
    v = hit[0]; tile = next(a for a in db['assets'] if any(x['id'] == v['id'] for x in a.get('versions', [])))
    return dict(steps=DESKS['color'].story(tile, v), hd=v.get('hd') or 0, time=v.get('time'))
def cast(key):
    """分镜表里的「人物」：资产页拆出来的人，各自在哪几镜出场。"""
    at = next((p.get('asset') for p in PROJECTS.load()['items'] if key and p.get('script') == key), None)
    pr = next((x for x in (read(DATA / '资产.json') or {}).get('projects', []) if at and x['id'] == at), None)
    if not pr: return None
    people = {}
    for x in pr['assets']:
        if x['type']: continue
        name = re.sub(r'(?:\s*·\s*新版本\d*)+$', '', x['name']).strip(); row = people.setdefault(name, dict(name=name, root=x.get('group') or re.sub(r'[（(].*?[)）]', '', name).strip(), links=[]))
        row['links'] += [n for n in x.get('links') or [] if n not in row['links']]
    return dict(people=list(people.values()), shots=[dict(n=s['n'], name=s['name']) for s in pr.get('shots', [])])
CLIPS = {'queued': '排队', 'connecting': '生成中', 'running': '生成中', 'waiting': '生成中', 'collecting': '生成中', 'completed': '完成', 'needs_input': '待核对', 'failed': '失败', 'interrupted': '未发送', 'paused': '未发送'}
SEEN = {}
def cached(f):
    """任务列表每一两秒看一次，文件没变就不重读。"""
    try: s = f.stat(); mark = (s.st_mtime_ns, s.st_size)
    except OSError: return {}
    if SEEN.get(f, (0,))[0] != mark: SEEN[f] = (mark, read(f) or {})
    return SEEN[f][1]
def clip_rows():
    names = {p.get('video'): p['name'] for p in PROJECTS.load()['items'] if p.get('video')}; rows = []
    for j in cached(DATA / '视频/state.json').get('jobs', {}).values():
        if j.get('kind') != 'video' or j.get('deletedAt') or j.get('project') not in names: continue
        state = CLIPS.get(j['status'], '未发送'); begin = datetime.fromisoformat(j.get('confirmedAt') or j['created']).timestamp()
        spec = ' '.join(x for x in (j.get('model'), '%s 秒' % j.get('duration'), str(j.get('resolution') or '').upper(), '无声' if j.get('generateAudio') is False else '') if x)
        rows.append(dict(id=j['id'], kind='video', step='video', title=j['title'], version=j.get('version'), project=j['project'], owner=names[j['project']], spec=spec, state=state, why=j.get('error') or '',
                         time=begin, begin=begin, end=None if state in ('排队', '生成中') else datetime.fromisoformat(j['updated']).timestamp(), image=bool(j.get('videos'))))
    for f in (DATA / '视频/writing').glob('*/*.json'):
        j = cached(f)
        if j.get('project') not in names: continue
        end = f.stat().st_mtime
        rows.append(dict(id=j['id'], kind='video', step='prompt', title='视频提示词 · 第 ' + '、'.join(str(p['number']) for p in j.get('parts', [])) + ' 段', project=j['project'], owner=names[j['project']],
                         state={'running': '生成中', 'ready': '完成'}.get(j['state'], '失败'), why=j.get('error') or '', spec=j.get('writer') or '', time=j['time'] / 1000, begin=j['time'] / 1000, end=None if j['state'] == 'running' else end, image=False))
    return sorted(rows, key=lambda r: -r['time'])[:60]
def clip_picture(jid):
    j = cached(DATA / '视频/state.json')['jobs'][jid]; out = DATA / '缩略图' / ('视频-%s.jpg' % jid)
    if not out.is_file():
        f = next((f for f in sorted(Path(j['out']).iterdir()) if f.suffix.lower() in ('.mp4', '.mov', '.m4v', '.webm')), None); tmp = out.with_name(uid() + '.jpg'); out.parent.mkdir(exist_ok=True)
        if not f: raise Trouble('这条视频已经移动或不存在。')
        subprocess.run([*system.media('video/bin'), str(f), '--thumbnail', str(tmp)], capture_output=True, timeout=20, check=True); os.replace(tmp, out)
    return out
def job_rows():
    rows = sorted((j for j in ENGINE.find() if j.get('step') != 'talk'), key=lambda j: -j['time'])[:80]
    # ZIMU-PERSON-history start
    for j in rows:
        if j.get('channel') in ('agy', 'agy-text') and j['state'] == '失败' and (j.get('kind') == 'google_verify' or tasks.google_verification(j.get('said'))):
            j['why'] = '当时Google账号需要验证'
        elif j.get('channel') in ('agy', 'agy-text') and j['state'] == '失败' and tasks.google_model_error(j.get('said')):
            j['why'] = '当时指定的Gemini型号不可用，图片未提交' if j['channel']=='agy' else '当时指定的Gemini型号不可用'
    # ZIMU-PERSON-history end
    return [dict({k: j.get(k) for k in ('id', 'desk', 'title', 'project', 'state', 'why', 'time', 'begin', 'end', 'channel', 'model', 'step', 'page')}, image=bool(j.get('result')) and j.get('step') == 'image') for j in rows]
def terminal(k):
    """要用户自己在命令行窗口里登录的，开一个看得见的窗口。"""
    system.console([getattr(channels, k)(), *dict(claude=('auth', 'login'), trae=('login', '--personal')).get(k, ('login',))], DATA / '登录.command')
def shell(op, b):
    # ZIMU-PERSON-verify start
    if op == 'verifyGoogle': return verify_google(b.get('open') is True)
    # ZIMU-PERSON-verify end
    if op == 'jobs': return job_rows() + clip_rows()
    if op == 'progress': return progress(b.get('id'))
    if op == 'tones': return tones(b.get('id'))
    if op == 'toneStory': return tone_story(b.get('id'), b.get('item'))
    if op == 'adoptImage': return DESKS['asset'].import_files([DESKS['color'].path(b['id'])], 'image')[0]['value']      # 调色页归过来的图，资产页自己留一份
    if op == 'cast': return cast(b.get('script'))
    if op == 'accounts': return accounts(b.get('force'))
    if op == 'quota': return QUOTA.rows(bool(b.get('force')), str(b.get('only') or ''))      # 各家还剩多少额度
    if op == 'quotaSite': return FAKE or system.launch(quota.SHOPS[b['id']][2])
    if op == 'rankSite': return FAKE or system.launch('https://arena.ai/leaderboard')
    if op == 'picture': return picture(b)
    if op == 'ai':
        step = str(b.get('step') or '')            # talk 是剧本这一步的那一份
        if b.get('pick'): channels.choose(b['pick'], step); ACCOUNT['time'] = 0
        if b.get('rough'): channels.choose(b['rough'], 'rough')
        k = channels.who(step)
        if 'model' in b: channels.choose_model(k, b['model'], dict(channels.models(k)).get(b['model'], '') if b['model'] else '')
        def here(k):
            try: return bool(getattr(channels, k)())
            except Trouble: return k == 'codex'
        return dict(now=k, model=channels.model(k), draws=channels.maker(channels.drawer(k)), rough=channels.who('rough'), roughs=[dict(key='codex', name='Codex · ' + channels.IMAGE['codex-image']), dict(key='agy', name=channels.IMAGE['agy'])], show=channels.model_name(channels.who()), talk=channels.model_name(channels.who('talk')), skills=share(), rest=channels.who(), talker=channels.who('talk'), all=[dict(key=k, name=v[0], via=channels.VIA[k], here=here(k)) for k, v in channels.shown().items()])
    if op == 'models':                             # 模型清单要问对方，可能要两三秒，所以单独取
        k = channels.who(str(b.get('step') or '')); rows = channels.models(k); now = channels.model(k)
        return dict(ai=k, now=now, show=channels.model_name(channels.who()), talk=channels.model_name(channels.who('talk')), rest=channels.who(), talker=channels.who('talk'), all=[dict(key=i, name=n) for i, n in rows + ([(now, now)] if now not in dict(rows) else [])])
    if op == 'jobFolder': return show(ENGINE.folder(ENGINE.get(b['id'])))
    if op == 'look': return ENGINE.look(b['id'])['state']
    if op == 'video': return VIDEO.start(b['origin'])
    if op == 'videoProject':
        return video_key(b, b['origin'])
    if op == 'login':                              # 只负责打开登录，账号密码由用户自己在官方页面填
        ACCOUNT['time'] = 0; return kit.login(b['who'], terminal)
    if op == 'openOut':
        d = results.root(); d.mkdir(parents=True, exist_ok=True) if d == results.HOME / results.NAME else None      # 设置里的「打开」：装着全部项目的那一层
        if not d.is_dir(): raise Trouble('找不到成果文件夹。如果在移动硬盘上，请先插上。')
        return str(d) if FAKE else show(d)
    raise Trouble('操作不存在：' + op)

def busy(mine=0):
    """还有没有正在做的事。更新会重开软件，做到一半的不能打断。"""
    return any(j['state'] in ('排队', '生成中') for j in job_rows() + clip_rows()) or sum(not r['done'] for r in list(FLOWS.rows.values())) > mine      # 调色、写剧本这类短的也算；mine 是问的人自己占的
class Kit:
    """全局设置和首次引导：部署与预登录、AI 模型、更新。"""
    WAITS = ('install', 'update', 'download')
    def install(self, b, note): return kit.install(b, note)
    def update(self, b, note): return kit.update(b, note, lambda: busy(1))
    def download(self, b, note): return update.download(note)
    def call(self, op, b):
        if op == 'rows': return kit.rows(b.get('force'))
        if op == 'mac': return kit.mac()
        if op == 'canvas': VIDEO.start(VIDEO.origin); return VIDEO.ask('online/' + {'rows': 'rows', 'pick': 'pick', 'connect': 'connect', 'forget': 'forget', 'info': 'info', 'site': 'site'}[b.get('do', 'rows')], 90, id=b.get('id'), on=b.get('on'))      # 在线画布：选用、连接、断开
        if op == 'stop': return kit.stop(b['id'])
        if op == 'site': return FAKE or system.launch(kit.KITS[b['id']]['site'])
        if op == 'login': return kit.login(b['id'], terminal)
        if op == 'logout': return kit.logout(b['id'])
        if op == 'news':                                                      # 只看记着的结果，不联网，网页可以常问
            s = update.state(); return dict(app=s, kits=sum(bool(r['latest']) for r in kit.SEEN['rows'] or []), guided=bool(kit.setting().get('guided')))
        if op == 'check':                                                     # 用户点「全局检测」：软件、账号、新版一起查
            with ThreadPoolExecutor(2) as ex: a = ex.submit(kit.check); u = ex.submit(update.check); a.result(); s = u.result()
            return dict(app=s, rows=kit.rows(True))
        if op == 'auto': return kit.setting(**{k: bool(b[k]) for k in ('autoCheck', 'autoDownload') if k in b}) and update.state()
        if op == 'guided':                                                    # 引导走完：没登录 Codex 的，默认就交给 Gemini，不让新手一上来就卡住
            have = {r['id']: r for r in kit.rows()}; now = kit.setting(guided=True)
            if have['agy']['login'] and not have['codex']['login']: kit.setting(ai=now.get('ai') if now.get('ai') not in (None, 'codex') else 'agy', roughAi='agy'); return True
            return False
        if op == 'apply': return update.apply(busy)
        if op == 'busy': return busy()
        if op == 'ark': return (Path.home() / '.config/seedance-chat/api_key').is_file()
        if op == 'told': kit.setting(told=str(b.get('version') or '')[:20]); return True      # 这一版的更新说明已经给用户看过
        if op == 'star': return dict(done=False, stars=update.NOW['stars']) if FAKE and not os.environ.get('ZIMU_STAR') else update.star()
        if op == 'stars': return None if FAKE and not os.environ.get('ZIMU_STAR') else update.stars()
        if op == 'home': s = update.state(); return s['home'] and not FAKE and system.launch(s['home'])
        raise Trouble('操作不存在：' + op)

def solo(f, path):
    """独立版（子牧资产工作台）：页面还是同一套，只在发给网页前加上它自己的脚本，并把提到剧本、镜头、视频的说法换掉。原文件不动。"""
    s = f.read_text('utf-8'); at = f.relative_to((PROGRAM / 'web').resolve()).as_posix()
    if at == 'color/index.html': s = s.replace('<html lang="zh-CN">', '<html lang="zh-CN" class="solo">')
    elif at in ('shell/index.html', 'asset/index.html'):
        k = at.split('/')[0]; s = s.replace('<html lang="zh-CN">', '<html lang="zh-CN" class="solo">').replace('</head>', '<link rel="stylesheet" href="/solo/%s.css"></head>' % k).replace('</body>', '<script src="/solo/%s.js"></script></body>' % k)
        # ZIMU-PERSON-markdown start
        if k == 'asset':
            scripts = ''.join(f'<script src="/script/res/markdown/{lib}.min.js"></script>' for lib in ('purify', 'toastui-editor-all'))
            s = s.replace('<script src="/solo/asset.js">', scripts + '<script src="/solo/asset.js">')
        # ZIMU-PERSON-markdown end
        if k == 'shell': s = s.replace('子牧AIGC工作台', BRAND).replace('/shell/zimu-logo.png', '/asset/AssetDesk.png')
    elif at.startswith(('asset/', 'shell/', 'color/')):
        for old, new in cached(PROGRAM / 'web/solo/说法.json').get(at, []): s = s.replace(old, new)
    if at == 'shell/settings.js': s = s.replace('/shell/zimu-logo.png', '/asset/AssetDesk.png')
    return system.page(s)
class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def send(self, data, kind='application/json; charset=utf-8', status=200, cache='no-store'):
        self.send_response(status); self.send_header('Content-Type', kind); self.send_header('Content-Length', str(len(data))); self.send_header('Cache-Control', cache)
        self.send_header('X-Content-Type-Options', 'nosniff'); self.send_header('Referrer-Policy', 'same-origin'); self.send_header('X-Frame-Options', 'SAMEORIGIN')
        self.end_headers()
        try: self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError): pass
    def json(self, value, status=200): self.send(json.dumps(value, ensure_ascii=False).encode(), status=status)
    def mine(self): return self.headers.get('Host') == '127.0.0.1:%d' % self.server.server_port
    def file(self, path, cache='no-store'):
        kind = mimetypes.guess_type(path.name)[0] or 'application/octet-stream'
        web = system.SPEAK and path.suffix in ('.html', '.js', '.css') and 'markdown' not in path.parts and PROGRAM in path.parents
        self.send(system.page(path.read_text('utf-8')) if web else path.read_bytes(), kind + ('; charset=utf-8' if kind.startswith('text/') or 'javascript' in kind else ''), cache=cache)
    def stream(self, path):
        """视频要能拖进度条：对方要哪一截就给哪一截。"""
        size = path.stat().st_size; m = re.fullmatch(r'bytes=(\d*)-(\d*)', self.headers.get('Range') or ''); a, z = 0, size - 1
        if m and (m[1] or m[2]): a, z = (int(m[1]), min(int(m[2] or size - 1), size - 1)) if m[1] else (max(0, size - int(m[2])), size - 1)
        if a > z: self.send_response(416); self.send_header('Content-Range', 'bytes */%d' % size); self.send_header('Content-Length', '0'); return self.end_headers()
        self.send_response(206 if m else 200); self.send_header('Content-Type', mimetypes.guess_type(path.name)[0] or 'video/mp4'); self.send_header('Accept-Ranges', 'bytes'); self.send_header('Content-Length', str(z - a + 1)); self.send_header('Cache-Control', 'no-store')
        if m: self.send_header('Content-Range', 'bytes %d-%d/%d' % (a, z, size))
        self.end_headers(); left = z - a + 1
        try:
            with open(path, 'rb') as f:
                f.seek(a)
                while left > 0 and (part := f.read(min(1 << 18, left))): self.wfile.write(part); left -= len(part)
        except (BrokenPipeError, ConnectionResetError): self.close_connection = True
    def do_GET(self):
        if not self.mine(): return self.json(dict(error='仅允许本机访问。'), 403)
        u = urllib.parse.urlparse(self.path); path = urllib.parse.unquote(u.path); q = dict(urllib.parse.parse_qsl(u.query))
        try:
            m = re.fullmatch(r'/asset/media/([\w.]+)', path)
            if m: f = asset.media(m[1]); return self.file(thumb(f, max(64, min(int(q['size']), 2048))) if q.get('size') else f, 'private, max-age=86400')
            m = re.fullmatch(r'/asset/eagle/(\w+)', path)
            if m: big = 'big' in q; return self.file(thumb(eagle.picture(m[1], small=not big), 2048 if big else 480), 'private, max-age=3600')
            m = re.fullmatch(r'/color/img/(thumb|preview|full)/([\w-]+)', path)
            if m: f = DESKS['color'].path(m[2]); return self.file(f if m[1] == 'full' else thumb(f, 480 if m[1] == 'thumb' else 1600), 'private, max-age=86400')
            m = re.fullmatch(r'/color/ref/([\w-]+)', path)
            if m: return self.file(DESKS['color'].record(m[1]).with_suffix('.jpg'), 'private, max-age=86400')
            m = re.fullmatch(r'/color/try/(\w+)/([\w-]+)', path)
            if m: return self.file(DESKS['color'].sample(m[1], m[2], max(0, min(float(q.get('force', .8)), 1))), 'private, max-age=86400')
            m = re.fullmatch(r'/script/board/([0-9a-f]{64})', path)
            if m: return self.file(script.board(m[1]), 'private, max-age=86400')
            m = re.fullmatch(r'/job/(\w+)', path)
            if m: j = ENGINE.get(m[1]); return self.file(thumb(j['result'][0], 640))
            m = re.fullmatch(r'/film/(clip|strip)/([0-9a-f]{16})', path)
            if m: return self.stream(DESKS['film'].clip(m[2])) if m[1] == 'clip' else self.file(DESKS['film'].picture(m[2]), 'private, max-age=3600')
            m = re.fullmatch(r'/film/sound/([0-9a-f]{16})', path)
            if m: return self.json(DESKS['film'].sound(m[1]))
            m = re.fullmatch(r'/film/take/(\w+)/(\d+)', path)
            if m: return self.stream(DESKS['film'].take(m[1], m[2]))
            m = re.fullmatch(r'/clip/([0-9a-f]{16})', path)
            if m: return self.file(clip_picture(m[1]))
            if path == '/health': return self.json(dict(app='zimu', pid=os.getpid(), version=update.VERSION, **(dict(busy=busy()) if q.get('busy') else {})))
            root = (PROGRAM / 'web').resolve(); f = (root / ('shell/index.html' if path == '/' else path.lstrip('/'))).resolve()
            if f.is_dir(): f = f / 'index.html'
            if root not in f.parents or not f.is_file(): return self.json(dict(error='页面不存在。'), 404)
            return self.send(solo(f, path), (mimetypes.guess_type(f.name)[0] or 'text/html') + '; charset=utf-8') if SOLO and f.suffix in ('.html', '.js') else self.file(f, 'private, max-age=86400' if '/logo/' in path else 'no-store')
        except (Trouble, OSError, KeyError, ValueError, TypeError, subprocess.SubprocessError) as e: self.json(dict(error=str(e)), 404)
    def do_POST(self):
        origin = 'http://127.0.0.1:%d' % self.server.server_port; n = int(self.headers.get('Content-Length') or 0)
        if not self.mine() or self.headers.get('X-Zimu') != '1' or self.headers.get('Origin', origin) != origin or n > 300 << 20:
            self.close_connection = True; return self.json(dict(error='请求来源无效。'), 403)
        u = urllib.parse.urlparse(self.path)
        try:
            if u.path == '/api/upload':           # 网页拖进来的文件先落地成临时文件，再按路径处理
                name = safe(dict(urllib.parse.parse_qsl(u.query)).get('name') or '文件'); d = DATA / '拖入' / time.strftime('%Y%m%d') / uid(); d.mkdir(parents=True)
                with open(d / name, 'wb') as f:
                    while n > 0:
                        part = self.rfile.read(min(1 << 20, n))
                        if not part: raise Trouble('文件没有传完，请重新拖入。')
                        f.write(part); n -= len(part)
                return self.json(dict(value=str(d / name)))
            b = json.loads(self.rfile.read(n) or b'{}'); m = re.fullmatch(r'/api/(\w+)/(\w+)', u.path)
            if u.path == '/api/wait': return self.json(FLOWS.look(b['id'], b.get('after', 0)))
            if not m: raise Trouble('操作不存在。')
            desk, op = m.groups(); b['origin'] = origin
            if desk in ('asset', 'color') and b.get('page'):                       # 两个窗口同时开着，旧窗口不能盖掉新窗口存的内容
                if op == 'boot': OWNER[desk] = b['page']
                if op == 'save' and OWNER.get(desk, b['page']) != b['page']: raise Trouble('已经在另一个窗口打开，这里不再保存。请刷新这个窗口。')
            if desk == 'shell': return self.json(dict(value=shell(op, b)))
            if (desk, op) == ('projects', 'settle'): return self.json(dict(wait=FLOWS.start(lambda note: results.settle(PROJECTS, b.get('to'), bool(b.get('bring')), note))))
            if (desk, op) == ('projects', 'nest'): return self.json(dict(wait=FLOWS.start(lambda note: results.nest(PROJECTS, b.get('id'), b.get('to'), bool(b.get('sure')), note))))
            if desk == 'projects': return self.json(dict(value=PROJECTS.call(op, b)))
            if (desk, op) == ('asset', 'codexTask'): return self.json(dict(wait=FLOWS.start(lambda note: DESKS['asset'].codex_task(b, note))))
            if desk == 'asset' and op in ('voiceWrite', 'voiceMake'): return self.json(dict(wait=FLOWS.start(lambda note: getattr(DESKS['asset'], op)(b, note))))
            if desk == 'studio' and op in studio.Studio.WAITS: return self.json(dict(wait=FLOWS.start(lambda note: getattr(DESKS['studio'], op)(b, note))))
            if desk == 'kit' and op in Kit.WAITS: return self.json(dict(wait=FLOWS.start(lambda note: getattr(KIT, op)(b, note))))
            if desk == 'kit': return self.json(dict(value=KIT.call(op, b)))
            if desk == 'film' and op in film.Film.WAITS: return self.json(dict(wait=FLOWS.start(lambda note: getattr(DESKS['film'], op)(b, note))))
            if (desk, op) == ('color', 'grab'): return self.json(dict(wait=FLOWS.start(lambda note: DESKS['color'].grab(b, note))))
            if (desk, op) == ('color', 'run'): return self.json(dict(wait=FLOWS.start(lambda note: DESKS['color'].run(b['job'], note))))
            return self.json(dict(value=DESKS[desk].call(op, b)))
        except Trouble as e: self.json(dict(error=str(e)))
        except Exception as e: traceback.print_exc(); self.json(dict(error='本机处理出错：' + (str(e) or type(e).__name__)[:200]))

KIT = Kit()
class Server(ThreadingHTTPServer): daemon_threads = True; request_queue_size = 64; allow_reuse_address = not system.WIN      # Windows 上开着它，两个程序会悄悄共用一个端口

def main():
    a = argparse.ArgumentParser(); a.add_argument('--port', type=int, default=8850 if SOLO else 8830); a.add_argument('--parent', type=int); a.add_argument('--hold', action='store_true'); a = a.parse_args()
    DATA.mkdir(parents=True, exist_ok=True); lock = open(DATA / 'server.lock', 'a')
    try: system.lock(lock)                     # 同一份数据只允许一个后台
    except BlockingIOError: print(json.dumps(dict(url=(read(DATA / 'runtime.json') or {}).get('url'), reused=True)), flush=True); return
    for port in range(a.port, a.port + 20):
        try: http = Server(('127.0.0.1', port), Handler); break
        except OSError:
            if port == a.port + 19: raise
    shutil.rmtree(DATA / '临时', ignore_errors=True); ENGINE.start()
    write(DATA / 'runtime.json', dict(url='http://127.0.0.1:%d' % port, pid=os.getpid()))
    VIDEO.origin = 'http://127.0.0.1:%d' % port
    print(json.dumps(dict(url=VIDEO.origin)), flush=True)
    def end(*_): VIDEO.stop(); DESKS['film'].stop(); os._exit(0)
    signal.signal(signal.SIGTERM, end); signal.signal(signal.SIGINT, end)
    if a.hold: threading.Thread(target=system.held, args=(end,), daemon=True).start()
    if a.parent:                                                              # 外壳没了，后台跟着退；正在出图的独立进程不受影响
        threading.Thread(target=system.watch, args=(a.parent, end), daemon=True).start()
    threading.Thread(target=share, daemon=True).start()                       # 上次关掉后新做的 skill，开机时补上
    threading.Thread(target=results.watch, args=(PROJECTS,), daemon=True).start()
    FAKE or threading.Thread(target=update.watch, daemon=True).start()
    http.serve_forever()
if __name__ == '__main__': main()
