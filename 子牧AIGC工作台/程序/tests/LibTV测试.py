"""不填火山密钥、只用 LibTV 画布的全流程：真的视频后台 + 假的 LibTV 命令行。不联网，不花积分。"""
import base64, json, os, re, subprocess, sys, tempfile, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
sys.path.append(str(Path(__file__).resolve().parent)); import plat
HERE = Path(__file__).resolve().parent; BASE = Path(tempfile.mkdtemp(prefix='zimu-libtv-')); LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}))
PNG = BASE / 'a.png'; subprocess.run([plat.FF, '-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=640x360', '-frames:v', '1', str(PNG)], check=True)
class Desk:
    def __init__(self, name, port, bare=False, **state):
        self.bare = bare; self.home, self.port, self.state = BASE / name, port, BASE / (name + '.json'); self.home.mkdir()
        self.set(login=True, canvas=[], nodes={}, runs=[], uploads=0, fail='', slow=3); self.set(**state); self.up()
        self.pid = self.post('seedance/project', name='测试')['id']
        self.ref = None
    def set(self, **k): self.state.write_text(json.dumps(dict(self.now(), **k), ensure_ascii=False))
    def now(self): return json.loads(self.state.read_text()) if self.state.exists() else {}
    def up(self):
        env = dict(os.environ, ZIMU_VIDEO_DATA=str(self.home / 'data'), ZIMU_VIDEO_OUT=str(self.home / 'out'), ZIMU_DATA=str(self.home), ZIMU_FAKE_NOKEY='1', ZIMU_HOME=str(self.home), ZIMU_RESULTS=str(self.home / '成果'), ZIMU_OUT=str(self.home / '导出'),
                   ZIMU_LIBTV=plat.fake('libtv'), ZIMU_LIBTV_STATE=str(self.state), PYTHONDONTWRITEBYTECODE='1')
        if self.bare: env.pop('ZIMU_LIBTV'); env.pop('ZIMU_LIBTV_STATE')
        self.log = open(self.home / 'log', 'ab'); self.p = subprocess.Popen([sys.executable, str(HERE / 'fake_video.py'), '--port', str(self.port)], env=env, stdout=self.log, stderr=self.log, stdin=subprocess.DEVNULL)
        for _ in range(100):
            try: self.boot = self.get('bootstrap'); return
            except OSError: time.sleep(.1)
        raise RuntimeError((self.home / 'log').read_text()[-800:])
    def down(self): self.p.terminate(); self.p.wait()
    def get(self, path): return json.loads(LOCAL.open('http://127.0.0.1:%d/api/%s' % (self.port, path), timeout=20).read())
    def post(self, path, **body):
        r = urllib.request.Request('http://127.0.0.1:%d/api/%s' % (self.port, path), json.dumps(body).encode(), {'Content-Type': 'application/json', 'X-Workbench-Token': self.boot['csrf']})
        try: return json.loads(LOCAL.open(r, timeout=60).read())
        except urllib.error.HTTPError as e: raise ValueError(json.loads(e.read())['error']) from None
    def lib(self, op, **k): return self.post('libtv/' + op, project=self.pid, **k)
    def bind(self, png=PNG):
        self.acc = self.lib('info')['account']['id']; self.canvas = self.lib('create', account=self.acc, previous=None, name='测试画布', confirm=True)['canvas']['id']
        self.post('import', project=self.pid, name='林夏.png', data=base64.b64encode(png.read_bytes()).decode())
        self.ref = next(a['id'] for a in self.get('library?project=' + self.pid + '&refresh=1')['assets'] if '林夏' in a['name'])
    def prepare(self, **k):
        return self.post('seedance/prepare', **dict(dict(project=self.pid, provider='libtv', canvasId=self.canvas, accountId=self.acc, libtvModel='Seedance 2.6', videoMode='reference',
                         refs=[self.ref], prompt='图片1推门走进咖啡馆。', duration=13, resolution='720p', aspectRatio='16:9', generateAudio=False, title='第1段'), **k))
    def submit(self, info): return self.post('seedance/submit', token=info['token'], confirmCost=True, confirmLibTV=True)['id']
    def wait(self, jid, *states, limit=50):
        for _ in range(limit * 4):
            j = self.get('job?project=%s&job=%s' % (self.pid, jid))
            if j['status'] in (states or ('completed', 'succeeded', 'done', 'review', 'failed', 'needs_input', 'interrupted')): return j
            time.sleep(.25)
        raise AssertionError('等太久：%s %s' % (j['status'], j['message']))
def fails(fn, words):
    try: fn()
    except ValueError as e: assert re.search(words, str(e)), str(e); return
    raise AssertionError('应该被拦住：' + words)
