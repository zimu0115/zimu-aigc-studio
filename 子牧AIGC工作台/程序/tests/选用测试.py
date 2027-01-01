"""选用规则：人物道具定稿直接进视频；场景要在调色页再定稿一次才进；换定稿、删版本、丢文件都不会用错图。"""
import sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import picks
T = Path(tempfile.mkdtemp()); (T / '素材').mkdir()
def file(n): p = T / n; p.write_bytes(b'x'); return str(p)
for n in ('a.png', 'b.png', 'c.png'): file('素材/' + n)
item = lambda i, f, **k: dict(dict(id=i, file=f, kind='候选', output='人物四宫格'), **k)
hero = dict(id='H', name='林夏', type=0, links=['01'], final='h1', items=[item('h1', 'a.png'), item('h2', 'b.png')])
room = dict(id='R', name='咖啡馆', type=1, tier='主要', links=[], final='', items=[item('r1', 'c.png'), item('r2', 'b.png')])
A = dict(projects=[dict(id='P', name='戏', assets=[hero, room])])
orig = dict(id='v0', image='i0', label='原图', time=1); warm = dict(id='v1', image='i1', label='调色', time=2); cold = dict(id='v2', image='i2', label='调色', time=3)
C = dict(images=[dict(id='i%d' % n, name='x', path=file('c%d.png' % n)) for n in range(5)], assets=[dict(id='t', project='C', name='咖啡馆', relay=dict(assetId='R', itemId='r1', type=1), versions=[orig, warm, cold])])
def now(): return {p['name']: Path(p['path']).name for p in picks.picks(A, 'P', C, 'C', T / '素材')}
def left(): r = picks.progress(A, 'P', C, 'C'); return r['people'], r['scenes'], r['graded'], r['waiting']
n = 0
def check(what, got, want):
    global n; n += 1; print('通过' if got == want else '失败', what, '' if got == want else (got, want)); assert got == want
check('人物定稿直接进视频，场景没定稿不进', now(), {'林夏': 'a.png'})
check('进度：场景还没定稿', left(), ([1, 1], [0, 1], 0, 0))
room['final'] = 'r1'; check('场景只在资产页定稿、没调色定稿，不进视频', now(), {'林夏': 'a.png'})
check('进度：有 1 个场景等调色', left(), ([1, 1], [1, 1], 0, 1))
def toned(): return {k: Path(im['path']).name for k, (v, im) in picks.tones(A, 'P', C, 'C').items()}
check('没调色定稿，资产定稿显示原来那张', toned(), {})
warm['star'] = True; check('调色定稿后，资产定稿换成调好色的', toned(), {'r1': 'c1.png'}); check('调色页定稿哪版就用哪版', now(), {'林夏': 'a.png', '咖啡馆': 'c1.png'})
check('进度：场景已调好', left(), ([1, 1], [1, 1], 1, 0))
warm['star'] = False; orig['star'] = True; check('不想调色，把原图定稿，用资产原图', now()['咖啡馆'], 'c.png'); check('原图定稿，资产页也还是原图', toned(), {})
orig['star'] = False; warm.update(star=True, removed=True); check('定稿的版本删掉后不会偷偷换别的版本', '咖啡馆' in now(), False)
orig.update(star=True, before='i0', image='i1'); warm['star'] = False; check('原图定稿后又超分，视频用超分后的', now()['咖啡馆'], 'c1.png'); orig.pop('before'); orig.update(image='i0', star=False)
warm['removed'] = False; room['final'] = 'r2'; check('换了场景定稿，旧图的调色版不会误用', '咖啡馆' in now(), False); room['final'] = 'r1'
hero['final'] = 'h2'; check('换了人物定稿，跟着换', now()['林夏'], 'b.png')
hero['final'] = ''; check('取消定稿就移出', '林夏' in now(), False)
hero['portraitFinal'] = 'h1'; hero['items'][0]['output'] = '正面肖像'; check('只定了肖像还不进视频，要等四宫格', '林夏' in now(), False)
check('只定了肖像，进度仍提醒差四宫格', left()[0], [0, 1])
hero['items'][0]['archived'] = True; check('收起的图不会进视频', '林夏' in now(), False); hero['items'][0]['archived'] = False
hero['items'][0]['output'] = '人物四宫格'; hero['final'] = 'h1'
C['assets'].append(dict(id='h', project='C', name='林夏', relay=dict(assetId='H', itemId='h1', type=0), versions=[dict(id='x0', image='i3', label='原图'), dict(id='x1', image='i4', label='调色')]))
check('人物调了色但没定稿，仍用原图', now()['林夏'], 'a.png'); C['assets'][-1]['versions'][1]['star'] = True; check('人物调色版定稿后用调色版', now()['林夏'], 'c4.png')
Path(C['images'][1]['path']).unlink(); check('调色文件丢了，场景回到待定稿，不塞错图', '咖啡馆' in now(), False)
C['assets'].append(dict(id='u', project='C', name='雨景', versions=[dict(id='v9', image='i3', label='原图', time=1, star=True)])); check('调色页自己导入并定稿的也进', now().get('雨景'), 'c3.png')
check('没绑调色项目时只有人物', set(p['name'] for p in picks.picks(A, 'P', C, None, T / '素材')), {'林夏'})
C['images'][3:] = C['images'][3:]; hero.update(final='h2', portraitFinal='h1', links=['01', '02', '03'], looks=[dict(id='L1', name='淋湿', links=['02'], final='h3'), dict(id='L2', name='受伤', links=[], final='h4'), dict(id='L3', name='没定稿', links=['03'], final='')])
hero['items'] += [item('h3', 'a.png', look='L1'), item('h4', 'c.png', look='L2')]
def looks(): return {o['name']: (o['links'], bool(o.get('extra'))) for o in picks.finals(A, 'P') if o['type'] == 0}
check('同一个人的新造型：各交一张，指定的镜头归它，平时那张让出来', looks(), {'林夏': (['01', '03'], False), '林夏（淋湿）': (['02'], True), '林夏（受伤）': ([], True)})
hero['items'][-2].update(output='正面肖像'); check('换了表情的头肩图和平时的四宫格，那一镜两张都带', (looks()['林夏'][0], looks()['林夏（淋湿）'][0]), (['01', '02', '03'], ['02'])); hero['items'][-2].update(output='人物四宫格')
L1 = hero['looks'][0]; L1.update(kind='state', face='h3', final='h9'); hero['items'].append(dict(hero['items'][-2], id='h9', file='h9.jpg', output='人物四宫格')); hero['items'][-3].update(output='正面肖像')
check('状态也做了四宫格，那一镜就用它，平时那张让出来', (looks()['林夏'][0], looks()['林夏（淋湿）']), (['01', '03'], (['02'], True)))
hero['looks'][1].update(kind='outfit', links=['02']); check('同一镜又换了衣服：衣服用服装那张，状态只出一张脸', (looks()['林夏（受伤）'][0], looks()['林夏（淋湿）'][0], looks()['林夏（淋湿的脸）']), (['02'], [], (['02'], True)))
hero['looks'][1].update(links=[]); L1.update(final='没了'); check('状态的四宫格不见了，退回用头肩图', looks()['林夏（淋湿）'], (['02'], True)); hero['looks'][1].pop('kind'); L1.pop('kind'); L1.pop('face'); L1.update(final='h3'); hero['items'].pop(); hero['items'][-2].update(output='人物四宫格')
check('造型不重复算人数', left()[0], [1, 1]); hero['items'][-2]['archived'] = True; check('造型的图收起后，镜头还给平时那张', looks()['林夏'], (['01', '02', '03'], False))
hero['final'] = hero['portraitFinal'] = ''; check('平时那张没定稿，造型不单独进视频', looks(), {}); hero.update(final='h2', looks=[])
import re; from asset import RATIO
page = re.search(r"presetRatio=key=>\(\{(.*?)\}\)", (Path(__file__).resolve().parents[1] / 'web/asset/app.js').read_text('utf-8'))[1]
check('页面写的画幅和真正出图的一致', {k: RATIO.get(k) for k, _ in re.findall(r"(\w+):'(\d+∶\d+)'", page)}, {k: v.replace('∶', ':') for k, v in re.findall(r"(\w+):'(\d+∶\d+)'", page)})
# 同一项资产定稿好几张：都交出去，名字分得开，镜头跟着第一张；撤掉一张就少一张
A2 = dict(projects=[dict(id='P', name='戏', work=[dict(id='J', request=dict(extensionFrom='m1'))], assets=[
    dict(id='M', name='阿远', type=0, links=['01'], final='m2', portraitFinal='m1', more=['m3', 'm1', '没有了'], items=[item('m1', 'a.png', output='正面肖像'), item('m2', 'b.png', job='J'), item('m3', 'a.png', output='正面肖像')]),
    dict(id='Q', name='码头', type=1, links=['01'], final='q1', more=['q2', 'q3'], items=[item('q1', 'a.png'), item('q2', 'b.png'), item('q3', 'c.png', archived=True)]),
    dict(id='K', name='怀表', type=2, links=[], final='k1', more=['k2'], items=[item('k1', 'a.png'), item('k2', 'b.png')])])])
