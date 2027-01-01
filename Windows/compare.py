"""用软件自带的 Python 运行：python compare.py 程序文件夹 输出文件夹。同样的输入，和 Mac 版的结果逐项比。"""
import json, os, subprocess, sys, time
os.environ.pop('PSModulePath', None)
from pathlib import Path
P, OUT = Path(sys.argv[1]), Path(sys.argv[2]); sys.path[:0] = [str(P), str(P / 'win')]
import system, tool; import numpy as np; from PIL import Image
H = Path(__file__).resolve().parent / '对照'; I, O = H / 'in', H / 'out'; A = json.loads((O / '答案.json').read_text('utf-8')); OUT.mkdir(parents=True, exist_ok=True); missed = 0
def ok(name, yes, why=''):
    global missed; print('通过' if yes else '没过', name, why, flush=True); missed += not yes
def near(name, a, b, most=3):
    try: x, y = Image.open(a).convert('RGB'), Image.open(b).convert('RGB')
    except OSError as e: return ok(name, False, str(e))
    if x.size != y.size: return ok(name, False, '尺寸 %s 应为 %s' % (x.size, y.size))
    d = float(np.abs(np.asarray(x, np.int16) - np.asarray(y, np.int16)).mean()); ok(name, d <= most, '平均差 %.2f/255' % d)
def go(name, fn):
    try: return fn()
    except Exception as e: ok(name, False, '%s: %s' % (type(e).__name__, e))
run = lambda *a: tool.run(*a).decode()
for k, v in A.items():
    if k.startswith('check '): f = k[6:]; r = go(k, lambda: json.loads(run('check', I / f))); r and ok(k, r == v, str(r)); s = '缩_' + f.split('.')[0] + '.jpg'; go(s, lambda: run('thumb', I / f, OUT / s, 320)); near(s, OUT / s, O / s)
    if k.startswith('text '): r = go(k, lambda: run('text', I / k[5:])); r is not None and ok(k, r.replace('\r\n', '\n').strip() == v.replace('\r\n', '\n').strip(), repr(r[:60]))
for name, args, most in (('调色.jpg', ('grade', I / '图0.jpg', I / '图1.jpg', '0.8'), 3), ('调色2.png', ('grade', I / '图2.jpg', I / '图3.jpg', '1'), 3), ('褪色.jpg', ('fade', I / '图0.jpg', 60), 3)): t = time.time(); go(name, lambda: run(*args, OUT / name)); near(name + ' 用时 %.1f 秒' % (time.time() - t), OUT / name, O / name, most)
go('联系表', lambda: run('sheet', 3, OUT / '联系表.jpg', *[I / ('图%d.jpg' % i) for i in range(4)])); near('联系表', OUT / '联系表.jpg', O / '联系表.jpg', 4)
go('拼板', lambda: run('board', 1, OUT / '拼板.jpg', *[I / ('图%d.jpg' % i) for i in range(4)])); near('拼板', OUT / '拼板.jpg', O / '拼板.jpg', 4)
go('版式', lambda: run('grid', 3, 2, 1500, 900, 16, 9, OUT / '版式.png')); near('版式', OUT / '版式.png', O / '版式.png', 1)
for name, args in (('panels', (I / '分镜整图.png', 3, 2, 480, 430)), ('split', (I / '四宫格.png', 2, 2))):
    d = OUT / name; d.mkdir(exist_ok=True); r = go(name, lambda: json.loads(run(name, *args, d)))
    if r is None: continue
    rows = [x and Path(x).name for x in (r['cells'] if name == 'panels' else r)]; ok(name + ' 切出的格子', rows == A[name]['cells'] and (name == 'split' or r['found'] == A[name]['found']), str(rows))
    for n in rows: n and near(name + ' ' + n, d / n, O / name / n, 6)
r = go('认脸', lambda: json.loads(run('faces', *[I / ('图%d.jpg' % i) for i in range(4)])))
for i, (a, b) in enumerate(zip(r or [], A['faces'])): ok('认脸 图%d' % i, a['n'] == b['n'] and abs(a['tall'] - b['tall']) < .15 and a['yaw'] < .35, '%s | Mac %s' % ({k: round(v, 2) for k, v in a.items()}, {k: round(v, 2) for k, v in b.items()}))
r = go('没有脸', lambda: json.loads(run('faces', I / '分镜整图.png'))); r and ok('没有脸的图不乱认', r[0]['n'] == 0, str(r))
for f in ('图0.jpg', '不存在.jpg'):
    try: (OUT / '坏.jpg').write_bytes((I / '图0.jpg').read_bytes()[:60000]); run('check', OUT / '坏.jpg' if f == '图0.jpg' else I / f); ok('坏图要报错 ' + f, False)
    except (tool.Fail, OSError) as e: ok('坏图要报错 ' + f, True, str(e))