def whole(d):
    assert not d.boot['connection']['connected'], '测试环境不该有火山密钥'
    d.bind(); a, b = d.prepare(), d.prepare(title='第2段', duration=15); assert a['costNote'] and '积分' in a['costNote'] and not d.now()['runs'], '确认前不能提交'
    ids = [d.submit(a), d.submit(b)]; assert d.submit(a) == ids[0], '同一次确认重复点，应还是同一条'
    js = [d.wait(i) for i in ids]; assert all(j['videos'] for j in js), [(j['status'], j['error']) for j in js]
    s = d.now(); videos = [n for n in s['nodes'].values() if n['type'] == 'video']
    assert len(s['runs']) == 2 and s['uploads'] == 1, ('提交、上传次数', len(s['runs']), s['uploads'])
    assert sorted(v['settings']['duration'] for v in videos) == ['13', '15'] and all(v['settings']['enableSound'] == 'off' and v['left'] and '{{Image 1}}' in v['prompt'] for v in videos), videos
def packed(d):
    """视频定稿后点「打包定稿」：压缩包放进成果文件夹，能打开，里面有定稿视频。"""
    import zipfile
    (d.home / '成果').mkdir(); (d.home / '项目.json').write_text(json.dumps(dict(current='P', items=[dict(id='P', name='打包', video=d.pid)]), ensure_ascii=False))
    fails(lambda: d.post('export', project=d.pid), '还没有定稿'); d.bind(); d.wait(d.submit(d.prepare()))
    v = next(a for a in d.get('library?project=' + d.pid + '&refresh=1')['assets'] if a.get('mediaType') == 'video'); d.post('asset/approve', project=d.pid, asset=v['id'], confirm=True)
    f = Path(d.post('export', project=d.pid)['path']); assert str(d.home / '成果') in str(f) and '定稿打包' in str(f), f
    z = zipfile.ZipFile(f); assert z.testzip() is None and any(n.startswith('定稿视频/') and n.endswith('.mp4') for n in z.namelist()), z.namelist()
def restart(d):
    d.set(slow=6); d.bind(); jid = d.submit(d.prepare()); d.wait(jid, 'running')
    while not d.now()['runs']: time.sleep(.1)
    d.down(); d.up(); j = d.wait(jid); assert j['videos'] and len(d.now()['runs']) == 1, (j['status'], j['error'], d.now()['runs'])
def killed(d):
    """三条里第一条正在出、后面还没提交，软件连同命令行一起被强制关掉。"""
    d.set(slow=5); d.bind(); ids = [d.submit(d.prepare(title='第%d段' % n)) for n in (1, 2, 3)]
    while not d.now()['runs']: time.sleep(.05)
    subprocess.run(['taskkill', '/F', '/T', '/PID', str(d.p.pid)] if plat.WIN else ['pkill', '-9', '-P', str(d.p.pid)], capture_output=True); time.sleep(.6); d.p.kill(); d.p.wait(); d.up()
    js = [d.wait(i, 'completed', 'review', 'failed', 'interrupted') for i in ids]; runs = d.now()['runs']
    assert all(j['videos'] for j in js), [(j['status'], j['error']) for j in js]; assert len(runs) == 3, ('提交次数', len(runs))
def together(d):
    slow = 30 if plat.WIN else 6; d.set(slow=slow); d.bind(); js = [d.wait(i, limit=120) for i in [d.submit(d.prepare(title='第%d段' % n)) for n in (1, 2)]]
    at = [n['at'] for n in d.now()['nodes'].values() if n.get('at')]; assert all(j['videos'] for j in js) and len(at) == 2 and abs(at[0] - at[1]) < slow, ('第二条应该在第一条出片之前就开始', at); print('  （两条开始的时间差 %.1f 秒，一条要 %d 秒）' % (abs(at[0] - at[1]), slow))
def again(d):
    d.bind(); a = d.wait(d.submit(d.prepare())); b = d.wait(d.submit(d.prepare(continueJobId=a['id']))); assert b['videos'] and b['sceneId'] == a['sceneId'] and b['version'] == a['version'] + 1, (a['version'], b['version'])
def kling(d):
    """可灵 4.5 收不了参考图：纯文字能提交、画幅照选的走；带参考图和“跟随素材”都要拦住。"""
    d.bind(); kl = dict(libtvModel='Kling 4.5 Preview', videoMode='text', refs=[], prompt='雨夜，陈姨翻过木牌。', duration=8, resolution='480p')
    fails(lambda: d.prepare(**dict(kl, aspectRatio='adaptive')), '画幅'); fails(lambda: d.prepare(**dict(kl, videoMode='reference', refs=[d.ref])), '支持')
    j = d.wait(d.submit(d.prepare(**kl))); v = [n for n in d.now()['nodes'].values() if n['type'] == 'video'][-1]; assert j['videos'] and v['settings']['ratio'] == '16:9' and v['settings']['duration'] == '8', (j['error'], v)
