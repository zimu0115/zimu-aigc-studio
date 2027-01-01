"""任务中心故障测试：每种意外各开一个独立环境，同时跑。"""
import os, sys, tempfile, threading, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
sys.dont_write_bytecode = True; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
BASE = Path(tempfile.mkdtemp(prefix='zimu-test-')); os.environ['ZIMU_HOME'] = str(BASE)
import channels, tasks
tasks.Engine.pause = .5
def engine(name, start=True):
    e = tasks.Engine({'agy': channels.Fake(), 'text': channels.FakeText()}, BASE / name)
    if start: e.start()
    return e
def sent(e, j): f = e.folder(j) / 'sent.txt'; return len(f.read_text().split()) if f.exists() else 0
S = dict(type='object', properties=dict(text=dict(type='string')))
def simple(act, state, times, kind=None, ch='agy', extra=''):
    def go(name):
        e = engine(name); j = e.wait(e.submit(ch, dict(prompt='[[%s]]%s' % (act, extra), ratio='3:4', **(dict(schema=S) if ch == 'text' else {})), 't'))
        assert j['state'] == state, (j['state'], j['why']); assert sent(e, j) == times, '发出 %d 次' % sent(e, j); assert kind is None or j['kind'] == kind, j['kind']
    return go
def double(name):
    e = engine(name); ids = []
    ts = [threading.Thread(target=lambda: ids.append(e.submit('agy', dict(prompt='x'), 'same'))) for _ in range(20)]
    [t.start() for t in ts]; [t.join() for t in ts]; j = e.wait(ids[0]); assert len(set(ids)) == 1 and sent(e, j) == 1 and j['state'] == '完成'
def restart(name):
    a = engine(name, False); jid = a.submit('agy', dict(prompt='慢 '), 't'); a.tick(); time.sleep(.1)      # 发出后马上“退出”
    b = engine(name); j = b.wait(jid); assert j['state'] == '完成' and sent(b, j) == 1, (j['state'], sent(b, j))
def crash_before(name):
    a = engine(name, False); jid = a.submit('agy', dict(prompt='x'), 't')                                   # 记了账还没发就退出
    b = engine(name); j = b.wait(jid); assert j['state'] == '完成' and sent(b, j) == 1
def stop_queue(name):
    e = engine(name, False); jid = e.submit('agy', dict(prompt='x'), 't'); assert e.stop(jid)['state'] == '已取消'; e.tick(); time.sleep(.8); assert sent(e, e.get(jid)) == 0
def stop_race(name):
    e = engine(name, False)
    for n in range(8):                                                                                       # 刚发出就停：要么没发，要么老实说待核对
        jid = e.submit('agy', dict(prompt='x'), 't%d' % n); e.tick(); time.sleep(n * .02); s = e.stop(jid)['state']; time.sleep(.8)
        assert s in ('已取消', '待核对', '完成'), s                                                          # 独立进程已启动但说不清发没发，只能标待核对
        if s == '已取消': assert sent(e, e.get(jid)) == 0, '停了又发出去'
def late(name):
    e = engine(name); j = e.wait(e.submit('agy', dict(prompt='[[late]]'), 't')); assert j['state'] == '完成' and sent(e, j) == 1, j['state']
def found(name):
    e = engine(name); j = e.wait(e.submit('agy', dict(prompt='[[net]]'), 't')); assert j['state'] == '待核对'
    import fake_png; (e.step(j) / 'raw').mkdir(); (e.step(j) / 'raw/b.png').write_bytes(fake_png.data); assert e.look(j['id'])['state'] == '完成' and sent(e, j) == 1
def frozen(name):
    import fake_png; src = BASE / (name + '.png'); src.write_bytes(fake_png.data); e = engine(name, False); jid = e.submit('agy', dict(prompt='x', refs=[str(src)]), 't')
    src.write_bytes(b'x'); assert Path(e.get(jid)['request']['refs'][0]).read_bytes() == fake_png.data
def timeout(name):
    e = engine(name); j = e.wait(e.submit('agy', dict(prompt='[[hang]]', timeout=3), 't')); assert j['state'] == '待核对' and sent(e, j) == 1, j['state']
def cut(name):
    e = engine(name, False); real = e.kill                                                                   # Windows 上强停时，会先记下一个“出错”的退出码，再真正停住
    def kill(j): (e.step(j) / 'exit').write_text('1'); real(j)
    e.kill = kill; e.start(); j = e.wait(e.submit('agy', dict(prompt='[[hang]]', timeout=3), 't')); assert j['state'] == '待核对' and sent(e, j) == 1, j['state']
def lane(name):
    e = engine(name); ids = [e.submit('agy', dict(prompt=str(n)), str(n)) for n in range(4)]; top = 0
    while any(e.get(i)['state'] in tasks.LIVE for i in ids): top = max(top, sum(e.get(i)['state'] == '生成中' for i in ids)); time.sleep(.05)
    assert top == 1 and all(e.get(i)['state'] == '完成' for i in ids)
