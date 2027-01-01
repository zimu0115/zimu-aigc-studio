"""用即梦账号里的 Seedream 画一张图。单独一个进程，由任务中心启动，全程只会运行一次。
先摆好、报价，价钱没超过用户确认的数才放行；运行前先记下提交编号，断了用 --fetch 只拿编号去查，绝不再交第二次。"""
import contextlib, hashlib, json, os, re, sys, time, urllib.request, uuid
from pathlib import Path
sys.path.insert(1, str(Path(__file__).resolve().parent / 'video')); sys.dont_write_bytecode = True
import online, online_jimeng as jm, online_make, system

class Failed(ValueError): """即梦明确说没做成。"""
class Shelf(online_make.Online):
    """只借它读写记录、转图片格式，不开别的。"""
    def __init__(self): pass
def fail(d, e):
    t = str(e); print(t, flush=True)
    kind = next((k for w, k in (('登录', 'login'), ('积分不够', 'quota'), ('审核', 'policy')) if w in t), 'error')
    (d / 'failed.json').write_text(json.dumps(dict(kind=kind, why=t if re.search('没有扣|没有生成', t) else t + ' 这次没有扣积分。' if not (d / 'node.json').exists() else t), ensure_ascii=False), 'utf-8')
@contextlib.contextmanager
def alone():
    """两张图同时开始时，一个一个去摆，免得给同一个项目建出两张画布。"""
    online.ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
    with open(online.ROOT / '图片.锁', 'a') as f:
        for _ in range(600):
            try: system.lock(f); break
            except BlockingIOError: time.sleep(.5)
        yield
def fetch(d, note, wait=900):
    """等它做好，收回本机。"""
    end = time.monotonic() + wait
    while True:
        try: state, more = jm.look(note['board'], note['task'])
        except ValueError as e: state, more = '', ''; print(e, flush=True)          # 查不到不等于没做成
        if state == 'never': raise Failed('即梦没有收下这一次，没有扣积分，可以再点一次。')
        if state == 'bad': raise Failed('即梦没有画成：' + more[:300])
        if state == 'done': break
        if time.monotonic() > end: raise TimeoutError('还没有做好')
        time.sleep(3)
    try:
        url = jm.address(note['board'], more)
        if not url.startswith('https://') and not os.environ.get('ZIMU_TOOLS_FAKE'): raise ValueError('没有拿到图片地址')
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'aigc-studio'}), timeout=120) as r: data = r.read(80 << 20)
    except (ValueError, OSError) as e: raise TimeoutError(e) from None               # 已经做好了，只是没下载下来：留着「取回」
    (d / 'raw').mkdir(exist_ok=True); t = d / 'raw.tmp'; t.write_bytes(data); os.replace(t, d / 'raw' / '成果.png')      # 真正的格式按内容认
def make(d, r):
    if str(jm.ask('auth', 'account').get('userId')) != r['account']: raise Failed('即梦账号换过了，这次没有生成。请重新点一次，看新账号的价钱。')
    media = [dict(kind='image', path=f, name='参考图%d' % i, label='图%d' % i, sha256=hashlib.sha256(Path(f).read_bytes()).hexdigest()) for i, f in enumerate(r['refs'], 1)]
    s, canvas = r['settings'], jm.Canvas(Shelf(), 'jimeng-图片画布.json')
    plan = dict(kind='image', spot='%s:%s' % (r['account'], r['home']), title='子牧工作台 ' + r['title'], part='%s · %s' % (r['name'], r['tag']), mode='i2i' if media else 't2i', model=s['model'], args=dict(ratio=s['ratio'], resolution=s['resolution']))
    with alone(): plan = canvas.quote(plan, re.sub(r'图\s?(\d+)', r'图\1', r['prompt']), media)
    if plan['price'] > r['price']: raise Failed('即梦现在要 %d 积分，比你确认时看到的 %d 高，这次没有生成。请重新点一次，看新价钱。' % (plan['price'], r['price']))
    token, note = canvas.approve(plan, plan['board'], plan['node']), dict(board=plan['board'], task=str(uuid.uuid4()))
    t = d / 'node.tmp'; t.write_text(json.dumps(note)); os.replace(t, d / 'node.json')
    try: jm.submit(plan['board'], plan['node'], token, note['task'])
    except jm.Refused as e: (d / 'node.json').unlink(); raise Failed(str(e)) from None
    except ValueError as e: print(e, flush=True)                                     # 没等到回执，不当成没交：往下去查
    fetch(d, note)
if __name__ == '__main__':
    d = Path(sys.argv[1]); r = json.loads((d.parent / 'job.json').read_text('utf-8'))['request']; note = d / 'node.json'
    try:
        if '--fetch' in sys.argv: note.exists() and fetch(d, json.loads(note.read_text()), 0)
        elif note.exists(): fetch(d, json.loads(note.read_text()))
        else: make(d, r)
    except TimeoutError as e: print('connection lost', e); sys.exit(1)
    except (ValueError, OSError) as e:
        if note.exists() and not isinstance(e, Failed): print('connection lost', e)
        else: fail(d, e)
        sys.exit(1)
