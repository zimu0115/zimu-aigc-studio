"""国内的 AI：豆包（TRAE）、Kimi、DeepSeek（CodeBuddy）写字，即梦里的 Seedream 画图。用假的官方程序，不联网、不花额度。重点查：没登录说得清、不乱开工具、不重复扣积分。"""
import json, os, stat, subprocess, sys, tempfile, threading, time, http.server
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
HERE = Path(__file__).resolve().parent; sys.path[:0] = [str(HERE), str(HERE.parent)]; import plat
B = Path(tempfile.mkdtemp(prefix='zimu-ai-')); STATE = B / '状态.json'; n = 0
# ---- 假的官方程序各就各位 ----
def put(to, script, *args):
    to = to.with_suffix('.exe') if plat.WIN else to; to.parent.mkdir(parents=True, exist_ok=True)
    if plat.WIN: to.write_bytes(plat.exe(script, *args))
    else: to.write_text('#!/bin/sh\nexec "%s" -B "%s" %s "$@"\n' % (sys.executable, script, ' '.join('"%s"' % a for a in args)), 'utf-8'); to.chmod(0o755)
    return str(to)
PROG = {k: put(B / 'bin' / k, HERE / 'bin/国内AI', k) for k in ('trae', 'kimi', 'buddy')}
JM = B / '即梦'; JM.mkdir(); JF = JM / '即梦.json'; put(B / 'online/工具/jimeng-1.6.1/dreamina-canvas', HERE / 'fake_jimeng.py', JM)
os.environ.update(ZIMU_HOME=str(B / 'home'), ZIMU_ONLINE_HOME=str(B / 'online'), ZIMU_AI_STATE=str(STATE), ZIMU_TOOLS_FAKE='{}', PYTHONDONTWRITEBYTECODE='1', NO_PROXY='*')
import channels, core, kit, system, tasks
for k, p in PROG.items(): setattr(channels, k, lambda p=p: p)
def gone(*a): raise core.Trouble('这台电脑没有装')
channels.codex = channels.agy = channels.claude = gone      # 只装了国内的，别家一个都没有，也要能用
def ok(name, good, more=''):
    global n; n += 1; print('通过' if good else '没过', name, '' if good else more, flush=True)
    if not good: os._exit(1)
def why(f):
    try: f()
    except ValueError as e: return str(e)
    except Exception as e: return str(e)
    return ''
def ai(**k): s = json.loads(STATE.read_text('utf-8')) if STATE.exists() else {x: dict(login=False) for x in PROG}; [s[x].update(v) for x, v in k.items()]; STATE.write_text(json.dumps(s, ensure_ascii=False), 'utf-8')
def asked(): return [json.loads(x) for x in STATE.with_suffix('.txt').read_text('utf-8').splitlines()] if STATE.with_suffix('.txt').exists() else []
ai()
PNG = B / '参考.png'; subprocess.run([plat.FF, '-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=640x960', '-frames:v', '1', str(PNG)], check=True)
SCHEMA = dict(type='object', properties=dict(title=dict(type='string'), lines=dict(type='array', items=dict(type='string')), tip=dict(type='string')), required=['title', 'lines'])
ENGINE = tasks.Engine({channels.AIS[k][1]: channels.WRITERS[k]() for k in PROG} | dict(jimeng=channels.Jimeng()), B / '任务'); ENGINE.start(); turn = 0
def write(k, refs=()):
    global turn; turn += 1; return ENGINE.wait(ENGINE.submit(channels.AIS[k][1], dict(prompt='写一段，图1', schema=SCHEMA, refs=[str(r) for r in refs], timeout=40), str(turn)))

