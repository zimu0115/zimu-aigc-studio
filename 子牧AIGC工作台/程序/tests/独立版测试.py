"""独立版检查：「子牧资产工作台」和完整工作台同一套源码。这里保证：说法都换得掉、数据完全分开、完整版一个字不变、单轮对话能写能改能接着等。"""
import json, os, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent; WORK = Path(tempfile.mkdtemp()); DONE = []
FULL = Path(os.environ.get('ZIMU_FULL') or ROOT)      # 完整版的源码；两个软件分开以后，要告诉它总台的「程序」在哪
def ok(what, right):
    DONE.append(bool(right)); print(('通过  ' if right else '不对  ') + what)
def start(solo, port):
    d = WORK / ('独立' if solo else '完整'); env = dict(os.environ, ZIMU_FAKE='1', ZIMU_HOME=str(d / 'data'), ZIMU_OUT=str(d / 'out'), ZIMU_RESULTS=str(d / '成果'), ZIMU_VIDEO_PORT=str(port + 50), PYTHONDONTWRITEBYTECODE='1', ZIMU_FAKE_DELAY='.6'); env.pop('ZIMU_SOLO', None)
    if solo: env['ZIMU_SOLO'] = '1'
    p = subprocess.Popen([sys.executable, '-B', str((ROOT if solo else FULL) / 'server.py'), '--port', str(port)], env=env, stdout=subprocess.PIPE, text=True); return p, json.loads(p.stdout.readline())['url'], d
def raw(p):      # Windows 上发出去之前会换说法和字体，其余一字不差
    sys.path.append(str(ROOT)); import system; return system.page((FULL / 'web' / p).read_text('utf-8')).decode()
def get(u): return urllib.request.urlopen(u, timeout=10).read().decode()
def ask(base, path, body):
    r = urllib.request.Request(base + '/api/' + path, json.dumps(body).encode(), {'Content-Type': 'application/json', 'X-Zimu': '1'}); d = json.loads(urllib.request.urlopen(r, timeout=30).read())
    if d.get('error'): raise RuntimeError(d['error'])
    if 'wait' not in d: return d['value']
    while True:
        w = ask_raw(base, 'wait', dict(id=d['wait'], after=0))
        if w.get('done'):
            if w.get('error'): raise RuntimeError(w['error'])
            return w['value']
        time.sleep(.2)
