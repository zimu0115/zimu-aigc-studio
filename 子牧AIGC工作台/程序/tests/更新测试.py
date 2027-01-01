"""更新框架：用本机假的发布页走真的下载、核对、替换、重开、退回。用法：runtime/bin/python3 -B tests/更新测试.py <打好的 App>
四个软件都能测，按软件编号认自己的安装包。不碰正式的软件和存档，全在临时文件夹里。"""
import hashlib, http.server, json, os, plistlib, shutil, subprocess, sys, tempfile, threading, time, urllib.request
from pathlib import Path
SRC = Path(sys.argv[1]).resolve(); T = Path(tempfile.mkdtemp(prefix='zimu-update-')).resolve(); NAME = SRC.name; PORT = int(os.environ.get('ZIMU_TEST_PORT', 8951)); WEB = PORT + 1; bad = []; REL = {}; OTHER = []      # OTHER：别的发布，排在前面，和 GitHub 一样新的在前
PACKS = {'local.zimu.aigcstudio': ('zimu-aigc', 'v'), 'local.zimu.assetstudio': ('zimu-asset', 'asset-v'), 'studio.zimu.videogenerator': ('zimu-video', 'video-v'), 'local.zimu.scriptstudio': ('zimu-script', 'script-v')}
KIND, TAG = PACKS[plistlib.loads((SRC / 'Contents/Info.plist').read_bytes())['CFBundleIdentifier']]; REST = [p for p, _ in PACKS.values() if p != KIND]      # 四个软件同在一个项目里发布，标签开头不一样
def ok(name, yes, why=''): print('通过' if yes else '没过', name, '' if yes else why, flush=True); yes or bad.append(name)
def make(version, broken=False, ident=None):
    app = T / version / NAME; app.parent.mkdir(); subprocess.run(['/bin/cp', '-Rc', SRC, app], check=True)
    p = app / 'Contents/Info.plist'; d = plistlib.loads(p.read_bytes()); d.update(CFBundleShortVersionString=version, CFBundleVersion=version); d.update(dict(CFBundleIdentifier=ident) if ident else {}); p.write_bytes(plistlib.dumps(d))
    prog = app / 'Contents/Resources/程序'; (prog / '版本.txt').write_text(version + '\n', 'utf-8')
    if broken: (prog / 'server.py').write_text('raise SystemExit(1)\n')
    subprocess.run(['/usr/bin/codesign', '--force', '--deep', '--sign', '-', app], check=True, capture_output=True); return app
def publish(version, wrong=False, digest=True, **k):
    app = make(version, **k); z = T / ('%s-%s-mac-arm64.zip' % (KIND, version)); subprocess.run(['/usr/bin/ditto', '-ck', '--keepParent', app, z], check=True); shutil.rmtree(app.parent)
    sha = hashlib.sha256(z.read_bytes()).hexdigest(); sha = '0' * 64 if wrong else sha
    REL.update(tag_name=TAG + version, body='- 测试新版 ' + version, html_url='', assets=[dict(name=z.name, size=z.stat().st_size, digest='sha256:' + sha if digest else None, browser_download_url='http://127.0.0.1:%d/me/desk/releases/download/%s%s/%s' % (WEB, TAG, version, z.name))])