# ---- 写字 ----
def writing():
    t = time.time()
    with ThreadPoolExecutor(3) as ex: out = dict(zip(PROG, ex.map(write, PROG)))
    ok('三家没登录：都说清楚，不会一直挂着', all(j['state'] == '失败' and '登录' in j['why'] for j in out.values()) and time.time() - t < 30, {k: (j['state'], j['why']) for k, j in out.items()})
    ok('没登录时，查得出来', [kit.login_ok(k, p)[0] for k, p in PROG.items()] == [False] * 3)
    ok('还没登录时，型号列表也打得开', [channels.models(k)[0] for k in ('trae', 'kimi')] == [('', '推荐（登录后显示）')] * 2 and channels.models('buddy')[0][1] == '推荐（DeepSeek V4.1 Flash）', {k: channels.models(k) for k in PROG})
    ai(trae=dict(login=True), kimi=dict(login=True), buddy=dict(login=True)); channels.ASKED.clear(); STATE.with_suffix('.txt').unlink(missing_ok=True)
    with ThreadPoolExecutor(3) as ex: out = dict(zip(PROG, ex.map(lambda k: write(k, [PNG]), PROG)))
    ok('三家登录后：带图写得成，交稿对得上格式', all(j['state'] == '完成' and j['result']['title'] == k + '写的' and j['result']['lines'] == ['一', '二'] for k, j in out.items()), {k: (j['state'], j['why'], j.get('result')) for k, j in out.items()})
    q = {x['who']: x for x in asked()}
    ok('豆包认出自己的型号，图放在格式要求前面', q['trae']['args'][q['trae']['args'].index('-m') + 1] == 'doubao-seed-2.5' and q['trae']['args'].index('-i') < q['trae']['args'].index('--output-schema'), q['trae']['args'])
    ok('Kimi 只留看图，其他工具全关', 'tools: [ReadMediaFile]' in q['kimi']['agent'] and 'JSON Schema' in q['kimi']['text'] and '-m' not in q['kimi']['args'], q['kimi'])
    ok('DeepSeek 不给工具，图直接带过去', q['buddy']['args'][q['buddy']['args'].index('--model') + 1] == 'deepseek-v4.1-flash' and q['buddy']['pics'] == 1, q['buddy'])
    write('kimi'); ok('Kimi 没有图时一个工具都不留', 'tools: []' in asked()[-1]['agent'])
    ai(trae=dict(poor=True)); j = write('trae'); ok('额度用完了，说得清', j['state'] == '失败' and '额度' in j['why'], j['why']); ai(trae=dict(poor=False))
    ai(kimi=dict(answer=dict(title='只有标题'))); j = write('kimi'); ok('关键的没写，不当成写完了', j['state'] != '完成', j); ai(kimi=dict(answer=None))
    names = {k: channels.models(k) for k in PROG}; ok('能选的型号都写成人话，用不了的不列', names['trae'][0] == ('', '推荐（Doubao-Seed-2.5）') and ('hy4-preview', '混元 Hy4 Preview') in names['buddy'] and names['kimi'][1][1] == 'Kimi K3' and 'claude' not in str(names) and "'x'" not in str(names), names)
    channels.choose_model('buddy', 'hy4-preview'); write('buddy'); ok('换了型号就真的带上', 'hy4-preview' in asked()[-1]['args']); channels.choose_model('buddy', '')
def picking():
    real = channels.have if hasattr(channels, 'have') else None; keep = channels.read(channels.SETTING) or {}
    try:
        for only, want in (('kimi', ['kimi', 'kimi']), ('buddy', ['buddy', 'buddy']), ('agy', ['agy', 'agy'])):
            channels.have = lambda k: k == only; channels.write(channels.SETTING, {}); ok('只装了 %s，就自动用它' % channels.AIS[only][0], [channels.who('talk'), channels.who()] == want, [channels.who('talk'), channels.who()])
        ok('不会画图的那几家，不能选来画预演分镜', bool(why(lambda: channels.choose('kimi', 'rough'))))
        channels.have = lambda k: k == 'codex'; ok('氛围图交给会画的那家', channels.drawer('kimi') == 'codex-image'); channels.have = lambda k: True; ok('两家都有时先用 Gemini', channels.drawer('trae') == 'agy')
        ok('型号名里不许夹带别的口令', bool(why(lambda: channels.choose_model('trae', '--dangerous'))))
    finally: channels.have = real; channels.write(channels.SETTING, keep)
