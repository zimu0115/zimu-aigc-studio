#!/usr/bin/env python3
"""总工作台2.0.1的窗口后台，只注册独立版使用的项目、提示词和视频入口。"""
import system, argparse, json, mimetypes, os, re, signal, subprocess, sys, threading, time, traceback, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
sys.dont_write_bytecode = True
from core import DATA, ENV, OUT, PROGRAM, SOLO, Trouble, read, safe, show, uid, write
import channels, kit, quota, results, update
VERSION = update.VERSION
FAKE = os.environ.get('ZIMU_FAKE') == '1'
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
            env = dict(ENV, ZIMU_VIDEO_DATA=str(self.data), ZIMU_VIDEO_OUT=str(OUT), ZIMU_DATA=str(DATA),
                       ZIMU_SKILLS=str(PROGRAM / 'rules'), ZIMU_SHELL=origin, PYTHONDONTWRITEBYTECODE='1')
            self.data.mkdir(parents=True, exist_ok=True)
            log = open(DATA / '视频后台.log', 'ab')
            self.process = subprocess.Popen([sys.executable, str(PROGRAM / ('tests/fake_video.py' if FAKE else 'video/server.py')), '--port', os.environ.get('ZIMU_VIDEO_PORT', '0'), '--parent', str(os.getpid())], stdin=subprocess.DEVNULL, stdout=log, stderr=log, env=env, cwd=str(PROGRAM / 'video'))
            for _ in range(150):
                if self.process.poll() is not None: raise Trouble('视频后台没有启动成功，请查看「视频后台.log」。')
                if (read(self.data / 'runtime.json') or {}).get('pid') == self.process.pid and self.ping(): return self.url()
                time.sleep(.1)
            raise Trouble('视频后台启动太慢，请稍后再试。')
    def ask(self, path, timeout=20, **body):
        u = self.url(); token = json.loads(LOCAL.open(u + '/api/bootstrap', timeout=20).read())['csrf']
        req = urllib.request.Request(u + '/api/' + path, json.dumps(body).encode(), {'Content-Type': 'application/json', 'X-Workbench-Token': token})
        try: return json.loads(LOCAL.open(req, timeout=timeout).read())
        except urllib.error.HTTPError as e: raise Trouble(json.loads(e.read()).get('error') or '视频后台没有完成这一步。') from None
    def project(self, name):
        return self.ask('seedance/project',name=name,fromShell=True)['id']
    def stop(self):
        if self.process and self.process.poll() is None: self.process.terminate()

class Projects:
    """一个项目贯穿四个环节：记住它在每个工作台里对应哪一份。"""
    path = DATA / '项目.json'; lock = threading.RLock()
    def initial(self):
        # 1.0只保存了视频编号。沿用原编号和项目路径，首次启动只补项目列表。
        if self.path.exists():return
        before=results.book(DATA/'视频/state.json')
        prefs=results.book(DATA/'视频/编辑内容.json')
        rows=[dict(id=k,name=p['name'],video=k,created=(p.get('createdAt') or 0)/1000)
              for k,p in before.get('projects',{}).items() if p.get('localVideo')]
        rows.sort(key=lambda x:-x['created'])
        current=next((x['id'] for x in rows if x['id']==prefs.get('clip:last')),rows[0]['id'] if rows else None)
        write(self.path,dict(current=current,items=rows,look=prefs.get('clip:tone','auto')))
    def load(self):return results.book(self.path) or dict(current=None,items=[])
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
        if op == 'weigh':
            p=one(self.load()); total=results.weigh(p)
            for d in results.inner(p,[]):
                for f in d.rglob('*'):
                    if f.is_file() and not f.is_symlink():
                        total['size']+=f.stat().st_size;total['count']+=1
            return total
        if op == 'drop':
            p = one(self.load()); names = {p['name'], p.get('first')}
            if any(j['state'] in ('排队', '生成中') and (j.get('project') in names or j.get('project') == p.get('video')) for j in job_rows() + clip_rows()): raise Trouble('「%s」还有任务在做。等它做完，或先停止，再删除。' % p['name'])
            with results.LOCK:
                r = self.edit(drop)
                if b.get('files'):
                    try: results.discard(p, self.load()['items'] + [g for g in self.load().get('gone', []) if not g['trashed']], [])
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
FLOWS, VIDEO, PROJECTS = Flows(), Video(), Projects()
def video_key(p, origin):
    """这个项目在视频台里的编号，没有就建。资产页和视频页都从这里拿，不会建出两份。"""
    VIDEO.start(origin)
    with VIDEO.naming:
        now = next(x for x in PROJECTS.load()['items'] if x['id'] == p['id'])
        if not now.get('video'): now['video'] = VIDEO.project(now['name']); PROJECTS.call('bind', dict(id=now['id'], stage='video', key=now['video']))
        return now['video']
