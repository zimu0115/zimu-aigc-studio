"""成果文件夹：自动分类、只存一份、换总位置、删除项目。只用临时文件夹，不碰真实数据，也不碰废纸篓。"""
import hashlib, json, os, shutil, subprocess, sys, tempfile
from pathlib import Path
sys.path.append(str(Path(__file__).resolve().parent)); import plat
ROOT = Path(__file__).resolve().parents[1]; T = Path(tempfile.mkdtemp(prefix='zimu-store-')).resolve(); os.environ.update(ZIMU_HOME=str(T / 'home'), ZIMU_OUT=str(T / 'out')); sys.path.insert(0, str(ROOT))
def paint(name, graph): f = T / name; subprocess.run([plat.FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', graph, '-frames:v', '1', str(f)], check=True); return f
def sharpened():
    """高清超分：没确认前不进成果；确认后顶替原位置、名字带倍数，旧图用原名进「超分前原图」；换回去也跟着还原。"""
    import results; from core import DATA, write
    f = {k: paint('hd_%s.png' % k, 'testsrc2=s=%s' % z) for k, z in (('small', '64x36'), ('big', '128x72'))}; v = dict(id='v', image='small', label='暖调胶片', star=True); t = dict(id='t', image='big', label='高清 2 倍', trial='v')
    p = dict(id='HD', name='超分', color='C'); at = lambda: {x.relative_to(d).as_posix(): x.stat().st_size for x in sorted(d.rglob('*.png'))}
    def go(): write(DATA / '调色.json', dict(projects=[dict(id='C')], images=[dict(id=k, path=str(x)) for k, x in f.items()], assets=[dict(id='a', project='C', name='灯塔', versions=[v, t])])); return results.sync(p)
    small, big = (f[k].stat().st_size for k in ('small', 'big')); d = go() / '3 调色'; name = '定稿/灯塔_暖调胶片.png'
    assert at() == {name: small}, at()
    hd = '定稿/灯塔_暖调胶片 ×2.png'; v.update(image='big', before='small', hd=2); t['removed'] = True; go(); assert at() == {hd: big, '超分前原图/灯塔_暖调胶片.png': small}, at(); assert results.twin(p, f['big']) == d / hd and results.twin(p, f['small']) == d / '超分前原图/灯塔_暖调胶片.png'
    v.update(image='small'); v.pop('before'); v.pop('hd'); go(); assert at() == {name: small}, at(); (DATA / '调色.json').unlink()
def rows(d): return sorted(f.relative_to(d).as_posix() for f in d.rglob('*') if f.is_file() and f.name != '.DS_Store')
def cast(final, pid='A', files='ab', name='小夏'):
    from core import DATA, write
    db = json.loads((DATA / '资产.json').read_text()) if (DATA / '资产.json').is_file() else dict(projects=[]); db['projects'] = [x for x in db['projects'] if x['id'] != pid]
    items = [dict(id=k, file=NM[k] + '.png', kind='候选', output='人物四宫格') for k in files]; items[0]['raw'] = NM['c'] + '.png'
    db['projects'].append(dict(id=pid, name=pid, assets=[dict(id='x', type=0, name=name, final=final, items=items + [dict(id='r', file=NM['d'] + '.png', kind='参考')])])); write(DATA / '资产.json', db)
NM = {}
def stock():
    from core import DATA
    pic = paint('role.png', 'testsrc2=s=64x64'); NM.update({n: hashlib.sha256(pic.read_bytes() + n.encode()).hexdigest()[:32] for n in 'abcdef'}); (DATA / '素材').mkdir(parents=True, exist_ok=True)
    for n in 'abcdef': (DATA / '素材' / (NM[n] + '.png')).write_bytes(pic.read_bytes() + n.encode())
WANT = ['1 剧本/剧本.md', '2 资产/参考图/人物/小夏_02.png', '2 资产/定稿/人物/小夏_人物四宫格.png', '2 资产/资产清单.md', '2 资产/过程图/人物/小夏_人物四宫格_01.png', '2 资产/过程图/人物/小夏_人物四宫格_超分前.png', '4 提示词/全部提示词.md', '4 提示词/第01段 回家.txt']
def outcome():
    """成果文件夹：定稿、参考图、过程图分好；和软件用的是同一个文件；状态一变跟着挪；用户改过、自己放的不动；读不到存档不清空。"""
    import results; from core import DATA, OUT, write
    stock(); write(DATA / '剧本.json', dict(drafts=dict(S=dict(data=dict(sourceText='# 甲\n原稿', shots=[]))))); cast('a')
    write(DATA / '视频/编辑内容.json', {'writerScriptV2:V': json.dumps(dict(parts=[dict(text='### 镜01　00:00｜回家\n', done=True, draft=dict(prompt='一条提示词', duration=4, slots=[]))]))})
    p = dict(id='P', name='甲/乙', script='S', asset='A', video='V'); d = results.sync(p); assert rows(d) == WANT and d.parent == results.HOME / results.NAME, rows(d)
    hero = d / WANT[2]; raw = lambda k: DATA / '素材' / (NM[k] + '.png'); assert hero.samefile(raw('a')) and (d / WANT[1]).samefile(raw('d')), '应该只存一份'
    assert results.twin(p, raw('a')) == hero; write(DATA / '项目.json', dict(current='P', items=[p])); assert results.visible(raw('d')) == d / WANT[1]; copy_ = T / '任务里的.png'; copy_.write_bytes(raw('a').read_bytes()); assert results.visible(copy_) == hero, '任务里的图要指到成果文件夹'
    note = results.ledger(p, d); hero.unlink(); hero.write_bytes(raw('a').read_bytes()); os.utime(hero, ns=(1, 1)); db = json.loads(note.read_text()); db[WANT[2]]['mark'] = results.stamp(hero); write(note, db); results.sync(p); assert hero.samefile(raw('a')), '旧版本另存的那一份要换成同一个'
    cast('b'); results.sync(p); assert hero.read_bytes().endswith(b'b') and rows(d) == WANT, '换定稿后没跟着换'
    cast(None); results.sync(p); assert not hero.exists() and len(list((d / '2 资产/过程图/人物').iterdir())) == 3 and raw('b').is_file(), '取消定稿后要挪进过程图'
    cast('a'); results.sync(p); (d / '我的笔记.txt').write_text('别动'); (d / WANT[0]).write_text('我改过'); hero.unlink(); hero.write_bytes(b'mine')
    write(DATA / '剧本.json', dict(drafts=dict(S=dict(data=dict(sourceText='新稿', shots=[]))))); cast('b'); results.sync(p)
    assert (d / WANT[0]).read_text() == '我改过' and (d / '1 剧本/剧本_2.md').read_text() == '新稿' and hero.read_bytes() == b'mine' and (d / '我的笔记.txt').is_file(), '动了用户改过的文件'
    before = rows(d); (DATA / '资产.json').write_text('坏了'); results.sync(p); assert rows(d) == before, '存档读不到时不能清空成果'
    q = dict(id='Q', name='乙', script='S'); results.sync(q); had = rows(results.base_of(q)); (OUT / '乙/预演').mkdir(parents=True); (OUT / '乙/预演/预演-1.mp4').write_bytes(b'v')
    results.rename(q, '新名字'); to = results.base_of(q); assert to.name == '新名字' and rows(to) == had, '改名后成果文件夹没跟着改'
    results.rename(q, '再改一次'); to = results.sync(q); assert rows(to) == sorted(had + ['1 剧本/预演视频/预演-1.mp4']), '改名后重复整理或丢了预演 %s' % rows(to)
    r = dict(id='R', name='丙', folder=str(T / '外面')); results.rename(r, '丁'); assert r['folder'] == str(T / '外面') and r['first'] == '丙', '旧版本单独指定的文件夹不该动'
    clean()
def clean():
    import results; from core import DATA, OUT
    for d in (results.HOME / results.NAME, DATA / '成果记录', DATA / '素材', OUT): shutil.rmtree(d, ignore_errors=True)
    for n in ('资产', '剧本', '项目', '调色'): (DATA / (n + '.json')).unlink(missing_ok=True)
class Shelf:
    def __init__(self, *items): self.save(dict(current=items[0]['id'], items=list(items), root=''))
    def load(self): from core import DATA; return json.loads((DATA / '项目.json').read_text())
    def save(self, db): from core import DATA, write; write(DATA / '项目.json', db)
    def edit(self, fn): db = self.load(); r = fn(db); self.save(db); return r
def moving():
    """换总位置：迁移就整个搬走，自己放的也一起；不迁移就旧的留下、新的存新位置，以后还能再搬到一起；出错放回原处。"""
    import results; from core import DATA, OUT, write
    stock(); write(DATA / '剧本.json', dict(drafts=dict(S=dict(data=dict(sourceText='原稿', shots=[]))))); cast('a'); cast('e', 'B', 'ef', '阿远')
    apart = T / '单独的'; (apart / '2 资产').mkdir(parents=True); (apart / '别的事.txt').write_text('x')
    s = Shelf(dict(id='P', name='甲', script='S', asset='A'), dict(id='Q', name='乙', asset='B', folder=str(apart))); get = lambda k: next(p for p in s.load()['items'] if p['id'] == k)
    for k in 'PQ': results.sync(get(k))
    old = results.base_of(get('P')); (old / '我的笔记.txt').write_text('别动'); a, b = rows(old), [x for x in rows(apart) if x != '别的事.txt']; new = T / '新位置'; new.mkdir(); (new / '本来就有.txt').write_text('y')
    assert results.place(get('Q'))['apart'] and not results.place(get('P'))['apart']
    OUT.mkdir(exist_ok=True)
    for bad in (DATA, OUT, T / '没有的', old, old / '1 剧本', apart / '2 资产'):
        try: results.check(str(bad), s.load()['items']); raise AssertionError('这个位置应该拦住 %s' % bad)
        except results.Trouble: pass
    said = []; at = results.settle(s, str(new), True, said.append); new = new.resolve()
    assert rows(new / '甲') == a and rows(new / '乙') == b and not old.exists() and rows(apart) == ['别的事.txt'] and (new / '本来就有.txt').is_file(), (rows(new), rows(apart))
    assert at['custom'] and at['rootName'] == '新位置' and not any(p.get('folder') for p in s.load()['items']) and any('第 2/2 个项目' in x for x in said), at
    mark = {f: f.stat().st_ino for f in new.rglob('*') if f.is_file()}; [results.sync(get(k)) for k in 'PQ']; assert mark == {f: f.stat().st_ino for f in new.rglob('*') if f.is_file()}, '搬完又重新整理了一遍'
    results.settle(s, '', False); home = results.HOME / results.NAME; assert rows(new / '甲') == a and rows(home / '甲') == [], '不迁移时旧的要留着，新位置不该多出一份'
    cast('b'); results.sync(get('P')); hero = '2 资产/定稿/人物/小夏_人物四宫格.png'; assert (home / '甲' / hero).read_bytes().endswith(b'b') and not (new / '甲' / hero).exists() and (new / '甲/我的笔记.txt').is_file(), rows(home / '甲')
    assert results.seen(get('P'), DATA / '素材' / (NM['d'] + '.png')) == new / '甲/2 资产/参考图/人物/小夏_02.png', '留在旧位置的也要找得到'
    assert results.place(get('P'))['behind'] == 2; results.settle(s, '', True); assert rows(home / '甲') == a and rows(home / '乙') == b and rows(new) == ['本来就有.txt'] and not results.place()['behind'], '搬到一起后不该还有落下的 %s' % rows(new)
    results.settle(s, str(new), False); results.settle(s, '', False); assert rows(home / '甲') == a and results.place()['behind'] == 0, '换回原处就不算落下的'
    results.settle(s, str(new), True); assert rows(new / '甲') == a and not home.exists(), rows(new / '甲')
    real, n = os.rename, [0]
    def stuck(x, y):
        n[0] += 1
        if n[0] == 4: raise OSError(28, '磁盘满了')
        real(x, y)
    os.rename = stuck
    try: results.settle(s, '', True); raise AssertionError('应该报错')
    except results.Trouble as e: assert '甲' in str(e) and '照常能用' in str(e), e
    finally: os.rename = real
    assert rows(results.base_of(get('P'))) == a and rows(results.base_of(get('Q'))) == b and results.place(get('P'))['apart'], '没搬成要都在原处'
    results.settle(s, '', True); assert rows(home / '甲') == a and rows(home / '乙') == b and rows(new) == ['本来就有.txt'], rows(new)
    results.settle(s, str(new), True); new.rename(T / '拔掉了')
    try: results.sync(get('P')); raise AssertionError('硬盘不在应该提示')
    except results.Trouble as e: assert '找不到成果文件夹' in str(e)
    assert not new.exists() and not results.place(get('P'))['ok']
    try: results.settle(s, '', True); raise AssertionError('硬盘不在不能搬')
    except results.Trouble as e: assert '先插上' in str(e)
    results.settle(s, '', False); assert rows(home / '甲') == [x for x in a if x != '我的笔记.txt'], '硬盘不在时选不迁移，要能重新放一份 %s' % rows(home / '甲'); clean()
def dropping():
    """删除项目：只放进废纸篓，不直接抹掉；别的项目也在用的文件不碰；用户自己单独指定的文件夹只收走自动建的。"""
    import results; from core import DATA, OUT
    stock(); bin_ = T / '废纸篓'; os.environ['ZIMU_TRASH'] = str(bin_); raw = lambda k: DATA / '素材' / (NM[k] + '.png'); cast('a', 'A', 'ab'); cast('a', 'B', 'ae')
    apart = T / '自己选的'; apart.mkdir(); (apart / '别的事.txt').write_text('x')
    p, q = dict(id='P', name='甲', asset='A'), dict(id='Q', name='乙', asset='B', folder=str(apart)); s = Shelf(p, q); [results.sync(x) for x in (p, q)]
    for n in ('甲', '乙'): (OUT / n / '调色').mkdir(parents=True); (OUT / n / '调色/x.png').write_bytes(b'x')
    w = results.weigh(p); assert w['count'] == 5 and w['size'] > 0, w
    s.edit(lambda db: db.update(gone=[dict(db['items'].pop(0), trashed=True)])); results.discard(p, [q]); assert not results.base_of(p).exists() and not raw('b').exists() and raw('a').is_file() and raw('c').is_file() and not (OUT / '甲').exists() and (OUT / '乙/调色/x.png').is_file(), '只该收走它自己的'
    assert {x.name for x in bin_.iterdir()} == {'甲', '甲 · 过程文件'} and len(rows(bin_ / '甲')) == 5, rows(bin_)
    results.discard(q, []); assert rows(apart) == ['别的事.txt'] and not raw('a').exists() and raw('f').is_file(), rows(apart)
    os.environ.pop('ZIMU_TRASH'); clean()
def nesting():
    """项目文件夹：在成果文件夹里随便挪，换总位置时跟着走；放到外面要确认，之后不跟着搬；不占用别人的文件夹；出错放回原处。"""
    import results; from core import DATA, OUT, write
    stock(); OUT.mkdir(exist_ok=True); write(DATA / '剧本.json', dict(drafts=dict(S=dict(data=dict(sourceText='原稿', shots=[]))))); cast('a'); cast('e', 'B', 'ef', '阿远')
    s = Shelf(dict(id='P', name='甲', script='S', asset='A'), dict(id='Q', name='乙', asset='B')); get = lambda k: next(p for p in s.load()['items'] if p['id'] == k); [results.sync(get(k)) for k in 'PQ']
    home = results.HOME / results.NAME; (home / '甲/我的笔记.txt').write_text('别动'); a, b = rows(home / '甲'), rows(home / '乙'); group = home / '客户A/2026'; group.mkdir(parents=True); out = T / '外面的'; out.mkdir()
    def no(fn, word):
        try: fn(); raise AssertionError('应该拦住：' + word)
        except results.Trouble as e: assert word in str(e), (word, str(e))
    at = results.nest(s, 'P', str(group)); assert rows(group / '甲') == a and not (home / '甲').exists() and get('P')['spot'].replace('\\', '/') == '客户A/2026' and at['moved'] and not at['outside'] and not at['behind'], (at, get('P'))
    mark = {f: f.stat().st_ino for f in group.rglob('*') if f.is_file()}; results.sync(get('P')); assert mark == {f: f.stat().st_ino for f in group.rglob('*') if f.is_file()}, '挪完又重新整理了一遍'
    for bad in (home / '乙', home / '乙/2 资产', group / '甲', DATA, T / '没有的'): no(lambda: results.nest(s, 'P', str(bad), True), '换一个' if bad.parent != home and bad.name != '2 资产' and bad.name != '甲' else '')
    assert results.clash(dict(id='N', name='客户A'), s.load()['items']) == '甲', '新项目不能占用装着别的项目的那一层'
    (out / '甲').mkdir(); (out / '甲/私人照片.jpg').write_text('x'); no(lambda: results.nest(s, 'P', str(out), True), '里面有东西'); assert rows(out / '甲') == ['私人照片.jpg'] and rows(group / '甲') == a
    (out / '甲/私人照片.jpg').unlink(); no(lambda: results.nest(s, 'P', str(out)), '先确认'); assert rows(group / '甲') == a and not get('P').get('out'), '没确认就不能动'
    (group / '私人').mkdir(); (group / '私人/x.txt').write_text('x'); no(lambda: results.rename(get('P'), '私人'), '别的东西'); assert rows(group / '甲') == a; shutil.rmtree(group / '私人')
    new = T / '新总位置'; new.mkdir(); results.settle(s, str(new), True); assert rows(new.resolve() / '客户A/2026/甲') == a and rows(new / '乙') == b, rows(new)
    (home / '乙').mkdir(parents=True, exist_ok=True); (home / '乙/别人的.txt').write_text('x'); no(lambda: results.settle(s, '', True), '别的东西'); assert rows(new / '乙') == b and results.root() == new.resolve(); (home / '乙/别人的.txt').unlink(); (home / '乙').rmdir()
    at = results.nest(s, 'P', str(out), True); assert rows(out / '甲') == a and at['outside'] and at['away'] == 1 and not (new / '客户A/2026/甲').exists()
    results.settle(s, '', True); assert rows(out / '甲') == a and rows(home / '乙') == b and get('P')['out'] == str(out.resolve()), '放在外面的不跟着搬'
    away = T / '拔掉了'; out.rename(away); no(lambda: results.sync(get('P')), '项目文件夹'); results.settle(s, str(new), True); assert rows(new / '乙') == b and not out.exists() and get('P')['out'] and not get('P').get('folder'), '外面的硬盘没插，不该挡住别的项目'
    no(lambda: results.nest(s, 'P', ''), '先插上'); away.rename(out); results.sync(get('P')); assert rows(out / '甲') == a
    real, n = os.rename, [0]
    def stuck(x, y):
        n[0] += 1
        if n[0] == 3: raise OSError(28, '磁盘满了')
        real(x, y)
    was = dict(get('P')); os.rename = stuck
    try: no(lambda: results.nest(s, 'P', ''), '原来的位置')
    finally: os.rename = real
    assert get('P') == was and rows(out / '甲') == a, (get('P'), rows(out / '甲'))
    at = results.nest(s, 'P', ''); assert rows(new / '甲') == a and not at['moved'] and not at['away'] and not (out / '甲').exists(), at
    results.nest(s, 'P', str(out), True); results.settle(s, str(T), True); assert get('P').get('spot') == '外面的' and not get('P').get('out') and rows(out / '甲') == a, '总位置换成包着它的地方，就不算在外面了'
    bin_ = T / '废纸篓2'; os.environ['ZIMU_TRASH'] = str(bin_); (out / '旁边的.txt').write_text('x'); p = get('P'); s.edit(lambda db: db.update(gone=[dict(p, trashed=True)], items=[x for x in db['items'] if x['id'] != 'P'])); results.discard(p, [get('Q')]); os.environ.pop('ZIMU_TRASH')
    assert rows(out) == ['旁边的.txt'] and rows(T / '乙') == b, '删除时只该收走项目自己那一个文件夹'; clean()
CASES = [('项目文件夹：在里面随便挪，放到外面要确认，不占别人的', nesting), ('定稿、参考图、过程图自动分好，只存一份，不动用户的文件', outcome), ('换总位置：迁移、不迁移、再搬到一起、出错放回', moving), ('删除项目：进废纸篓，不碰别的项目', dropping), ('高清超分确认后顶替原图，旧图归到「超分前原图」', sharpened)]
ok = 0
for name, fn in CASES:                                                           # 一个接一个跑：它们用的是同一批存档
    try: fn(); ok += 1; print('通过', name)
    except BaseException as e: print('失败', name, type(e).__name__, str(e)[:900]); clean()
shutil.rmtree(T, ignore_errors=True); print('通过 %d / %d' % (ok, len(CASES))); sys.exit(ok != len(CASES))
