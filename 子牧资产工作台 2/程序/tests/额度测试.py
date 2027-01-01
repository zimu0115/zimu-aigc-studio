"""额度：每家还剩多少、什么时候重置，和「推荐」里的排行。用假的官方程序，不联网、不花额度。重点查：数字不编、问不到就说问不到、问完就关、账号信息不留下。"""
import json, os, re, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
HERE = Path(__file__).resolve().parent; ROOT = HERE.parent; sys.path[:0] = [str(HERE), str(ROOT)]; import plat
B = Path(tempfile.mkdtemp(prefix='zimu-quota-')); STATE = B / '状态.json'; n = 0
def put(k):
    to = B / 'bin' / (k + ('.exe' if plat.WIN else '')); to.parent.mkdir(exist_ok=True); s = HERE / 'bin/额度'
    if plat.WIN: to.write_bytes(plat.exe(s, k))
    else: to.write_text('#!/bin/sh\nexec "%s" -B "%s" "%s" "$@"\n' % (sys.executable, s, k), 'utf-8'); to.chmod(0o755)
    return str(to)
PROG = {k: put(k) for k in ('codex', 'trae', 'agy', 'kimi')}
os.environ.update(ZIMU_HOME=str(B / 'home'), ZIMU_ONLINE_HOME=str(B / 'online'), ZIMU_QUOTA_STATE=str(STATE), PYTHONDONTWRITEBYTECODE='1', NO_PROXY='*'); os.environ.pop('ZIMU_FAKE', None)
import channels, core, kit, quota, system
for k, p in PROG.items(): setattr(channels, k, lambda p=p: p)
def ok(name, good, more=''):
    global n; n += 1; print('通过' if good else '没过', name, '' if good else more, flush=True)
    if not good: os._exit(1)
NOW = time.time(); WEEK, FIVE = int(NOW + 4 * 86400), int(NOW + 3 * 3600)
def iso(t): return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(t))
def rate(used, minutes, at): return dict(usedPercent=used, windowDurationMins=minutes, resetsAt=at)
GOOD = dict(
    codex=dict(say=dict(result=dict(rateLimits=dict(planType='pro', accountId='secret@mail.com', primary=rate(9, 300, FIVE), secondary=rate(62, 10080, WEEK), credits=dict(hasCredits=False, balance='0'))))),
    trae=dict(say=dict(result=dict(rateLimits=dict(planType='pro_plus', primary=rate(100, 1440, FIVE), secondary=None, credits=dict(hasCredits=True, balance='12.5'))))),
    agy=dict(say=dict(command=dict(data=dict(account='secret@mail.com', groups=[
        dict(name='Gemini Models', buckets=[dict(id='gemini-weekly', window='weekly', remaining_fraction=.72, reset_time=iso(WEEK)), dict(id='gemini-5h', window='5h', remaining_fraction=1, reset_time=None)]),
        dict(name='Claude and GPT models', buckets=[dict(id='3p-weekly', window='weekly', remaining_fraction=.5, reset_time=iso(WEEK))])])))),
    kimi=dict(say=dict(kind='ok', account='secret@mail.com', quota=dict(usages=dict(limit5h=dict(usedRatio=.4, resetAt=iso(FIVE)), limit7d=dict(usedRatio=.86, resetAt=iso(WEEK)), monthTotal=None), extraUsage=dict(balanceCents=1250, currency='CNY')))))
def say(**k): STATE.write_text(json.dumps({**GOOD, **k}, ensure_ascii=False), 'utf-8')
def told(): f = Path(str(STATE) + '.txt'); return [json.loads(x) for x in f.read_text('utf-8').splitlines()] if f.exists() else []
KITS = {k: dict(id=k, here=True, login=True) for k in ('codex', 'agy', 'trae', 'kimi', 'buddy', 'libtv')}; kit.rows = lambda force=False: list(KITS.values())
DECK = dict(jimeng=dict(id='jimeng', connected=True, credits=99, member='非会员，能用 4 个型号'), kling=dict(id='kling', connected=False)); JOBS, CLIPS = [], []; asks = []
def canvas(op, k):
    asks.append((op, k))
    if op == 'rows': return list(DECK.values())
    if DECK[k].get('bad'): raise core.Trouble('连不上')
    return dict(DECK[k], credits=40.5)
Q = quota.Quota(canvas, lambda: JOBS, lambda: CLIPS)
def settle(force=True, **more):
    if force: Q.seen.clear()
    t = time.time(); d = Q.rows(force, **more)
    while d['busy'] and time.time() - t < 45: time.sleep(.1); d = Q.rows()
    return {r['id']: r for r in d['rows']}

