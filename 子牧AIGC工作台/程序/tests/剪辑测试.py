"""剪辑、网上找图、智能切分的后台规则。不联网、不花额度：AI 用替身，电影网站用本机起的假网站，合成默认只走流程（装了剪辑工具的 Mac 会再真合成一条）。"""
import http.server, json, os, shutil, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request
from pathlib import Path
sys.path.append(str(Path(__file__).resolve().parent)); import plat
ROOT = Path(__file__).resolve().parents[1]; T = Path(tempfile.mkdtemp(prefix='zimu-film-')); FF = plat.FF
STILL = T / 'still.jpg'; subprocess.run([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=960x540', '-frames:v', '1', str(STILL)], check=True)
HITS = []
class Site(http.server.BaseHTTPRequestHandler):
    """假的电影截图网站：有的片子年份不对，有的没收录，地址里带空格和括号。"""
    def log_message(self, *a): pass
    def do_GET(self):
        HITS.append(self.path); q = urllib.parse.unquote(self.path)
        if '/wp-json/' in q:
            base = 'http://127.0.0.1:%d' % PORT; rows = []
            for name, year in (('Chungking Express', 1994), ('Blade Runner', 1982), ('Blade Runner 2049', 2017)):
                if 'search=' in q and not (q.split('search=')[1].split('&')[0].lower() in name.lower()): continue
                pics = ''.join('<a class="bwg-a" href="%s/wp-content/uploads/photo-gallery/%02d (%d).jpg?bwg=1"><img src="%s/wp-content/uploads/photo-gallery/thumb/%02d (%d).jpg?bwg=1"></a>' % (base, k, year, base, k, year) for k in range(24)) + '<a href="https://evil.example/photo-gallery/x.jpg">x</a>'
                rows.append(dict(title=dict(rendered=name), link=base + '/' + name.replace(' ', '-'), content=dict(rendered='<p>Director: X</p><p>Year: %d</p>%s' % (year, pics))))
            data = json.dumps(rows).encode(); kind = 'application/json'
        elif ' (1994)' in q or ' (1982)' in q: data = STILL.read_bytes(); kind = 'image/jpeg'
        else: self.send_error(404); return
        self.send_response(200); self.send_header('Content-Type', kind); self.send_header('Content-Length', str(len(data))); self.end_headers(); self.wfile.write(data)
import urllib.parse
SITE = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Site); PORT = SITE.server_port; threading.Thread(target=SITE.serve_forever, daemon=True).start()
os.environ.update(ZIMU_HOME=str(T / 'home'), ZIMU_OUT=str(T / 'out'), ZIMU_RESULTS=str(T / '成果'), ZIMU_FAKE='1', ZIMU_FAKE_DELAY='0', ZIMU_GRAB_SITE='http://127.0.0.1:%d' % PORT, ZIMU_TRASH=str(T / '废纸篓')); sys.path[:0] = [str(ROOT), str(ROOT / 'video')]
import channels, color, core, film, grab, kit, results, tasks
from core import DATA, Trouble, write
(T / '成果').mkdir(); E = tasks.Engine({k: channels.FakeText() for k in ('codex-text', 'agy-text', 'claude-text')}, T / 'tasks'); E.start()
PID, VID = 'p1', 'v1'
class Projects:
    row = dict(id=PID, name='试片', video=VID, script='', time=1)
    def load(self): return dict(items=[self.row])
def clip(n, seconds, size='854x480', sound=True):
    d = DATA / '视频/out' / ('%016x' % n); d.mkdir(parents=True, exist_ok=True); f = d / 'a.mp4'
    subprocess.run([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=%s:r=24:d=%s' % (size, seconds), *(['-f', 'lavfi', '-i', 'sine=440:d=%s' % seconds, '-shortest'] if sound else []), '-pix_fmt', 'yuv420p', str(f)], check=True); return str(d), str(f)
JOBS, MARKS = {}, {}
def add(n, scene, version, star, seconds=3, **k):
    d, f = clip(n, seconds, **k); jid = '%016x' % n; JOBS[jid] = dict(id=jid, project=VID, kind='video', out=d, videos=['a%d' % n], sceneId=scene, title='第%s段 名%s' % (scene, scene), version=version); MARKS['a%d' % n] = dict(approved=star); write(DATA / '视频/state.json', dict(jobs=JOBS, assets=MARKS)); return jid
A1, A2, B1, C1 = add(1, 's1', 1, False), add(2, 's1', 2, True), add(3, 's2', 1, True, 4), add(4, 's3', 1, True, sound=False)
F = film.Film(E, Projects(), True); say = lambda t: None
def bad(fn, words=''):
    try: fn()
    except (Trouble, ValueError) as e: assert words in str(e), e; return
    raise AssertionError('应该报错')

def start():
    s = F.call('open', dict(project=PID)); assert len(s['clips']) == 4 and sorted(c['clip'] for c in s['cuts']) == sorted([A2, B1, C1]), s                       # 只铺定稿
    assert all(c['in'] == 0 and c['join'] == 'cut' for c in s['cuts']) and not s['takes']
def tidy():
    m = F.clips(Projects.row); got = F.clean([dict(clip=A1, **{'in': -5, 'out': 99}, join='fade'), dict(clip=B1, **{'in': 3.99, 'out': 4}, join='乱写'), dict(clip='没了', **{'in': 0, 'out': 2}, join='cut')], m)
    assert got[0]['in'] == 0 and got[0]['out'] == m[A1]['seconds'] and got[0]['join'] == 'cut' and got[1]['out'] - got[1]['in'] >= .29 and got[1]['join'] == 'cut' and got[2]['clip'] == '没了', got
def times():
    """叠化重叠半秒、黑场不重叠；和页面上的算法一致。"""
    m = F.clips(Projects.row); cuts = [dict(clip=A2, **{'in': 0, 'out': 2}, join='cut'), dict(clip=B1, **{'in': 1, 'out': 3}, join='dissolve'), dict(clip=C1, **{'in': 0, 'out': 2}, join='fade')]
    rows, total = film.timeline(cuts, m, 30); assert [r['from'] for r in rows] == [0, 45, 105] and total == 165 and rows[1]['trim'] == 30 and rows[1]['tailBlack'], rows
    js = "const BLEND=.5,cuts=%s,clip=()=>({});" % json.dumps(cuts); src = (ROOT / 'web/film/app.js').read_text(); part = src[src.index('function laid('):src.index('const total=')]
    out = json.loads(subprocess.run(['node', '-e', js + part + 'console.log(JSON.stringify(laid().map(r=>r.from)))'], capture_output=True, text=True).stdout); assert out == [0, 1.5, 3.5], out
def speeds():
    """快慢、声音早到晚走、字：页面和后台算得一样；超出原片的自动收住。"""
    m = F.clips(Projects.row); got = F.clean([dict(clip=A2, **{'in': 0, 'out': 2}, speed=.5, early=1), dict(clip=B1, **{'in': 1, 'out': 3}, early=9, late=9, speed='x', texts=[dict(kind='title', text=' 片\n名 ', at=0, len=99), dict(kind='line', text='  ', at=2, len=1)]), dict(clip=C1, **{'in': 0, 'out': 2}, join='dissolve', early=1)], m)
    assert got[0]['speed'] == .5 and 'early' not in got[0] and got[1]['early'] == 1 and got[1]['late'] == 1 and 'speed' not in got[1] and [t['text'] for t in got[1]['texts']] == ['片 名'] and got[1]['texts'][0]['at'] == 1 and 'early' not in got[2], got
    rows, total = film.timeline(got, m, 30); assert [r['from'] for r in rows] == [0, 120, 165] and total == 225 and rows[1]['early'] == 30 and rows[1]['texts'][0]['from'] == 0, rows
    two = film.timeline([dict(clip=A2, **{'in': 0, 'out': 2}, join='cut', texts=[dict(kind='line', text='甲', at=1, len=5)]), dict(clip=B1, **{'in': 0, 'out': 2}, join='cut', texts=[dict(kind='line', text='乙', at=.5, len=1)])], m, 30)[0]; assert two[0]['texts'][0]['frames'] == 45, two      # 两句字幕不叠在一起
    src = (ROOT / 'web/film/app.js').read_text(); part = src[src.index('function laid('):src.index('const total=')]; js = 'const BLEND=.5,SEAM=.1,all=%s,clip=k=>all[k];let cuts=%s;' % (json.dumps({k: dict(seconds=v['seconds']) for k, v in m.items()}), json.dumps(got))
    assert json.loads(subprocess.run(['node', '-e', js + part + 'console.log(JSON.stringify(laid().map(r=>[r.from,r.early])))'], capture_output=True, text=True).stdout) == [[0, 0], [4, 1], [5.5, 0]]
    seam = [dict(clip=A2, **{'in': 0, 'out': 1}, join='cut'), dict(clip=A2, **{'in': 1, 'out': 2}, join='cut'), dict(clip=B1, **{'in': 1, 'out': 2}, join='cut'), dict(clip=C1, **{'in': 0, 'out': m[C1]['seconds']}, join='cut'), dict(clip=A2, **{'in': 0, 'out': 1}, join='cut')]      # 直接切的地方，声音不能断
    rows = film.timeline(seam, m, 30)[0]; assert [r['over'] for r in rows] == [0, 3, 3, 0, 0] and rows[0]['flow'] and rows[1]['flowIn'] and not rows[2]['flowIn'], rows
    js = js.replace('let cuts=', 'let cuts=%s;const old=' % json.dumps(seam)); assert json.loads(subprocess.run(['node', '-e', js + part + 'console.log(JSON.stringify(laid().map(r=>[Math.round(r.over*30),!!r.flow,!!r.flowIn])))'], capture_output=True, text=True).stdout) == [[r['over'], r['flow'], r['flowIn']] for r in rows]
def watched():
    """剪辑有变化，后台就会去整理成果文件夹，不用等别的内容变。"""
    keep = film.read(film.BOOK) or {}; film.write(film.BOOK, keep); old = results.look([]); time.sleep(.02); film.write(film.BOOK, keep); assert results.look([]) != old
def raws():
    """没剪过的要说清楚，不能把按顺序铺好的当成剪好的；动过手、AI 剪过的不算。"""
    row = Projects.row; keep = film.read(film.BOOK); s = F.call('open', dict(project=PID)); assert s['raw'] and s['tags'][0]['rows'][0]['name'] == '剧情短片' and 'keep' in s['looks']
    F.edit(PID, cuts=s['cuts']); assert F.call('open', dict(project=PID))['raw']                                                                      # 旧版存下来的、其实没剪过的
    F.call('save', dict(project=PID, cuts=s['cuts'], finish=dict(look='乱写', bars=1), hand=True)); t = F.call('open', dict(project=PID)); assert not t['raw'] and t['finish'] == dict(look='keep', bars=True); film.write(film.BOOK, keep or {})
def seen():
    """本机听看：硬切认得出，静止的地方、声音起伏也有。"""
    f = T / 'two.mp4'; subprocess.run([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=320x180:d=2:r=24', '-f', 'lavfi', '-i', 'testsrc=s=320x180:d=2:r=24', '-f', 'lavfi', '-i', 'sine=440:d=4', '-filter_complex', '[0][1]concat=n=2:v=1[v]', '-map', '[v]', '-map', '2', '-pix_fmt', 'yuv420p', str(f)], check=True)
    r = film.scan(f, 'two'); assert len(r['shots']) == 1 and abs(r['shots'][0] - 2) < .1 and r['still'] and r['still'][0][0] < .1 and 38 <= len(r['wave']) <= 42 and not r['talk'], r
def plan():
    """剧本、感觉、画面都交给 AI；第一遍只是拼接会被要求重剪；编出来的片段不要；不重复花额度。"""
    write(DATA / '视频/编辑内容.json', {'writerScriptV2:' + VID: json.dumps(dict(script='# 试片\n整份剧本在这里', parts=[dict(scene='s1', text='### 镜01　0—3｜开门'), dict(scene='s2', text='### 镜02　3—7｜坐下'), dict(scene='s3', text='### 镜03　7—10｜离开')]))})
    b = dict(project=PID, wish='快一点', ticket='t1', brief=dict(kind=['story', 'mv'], mood=['warm', '没有的'], how=['title', 'lines', 'bars'], look=['film'], long=['full'])); notes = []; s = F.plan(b, notes.append)
    assert len(s['cuts']) == 4 and s['cuts'][0]['clip'] == C1 and s['cuts'][0]['texts'][0]['kind'] == 'title' and s['cuts'][2]['join'] == 'dissolve' and s['cuts'][2]['speed'] == .7 and s['cuts'][1]['early'] and s['finish'] == dict(look='film', bars=True) and s['brief']['kind'] == ['story'] and s['brief']['mood'] == ['warm'] and not s['raw'], s
    asks = sorted((json.loads(f.read_text()) for f in (T / 'tasks').rglob('*.json') if '"schema"' in f.read_text()), key=lambda r: '【你剪的第一遍】' in json.dumps(r, ensure_ascii=False)); text = [json.dumps(r, ensure_ascii=False) for r in asks]; first = next(t for t in text if '【你剪的第一遍】' not in t and '整份剧本在这里' in t); second = next(t for t in text if '【你剪的第一遍】' in t)
    assert '剧情短片：' in first and '快一点' in first and '加字幕' in first and '【换镜头】' in first and '等于没有剪' in second and '用户要片名' in second, first[:3000]
    assert [n[0] for n in notes if '|' in n][0] == '1' and any(n.startswith('4|') for n in notes)
    n = len(list((T / 'tasks').iterdir())); F.plan(b, say); assert len(list((T / 'tasks').iterdir())) == n                 # 同一次确认不重复花额度
    s = F.plan(dict(b, ticket='t2', wish='', brief={}), say); assert not any(c.get('texts') or c.get('speed') for c in s['cuts']) and s['finish'] == dict(look='keep', bars=False)                  # 没要字、没选质感，就不加
    s = F.plan(dict(b, ticket='t3', make=True), notes.append); assert len(s['takes']) == 1 and s['takes'][0]['finish']['bars'] and any(n.startswith('5|') for n in notes); F.call('drop', dict(project=PID, n=1)); F.edit(PID, takes=[])       # 剪完自己接着合成
def make():
    s = F.render(dict(project=PID, cuts=[dict(clip=A2, **{'in': 0, 'out': 2}, join='cut')]), say); s = F.render(dict(project=PID, cuts=s['cuts']), say); assert [t['n'] for t in s['takes']] == [1, 2]
    sheet = core.read(DATA / '剪辑' / PID / '第1版 剪辑清单.json'); assert sheet['render_runtime'] == 'remotion' and sheet['cuts'][0]['out_seconds'] == 2
    d = results.sync(Projects.row); assert sorted(f.name for f in (Path(d) / '6 剪辑').iterdir()) == ['成片_第1版.mp4', '成片_第2版.mp4']
    F.call('drop', dict(project=PID, n=1)); results.sync(Projects.row); assert [f.name for f in (Path(d) / '6 剪辑').iterdir()] == ['成片_第2版.mp4'] and len(F.call('open', dict(project=PID))['takes']) == 1
    assert F.render(dict(project=PID, cuts=s['cuts']), say)['takes'][-1]['n'] == 3
    bad(lambda: F.render(dict(project=PID, cuts=[]), say), '空的'); bad(lambda: F.render(dict(project=PID, cuts=[dict(clip='没了', **{'in': 0, 'out': 1})]), say), '第 1 个片段'); assert not F.doing
def real():
    """真合成一条：装了剪辑工具才跑。长短、画幅、声音都要对。"""
    if not (kit.find('montage') and kit.find('remotion')): return print('  （这台 Mac 没装剪辑工具，真合成这项跳过）')
    F.fake = False; steps = []
    try: s = F.render(dict(project=PID, cuts=[dict(clip=A2, **{'in': 0, 'out': 1.5}, join='cut'), dict(clip=B1, **{'in': 1, 'out': 2.5}, join='dissolve', early=.5, late=.5, texts=[dict(kind='line', text='字幕', at=1.5, len=1)]), dict(clip=C1, **{'in': 0, 'out': .5}, join='fade', speed=.5)], finish=dict(look='grainy', bars=True)), steps.append)
    finally: F.fake = True
    t = s['takes'][-1]; i = film.probe(F.take(PID, t['n'])); assert abs(i['duration'] - 3.5) < .15 and (i['width'], i['height']) == (854, 480) and i['audio'] and any('%' in x for x in steps), (i, steps)
def films():
    r = grab.look_up(dict(title='Blade Runner', year=1982)); assert r['title'] == 'Blade Runner' and len(r['shots']) == 24 and all('evil' not in s for s in r['shots'])      # 不会认成 2049，外站的图不要
    assert grab.look_up(dict(title='Blade Runner', year=1950)) is None and grab.look_up(dict(title='没有这部', year=2000)) is None and len(grab.spread(list(range(60)), 8)) == 8
def pick():
    C = color.Color(E, True); b = dict(project='c1', projectName='试片', wish='冷蓝夜色', ticket='g1', seen=[]); r = C.grab(b, say)
    assert len(r['list']) == 4 and all(Path(x['image']['path']).is_file() and x['image']['w'] == 960 for x in r['list']) and r['films'] == ['Chungking Express', 'Blade Runner'], r        # 重复的、越界的编号都不算
    n = len(list((T / 'tasks').iterdir())); C.grab(b, say); assert len(list((T / 'tasks').iterdir())) == n                                                    # 中途退出再接着找，不多花额度
    assert C.path(r['list'][0]['image']['id']).is_file() and not list((DATA / '临时').glob('找图-*')); bad(lambda: C.grab(dict(b, wish=' '), say), '想要什么颜色')
    bad(lambda: C.grab(dict(b, ticket='g2', seen=['Chungking Express', 'Blade Runner']), say), '没有收录')
def cutup():
    import prompt_writer as W
    units = [dict(seconds=s) for s in (5, 5, 5, 5, 5, 0)]; got = lambda *f, most=15: [p['at'] for p in W.split_points(dict(segments=[dict(first=x, last=x, reason='因') for x in f]), units, most)]
    assert got(1, 3) == [0, 2] and got(3) == [0, 2] and got(1) == [0, 3] and got(4, 1, 4, 99, 0) == [0, 3] and got(1, most=4) == [0, 1, 2, 3, 4, 5], (got(1), got(1, most=4)); bad(lambda: got(99), '没有分好')
def tools():
    """剪辑工具：没装、装到一半、版本不对，都算没装好。"""
    was = kit.EDIT, kit.STUDIO; kit.EDIT = T / 'edit'; kit.STUDIO = kit.EDIT / 'OpenMontage/remotion-composer'
    try:
        assert not kit.find('montage') and not kit.find('remotion'); (kit.STUDIO / 'node_modules').mkdir(parents=True); (kit.EDIT / 'OpenMontage/AGENT_GUIDE.md').write_text('x'); assert not kit.find('montage')
        (kit.EDIT / 'OpenMontage/.zimu').write_text('旧版'); assert not kit.find('montage'); (kit.EDIT / 'OpenMontage/.zimu').write_text(kit.MONTAGE); assert kit.find('montage') and not kit.find('remotion')
    finally: kit.EDIT, kit.STUDIO = was
def ranges():
    """视频能拖进度条：要哪一截给哪一截。"""
    import socket
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close(); v = socket.socket(); v.bind(('127.0.0.1', 0)); vp = v.getsockname()[1]; v.close()
    p = subprocess.Popen([sys.executable, '-B', str(ROOT / 'server.py'), '--port', str(port)], env=dict(os.environ, ZIMU_VIDEO_DATA=str(DATA / '视频'), ZIMU_VIDEO_PORT=str(vp)), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    def get(r=None):
        try: q = urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:%d/film/clip/%s' % (port, B1), headers={'Range': r} if r else {}), timeout=5); return q.status, q.headers, q.read()
        except urllib.error.HTTPError as e: return e.code, e.headers, b''
    try:
        whole = None
        for _ in range(40):
            try: whole = get(); break
            except OSError: time.sleep(.25)
        assert whole and whole[0] == 200 and whole[1]['Accept-Ranges'] == 'bytes'; size = len(whole[2]); a = get('bytes=100-199'); assert a[0] == 206 and a[2] == whole[2][100:200] and a[1]['Content-Range'] == 'bytes 100-199/%d' % size
        assert get('bytes=-50')[2] == whole[2][-50:] and get('bytes=%d-' % (size - 10))[2] == whole[2][-10:] and get('bytes=%d-' % (size + 5))[0] == 416
    finally: p.terminate(); p.wait(10)
ALL = [('打开就按顺序铺好每段定稿', start), ('改过头的长短、乱写的接法会自动收住', tidy), ('叠化和黑场的时间，页面和后台算得一样', times), ('快慢、声音早到晚走、字，页面和后台算得一样', speeds), ('没剪过的不冒充剪好的', raws), ('成片做好，后台自动放进成果文件夹', watched), ('本机听看：换镜头、静止、声音', seen), ('AI 剪辑：带上剧本和感觉，剪两遍，只拼接会被打回', plan), ('成片一版一版存，进「6 剪辑」，删掉的进废纸篓', make), ('真合成一条，长短画幅声音都对', real),
    ('电影网站：片名年份对得上才要，外站的图不要', films), ('网上找图：断了接着找，不多花额度', pick), ('智能切分：不漏镜头，太长再切一刀', cutup), ('剪辑工具装一半不算装好', tools), ('视频能拖进度条', ranges)]
fails = 0
for name, fn in ALL:
    try: fn(); print('通过', name)
    except Exception as e: fails += 1; print('没过', name, '|', type(e).__name__, str(e)[:500])
print('通过 %d / %d' % (len(ALL) - fails, len(ALL))); SITE.shutdown(); shutil.rmtree(T, ignore_errors=True); sys.stdout.flush(); os._exit(bool(fails))
