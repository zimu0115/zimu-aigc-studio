"""自动更新和卸载真走一遍：本机假的发布页 → 下载、核对、静默安装、重开；新版打不开要退回旧版；最后卸载，存档要还在。
用法：runtime\\python.exe Windows/renew.py <已经装好的工作台文件夹>（会被改动，只在试验机上用）"""
import hashlib, http.server, json, os, shutil, subprocess, sys, tempfile, threading, time, urllib.request
from pathlib import Path
from PIL import Image
APP = Path(sys.argv[1]).resolve(); ROOT = Path(__file__).resolve().parents[1]; KINDS = {'子牧AIGC工作台': ('ZimuAIGCStudio', 'zimu-aigc', 'v'), '子牧资产工作台': ('ZimuAssetStudio', 'zimu-asset', 'asset-v'), '子牧视频生成工作台': ('ZimuVideoStudio', 'zimu-video', 'video-v'), '子牧剧本工作台': ('ZimuScriptStudio', 'zimu-script', 'script-v')}
BRAND = next(k for k in KINDS if (APP / (k + '.exe')).is_file()); ID, KIND, TAG = KINDS[BRAND]; NAME = BRAND + '.exe'; OLD = (APP / 'app/版本.txt').read_text('utf-8').strip()
T = Path(tempfile.mkdtemp(prefix='更新 试-')).resolve(); HOME = T / '存档'; HOME.mkdir(); (HOME / '项目.json').write_text('{"items": []}', 'utf-8'); WEB = 8952; REL = {}; bad = []
def ok(name, yes, why=''): print('通过' if yes else '没过', name, '' if yes else why, flush=True); yes or bad.append(name)
work = T / 'work'; work.mkdir(); Image.open(APP / 'logo.png').save(work / 'app.ico', sizes=[(32, 32)]); (work / 'zh.isl').write_text('[Messages]\n'); (work / 'WebView2Setup.exe').write_bytes(b'MZ')
iss = (ROOT / 'Windows/installer.iss').read_text('utf-8-sig').replace('Compression=lzma2/max', 'Compression=zip/1').replace('SolidCompression=yes', 'SolidCompression=no'); (work / 'i.iss').write_text(iss, 'utf-8-sig')
def publish(version, broken=False, wrong=False):
    home = T / ('做' + version); shutil.copytree(APP, home, ignore=shutil.ignore_patterns('unins*', '__pycache__')); (home / 'app/版本.txt').write_text(version + '\n', 'utf-8')
    if broken: (home / 'app/server.py').write_text('raise SystemExit(1)\n')
    subprocess.run([r'C:\Program Files (x86)\Inno Setup 6\ISCC.exe', '/Qp', '/DName=' + BRAND, '/DId=' + ID, '/DVersion=' + version, '/DHome=' + str(home), '/DWork=' + str(work), '/O' + str(T), '/F%s-%s-windows-x64' % (KIND, version), str(work / 'i.iss')], check=True, stdout=subprocess.DEVNULL)
    shutil.rmtree(home); f = T / ('%s-%s-windows-x64.exe' % (KIND, version)); sha = '0' * 64 if wrong else hashlib.sha256(f.read_bytes()).hexdigest()
    REL.update(tag_name=TAG + version, body='试', html_url='', assets=[dict(name=f.name, size=f.stat().st_size, digest='sha256:' + sha, browser_download_url='http://127.0.0.1:%d/me/desk/releases/download/%s%s/%s' % (WEB, TAG, version, f.name))])