try: run('text', I / '稿子.doc'); ok('老式 doc 要说清楚', False)
except tool.Fail as e: ok('老式 doc 要说清楚', '另存为' in str(e))
def media(*a): p = subprocess.run([*system.media(), *map(str, a)], capture_output=True, timeout=90); return json.loads(p.stdout) if p.returncode == 0 and p.stdout else p.returncode or p.stderr.decode(errors='replace') or 0
for k, v in A.items():
    if k.startswith('info '): r = media(I / k[5:]); ok(k, isinstance(r, dict) and all(abs(r.get(x, -9) - y) < .08 for x, y in v.items()), '%s | Mac %s' % (r, v))
t = time.time(); r = media(I / '片子.mp4', '--scan'); a = A['scan']; ok('找换镜头的地方', [round(x, 1) for x in r['shots']] == [round(x, 1) for x in a['shots']], '%s | Mac %s 用时 %.1f 秒' % (r['shots'], a['shots'], time.time() - t)); ok('找几乎不动的地方', len(r['still']) == len(a['still']), '%s | Mac %s' % (r['still'], a['still'])); ok('声音起伏', abs(len(r['wave']) - len(a['wave'])) < 2 and float(np.mean(np.abs(np.array(r['wave'][:49]) - np.array(a['wave'][:49])))) < 4); ok('哪里在说话', bool(r['talk']) and abs(r['talk'][0][0] - .9) < .4 and abs(r['talk'][-1][1] - a['talk'][-1][1]) < .5, '%s | Mac %s' % (r['talk'], a['talk']))
for name, f, *args in (('视频缩略.jpg', '片子.mp4', '--thumbnail'), ('片条.jpg', '片子.mp4', '--strip', 6, 3, 200), ('时间表.jpg', '片子.mp4', '--sheet', '0.5,2,4', 3, 220), ('竖缩略.jpg', '竖着拍.mov', '--thumbnail')): media(I / f, args[0], OUT / name, *args[1:]); ok(name, (OUT / name).is_file() and Image.open(OUT / name).size == Image.open(O / name).size, '画面取在哪一帧两边不同，只比尺寸')
media(I / '竖着拍.mov', '--cut', OUT / '短.mp4', 1.2); r = media(OUT / '短.mp4'); ok('运镜参考压缩', isinstance(r, dict) and r['height'] > r['width'] and abs(r['duration'] - 1.2) < .15 and r['audio'], str(r))
ok('另存 JPG', system.jpeg(I / '透明.png', OUT / '另存.jpg', 88, 500) and tool.dims(OUT / '另存.jpg') == (500, 500)); ok('读长边', system.edge(I / '苹果.heic') == 1254)
if system.WIN:
    tool.words('提示词\n第二行 é'); got = subprocess.run(['powershell', '-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8;Get-Clipboard -Raw'], capture_output=True).stdout.decode().strip(); ok('复制文字', got.replace('\r\n', '\n') == '提示词\n第二行 é', repr(got))
    tool.copy(I / '图0.jpg'); got = json.loads(run('paste', OUT)); ok('复制图片、再粘回来', bool(got) and Path(got[0]).is_file(), str(got)); kinds = subprocess.run(['powershell', '-NoProfile', '-STA', '-Command', 'Add-Type -A System.Windows.Forms;[Windows.Forms.Clipboard]::ContainsImage();[Windows.Forms.Clipboard]::ContainsFileDropList()'], capture_output=True, text=True).stdout.split(); ok('别的软件能贴成图也能贴成文件', kinds == ['True', 'True'], str(kinds))
    subprocess.run(['powershell', '-NoProfile', '-STA', '-Command', 'Add-Type -A System.Windows.Forms,System.Drawing;[Windows.Forms.Clipboard]::SetImage([Drawing.Image]::FromFile("%s"))' % (I / '图1.jpg')]); got = json.loads(run('paste', OUT)); ok('粘贴截图', bool(got) and got[0].endswith('粘贴图片.png') and tool.dims(got[0]) == (1254, 1254), str(got))
    f = OUT / '要扔掉.txt'; f.write_text('x'); tool.trash(f); ok('放进回收站', not f.exists())
    d = OUT / '真的'; d.mkdir(exist_ok=True); (d / 'a').write_text('1'); link = OUT / '替身'; link.exists() or system.link(d, link); ok('文件夹替身', (link / 'a').read_text() == '1')
    ok('文件名', system.short('a?b*c.') == 'a-b-c' and system.short('con') == 'con_', system.short('a?b*c.')); print(system.paths(), system.movies(), system.downloads(), system.fit(), system.unproxied())
if system.WIN:
    import ctypes; k = ctypes.WinDLL('kernel32'); k.GetModuleHandleW.restype = ctypes.c_void_p; b = ctypes.create_unicode_buffer(600)
    for d in ('msvcp140.dll', 'msvcp140_1.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'):
        h = k.GetModuleHandleW(d); h and k.GetModuleFileNameW(ctypes.c_void_p(h), b, 600); ok('运行库用自带的 ' + d, not h or 'system32' not in b.value.lower(), b.value if h else '没用到')
print('没过', missed, '项'); sys.exit(bool(missed))
