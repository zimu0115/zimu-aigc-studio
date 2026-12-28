"""在线画布（可灵、即梦）的全流程：真的视频后台 + 假的平台。不联网，不花额度。重点查：会不会重复扣。"""
import base64, hashlib, io, json, os, socket, subprocess, sys, tarfile, zipfile, tempfile, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
sys.path.append(str(Path(__file__).resolve().parent)); import plat
HERE = Path(__file__).resolve().parent; BASE = Path(tempfile.mkdtemp(prefix='zimu-online-')); PART = sys.argv[1] if sys.argv[1:] else ''; LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({})); n = 0
def free():
    with socket.socket() as s: s.bind(('127.0.0.1', 0)); return s.getsockname()[1]
PORT, KP = free(), free()
TP = free(); (BASE / '网').mkdir(); TS = {}
def pack(key, file, body, tgz):      # 假的官方小工具：真下载、真校验、真运行，只是不联网
    raw = body if plat.WIN else body.encode()
    if plat.WIN and tgz:
        file = 'a.zip'
        with zipfile.ZipFile(BASE / '网' / file, 'w') as z: z.writestr('pippit-tool-cli.exe', raw)
        tgz = None
    if tgz:
        with tarfile.open(BASE / '网' / file, 'w:gz') as z: i = tarfile.TarInfo('pippit-tool-cli'); i.size = len(raw); i.mode = 0o755; z.addfile(i, io.BytesIO(raw))
    elif tgz is False: (BASE / '网' / file).write_bytes(raw)
    TS[key] = dict(url='http://127.0.0.1:%d/%s' % (TP, file), sha=hashlib.sha256((BASE / '网' / file).read_bytes()).hexdigest())
if plat.WIN:      # 同样的假工具，换成 Windows 能启动的样子
    (BASE / 'x.py').write_text("""import json, sys
from pathlib import Path
B = Path(sys.argv[1]); op = sys.argv[2] if sys.argv[2:] else ''; f = B / '已登录'
if op == 'login':
    open(B / '登录次数', 'a').write('x\\n'); (B / '拒绝').exists() or f.touch()
if op == 'logout': f.unlink(missing_ok=True); print('{"logged_out":true}')
if op == 'status': print(json.dumps(dict(logged_in=f.exists()), separators=(',', ':')))
""", 'utf-8')
    pack('xiaoyunque', 'a.zip', plat.exe(BASE / 'x.py', BASE), True); pack('jimeng', 'jm.exe', plat.exe(HERE / 'fake_jimeng.py', BASE), False)