def several(d):
    """一次确认做三条：都归在同一段，重复点不多扣；还在做的时候也能接着再加一条。"""
    d.set(slow=4); d.bind(); t = d.prepare()['token']; go = lambda n: d.post('seedance/submit', token=t, copy=n, confirmCost=True, confirmLibTV=True)
    js = [go(n) for n in (0, 1, 2)]; assert go(1)['id'] == js[1]['id'], '同一条点两下，应还是同一条'
    fails(lambda: go(4), '最多'); more = d.submit(d.prepare(continueJobId=js[0]['id'])); done = [d.wait(i) for i in [j['id'] for j in js] + [more]]
    assert all(j['videos'] for j in done) and len({j['sceneId'] for j in done}) == 1 and [j['version'] for j in done] == [1, 2, 3, 4], [(j['sceneId'], j['version'], j['error']) for j in done]
    assert len(d.now()['runs']) == 4, d.now()['runs']
def never_real(d):
    """忘了指定假命令行时，也只能用假的：曾因此误扣过真积分。"""
    d.down(); d.bare = True; d.up(); a = d.lib('info')['account']; assert '测试' in json.dumps(a, ensure_ascii=False), a
def heavy(d):
    """高清超分后的人物图常超过 LibTV 的 20MB 上限：自动压小再传，原图不动。"""
    big = BASE / '大图.png'; subprocess.run([plat.FF, '-v', 'error', '-f', 'lavfi', '-i', 'nullsrc=s=4400x5400,geq=random(1)*255:128:128', '-frames:v', '1', '-pix_fmt', 'rgb24', str(big)], check=True)
    size = big.stat().st_size; assert size > 30 << 20, size
    d.bind(big); j = d.wait(d.submit(d.prepare())); assert j['videos'], (j['status'], j['error']); assert big.stat().st_size == size
def plain(d):
    d.set(member=False); d.bind(); j = d.wait(d.submit(d.prepare(libtvModel='Seedance 2.0 Mini', duration=4, resolution='480p'))); assert j['videos'], (j['status'], j['error'])
def reject(d):
    d.set(reject='画面内容未通过审核'); d.bind(); j = d.wait(d.submit(d.prepare())); assert j['status'] == 'failed' and '未通过审核' in j['error'] and len(d.now()['runs']) == 1, (j['status'], j['error'])
def poor(d):
    d.bind(); d.set(fail='积分不足'); j = d.wait(d.submit(d.prepare())); assert '额度不足' in j['error'] and not j['videos'], j['error']
def guards(d):
    d.bind(); info = d.prepare(); fails(lambda: d.post('seedance/submit', token=info['token'], confirmCost=True), '确认'); fails(lambda: d.prepare(canvasId='别的'), '画布')
    fails(lambda: d.prepare(duration=31), '秒'); d.set(login=False); fails(lambda: d.lib('info'), '登录'); fails(lambda: d.prepare(), '登录'); assert not d.now()['runs']
def shared(d):
    """资产页先用，自动新建画布；视频页再用，还是同一张。位置一行行往下排。"""
    a, b = (d.lib('ensure', rows=1)['canvas'] for _ in range(2)); d.lib('info'); assert a['id'] == b['id'] and len(d.now()['canvas']) == 1 and b['y'] > a['y'] and a['x'] < 0, (a, b)
    with ThreadPoolExecutor(30) as ex: rows = [c['canvas'] for c in ex.map(lambda _: d.lib('ensure'), range(30))]
    assert len({c['y'] for c in rows}) == 30 and len(d.now()['canvas']) == 1, rows
    d.down(); d.up(); assert d.lib('ensure')['canvas']['id'] == a['id'] and d.now()['canvas'][0]['name'] == '测试'
def bound(d):
    """视频页先选好的画布，资产页照着用，不另建。"""
    d.bind(); assert d.lib('ensure')['canvas']['id'] == d.canvas and len(d.now()['canvas']) == 1
    st = d.home / 'data/state.json'; d.down(); s = json.loads(st.read_text()); s['libtvBindings'][d.pid]['account'] = '别人/1/0'; st.write_text(json.dumps(s, ensure_ascii=False)); d.up()
    fails(lambda: d.lib('ensure'), '另一个LibTV账号'); assert len(d.now()['canvas']) == 1
