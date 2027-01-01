"""要靠官方小工具才能连的在线画布：即梦和小云雀。点一次「一键连接」，后台从官方地址装好，再带用户登录。
版本和校验码写死，文件对不上就丢掉；只装在自己的文件夹里，不要管理员密码，不动用户自己装的那份。"""
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import threading
import time
import urllib.request
import zipfile

import online
from libtv_backend import open_page

TOOLS = {
    'jimeng': dict(name='即梦', file='dreamina-canvas', version='1.6.1', size=34,
                   url='https://jimeng.jianying.com/canvas-cli/install/1_6_1_636510180/dreamina-canvas_darwin_arm64',
                   sha='ffd7008994456dbff5ee5fe8ff662d1093b4afea8406c86c8b940d441b935396'),
    'xiaoyunque': dict(name='小云雀', file='pippit-tool-cli', version='1.0.58', size=10,
                       url='https://github.com/Pippit-dev/cli/releases/download/v1.0.58/pippit-tool-cli-1.0.58-darwin-arm64.tar.gz',
                       sha='5ab2cad0f2d6505bcf43e8bc45de6864e691c612c07f73a119a93587a9dd0870'),
}
if os.name == 'nt':
    TOOLS['jimeng'].update(file='dreamina-canvas.exe', size=38, url='https://jimeng.jianying.com/canvas-cli/install/1_6_1_636510180/dreamina-canvas_windows_amd64.exe',
                           sha='01ab780c7f63081fc004d3466d56266f0195c6e1c0dc0699464588dea69487fc')
    TOOLS['xiaoyunque'].update(file='pippit-tool-cli.exe', size=13, url='https://github.com/Pippit-dev/cli/releases/download/v1.0.58/pippit-tool-cli-1.0.58-windows-amd64.zip',
                               sha='e6339e76ca3ec209545f8061b8d5f0bb419344a69c83746829958a754cf41362')
if os.environ.get('ZIMU_TOOLS_FAKE'):   # 测试：换成本机的假工具，不联网
    for _k, _v in json.loads(os.environ['ZIMU_TOOLS_FAKE']).items(): TOOLS[_k].update(_v)
PAGE = 'https://jimeng.jianying.com/ai-tool/cli-auth'       # 登录页只认这个官方地址
flows, seen, LOCK = {}, {}, threading.RLock()


def tool(key):
    t = TOOLS[key]
    return online.ROOT/'工具'/(key+'-'+t['version'])/t['file']