else: pack('xiaoyunque', 'a.tar.gz', '''#!/bin/sh
case "$1" in
login) echo x >> "%s/登录次数"; [ -f "%s/拒绝" ] || touch "%s/已登录";;
logout) rm -f "%s/已登录"; echo '{"logged_out":true}';;
status) [ -f "%s/已登录" ] && echo '{"logged_in":true}' || echo '{"logged_in":false}';;
esac
''' % ((BASE,) * 5), True)
plat.WIN or pack('jimeng', 'jm', '#!/bin/sh\nexec "%s" -B "%s" "%s" "$@"\n' % (sys.executable, HERE / 'fake_jimeng.py', BASE), False)
net = subprocess.Popen([sys.executable, '-m', 'http.server', str(TP), '--bind', '127.0.0.1', '-d', str(BASE / '网')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
PNG = BASE / 'a.png'; subprocess.run([plat.FF, '-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=640x960', '-frames:v', '1', str(PNG)], check=True)
fake = subprocess.Popen([sys.executable, '-B', str(HERE / 'fake_kling.py'), str(KP)]); K = 'http://127.0.0.1:%d' % KP; desk = None
def seen(): return json.loads(LOCAL.open(K + '/').read())
def tell(**k): LOCAL.open(K + '/set?' + urllib.parse.urlencode(k)).read()
def ok(name, good, more=''):
    global n; n += 1; print('通过' if good else '没过', name, '' if good else more, flush=True)
    if not good: raise SystemExit(1)
def up():
    global desk, boot
    env = dict(os.environ, ZIMU_VIDEO_DATA=str(BASE / 'data'), ZIMU_VIDEO_OUT=str(BASE / 'out'), ZIMU_DATA=str(BASE), ZIMU_FAKE_NOKEY='1', ZIMU_ONLINE_FAKE=K, ZIMU_ONLINE_HOME=str(BASE / 'login'), ZIMU_TOOLS_FAKE=json.dumps(TS), PYTHONDONTWRITEBYTECODE='1')
    desk = subprocess.Popen([sys.executable, str(HERE / 'fake_video.py'), '--port', str(PORT)], env=env, stdout=open(BASE / 'log', 'ab'), stderr=subprocess.STDOUT)
    for _ in range(100):
        try: boot = get('bootstrap'); return
        except OSError: time.sleep(.1)
    raise SystemExit((BASE / 'log').read_text()[-900:])
def get(path): return json.loads(LOCAL.open('http://127.0.0.1:%d/api/%s' % (PORT, path), timeout=20).read())
def post(path, **b):
    r = urllib.request.Request('http://127.0.0.1:%d/api/%s' % (PORT, path), json.dumps(b).encode(), {'Content-Type': 'application/json', 'X-Workbench-Token': boot['csrf']})
    try: return json.loads(LOCAL.open(r, timeout=60).read())
    except urllib.error.HTTPError as e: raise ValueError(json.loads(e.read())['error']) from None
def why(f):
    try: f(); return ''
    except ValueError as e: return str(e)
def row(): return next(r for r in post('online/rows') if r['id'] == 'kling')
def link():
    post('online/connect', id='kling')
    for _ in range(50):
        r = row()
        if not r['waiting']: return r
        time.sleep(.1)
def ready(**k):
    return post('seedance/prepare', **dict(dict(project=pid, provider='kling', libtvModel='可灵 4.0', videoMode='reference', refs=[ref], prompt='图片1推门走进咖啡馆。', duration=5, resolution='720p', aspectRatio='16:9', generateAudio=True, title='第1段'), **k))
def send(i, copy=0): return post('seedance/submit', token=i['token'], copy=copy, confirmCost=True, confirmOnline=True)['id']
def wait(jid, *states):
    for _ in range(120):
        j = next(j for j in get('status?project=' + pid)['jobs'] if j['id'] == jid)
        if j['status'] in states: return j
        time.sleep(.25)
    raise SystemExit('等不到 %s：%s' % (states, j))
try:
    for _ in range(50):
        try: seen(); break
        except OSError: time.sleep(.1)
    up(); pid = post('seedance/project', name='测试')['id']
    post('import', project=pid, name='林夏.png', data=base64.b64encode(PNG.read_bytes()).decode()); ref = next(a['id'] for a in get('library?project=' + pid + '&refresh=1')['assets'] if '林夏' in a['name'])
    ok('一开始只选了 LibTV，可灵没连', [r['id'] for r in post('online/rows') if r['on']] == ['libtv'] and not row()['connected'])
    ok('没连接就生成，会说清楚', '还没连接' in why(ready))
    soon = [r for r in post('online/rows') if r.get('soon')]; logos = [LOCAL.open('http://127.0.0.1:%d/logo/%s.png' % (PORT, r['id'])).read()[:4] == b'\x89PNG' for r in post('online/rows')]
    ok('还没接通生成的平台都标清楚，不能勾选', len(soon) == 10 and [r['id'] for r in soon if r['main']] == ['xiaoyunque', 'tapnow'] and not any(r['on'] for r in soon) and all(r['note'] for r in soon) and '还没有接通' in why(lambda: post('online/pick', id='tapnow', on=True)))
    ok('每个平台都有标志图', all(logos) and len(logos) == 13)
    def kit(k, want):
        for _ in range(80):
            r = next(r for r in post('online/rows') if r['id'] == k)
            if want(r): return r
            time.sleep(.1)
        return r
    (BASE / '拒绝').touch(); post('online/connect', id='xiaoyunque'); r = kit('xiaoyunque', lambda r: r['error']); ok('小云雀：自动装好，没点同意会说清楚', '没有得到同意' in r['error'] and not r['connected'], r)
    (BASE / '拒绝').unlink(); post('online/connect', id='xiaoyunque'); r = kit('xiaoyunque', lambda r: r['connected']); ok('小云雀：再点一次就连上，还不能勾选生成', r['connected'] and not r['waiting'] and '还没有接通' in why(lambda: post('online/pick', id='xiaoyunque', on=True)), r)
    post('online/connect', id='xiaoyunque'); time.sleep(.5); ok('已经连上的再点，不重复登录', (BASE / '登录次数').read_text().count('x') == 2)
    post('online/forget', id='xiaoyunque')
    ok('断开后，登录和小工具都清掉', not kit('xiaoyunque', lambda r: 1)['connected'] and not (BASE / '已登录').exists() and not list((BASE / 'login/工具').glob('*')))
    (BASE / '网' / ('a.zip' if plat.WIN else 'a.tar.gz')).write_bytes(b'bad'); post('online/connect', id='xiaoyunque'); r = kit('xiaoyunque', lambda r: r['error']); ok('下载的文件对不上校验码就丢掉，不运行', '不完整' in r['error'] and not list((BASE / 'login/工具').rglob('pippit*')), r)
    if PART != '即梦':
        tell(mode='deny'); r = link(); ok('点了拒绝，有说明，没连上', not r['connected'] and '没有得到同意' in r['error'])
        tell(mode=''); r = link(); ok('网页点同意就连上，不用装软件', r['connected'])
        i = post('online/info', id='kling'); ok('读到会员、余额和准确型号', i['credits'] == 100 and [m['name'] for m in i['models']] == ['可灵 4.5 Preview', '可灵 4.0'], i)
        r = post('online/pick', id='kling', on=True); r = post('online/pick', id='libtv', on=False); ok('可以多选、添加、删除', [x['id'] for x in r if x['on']] == ['kling']); post('online/pick', id='libtv', on=True)
        ok('型号做不到的会拦下，不提交', '支持' in why(lambda: ready(duration=40)) and '不支持' in why(lambda: ready(libtvModel='可灵 4.5 Preview')) and not seen()['jobs'])
        i = ready(); ok('确认前没有提交', not seen()['jobs']); ok('没确认就不提交', bool(why(lambda: post('seedance/submit', token=i['token'], confirmCost=True))) and not seen()['jobs'])
        a = send(i); b = send(i); j = wait(a, 'completed'); q = seen(); arg = {x['name']: x['value'] for x in q['jobs'][0]['ask']['arguments']}
        ok('连点两下只提交一次，视频收回本地', a == b and len(q['jobs']) == 1 and j['videos'] and j['spent'] == 20)
        ok('参数和参考图都交对了', q['jobs'][0]['tool'] == 'omni_ref_video' and arg.pop('prompt').startswith('图片1推门走进咖啡馆。') and arg == dict(duration='5', resolution='720p', aspect_ratio='16:9', enable_audio='true', imageCount='1') and q['jobs'][0]['ask']['inputs'][0]['name'] == 'image_1', arg)
        i = ready(); two = [send(i, 0), send(i, 1)]; [wait(x, 'completed') for x in two]; ok('一次两条就是两条，同一张图不重复上传', len(seen()['jobs']) == 3 and seen()['uploads'] == 1)
        tell(token='A9'); wait(send(ready()), 'completed'); q = seen(); c = len(q['jobs']); ok('登录过期会自动续上，不多交', q['refresh'] == 1 and c == 4, q['refresh'])
        tell(mode='refuse'); j = wait(send(ready()), 'failed'); ok('平台拒收：原因照说，没扣', '灵感值不足' in j['error'] and '没有扣' in j['error'] and len(seen()['jobs']) == c)
        tell(mode='lost'); j = wait(send(ready()), 'failed'); time.sleep(2); ok('交了没等到回执：绝不再交第二次', '不会自动再提交' in j['error'] and '没有扣' not in j['error'] and len(seen()['jobs']) == c + 1, j['error'])
        tell(mode='fail'); j = wait(send(ready()), 'failed'); ok('平台没做成，会标出来', '没有生成成功' in j['message'])
        tell(mode='', slow=6); a = send(ready()); wait(a, 'running'); c = len(seen()['jobs']); desk.kill(); desk.wait(); up(); wait(a, 'completed'); ok('做到一半强行关掉，重开接着收，不重交', len(seen()['jobs']) == c)
        f = BASE / 'login/kling.json'; ok('登录凭证只有本人能读，也不进记录', oct(f.stat().st_mode)[-3:] == '600' and not subprocess.run(['grep', '-rlE', 'A2|access_token', str(BASE / 'data')], capture_output=True, text=True).stdout)
        r = post('online/forget', id='kling'); ok('断开就删掉凭证，做好的还在', not f.exists() and not row()['connected'] and any(j['videos'] for j in get('status?project=' + pid)['jobs']))
    if PART != '可灵':
        # ---- 即梦：走官方小工具 ----
        JF = BASE / '即梦.json'; jm = lambda: json.loads(JF.read_text())
        def turn(**k): JF.write_text(json.dumps(dict(jm(), **k), ensure_ascii=False))
        def draw(**k): return ready(**dict(dict(provider='jimeng', libtvModel='Seedance 1.0 Fast', videoMode='single', refs=[], referenceId=ref, prompt='她推门走进咖啡馆。', generateAudio=False), **k))
        ok('即梦：没连接就生成，会说清楚', '还没连接' in why(draw))
        (BASE / '拒绝').touch(); post('online/connect', id='jimeng'); r = kit('jimeng', lambda r: r['error']); ok('即梦：自动装好小工具，没点同意会说清楚', '没有得到同意' in r['error'] and not r['connected'] and 'cli-auth' in (BASE / 'data/打开过的网页').read_text(), r)
        (BASE / '拒绝').unlink(); post('online/connect', id='jimeng'); r = kit('jimeng', lambda r: r['connected']); ok('即梦：点同意就连上', r['connected'] and not r['waiting'] and not r.get('soon'), r)
        i = post('online/info', id='jimeng'); names = {m['name']: m for m in i['models']}; fast = names['Seedance 1.0 Fast']
        ok('即梦：积分、会员、型号都读对，样片和复刻不列', i['credits'] == 40 and i['member'] == '非会员，能用 1 个型号' and list(names) == ['Seedance 1.0 Fast', 'Seedance 2.5', '可灵 4.5 Preview'], list(names))
        ok('即梦：不开会员能用的排前面，要会员的标清楚', fast['group'] == '不开会员也能用' and names['Seedance 2.5']['group'] == '要开通即梦会员' and fast['modes']['single']['qualities'] == {'720p': '720P', '1080p': '1080P（要会员）'} and 'reference' not in fast['modes'] and names['Seedance 2.5']['modes']['reference']['counts'] == dict(image=30, video=10, audio=10), fast)
        ok('即梦：勾选后能用来生成', [x['id'] for x in post('online/pick', id='jimeng', on=True) if x['on']][-1:] == ['jimeng'])
        i = draw(); q = jm(); one = q['nodes']['node_1']
        ok('即梦：确认前就有准确报价，没有运行', i['price'] == 20 and not q['runs'] and not q['tokens'] and len(q['boards']) == 1)
        ok('即梦：首帧、画幅、清晰度、秒数交对，不带本机文件名', one['mode'] == 'first_last_frame' and one['ref'] == ['res:' + next(iter(q['files']))] and (one['ratio'], one['resolution'], one['duration'], one['count']) == ('16:9', '720p', '5', '1') and '林夏' not in str(q['files']), one)
        ok('即梦：没确认就不提交', bool(why(lambda: post('seedance/submit', token=i['token'], confirmCost=True))) and not jm()['runs'])
        a = send(i); b = send(i); j = wait(a, 'completed'); ok('即梦：连点两下只扣一次，视频收回本地', a == b and len(jm()['runs']) == 1 and j['videos'] and j['spent'] == 20, j)
        i = draw(); two = [send(i, 0), send(i, 1)]; [wait(x, 'completed') for x in two]; q = jm(); ok('即梦：一次两条各跑各的，图不重复上传，画布不重复建', len(q['runs']) == 3 and len({r['node'] for r in q['runs']}) == 3 and len(q['files']) == 1 and len(q['boards']) == 1)
        big = dict(libtvModel='Seedance 2.5', videoMode='reference', refs=[ref], referenceId=None, prompt='图片1推门走进{{咖啡馆}}。')
        ok('即梦：要会员的模型，报价时就拦下说清楚', '开通会员' in why(lambda: draw(**big)) and len(jm()['runs']) == 3)
        turn(vip=True); draw(**big); v = list(jm()['nodes'].values())[-1]; ok('即梦：参考图在提示词里指到对应那张', v['mode'] == 'm2v' and v['prompt'].startswith('{{res:00000001-0000-4000-8000-000000000000}}推门走进\\{{咖啡馆}}。') and len(v['ref']) == 1, v)
        i = draw(); turn(price=25); j = wait(send(i), 'failed'); ok('即梦：确认后涨价就停下，不扣', '20 积分' in j['error'] and '没有扣' in j['error'] and len(jm()['runs']) == 3, j['error']); turn(price=20)
        turn(mode='refuse'); j = wait(send(draw()), 'failed'); ok('即梦：积分不够会直说，没扣', '积分不够' in j['error'] and '没有扣' in j['error'] and not j.get('remoteTaskId') and not j.get('spent'), j['error'])
        turn(mode='drop'); j = wait(send(draw()), 'failed'); ok('即梦：没收到、也查实没提交，会说没扣', '没有扣积分' in j['error'] and len(jm()['runs']) == 3, j['error'])
        turn(mode='lost'); j = wait(send(draw()), 'completed'); ok('即梦：交上了但回执丢了，靠编号查回来，不重交', len(jm()['runs']) == 4 and j['videos'])
        turn(mode='fail'); j = wait(send(draw()), 'failed'); ok('即梦：没做成，原因照说', '审核' in j['error'], j['error'])
        turn(mode='', slow=6); a = send(draw()); wait(a, 'running'); time.sleep(1); c = len(jm()['runs']); desk.kill(); desk.wait(); up(); wait(a, 'completed'); ok('即梦：做到一半强行关掉，重开接着收，不重交', len(jm()['runs']) == c)
        turn(slow=1, boards=[]); i = draw(); ok('即梦：画布在网页上被删了，自动换一张新的', i['price'] == 20 and len(jm()['boards']) == 1); wait(send(i), 'completed')
        turn(login=False); e = why(lambda: post('online/info', id='jimeng')); ok('即梦：登录过期会让人重新连接', '重新连接' in e, e); turn(login=True)
        ok('即梦：放行口令不进记录', not subprocess.run(['grep', '-rlE', 'creditConfirmationToken|credit-token', str(BASE / 'data'), str(BASE / 'login')], capture_output=True, text=True).stdout)
        r = post('online/forget', id='jimeng'); ok('即梦：断开就退出登录、删掉小工具，做好的还在', not jm()['login'] and not list((BASE / 'login/工具').glob('jimeng*')) and not next(x for x in r if x['id'] == 'jimeng')['connected'])
    # 新电脑第一次打开：视频页还没开过，引导里就要能列出平台
    P = free(); first = subprocess.Popen([sys.executable, '-B', str(HERE.parent / 'server.py'), '--port', str(P)], env=dict(os.environ, ZIMU_FAKE='1', ZIMU_ONLINE_FAKE=K, ZIMU_HOME=str(BASE / 'new'), ZIMU_OUT=str(BASE / 'new-out'), ZIMU_VIDEO_OUT=str(BASE / 'new-v'), ZIMU_VIDEO_PORT=str(free()), ZIMU_ONLINE_HOME=str(BASE / 'new-login'), PYTHONDONTWRITEBYTECODE='1'), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try: LOCAL.open('http://127.0.0.1:%d/health' % P, timeout=2).read(); break
            except OSError: time.sleep(.1)
        q = lambda: json.loads(LOCAL.open(urllib.request.Request('http://127.0.0.1:%d/api/kit/canvas' % P, b'{}', {'Content-Type': 'application/json', 'X-Zimu': '1'}), timeout=60).read())
        with ThreadPoolExecutor(3) as ex: got = list(ex.map(lambda _: q(), range(3)))
        ok('刚装好、视频页没开过，也列得出平台', all([r['id'] for r in g.get('value', [])] [:3] == ['libtv', 'kling', 'jimeng'] for g in got), got)
    finally: first.terminate(); first.wait(20)
    print('共 %d 项全部通过' % n)
finally:
    for p in (desk, fake, net):
        if p: p.kill()
