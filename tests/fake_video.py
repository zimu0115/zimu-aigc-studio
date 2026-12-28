"""视频后台的测试版：界面和流程都是真的，火山方舟、LibTV 和 Codex 都换成假的。不联网，不花钱。"""
import json, os, runpy, subprocess, sys, time
from pathlib import Path
VIDEO = Path(__file__).resolve().parents[1] / 'video'; HOME = Path(os.environ['ZIMU_VIDEO_DATA'])
if 'ZIMU_LIBTV' not in os.environ: os.environ.update(ZIMU_LIBTV=str(Path(__file__).with_name('bin') / 'libtv'), ZIMU_LIBTV_STATE=str(HOME / '假LibTV.json'))   # 测试版绝不碰真的 LibTV，否则会真扣积分
os.environ.setdefault('ZIMU_ONLINE_HOME', str(HOME / '在线画布'))   # 测试版不碰真的登录
sys.path.insert(0, str(VIDEO)); sys.dont_write_bytecode = True
import seedance_backend as back, shutil
if os.environ.get('ZIMU_ONLINE_FAKE'):      # 假的可灵：地址都指到本机，授权页自动点同意
    import online, online_make, urllib.request
    base = os.environ['ZIMU_ONLINE_FAKE']; real_fetch = online.fetch
    online.PLATFORMS['kling']['mcp'] = base + '/mcp'
    online.endpoints = lambda k: dict(issuer=base, authorization_endpoint=base + '/agree', token_endpoint=base + '/token', registration_endpoint=base + '/register', scopes_supported=['x'])
    def fetch(req, timeout, name):
        if req.full_url.startswith('https://klingai.com/'): req = urllib.request.Request(base + '/upload', req.data, dict(req.headers))
        return real_fetch(req, timeout, name)
    online.fetch = fetch; online_make.open_page = lambda url: urllib.request.build_opener(urllib.request.ProxyHandler({})).open(url).read()
    nap = time.sleep; online_make.time = type('T', (), dict(time=time.time, monotonic=time.monotonic, sleep=staticmethod(lambda s: nap(min(s, 1)))))
popen = subprocess.Popen; subprocess.Popen = lambda cmd, *a, **k: popen(['/usr/bin/true'] if isinstance(cmd, list) and cmd[0] == 'open' else cmd, *a, **k)      # 测试不弹访达
import online_kit; online_kit.open_page = lambda url: open(HOME / '打开过的网页', 'a').write(url + '\n')      # 测试不弹真网页
real_which = shutil.which; shutil.which = lambda name, *a, **k: str(Path(__file__).with_name('bin') / 'codex') if name == 'codex' else real_which(name, *a, **k)
root = HOME / '测试密钥'; root.mkdir(parents=True, exist_ok=True); (root / 'api_key').write_text('test-only') if not os.environ.get('ZIMU_FAKE_NOKEY') else None; sent = HOME / '假提交.json'
back.client.ROOT = root; back.client.CONFIG = root / 'config.json'
if not back.client.CONFIG.exists(): back.client.CONFIG.write_text(json.dumps(dict(base_url=back.OFFICIAL, video_model='doubao-seedance-2-0-260128')))
def api(config, path, payload=None):
    rows = json.loads(sent.read_text()) if sent.exists() else {}
    if payload is not None:
        tid = 'cgt-test-%d' % (len(rows) + 1); rows[tid] = dict(time=time.time(), payload=payload); sent.write_text(json.dumps(rows, ensure_ascii=False)); return dict(id=tid)
    tid = path.rsplit('/', 1)[-1]; row = rows[tid]
    if time.time() - row['time'] < 2: return dict(id=tid, status='running')
    return dict(id=tid, status='succeeded', model=row['payload'].get('model'), duration=5, ratio='16:9', resolution='720p', content=dict(video_url='https://test.invalid/a.mp4'))
back.client.api = api
def collect(self, job, result):
    target = Path(job['out']) / (self.a.safe_name(job['title']) + '-v%02d.mp4' % job['version'])
    if not target.exists(): subprocess.run(['/opt/homebrew/bin/ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:d=2:r=24', '-pix_fmt', 'yuv420p', str(target)], check=True)
    self.register_video(job, result, target)
back.SeedanceWorkflow.collect_result = collect
sys.argv[0] = str(VIDEO / 'server.py'); runpy.run_path(str(VIDEO / 'server.py'), run_name='__main__')