def reading():
    say(); t = time.time(); first = Q.rows(); quick = time.time() - t; got = settle(False)
    ok('打开就有反应，慢的在后台读', quick < .5 and len(first['rows']) == 8 and first['busy'], (quick, first['busy']))
    c, a, k, d = got['codex'], got['agy'], got['kimi'], got['trae']; pick = lambda r: [(w['name'], w['left'], bool(w.get('aside')), w['reset']) for w in r['windows']]
    ok('Codex：每周和每 5 小时都有，重置时间对得上', pick(c) == [('本周', .38, False, WEEK), ('5 小时', .91, False, FIVE)] and c['plan'] == 'Pro' and c['credits'] is None, c)
    ok('谷歌：Gemini 的算自己的，另一份标出来', pick(a) == [('本周', .72, False, WEEK), ('5 小时', 1, False, None), ('本周', .5, True, WEEK)], a)
    ok('Kimi：周、5 小时和加油包余额', pick(k) == [('本周', .14, False, WEEK), ('5 小时', .6, False, FIVE)] and k['money'] == '12.50 CNY', k)
    ok('豆包：用光了就是 0，积分照实写', pick(d) == [('今天', 0, False, FIVE)] and d['credits'] == 12.5 and d['plan'] == 'Pro Plus', d)
    ok('即梦：问的是当场的积分，不是旧的', got['jimeng']['credits'] == 40.5 and got['jimeng']['plan'] == '非会员' and not got['jimeng']['windows'], got['jimeng'])
    ok('官方不报余额的：说清楚，不给数字', all(got[x]['note'] and got[x]['credits'] is None and not got[x]['windows'] for x in ('buddy', 'libtv')))
    ok('没连接的：看得出没连接', got['kling']['here'] is False)
    DECK['kling'].update(connected=True, member='NORMAL'); got = settle(); ok('可灵：账号档位写成中文', got['kling']['plan'] == '普通账号' and got['kling']['credits'] == 40.5, got['kling']); DECK['kling']['connected'] = False
    ok('账号信息没有留下', not plat.holds(b'secret|mail\\.com|key-7', B / 'home'))
    ok('只问了额度，没有做别的', {x[2] for x in told() if x[0] in ('codex', 'trae')} == {'initialize', 'initialized', 'account/rateLimits/read'}, told())
    m = [x for x in told() if x[0] == 'kimi'][-1][2]; time.sleep(.5); ok('Kimi 的小服务问完就关了', not system.running(m['pid'], ['额度'] if not plat.WIN else []), m)
def trouble():
    say(codex=dict(say=dict(error=dict(code=-1, message='boom'))), agy=dict(say=dict(oops=1)), kimi=dict(say=dict(kind='error', message='No token'))); DECK['jimeng']['bad'] = True; old = json.loads((B / 'home/额度.json').read_text('utf-8')); got = settle(); DECK['jimeng'].pop('bad')
    ok('这次没读到：留着上次的数，并说明是旧的', all(got[k]['error'] and got[k]['windows'] == old[k]['windows'] and got[k]['time'] == old[k]['time'] for k in ('codex', 'agy', 'kimi')), {k: got[k] for k in ('codex', 'agy', 'kimi')})
    ok('读得到的照样更新', not got['trae']['error'] and got['trae']['time'] > old['trae']['time'])
    KITS['codex']['login'] = False; KITS['trae']['here'] = False; got = settle(); ok('退出登录以后，不再显示旧数字', not got['codex']['windows'] and got['codex']['login'] is False and got['trae']['here'] is False and not got['trae']['windows']); KITS['codex']['login'] = True; KITS['trae']['here'] = True
    say(codex=dict(say=dict(result=dict(rateLimits=dict(primary=None, secondary=None, credits=None))))); got = settle(); ok('官方给了空的：不当成 100%，也不当成 0%', not got['codex']['windows'] and got['codex']['credits'] is None and '官网' in got['codex']['note'], got['codex'])
    say(kimi=dict(GOOD['kimi'], origin='http://example.com:80')); got = settle(); ok('地址不是本机的，钥匙不发出去', got['kimi']['error'], got['kimi'])
    DECK['x'] = DECK.pop('kling'); got = settle(); ok('少了一家也不影响别家', got['codex']['windows'] and got['kling']['here'] is False); DECK['kling'] = DECK.pop('x')
def stuck():
    say(codex=dict(hang=True, say={})); wait = quota.rpc; quota.rpc = lambda p, m: wait(p, m, 2); t = time.time(); got = settle(); quota.rpc = wait
    ok('有一家卡住：到点就停，不拖着别家', got['codex']['error'] and got['agy']['windows'] and time.time() - t < 25, (time.time() - t, got['codex']))
    say()