def doors():
    opened = []; keep = system.launch, kit.FAKE; system.launch = lambda u: opened.append(u); kit.FAKE = False
    try:
        ai(trae=dict(login=False, app=True), kimi=dict(login=False), buddy=dict(login=False)); channels.ASKED.clear()
        ok('装了 TRAE App 的，直接沿用登录', '沿用' in kit.login('trae', None) and json.loads(STATE.read_text('utf-8'))['trae']['login'])
        ai(trae=dict(login=False, app=False)); win = []; kit.login('trae', win.append); ok('没有 TRAE App 的，开窗口登录', win == ['trae'])
        ok('Kimi 登录：把要核对的代码报出来', 'IX87-TB0E' in kit.login('kimi', None)); time.sleep(1.5); kit.login('buddy', None); ok('DeepSeek 登录：打开的是腾讯的微信登录页', opened == ['https://copilot.tencent.com/login?platform=CLI'], opened); time.sleep(1.5)
        ok('登录好以后都查得到', [json.loads(STATE.read_text('utf-8'))[k]['login'] for k in ('kimi', 'buddy')] == [True, True])
    finally: system.launch, kit.FAKE = keep

# ---- 即梦画图 ----
class Site(http.server.BaseHTTPRequestHandler):
    down = False
    def log_message(self, *a): pass
    def do_GET(self):
        if Site.down: return self.send_error(503)
        d = PNG.read_bytes(); self.send_response(200); self.send_header('Content-Length', str(len(d))); self.end_headers(); self.wfile.write(d)
