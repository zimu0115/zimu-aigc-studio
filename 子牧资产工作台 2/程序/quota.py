"""每个账号还剩多少额度。只问各家自己的官方程序，不碰密钥、不发内容、不花额度；问不到的就说问不到，不估、不编。"""
import json, os, socket, subprocess, threading, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import channels, kit, system
from core import DATA, ENV, SOLO, Trouble, read, write

FAKE = os.environ.get('ZIMU_FAKE') == '1'
BOOK = DATA / '额度.json'                                                    # 上次读到的，打开软件马上有得看
FRESH, SOON = 600, 60                                                        # 十分钟看一次；刚用过哪家，一分钟后就补看哪家
# 每家：名字、花谁的额度、去哪看账单。order 就是「额度总览」里没读到时的排法
SHOPS = dict(
    agy=('Gemini', '谷歌账号', 'https://antigravity.google/'),
    codex=('Codex', 'ChatGPT 账号', 'https://chatgpt.com/codex/settings/usage'),
    trae=('豆包', 'TRAE 账号', 'https://www.trae.cn/'),
    kimi=('Kimi', 'Kimi 会员', 'https://www.kimi.com/code/console'),
    buddy=('DeepSeek', 'CodeBuddy 账号', 'https://www.codebuddy.cn/profile/plan'),
    jimeng=('即梦', '即梦账号', 'https://jimeng.jianying.com/'),
    libtv=('LibTV', 'LibTV 账号', 'https://www.liblib.tv/'),
    kling=('可灵', '可灵账号', 'https://app.klingai.com/cn/'))
if SOLO: SHOPS.pop('kling')
SILENT = dict(buddy='CodeBuddy 没有把余额开放给别的软件，要去官网看', libtv='LibTV 没有把积分开放给别的软件，要去官网看')      # 登录了也问不到的
OF = {'codex-text': 'codex', 'codex-image': 'codex', 'agy-text': 'agy', 'agy': 'agy', 'trae-text': 'trae', 'kimi-text': 'kimi', 'buddy-text': 'buddy', 'libtv': 'libtv', 'jimeng': 'jimeng'}

def stamp(v):
    """对方给的重置时间，有的是秒数，有的是文字，都换成秒数；看不懂就当没说。"""
    try: return float(v) if isinstance(v, (int, float)) and v > 0 else datetime.fromisoformat(str(v).replace('Z', '+00:00')).timestamp() if v else None
    except ValueError: return None