def again(name):
    e = engine(name); a = e.wait(e.submit('agy', dict(prompt='[[quota]]'), 'j|1')); b = e.wait(e.submit('agy', dict(prompt='ok'), 'j|2')); assert a['state'] == '失败' and b['state'] == '完成'
def refresh(name):
    """写提示词途中刷新页面：新页面接着等原来那条，同一张图只发一次。"""
    import asset
    class Slow(asset.Asset):
        def job(self, body): return dict(id='P', name='戏'), dict(id=body['id'], name='图', request=dict(provider='nano', key='场景空镜', refs=[])), dict(type=1, name='店')
        def write(self, *a): time.sleep(.6); return dict(text='[[ok]]')
        def outcome(self, j): return j['state']
    e = tasks.Engine({'agy': channels.Fake(), 'codex-text': channels.FakeText()}, BASE / name); e.start(); d = Slow(e); out = []
    go = lambda step: out.append(d.codex_task(dict(id='J', step=step, value=''), lambda s: None))
    a = threading.Thread(target=go, args=('imageGenerate',)); a.start(); time.sleep(.2); b = threading.Thread(target=go, args=('imageFetch',)); b.start(); a.join(); b.join()
    assert out == ['完成', '完成'] and len(e.find(page='J', step='image')) == 1, out
class Stuck(channels.Agy):                                                  # 图早就画好了，程序却一直不退出
    home = BASE / 'brain'
    def command(self, j, d):
        png = BASE / ('stuck-%s.png' % d.parent.name); png.write_bytes(sys.modules['fake_png'].data); to = self.home / 'x' / (self.name(d) + '_1.png'); to.parent.mkdir(parents=True, exist_ok=True)
        return [sys.executable, '-c', 'import shutil,sys,time; open(%r,"a").write("1 "); time.sleep(1); shutil.copyfile(%r, %r); time.sleep(120)' % (str(d.parent / 'sent.txt'), str(png), str(to))], ''
def stuck(name):
    e = tasks.Engine({'agy': Stuck()}, BASE / name); e.start(); t = time.time(); j = e.wait(e.submit('agy', dict(prompt='x'), 't'))
    assert j['state'] == '完成' and j['result'] and sent(e, j) == 1 and time.time() - t < 15, (j['state'], time.time() - t); time.sleep(.5); assert not e.alive(j)
CASES = {
    '图画好了但对方程序卡着不退出：直接收图，不白等': stuck,'写稿途中刷新页面不会画两遍': refresh, '连点二十下只发一次': double, '发出后退出重开能接上': restart, '没发就退出重开会补发一次': crash_before, '排队时取消不会发出': stop_queue, '刚发出就停不会偷偷发': stop_race,
 '进程死了但图已做好能收回': late, '断网后晚到的图能找回且不重发': found, '提交后改原参考图不影响': frozen, '超时停下并标待核对': timeout, '强停时留下的出错记号不当真': cut, '出图一次只跑一张': lane, '失败后可以重新来': again,
 '没空位自动再试到成功': simple('busy', '完成', 3), '一直没空位最多五次': simple('busy', '失败', 5, 'busy', extra='always'), '没登录不重试': simple('login', '失败', 1, 'login'), '额度用完不重试': simple('quota', '失败', 1, 'quota'),
 '被安全规则拦下不重试': simple('policy', '失败', 1, 'policy'), '断网不重发': simple('net', '待核对', 1, 'network'), '没给图说清楚': simple('silent', '失败', 1, 'no_result'), '残缺图不收': simple('broken', '失败', 1, 'no_result'),
 '小图不冒充成图': simple('small', '失败', 1, 'no_result'), '进程中途被杀标待核对': simple('die', '待核对', 1), '写稿断线自动补一次': simple('flaky', '完成', 2, ch='text'), '写稿一直失败只试两次': simple('net', '失败', 2, ch='text')}
import importlib.util, zlib, struct, types
def _png():
    w = h = 700; rows = (b'\0' + b'\x90\x70\x50' * w) * h; c = lambda k, v: struct.pack('>I', len(v)) + k + v + struct.pack('>I', zlib.crc32(k + v))
    return b'\x89PNG\r\n\x1a\n' + c(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + c(b'IDAT', zlib.compress(rows)) + c(b'IEND', b'')
m = types.ModuleType('fake_png'); m.data = _png(); sys.modules['fake_png'] = m
def one(row):
    n, (title, fn) = row
    try: fn('c%d' % n); return title, ''
    except Exception as e: return title, repr(e)
with ThreadPoolExecutor(8) as pool: rows = list(pool.map(one, enumerate(CASES.items())))
for t, e in rows: print('✗' if e else '✓', t, e)
print('通过 %d / %d' % (sum(not e for _, e in rows), len(rows))); sys.stdout.flush(); os._exit(any(e for _, e in rows))