ACCOUNT = dict(time=0, rows=[])
def deck(op, k): VIDEO.start(VIDEO.origin); return VIDEO.ask('online/' + op, 60, **(dict(id=k) if k else {}))
QUOTA = quota.Quota(deck, lambda: [], lambda: cached(DATA / '视频/state.json').get('jobs', {}).values())
def job_rows():return []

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
def terminal(k):
    """要用户自己在命令行窗口里登录的，开一个看得见的窗口。"""
    system.console([getattr(channels, k)(), *dict(claude=('auth', 'login'), trae=('login', '--personal')).get(k, ('login',))], DATA / '登录.command')
def shell(op, b):
    if op == 'jobs': return job_rows() + clip_rows()
    if op == 'progress': return None
    if op == 'accounts': return accounts(b.get('force'))
    if op == 'quota': return QUOTA.rows(bool(b.get('force')), str(b.get('only') or ''))      # 各家还剩多少额度
    if op == 'quotaSite': return FAKE or system.launch(quota.SHOPS[b['id']][2])
    if op == 'rankSite': return FAKE or system.launch('https://arena.ai/leaderboard')
    if op == 'ai':
        step = str(b.get('step') or '')            # talk 是剧本这一步的那一份
        if b.get('pick'): channels.choose(b['pick'], step); ACCOUNT['time'] = 0
        if b.get('rough'): channels.choose(b['rough'], 'rough')
        k = channels.who(step)
        if 'model' in b: channels.choose_model(k, b['model'], dict(channels.models(k)).get(b['model'], '') if b['model'] else '')
        def here(k):
            try: return bool(getattr(channels, k)())
            except Trouble: return k == 'codex'
        return dict(now=k, model=channels.model(k), draws=channels.maker(channels.drawer(k)), rough=channels.who('rough'), roughs=[dict(key='codex', name='Codex · ' + channels.IMAGE['codex-image']), dict(key='agy', name=channels.IMAGE['agy'])], show=channels.model_name(channels.who()), talk=channels.model_name(channels.who('talk')), skills={'added':[], 'bad':[]}, rest=channels.who(), talker=channels.who('talk'), all=[dict(key=k, name=v[0], via=channels.VIA[k], here=here(k)) for k, v in channels.shown().items()])
    if op == 'models':                             # 模型清单要问对方，可能要两三秒，所以单独取
        k = channels.who(str(b.get('step') or '')); rows = channels.models(k); now = channels.model(k)
        return dict(ai=k, now=now, show=channels.model_name(channels.who()), talk=channels.model_name(channels.who('talk')), rest=channels.who(), talker=channels.who('talk'), all=[dict(key=i, name=n) for i, n in rows + ([(now, now)] if now not in dict(rows) else [])])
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
        if op == 'news':                                                      # 只看记着的结果，不联网，网页可以常问
            return dict(app=update.state(), kits=sum(bool(r['latest']) for r in kit.SEEN['rows'] or []), guided=True)
        if op == 'check':                                                     # 用户点「全局检测」：软件、账号、新版一起查
            with ThreadPoolExecutor(2) as ex: a = ex.submit(kit.check); u = ex.submit(update.check); a.result(); s = u.result()
            return dict(app=s, rows=kit.rows(True), kits=sum(bool(r['latest']) for r in kit.SEEN['rows'] or []), guided=True)
        if op == 'auto': return kit.setting(**{k: bool(b[k]) for k in ('autoCheck', 'autoDownload') if k in b}) and update.state()
        if op == 'apply': return update.apply(busy)
        if op == 'star': return dict(done=False, stars=update.NOW['stars']) if FAKE and not os.environ.get('ZIMU_STAR') else update.star()
        if op == 'stars': return None if FAKE and not os.environ.get('ZIMU_STAR') else update.stars()
        if op == 'home': s = update.state(); return s['home'] and not FAKE and system.launch(s['home'])
        if op == 'guided':                                                    # 引导走完：没登录 Codex 的，默认就交给 Gemini，不让新手一上来就卡住
            have = {r['id']: r for r in kit.rows()}; now = kit.setting(guided=True)
            if have['agy']['login'] and not have['codex']['login']: kit.setting(ai=now.get('ai') if now.get('ai') not in (None, 'codex') else 'agy', roughAi='agy'); return True
            return False
        if op == 'busy': return busy()
        if op == 'ark': return (Path.home() / '.config/seedance-chat/api_key').is_file()
        if op == 'told': kit.setting(told=str(b.get('version') or '')[:20]); return True      # 这一版的更新说明已经给用户看过
        raise Trouble('未启用该设置。')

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
            m = re.fullmatch(r'/clip/([0-9a-f]{16})', path)
            if m: return self.file(clip_picture(m[1]))
            if path == '/health': return self.json(dict(app='zimu', pid=os.getpid(), version=VERSION, **(dict(busy=busy()) if q.get('busy') else {})))
            root = (PROGRAM / 'web').resolve(); f = (root / ('shell/index.html' if path == '/' else path.lstrip('/'))).resolve()
            if f.is_dir(): f = f / 'index.html'
            if root not in f.parents or not f.is_file(): return self.json(dict(error='页面不存在。'), 404)
            return self.send(f.read_bytes(), (mimetypes.guess_type(f.name)[0] or 'text/html') + '; charset=utf-8') if SOLO and f.suffix in ('.html', '.js') else self.file(f, 'private, max-age=86400' if '/logo/' in path else 'no-store')
        except (Trouble, OSError, KeyError, ValueError, TypeError, subprocess.SubprocessError) as e: self.json(dict(error=str(e)), 404)
    def do_POST(self):
        origin = 'http://127.0.0.1:%d' % self.server.server_port; n = int(self.headers.get('Content-Length') or 0)
        if not self.mine() or self.headers.get('X-Zimu') != '1' or self.headers.get('Origin', origin) != origin or n > 300 << 20:
            self.close_connection = True; return self.json(dict(error='请求来源无效。'), 403)
        u = urllib.parse.urlparse(self.path)
        try:
            b = json.loads(self.rfile.read(n) or b'{}'); m = re.fullmatch(r'/api/(\w+)/(\w+)', u.path)
            if u.path == '/api/wait': return self.json(FLOWS.look(b['id'], b.get('after', 0)))
            if not m: raise Trouble('操作不存在。')
            desk, op = m.groups(); b['origin'] = origin
            if desk == 'shell': return self.json(dict(value=shell(op, b)))
            if (desk, op) == ('projects', 'settle'): return self.json(dict(wait=FLOWS.start(lambda note: results.settle(PROJECTS, b.get('to'), bool(b.get('bring')), note))))
            if (desk, op) == ('projects', 'nest'): return self.json(dict(wait=FLOWS.start(lambda note: results.nest(PROJECTS, b.get('id'), b.get('to'), bool(b.get('sure')), note))))
            if desk == 'projects': return self.json(dict(value=PROJECTS.call(op, b)))
            if desk == 'kit' and op in Kit.WAITS: return self.json(dict(wait=FLOWS.start(lambda note: getattr(KIT, op)(b, note))))
            if desk == 'kit': return self.json(dict(value=KIT.call(op, b)))
            raise Trouble('操作不存在。')
        except Trouble as e: self.json(dict(error=str(e)))
        except Exception as e: traceback.print_exc(); self.json(dict(error='本机处理出错：' + (str(e) or type(e).__name__)[:200]))