def window(name, left, reset=None, group=''): return dict(name=name, left=round(max(0, min(1, float(left))), 4), reset=stamp(reset), group=group)
def span(minutes):
    m = int(minutes or 0)
    return '本周' if m == 10080 else '今天' if m == 1440 else '本月' if 40000 < m < 45000 else '%d 小时' % (m // 60) if m and m % 60 == 0 and m < 1440 else '%d 天' % (m // 1440) if m >= 1440 else '本期'

# ---- 各家怎么问。返回 windows（按比例的额度）、credits（积分余额）、plan（会员档位） ----
def rpc(path, method, wait=25):
    """Codex 和 TRAE 给编辑器用的标准接口：打招呼，问一句，关掉。"""
    p = subprocess.Popen([path, 'app-server'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding='utf-8', errors='replace', env=ENV, **system.apart())
    stop = threading.Timer(wait, lambda: close(p)); stop.daemon = True; stop.start()
    try:
        def say(**m): p.stdin.write(json.dumps(dict(jsonrpc='2.0', **m)) + '\n'); p.stdin.flush()
        def hear(i):
            for line in p.stdout:
                try: e = json.loads(line)
                except ValueError: continue
                if isinstance(e, dict) and e.get('id') == i and 'method' not in e: return e
            raise ValueError('没有回应')
        say(id=1, method='initialize', params=dict(clientInfo=dict(name='zimu', version='1'))); hear(1); say(method='initialized'); say(id=2, method=method, params={}); got = hear(2)
        if not isinstance(got.get('result'), dict): raise ValueError(str((got.get('error') or {}).get('message') or '没有读到'))
        return got['result']
    finally: stop.cancel(); close(p); p.wait()
def close(p):
    import signal; system.end(p.pid, getattr(signal, 'SIGKILL', signal.SIGTERM))
def limits(path):
    r = rpc(path, 'account/rateLimits/read'); s = r.get('rateLimits') or {}; c = s.get('credits') or {}
    rows = [window(span(w.get('windowDurationMins')), 1 - float(w['usedPercent']) / 100, w.get('resetsAt')) for w in (s.get('secondary'), s.get('primary')) if isinstance(w, dict) and w.get('usedPercent') is not None]
    try: more = float(c.get('balance')) if c.get('hasCredits') else None
    except (TypeError, ValueError): more = None
    return dict(windows=rows, credits=more, plan=str(s.get('planType') or '').replace('_', ' ').title())
def ask_agy():
    r = subprocess.run([channels.agy(), 'usage', '--json'], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=30, env=ENV, stdin=subprocess.DEVNULL); rows = []
    # ZIMU-PERSON-quota start
    import tasks
    if tasks.google_verification(r.stdout + '\n' + r.stderr):
        return dict(windows=[], error=tasks.GOOGLE_VERIFY.rstrip('。'))
    # ZIMU-PERSON-quota end
    other = channels.model('agy').startswith(('claude', 'gpt'))              # 选了反重力里的 Claude，花的是另一份
    for g in json.loads(r.stdout)['command']['data']['groups']:
        ours = g['buckets'][0]['id'].startswith('gemini') != other
        rows += [dict(window(dict(weekly='本周').get(b['window'], b['window'].replace('h', ' 小时')), b['remaining_fraction'], b.get('reset_time'), '' if ours else '另一份：' + g['name'].replace(' models', '').replace(' Models', '').replace(' and ', '、')), aside=not ours) for b in g['buckets']]
    return dict(windows=sorted(rows, key=lambda w: w['aside']))
def ask_kimi():
    """Kimi 官方程序自带一个只在本机开的小服务，钥匙是临时的。问完就关。"""
    with socket.socket() as s: s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
    p = subprocess.Popen([channels.kimi(), 'web', '--json', '--port', str(port)], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding='utf-8', errors='replace', env=ENV, **system.apart())
    stop = threading.Timer(25, lambda: close(p)); stop.daemon = True; stop.start()
    try:
        d = json.loads(p.stdout.readline()); at = urllib.parse.urlsplit(d['origin'])
        if at.hostname != '127.0.0.1': raise ValueError('地址不对')
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request('http://127.0.0.1:%d/api/v1/oauth/usage' % at.port, headers={'Authorization': 'Bearer ' + d['token']}), timeout=15) as r: got = json.loads(r.read())['data']
    finally: stop.cancel(); close(p); p.wait()
    if got.get('kind') != 'ok': raise ValueError(str(got.get('message') or '没有读到'))
    u = got['quota'].get('usages') or {}; more = got['quota'].get('extraUsage') or {}
    return dict(windows=[window(n, 1 - float(u[k]['usedRatio']), u[k].get('resetAt')) for k, n in (('limit7d', '本周'), ('limit5h', '5 小时'), ('monthTotal', '本月')) if u.get(k)],
                money='%.2f %s' % (more['balanceCents'] / 100, more.get('currency') or '') if more.get('balanceCents') is not None else '')
ASK = dict(codex=lambda: limits(channels.codex()), trae=lambda: limits(channels.trae()), agy=ask_agy, kimi=ask_kimi)

# ---- 用了几次：只数工作台自己发出去的，每家都有，问不到余额的也有个数 ----
def used(jobs, clips):
    since = time.time() - 7 * 86400; n = {}; last = {}
    for k, state, t in [(OF.get(j.get('channel')), j.get('state'), j.get('end') or j.get('time') or 0) for j in jobs] + [(j.get('provider'), '完成' if j.get('status') == 'completed' else '', stamp(j.get('updated')) or 0) for j in clips]:
        if k not in SHOPS: continue
        if state == '完成' and t > since: n[k] = n.get(k, 0) + 1
        last[k] = max(last.get(k, 0), t)
    return n, last

class Quota:
    def __init__(self, canvas, jobs, clips): self.canvas, self.jobs, self.clips = canvas, jobs, clips; self.lock = threading.Lock(); self.doing = set(); self.seen = {}
    def one(self, k, here, login):
        """问一家。没问到就留着上次的数，并说清楚是什么时候的。"""
        old = (read(BOOK) or {}).get(k) or {}; row = dict(here=here, login=login, windows=[], credits=None, plan='', time=time.time(), error='', note='')
        if not here or login is False: return row                            # 没查到登录状态的（None）照样去问
        if k in SILENT: return dict(row, note=SILENT[k])
        try: row.update(ASK[k]())
        except (Trouble, OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, IndexError, AttributeError) as e:
            row.update({x: old[x] for x in ('windows', 'credits', 'plan', 'time', 'money') if x in old} if old.get('login') else {}, error='这次没有读到，过一会儿会再试'); print('额度没有读到', k, type(e).__name__, str(e)[:160], flush=True)
        if not row['windows'] and row['credits'] is None and not row['error']: row['note'] = '官方这次没有给出额度，要去官网看'
        return row
    def deck(self, k, d):
        """即梦、可灵：积分余额，用在线画布那边已有的查法。"""
        if not d.get('connected'): return dict(here=False, login=False, windows=[], credits=None, plan='', time=time.time(), error='', note='')
        try: now = self.canvas('info', k); error = ''
        except (Trouble, OSError, ValueError, KeyError) as e: now, error = d, '这次没有读到，过一会儿会再试'; print('额度没有读到', k, str(e)[:160], flush=True)
        left = now.get('credits'); return dict(here=True, login=True, windows=[], credits=None if left is None else float(left), plan=dict(NORMAL='普通账号').get(str(now.get('member')).upper(), str(now.get('member') or '').split('，')[0]), time=time.time(), error=error, note='' if left is not None or error else '官方这次没有给出积分，要去官网看')
    def fetch(self, keys):
        try:
            if FAKE: got = {k: dict(sample(k), time=time.time()) for k in keys}; time.sleep(.3)
            else:
                decks = {}
                if {'jimeng', 'kling'} & set(keys):
                    try: decks = {d['id']: d for d in self.canvas('rows', '')}
                    except (Trouble, OSError, ValueError, KeyError): decks = None      # 视频那边还没开好，这次先不动它们
                kits = {r['id']: r for r in kit.rows()}; got = {}
                def go(k):
                    if k in ('jimeng', 'kling'): return None if decks is None else self.deck(k, decks.get(k) or {})
                    r = kits.get(k) or {}; return self.one(k, bool(r.get('here')), r.get('login'))
                with ThreadPoolExecutor(3) as pool:
                    for k, row in zip(keys, pool.map(go, keys)):
                        if row: got[k] = row
            with self.lock: write(BOOK, dict(read(BOOK) or {}, **got))
        finally:
            with self.lock: self.doing -= set(keys); self.seen.update(dict.fromkeys(keys, time.time()))
    def rows(self, force=False, only=''):
        """马上给出记着的；旧了的在后台补看，页面过一会儿再来取。"""
        book = read(BOOK) or {}; count, last = used(self.jobs(), self.clips()); now = time.time()
        with self.lock:
            def old(k):
                seen = self.seen.get(k, 0); again = last.get(k, 0) > seen and now - seen > SOON; reset = any(seen < (w.get('reset') or 0) < now for w in book.get(k, {}).get('windows', []))      # 用过了，或者到了重置时间
                return now - seen > (15 if force else FRESH) or again or reset
            want = [k for k in SHOPS if (not only or k == only) and k not in self.doing and old(k)]; self.doing |= set(want); busy = sorted(self.doing)
        if want: threading.Thread(target=self.fetch, args=(want,), daemon=True).start()
        return dict(busy=busy, rows=[dict(dict(here=None, login=None, windows=[], credits=None, plan='', time=0, error='', note=''), **book.get(k, {}), id=k, name=v[0], account=v[1], count=count.get(k, 0)) for k, v in SHOPS.items()])
def sample(k):
    """测试用的假数字。真的软件不会走到这里。"""
    d = read(DATA / '假额度.json') or {}
    if k in d: return dict(dict(here=True, login=True, windows=[], credits=None, plan='', error='', note=''), **d[k])
    t = time.time(); base = dict(here=True, login=True, windows=[], credits=None, plan='', error='', note='')
    return dict(base, **dict(agy=dict(windows=[window('本周', .72, t + 4.2 * 86400), window('5 小时', .91, t + 3 * 3600)]), codex=dict(windows=[window('本周', .38, t + 2.5 * 86400)], plan='Pro'), kimi=dict(windows=[window('本周', .14, t + 86400), window('5 小时', .6, t + 7000)]), trae=dict(here=False, login=False),
                             buddy=dict(note=SILENT['buddy']), jimeng=dict(credits=86.0, plan='非会员'), libtv=dict(note=SILENT['libtv']), kling=dict(here=False, login=False)).get(k, {}))