def drawing():
    site = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Site); threading.Thread(target=site.serve_forever, daemon=True).start(); url = 'http://127.0.0.1:%d/a.png' % site.server_port
    JF.write_text(json.dumps(dict(login=True, vip=False, boards=[], files={}, nodes={}, runs=[], tokens={}, price=4, mode='', slow=.5, creates=0, film=url)), 'utf-8'); runs = lambda: len(jm()['runs'])
    def jm():      # 假即梦正写到一半时会读到空的，等一下再读
        for n in range(100):
            try: return json.loads(JF.read_text('utf-8'))
            except (ValueError, PermissionError):
                if n == 99: raise
                time.sleep(.02)
    def turn_(**k): JF.write_text(json.dumps(dict(jm(), **k), ensure_ascii=False), 'utf-8')
    def send(t, refs=(), home='A', price=4, **k): return ENGINE.submit('jimeng', dict(dict(kind='image', prompt='照图1画{{她}}，图 2不存在。', refs=[str(r) for r in refs], name='林夏', tag=t, home=home, title='测试', account='7', price=price, timeout=60,
        settings=dict(name='Seedream 5.0 Flash', model='high_aes_general_v50_flash', resolution='2K', ratio='3:4')), **k), 'j' + t)
    with ThreadPoolExecutor(3) as ex: out = list(ex.map(lambda t: ENGINE.wait(send(t, [PNG])), 'abc')); q = jm(); one = q['nodes']['node_1']
    ok('一次三张：各画一次，原图收回本机', all(j['state'] == '完成' and Path(j['result'][0]).is_file() for j in out) and len(q['runs']) == 3, [(j['state'], j['why']) for j in out])
    ok('三张进同一张画布，参考图只上传一次', len(q['boards']) == 1 and len(q['files']) == 1, (q['boards'], q['files']))
    ok('型号、清晰度、画幅、参考图都交对', (one['mode'], one['model'], one['resolution'], one['ratio'], one['count']) == ('i2i', 'high_aes_general_v50_flash', '2K', '3:4', '1') and one['prompt'].startswith('照{{res:0000') and '\\{{她' in one['prompt'] and '参考.png' not in str(q['files']), one)
    j = ENGINE.wait(send('d')); ok('没有参考图也能画', j['state'] == '完成' and list(jm()['nodes'].values())[-1]['mode'] == 't2i', j['why'])
    turn_(price=6); j = ENGINE.wait(send('e')); ok('比确认时贵了就不画，不扣', j['state'] == '失败' and '6 积分' in j['why'] and runs() == 4, j['why']); turn_(price=4)
    j = ENGINE.wait(send('f', account='8')); ok('换了即梦账号，要重新确认', j['state'] == '失败' and '账号' in j['why'] and runs() == 4, j['why'])
    turn_(mode='refuse'); j = ENGINE.wait(send('g')); ok('积分不够：直说，没扣', j['state'] == '失败' and '积分不够' in j['why'] and runs() == 4, j['why'])
    turn_(mode='lost'); j = ENGINE.wait(send('h')); ok('回执丢了：靠编号找回来，不重交', j['state'] == '完成' and runs() == 5, (j['state'], j['why'], runs()))
    turn_(mode='fail'); j = ENGINE.wait(send('i')); ok('没画成：原因照说', j['state'] == '失败' and '审核' in j['why'] and runs() == 6, j['why'])
    turn_(mode=''); Site.down = True; j = ENGINE.wait(send('k')); ok('画好了但没下载下来：留着找回', j['state'] == '待核对' and runs() == 7, (j['state'], j['why'])); Site.down = False
    ok('点「找回」就拿到，不再扣', ENGINE.look(j['id'])['state'] == '完成' and runs() == 7, ENGINE.get(j['id']))
    turn_(slow=4); jid = send('l')
    while runs() < 8: time.sleep(.05)
    ENGINE.stop(jid); ok('做到一半停掉，不当成没画', ENGINE.get(jid)['state'] == '待核对'); time.sleep(4); ok('过会儿照样找得回，不再扣', ENGINE.look(jid)['state'] == '完成' and runs() == 8, ENGINE.get(jid))
    turn_(slow=.5, login=False); j = ENGINE.wait(send('m')); ok('登录过期：说清楚', j['state'] == '失败' and '连接' in j['why'] + '登录' and runs() == 8, j['why'])
    ok('放行口令不留在本机', not plat.holds(rb'creditConfirmationToken|credit-token', B / '任务', B / 'online'))
    site.shutdown()
def asset_side():
    import asset
    a = asset.Asset(ENGINE); models = [dict(name='Seedream 5.5', key='k', sizes=['1.5K', '2K'], paid=['2K'], ratios=['3:4', '16:9'], refs=10)]; a.jimeng = lambda op, **k: dict(models=models, images=models, credits=40, member='', account='7') if op == 'info' else [dict(id='jimeng', connected=True, waiting=False, doing='', error='')]
    got = a.seedream(dict(canvas=dict(model='Seedream 5.5', size='2K', price=4))); ok('资产页选的型号、清晰度、看到的价钱都带到', (got['key'], got['size'], got['price'], got['account']) == ('k', '2K', 4, '7'), got)
    ok('没看到价钱、没有这个型号，都不生成', '多少积分' in why(lambda: a.seedream(dict(canvas=dict(model='Seedream 5.5', size='2K')))) and '换一个' in why(lambda: a.seedream(dict(canvas=dict(model='别的', size='2K', price=4)))))
    ok('画幅换成最接近的那档', [asset.near(x, ['3:4', '16:9', '1:1']) for x in ('3:4', '7:5', '2:3', '21:9')] == ['3:4', '16:9', '3:4', '16:9'], [asset.near(x, ['3:4', '16:9', '1:1']) for x in ('3:4', '7:5', '2:3', '21:9')])
PARTS = dict(写字=(writing, picking, doors), 画图=(drawing, asset_side))
for f in PARTS[sys.argv[1]] if sys.argv[1:] else [x for v in PARTS.values() for x in v]: f()
print('共 %d 项全部通过' % n); sys.stdout.flush(); os._exit(0)