KIT = Kit()
class Server(ThreadingHTTPServer): daemon_threads = True; request_queue_size = 64; allow_reuse_address = not system.WIN      # Windows 上开着它，两个程序会悄悄共用一个端口

def main():
    a = argparse.ArgumentParser(); a.add_argument('--port', type=int, default=0); a.add_argument('--parent', type=int); a.add_argument('--hold', action='store_true'); a = a.parse_args()
    DATA.mkdir(parents=True, exist_ok=True); lock = open(DATA / 'server.lock', 'a')
    try: system.lock(lock)                     # 同一份数据只允许一个后台
    except BlockingIOError: print(json.dumps(dict(url=(read(DATA / 'runtime.json') or {}).get('url'), reused=True)), flush=True); return
    for port in range(a.port, a.port + 20):
        try: http = Server(('127.0.0.1', port), Handler); break
        except OSError:
            if port == a.port + 19: raise
    port=http.server_port
    PROJECTS.initial()
    write(DATA / 'runtime.json', dict(url='http://127.0.0.1:%d' % port, pid=os.getpid()))
    VIDEO.origin = 'http://127.0.0.1:%d' % port
    print(json.dumps(dict(url=VIDEO.origin)), flush=True)
    def end(*_): VIDEO.stop(); os._exit(0)
    signal.signal(signal.SIGTERM, end); signal.signal(signal.SIGINT, end)
    if a.hold: threading.Thread(target=system.held, args=(end,), daemon=True).start()
    if a.parent:                                                              # 外壳没了，后台跟着退；正在出图的独立进程不受影响
        threading.Thread(target=system.watch, args=(a.parent, end), daemon=True).start()
    threading.Thread(target=results.watch, args=(PROJECTS,), daemon=True).start()
    FAKE or threading.Thread(target=update.watch, daemon=True).start()
    http.serve_forever()
if __name__ == '__main__': main()