OTHERS = [dict(tag_name=g + '99.0.0', body='', html_url='', assets=[dict(name='%s-99.0.0-%s' % (k, s), size=1, digest='sha256:' + '0' * 64, browser_download_url='x') for s in ('windows-x64.exe', 'mac-arm64.zip')]) for _, k, g in KINDS.values() if k != KIND]      # 别的三个软件出了更高的版本，不能串
class Page(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        body = json.dumps(OTHERS + ([REL] if REL else [])).encode() if '/releases?' in self.path else (T / Path(self.path).name).read_bytes()
        self.send_response(200); self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
web = http.server.ThreadingHTTPServer(('127.0.0.1', WEB), Page); threading.Thread(target=web.serve_forever, daemon=True).start()
env = dict(os.environ, ZIMU_HOME=str(HOME), ZIMU_OUT=str(T / 'out'), ZIMU_KIT_FAKE='1', ZIMU_UPDATE_REPO='me/desk', ZIMU_UPDATE_API='http://127.0.0.1:%d' % WEB, ZIMU_UPDATE_SITE='http://127.0.0.1:%d' % WEB); env.pop('PSModulePath', None)
def base():
    try: return json.loads((HOME / 'runtime.json').read_text('utf-8'))['url']
    except (OSError, ValueError, KeyError): return ''
def health():
    try: return json.loads(urllib.request.urlopen(base() + '/health', timeout=2).read())
    except (OSError, ValueError): return {}
def up(want, n=120):
    for _ in range(n):
        h = health()
        if h.get('version') == want: return h
        time.sleep(.5)
    return {}
def post(path, body):
    try: d = json.loads(urllib.request.urlopen(urllib.request.Request(base() + path, json.dumps(body).encode(), {'Content-Type': 'application/json', 'X-Zimu': '1'}), timeout=60).read())
    except urllib.error.HTTPError as e: d = json.loads(e.read())
    if d.get('error'): raise RuntimeError(d['error'])
    return d
def ask(op, **b):
    d = post('/api/kit/' + op, b)
    if 'wait' not in d: return d['value']
    while True:
        w = post('/api/wait', dict(id=d['wait'], after=0))
        if w['done']:
            if w.get('error'): raise RuntimeError(w['error'])
            return w['value']
        time.sleep(.3)
def mine(): return subprocess.run(['powershell', '-NoProfile', '-Command', "Get-Process | ? { $_.Path -and $_.Path.StartsWith('%s\\') } | %% { $_.Id }" % APP], capture_output=True, text=True, env=env).stdout.split()
def close():      # 和点右上角的叉一样，不强关
    subprocess.run(['taskkill', '/IM', NAME], capture_output=True)
def result():
    f = HOME / '更新/结果.json'
    for _ in range(360):
        if f.exists():
            try: r = json.loads(f.read_text('utf-8')); f.unlink(); return r
            except (OSError, ValueError): pass
        time.sleep(.5)
    return {}
try:
    subprocess.Popen([str(APP / NAME)], env=env); ok('装好的能打开', up(OLD), (HOME / '日志.txt').read_text('utf-8', 'replace')[-1500:] if (HOME / '日志.txt').is_file() else '')
    publish('9.0.0', wrong=True); s = ask('check')['app']; ok('认得出有新版', s['has'] and s['latest'] == '9.0.0', s)
    try: ask('download'); ok('文件不一致就不用', False)
    except RuntimeError as e: ok('文件不一致就不用', '不一致' in str(e), e)
    publish('9.0.1'); ask('check'); s = ask('download'); ok('下载、核对都过了', s['ready'] == '9.0.1', s); t = time.time(); ask('apply'); close(); r = result(); ok('换成新版（%d 秒）' % (time.time() - t), r.get('ok') and up('9.0.1', 20), r)
    ok('存档备份了', (HOME / ('备份/更新前-%s/项目.json' % OLD)).is_file()); ok('旧版还留着', (HOME / '更新/旧版' / NAME).is_file())
    publish('9.0.2', broken=True); ask('check'); ask('download'); t = time.time(); ask('apply'); close(); r = result(); ok('新版打不开，退回旧版并重开（%d 秒）' % (time.time() - t), r.get('ok') is False and '退回旧版' in r.get('why', '') and up('9.0.1'), r)
    close(); time.sleep(8); left = mine(); ok('关掉后没有留下程序', not left, left)
    un = next(APP.glob('unins*.exe')); subprocess.run([str(un), '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], env=env)
    for _ in range(60):
        if not (APP / NAME).exists() and not (APP / 'app').exists(): break
        time.sleep(1)
    ok('卸载干净', not (APP / NAME).exists() and not (APP / 'app').exists(), [str(f) for f in APP.rglob('*')][:10] if APP.exists() else ''); ok('卸载不动存档', (HOME / '项目.json').is_file())
finally: web.shutdown()
print('没过', len(bad), bad); sys.exit(bool(bad))