def many(): return [(o['name'], o['itemId'], o['links']) for o in picks.finals(A2, 'P')]
check('一项资产定稿几张就交几张；已经画成四宫格的肖像不重复交，收起的不算', many(), [('阿远', 'm2', ['01']), ('阿远 2', 'm3', ['01']), ('码头', 'q1', ['01']), ('码头 2', 'q2', ['01']), ('怀表', 'k1', []), ('怀表 2', 'k2', [])])
check('每张各有自己的编号', len({o['assetId'] for o in picks.finals(A2, 'P')}), 6)
def tile(i, a, s): return dict(id='t' + i, project='C', relay=dict(assetId=a, itemId=i, type=1), versions=[dict(id='v' + i, image='i0', label='原图', star=s)])
C2 = dict(images=[dict(id='i0', name='x', path=file('d0.png'))], assets=[tile('q1', 'Q', True), tile('q2', 'Q~pq2', False)])
def go(): return {p['name'] for p in picks.picks(A2, 'P', C2, 'C', T / '素材')} & {'码头', '码头 2'}
check('同一个场景的几张，各自在调色页定稿才进视频', go(), {'码头'}); check('还有一张等调色', picks.progress(A2, 'P', C2, 'C')['waiting'], 1)
C2['assets'][1]['versions'][0]['star'] = True; check('都定稿了就都进', go(), {'码头', '码头 2'})
Q = A2['projects'][0]['assets'][1]; Q.update(final='q2', more=[]); check('第一张撤掉、第二张顶上，调好的颜色还认得', (go(), picks.progress(A2, 'P', C2, 'C')['waiting']), ({'码头'}, 0))
# 外面拖进来的图归到资产以后：只在调色页放大过、没改颜色的，资产页也要显示放大后的那张
C3 = dict(images=[dict(id='i0', name='x', path=file('d0.png'))], assets=[tile('q2', 'Q', True)]); V3 = C3['assets'][0]['versions'][0]
check('原图定稿、没动过，资产页照旧用自己的图', set(picks.tones(A2, 'P', C3, 'C')), set()); V3.update(before='旧', hd=2); check('在调色页放大过，资产页跟着换', set(picks.tones(A2, 'P', C3, 'C')), {'q2'})
print('共 %d 项全部通过' % n)
