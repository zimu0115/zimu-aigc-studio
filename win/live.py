"""云端真装一遍官方小工具：用工作台自己的安装代码，看装不装得上、认不认得出、启动得了。不登录，不出图。"""
import os, sys, time
from pathlib import Path
P = Path(sys.argv[1]); sys.path.insert(0, str(P)); import core, channels, kit, pins, system, enlarge, subprocess, json
bad = 0
def ok(name, yes, why=''):
    global bad; print('通过' if yes else '没过', name, why, flush=True); bad += not yes
print('电脑合适吗', kit.mac())
for k in [x for x in sys.argv[2:] if x not in ('pins', 'enlarge', 'login')]:
    t = time.time()
    try: r = kit.install(dict(id=k), lambda s: None); ok('装 ' + k, r['here'] and (r['version'] or k == 'montage'), '%s 用时 %d 秒 %s' % (r['version'], time.time() - t, kit.find(k)))
    except Exception as e: ok('装 ' + k, False, '%s %s' % (e, (kit.LOGS / (k + '.log')).read_text('utf-8', 'replace')[-1500:] if (kit.LOGS / (k + '.log')).is_file() else ''))
for r in kit.rows(True): print({k: r[k] for k in ('id', 'here', 'version', 'login', 'latest')})
if 'agy' in sys.argv: ok('没登录时说得清楚', kit.one('agy')['login'] is False); ok('来源认得出', kit.source('agy', kit.find('agy'))[0] == 'own', str(kit.source('agy', kit.find('agy'))))
if 'codex' in sys.argv: ok('Codex 没登录', kit.one('codex')['login'] is False, channels.codex())
if 'login' in sys.argv:      # 只看窗口和网页弹不弹得出来，不登录；看完把自己打开的关掉
    import server; terminal = lambda k: server.shell('login', dict(who=k))
    def look(what): return subprocess.run(['powershell', '-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + what], capture_output=True, env=core.ENV).stdout.decode('utf-8', 'replace').strip()
    for k in ('agy', 'codex'):
        print(kit.login(k, terminal)); time.sleep(8); name = Path(kit.find(k)).stem; pids = look("Get-CimInstance Win32_Process | ? { $_.Name -like '%s*' } | %% { $_.CommandLine }" % name); ok('登录窗口里跑起来了 ' + k, 'login' in pids, pids)
        look("Add-Type -A System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); New-Item -ItemType Directory -Force shots | Out-Null; $i.Save(\"$pwd\\shots\\登录 %s.png\")" % k); subprocess.run(['taskkill', '/F', '/T', '/FI', 'IMAGENAME eq %s.exe' % name], capture_output=True)
    try: print(kit.login('libtv', terminal)); ok('LibTV 登录页打得开', True)
    except core.Trouble as e: ok('LibTV 登录页打得开', False, e)
if 'pins' in sys.argv:
    ok('找图工具：没登录', pins.signed() is False); r = pins.call('search', 80, words=['cinematic night street'], seen=[], each=5); ok('没登录就提示登录，不乱找', r.get('login') is True, str(r)[:200])
if 'enlarge' in sys.argv:
    import struct; b = enlarge.ENGINE.read_bytes(); pe = struct.unpack_from('<I', b, 60)[0]; n = struct.unpack_from('<H', b, pe + 6)[0]; o = pe + 24; at = o + struct.unpack_from('<H', b, pe + 20)[0]
    rows = [struct.unpack_from('<IIII', b, at + 40 * i + 8) for i in range(n)]; off = lambda v: next(v - va + raw for size, va, rs, raw in rows if va <= v < va + max(size, rs)); p = off(struct.unpack_from('<I', b, o + 120)[0]); need = []
    while (r := struct.unpack_from('<IIIII', b, p))[3]: s = off(r[3]); need.append(b[s:b.index(0, s)].decode()); p += 20
    here = {f.name.lower() for f in enlarge.ENGINE.parent.iterdir()}; lack = [x for x in need if x.lower() not in here and not (Path(os.environ['SystemRoot']) / 'System32' / x).is_file() and not x.lower().startswith('api-ms')]
    print('放大程序要用', need); ok('放大程序要的文件都在（vulkan-1.dll 由显卡驱动带来）', not [x for x in lack if x.lower() != 'vulkan-1.dll'], lack)
    d = core.DATA / '放大试验'; d.mkdir(parents=True, exist_ok=True); from PIL import Image; Image.new('RGB', (64, 64), (90, 120, 160)).save(d / 'a.png')
    try: r = enlarge.enlarge(d / 'a.png', d / 'b.png', 2); ok('放大', Image.open(r).size == (128, 128))
    except core.Trouble as e: ok('没有显卡时说得清楚', '显卡' in str(e), e)
print('没过', bad); sys.exit(bool(bad))
