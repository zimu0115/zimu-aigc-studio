"""在 LibTV 画布上做一张图或一段声音。单独一个进程，由任务中心启动，全程只会点一次生成。
先把节点编号记下来再生成：中途断了，用 --fetch 只找回成果，绝不重新生成。"""
import json, os, re, sys, time
from pathlib import Path
sys.path.insert(1, str(Path(__file__).resolve().parent / 'video')); sys.dont_write_bytecode = True
import libtv_backend as tv
from libtv_backend import command

class Failed(ValueError): """LibTV 明确说没做成。"""
KINDS = dict(image=('.png', '.jpg', '.jpeg', '.webp'), audio=('.wav', '.mp3', '.m4a', '.aac', '.flac'))
def fail(d, e):
    """明确没做成：写下原因，任务中心照着告诉用户，不会自动再试。"""
    t = str(e); print(t, flush=True)
    kind, why = next((v for w, v in (('登录', ('login', 'LibTV 没有登录，这次没有生成，没有用掉积分。请在视频页登录 LibTV 后再试。')), ('额度不足', ('quota', 'LibTV 积分不够，这次没有生成。请在 LibTV 里查看积分。')), ('审核', ('policy', '')))
                      if w in t), ('error', ''))
    (d / 'failed.json').write_text(json.dumps(dict(kind=kind, why=why or t.replace('LibTV未', 'LibTV 未') + ' 可以改一改再试。'), ensure_ascii=False))
def fetch(d, r, node, wait=900):
    """等它做好，下载到本机。"""
    pid = r['canvas']['id']; end = time.monotonic() + wait; out = d / 'raw'; tmp = d / 'down'; tmp.mkdir(exist_ok=True)
    while True:
        try: data, task, state = tv.node_state(node, pid)
        except ValueError as e: data, task, state = {}, {}, ''; print(e, flush=True)          # 读不到进度不等于没做成，接着问
        if state in ('failed', 'expired', 'error', 'cancelled', 'canceled'): raise Failed('LibTV 没有做成：' + str(task.get('failedReason') or '请打开画布查看提示')[:300])
        if state in ('success', 'succeeded', 'completed', 'done') or data.get('url'): break
        if time.monotonic() > end: raise TimeoutError('还没有做好')
        time.sleep(4)
    get = lambda mark: command('download', '-n', node, '-p', pid, '-o', str(tmp), '--watermark', mark, output=False, timeout=300)
    mark = 'false' if r['canvas'].get('vip') else 'true'
    try: get(mark)
    except tv.Watermark:
        try: get('true' if mark == 'false' else 'false')
        except ValueError as e: raise TimeoutError(e) from None
    except ValueError as e: raise TimeoutError(e) from None      # 已经做好了，只是没下载下来：留着「取回」，绝不当成失败
    files = [f for f in tmp.iterdir() if f.is_file() and f.suffix.lower() in KINDS[r['kind']] and f.stat().st_size]
    if not files: raise TimeoutError('没有取到文件')
    out.mkdir(exist_ok=True); os.replace(max(files, key=lambda f: f.stat().st_mtime), out / ('成果' + files[0].suffix.lower()))
def make(d, r):
    c = r['canvas']; pid = c['id']; left = []
    for n, f in enumerate(r['refs'], 1):                         # 参考图排在成果左边，同一行
        what = (r.get('tags') or [])[n - 1:n]; name = '【参考】%s · 图%d%s · %s' % (r['name'], n, ' ' + what[0] if what and what[0] else '', r['tag'])
        left.append(tv.node_key(command('upload', name, '-p', pid, '-f', str(tv.light(f)), '-t', 'image', '--x', str(c['x'] - 460 * (len(r['refs']) - n + 1)), '--y', str(c['y']), timeout=300), name))
    name = '【%s】%s · %s' % (r['label'], r['name'], r['tag'])
    text = re.sub(r'图\s?(\d+)', lambda m: '{{Image %s}}' % m[1] if 0 < int(m[1]) <= len(left) else m[0], r['prompt'])   # 画布里这样写，才算真的指到那张参考图
    args = ['node', '--x', str(c['x']), '--y', str(c['y']), 'create', name, '-p', pid, '-t', r['kind'], '--prompt', text]
    for k, v in dict(r['settings'], **(dict(modeType='image2image') if left else {})).items(): args += ['-s', '%s=%s' % (k, v)]
    for k in left: args += ['--left', k]
    node = tv.node_key(command(*args, timeout=90), name)
    t = d / 'node.tmp'; t.write_text(json.dumps(dict(node=node))); os.replace(t, d / 'node.json')
    try: command('node', node, '-p', pid, '--run', timeout=1200, output=False)
    except tv.Slow: pass
    except ValueError as e:                                      # 也可能只是网断了：看一眼画布，已经在做就接着等
        state = None
        for wait in (0, 5, 15):
            time.sleep(wait)
            try: state = tv.node_state(node, pid)[2]; break
            except ValueError: pass
        if state is None: print('connection lost', flush=True); sys.exit(1)      # 不知道有没有扣积分，交给「取回结果」
        if state not in ('pending', 'running', 'success', 'failed', 'expired'): raise Failed(str(e))
    fetch(d, r, node)
if __name__ == '__main__':
    d = Path(sys.argv[1]); r = json.loads((d.parent / 'job.json').read_text('utf-8'))['request']; note = d / 'node.json'
    try:
        if '--fetch' in sys.argv: note.exists() and fetch(d, r, json.loads(note.read_text())['node'], 0)
        elif note.exists(): fetch(d, r, json.loads(note.read_text())['node'])
        else: make(d, r)
    except TimeoutError as e: print('connection lost', e); sys.exit(1)
    except (ValueError, OSError) as e:
        if note.exists() and not isinstance(e, Failed): print('connection lost', e)          # 节点已经建好，说不清有没有开始
        else: fail(d, e)
        sys.exit(1)