def install(key, say):
    t, to = TOOLS[key], tool(key)
    if to.is_file(): return
    say('正在装'+t['name']+'的官方小工具')
    try:
        got = io.BytesIO(); digest = hashlib.sha256()
        with urllib.request.urlopen(urllib.request.Request(t['url'], headers={'User-Agent': 'aigc-studio'}), timeout=30) as r:
            total = int(r.headers.get('Content-Length') or 0)
            while block := r.read(1 << 18):
                got.write(block); digest.update(block)
                if got.tell() > 400 << 20: raise ValueError('下载的文件不对，已经丢掉。')
                if total: say('正在装'+t['name']+'的官方小工具 %d%%' % (got.tell()*100//total))
    except OSError: raise ValueError('没有下载下来，请检查网络再点一次。') from None
    if digest.hexdigest() != t['sha']: raise ValueError('下载的文件不完整，已经丢掉，请再点一次。')
    data = got.getvalue()
    if t['url'].endswith('.tar.gz'):
        got.seek(0)
        with tarfile.open(fileobj=got) as pack:
            one = next((m for m in pack if m.isfile() and Path(m.name).name == t['file']), None)
            if not one: raise ValueError(t['name']+'的安装包变了，需要更新工作台。')
            data = pack.extractfile(one).read()
    if t['url'].endswith('.zip'):
        with zipfile.ZipFile(got) as pack:
            one = next((n for n in pack.namelist() if n.rsplit('/', 1)[-1] == t['file']), None)
            if not one: raise ValueError(t['name']+'的安装包变了，需要更新工作台。')
            data = pack.read(one)
    part = to.with_name(to.name+'.part')
    to.parent.mkdir(parents=True, exist_ok=True, mode=0o700); part.write_bytes(data); part.chmod(0o700); os.replace(part, to)


def surroundings(key):
    env = {k: v for k, v in os.environ.items() if k != 'XYQ_ACCESS_KEY' and not k.startswith('DREAMINA_CANVAS_')}
    return dict(env, DREAMINA_CANVAS_STATE_DIR=str(tool(key).parent/'记录')) if key == 'jimeng' else env


def run(key, *args, timeout=40):
    """返回它答的那段 JSON。即梦答错的话写在另一头，也收回来。"""
    env = surroundings(key)
    if key == 'jimeng': args = (*args, '--format', 'json', '--non-interactive')
    try: r = subprocess.run([str(tool(key)), *args], capture_output=True, text=True, timeout=timeout, env=env, stdin=subprocess.DEVNULL, cwd=tool(key).parent)
    except subprocess.TimeoutExpired: raise ValueError(TOOLS[key]['name']+'没有及时答复，请再试一次。') from None
    except OSError: raise ValueError(TOOLS[key]['name']+'的小工具打不开，请点「断开」后重新连接。') from None
    try: got = json.loads(r.stdout.strip() or r.stderr if key == 'jimeng' else r.stdout)
    except ValueError: got = None
    return (r.returncode, got) if isinstance(got, dict) else (r.returncode or 1, {})


def connected(key, force=False):
    if not tool(key).is_file(): return False
    with LOCK: old = seen.get(key)
    if old and not force and time.time()-old[0] < 600: return old[1]
    try: good = login_answer(key)
    except ValueError: return bool(old and old[1])
    with LOCK: seen[key] = (time.time(), good)
    return good


def login_answer(key):
    if key != 'jimeng': return run(key, 'status')[1].get('logged_in') is True
    code, got = run(key, 'auth', 'status')
    if code and not got: raise ValueError('没查到')       # 没答上来不算退出登录
    return (got.get('data') or {}).get('loggedIn') is True


def sign_in(key, f):
    """打开官方登录页，等用户点同意。"""
    if key == 'jimeng':
        got = (run(key, 'auth', 'login', '--no-browser', timeout=60)[1].get('data') or {}).get('challenge') or {}
        page, code = str(got.get('verificationUriComplete') or ''), str(got.get('deviceCode') or '')
        if not page.startswith(PAGE) or not code: raise ValueError('即梦没有给出登录页，请再点一次。')
        orders = ['auth', 'wait', '--device-code', code, '--timeout', '9m', '--format', 'json', '--non-interactive']; most = 560
    else: page, orders, most = '', ['login'], 330       # 小云雀会自己打开登录页，五分钟没点同意就退出
    p = subprocess.Popen([str(tool(key)), *orders], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, cwd=tool(key).parent, env=surroundings(key))
    f.update(state='login', note='', stop=lambda: p.poll() is None and p.terminate())
    if page: open_page(page)
    try: p.wait(most)
    except subprocess.TimeoutExpired: p.terminate()


def connect(key):
    """一键连接：装好就接着登录。重复点只会重新打开登录页，不会装两遍。"""
    with LOCK:
        f = flows.get(key)
        if f and f['state'] == 'working': return
        if f and f['state'] == 'login': f['stop']()
        f = flows[key] = dict(state='working', note='准备中', error='', stop=lambda: None)

    def go():
        try:
            install(key, lambda s: f.update(note=s))
            if connected(key, True): f.update(state='done'); return
            sign_in(key, f)
            if flows.get(key) is not f: return
            f.update(state='done') if connected(key, True) else f.update(state='failed', error='没有得到同意，'+TOOLS[key]['name']+'还没连上。')
        except (ValueError, OSError) as e:
            f.update(state='failed', error=str(e) if isinstance(e, ValueError) else '没有装好，请再点一次。')
    threading.Thread(target=go, daemon=True).start()


def state(key):
    f = flows.get(key) or {}
    s = f.get('state')
    return dict(waiting=s in ('working', 'login'), note=f.get('note', ''), error=f.get('error', ''), connected=s != 'working' and connected(key))


def forget(key):
    f = flows.pop(key, None)
    if f: f['stop']()
    if tool(key).is_file(): run(key, *(['auth', 'logout'] if key == 'jimeng' else ['logout']))
    shutil.rmtree(tool(key).parent, ignore_errors=True); seen.pop(key, None)