def assets(d):
    """在画布里做声音和图片：只点一次生成；做坏、断网、被关掉都不会再扣一次。"""
    os.environ.update(ZIMU_HOME=str(BASE / '任务'), ZIMU_LIBTV=plat.fake('libtv'), ZIMU_LIBTV_STATE=str(d.state)); sys.path.insert(0, str(HERE.parent)); import asset, channels, tasks
    e = tasks.Engine({'libtv': channels.LibTV()}, BASE / '任务中心'); e.start(); spot = d.lib('ensure', rows=9)['canvas']; count = lambda: len(d.now()['runs'])
    def send(t, kind='audio', refs=(), **k):
        cfg = {'model': 'Seed Audio 1.5', 'scene': 'Text-to-Speech'} if kind == 'audio' else asset.libtv_set({}, '3:4')
        return e.submit('libtv', dict(dict(kind=kind, label='音色' if kind == 'audio' else '人物', name='林夏', tag=t, prompt='说：“好久不见。”', refs=[str(r) for r in refs], canvas=spot, settings=cfg, timeout=60), **k), t)
    j = e.wait(send('a')); assert j['state'] == '完成' and j['result'][0].endswith('.wav') and count() == 1, (j['state'], j['why'])
    two = BASE / 'b.png'; two.write_bytes(PNG.read_bytes()); j = e.wait(send('b', 'image', (PNG, two), prompt='照图1的脸，图2的版式，图3不存在。', tags=['定稿肖像', '白模'])); nodes = d.now()['nodes']; made = nodes[d.now()['runs'][-1]]
    assert j['state'] == '完成' and count() == 2 and [nodes[k]['name'].split(' · ')[1] for k in made['left']] == ['图1 定稿肖像', '图2 白模'] and made['settings']['model'] == 'General image Pro' and made['settings']['quality'] == '2K' and made['name'].startswith('【人物】林夏') and made['settings']['ratio'] == '3:4' and made['prompt'] == '照{{Image 1}}的脸，{{Image 2}}的版式，图3不存在。', (j['why'], made)
    d.set(nofile=True); j = e.wait(send('c')); assert j['state'] == '待核对' and count() == 3, (j['state'], j['why'])
    assert e.look(j['id'])['state'] == '待核对'; d.set(nofile=False); assert e.look(j['id'])['state'] == '完成' and count() == 3, e.get(j['id'])
    d.set(slow=4); jid = send('d')
    while count() < 4: time.sleep(.05)
    e.stop(jid); assert e.get(jid)['state'] == '待核对'; time.sleep(5); assert e.look(jid)['state'] == '完成' and count() == 4, e.get(jid)
    d.set(slow=1, reject='内容未通过审核'); j = e.wait(send('e')); assert j['state'] == '失败' and '审核' in j['why'] and count() == 5, (j['state'], j['why'])
    d.set(reject='', fail='积分不足'); j = e.wait(send('f')); assert j['state'] == '失败' and '积分不够' in j['why'] and count() == 5, j['why']
    d.set(fail='', login=False); j = e.wait(send('g')); assert j['state'] == '失败' and '登录' in j['why'] and count() == 5, j['why']
def run(n, name, fn):
    d = None
    try: d = Desk(fn.__name__, 8900 + n); fn(d); print('通过', name); return True
    except Exception as e: print('失败', name, type(e).__name__, e); return False
    finally: d and d.down()
CASES = [('定稿后打包，放进成果文件夹', packed), ('高清大图自动压小再上传', heavy), ('资产先用画布，视频接着用同一张', shared), ('视频选好的画布，资产照着用', bound), ('画布里做声音和图片，不会多扣', assets), ('没有火山密钥，两段一起生成并收回', whole), ('生成中途退出，重开收回且不重复提交', restart), ('被强制关掉，三条都接着做完且不多扣', killed), ('两条视频同时出', together), ('可灵 4.5 用纯文字生成，画幅正确', kling), ('同一段再出一版，归在同一组', again), ('一次做几条，重复点不多扣', several), ('测试版没有指定假 LibTV 时，也绝不碰真账号', never_real), ('会员状态对不上也能收回；480P、4秒可用', plain), ('平台判失败时显示真实原因，不重发', reject), ('积分不足时说清楚', poor), ('没确认、没登录、超规格都拦住', guards)]
with ThreadPoolExecutor(16) as ex: ok = list(ex.map(lambda x: run(x[0], *x[1]), enumerate(CASES)))
print('通过 %d / %d' % (sum(ok), len(ok))); sys.exit(not all(ok))
