#!/usr/bin/env python3
"""子牧剧本工作台的后台：页面、存档、任务中心、项目登记都从这里走。从总台拆出来，只开剧本这一步。只监听本机。"""
import system, argparse, json, mimetypes, os, re, shutil, signal, subprocess, sys, threading, time, traceback, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
sys.dont_write_bytecode = True
from core import FROM, DATA, DOWNLOADS, ENV, PROGRAM, Trouble, place, read, reveal, safe, show, thumb, tool, uid, write
import channels, kit, quota, results, script, skills, studio, talk, tasks, update

FAKE = os.environ.get('ZIMU_FAKE') == '1'
REAL = dict({channels.AIS[k][1]: w() for k, w in channels.WRITERS.items()}, **{'codex-image': channels.CodexImage(), 'agy': channels.Agy()})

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
            r = dict(id=uid(), name=name, created=time.time()); r.update({k: b[k] for k in ('script',) if b.get(k)})
            db['items'].insert(0, r); db['current'] = r['id']; return r
        def bind(db):
            if b['stage'] != 'script': raise Trouble('环节无效。')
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
            if any(j['state'] in ('排队', '生成中') and j.get('project') in names for j in job_rows()): raise Trouble('「%s」还有任务在做。等它做完，或先停止，再删除。' % p['name'])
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
        return r

ENGINE = tasks.Engine({k: (channels.FakeText() if k.endswith('-text') else channels.Fake()) for k in REAL} if FAKE else REAL)
FLOWS, PROJECTS = Flows(), Projects()
DESKS = dict(script=script.Script(), studio=studio.Studio(ENGINE, PROJECTS, FAKE), talk=talk.Talk(ENGINE, PROJECTS)); DESKS['script'].quiet = FAKE
ACCOUNT = dict(time=0, rows=[])
QUOTA = quota.Quota(lambda: ENGINE.find())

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
    who = {channels.who('talk'), channels.who('rough')}
    if not force and time.time() - ACCOUNT['time'] < 300: return ACCOUNT['rows']
    def ask(*cmd):
        try: r = subprocess.run(cmd, capture_output=True, text=True, timeout=25, env=ENV, stdin=subprocess.DEVNULL); return r.returncode, r.stdout + r.stderr
        except (OSError, subprocess.SubprocessError): return 1, ''
    def job(k, *cmd):
        if k in channels.HIDDEN: return None, ''
        try: return ask(getattr(channels, k)(), *cmd)
        except Trouble as e: return None, str(e)
    with ThreadPoolExecutor(4) as ex: g, u, c, a = [f.result() for f in [ex.submit(job, *x) for x in (('agy', 'login', '--status'), ('agy', 'usage', '--json'), ('codex', 'login', 'status'), ('claude', 'auth', 'status'))]]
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
    ACCOUNT.update(time=time.time(), rows=rows); return rows

def local(url):
    """网页上一张图的地址 → 它在电脑里的原文件。右键菜单用。"""
    path = urllib.parse.unquote(urllib.parse.urlparse(str(url)).path)
    m = re.fullmatch(r'/script/board/([0-9a-f]{64})', path)
    if m: return script.board(m[1])
    m = re.fullmatch(r'/job/(\w+)', path)
    if m: return Path(ENGINE.get(m[1])['result'][0])
    raise Trouble('这张图没有对应的原文件。')
def picture(b):
    f = Path(local(b['url'])); act = b['act']
    if not f.is_file(): raise Trouble('图片已经移动或不存在。')
    if act == 'copy': tool('copy', f); return '已复制，可以直接粘贴'
    if act == 'save':
        name = safe(b.get('name') or ('分镜图' if re.fullmatch('[0-9a-f]{32,}', f.stem) else f.stem)); dest = DOWNLOADS / (name + f.suffix)
        if dest.exists() and dest.read_bytes() == f.read_bytes(): return '「下载」里已经有这张了'
        place(f, dest); return '已存到「下载」'
    if FAKE: return str(results.visible(f) if act == 'reveal' else f)
    if act == 'reveal': return reveal(results.visible(f))
    if act == 'open': system.view(f); return None
    raise Trouble('操作不存在。')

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
    if op == 'jobs': return job_rows()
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
    if op == 'login':                              # 只负责打开登录，账号密码由用户自己在官方页面填
        ACCOUNT['time'] = 0; return kit.login(b['who'], terminal)
    if op == 'openOut':
        d = results.root(); d.mkdir(parents=True, exist_ok=True) if d == results.HOME / results.NAME else None      # 设置里的「打开」：装着全部项目的那一层
        if not d.is_dir(): raise Trouble('找不到成果文件夹。如果在移动硬盘上，请先插上。')
        return str(d) if FAKE else show(d)
    raise Trouble('操作不存在：' + op)

def busy(mine=0):
    """还有没有正在做的事。更新会重开软件，做到一半的不能打断。"""
    return any(j['state'] in ('排队', '生成中') for j in job_rows()) or sum(not r['done'] for r in list(FLOWS.rows.values())) > mine      # 写剧本这类短的也算；mine 是问的人自己占的