def ask_raw(base, path, body): return json.loads(urllib.request.urlopen(urllib.request.Request(base + '/api/' + path, json.dumps(body).encode(), {'Content-Type': 'application/json', 'X-Zimu': '1'}), timeout=30).read())
SAY = json.loads((ROOT / 'web/solo/说法.json').read_text('utf-8'))
lost = [f + '：' + a[:40] for f, rows in SAY.items() for a, _ in rows if a not in (ROOT / 'web' / f).read_text('utf-8')]
ok('说法表里的每一句，原页面里都还在' + (''.join('\n      ' + x for x in lost)), not lost)
# 位置：两个软件的数据、原件、成果、端口、编号都不能一样
code = "import json,core,results,update; print(json.dumps([str(core.DATA),str(core.OUT),results.NAME,update.ID,update.NAME,sorted(results.STEPS)],ensure_ascii=False))"
clean = {k: v for k, v in os.environ.items() if not k.startswith('ZIMU_')}
two = [json.loads(subprocess.run([sys.executable, '-B', '-c', code], cwd=where, env=dict(clean, PYTHONDONTWRITEBYTECODE='1', **more), capture_output=True, text=True, check=True).stdout) for where, more in ((FULL, {}), (ROOT, dict(ZIMU_SOLO='1')))]
ok('数据、原件、成果文件夹、编号都分开', all(a != b for a, b in zip(*two)))
ok('完整版还在原来的位置', Path(two[0][0]).name == '子牧AIGC工作台' and two[0][2:5] == ['子牧AIGC成果', 'local.zimu.aigcstudio', '子牧AIGC工作台' + ('.exe' if os.name == 'nt' else '.app')])
a, one, da = start(True, 18950); b, full, db = start(False, 18952)
try:
    s, f = get(one + '/shell/index.html'), get(full + '/shell/index.html')
    ok('独立版换了名字和标志，带上自己的脚本', '子牧资产工作台' in s and 'AssetDesk.png' in s and '/solo/shell.js' in s and 'class="solo"' in s)
    ok('完整版的页面和源码一字不差', all(get(full + '/' + p) == raw(p) for p in ('shell/index.html', 'asset/index.html', 'shell/shell.js', 'asset/easy.js', 'asset/tiles.js')))
    page = ''.join(get(one + '/asset/' + n + '.js') for n in ('list', 'tiles', 'looks', 'easy'))
    ok('独立版的按钮说明里不再提镜头和视频', not any(w in page for w in ("'关联镜头'", '视频环节', '视频会用', '用在哪几个镜头', '下一步去调色')))
    ok('独立版的脚本能正常取到', 'compose' in get(one + '/solo/asset.js') and 'zimuShell' in get(one + '/solo/shell.js'))
    tone = get(one + '/color/app.js'); ok('独立版带上了调色页，说法里不提视频', 'class="solo"' in get(one + '/color/index.html') and '归到哪一类' in tone and not any(w in tone for w in ('视频会用', '视频才会用', '视频暂时不会')) and get(full + '/color/app.js') == raw('color/app.js'))
    pic = ROOT / 'web/color/films/00.jpg'; ask(one, 'color/save', dict(db=dict(projects=[], assets=[], images=[dict(id='拖进来的', name='a.jpg', path=str(pic), size=1, mtime=1, w=480, h=270)])))
    name = ask(one, 'shell/adoptImage', dict(id='拖进来的')); ok('调色页归过来的图，资产页自己留一份原样的', (Path(da) / 'data/素材' / name).read_bytes() == pic.read_bytes())
    ok('软件清单里没有剪辑工具', {r['id'] for r in ask(one, 'kit/rows', {})} == {'agy', 'codex', 'trae', 'kimi', 'buddy', 'libtv', 'pins'} and any(r['id'] == 'remotion' for r in ask(full, 'kit/rows', {})))
    words = {'类别': '人物', '用户的话': '修表匠', '已选': {}, '画风': '写实'}; body = dict(id='t1', step='compose', title='人物 · 想长相方向', value=json.dumps(words, ensure_ascii=False))
    r = ask(one, 'asset/codexTask', body); it = r['items'][0]
    ok('说一句话，写回设定、三个方向和提示词', len(it['ways']) == 3 and all(w['prompt'] and w['face'] for w in it['ways']) and it['profile']['body'] and it['wardrobe']['outfit'])
    again = ask(one, 'asset/codexTask', body); sent = len([j for j in ask(one, 'shell/jobs', {})])
    ok('同一次对话再来问，拿回原来的结果，不重写一遍', again == r and sent == 1)
    r = ask(one, 'asset/codexTask', dict(body, id='t2', value=json.dumps(dict(words, 上一版=dict(items=[it]), 这次要改='眼睛再细长一点'), ensure_ascii=False)))
    ok('按一句话改，改的内容带回来了', '眼睛再细长一点' in r['items'][0]['ways'][0]['look'])
    r = ask(one, 'asset/codexTask', dict(body, id='t3', value=json.dumps(dict(words, 类别='场景'), ensure_ascii=False))); ok('场景没有五官，只有描述和方向', 'face' not in r['items'][0]['ways'][0] and r['items'][0]['description'])
finally:
    for p in (a, b): p.terminate()
# 给 AI 的话：画风、参考图、不提剧本
code = "import json,asset; f=lambda k,s: asset.brief('compose', json.dumps({'类别':k,'用户的话':'x'}), dict(category=k,style=s), {}, [], '', [])[0]; print(json.dumps([f('人物','写实'),f('人物','日漫'),f('道具','国风')],ensure_ascii=False))"
real, comic, prop = json.loads(subprocess.run([sys.executable, '-B', '-c', code], cwd=ROOT, env=dict(clean, ZIMU_SOLO='1', ZIMU_HOME=str(WORK / 'x'), PYTHONDONTWRITEBYTECODE='1'), capture_output=True, text=True, check=True).stdout)
ok('选了画风就不再套用写实的皮肤规则', '【肤质与年龄】' in real and '【肤质与年龄】' not in comic and '日漫' in comic and '国风' in prop)
ok('给 AI 的说明里写清没有剧本', '这里没有剧本和镜头' in real and '剧本事实 >' not in real)
print('\n%d 项通过，%d 项不对' % (sum(DONE), DONE.count(False))); sys.exit(not all(DONE))
