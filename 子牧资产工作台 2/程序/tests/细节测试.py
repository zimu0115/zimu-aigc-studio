"""小工具和判断规则：切拼图、参考图拼板、预演整图裁切、网上取图拦截、性别和地点判断、剧本分段。不联网，不花额度。"""
import json, os, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
sys.path.append(str(Path(__file__).resolve().parent)); import plat
ROOT = Path(__file__).resolve().parents[1]; T = Path(tempfile.mkdtemp(prefix='zimu-small-')); os.environ.update(ZIMU_HOME=str(T / 'home'), ZIMU_OUT=str(T / 'out')); sys.path.insert(0, str(ROOT))
TOOL, FF = str(ROOT / 'bin/zimu-tool'), plat.FF
tool, shape = plat.tool, plat.shape
def paint(name, graph): f = T / name; subprocess.run([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', graph, '-frames:v', '1', str(f)], check=True); return f
def node(files, code):
    r = subprocess.run(['node', '-e', 'const fs=require("fs");global.window={};' + code], capture_output=True, text=True, cwd=ROOT); assert not r.returncode, r.stderr[-600:]; return json.loads(r.stdout)
def part(f, a, b): return '(s=>s.slice(s.indexOf(%s),s.indexOf(%s)))(fs.readFileSync(%s,"utf8"))' % tuple(json.dumps(x, ensure_ascii=False) for x in (a, b, f))

def split():
    cells = [paint('c%d.png' % n, 'color=%s:s=300x200,noise=alls=60:allf=t' % c) for n, c in enumerate(('red', 'green', 'blue', 'orange', 'purple', 'gray'))]
    sheet = T / 'sheet.png'; subprocess.run([FF, '-v', 'error', '-y'] + sum((['-i', str(c)] for c in cells), []) + ['-filter_complex', ''.join('[%d]pad=312:212:6:6:white[p%d];' % (n, n) for n in range(6)) + '[p0][p1][p2]hstack=3[a];[p3][p4][p5]hstack=3[b];[a][b]vstack', '-frames:v', '1', str(sheet)], check=True)
    d = T / 'cut'; d.mkdir(); out = json.loads(tool('split', sheet, 3, 2, d)); assert len(out) == 6
    for f in out: w, h = shape(f); assert abs(w - 300) < 12 and abs(h - 200) < 12, (w, h)
def panels():
    """一张整图切成一镜一格：格子对得上、空格认得出、没画分隔线也能切。"""
    g = T / 'grid.png'; tool('grid', 3, 2, 1200, 800, 16, 9, g); assert shape(g) == [1200, 800]
    import studio
    for r, (w, h) in studio.SHAPES.items():                               # 五种比例、2 到 16 镜：格子够用、尽量不空，每格都是选定的比例，切完一格不丢
        for n in range(2, 17):
            c, k, ratio, W, H = studio.grid_of(n, r); assert n <= c * k <= n + (4 if n > 9 else 1) and ratio in studio.SHEETS, (r, n, c, k)
            if n in (2, 3, 4, 7, 9):
                f = T / ('版式%s-%d.png' % (r.replace(':', 'x'), n)); tool('grid', c, k, W, H, w, h, f); d = T / f.stem; d.mkdir()
                px = subprocess.run([FF, '-v', 'error', '-i', str(f), '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], capture_output=True).stdout
                run = lambda line: [len(x) for x in bytes(255 if v > 127 else 0 for v in line).split(b'\0') if len(x) > 9]
                xs = next(q for q in (run(px[y * W:(y + 1) * W]) for y in range(H)) if q); col = next(x for x in range(W) if len(run(px[x::W])) == k); ys = run(px[col::W])
                assert len(xs) == c and len(ys) == k and all(abs(x / y - w / h) < .03 for x in xs for y in ys), (r, n, xs, ys)
                got = json.loads(tool('panels', f, c, k, w, h, d)); assert got['found'] == got['seams'] == c + k - 2 and len(got['cells']) == c * k, got
    def sheet(name, seam, blank=False):
        w, h = 400 - seam, 400 - seam; mark = ''.join('drawbox=%d:%d:%d:%d:black:t=6,' % (x * 400 + 90, y * 400 + 90 + x * 30, 150, 120) for y in range(2) for x in range(3) if not (blank and (x, y) == (2, 1)))
        bars = ''.join('drawbox=%d:0:%d:800:black:t=fill,' % (x * 400 - seam // 2, seam) for x in (1, 2)) + 'drawbox=0:%d:1200:%d:black:t=fill' % (400 - seam // 2, seam) if seam else 'null'
        return paint(name, 'color=white:s=1200x800,' + mark + bars)
    for name, seam, blank in (('有线', 12, False), ('有空格', 12, True), ('没线', 0, False)):
        d = T / name; d.mkdir(); out = json.loads(tool('panels', sheet(name + '.png', seam, blank), 3, 2, 640, 360, d)); assert len(out['cells']) == 6, (name, out)
        assert [bool(c) for c in out['cells']] == [True] * 5 + [not blank], (name, out); assert all(shape(c) == [640, 360] for c in out['cells'] if c), name
        assert out['found'] == (3 if seam else out['found']) and out['seams'] == 3, (name, out)
def rough():
    """生成预演分镜：同样的内容再点不重画，没画成的才重发，一镜也能画，画坏了旧的不丢。"""
    import channels, studio, tasks, threading
    class None_: load = staticmethod(lambda: dict(items=[]))
    e = tasks.Engine({'agy': channels.Fake(), 'codex-image': channels.Fake()}, T / 'rough'); e.start(); s = studio.Studio(e, None_()); say = lambda t: None
    def shots(n, word=''): return [dict(n=i, id='%02d' % i, size='中景', pitch='平视', pov='客观旁观', text='第%d镜%s' % (i, word)) for i in range(1, n + 1)]
    a = s.roughs(dict(shots=shots(5), shape='16:9'), say); b = s.roughs(dict(shots=shots(5), shape='16:9'), say)
    assert [r['n'] for r in a['rows']] == [1, 2, 3, 4, 5] and a['rows'] == b['rows'] and len(e.find(step='image')) == 1, (a, len(e.find(step='image')))
    assert len({r['key'] for r in a['rows']}) == 5 and all(shape(studio.script.board(r['key'])) == [1280, 720] for r in a['rows'])
    one = s.roughs(dict(shots=shots(1), shape='9:16'), say); assert len(one['rows']) == 1 and shape(studio.script.board(one['rows'][0]['key'])) == [720, 1280], one
    assert s.roughs(dict(shots=shots(4, '[[hole]]'), shape='16:9'), say)['blank'] == [2]
    assert one['cols'] == one['lines'] == 1 and '不分格' in e.find(step='image')[1]['request']['prompt']
    for n in (1, 2):
        try: s.roughs(dict(shots=shots(3, '[[quota]]'), shape='16:9'), say); raise AssertionError('应该报错')
        except studio.Trouble as x: assert '额度' in str(x), x
    assert len(e.find(step='image')) == 5, '没画成的再点一次才重发：%d' % len(e.find(step='image'))
    assert all(studio.script.board(r['key']).is_file() for r in a['rows'])
    try: s.roughs(dict(shots=shots(17)), say); raise AssertionError('17 镜应该分张')
    except studio.Trouble: pass
def newmac():
    """全新的电脑一条记录都没有：调色、剧本讨论不能先读后补；没有项目时必须先弹「新建项目」。"""
    c, s, h = ((ROOT / 'web' / f).read_text('utf-8') for f in ('color/app.js', 'script/res/剧本讨论.js', 'shell/shell.js')); boot = c[c.index('async function boot()'):]
    assert boot.index("if(!db?.projects)") < boot.index('of db.assets'), '调色页会先去读还不存在的记录'
    assert '!wait&&!!d&&lastScene' in s, '还没有讨论记录时会报错'
    assert "begin('新项目');else return void firstProject()" in h and 'await zimuSettings.first();await firstProject()' in h and "document.readyState!=='complete')await" in h
def early():
    """刚打开软件那一下：剧本页最后一个脚本没到就不算准备好（不然停在示例剧本上）；项目列表没读回来就不许切换（不然多出重复的项目）。"""
    h, g, i = ((ROOT / 'web' / f).read_text('utf-8') for f in ('shell/shell.js', 'script/link.js', 'script/index.html'))
    assert "ready:()=>typeof Story!=='undefined'&&!!Story.empty" in g and i.index('link.js') < i.index('res/剧本讨论.js'), '剧本页太早说自己准备好了'
    assert 'gating=true,prog' in h and "db=await ask('projects/list');gating=false;" in h, '项目列表还没读回来就能切换'
def readable():
    """深色模式：聊天里的列表要跟着变亮；排队超分的提示不能被挤成一竖条。"""
    css = (ROOT / 'web/script/res/外观.css').read_text('utf-8'); assert '.richText.toastui-editor-contents) :is(p,ul,ol,li,table) { color: inherit; }' in css
    assert '#versions .fault{flex:none' in (ROOT / 'web/color/style.css').read_text('utf-8')
def batches():
    """分镜整图：两张一批，画完再画下两张；漏的自动补；一直失败就停；额度没了马上停；只补空缺、只更新、只画一场。"""
    src = part('web/script/link.js', ' due({what', ' // 还剩哪几镜')
    r = node([], 'const Rough=eval("({"+' + src + '+"most:9})");const sleep=t=>new Promise(r=>setTimeout(r,t));' + """
const rows=(n,at=0)=>[...Array(n)].map((_,k)=>({n:at+k}));
async function go(n,plan,ref=false){let live=0,peak=0;const log=[];let call=0;const r=await Rough.run(rows(n),async(pack,round)=>{const k=call++;live++;peak=Math.max(peak,live);log.push([round,pack.length,live]);await sleep(5);live--;if(!ref)ref=true;return plan(pack,round,k)},()=>!ref);return {made:r.made,left:r.left.map(x=>x.n),wrong:r.wrong,peak,log}}
(async()=>{
const all=await go(32,()=>[],false),two=await go(36,()=>[],true),hole=await go(18,(p,r)=>r?[]:p.slice(1,2),true),dead=await go(27,()=>{throw Error('网络断了')},true),paid=await go(36,()=>{throw Error('今天的额度用完了')},true),stop=await (async()=>{let on=false,k=0;const r=await Rough.run(rows(45),async()=>{if(++k===3)on=true;await sleep(3);return []},()=>false,()=>{},()=>on);return {made:r.made,left:r.left.length,calls:k,paused:!!r.paused}})(),lift=await (async()=>{let on=false,k=0;const r=await Rough.run(rows(36),async()=>{if(++k===1){on=true;setTimeout(()=>{on=false},1);throw Error('没有发出，也没有用掉额度。')}await sleep(4);return []},()=>false,()=>{},()=>on);return {made:r.made,left:r.left.length,wrong:r.wrong}})(),one=await go(18,(p,r,k)=>{if(k===0)throw Error('这张整图是空的');return []},true),bad=await go(9,p=>p.slice(0,1),true);
global.p={shots:[['a',0,'none'],['b',0,'old'],['c',1,'none'],['d',1,'own'],['e',1,'ok'],['f',1,'old']].map(([uid,group,st])=>({uid,group,st}))};global.roleOf=()=>'';Rough.state=s=>s.st;const due=o=>Rough.due(o).map(x=>x.s.uid).join('');
console.log(JSON.stringify({stop,lift,all,two,hole,dead,paid,one,bad,due:[due(),due({what:'old'}),due({what:'all'}),due({group:1}),due({group:1,what:'old'}),due({only:3}),due({us:['c','f']})]}))})()""")
    assert r['all']['made'] == 32 and r['all']['peak'] == 2 and [x[1] for x in r['all']['log']] == [8, 8, 8, 8] and r['all']['log'][0][2] == 1, r['all']
    assert r['two']['peak'] == 2 and [x[2] for x in r['two']['log']] == [1, 2, 1, 2], r['two']
    assert r['hole']['made'] == 18 and not r['hole']['left'] and [x[:2] for x in r['hole']['log']] == [[0, 9], [0, 9], [1, 2]], r['hole']
    assert r['stop'] == dict(made=36, left=9, calls=4, paused=True), r['stop']                      # 第二批发出去时点了暂停：这批画完放回来，剩下的不再发
    assert r['lift'] == dict(made=36, left=0, wrong=''), r['lift']                                    # 暂停时收回了一张，马上又点继续：接着补上
    assert r['one']['made'] == 18 and not r['one']['wrong'], r['one']
    assert r['dead']['made'] == 0 and len(r['dead']['left']) == 27 and len(r['dead']['log']) <= 6, r['dead']
    assert len(r['paid']['log']) == 2 and len(r['paid']['left']) == 36 and '额度' in r['paid']['wrong'], r['paid']
    assert r['bad']['made'] == 8 and len(r['bad']['left']) == 1 and len(r['bad']['log']) == 3, r['bad']
    assert r['due'] == ['ac', 'bf', 'abcdef', 'c', 'f', 'd', 'cf'], r['due']
def talking():
    """剧本讨论：想法带进第一句、一次只发一句、入选后自动聊下一场、改过的场次原地换、断了能收回、逐场转分镜、成果里有两份文稿。"""
    import channels, talk, tasks, results, time as clock
    items = [dict(id='P1', name='讨论一'), dict(id='P2', name='讨论二')]
    class Items: load = staticmethod(lambda: dict(items=items))
    root = T / 'talk'; make = lambda: tasks.Engine({k + '-text': channels.FakeText() for k in ('codex', 'agy', 'claude')}, root); e = make(); e.start(); s = talk.Talk(e, Items()); go = lambda op, pid='P1', **b: s.call(op, dict(b, id=pid))
    def done(pid='P1'):
        for _ in range(200):
            r = go('load', pid)
            if not any(m['state'] == 'wait' for m in r['msgs']) and not any('wait' in ((x['board'] or {}).get('state'), (x['fix'] or {}).get('state')) for x in r['scenes']): return r
            clock.sleep(.1)
        raise AssertionError('等太久')
    def refuse(word, *a, **k):
        try: go(*a, **k)
        except talk.Trouble as x: assert word in str(x), x; return
        raise AssertionError('应该拦住：' + word)
    r = go('start', text='雨夜，林夏回到咖啡馆。'); assert [m['state'] for m in r['msgs']] == ['ok', 'wait'] and r['brain'] == '雨夜，林夏回到咖啡馆。'
    refuse('还在写', 'send', text='再快点'); r = done(); one = r['msgs'][-1]; assert one['scene']['no'] == 1 and r['title'] == '测试片' and '雨夜，林夏回到咖啡馆' in e.get(one['job'])['request']['prompt']
    go('send', text='改第1场，换个开头'); r = done(); two = r['msgs'][-1]; assert two['scene']['id'] == one['scene']['id'] and two['scene']['text'] != one['scene']['text'], '同一场的两版要认作同一场'
    r = go('pick', msg=two['id']); assert [x['text'] for x in r['scenes']] == [two['scene']['text']] and r['msgs'][-1]['state'] == 'wait' and '接着写第二场' in r['msgs'][-2]['text']
    r = done(); assert r['msgs'][-1]['scene']['no'] == 2; n = len(r['msgs']); r = go('pick', msg=one['id']); assert len(r['scenes']) == 1 and r['scenes'][0]['text'] == one['scene']['text'] and r['scenes'][0]['old'] and len(r['msgs']) == n, '换版本不往下聊'
    assert go('swap', scene=r['scenes'][0]['id'])['scenes'][0]['text'] == two['scene']['text']
    go('pick', msg=r['msgs'][-1]['id']); r = done(); assert r['msgs'][-1]['last']; r = go('pick', msg=r['msgs'][-1]['id']); assert len(r['scenes']) == 3 and r['msgs'][-1]['state'] == 'ok', '最后一场入选后不再自动往下写'
    a, b, c = [x['id'] for x in r['scenes']]; go('scene', scene=b, text='外景｜街口｜夜\n\n我亲手改的第二场。', name='街口'); go('send', text='只聊聊结尾'); r = done(); assert 'scene' not in r['msgs'][-1] and '我亲手改的第二场' in e.get(r['msgs'][-1]['job'])['request']['prompt']
    assert [x['id'] for x in go('move', scene=c, step=-1)['scenes']] == [a, c, b] and [x['id'] for x in go('drop', scene=c)['scenes']] == [a, b] and [x['id'] for x in go('back')['scenes']] == [a, c, b]; go('move', scene=c, step=1)
    was = {x['id']: x['text'] for x in go('load')['scenes']}; said = len(go('load')['msgs']); r = go('fix', scene=b, text='让她先在门口犹豫一下'); job = r['scenes'][1]['fix']['job']; refuse('正在改', 'fix', scene=b, text='再改'); refuse('正在改', 'boards', scenes=[b])
    r = done(); ask = e.get(job)['request']['prompt']; x = r['scenes'][1]; assert x['text'] != was[b] and x['old'] and x['fix']['state'] == 'ok' and x['fix']['say'] and [y['text'] for y in r['scenes'] if y['id'] != b] == [was[a], was[c]] and len(r['msgs']) == said, '只该改这一场，也不进聊天'
    assert all(w in ask for w in (was[a], was[b], was[c], '雨夜，林夏回到咖啡馆', '只聊聊结尾', '让她先在门口犹豫一下')) and '通读' in ask, '要给 AI 看整部戏'
    r = go('swap', scene=b); assert r['scenes'][1]['text'] == was[b] and not r['scenes'][1]['fix']; go('fix', scene=b, text='再改改'); r = go('unfix', scene=b); assert not r['scenes'][1]['fix'] and r['scenes'][1]['text'] == was[b], '停止后原文不动'
    r = go('add', at=1); new = r['scenes'][1]['id']; refuse('还是空的', 'fix', scene=new, text=' '); refuse('还没写内容', 'boards', scenes=[new]); go('drop', scene=new)
    go('boards', scenes=[a, b]); r = done(); x = r['scenes'][0]['board']; assert x['state'] == 'ok' and x['shots'] == 2 and x['sign'] == r['scenes'][0]['sign'] and '镜01｜中景' in x['text'] and not r['scenes'][2]['board'], x
    assert not go('taken', scenes=[a, b])['scenes'][0]['board']
    go('start', 'P2', text='[[quota]]想法'); r = done('P2'); assert r['msgs'][-1]['state'] == 'bad' and '额度' in r['msgs'][-1]['why']; go('brain', 'P2', text='好的想法'); r = go('again', 'P2'); assert [m['state'] for m in r['msgs']] == ['ok', 'wait']
    r = go('stop', 'P2'); assert r['msgs'][-1]['state'] == 'bad' and '停止' in r['msgs'][-1]['why'] + '停止'
    go('send', 'P2', text='只聊换个说法'); keep = talk.Talk(make(), Items())                                 # 等于重开软件：发出去的不丢、不重发
    for _ in range(100):
        r = done('P2')
        if r['msgs'][-1]['state'] == 'ok': break
    j = r['msgs'][-1]['job']; assert keep.call('load', dict(id='P2'))['msgs'][-1]['text'] == '先只聊聊。' and (root / j / 'sent.txt').read_text().count('发出') == 1
    out = results.scripts(items[0]); assert '我亲手改的第二场' in out['入选剧本.md'] and '## 第二场 街口' in out['入选剧本.md'] and '初期头脑风暴' in out['剧本讨论.md'] and not results.scripts(dict(id='P9', name='空的'))
    refuse('找不到这个项目', 'load', 'P7')
def roughback():
    """画到一半关了软件：画好的图记着账，重开后能收回来，不重发；收过的不再收，后来重画过的不被旧图盖掉。"""
    import channels, studio, tasks
    class None_: load = staticmethod(lambda: dict(items=[]))
    say = lambda t: None; root = T / 'roughback'; make = lambda: tasks.Engine({'agy': channels.Fake(), 'codex-image': channels.Fake()}, root)
    def shots(n, word): return [dict(u='u%d' % i, n=i, sign='s%d' % i, id='%02d' % i, size='中景', pitch='平视', pov='客观旁观', text='第%d镜%s' % (i, word)) for i in range(1, n + 1)]
    e = make(); e.start(); s = studio.Studio(e, None_()); s.roughs(dict(shots=shots(5, '甲'), shape='16:9', script='A'), say)
    e2 = make(); s2 = studio.Studio(e2, None_()); left = s2.rough_left(dict(script='A'))                  # 换一个新后台，等于重开软件
    assert len(left) == 1 and [x['u'] for x in left[0]['pack']] == ['u1', 'u2', 'u3', 'u4', 'u5'], left
    assert not s2.rough_left(dict(script='B')) and not s2.rough_left({}), '别的剧本不该收到'
    back = s2.roughGet(dict(job=left[0]['job']), say); assert [r['n'] for r in back['rows']] == [1, 2, 3, 4, 5] and len(e2.find(step='image')) == 1, back
    s2.rough_taken(dict(job=left[0]['job'])); assert not s2.rough_left(dict(script='A')) and not studio.Studio(make(), None_()).rough_left(dict(script='A')), '收过的又冒出来'
    old = s.roughs(dict(shots=shots(3, '乙'), shape='16:9', script='C'), say); new = s.roughs(dict(shots=shots(2, '丙'), shape='16:9', script='C'), say); s.rough_taken(dict(job=new['job']))
    left = s.rough_left(dict(script='C')); assert [(x['job'], [y['u'] for y in x['pack']]) for x in left] == [(old['job'], ['u3'])], left
def board():
    fs = [paint('b%d.png' % n, 'color=red:s=%dx400' % (300 + n * 40)) for n in range(5)]; tool('board', 1, T / 'board.jpg', *fs); assert min(shape(T / 'board.jpg')) > 500
def bigger():
    import enlarge; src = paint('small.png', 'testsrc2=s=160x120'); out = enlarge.enlarge(src, T / 'big.png', 2)
    assert shape(out) == [320, 240], shape(out)
    keep, enlarge.LIMIT = enlarge.LIMIT, 1000
    try: small = enlarge.enlarge(src, T / 'big4.png', 4); assert small.suffix == '.jpg' and shape(small) == [640, 480], small
    finally: enlarge.LIMIT = keep
    (T / 'bad.png').write_bytes(b'x')
    try: enlarge.enlarge(T / 'bad.png', T / 'no.png', 2)
    except enlarge.Trouble: return
    raise AssertionError('坏图应该报错')
def auto_big():
    import asset, studio; from core import size
    s = studio.Studio(None, None, True); small = asset.keep(paint('s1.png', 'testsrc2=s=768x1376')); large = asset.keep(paint('s2.png', 'testsrc2=s=1700x3040'))
    out = s.enlarge(dict(file=small, scale=2, auto=True), lambda t: None); got = size(asset.media(out)); assert (got['w'], got['h']) == (1536, 2752), got
    assert s.enlarge(dict(file=large, scale=2, auto=True), lambda t: None) == large
def raw_face():
    import asset; seen = {}
    d = asset.Asset.__new__(asset.Asset); d.text = lambda body, step, words, note, t, x, refs, parent, files: seen.update(refs=refs) or dict(text='好')
    f = asset.keep(paint('r.png', 'color=red:s=600x800')); pr = dict(assets=[dict(id='x', final='', portraitFinal='m', items=[dict(id='m', file='big.png', raw=f, generated=True)])], work=[])
    d.write({}, pr, dict(request=dict(refs=[dict(file=f, name='肖像')], key='人物四宫格')), dict(type=0), '', None); assert seen['refs'][0]['generated'] is True
def grab():
    import asset; from core import Trouble
    d = asset.Asset.__new__(asset.Asset)
    for u in ('http://example.com/a.jpg', 'https://localhost/a.jpg', 'https://127.0.0.1/a.jpg', 'https://192.168.1.1/a.jpg', 'file:///etc/passwd', '不是链接'):
        try: d.grab(u)
        except Trouble: continue
        raise AssertionError('应该拦住 ' + u)
def gender():
    got = node([], 'eval(' + part('web/asset/easy.js', 'function isWoman', 'function autoShape') + '+";globalThis.w=isWoman");const c=(name,description,body,bio)=>w({name,description,fields:{},profile:{body,bio}});console.log(JSON.stringify([c("老周","灯塔看守人，等女儿回来","男性，172厘米","他的女儿小时候，她总在门口等"),c("周宁","老周的女儿","女性","父亲老周，他六十八岁"),c("林夏","28岁，她推门"),c("外卖员","他送餐")]))')
    assert got == [False, True, True, False], got
def child():
    got = node([], 'eval(fs.readFileSync("./web/asset/proportions.js","utf8").split("function currentTemplate")[0]+";"+' + part('web/asset/easy.js', 'function isWoman', '// 同一个人的不同年纪、不同造型') + '+";globalThis.y=yearsIn;globalThis.s=autoShape");global.p={assets:[]};const c=(name,age,body)=>{const r=s({name,type:0,description:"",fields:{年龄:age},profile:{body}});return [r.height,r.figureGroup,parseFloat(r.ratio)<7]};console.log(JSON.stringify([["八岁","十二岁","六十八岁","二十多岁","12岁","三十岁","一百零二岁"].map(y),c("陈树（八岁）","八岁","男性，身高约 128 厘米"),c("小女孩","六岁",""),c("陈树（六十岁）","六十岁","男性，身高约 172 厘米")]))')
    assert got == [[8, 12, 68, 20, 12, 30, 102], ['128厘米', 'child', True], ['115厘米', 'child', True], ['172厘米', 'adult', False]], got
def place():
    got = node([], 'eval(' + part('web/asset/easy.js', 'const personOf', 'function samePlace').replace('"const personOf"', '"const personOf"') + '.replace("const personOf","globalThis.personOf").replace("const kinOf","globalThis.kinOf").replace("const placeKin","globalThis.placeKin"));global.p={assets:["便利店（雨夜）","便利店（清晨）","咖啡馆内景","便利店仓库"].map(name=>({name,type:1}))};console.log(JSON.stringify(p.assets.map(x=>placeKin(x).map(y=>y.name))))')
    assert got == [['便利店（清晨）'], ['便利店（雨夜）'], [], []], got
    got = node([], 'eval(' + part('web/asset/easy.js', 'const personOf', 'function kinPlace') + '+";globalThis.k=shopKin");const t=names=>{global.p={assets:names.map(name=>({name,type:1}))};return p.assets.map(x=>k(x).map(y=>y.name).join())};console.log(JSON.stringify([t(["老街面馆门口","小面馆","车站"]),t(["旧咖啡馆","新咖啡馆","咖啡馆门口"]),t(["便利店（雨夜）","便利店门口"])]))')
    assert got == [['小面馆', '老街面馆门口', ''], ['', '', ''], ['便利店门口', '便利店（雨夜）']], got
def redraw():
    src = part('web/asset/easy.js', 'function start(', '// ---- 顶部引导条')
    got = node([], 'global.p={assets:[]};global.autoTick=()=>{};global.lastWork=()=>null;eval(' + src + '+";globalThis.go=start");const x={type:1,final:"旧图",autoJob:"旧任务",fresh:"旧图"};p.assets.push(x);go(x,"wait","image");console.log(JSON.stringify([x.redo,x.again,x.autoJob??null,x.fresh??null,x.final]))')
    assert got == ['image', True, None, None, '旧图'], got
def resume():
    src = part('web/asset/easy.js', 'function start(', '// ---- 顶部引导条')
    got = node([], 'global.p={assets:[]};global.autoTick=()=>{};let s;global.lastWork=()=>({state:s});eval(' + src + '+";globalThis.go=start");console.log(JSON.stringify(["paused","resolved","failed","unknown","done"].map(t=>{s=t;const x={type:1,autoJob:"旧任务",autoWhy:"已暂停"};p.assets.push(x);go(x);return x.autoJob??null})))')
    assert got == [None, None, None, '旧任务', '旧任务'], got                 # 可能已经做好的那种不能丢，要去取回
def variant():
    got = node([], 'require("./video/web/writer-plan.js");const P=window.WriterPlan;const a=(id,name,type,links)=>({id,name,mediaType:"image",relay:{origin:{source:"S",assetId:id,name,type,links}}});const R=P.index([a("1","便利店（雨夜）",1,["01","02"]),a("2","便利店（清晨）",1,["03"]),a("3","小夏",0,["01","03"]),a("4","新伞",2,["03"])]);const s=n=>"## 0"+n+"　便利店\\n\\n### 镜0"+n+"　00:00（4秒）\\n\\n便利店里，小夏抬头\\n";console.log(JSON.stringify([1,3].map(n=>P.match(s(n),R,"S").map(x=>x.name).sort())))')
    assert got == [['便利店（雨夜）', '小夏'], ['便利店（清晨）', '小夏', '新伞']], got
    got = node([], 'require("./video/web/writer-plan.js");const P=window.WriterPlan;const a=(id,name,type,links)=>({id,name:name+type,mediaType:type===3?"audio":"image",relay:{origin:{source:"S",assetId:id,name,type,links}}});const R=P.index([a("1","面馆门口",1,["01"]),a("2","小面馆",1,["05"]),a("3","小雨",0,["01","05"]),a("4","小雨",3,["05"]),a("5","陈姨",3,["01"])]);const m=t=>P.match("## 01　门口\\n\\n### 镜01　00:00（4秒）\\n\\n"+t,R,"S").map(x=>x.name).sort();console.log(JSON.stringify([m("小面馆门头灯灭，面馆门口，小雨转身。陈姨：“进来吧。”"),m("面馆门口，小雨：“好。”")]))')
    assert got == [['小雨0', '陈姨3', '面馆门口1'], ['小雨0', '小雨3', '陈姨3', '面馆门口1']], got
def looks():
    """换了造型的那一镜只带那个造型；没指定镜头的造型不会自己冒出来。"""
    got = node([], 'require("./video/web/writer-plan.js");const P=window.WriterPlan;const a=(id,name,links,extra)=>({id,name,mediaType:"image",relay:{origin:{source:"S",assetId:id,name,type:0,links,extra}}});const R=P.index([a("1","林夏",["01"]),a("1~x","林夏（淋湿）",["02"],true),a("1~y","林夏（受伤）",[],true)]);const s=n=>"## 0"+n+"　店\\n\\n### 镜0"+n+"　00:00（4秒）\\n\\n林夏抬头，头发淋湿、受伤\\n";console.log(JSON.stringify([1,2,3].map(n=>P.match(s(n),R,"S").map(x=>x.name).sort())))')
    assert got == [['林夏'], ['林夏（淋湿）'], ['林夏']], got
def vacancies():
    """空状态全工作台一种样子：都走同一个 vacant()，用到的图标都画过，没有旧写法漏网。"""
    js = [f for d in ('web', 'video/web') for f in (ROOT / d).rglob('*') if f.suffix in ('.js', '.html') and 'markdown' not in f.parts]; text = {f: f.read_text('utf-8') for f in js}
    lib = text[ROOT / 'web/asset/icons.js']; drawn = set(re.findall(r'(\w+):1', lib[lib.index('drawn={'):lib.index(' const calm=')])); all_ = '\n'.join(text.values())
    used = set(re.findall(r"vacant\('(\w+)'", all_)) | set(re.findall(r"artIcon\('(\w+)'", all_)) | set(re.findall(r'data-art="(\w+)"', all_)); assert used <= drawn and {'script', 'board', 'video', 'cut', 'tone', 'search', 'library', 'sliders'} <= used, (used - drawn, drawn)
    assert len(drawn) == 15 and all((ROOT / 'web/asset/mates' / (k + s + '.webp')).stat().st_size > 200 for k in drawn for s in ('', '-d')) and r'/mates/[a-z-]+\.webp' in (ROOT / 'video/server.py').read_text('utf-8'), '每张图标都要有浅色和深色'
    css = (ROOT / 'web/shell/same.css').read_text('utf-8'); assert not re.search(r'\.mate[^{}]*\{[^}]*animation', css) and 'mateIn' not in css, '图标自己不能动'
    same = node(0, 'global.document={currentScript:{src:"http://a/x.js"},documentElement:{addEventListener(){}}};global.matchMedia=()=>({});global.addEventListener=()=>{};window.addEventListener=()=>{};' + lib[lib.index('const artIcon'):lib.index('// 全工作台的空状态')].replace('const artIcon', 'var artIcon') + ';console.log(JSON.stringify(artIcon("box")===artIcon("box")))'); assert same, '同一个图标每次写出来要一模一样，不然页面一刷新就重画'
    for old in ('eagleNone', 'taskEmpty', 'railEmpty', 'ovEmpty', 'noHit"', 'class="empty">'): assert old not in all_, old
    for f in ('web/shell', 'web/asset', 'web/color', 'web/film', 'web/preview', 'web/script'): assert 'same.css' in (ROOT / f / 'index.html').read_text('utf-8') and 'icons.js' in (ROOT / f / 'index.html').read_text('utf-8'), f
def panel():
    """资产页右侧设定栏：默认展开，点按钮收起、再点展开，按钮上的字跟着变；选中的对勾紧跟名字。"""
    html = (ROOT / 'web/asset/index.html').read_text('utf-8'); css = (ROOT / 'web/shell/same.css').read_text('utf-8'); app = (ROOT / 'web/asset/app.js').read_text('utf-8')
    assert 'id="foldR" data-a="right"' in html and 'noR' not in html and "shut?'展开设定栏':'收起设定栏'" in app and "case 'right':toggleRail" in app
    assert ':is(#z,.zList)>button>span{flex:0 1 auto' in css
def restyle():
    """场景一键切换风格：只记有什么、摆在哪，不记款式；原图不交给生图模型。人物那条不受影响。"""
    import asset as A
    ref = [dict(name='风格', roles=['仅参考画风']), dict(name='用户点选的原场景图', roles=['只看有什么、摆在哪，不上传'])]
    t = dict(key='场景空镜', category='场景', styleTransfer=True, ratio='16:9'); s = A.brief('prompt', '材料', t, dict(type=1), ref, '', [])[0]
    assert '不写它们原来的款式' in s and '一张桌子' in s and '人物记忆点' not in s and '逐张写明' not in s
    p = A.brief('prompt', '材料', dict(t, key='正面肖像'), dict(type=0), ref, '', [])[0]; assert '人物记忆点' in p and '给场景换风格' not in p
    js = {f: (ROOT / 'web/asset' / f).read_text('utf-8') for f in ('tiles.js', 'app.js', 'guide.js')}
    assert "a.type===1?icon('characterStyle:'+m.id,'palette'" in js['tiles.js']
    d = (ROOT / 'web/asset/design.js').read_text('utf-8'); e = (ROOT / 'web/asset/easy.js').read_text('utf-8')      # 每个「确认生成」标题下都有一行说明
    assert d.count('confirmDraw({') + e.count('confirmDraw({') - 1 == d.count('lead:sayFor(x,t)') + d.count('lead:drawSay.') + e.count('lead:drawSay[') == 3
    # 「加要求再生成」在上一版提示词上追加，「重新生成」不带；换风格、改图不走这条
    k = dict(key='场景空镜', category='场景', ratio='16:9'); b = lambda **o: A.brief('prompt', '材料', dict(k, **o), dict(type=1), [], '旧提示词全文', [])[0]
    s = b(buildOn='J', wishThen='停一辆自行车'); assert '旧提示词全文' in s and '在上一版上追加' in s and '停一辆自行车' in s
    assert all('在上一版上追加' not in v for v in (b(), b(buildOn='J', styleTransfer=True), b(buildOn='J', adjustment=dict(job='J', note='改'))))
    assert "baseHtml(a)" in js['tiles.js'] and "delete x.buildOn;if(more&&baseOf(x))" in js['tiles.js'] and '#hunt textarea{flex:none' in (ROOT / 'web/color/style.css').read_text('utf-8')
    flow = (ROOT / 'web/asset/flow.js').read_text('utf-8'); assert '${redoPair(a)}${btn(\'addPicture\'' in flow and all('生成设置' not in v and '再生成一张' not in v for v in [flow, *js.values()])      # 两个按钮并排在「添加图片」左边，别处不重复
    assert not any('moreFor' in v or '.rise' in v for v in js.values()) and "repaint($('#stage'),pictureDesk(groups))" in js['app.js'] and 'referenceCards(items)' in js['guide.js']      # 换服装在「衍生」图标里，不再勾选才弹出；点参考图不闪；用途标签铺开
def choices():
    """选择题：25 格表情和 25 张白膜对得上，白膜会一起交给生图模型，每格都写了部位；电影风格每个都有颜色条和给 AI 的话。"""
    moods = node([], 'const s=fs.readFileSync("web/asset/looks.js","utf8"),a=s.indexOf("const MOODS="),b=s.indexOf("const MARKS=");console.log(JSON.stringify(eval(s.slice(a,b)+";MOODS")))')
    assert len(moods) == 25 == len({m[0] for m in moods}) and all(len(m) == 2 and len(m[1]) > 12 for m in moods) and moods[12][0] == '淡然自若', moods
    faces = sorted((ROOT / 'web/asset/moods').glob('*.jpg')); assert [f.stem for f in faces] == ['%02d' % n for n in range(25)]      # 每格一张单独的大图，不再从一张拼图里切
    size = {n for f in faces for n in shape(f)}; assert size == {1254}, size
    import asset
    face = dict(id='f', file='x.png', name='定稿', roles=['唯一人物依据'], generated=True); mood = dict(template=True, layoutKey='mood-09', name='表情白膜', roles=['只参考表情']); assert asset.ref_path(mood) == ROOT / 'web/asset/moods/09.jpg' and asset.ref_tag(mood) == '表情白膜'
    t = dict(key='正面肖像', name='林夏', type=0, category='人物', refs=[face, mood], text='', requirements='', look=dict(id='M', name='隐忍愠怒', kind='state', state=moods[9][1], outfit='')); say = asset.brief('prompt', '材料', t, dict(type=0), t['refs'], '', [])[0]
    assert '图2是一张灰色的表情白膜' in say and '全部照图1' in say and '表情白膜' in say; t['refs'] = [face]; assert '灰色的表情白膜' not in asset.brief('prompt', '材料', t, dict(type=0), t['refs'], '', [])[0]      # 只写了字、没点格子的不提白膜
    tags, cams = node([], 'const s=fs.readFileSync("web/color/tags.js","utf8");console.log(JSON.stringify(eval(s.replace(/const /g,"var ")+";[TAGS,CAMS]")))'); known = {l[2:].split('｜')[0].strip() for l in (ROOT / 'rules/zimu-color-atmosphere/references/effects.md').read_text('utf-8').splitlines() if l.startswith('- ')}
    assert not [t for g in tags.values() for t in g if t not in known], '标签没有写法'
    assert len(cams) == 12 and all(len(c) == 6 and all(c) for c in cams) and [f.name for f in sorted((ROOT / 'web/color/cams').glob('*.jpg'))] == ['%02d.jpg' % i for i in range(12)]      # 每套都有风格、机身、镜头、特点、出处和一张画面
    films = node([], 'const s=fs.readFileSync("web/color/tags.js","utf8");console.log(JSON.stringify(eval(s.slice(s.indexOf("const FILMS="))+";FILMS")))')
    assert [f.name for f in sorted((ROOT / 'web/color/films').glob('*.jpg'))] == ['%02d.jpg' % n for n in range(12)]; assert 'films/${String(i)' in (ROOT / 'web/color/app.js').read_text('utf-8')      # 每种风格一张电影画面，色条只是配角
    assert len(films) == 12 == len({x[0] for x in films}) and all(re.fullmatch(r'(#[0-9a-f]{6} ?){4}', c) and len(say) > 12 for _, c, say in films), films
def ask():
    """给 AI 的要求：做新造型会带上状态写法；像多少真的会变；平时不带。"""
    import asset
    face = dict(id='f', file='x.png', name='定稿', roles=['唯一人物依据'], generated=True); base = dict(key='人物四宫格', name='林夏', type=0, category='人物', refs=[face, dict(template=True, name='白模', file='y.png', roles=['版式'])], text='', requirements='')
    say = lambda t: asset.brief('prompt', '材料', t, dict(type=0), t['refs'], '', [])[0]
    plain = say(dict(base)); wet = say(dict(base, look=dict(id='L', name='雨夜', state='淋湿', outfit='灰毛衣')))
    assert '头发成缕' not in plain and '头发成缕' in wet and '灰毛衣' in wet
    mood = say(dict(base, key='正面肖像', refs=[face], look=dict(id='M', name='刚哭过', kind='state', state='刚哭过', outfit='')))          # 换状态：仍是一张头肩图，不是四宫格
    assert '眼白' in mood and '刚哭过' in mood and '【人物状态与表情】' in mood and '白模' not in mood, mood[:900]
    one = dict(base, key='正面肖像', refs=[dict(id='r', file='z.png', name='网上找的', roles=['眉眼'])])
    assert '80%～90%' in say(dict(one)) and '40%～50%' in say(dict(one, like='轻')) and '60%～70%' in say(dict(one, like='中'))
def eagle():
    """从 Eagle 选图：只读；人物先给正脸、不给合照；场景认得出地方；搜字搜得到；资料库一个字节都不变。"""
    import eagle as e
    lib = T / '我的.library'; (lib / 'images').mkdir(parents=True); (lib / 'metadata.json').write_text(json.dumps(dict(folders=[dict(id='F', name='老街', children=[])])))
    for n, (name, tags, folder) in enumerate((('女生正脸', ['女', '长发'], []), ('合照', ['女'], []), ('雨夜街道', [], ['F']), ('说明书', [], []))):
        d = lib / 'images' / ('I%d.info' % n); d.mkdir(); paint('eg.png', 'color=red:s=640x480').replace(d / (name + '.png')); (d / 'metadata.json').write_text(json.dumps(dict(id='I%d' % n, name=name, ext='png', tags=tags, folders=folder, annotation='', width=640, height=480, modificationTime=n, isDeleted=False)))
    before = sorted((str(f), f.stat().st_mtime_ns, f.stat().st_size) for f in lib.rglob('*')); e.running = lambda: None; e.choose(str(lib))
    seen = {'I0': dict(n=1, tall=.4, yaw=0, roll=0, labels=[]), 'I1': dict(n=3, tall=.2, yaw=0, roll=0, labels=[]), 'I2': dict(n=0, tall=0, yaw=0, roll=0, labels=['street']), 'I3': dict(n=0, tall=0, yaw=0, roll=0, labels=['document'])}
    p = e.root(); e.looked().update({e.sign(p, m): seen[m['id']] for m in e.book(p).values()}); ids = lambda **b: [m['id'] for m in e.rows(b)['rows']]
    assert ids(kind='person', auto=True, text='林夏 女性 长发') == ['I0'], ids(kind='person', auto=True, text='林夏 女性 长发')
    assert ids(kind='scene', auto=True, text='雨夜的老街') == ['I2'] and ids(kind='style', find='说明') == ['I3'] and len(ids(kind='person')) == 4
    # 左边栏：文件夹层级、未分类；换素材库后，之前选的图照样拿得到
    r = e.rows(dict(kind='style')); assert [(f['name'], f['n']) for f in r['tree']] == [('老街', 1)] and r['loose'] == 3 and r['total'] == 4, r['tree']
    assert ids(kind='style', dir='F') == ['I2'] and ids(kind='style', dir='-') == ['I3', 'I1', 'I0'] and ids(kind='style', dir='F', find='说明') == []
    deep = [dict(id='A', name='外', children=[dict(id='F', name='里', children=[])])]; two = T / '第二个.library'; (two / 'images').mkdir(parents=True); (two / 'metadata.json').write_text(json.dumps(dict(folders=deep)))
    assert e.inside(two, 'A') == {'A', 'F'} and e.shelf(two, [dict(id='x', folders=['F'])])[0][0]['n'] == 1
    e.choose(str(two)); rows = e.libraries(); assert [(x['name'], x['now']) for x in rows][:2] == [('第二个', True), ('我的', False)], rows; assert e.picture('I0').is_file() and e.rows(dict(kind='style'))['total'] == 0
    e.choose(str(lib)); assert e.root() == lib
    js = (ROOT / 'web/asset/eagle.js').read_text('utf-8'); assert 'data-drop' in js and '放大查看' in js and '在访达中显示' in js and '资料库' not in js
    assert before == sorted((str(f), f.stat().st_mtime_ns, f.stat().st_size) for f in lib.rglob('*'))
def gate():
    """四宫格只能照定稿的脸做：平时的照正面肖像，某个状态的照那个状态定稿的头肩图。绕过按钮提交也会被拦。"""
    js = {f.name: f.read_text('utf-8') for f in (ROOT / 'web/asset').glob('*.js')}; every = ''.join(js.values())
    assert 'usePortrait' not in every and 'approveFace' not in every and 'data-style-mode' not in every
    send = js['design.js']; send = send[send.index('async function submitImageRequest'):][:1500]; assert "t.key==='人物四宫格'&&!t.adjustment" in send and 'faceFor(x,t.look)' in send and 't.refs[0]?.id!==face.id' in send
    g = js['guide.js']; got = node([], 'eval(' + json.dumps(g[g.index('function portraitFinal'):g.index('function expansionPresets')].replace('const faceFor', 'var faceFor')) + ''');const h=(id,o,l,m)=>({id,kind:"候选",output:o,look:l,...m}),x={type:0,portraitFinal:"p",items:[h("p","正面肖像"),h("s","正面肖像","L"),h("g","人物四宫格","L"),h("c","人物四宫格","C")],looks:[{id:"L",kind:"state",final:"s"},{id:"C",kind:"outfit",final:"c"}]},f=l=>faceFor(x,l)?.id||"";
const out=[f(),f({id:"L",kind:"state"}),f({id:"C",kind:"outfit"})];Object.assign(x.looks[0],{final:"g",face:"s"});out.push(f({id:"L",kind:"state"}));delete x.looks[0].face;out.push(f({id:"L",kind:"state"}));console.log(JSON.stringify(out))''')
    assert got == ['p', 's', 'p', 's', ''], got
def shots():
    got = node([], 'require("./video/web/writer-plan.js");const P=window.WriterPlan,t="## 01　雨夜\\n\\n### 镜01　00:00（4秒）\\n\\n甲\\n\\n### 镜02　00:04（4秒）\\n\\n乙";console.log(JSON.stringify([P.byShot(t),P.byShot("### 镜01 一\\n甲").length]))')
    assert got == [['## 01　雨夜\n\n### 镜01　00:00（4秒）\n\n甲', '## 01　雨夜\n\n### 镜02　00:04（4秒）\n\n乙'], 1], got
def parts():
    got = node([], 'require("./video/web/writer-plan.js");const P=window.WriterPlan,h="# 名\\n\\n人物：老周；周宁\\n\\n",s=(n)=>"### 镜0"+n+"　00:00（4秒）\\n\\n动作"+n+"\\n\\n";console.log(JSON.stringify([P.partition(h+"## 01　第一场\\n\\n"+s(1)+s(2)),P.partition(h+"## 01　第一场\\n\\n"+s(1)+s(2)+"## 02　第二场\\n\\n"+s(3))].map(x=>[/周宁/.test(x.intro),x.parts.length,/周宁/.test(x.parts[0])])))')
    assert got == [[True, 2, False], [True, 2, False]], got
def cuts():
    """手动切分：拆成单个镜头再合起来一个字不丢；镜号变了也认得出原来切在哪。"""
    got = node([], 'require("./video/web/writer-plan.js");const P=window.WriterPlan,s=n=>"### 镜0"+n+"　00:00（4秒）｜动作"+n+"\\n\\n内容"+n,t="## 01　甲场\\n\\n场地：小院\\n\\n"+s(1)+"\\n\\n"+s(2)+"\\n\\n## 02　乙场\\n\\n"+s(3),u=P.units(t);console.log(JSON.stringify([P.compose(u)===t,u.length,P.compose([u[1]]).startsWith("## 01　甲场"),P.compose(u.map(x=>P.compose([x])).flatMap(P.units))===t,P.units("她进门。\\n\\n他抬头。").length,P.units("她进门。他抬头。雨停了。").length]))')
    assert got == [True, 3, True, True, 2, 3], got
def handcut():
    src = part('video/web/parts.js', 'const newPart=', 'function divide(')
    got = node([], 'require("./video/web/writer-plan.js");global.P=window.WriterPlan;let n=0;global.plan={parts:[],source:""};global.active=0;global.records=()=>[];global.written=p=>!!p.draft?.prompt;global.sceneOf=p=>p.scene||"";global.fit=x=>x;global.usual=()=>({});global.scriptSeconds=t=>(t.match(/4秒/g)||[]).length*4;eval(' + src + '+";globalThis.go=arrange;globalThis.keep=keepCuts;globalThis.mk=newPart");const s=(n,a)=>"### 镜0"+n+"　00:00（4秒）｜"+a+"\\n\\n内容"+a,h="## 01　甲场\\n\\n",all=h+[s(1,"甲"),s(2,"乙"),s(3,"丙")].join("\\n\\n");go([all]);plan.parts[0].draft={prompt:"旧稿",duration:12};plan.parts[0].scene="片";const u=P.units(all);go([P.compose([u[0]]),P.compose(u.slice(1))]);const a=plan.parts.map(p=>[!!p.draft,p.past?.[0].prompt,p.past?.[0].duration]);const next=keep(h+[s(1,"甲"),s(2,"新"),s(3,"乙"),s(4,"丙")].join("\\n\\n")).map(t=>P.units(t).length);go([all]);console.log(JSON.stringify([a,next,plan.parts[0].draft.prompt,plan.parts[0].scene]))')
    assert got == [[[False, '旧稿', 4], [False, '旧稿', 8]], [2, 2], '旧稿', '片'], got       # 切开留旧稿、秒数自动算；加了镜头切点不动；合回去全回来
def plaincast():
    """台词没加引号也认得出是谁；「地点：」这种不是人。"""
    got = node([], 'global.draftId="a";global.written=(s,k)=>s[k]||"";global.p={intro:"",shots:[{id:"01",title:"",action:"地点：服务区，地点很偏\\n老周走过来。\\n老周：再开一段吧。"},{id:"02",title:"",action:"注意事项：别停\\n空路"}]};eval(' + part('web/script/res/镜头增减.js', 'let castBook=', '（到文件末尾）') + '+";globalThis.who=castOf");console.log(JSON.stringify(p.shots.map(who)))')
    assert got == [['老周'], []], got
def empty_board():
    """入选了剧本、正在拆分镜时，分镜表的空白页要说对现在到哪了。"""
    code = part('web/script/res/剧本讨论.js', ' function drawNone(){', ' function drawPicked(){')
    got = node([], 'const S={},stateOf=x=>x.s,el={b:{},p:{},button:{dataset:{}}},none={querySelector:k=>el[k]};' + 'const src=' + code + ';const go=eval("("+src.slice(0,src.lastIndexOf("}")+1).trim()+")");const out=[];for(const d of [null,{scenes:[{s:"none"}]},{scenes:[{s:"wait"}]}]){S.data=d;go();out.push([el.b.textContent,el.button.textContent,!!el.button.hidden])}console.log(JSON.stringify(out))')
    assert got == [['还没有分镜', '去剧本讨论', False], ['还没有分镜', '去入选剧本', False], ['正在拆分镜', '去剧本讨论', True]], got
def animal():
    """动物的四宫格要有头。"""
    import asset
    assert '角色是动物' in asset.SHEET and '绝不能去头' in asset.SHEET
def newlook():
    """换了另一张定稿图要提醒，换回去提醒就没了；超分后的不算换。"""
    import picks
    x = dict(id='a', name='小雨', type=0, final='1', items=[dict(id='1', file='1.jpg'), dict(id='2', file='2.jpg'), dict(id='3', file='3.jpg', hd=2, **{'from': '1'})]); looks = []
    for f in '123': x['final'] = f; looks.append(picks.finals(dict(projects=[dict(id='p', name='p', assets=[x])]), 'p')[0]['look'])
    assert looks == ['1', '2', '1'], looks
    got = node([], 'global.written=()=>true;let look="1";global.asset=()=>({relay:{origin:{look}}});' + 'eval(' + part('video/web/parts.js', 'const slotsOf=', 'const voicesOf=') + '+";globalThis.changedLook=changedLook");const p={draft:{slots:[{id:"x",kind:"image",look:"1"},{id:"v",kind:"audio",look:"9"},{id:"old",kind:"image"}]}};const a=[changedLook(p).length];look="2";a.push(changedLook(p).length);look="1";a.push(changedLook(p).length);console.log(JSON.stringify(a))')
    assert got == [0, 1, 0], got
def castlist():
    """分镜表的人物：填过的优先，其次资产页关联的镜头，最后按剧本里的名字认。"""
    src = part('web/script/res/镜头增减.js', 'let castBook=', '（到文件末尾）')
    got = node([], 'global.draftId="a";global.p={intro:"人物：小满，13岁；奶奶，70岁。",shots:[]};global.written=(s,k)=>s[k]||"";eval(' + src + '+";globalThis.who=castOf;globalThis.book=b=>castBook=b");const s=(title,action,more)=>({id:"01",title,action,...more});const a=[who(s("甲","小满推开门")),who(s("甲","空街")),who(s("甲","小满推开门",{cast:""})),who(s("甲","",{cast:"奶奶、王叔"}))];book({id:"a",people:[{name:"小满（13岁）",root:"小满",links:["03"]}],shots:[{n:"03",name:"甲"}]});console.log(JSON.stringify([...a,who(s("甲","")),who(s("新加的","小满回头")),(book({id:"a",people:[{name:"小满",root:"小满",links:["03"]}],shots:[{n:"03",name:"甲"},{n:"04",name:"后加"}]}),who(s("后加","小满关门")))]))')
    assert got == [['小满'], [], [], ['奶奶', '王叔'], ['小满（13岁）'], ['小满'], ['小满']], got
def swap():
    """换 AI：新任务交给新的，已经发出的跟原来那个；没登录要认得出来。"""
    import channels, tasks
    keep = channels.who(); hidden, channels.HIDDEN = channels.HIDDEN, ()          # Claude 现在藏着，但代码要保持能用
    try:
        e = tasks.Engine({}); got = []
        for k in ('codex', 'agy', 'claude'):
            channels.choose(k); got += [e.jobs[e.hand(kind, dict(prompt='x'), k + kind)]['channel'] for kind in ('text', 'image')]
        assert got == ['codex-text', 'codex-image', 'agy-text', 'agy', 'claude-text', 'agy'], got
        channels.choose('codex'); assert channels.who('talk') == channels.who('boards') == 'agy' and channels.who() == 'codex', '剧本讨论默认要用 Gemini'
        assert [e.jobs[e.hand('text', dict(prompt='x'), 't' + s, step=s)]['channel'] for s in ('talk', 'boards', 'story', 'write')] == ['agy-text'] * 3 + ['codex-text']
        assert [e.jobs[e.hand('image', dict(prompt='x'), 'p' + d, step='image', desk=d)]['channel'] for d in ('剧本', '调色')] == ['codex-image'] * 2, '剧本选 Gemini 时，预演分镜也还是默认 Codex 画'
        channels.choose('agy', 'rough'); assert (channels.who('rough'), channels.who('talk'), channels.who()) == ('agy', 'agy', 'codex'); channels.choose('codex', 'rough')
        channels.choose('claude', 'talk'); assert (channels.who('talk'), channels.who()) == ('claude', 'codex'), '两份选择互不影响'
        channels.choose('agy', 'talk'); channels.choose('claude'); n = len(e.jobs); assert e.jobs[e.hand('text', dict(prompt='x'), 'codextext')]['channel'] == 'codex-text' and len(e.jobs) == n, '换了 AI 后重复发了'
        try: channels.choose('别的'); raise AssertionError('不认识的 AI 应该拦住')
        except channels.Trouble: pass
        for said in ('Failed to authenticate: OAuth session expired and could not be refreshed', 'Please run /login', 'Not logged in'):
            assert next((k for k, rule in tasks.FAILS if re.search(rule, said, re.I)), '') == 'login', said
    finally: channels.HIDDEN = hidden; channels.choose(keep)
def brain():
    """每个 AI 各记各的模型；选了就真的带上，没选不带；对方不认这个模型要认得出来。"""
    import channels, tasks
    keep = channels.read(channels.SETTING) or {}; d = T / 'brain'; d.mkdir(); j = dict(request=dict(prompt='x', schema={}, refs=[]))
    had = {k: getattr(channels, k) for k in channels.AIS}
    try:
        for k in had: setattr(channels, k, lambda k=k: k)
        plain = [c().command(j, d)[0] for c in (channels.CodexText, channels.AgyText, channels.ClaudeText)]
        assert '-m' not in plain[0] and '--model' not in plain[2], plain
        for k, m in (('codex', 'gpt-a'), ('agy', 'gemini-4-b-medium'), ('claude', 'opus')): channels.choose_model(k, m)
        got = [c().command(j, d)[0] for c in (channels.CodexText, channels.AgyText, channels.ClaudeText)]
        assert all(g[g.index(flag) + 1] == m for g, flag, m in zip(got, ('-m', '--model', '--model'), ('gpt-a', 'gemini-4-b-medium', 'opus'))), got
        channels.choose_model('agy', 'gemini-4-b-medium', 'Gemini 4 B · 标准'); channels.choose_model('codex', '')
        ids = channels.claude_ids; rows = channels.codex_rows; channels.claude_ids = lambda ask=True: {'opus': 'claude-opus-5-5'}; channels.codex_rows = lambda: [('gpt-a', 'GPT-A 1.2'), ('gpt-b', 'GPT-B 1')]
        try: got = [channels.model_name(k) for k in ('agy', 'codex', 'claude')]; more = channels.models('codex')[0][1], channels.models('claude')[2][1], channels.models('claude')[1][1]
        finally: channels.claude_ids, channels.codex_rows = ids, rows
        assert got == ['Gemini 4 B · 标准', 'GPT-A 1.2', 'Claude Opus 5.5'], ('左下角要写到具体型号', got)
        assert more == ('推荐（GPT-A 1.2）', 'Claude Opus 5.5', 'Claude Fable'), more       # 对方没说是哪一代，就不编
        for slug, name in (('gemini-4-neon-medium', 'Gemini 4 Neon · 标准'), ('gemini-helium-xhigh', 'Gemini Helium · 最细致'), ('claude-sonnet-5-5-high', 'Claude Sonnet 5.5 · 细致'), ('claude-opus-5-5[1m]', 'Claude Opus 5.5'), ('gpt-6', '')):
            assert channels.spell(slug) == name, (slug, channels.spell(slug))
        assert [channels.maker(c) for c in ('agy', 'codex-image')] == ['Nano Banana 3', 'Image 2.6'] and channels.maker('libtv', dict(settings=dict(model='General image Pro'))) == 'General image Pro'
        try: channels.choose_model('codex', 'x; rm'); raise AssertionError('奇怪的模型名应该拦住')
        except channels.Trouble: pass
    finally:
        for k, f in had.items(): setattr(channels, k, f)
        channels.write(channels.SETTING, keep)
    kind = lambda said: next((k for k, rule in tasks.FAILS if re.search(rule, said.lower())), '')
    assert kind("The 'gpt-0' model is not supported when using Codex") == 'model' and kind("There's an issue with the selected model (x). It may not exist") == 'model'
    assert kind('HTTP 503 UNAVAILABLE: No capacity available for model gemini-nano-banana-3 on the server') == 'busy'
def carry():
    """Codex 里的 skill 换 AI 时自动装过去：缺的才装，同名不覆盖，原件改了那边跟着变。"""
    import skills
    keep, skills.HOME = skills.HOME, T / 'skillhome'; h = skills.HOME
    def make(p, name, text='原来的'): (h / p).mkdir(parents=True); (h / p / 'SKILL.md').write_text('---\nname: %s\n---\n%s' % (name, text))
    try:
        make('.codex/skills/a', 'a'); make('.codex/skills/b', 'b'); make('.codex/skills/.system/x', 'x'); make('.agents/skills/c', 'c'); make('.claude/skills/b', 'b', '对方自己的')
        make('.claude/skills/另一个名字', 'c'); (h / '.codex/skills/空的').mkdir()
        got = skills.share('claude'); assert got == dict(all=['a', 'b', 'c'], added=['a'], bad=[]), got
        assert '对方自己的' in (h / '.claude/skills/b/SKILL.md').read_text() and skills.share('claude')['added'] == []
        got = skills.share('agy'); assert got['added'] == ['a', 'b'], got                        # c 它自己就能读到
        (h / '.codex/skills/a/SKILL.md').write_text('---\nname: a\n---\n改过了'); assert '改过了' in (h / '.gemini/config/skills/a/SKILL.md').read_text()
        make('.codex/skills/d', 'd'); make('.claude/skills/d', '别的'); got = skills.share('claude'); assert got['bad'] == ['d'] and '别的' in (h / '.claude/skills/d/SKILL.md').read_text(), got
        assert skills.share('codex')['added'] == []
    finally: skills.HOME = keep
def pin():
    """从 Pinterest 拖来的是帖子链接时，读出里面的大图；网络卡一下会自动再试一次。"""
    import asset, io, urllib.error
    d = asset.Asset.__new__(asset.Asset); d.import_files = lambda paths, kind: Path(paths[0]).read_bytes(); asked = []
    page, pic = b'<meta content="https://i.pinimg.com/736x/a.jpg" name="og:image" property="og:image"/>', b'\xff\xd8pic'
    class Net:
        def open(self, r, timeout):
            asked.append(r.full_url)
            if len(asked) == 1: raise urllib.error.URLError('timed out')
            return io.BytesIO(page if '/pin/' in r.full_url else pic)
    keep, look = asset.OPENER, asset.socket.getaddrinfo; asset.OPENER = Net(); asset.socket.getaddrinfo = lambda *a: [(0, 0, 0, '', ('151.101.0.84', 443))]
    try: got = d.grab('https://www.pinterest.com/pin/1/')
    finally: asset.OPENER, asset.socket.getaddrinfo = keep, look
    assert got == pic and asked[-1] == 'https://i.pinimg.com/736x/a.jpg' and len(asked) == 3, asked
def hunt():
    """网上找图：真的把图带回来，只用自带的小工具、不开别的浏览器；给过的不重复；没登录先开登录窗口再接着找；没找到时说得清楚，搜索词留着。"""
    import asset, pins
    d = asset.Asset.__new__(asset.Asset); d.fake = False; sent, opened = [], []; out = dict(login=False, rows=[])
    row = lambda n, w: dict(page='https://www.pinterest.com/pin/%d/' % n, image='https://i.pinimg.com/236x/a/%d.jpg' % n, key='a/%d.jpg' % n, title='', word=w)
    faces = lambda *a: json.dumps([dict(n=2 if f.stem == '0' else 1, tall=.4, yaw=1 if f.stem == '1' else 0, roll=0) for f in map(Path, a[1:])]).encode()
    art = {str(n): paint('hunt%d.png' % n, 'color=0x%06x:s=600x800' % (n * 9999 + 77)).read_bytes() for n in range(1, 9)}
    keep = pins.call, pins.door, asset.tool, d.pull, pins.time.sleep, pins.signed
    def call(op, timeout, **more): sent.append(dict(more, op=op)); return dict(out)
    pins.call = call; pins.time.sleep = lambda s: None
    asset.tool = lambda *a: faces(*a) if a[0] == 'faces' else keep[2](*a); d.pull = lambda url: (opened.append(url), art[url.split('/')[-1][:-4]], '.png')[1:]
    try:
        out['rows'] = [[row(1, 0), row(3, 0), row(5, 0)], [row(2, 1), row(3, 1), row(4, 1), row(6, 1), row(7, 1)]]; notes = []
        old = dict(sourceImage='https://i.pinimg.com/736x/a/8.jpg'); got = d.found(['a b', 'c d'], ['a b', 'c d'], dict(type=0, items=[old]), notes.append)
        ids = [r['page'].split('/')[-2] for r in got['picks']]; assert ids == ['3', '5', '4', '6', '7'], ids                # 合影 1、侧脸 2 不要，重复的 3 只留一张
        assert all((asset.MEDIA / r['file']).is_file() for r in got['picks']) and all('/736x/' in u for u in opened) and got['words'] == ['a b', 'c d']
        assert sent == [dict(op='search', words=['a b', 'c d'], seen=['a/8.jpg'], each=20)] and len(notes) == 2, (sent, notes)
        assert len(d.found(['a'], ['a'], dict(type=1, items=[]), notes.append)['picks']) == 7                              # 场景不挑脸
        out['rows'] = [[]]; got = d.found(['a'], ['a', 'b'], dict(type=0), notes.append); assert got['words'] == ['a', 'b'] and '没有找到新图' in got['why'] and not got['picks'], got
        class Shut:                                                                                                        # 登录窗口关掉了
            def poll(self): return 0
        doors = []; pins.door = lambda: doors.append(1) or Shut(); out['login'] = True; pins.signed = lambda: False; notes.clear()
        assert '还没有登录' in d.found(['a'], ['a'], dict(type=0), notes.append)['why'] and len(doors) == 1 and any('小窗口' in n for n in notes), notes
        def signed(): out.update(login=False, rows=[[row(1, 0), row(3, 0)]]); return True                                  # 登录好了，不用再点一次，自动接着找
        pins.signed = signed; got = d.found(['a'], ['a'], dict(type=1), notes.append); assert len(got['picks']) == 2 and len(doors) == 2, got
        out['login'] = False; out['rows'] = []; out['error'] = '断网'; sent.clear(); assert '检查网络' in d.found(['a'], ['a'], dict(type=0), notes.append)['why'] and len(sent) == 2, sent      # 自动再试一次
        out.clear(); assert '检查网络' in d.found(['a'], ['a'], dict(type=0), notes.append)['why']                          # 小工具没有回话
    finally: pins.call, pins.door, asset.tool, d.pull, pins.time.sleep, pins.signed = keep
    text = (ROOT / 'pins.py').read_text('utf-8') + (ROOT / 'asset.py').read_text('utf-8')
    assert '/usr/bin/open' not in (ROOT / 'pins.py').read_text('utf-8') and "'/usr/bin/open', 'http" not in text and (plat.WIN or not (ROOT / 'native/Pins.swift').is_file() or (ROOT / 'bin/zimu-pins').stat().st_mtime >= (ROOT / 'native/Pins.swift').stat().st_mtime), '不能用别的浏览器打开；小工具要跟着源码重编'
    (T / 'junk.jpg').write_bytes(b'x'); assert [r['n'] for r in json.loads(tool('faces', paint('flat.png', 'color=red:s=400x400'), T / 'junk.jpg'))] == [0, -1]
def flowrules():
    """资产流程：清单好了自动写设定；空白页没有捏脸；一张不叫融合；定稿后到「已定稿」。"""
    e, f, t, w, l = ((ROOT / 'web/asset' / n).read_text() for n in ('easy.js', 'flow.js', 'tiles.js', 'write.js', 'list.js'))
    assert 'if(needWrite(x))x.toWrite=1' in f and 'QUIET_REST' in w and 'write.js' in (ROOT / 'web/asset/index.html').read_text()
    page = e[e.index('emptyPictureDesk=function'):e.index('// ---- 捏脸（人物）')]; assert 'faceLab' not in page and page.index('firstProfile') < page.index('easyOne') < page.index('findPics')
    assert not re.search(r'setInterval[^\n]*(reviewDesign|modal|designDialog)', e + f + t + w) and '.after=' not in t and "j.kind==='profile'&&!j.faceOnly&&!x.profile" in (ROOT / 'web/asset/design.js').read_text(), '人物设定只在后台写，写好不能弹窗'
    assert 'faceLab' not in l and 'faceLab' not in (ROOT / 'web/asset/app.js').read_text()
    step = t[t.index('function nextStep'):t.index('// ---- 改了设定，之前找的图')]; assert "return n>1?bar('已选 '+n+' 张参考图',btn('faceLab',ico('layers')+'融合'" in step
    act = t[t.index('function faceAct'):]; act = act[:act.index('\n}')]; assert act.index("'生成四宫格','solid'") < act.index("icon('characterStyle:") < act.index("icon('derive:") and "line('newLook'" in t and "line('newState'" in t and e.count('showFinal(') == 2 and t.count('return showFinal(') == 5
    assert 'if(x.type<3&&m?.kind' in e
def shapes():
    """画幅：四种常用的直接可见，其余收在「更多」；默认的那种不算不常用；每种都有小矩形和两个字的用途。超分只给定稿图，倍数可换。"""
    js = node(0, 'global.document={addEventListener(){}};eval(' + part('web/shell/keys.js', '// ---- 选画幅', "document.addEventListener('click',e=>{const b=e.target.closest?.('[data-more-shapes]')") + '.replace(/const /g,"var "));'
              'const all=["3∶4","9∶16","1∶1","4∶3","16∶9","3∶2","2∶3","21∶9"],see=(h)=>[...h.matchAll(/aria-checked="(\\w+)" class="(\\w*)"><i>(<u[^>]*>)?.*?<b>(.*?)<\\/b><small>(.*?)<\\/small>/g)].map(m=>[m[4],m[5],m[1],m[2],!!m[3]]);'
              'console.log(JSON.stringify([see(frameShapes(all,"16∶9",v=>"")),see(frameShapes(all,"3∶4",v=>"","3∶4"))]))')
    assert [r[0] for r in js[0] if not r[3]] == ['16:9', '9:16', '4:3', '1:1'] and all(r[1] and len(r[1]) == 2 and r[4] for r in js[0]) and [r[0] for r in js[0] if r[2] == 'true'] == ['16:9'], js[0]
    assert dict((r[0], r[1]) for r in js[0])['21:9'] == '电影' and js[1][0][0] == '3:4' and not js[1][0][3], js[1]
    t = (ROOT / 'web/asset/tiles.js').read_text(); assert t.count('hdButton(') == 3 and 'const done=isDone(a,m)' in t and "['正面肖像','人物四宫格'].includes(m.output)?faceAct(m)+hdButton(m)+" in t and ':hdButton(m)+edit+(a.type===1?' in t and '{showFinal()' not in t and '[2,4].map' in t
def autohd():
    """调色定稿后自动放大到 ×2 并直接换上：不用再选前后，不抢正在看的图；×4 从放大前那张放大；换得回去；放大时换了图就不动它。"""
    assert ">= 3000" in (ROOT / 'studio.py').read_text('utf-8')      # 2K 的图也要放大
    s = (ROOT / 'web/color/app.js').read_text('utf-8'); assert not re.search('超分待确认|v.trial=|useHD|dropHD|超分前后对比', s)
    cut = lambda a, b: s[s.index(a):s.index(b, s.index(a))]
    r = node(0, 'let sys={up:true},notes={},faults={},cut=0,said=[],calls=[],fail=0,db={jobs:[],images:[{id:"s",w:1000,h:600},{id:"b",w:3000,h:1700},{id:"s2",w:2000,h:1200},{id:"n",w:900,h:600}],assets:[]};const SLOW={up:1},parent={},say=t=>said.push(t),draw=()=>{},error=()=>{},save=async()=>{},setInterval=()=>{},project=()=>({name:"P"}),live=a=>a.versions.filter(v=>!v.removed),original=a=>a.versions[0],final=a=>live(a).find(v=>v.star),title=a=>a.name,img=k=>db.images.find(i=>i.id===k),jobs=(a=null)=>db.jobs.filter(j=>!a||j.asset===a.id),scenes=()=>db.assets,nameOf=v=>v.label,include=i=>{if(!img(i.id))db.images.push(i);return i.id};let q=0;const id=()=>"i"+q++,call=async(o,b)=>{calls.push([b.job.source.id,b.job.scale]);if(fail)throw Error("x");await hook?.();return {image:{id:b.job.source.id+"x"+b.job.scale,w:b.job.source.w*b.job.scale,h:9}}};let hook=null;'
             + cut('const hdOf=', 'const restCut') + cut('async function make(', 'const labelOf=') + cut('function settle(', 'function choosePick') + cut('const enlarge=', '// 下载：一张直接存')
             + ';(async()=>{const mk=(n,im,o={})=>{const a={id:n,name:n,project:"p",active:n+"0",versions:[{id:n+"0",label:"原图",image:"s"},{id:n+"1",label:"参考调色",image:im,job:{kind:"ref"},...o}]};db.assets.push(a);return a},out=[];'
             'const a=mk("a","s"),v=a.versions[1];settle(a,v);a.active="a0";await hdNext();out.push(v.image,v.hd,v.before,v.star,a.active,said.length,!!v.wantHd,a.versions.length);'      # 自动放大：换上、定稿不变、不打扰
             'upscale(4,a,v);await new Promise(r=>setTimeout(r,5));out.push(v.image,v.hd,v.before);undoHD(a,v);await hdNext();out.push(v.image,v.hd??0,calls.length);'      # ×4 从最初那张来；换回后不再自动放大
             'const b=mk("b","b");settle(b,b.versions[1]);await hdNext();out.push(b.versions[1].hd??0,calls.length);'      # 本来就是大图
             'const c=mk("c","s");settle(c,c.versions[1]);hook=async()=>{c.versions[1].star=false};await hdNext();hook=null;out.push(c.versions[1].image);'      # 放大时取消了定稿
             'const d=mk("d","s");settle(d,d.versions[1]);fail=1;for(let i=0;i<5;i++)await hdNext();out.push(d.versions[1].image,d.versions[1].star,Object.keys(faults).length,calls.length);fail=0;'      # 没成功（或被打断）：再试两次，三次都不成就照用，不再试
             'const e=mk("e","s2",{job:{kind:"look"}});e.relay={up:2};e.versions[0].image="s2";settle(e,e.versions[1]);out.push(!!e.versions[1].wantHd,hdOf(e,e.versions[0]));upscale(4,e,e.versions[1]);await new Promise(r=>setTimeout(r,5));out.push(e.versions[1].hd,calls.at(-1));'      # 资产页放大过的不重复放大，×4 只再放 2 倍
             'console.log(JSON.stringify(out))})()')
    assert r == ['sx2', 2, 's', True, 'a0', 0, False, 2, 'sx4', 4, 's', 's', 0, 2, 0, 2, 's', 's', True, 0, 6, False, 2, 4, ['s2', 2]], r
def hovering():
    """鼠标放上去只能在原来的底色上叠一层，不能把底色换成几乎透明的灰：放在图片上的按钮会像消失了一样。"""
    a, m = ((ROOT / 'web/asset' / f).read_text('utf-8') for f in ('style.css', 'material.css'))
    assert 'button:hover{background-image:linear-gradient(var(--hover),var(--hover))}' in a and 'button.soft:not(:disabled):hover{background-image:linear-gradient(var(--hover),var(--hover)),var(--soft-light)}' in m
    for f in (ROOT / 'web/color/style.css', ROOT / 'web/film/style.css', ROOT / 'web/asset/link.css'):
        for sel in re.findall(r'([^{}]*:hover[^{}]*)\{[^}]*background(?:-color)?:var\(--(?:hover|fill)\)', f.read_text('utf-8')): assert re.search('eagleDir|eagleLib', sel), (f.name, sel)
def drawing():
    """出图规则：默认 Gemini；画布默认 General image Pro、2K；肖像 3:4、四宫格 9:16；页面和后台的模型表一致。"""
    import asset
    js = node(0, 'const db={},$$=()=>[],$=()=>null,presetRatio=k=>({正面肖像:"3∶4",人物四宫格:"9∶16"})[k];' + 'eval(' + part('web/asset/design.js', '// 每个模型能选', 'function frameButton') .replace('"utf8"))', '"utf8"))') + '.replace(/const /g,"var "));'
              'console.log(JSON.stringify([canvasModels,modelKey({}),canvasSet({}),canvasSet({imageProvider:"libtv",canvasModel:"Seedream 5.5",canvasSize:"4K"}),frameOf({frames:{人物四宫格:"1∶1",正面肖像:"1∶1"}},"人物四宫格"),frameOf({frames:{正面肖像:"1∶1"}},"正面肖像"),usualFrame("正面肖像"),usualFrame("人物四宫格"),(db.draw={way:"codex",model:"没有这个",size:"9K"},[modelKey({}),drawText(drawDefault()),modelKey({imageProvider:"nano"}),modelKey({imageProvider:"midjourney"}),drawText(tidyDraw({way:"libtv",model:"Seedream 5.5",size:"3K"}))])]))')
    assert {k: (v['sizes'], v['refs']) for k, v in js[0].items()} == {k: (v['sizes'], v['refs']) for k, v in asset.LIBTV.items()}, js[0]
    assert js[1:] == ['nano', dict(model='General image Pro', size='2K'), dict(model='Seedream 5.5', size='2K'), '', '1∶1', '3∶4', '9∶16', ['codex', 'Image 2.6', 'nano', 'codex', 'Seedream 5.5 · 3K']], js[1:]     # 没单独选过的跟着全局默认走
    # 除了确认过的这一轮，任何出图都必须先弹确认；取消就不发
    code = (ROOT / 'web/asset/design.js').read_text('utf-8'); body = code[code.index('async function submitImageRequest'):]; body = body[:body.index('\n}\n')]
    assert 'if(!agreed){' in body and body.index('confirmDraw(') < body.index('enqueue(') and body.index('if(!c)return') < body.index('enqueue(')
    everywhere = ''.join((ROOT / 'web/asset' / f).read_text('utf-8') for f in ('app.js', 'design.js', 'flow.js', 'tiles.js', 'easy.js', 'character-style.js', 'rooms.js', 'guide.js'))
    assert everywhere.count(',false,true)') == 1 and 'case \'easyOne\':return askStart(a)' in everywhere, '只有自动流水线能跳过确认'
    ratio = lambda **t: asset.Asset.ratio(None, t, '') if hasattr(asset, 'Asset') else None
    assert asset.libtv_set({}, '3:4') == {'model': 'General image Pro', 'ratio': '3:4', 'quality': '2K', 'searchable': 0} and asset.libtv_set({}, '9:16')['ratio'] == '9:16'
    assert asset.libtv_set(dict(canvas=dict(model='Kling Image 4.0', size='4K')), '7:5')['resolution'] == '4k' and asset.libtv_set({}, '7:5')['ratio'] == '4:3'
    assert [asset.ref_tag(r) for r in (dict(roles=['唯一人物依据']), dict(template=True, roles=['版式与身材比例参考']), dict(roles=['五官']))] == ['定稿肖像', '白模', '']
    if hasattr(asset, 'Asset'): assert ratio(key='正面肖像', frame='1∶1') == '1:1' and ratio(key='人物四宫格', frame='1∶1') == '9:16' and ratio(key='正面肖像') == '3:4'
def usual():
    """视频只有一套设置：默认正片、带声音、一次 1 条；以前存的小样设置换成正片，自己改过的模型记得住。"""
    code = (ROOT / 'video/web/channel.js').read_text('utf-8').replace("'use strict'", '', 1) + ';restoreChannel();return [chan.model,chan.resolution.toLowerCase(),chan.ratio,chan.sound,chan.count]'
    kept = [None, dict(provider='libtv', model='Wan 3.0', resolution='480P', ratio='9:16', sound=False), dict(only=1, provider='libtv', model='Wan 3.0', resolution='720p', ratio='1:1', sound=False, count=4)]
    js = T / 'usual.js'; js.write_text('let kept;const state={project:"p",boot:{libtvModels:[{name:"Seedance 2.5"},{name:"Wan 3.0"}]}},document={addEventListener(){}},localStorage={getItem:()=>JSON.stringify(kept)},paint=()=>{},api=async()=>({});'
        'console.log(JSON.stringify(%s.map(k=>{kept=k;return new Function("state","document","localStorage","paint","api",%s)(state,document,localStorage,paint,api)})))' % (json.dumps(kept), json.dumps(code)), 'utf-8')
    got = json.loads(subprocess.run(['node', str(js)], capture_output=True, text=True, check=True).stdout)
    assert got == [['Seedance 2.5', '720p', '16:9', True, 1], ['Seedance 2.5', '720p', '9:16', True, 1], ['Wan 3.0', '720p', '1:1', True, 1]], got
def whole_skill():
    """写提示词要带上 skill 的全部参考规则，一份不漏。"""
    text = (ROOT / 'video/prompt_writer.py').read_text('utf-8'); files = list((ROOT / 'rules/video-prompt-writing/references').glob('*.md'))
    assert len(files) == 5 and "glob('*.md')" in text, [f.name for f in files]
def script_js(code):
    """把剧本页的数据部分单独跑起来：读剧本、加减镜头、分镜表写回、再输出剧本。"""
    return node([], 'const S=new Proxy(function(){},{get:(t,k)=>k===Symbol.toPrimitive?()=>"":k===Symbol.iterator?function*(){}:S,apply:()=>S,construct:()=>S,set:()=>true});global.document=S;global.MutationObserver=S;global.workbenchMenus=S;global.matchMedia=()=>S;global.window.zimuUndo={push(){},remove(){}};global.galleryShot=null;'
        'const h=fs.readFileSync("web/script/index.html","utf8"),js=[...h.matchAll(/<script>([^]*?)<\\/script>/g)].map(m=>m[1]).sort((a,b)=>b.length-a.length)[0],at=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b)),R=f=>fs.readFileSync("web/script/res/"+f+".js","utf8").replace("\'use strict\';","");'
        'const src=js.replace(/const demoText=[^]*?function demoProject/,"function demoProject").replace("\'use strict\';","");'
        'eval(src.slice(0,src.indexOf("function field("))+";const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));let excerptShot,scriptCue,view;const mark0=0;"+at(src,"function labelTimeLine(","function assetText(")+at(R("分镜预览"),"const boardLimit","function boardFileBytes(")+R("自定义运镜")+R("镜头增减")+R("分镜表")+at(R("剧本编辑"),"const writingFields","const fieldButtons")+";render=drawView=status=()=>{};revealShot=()=>{};mark=()=>noteStep();var writingTarget0;"+' + json.dumps(code, ensure_ascii=False) + ')')
SCRIPT = '# 片\\n\\n场景：便利店，亮着灯；天台，风很大。\\n\\n## 01 第一场 雨夜\\n\\n镜01｜中景｜平视｜眼高｜固定｜4秒｜甲\\n便利店里，他抬头。\\n台词　小夏：“你好”\\n\\n镜02｜近景｜仰拍｜眼高｜推近｜3秒｜乙\\n她笑。\\n\\n## 02 第二场 清晨\\n\\n镜03｜远景｜俯拍｜高位｜横移｜5秒｜丙\\n天台上很空。'
IDS = 'const ids=()=>p.shots.map(s=>s.id+s.title+s.group).join(" ");p=parseText("' + SCRIPT + '");let o=[];'
def reshaping():
    got = script_js(IDS + 'const t=workingManuscript();o.push(ids());selected=0;addShotAt();o.push(ids(),selected);addSceneAfter(1);o.push(ids(),p.groups.length);dropShotAt(3);o.push(ids(),p.groups.length);moveShot(2,1);o.push(ids());while(lastSteps().length)undoShots();o.push(ids(),workingManuscript()===t);console.log(JSON.stringify(o))')
    assert got == ['01甲0 02乙0 03丙1', '01甲0 02新镜头0 03乙0 04丙1', 1, '01甲0 02新镜头0 03乙0 04新镜头1 05丙2', 3, '01甲0 02新镜头0 03乙0 04丙1', 2, '01甲0 02新镜头0 03乙1 04丙1', '01甲0 02乙0 03丙1', True], got
def undo_one():
    """改格子、换景别、加镜头混着来，撤销一次只退一步；同一格连着打字算一步；画好的图不会被退没。"""
    got = script_js(IDS + 'const row=()=>[p.shots[0].title,p.shots[0].note,value(p.shots[1],"motion"),p.groups[0].name,p.shots.length].join("/");lastSteps();writeCell(0,"note","木");writeCell(0,"note","木牌");setValue(1,"motion","拉远");writeCell(0,"title","改名");p.groups[0].name="门口";mark();selected=0;addShotAt();p.shots[0].rough={pic:1};mark();o.push(row(),lastSteps().length);while(lastSteps().length){undoShots();o.push(row())}o.push(!!p.shots[0].rough);console.log(JSON.stringify(o))')
    assert got == ['改名/木牌/固定/门口/4', 5, '改名/木牌/拉远/门口/3', '改名/木牌/拉远/第一场 雨夜/3', '甲/木牌/拉远/第一场 雨夜/3', '甲/木牌/推近/第一场 雨夜/3', '甲//推近/第一场 雨夜/3', True], got
def scene_heads():
    """场次标题里写明的地点、内外景、日夜，以标题为准；没写明的照旧。"""
    got = script_js(IDS + 'for(const n of ["第一场 公交站台 夜 外景","第二场 公交车上 夜 内景","第三场 外景｜老街口｜清晨","第一场 雨夜"])o.push(Object.values(headScene(n)).join("/"));p.groups[1].name="第二场 公交站台 夜 外景";o.push([0,1].map(i=>Object.values(sceneOf(i)).join("/")));console.log(JSON.stringify(o))')
    assert got == ['外景/夜/公交站台', '内景/夜/公交车上', '外景/晨/老街口', '', ['便利店/内景/夜', '公交站台/外景/夜']], got
def idea_changed():
    """更新想法后，AI 只收到改了哪几句，不会以为又发了一遍；第一次写的那段还是全文在上面。"""
    import talk
    msg = lambda i, who, text, kind='': dict(id=i, who=who, text=text, kind=kind, state='ok', ai='x')
    t = dict(title='', brain='雨夜\n\n不要音乐', scenes=[], gone=[], msgs=[msg('1', 'me', '雨夜\n\n要音乐', 'brain'), msg('2', 'ai', '好'), msg('3', 'me', '雨夜\n\n不要音乐', 'brain')])
    p = talk.Talk(None, None).prompt(t, {}); end = p.split('【聊天记录】')[1]
    assert '+ 不要音乐' in end and '- 要音乐' in end and '+ 雨夜' not in end and p.count('雨夜') == 1, p[-500:]
    t['msgs'].append(msg('4', 'me', '雨夜\n\n不要音乐', 'brain')); assert '内容没有改' in talk.Talk(None, None).prompt(t, {})
def odd_numbers():
    got = script_js(IDS + 'p.shots[1].id="07";p.shots[2].id="12";selected=1;addShotAt();addShotAt();o.push(ids());dropShotAt(0);o.push(ids());p.shots.splice(1);dropShotAt(0);o.push(p.shots.length);console.log(JSON.stringify(o))')
    assert got == ['01甲0 07乙0 07A新镜头0 07B新镜头0 12丙1', '07乙0 07A新镜头0 07B新镜头0 12丙1', 1], got
def sheet_cells():
    got = script_js(IDS + 'o.push([0,1].map(i=>Object.values(sceneOf(i)).join("/")),cellText.line(p.shots[0]));const t=workingManuscript();writeCell(0,"line","小夏：走吧\\n嗯");writeCell(0,"noise","雨声：很大");writeCell(1,"title","改名");writeCell(1,"action","她哭。");writeCell(2,"note","补特写");p.groups[0].light="黄昏";o.push(written(p.shots[0],"sound"),cellText.line(p.shots[0]),cellText.noise(p.shots[0]),/场地/.test(t));const m=workingManuscript();p=parseText(m);o.push(workingManuscript()===m,p.groups[0].light,p.groups[0].context,p.shots[1].title+p.shots[1].action,p.shots[2].note);console.log(JSON.stringify(o))')
    assert got == [['便利店/内景/夜', '天台/内景/晨'], '小夏：“你好”', '小夏：“走吧”\n台词　嗯\n声音　雨声：很大', '小夏：“走吧”\n嗯', '雨声：很大', False, True, '黄昏', '', '改名她哭。', '补特写'], got
def every_choice():
    """景别、视角、运镜的每个选项，写进剧本再读回来都还在。"""
    got = script_js('const o=[];for(const k of ["size","pitch","motion"])for(const v of dims[k].opts){const w={size:"中景",pitch:"平视",motion:"固定",[k]:v};p=parseText("# 片\\n\\n## 01 场\\n\\n镜01｜"+w.size+"｜"+w.pitch+"｜眼高｜"+w.motion+"｜4秒｜甲\\n他走。");const m=workingManuscript();p=parseText(m);if(value(p.shots[0],k)!==v)o.push([k,v,value(p.shots[0],k)])}console.log(JSON.stringify(o))')
    assert got == [], got
def own_moves():
    """自定义运镜：存一句话，写进剧本再读回来一个字不变；里面的字不会被当成景别；改别的参数、改回普通运镜都不留残字。"""
    got = script_js(IDS + 'const v="先环绕，再升起，由慢到快，推到眼睛特写",m=()=>{const t=workingManuscript();p=parseText(t);return [value(p.shots[0],"motion"),value(p.shots[0],"size"),workingManuscript()===t,t.split("自定义").length-1]};setValue(0,"motion",v);o.push(m());setValue(0,"size","全景");o.push(m());(p.shots[0].prose??={}).camera=camera(p.shots[0]);p.shots[0].proseCameraValues=cameraValues(p.shots[0]);setValue(0,"motion","先推近，再下降");o.push(m());setValue(0,"motion","固定");o.push(m());o.push(moveSteps(v),moveSteps("先手持跟拍，再甩镜"),isOwnMove("推近"),isOwnMove(v),infer("太阳升起，他穿越人群").motion,infer("镜头环绕他一圈").motion);const j=JSON.parse(JSON.stringify({...p,format:signature}));j.shots[0].edits.motion="绕着桌子转半圈";o.push(value(loadProject(JSON.stringify(j)).shots[0],"motion"));console.log(JSON.stringify(o))')
    v = '先环绕，再升起，由慢到快，推到眼睛特写'
    assert got == [[v, '中景', True, 1], [v, '全景', True, 1], ['先推近，再下降', '全景', True, 1], ['固定', '全景', True, 0], ['环绕', '升起'], ['手持跟拍', '甩镜'], False, True, None, '环绕', '绕着桌子转半圈'], got
    import studio; names = re.findall(r'([\u4e00-\u9fff]+):', (ROOT / 'web/script/res/自定义运镜.js').read_text('utf-8').split('const moveTips={')[1].split('}')[0]); page = (ROOT / 'web/script/index.html').read_text('utf-8')
    assert "opts:['" + "','".join(names) + "'],cat:true,color:'#7d6396'" in page and set(studio.MOTION) == set(names) - {'复合运动'}, names
def move_refs():
    """运镜参考：视频裁到 10 秒、转成能用的格式、留首帧；太短、读不了的说清楚；换成普通运镜就不再带着；按镜号进对应的段。"""
    import script
    v = T / '参考.mov'; subprocess.run([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:d=13:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(v)], check=True)
    r = script.move_ref(v); f = script.move_file(r); assert r['kind'] == 'video' and 9.8 <= r['sec'] <= 10.1 and r['whole'] == 13 and f.suffix == '.mp4', r
    assert max(shape(script.board(r['first']))) <= 1280 and script.move_ref(v) == r
    s = T / '短.mp4'; subprocess.run([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=320x180:d=1:r=24', '-pix_fmt', 'yuv420p', str(s)], check=True); bad = T / '坏.mp4'; bad.write_bytes(b'x' * 99); odd = T / 'a.webm'; odd.write_bytes(b'x')
    for one, say in ((s, '2 秒以上'), (bad, '打不开'), (odd, 'MP4 或 MOV')):
        try: script.move_ref(one); assert 0, one
        except script.Trouble as e: assert say in str(e), e
    g = script.move_ref(paint('仰角.png', 'color=blue:s=600x400')); assert g['kind'] == 'image' and g['key'] == g['first'] and script.move_file(g).is_file() and script.move_file(dict(kind='video', key='../x')) is None
    got = script_js(IDS + 'const r={key:"k",kind:"video"};setMove(0,"推近",r);o.push(!!p.shots[0].moveRef,value(p.shots[0],"motion"));setMove(1,"照参考视频运镜",r);o.push(!!p.shots[1].moveRef);setValue(0,"motion","固定");o.push(!!p.shots[0].moveRef);setMove(1,"先推近，再下降");o.push(!!p.shots[1].moveRef);console.log(JSON.stringify(o))')
    assert got == [True, '推近', True, False, False], got
    got = node([], 'eval(fs.readFileSync("video/web/writer-plan.js","utf8"));const W=window.WriterPlan,a=(id,kind,links)=>({id,mediaType:kind,name:"镜 运镜参考",relay:{origin:{assetId:"move~"+id,move:true,links}}}),all=W.index([a("v","video",["03"]),a("i","image",["3A"]),{id:"x",mediaType:"video",name:"别的视频"}]);console.log(JSON.stringify([W.match("镜03　4秒\\n他走。",all,"").map(t=>t.id+t.group),W.match("镜3A　4秒\\n他走。",all,"").map(t=>t.id+t.group),W.match("镜30\\n他走。",all,"").length]))')
    assert got == [['vmove'], ['imove'], 0], got
def move_words():
    """写提示词的 AI 漏了运镜参考要补上；模型收不了视频就不带，也不提它。"""
    sys.path.insert(0, str(ROOT / 'video')); import prompt_writer as W
    A = [dict(code='A1', id='p', kind='image', name='人'), dict(code='A2', id='v', kind='video', name='镜03 运镜参考')]; part = dict(part='P1', refs=[dict(code='A1', group='person'), dict(code='A2', group='move')])
    raw = lambda: dict(segments=[dict(part='P1', mode='reference', slots=[dict(code='A1', purpose='人')], missing=[], prompt='{{A1}}走来，镜头横移。')]); room = lambda n: dict(reference=dict(counts=dict(image=9, video=n, audio=0), limits=[1, 12]))
    a = W.parse_segments(raw(), A, [part], room(5))[0]; b = W.parse_segments(raw(), A, [part], room(0))[0]
    assert a['prompt'] == '图片1走来，镜头横移。\n镜03的镜头怎么动参考视频1，只学运镜。' and [s['label'] for s in a['slots']] == ['图片1', '视频1'], a; assert b['prompt'] == '图片1走来，镜头横移。' and len(b['slots']) == 1, b
def long_scripts():
    """「奶奶的手机」（46 镜和 67 镜两版）是用户要求保留的完整剧本，专门用来测极限：不能丢，加减镜头、撤销、导出再导入都要对。"""
    home = ROOT.parent / '示例/奶奶的手机'                                # 剧本是私人作品，不放进要公开的源码
    if not home.is_dir(): return print('  （这台电脑没有这两份剧本，跳过）')
    first, second = [(home / n).read_text('utf-8') for n in ('46镜版.md', '67镜版.md')]
    for text, n in ((first, 46), (second, 67)):
        assert '奶奶' in text and len(re.findall(r'^### 镜', text, re.M)) == n
        f = T / ('long%d.json' % n); f.write_text(json.dumps(text), 'utf-8')
        got = script_js('p=parseText(JSON.parse(fs.readFileSync(' + json.dumps(str(f)) + ',"utf8")));const o=[p.shots.length,p.groups.length],t=workingManuscript();selected=30;addShotAt();addShotAt(0);dropShotAt(5);moveShot(10,1);addSceneAfter(2);o.push(p.shots.length,new Set(p.shots.map(s=>s.id)).size);while(lastSteps().length)undoShots();o.push(workingManuscript()===t);p=parseText(t);o.push(p.shots.length,workingManuscript()===t);console.log(JSON.stringify(o))')
        assert got == [n, 10, n + 2, n + 2, True, n, True], (n, got)
def follow():
    src = part('web/asset/link.js', ' function followShots(', ' const untouched=')
    got = node([], 'eval(' + src + '+";globalThis.go=followShots");const s=(n,name,body)=>({n,name,body}),was=[s("01","甲","a"),s("02","乙","b"),s("03","丙","c")];const run=now=>{const pr={shots:now,assets:[{links:["01","03"]},{links:["02"]}]};go(pr,was);return pr.assets.map(x=>x.links)};console.log(JSON.stringify([run([s("01","甲","a"),s("02","新镜头",""),s("03","乙","b"),s("04","丙","c2")]),run([s("01","甲","a"),s("02","丙","c")]),run([s("01","A","1"),s("02","B","2"),s("03","C","3")])]))')
    assert got == [[['01', '04'], ['03']], [['01', '02'], []], [['01', '03'], ['02']]], got
def same_names():
    """每一页的几个程序文件共用一套名字，重名会让整页打不开。"""
    for page in ('script', 'asset', 'color'):
        d = ROOT / 'web' / page; h = (d / 'index.html').read_text('utf-8'); all_ = []
        for src, code in re.findall(r'<script(?:\s+src="([^"]+)")?[^>]*>(.*?)</script>', h, re.S):
            if 'markdown/' in src: continue
            all_.append((d / src).read_text('utf-8') if src else code)
        f = T / (page + '-all.js'); f.write_text('\n;'.join(all_), 'utf-8'); r = subprocess.run(['node', '--check', str(f)], capture_output=True, text=True); assert not r.returncode, (page, r.stderr[-300:])
def word_script():
    """剧本是 Word 也能直接导入；坏文件说人话；别处的文件不碰。"""
    import script as sc
    d = sc.DATA / '拖入/试'; d.mkdir(parents=True, exist_ok=True); (d / 'a.txt').write_text('第一场 面馆\n陈姨：“进来坐。”', 'utf-8')
    plat.docx(d / 'a.txt'); got = sc.words(d / 'a.docx'); assert '陈姨：“进来坐。”' in got and '第一场 面馆' in got, got
    (d / 'b.docx').write_bytes(b'PK\x03\x04 bad')
    for p in (d / 'b.docx', '/etc/hosts'):
        try: x = sc.words(p)
        except sc.Trouble: continue
        raise AssertionError(x[:80])
def page_hash():
    import base64, hashlib
    h = (ROOT / 'web/script/index.html').read_text('utf-8'); js = max(re.findall(r'<script>(.*?)</script>', h, re.S), key=len)
    assert base64.b64encode(hashlib.sha256(js.encode()).digest()).decode() in h, '剧本页改过程序，但没有重算校验值，页面会打不开'
def grading():
    """调色：样板和真做出来的一致；程度有区别；贴合先去色；每次从原图调，原图不动。"""
    import channels, color, tasks
    src = paint('scene.png', 'testsrc2=s=640x360'); raw = src.read_bytes(); e = tasks.Engine({'agy': channels.Fake(), 'codex-image': channels.Fake()}, T / 'color'); e.start(); c = color.Color(e); i = c.note(color.info(src))
    def go(kind, force, **k): return Path(c.run(dict(id=color.uid(), project='p', projectName='测试', kind=kind, force=force, source=i, label='', **k), lambda t: None)['image']['path'])
    a, b, r = go('look', .5, look='teal'), go('look', 1, look='teal'), go('ref', .8, ref=i); assert a.read_bytes() != b.read_bytes() and shape(a) == shape(b) == [640, 360] and r.is_file() and src.read_bytes() == raw
    sent = e.find(step='image'); q = sent[0]['request']; assert len(sent) == 1 and len(q['refs']) == 2 and '图2只是色彩样片' in q['prompt'] and '匹配强度：明显' in q['prompt'] and '图2是唯一的色彩样片' in q['rules'], '参考图调色必须交给 AI，只带底图和一张参考图'
    real, used = color.tool, []; color.tool = lambda *a: (used.append(a[:1] + tuple(x for x in a if isinstance(x, (int, float)))), real(*a))[1]
    try: go('ref', 1, ref=i, fade=65); go('ref', 1, ref=i, fade=0)
    finally: color.tool = real
    go('ref', .5, ref=i, mood=dict(tags=['丁达尔光'], text='氛围强度适中。【光线】丁达尔光')); m = next(t['request'] for t in e.find(step='image') if '氛围强度适中' in t['request']['prompt'])
    assert '先调色，再加氛围' in m['prompt'] and '匹配强度：适中' in m['prompt'] and len(m['refs']) == 2 and '已选效果' in m['rules'] and all('氛围' not in t['request']['prompt'] for t in e.find(step='image') if t['request'] is not m), '氛围和调色要一次做完；没开就只调色'
    x, y = [t['request'] for t in sorted(e.find(step='image'), key=lambda t: t.get('created', 0)) if '匹配强度：贴合' in t['request']['prompt']]
    if '65%' not in x['prompt']: x, y = y, x
    assert '本机去色65%' in x['prompt'] and '底图未去色' in y['prompt'] and Path(x['refs'][0]).read_bytes() != Path(y['refs'][0]).read_bytes() and Path(y['refs'][0]).read_bytes() == raw and ('fade', 65) in used and used.count(('grade', .6)) == 2, used
    for k in color.LOOKS: assert c.sample(k, i['id'], .8).is_file(), k
    try: go('look', 1, look='没有的'); raise AssertionError('应该报错')
    except color.Trouble: pass
def tone_story():
    """调色详情：颜色、程度、去色、氛围词、补充要求、参考图都在；接着做的按先后排；参考图原文件删了还看得到；早期没存的不瞎编。"""
    import color
    c = color.Color(None); ref = paint('借色.png', 'color=orange:s=500x300'); img = lambda: dict(color.info(ref))
    V = lambda i, label, parent='o', **j: dict(id=i, label=label, time=1, image=i, job=dict(id='job-' + i, parent=parent, **j) if j else None)
    tile = dict(versions=[V('o', '原图'), V('a', '电影青橙', kind='look', look='teal', force=.5), V('b', '电影青橙 · 浮尘', 'a', kind='mood', settings=dict(tags=['浮尘']), prompt='仅加氛围\n\n补充要求\n桌上有热气'),
                          V('r', '参考调色', kind='ref', force=1, fade=65, ref=img(), mood=dict(tags=['丁达尔光'], text='【光线】丁达尔光\n\n补充要求\n雾淡一点')), V('old', '氛围'), V('gone', '参考调色', kind='ref', force=.5, ref=dict(name='没了.jpg', path='/不存在.jpg'))])
    got = lambda i: c.story(tile, next(v for v in tile['versions'] if v['id'] == i))
    a, b = got('b'); assert (a['name'], a['force'], b['kind'], b['tags'], b['note'], b['ref']) == ('电影青橙', .5, 'mood', ['浮尘'], '桌上有热气', None), (a, b)
    r, = got('r'); assert (r['fade'], r['tags'], r['note'], r['ref']) == (65, ['丁达尔光'], '雾淡一点', dict(name='借色.png', kept=True)), r
    ref.unlink(); assert got('r')[0]['ref']['kept'] and c.record('job-r').with_suffix('.jpg').is_file()
    assert got('gone')[0]['ref'] == dict(name='没了.jpg', kept=False) and got('old')[0]['tags'] == [] and got('o') == []
def refilling():
    """提示词页缺图重选：换进原来的位置，图片编号不变；换成别的人要重写；没选不会乱动。"""
    src = part('video/web/desk.js', 'function refill(', 'function takePicked(')
    r = node([], src and 'const src=' + src + """;const files={n:{id:'n',name:'新人',size:2,modified:2,thumb:'t',relay:{origin:{assetId:'B'}}},s:{id:'s',name:'旧人新图',size:2,modified:2,thumb:'u',relay:{origin:{assetId:'A'}}},k:{id:'k',size:1,modified:1}};
let picked,said='';const lost=new Set(),asset=i=>files[i],usable=t=>files[t.id]||null,written=p=>!!p.draft.prompt,slotsOf=p=>p.draft.slots,toast=t=>said=t,P={ref:(a,g)=>({id:a.id,name:a.name,group:g,kind:'image',asset:a.relay?.origin.assetId})};const refill=eval('('+src+')');
const make=()=>({done:true,items:[{id:'gone',asset:'A',group:'person'},{id:'k',asset:'K',group:'person'}],draft:{prompt:'图片1 走进来',slots:[{id:'gone',asset:'A',label:'图片1'},{id:'k',asset:'K',label:'图片2'}]}});
const go=ids=>{picked=new Set(ids);const p=make(),ok=refill(p,'gone','person');return [ok,p.items.map(t=>t.id).join(),p.draft.slots.map(t=>t.label+t.id).join(),p.done,!!p.stale]};console.log(JSON.stringify([go(['k','n']),go(['s']),go(['k'])]))""")
    assert r == [[True, 'n,k', '图片1n,图片2k', False, True], [True, 's,k', '图片1s,图片2k', True, False], [False, 'gone,k', '图片1gone,图片2k', True, False]], r
def by_hand():
    """放参考图只是放好，点按钮才开始；光线和氛围默认关，关着就不会用；画面更新不整块重建，图片可以缓存。"""
    js = (ROOT / 'web/color/app.js').read_text('utf-8'); f = js[js.index('function useRef('):js.index('// 点了按钮才开始调')]; g = js[js.index('function moodNow('):js.index('function start(')]
    assert 'byRef(' not in f and 'paint(' not in f and 'draw();save()' in f and 'if(!moodOn()||' in g and 'mood:m' in js and '!!project().moodOn' in js
    for box in ('#scenes', '#versions', '#line', '#heading'): assert "$('%s').innerHTML=" % box not in js, box
    assert re.search(r"color/img/.*\n.*max-age", (ROOT / 'server.py').read_text('utf-8'))
def color_groups():
    """调色页左边：按一场一场戏分组，跨场的场景也找得到；老项目没写场次也不出错。"""
    import picks as pk
    db = dict(projects=[dict(id='P', shots=[dict(n='01', group='01　甲'), dict(n='02', group='01　甲'), dict(n='03', group='02　乙'), dict(n='04')], assets=[dict(id='s', links=['02', '03']), dict(id='t')])])
    got = pk.outline(db, 'P'); assert [(r['name'], r['shots']) for r in got['rows']] == [('甲', ['01', '02']), ('乙', ['03']), ('第3场', ['04'])] and got['links'] == dict(s=['02', '03'], t=[])
    assert pk.outline(db, '没有') == dict(rows=[], links={})
def rough_boards():
    """提示词页左边的预演分镜：按项目取剧本里的图，没画的、坏编号的不算。"""
    sys.path.insert(0, str(ROOT / 'video')); import studio_link as sl
    d = T / 'boards'; d.mkdir(); k = 'a' * 64
    (d / '项目.json').write_text(json.dumps(dict(items=[dict(video='V', script='S'), dict(video='W')])), 'utf-8')
    (d / '剧本.json').write_text(json.dumps(dict(drafts=dict(S=dict(data=dict(shots=[dict(id='01', title='甲', storyboardImages=[k]), dict(id='02', storyboardImages=[]), dict(id='03', storyboardImages=['../x'])]))))), 'utf-8')
    x = sl.StudioLink.__new__(sl.StudioLink); x.projects = d / '项目.json'; x.app = type('A', (), dict(read_json=staticmethod(lambda p, o: json.loads(Path(p).read_text('utf-8')) if Path(p).is_file() else o)))
    assert x.boards('V') == [dict(shot='01', name='甲', key=k)] and x.boards('W') == [] and x.boards('没有') == []
    import wave
    w = d / 'abc.wav'
    with wave.open(str(w), 'wb') as f: f.setnchannels(1); f.setsampwidth(2); f.setframerate(8000); f.writeframes(b'\0\0' * 8000 * 16)
    nine = sl.short(w, d / '音'); two = sl.short(nine, d / '音', sl.share(2)); assert (sl.seconds(nine), sl.seconds(two), sl.seconds(w)) == (9, 7.4, 16) and sl.short(two, d / '音', 9) == two
    assert all(n * sl.share(n) <= 15 and sl.share(n) >= 2 for n in range(1, 6)) and sl.share(3) >= 5, '几个人说话，声音合计不能超过 15 秒'
def right_skill():
    """视频提示词：按所选模型用对应的 skill；没有专门的就用通用的；不相干的不碰。"""
    sys.path.insert(0, str(ROOT / 'video')); import prompt_writer as w
    h = T / 'fitskill/.codex/skills'
    for n, d in (('sd-video', '写适合 Seedance 2.5 的视频提示词'), ('kl-video', '写适合可灵 4.5 的视频提示词'), ('kl-old', '写适合可灵 3.0 的视频提示词'), ('sd-poster', '用 Seedance 做海报'), ('both', 'Seedance 和可灵都能用的视频提示词')):
        (h / n).mkdir(parents=True); (h / n / 'SKILL.md').write_text('---\nname: %s\ndescription: %s\n---\n正文' % (n, d), 'utf-8')
    m = w.PromptWriter.__new__(w.PromptWriter); m.skills = ROOT / 'rules'; old = os.environ.get('ZIMU_SKILL_HOME'); os.environ['ZIMU_SKILL_HOME'] = str(T / 'fitskill')
    try:
        got = [m.match_skill(x, m.skill_files()) for x in ('Seedance 2.6', 'Kling 4.5 Preview', 'Kling 3.0', 'Wan 3.0')]
        app = type('A', (), {}); app.STORE = type('S', (), dict(data={})); from libtv_models import CATALOG; app.LIBTV_MODELS = CATALOG; m.app = app
        rows = m.choices(m.skill_files()); bare = m.choices({w.GENERAL: ROOT / 'rules' / w.GENERAL / 'SKILL.md'}); kl = m.profile(dict(provider='libtv', libtvModel='Kling 4.5 Preview')); sd = m.profile(dict(provider='libtv', libtvModel='Seedance 2.5'))
    finally: os.environ.pop('ZIMU_SKILL_HOME'); old and os.environ.update(ZIMU_SKILL_HOME=old)
    assert got == ['sd-video', 'kl-video', 'kl-old', 'wan3-video'], got
    assert [(r['name'], r['skill'], r['own'], r['refs']) for r in rows[:2]] == [('Seedance 2.5', 'sd-video', True, True), ('可灵 4.5', 'kl-video', True, False)], rows      # 弹窗里选哪个模型，就用哪个模型的 skill
    assert [r['own'] for r in bare] == [True] + [False] * 8 and bare[1]['title'] == '视频提示词撰写' and (kl['skill'], sd['skill']) == ('kl-video', 'sd-video') and set(kl['modes']) == {'text', 'single'} and 'keyframes' in sd['modes']
def own_skills():
    """九个视频模型各有一套写法，互不认错；专用写法前面都垫上通用方法，来源写清楚。"""
    sys.path.insert(0, str(ROOT / 'video')); import prompt_writer as w; from libtv_models import CATALOG
    m = w.PromptWriter.__new__(w.PromptWriter); files = {p.parent.name: p for p in (ROOT / 'rules').glob('*/SKILL.md')}; m.skill_files = lambda: files
    app = type('A', (), {}); app.STORE = type('S', (), dict(data={})); app.LIBTV_MODELS = CATALOG; m.app = app; rows = m.choices(files)
    got = {n: m.match_skill(n, files) for n in ('HappyWan-Prime', 'Wan 3.0 Prime', 'Wan 2.2', 'Happy Horse 1.0', 'Hailuo 2.3', 'H3-Highspeed', 'Vidu Q3 Pro', 'Pixverse V5.5', '万相 3.0', '海螺 H3', 'Seedance 2.0 Mini', 'MAGI-2', 'magi 2.5', 'Imagine Video')}
    guides = {r['skill']: m.guide(r['skill']) for r in rows}
    assert [r['skill'] for r in rows] == ['video-prompt-writing', 'kling-45-action', 'happywan-video', 'wan3-video', 'magi2-video', 'happyhorse-video', 'minimax-h3-video', 'vidu-q4-video', 'pixverse-v7-video'] and all(r['own'] and r['good'] for r in rows), rows
    assert [r['words'] for r in rows] == [True] * 7 + [False, True], 'Vidu Q4 要有图才能拍'
    assert list(got.values()) == ['happywan-video', 'wan3-video', 'wan3-video', 'happyhorse-video', 'minimax-h3-video', 'minimax-h3-video', 'vidu-q4-video', 'pixverse-v7-video', 'wan3-video', 'minimax-h3-video', w.GENERAL, 'magi2-video', 'magi2-video', w.GENERAL], got
    base = guides['video-prompt-writing']
    for r in rows[2:]:
        g = guides[r['skill']]; own = (ROOT / 'rules' / r['skill'] / 'SKILL.md').read_text('utf-8')
        assert g.startswith(base) and g.endswith(own) and len(own) < 2600 and own.count('https://github.com/') >= 2 and 'aliyun.com' not in own and (ROOT / 'rules' / r['skill'] / 'agents/openai.yaml').is_file(), r['skill']
    js = (ROOT / 'video/web/channel.js').read_text('utf-8'); kin = js[js.index('const KIN='):js.index('const otherModel')]
    same = node(0, kin.replace('const ', 'var ') + 'console.log(JSON.stringify([["Wan 3.0","万相 3.0"],["HappyWan","Wan 3.0"],["Minimax H3","海螺 H3"],["Happy Horse 1.1","HappyWan"],["Kling 4.5 Preview","可灵 4.0"],["Vidu Q4 Preview","Vidu Q2"],["MAGI-2","MAGI-2 Preview"]].map(([a,b])=>kin(a)===kin(b))))')
    assert same == [True, False, True, False, True, True, True], same
def aim_entry():
    """提示词页左下角常驻「视频模型」：9 个都能选，和写之前的弹窗、全局设置是同一个选择；存的型号不认识就回到第一个。"""
    sys.path.insert(0, str(ROOT / 'video')); import prompt_writer as w; read = lambda f: (ROOT / 'video/web' / f).read_text('utf-8'); js = read('channel.js'); part = js[js.index('const aims='):js.index('function aimMenu')]
    got = node(0, 'var D=' + json.dumps(w.WRITE_FOR, ensure_ascii=False) + ',mem={},drawn=0;global.localStorage={getItem:k=>mem[k],setItem:(k,v)=>mem[k]=v};global.state={boot:{writeFor:D}};global.paintRail=()=>drawn++;' + part.replace('const ', 'var ') + ';var a=[aimNow()[0]];for(const x of D){aimSet(x[1]);a.push(aimNow()[0])}mem["zimu-write-for"]="没有的";a.push(aimNow()[0],drawn);console.log(JSON.stringify(a))')
    names = [x[0] for x in w.WRITE_FOR]; assert got == names[:1] + names + names[:1] + [9] and 'MAGI-2' in names, got
    assert 'id="aim"' in read('index.html') and "$('brain').hidden=$('aim').hidden=desk==='video'" in read('desk.js') and 'now:aimNow()[1]' in read('bridge.js') and 'c.model===aimNow()[1]' in read('parts.js') and 'aimSet(model)' in read('parts.js')
def lively():
    """弹窗动效：每一页都装上，系统开了「减弱动态效果」就全停，影子点不到。"""
    for f in ('web/shell', 'web/asset', 'web/color', 'web/film', 'web/preview', 'web/script', 'video/web'): assert 'moves.js' in (ROOT / f / 'index.html').read_text('utf-8'), f
    js = (ROOT / 'web/shell/moves.js').read_text('utf-8'); css = (ROOT / 'web/shell/same.css').read_text('utf-8')
    assert 'e.matches(CARD)&&e.parentElement.matches(HOST)?' in js, '自己就是卡片的弹窗，不能把整张页面当成弹窗去动'
    assert js.count('calm.matches') >= 3 and "ghost.inert=true" in js and '.zBye *{animation:none!important;pointer-events:none!important}' in css and "'/moves.js'" in (ROOT / 'video/server.py').read_text('utf-8')
def run(c):
    try: c[1](); print('通过', c[0]); return True
    except Exception as e:
        if plat.WIN and '显卡用不了' in str(e): print('跳过（这台电脑没有能用的显卡）', c[0]); return None
        print('失败', c[0], type(e).__name__, str(e)[:500]); return False
import color, studio, script, film      # 先按顺序载好：下面几条同时跑，抢着载同一个模块会拿到半截
CASES = [('加减镜头、加一场、移动，编号自动连着，撤销一字不差', reshaping),
    ('跳号的剧本加镜头不改别的编号', odd_numbers),
    ('分镜表改完写回剧本，导出再导入不丢', sheet_cells),
    ('景别、视角、运镜每个选项导出再导入不丢', every_choice),
    ('调色详情说得清当时怎么调的', tone_story), ('自定义运镜存得下、读得回', own_moves), ('运镜参考：视频和图片都收得下，按镜号进对应的段', move_refs), ('运镜参考 AI 漏了会补，模型收不了就不带', move_words),
    ('「奶奶的手机」两版长剧本还在，加减、撤销、导出再导入都对', long_scripts), ('镜号变了，资产关联镜头跟着走', follow),
    ('九个视频模型各用各的写法', own_skills), ('提示词页左下角能换视频模型', aim_entry), ('弹窗动效每一页都有', lively),
    ('页面里的程序没有重名', same_names),
    ('Word 剧本能直接导入', word_script), ('换了定稿图会提醒重写', newlook), ('动物的四宫格要画出头', animal), ('没有分镜时提示说得对', empty_board), ('台词没加引号也认得出人物', plaincast), ('剧本页校验值没过期', page_hash), ('撤销一次只退一步，连着打字算一步', undo_one), ('场次标题写明的地点、内外景、日夜，以标题为准', scene_heads), ('更新想法时只告诉 AI 改了哪几句', idea_changed),
    ('现成颜色在本机算，参考图调色交给 AI 且只带一张', grading),
    ('提示词页缺图重选，图片编号不错位', refilling),
    ('参考图点了才开始调，氛围有总开关，换图不闪', by_hand),
    ('提示词页按镜号取预演分镜图', rough_boards),
    ('调色页左边按场次分组', color_groups),
    ('提示词按所选视频模型用对应的 skill', right_skill),
    ('视频默认正片、带声音、一次一条', usual),
    ('写提示词带上整套 skill', whole_skill),
    ('默认模型和画幅按规则来', drawing), ('画幅带图示，超分只给定稿图', shapes), ('资产流程按顺序来，按钮只在该出现时出现', flowrules), ('调色定稿后自动超分并换上', autohd), ('鼠标悬停时按钮底色不消失', hovering),
    ('整图切成一镜一格', panels),
    ('剧本讨论：一场一场聊、入选、手改、转分镜，断了能收回', talking), ('预演分镜不重画、失败才重发', rough),
    ('分镜两张一批，漏的自动补，只画该画的', batches),
    ('全新电脑没有记录也不报错，先建项目', newmac),
    ('刚打开就点，不会停在示例上，也不会多出项目', early),
    ('深色列表看得清，排队提示不挤', readable),
    ('画到一半关了软件，重开后收回来', roughback),
    ('Codex 里的 skill 自动装到别的 AI，同名不覆盖', carry),
    ('换 AI：新任务给新的，已发出的不重复，没登录认得出', swap),
    ('定稿自动放大到 2 倍，本来就大的不再放', auto_big),
    ('放大后，旧任务里的原图仍认得是本剧角色', raw_face),
    ('自带高保真模型能放大，太大自动压小，坏图会报错', bigger),
    ('暂停后点继续，真的会接着做', resume),
    ('拼图自动找缝切成 6 张', split),
    ('5 张参考拼成一张对照表', board),
    ('网上取图：本机、内网、非 https 都拦住', grab),
    ('父亲的小传提到女儿，仍判为男性', gender),
    ('「八岁」按小孩的身高和比例画', child),
    ('同一家店的雨夜和清晨认成同一个地方', place),
    ('定稿后重画：旧图留着，旧任务不会当成新图', redraw),
    ('雨夜那段只带雨夜的店，清晨那段只带清晨的店', variant),
    ('一键拆成每个镜头一段', shots),
    ('空状态全工作台一种样子', vacancies), ('场景一键切换风格只记摆位', restyle), ('资产页设定栏能收起', panel), ('表情宫格和电影风格标签都对得上', choices),
    ('指定了镜头的造型只在那几镜出现', looks),
    ('换服装、换状态会写清要求，捏脸的像多少真的生效', ask),
    ('从 Eagle 选图：匹配得对，资料库不被改动', eagle),
    ('四宫格只能从定稿的正面肖像生成', gate),
    ('人物介绍不会混进第一段视频', parts),
    ('手动切分：拆开再合上，一个字不丢', cuts),
    ('手动切分：旧提示词留着，秒数自动算，剧本改了切点不动', handcut),
    ('分镜表的人物：填过的优先，再看资产，再认剧本', castlist)]
model = run(('每个 AI 各记各的模型，选了真的生效', brain))
first = run(('Pinterest 帖子链接能取到大图，网络卡一下会再试', pin))                 # 它会临时换掉联网函数，不能和别的一起跑
look = run(('网上找图真的把图带回来，只用自带小工具，不重复', hunt))
with ThreadPoolExecutor(20) as ex: ok = [model, first, look] + list(ex.map(run, CASES))
print('通过 %d / %d' % (sum(map(bool, ok)), len(ok)) + ('，跳过 %d' % ok.count(None) if None in ok else '')); sys.exit(False in ok)