class Kit:
    """全局设置和首次引导：部署与预登录、AI 模型、更新。"""
    WAITS = ('install', 'update', 'download')
    def install(self, b, note): return kit.install(b, note)
    def update(self, b, note): return kit.update(b, note, lambda: busy(1))
    def download(self, b, note): return update.download(note)
    def call(self, op, b):
        if op == 'rows': return kit.rows(b.get('force'))
        if op == 'mac': return kit.mac()
        if op == 'canvas': return []                                          # 这里没有视频这一步，不连在线画布
        if op == 'stop': return kit.stop(b['id'])
        if op == 'site': return FAKE or system.launch(kit.KITS[b['id']]['site'])
        if op == 'login': return kit.login(b['id'], terminal)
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
        if op == 'told': kit.setting(told=str(b.get('version') or '')[:20]); return True      # 这一版的更新说明已经给用户看过
        if op == 'star': return dict(done=False, stars=update.NOW['stars']) if FAKE and not os.environ.get('ZIMU_STAR') else update.star()
        if op == 'stars': return None if FAKE and not os.environ.get('ZIMU_STAR') else update.stars()
        if op == 'home': s = update.state(); return s['home'] and not FAKE and system.launch(s['home'])
        raise Trouble('操作不存在：' + op)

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
    def do_GET(self):
        if not self.mine(): return self.json(dict(error='仅允许本机访问。'), 403)
        u = urllib.parse.urlparse(self.path); path = urllib.parse.unquote(u.path); q = dict(urllib.parse.parse_qsl(u.query))
        try:
            m = re.fullmatch(r'/script/board/([0-9a-f]{64})', path)
            if m: return self.file(script.board(m[1]), 'private, max-age=86400')
            m = re.fullmatch(r'/job/(\w+)', path)
            if m: j = ENGINE.get(m[1]); return self.file(thumb(j['result'][0], 640))
            if path == '/health': return self.json(dict(app='zimu', pid=os.getpid(), version=update.VERSION, **(dict(busy=busy()) if q.get('busy') else {})))
            root = (PROGRAM / 'web').resolve(); f = (root / ('shell/index.html' if path == '/' else path.lstrip('/'))).resolve()
            if f.is_dir(): f = f / 'index.html'
            if root not in f.parents or not f.is_file(): return self.json(dict(error='页面不存在。'), 404)
            return self.file(f, 'private, max-age=86400' if '/logo/' in path else 'no-store')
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
            if desk == 'shell': return self.json(dict(value=shell(op, b)))
            if (desk, op) == ('projects', 'settle'): return self.json(dict(wait=FLOWS.start(lambda note: results.settle(PROJECTS, b.get('to'), bool(b.get('bring')), note))))
            if (desk, op) == ('projects', 'nest'): return self.json(dict(wait=FLOWS.start(lambda note: results.nest(PROJECTS, b.get('id'), b.get('to'), bool(b.get('sure')), note))))
            if desk == 'projects': return self.json(dict(value=PROJECTS.call(op, b)))
            if desk == 'studio' and op in studio.Studio.WAITS: return self.json(dict(wait=FLOWS.start(lambda note: getattr(DESKS['studio'], op)(b, note))))
            if desk == 'kit' and op in Kit.WAITS: return self.json(dict(wait=FLOWS.start(lambda note: getattr(KIT, op)(b, note))))
            if desk == 'kit': return self.json(dict(value=KIT.call(op, b)))
            return self.json(dict(value=DESKS[desk].call(op, b)))
        except Trouble as e: self.json(dict(error=str(e)))
        except Exception as e: traceback.print_exc(); self.json(dict(error='本机处理出错：' + (str(e) or type(e).__name__)[:200]))

KIT = Kit()
class Server(ThreadingHTTPServer): daemon_threads = True; request_queue_size = 64; allow_reuse_address = not system.WIN      # Windows 上开着它，两个程序会悄悄共用一个端口

def inherit():
    """第一次打开：这台电脑上用过总台的，照搬选好的 AI 和外观，不用再配一遍。只读总台的设置，不改它。"""
    home = Path(os.environ.get('ZIMU_FROM') or ('' if os.environ.get('ZIMU_HOME') else system.store(FROM)) or '/没有')
    if kit.SETTING.exists() or PROJECTS.path.exists(): return
    old = read(home / '设置.json') or {}; keep = {k: old[k] for k in old if k.endswith(('ai', 'Ai', 'model', 'Model', 'models', 'Models')) or k == 'guided'}
    if keep: kit.setting(**keep)
    look = (read(home / '项目.json') or {}).get('look')
    if look: write(PROJECTS.path, dict(current=None, items=[], look=look))

def main():
    a = argparse.ArgumentParser(); a.add_argument('--port', type=int, default=8870); a.add_argument('--parent', type=int); a.add_argument('--hold', action='store_true'); a = a.parse_args()
    DATA.mkdir(parents=True, exist_ok=True); lock = open(DATA / 'server.lock', 'a')
    try: system.lock(lock)                     # 同一份数据只允许一个后台
    except BlockingIOError: print(json.dumps(dict(url=(read(DATA / 'runtime.json') or {}).get('url'), reused=True)), flush=True); return
    for port in range(a.port, a.port + 20):
        try: http = Server(('127.0.0.1', port), Handler); break
        except OSError:
            if port == a.port + 19: raise
    shutil.rmtree(DATA / '临时', ignore_errors=True); inherit(); ENGINE.start()
    write(DATA / 'runtime.json', dict(url='http://127.0.0.1:%d' % port, pid=os.getpid()))
    print(json.dumps(dict(url='http://127.0.0.1:%d' % port)), flush=True)
    def end(*_): os._exit(0)
    signal.signal(signal.SIGTERM, end); signal.signal(signal.SIGINT, end)
    if a.hold: threading.Thread(target=system.held, args=(end,), daemon=True).start()
    if a.parent:                                                              # 外壳没了，后台跟着退；正在出图的独立进程不受影响
        threading.Thread(target=system.watch, args=(a.parent, end), daemon=True).start()
    threading.Thread(target=share, daemon=True).start()                       # 上次关掉后新做的 skill，开机时补上
    threading.Thread(target=results.watch, args=(PROJECTS,), daemon=True).start()
    FAKE or threading.Thread(target=update.watch, daemon=True).start()
    http.serve_forever()
if __name__ == '__main__': main()
