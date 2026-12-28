"""云端真装一遍官方小工具：用工作台自己的安装代码，看装不装得上、认不认得出、启动得了。不登录，不出图。"""
import os, sys, time
from pathlib import Path
P = Path(sys.argv[1]); sys.path.insert(0, str(P)); import core, channels, kit, pins, system, enlarge, subprocess, json
bad = 0
def ok(name, yes, why=''):
    global bad; print('通过' if yes else '没过', name, why, flush=True); bad += not yes
print('电脑合适吗', kit.mac())
for k in sys.argv[2:]:
    t = time.time()
    try: r = kit.install(dict(id=k), lambda s: None); ok('装 ' + k, r['here'] and (r['version'] or k == 'montage'), '%s 用时 %d 秒 %s' % (r['version'], time.time() - t, kit.find(k)))
    except Exception as e: ok('装 ' + k, False, '%s %s' % (e, (kit.LOGS / (k + '.log')).read_text('utf-8', 'replace')[-1500:] if (kit.LOGS / (k + '.log')).is_file() else ''))
for r in kit.rows(True): print({k: r[k] for k in ('id', 'here', 'version', 'login', 'latest')})
if 'agy' in sys.argv: ok('没登录时说得清楚', kit.one('agy')['login'] is False); ok('来源认得出', kit.source('agy', kit.find('agy'))[0] == 'own', str(kit.source('agy', kit.find('agy'))))
if 'codex' in sys.argv: ok('Codex 没登录', kit.one('codex')['login'] is False, channels.codex())
if 'pins' in sys.argv:
    ok('找图工具：没登录', pins.signed() is False); r = pins.call('search', 80, words=['cinematic night street'], seen=[], each=5); ok('没登录就提示登录，不乱找', r.get('login') is True, str(r)[:200])
if 'enlarge' in sys.argv:
    d = core.DATA / '放大试验'; d.mkdir(parents=True, exist_ok=True); from PIL import Image; Image.new('RGB', (64, 64), (90, 120, 160)).save(d / 'a.png'); r = subprocess.run([str(enlarge.ENGINE), '-i', str(d / 'a.png'), '-o', str(d / 'b.png'), '-z', '4', '-s', '2', '-m', str(enlarge.HOME / 'models'), '-n', enlarge.MODEL, '-f', 'png'], capture_output=True, text=True, timeout=120); print('放大', r.returncode, (r.stderr or r.stdout)[-500:], (d / 'b.png').is_file())
print('没过', bad); sys.exit(bool(bad))