def often():
    settle(); m = len(told()); Q.rows(); time.sleep(.6); ok('刚读过的不重复读', len(told()) == m)
    JOBS.append(dict(channel='agy-text', state='完成', time=time.time(), end=time.time())); Q.rows(); time.sleep(.6); ok('刚用过也不会马上连着读', len(told()) == m)
    for k in Q.seen: Q.seen[k] -= 90
    got = settle(False); more = [x[0] for x in told()[m:]]; ok('用过的那家，过一分钟补读；别家不动', set(more) == {'agy'}, more)
    JOBS.extend([dict(channel='codex-image', state='失败', time=time.time()), dict(channel='codex-text', state='完成', end=time.time() - 9 * 86400, time=0), dict(channel='agy', state='完成', end=time.time() - 60, time=0)]); CLIPS.append(dict(provider='libtv', status='completed', updated=iso(time.time() - 3600)))
    got = {r['id']: r for r in Q.rows()['rows']}; ok('近 7 天用了几次：失败的、太早的不算', (got['agy']['count'], got['codex']['count'], got['libtv']['count']) == (2, 0, 1), {k: v['count'] for k, v in got.items()}); settle()
    b = json.loads((B / 'home/额度.json').read_text('utf-8')); b['agy']['windows'][0]['reset'] = time.time() - 5; (B / 'home/额度.json').write_text(json.dumps(b), 'utf-8'); Q.seen['agy'] = time.time() - 30; m = len(told()); Q.rows(); time.sleep(.1)
    got = settle(False); ok('到了重置时间，自己重新读', got['agy']['windows'][0]['reset'] == WEEK and {x[0] for x in told()[m:]} == {'agy'}, told()[m:])
    channels.model = lambda k: 'claude-opus-5-5' if k == 'agy' else ''; got = settle(); ok('谷歌里选了 Claude 型号，看的是另一份', [(w['left'], w['aside']) for w in got['agy']['windows']][0] == (.5, False), got['agy'])
def ranks():
    js = (ROOT / 'web/shell/rank.js').read_text('utf-8'); data = json.loads((ROOT / 'web/shell/rank-data.js').read_text('utf-8').split('window.zimuRankData=')[1]); has = {k: {r[0].split('|')[-1] for r in v['rows']} for k, v in data.items()}
    used = re.findall(r"(?:no|find)\('(\w+)','([^']+)'\)", js) + [(k, x) for k, a, b in re.findall(r"gap\('(\w+)','([^']+)','([^']+)'\)", js) for x in (a, b)]
    ok('推荐里提到的名次，排行里都有', len(used) > 12 and all(x in has[k] for k, x in used), [u for u in used if u[1] not in has[u[0]]])
    ok('排行从高到低，名次分数都是真数', all(v['rows'] == sorted(v['rows'], key=lambda r: -r[1]) and all(1000 < r[1] < 2000 and 0 < r[2] <= v['total'] for r in v['rows']) and re.fullmatch(r'\d{4}-\d\d-\d\d', v['date']) for v in data.values()))
    writer = re.findall(r"\('([^']+)','([^']+)','[^']+'\)", (ROOT / 'video/prompt_writer.py').read_text('utf-8').split('WRITE_FOR = ')[1].split('\nLABELS')[0]); film = re.findall(r"\['[^']+','','([^']+)','([^']+)',", js.split(' film:{')[1]); ok('推荐的视频型号，提示词那边都选得到', len(film) == 3 and all((b, a) in writer for a, b in film), (film, writer))
    top = lambda k, *w: max((r for r in data[k]['rows'] if r[0].split('|')[0] in w), key=lambda r: r[1])[0].split('|')[-1]; home = ('buddy', 'kimi', 'trae')
    ok('「国内平替」说的第一，和榜上对得上', (top('zh', *home), top('write', *home), top('refs', 'jimeng'), top('draw', 'jimeng')) == ('GLM 5.3', 'GLM 5.3', 'Seedream 5.5', 'Seedream 5.5'))
    ok('「效果最好」说的，和榜上对得上', (data['write']['rows'][0][0], data['see']['rows'][0][0], data['refs']['rows'][0][0], data['draw']['rows'][0][0]) == ('agy|gemini-4-carbon-high|Gemini 4 Carbon', 'codex||GPT-6.3 Astra', 'codex||Image 2.6', 'codex||Image 2.6'))
reading(); trouble(); stuck(); often(); ranks(); print('全部通过 %d 项' % n, flush=True); os._exit(0)