class Page(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.startswith('/repos/me/desk/releases?'): body = json.dumps(OTHER + ([REL] if REL else [])).encode()
        elif self.path == '/repos/me/desk': body = b'{"stargazers_count": 1}'
        else: body = (T / Path(self.path).name).read_bytes()
        self.send_response(200); self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
web = http.server.ThreadingHTTPServer(('127.0.0.1', WEB), Page); threading.Thread(target=web.serve_forever, daemon=True).start()
HOME = T / '存档'; HOME.mkdir(); (HOME / '项目.json').write_text('{"items": []}', 'utf-8'); APP = T / 'run' / NAME; opener = T / 'open.sh'
env = dict(os.environ, ZIMU_HOME=str(HOME), ZIMU_VIDEO_DATA=str(HOME / '视频'), ZIMU_OUT=str(T / 'out'), ZIMU_VIDEO_OUT=str(T / 'vout'), ZIMU_VIDEO_PORT=str(PORT + 2), ZIMU_KIT_FAKE='1', ZIMU_UPDATE_REPO='me/desk', ZIMU_UPDATE_API='http://127.0.0.1:%d' % WEB, ZIMU_UPDATE_SITE='http://127.0.0.1:%d' % WEB, ZIMU_UPDATE_OPEN='/bin/bash ' + str(opener), PYTHONDONTWRITEBYTECODE='1')
opener.write_text('P="$1/Contents/Resources/程序"; echo "$1" >> "%s"; (nohup "$P/runtime/bin/python3" "$P/server.py" --port %d >/dev/null 2>&1 &)\n' % (T / 'opened', PORT), 'utf-8')
def start(): subprocess.run(['/bin/bash', opener, APP], env=env, check=True); return up()
def health():
    try: return json.loads(urllib.request.urlopen('http://127.0.0.1:%d/health' % PORT, timeout=2).read())
    except (OSError, ValueError): return {}
def up(want='', n=80):
    for _ in range(n):
        h = health()
        if h and (not want or h['version'] == want): return h
        time.sleep(.5)
    return {}
def post(path, body):
    r = urllib.request.Request('http://127.0.0.1:%d%s' % (PORT, path), json.dumps(body).encode(), {'Content-Type': 'application/json', 'X-Zimu': '1'})
    try: d = json.loads(urllib.request.urlopen(r, timeout=60).read())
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
def refuse(op, word, **b):
    try: ask(op, **b); return False, '没有拦住'
    except RuntimeError as e: return word in str(e), str(e)
def quit_app(): os.kill(health()['pid'], 15)
def result():
    f = HOME / '更新/结果.json'
    for _ in range(240):
        if f.exists() and (r := json.loads(f.read_text('utf-8'))): f.unlink(); return r
        time.sleep(.5)
    return {}
try:
    APP.parent.mkdir(); os.rename(make('1.0.0'), APP); h = start(); ok('自带的 Python 能把打包好的后台跑起来', h.get('version') == '1.0.0', h)
    s = ask('check')['app']; ok('仓库里还没发布过，照实说', s['error'] == '还没有发布过版本。' and not s['has'], s)
    def other(v, name, **k): return dict(dict(tag_name='v' + v, body='别的 ' + v, assets=[dict(name=name % v, size=1, digest='sha256:' + '0' * 64, browser_download_url='x')]), **k)
    WINPACK, MACPACK = KIND + '-%s-windows-x64.exe', KIND + '-%s-mac-arm64.zip'
    OTHER[:] = [other('3.0.0', WINPACK)]; s = ask('check')['app']; ok('只出了 Windows 新版，Mac 不提醒', not s['has'] and not s['error'], s)
    OTHER[:] = [other('3.0.0', WINPACK), other('1.0.5', MACPACK), other('1.0.7', MACPACK), other('4.0.0', MACPACK, prerelease=True), other('5.0.0', MACPACK, draft=True), *[other('6.0.0', p + '-%s-mac-arm64.zip') for p in REST], *[other('7.0.0', p + '-%s-windows-x64.exe') for p in REST]]
    s = ask('check')['app']; ok('别的软件和 Windows 出了更高的版本，只认自己最高的那一版', s['latest'] == '1.0.7' and s['notes'] == '别的 1.0.7' and s['has'] and s['file']['url'] == 'x', s); OTHER[:] = [other('3.0.0', WINPACK)]
    import importlib; sys.path.insert(0, str(Path(__file__).resolve().parent.parent)); os.environ['ZIMU_HOME'] = str(T / '规则'); u = importlib.import_module('update'); rows = [other('3.1.0', MACPACK), other('3.0.0', WINPACK), other('2.0.0', WINPACK)]; keepit = u.PACK
    u.PACK = KIND + r'-[\d.]+-windows-x64\.exe'; ok('反过来：最新的是 Mac 版，Windows 拿到自己的 3.0.0', u.mine(rows)[0]['tag_name'] == 'v3.0.0'); u.PACK = keepit
    publish('0.9.0'); ok('发布的比现在旧，不提醒', not ask('check')['app']['has'])
    publish('1.0.10', wrong=True); s = ask('check')['app']; ok('1.0.10 比 1.0.0 新，认得出来', s['has'] and s['latest'] == '1.0.10', s)
    ok('文件和发布的不一致，不用', *refuse('download', '不一致')); ok('没下载好时不能换', *refuse('apply', '还没有下载好'))
    publish('1.0.11', digest=False); ask('check'); ok('没有校验信息，不下载', *refuse('download', '没有校验信息'))
    publish('1.0.12', ident='com.other.app'); ask('check'); ok('不是这个软件的包，不用', *refuse('download', '不完整'))
    publish('1.1.0'); ask('check'); s = ask('download'); ok('下载、核对都过了，等着换', s['ready'] == '1.1.0' and health()['version'] == '1.0.0', s)
    ask('apply'); quit_app(); r = result(); ok('重启后换成新版', r.get('ok') and up('1.1.0', 10).get('version') == '1.1.0', r)
    ok('换之前备份了存档', (HOME / '备份/更新前-1.0.0/项目.json').exists()); ok('旧版还留着', (HOME / '更新/旧版' / NAME).is_dir()); ok('换完签名完好', not subprocess.run(['/usr/bin/codesign', '--verify', '--deep', APP]).returncode)
    ok('换好后不再提醒', not ask('news')['app']['ready'])
    publish('1.2.0', broken=True); ask('check'); ask('download'); t = time.time(); ask('apply'); quit_app(); r = result()
    ok('新版打不开，自动退回旧版并重开（%d 秒）' % (time.time() - t), r.get('ok') is False and '退回旧版' in r.get('why', '') and up('1.1.0').get('version') == '1.1.0', r)
    ok('退回后项目还在', (HOME / '项目.json').exists())
finally:
    h = health(); h and os.kill(h['pid'], 15); web.shutdown(); time.sleep(1); shutil.rmtree(T, ignore_errors=True)
print('更新 全部通过' if not bad else '更新 %d 项没过：%s' % (len(bad), '、'.join(bad))); sys.exit(bool(bad))
