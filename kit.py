"""工作台要用的外部软件：查有没有、是不是登录了、有没有新版，缺的从官方地址装上。
只用各家公开的安装办法，装在用户自己的文件夹里，不要管理员密码；账号密码由用户在官方页面自己填，这里看不到。"""
import hashlib, json, os, platform, re, shutil, signal, subprocess, sys, threading, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import channels, pins, system
from system import WIN
from core import DATA, ENV, SOLO, Trouble, read, uid, which, write

FAKE = os.environ.get('ZIMU_FAKE') == '1' or os.environ.get('ZIMU_KIT_FAKE') == '1'      # 测试时只演一遍，不碰真的软件
SETTING = DATA / '设置.json'; LOGS = DATA / '安装记录'
LIBTV = 'https://liblibai-web-static.liblib.cloud/cli/'; LIBTV_NEWS = 'https://api2.liblib.art/api/www/landing-activities/getById?id=240'      # 版本以这个接口为准，latest 文件夹里是旧的
# need：must 必需，good 推荐，more 可选。script 是官方安装脚本，host 是检查网络时要连的地方
KITS = dict(
    agy=dict(name='Gemini（agy）', use='写剧本、画图', need='must', size=300, account='谷歌账号', script='https://antigravity.google/cli/install.sh', site='https://antigravity.google/docs/cli/install'),
    libtv=dict(name='LibTV', use='生成视频、声音和图片', need='more', size=60, account='LibTV 账号', script=LIBTV + 'latest/install-libtv-cli.sh', site='https://www.liblib.tv/'),
    codex=dict(name='Codex', use='画预演分镜、写提示词', need='good', size=360, account='ChatGPT 账号', script='https://chatgpt.com/codex/install.sh', site='https://developers.openai.com/codex/cli/'),
    trae=dict(name='豆包（TRAE）', use='写剧本、写提示词 · 字节官方', need='more', size=520, account='TRAE 账号', script='https://trae.cn/trae-cli/install.sh', site='https://www.trae.cn/'),
    kimi=dict(name='Kimi', use='写剧本、写提示词 · 要有 Kimi 会员', need='more', size=190, account='Kimi 账号', script='https://code.kimi.com/kimi-code/install.sh', site='https://www.kimi.com/code'),
    buddy=dict(name='DeepSeek（CodeBuddy）', use='写剧本、写提示词 · 腾讯官方，微信登录', need='more', size=220, account='微信', script='https://www.codebuddy.cn/cli/install.sh', site='https://www.codebuddy.cn/'),
    pins=dict(name='Pinterest 找图', use='去 Pinterest 找参考图 · 工作台自带', need='more', size=0, account='Pinterest 账号', script='', site='https://www.pinterest.com/'),
    montage=dict(name='OpenMontage', use='剪辑用 · 教 AI 怎么剪片子的规范', need='more', size=90, account='', script='', site='https://github.com/OpenMontageInc/OpenMontage'),
    remotion=dict(name='Remotion', use='剪辑用 · 在本机把片段合成一条片子', need='more', size=660, account='', script='', site='https://www.remotion.dev/'),
    claude=dict(name='Claude', use='多一个写文字的选择', need='more', size=390, account='Claude 账号', script='https://claude.ai/install.sh', site='https://code.claude.com/docs/en/setup'))
for _k in (*channels.HIDDEN, *(('montage', 'remotion') if SOLO else ())): KITS.pop(_k, None)      # 独立版不剪片，剪辑工具不用装
if SOLO:
    for _k in ('trae', 'kimi', 'buddy'): KITS[_k]['use'] = KITS[_k]['use'].replace('写剧本', '写设定')
if SOLO: KITS['agy']['use'] = '写设定、画图、调色'; KITS['codex']['use'] = '写设定和提示词，也能画图、调色'; KITS['libtv']['use'] = '生成声音，也能画图'
# 剪辑工具装在自己的文件夹里，不碰电脑上别的 Node。版本写死，所有电脑装出来都一样；要升级就改这里，旧的会显示成「未安装」，重装一次
EDIT = Path(os.environ.get('ZIMU_EDIT_HOME') or Path.home() / '.zimu-edit'); STUDIO = EDIT / 'OpenMontage/remotion-composer'
NODES = EDIT / 'node' if WIN else EDIT / 'node/bin'; NODER = NODES / ('node.exe' if WIN else 'node')
MONTAGE = 'cdf36a075870201b164c1d865c00dbf7243c9ac0'; NODE = ('22.24.0', '4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366' if WIN else '3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b')
if WIN:                                                                      # 官方给 Windows 的安装脚本是 .ps1
    for _k in ('agy', 'libtv', 'codex', 'claude', 'trae', 'kimi', 'buddy'):
        if _k in KITS: KITS[_k]['script'] = KITS[_k]['script'].replace('.sh', '.ps1')
LOCK = threading.RLock(); RUNNING = {}; SEEN = dict(time=0, rows=None); NEW = {}
MARK = DATA / '假安装.json'

def setting(**more):
    with LOCK:
        now = read(SETTING) or {}
        if more: now.update(more); write(SETTING, now)
        return now
def run(cmd, timeout=25):
    try: r = subprocess.run([str(c) for c in cmd], capture_output=True, text=True, timeout=timeout, env=ENV, stdin=subprocess.DEVNULL); return r.returncode, r.stdout + r.stderr
    except (OSError, subprocess.SubprocessError): return 1, ''
def get(url, timeout=12, most=2 << 20):
    req = urllib.request.Request(url, headers={'User-Agent': 'aigc-studio'})
    with urllib.request.urlopen(req, timeout=timeout) as r: return r.read(most).decode('utf-8', 'replace')
def number(text): m = re.search(r'\d+(?:\.\d+)+', str(text or '')); return m[0] if m else ''
def newer(a, b):
    """a 是不是比 b 新。读不出版本号就当不是，宁可不提醒，也不乱提醒。"""
    key = lambda s: [int(x) for x in number(s).split('.')] if number(s) else []
    a, b = key(a), key(b); n = max(len(a), len(b)); return bool(a and b) and a + [0] * (n - len(a)) > b + [0] * (n - len(b))
def find(k):
    if k == 'pins': return str(pins.TOOL)                                 # 工作台自带，不用装
    if k == 'montage': f = EDIT / 'OpenMontage/AGENT_GUIDE.md'; return str(f) if f.is_file() and (EDIT / 'OpenMontage/.zimu').is_file() and (EDIT / 'OpenMontage/.zimu').read_text().strip() == MONTAGE else ''
    if k == 'remotion': f = NODER; return str(f) if f.is_file() and (STUDIO / 'node_modules/.zimu').is_file() and (STUDIO / 'node_modules/.zimu').read_text().strip() == NODE[0] else ''
    try: return getattr(channels, k)()
    except Trouble: return ''

def libtv_news():
    d = json.loads(json.loads(get(LIBTV_NEWS))['data']['linkUrl']); url = d['install']['PowerShell' if WIN else 'shell']
    if not url.startswith(LIBTV) or not number(d['version']): raise ValueError('地址不对')
    return d['version'], url
def proxy():
    """curl 不看系统里设的代理，浏览器能上而它不能。装东西时把系统的代理、和「哪些网站不走代理」的名单一起告诉它。"""
    p = {k + '_proxy': v for k, v in urllib.request.getproxies().items() if k in ('http', 'https')}
    if not p or ENV.get('https_proxy') or ENV.get('HTTPS_PROXY'): return {}
    skip = system.unproxied() if WIN else re.findall(r'^\s+\d+ : (\S+)$', run(['/usr/sbin/scutil', '--proxy'], 5)[1], re.M); return dict(p, no_proxy=','.join(dict.fromkeys(['127.0.0.1', 'localhost', *(y for x in skip for y in ((x[2:], x[1:]) if x.startswith('*.') else (x,)))])))

# ---- 查 ----
def login_ok(k, path):
    """返回（登录了没有，补充说明）。没查到就返回 None，不当成没登录。"""
    if k == 'pins': return pins.signed(), ''
    if k == 'buddy': return channels.signed(path, True), ''
    if k == 'kimi':                                                        # 它没有查登录的口令；登录后才有能用的型号
        code, out = run([path, 'provider', 'list', '--json'])
        try: return bool(json.loads(out)['models']), ''
        except (ValueError, KeyError, TypeError): return None, ''
    cmd = [path, *dict(trae=('login', 'status'), agy=('login', '--status'), codex=('login', 'status'), claude=('auth', 'status'), libtv=('account', 'info'))[k]]; code, out = run(cmd)
    if code: code, out = run(cmd)                                          # 电脑忙、网络抖一下也会失败，再问一次才算
    if code and not out.strip(): return None, ''                           # 一个字都没回，是没查到，不是没登录
    if k == 'claude': return '"loggedIn": true' in out, ''
    name = re.search(r'"memberName":\s*"([^"]+)"', out) if k == 'libtv' else re.search(r'[\w.+-]+@[\w.-]+\w', out) if k == 'agy' else None
    return code == 0, (name[1] if k == 'libtv' else name[0]) if name and code == 0 else ''
def one(k):
    s = KITS[k]; base = dict(id=k, name=s['name'], use=s['use'], need=s['need'], size=s['size'], account=s['account'], site=s['site'], ai=k in channels.AIS, busy=RUNNING.get(k, {}).get('note', '') if k in RUNNING else '')
    if FAKE: f = (read(MARK) or {}).get(k) or {}; return dict(base, here=bool(f) or k == 'pins', version=f.get('version', ''), login=f.get('login') if f else False, who='', latest='')
    path = find(k)
    if not path: return dict(base, here=False, version='', login=False, who='', latest='')
    if k in ('montage', 'remotion'): return dict(base, here=True, version=number((read(STUDIO / 'node_modules/remotion/package.json') or {}).get('version')) if k == 'remotion' else '', login=True, who='', latest='')      # 不用登录
    version = '' if k == 'pins' else number(run([path, '--version'])[1]); ok, who = login_ok(k, path); ok and k in ('trae', 'kimi') and threading.Thread(target=channels.stock, args=(k,), daemon=True).start(); late = (NEW.get(k) or '')
    return dict(base, here=True, version=version, login=ok, who=who, latest=late if newer(late, version) else '')
def rows(force=False):
    with LOCK: old = SEEN['rows']
    if old and not force and time.time() - SEEN['time'] < 60 and not RUNNING: return old
    with ThreadPoolExecutor(5) as ex: got = list(ex.map(one, KITS))
    SEEN.update(time=time.time(), rows=got); return got
def chip(good, bad, ver):
    good.append('M 芯片') if platform.machine() == 'arm64' else bad.append('这台是 Intel 芯片的 Mac，工作台只支持 M 芯片')
    good.append('macOS ' + ver) if int(ver.split('.')[0]) >= 13 else bad.append('系统是 macOS %s，请先升级到 13 或更新' % ver)
def mac():
    """这台 Mac 合不合适，装东西之前先看一眼。"""
    if FAKE: return dict(ok=True, text=('' if WIN else 'M 芯片 · ') + '系统版本合适 · 空间够 · 网络能连上', bad=[])
    good, bad = [], []; ver = platform.mac_ver()[0]; free = shutil.disk_usage(Path.home()).free / 1e9
    if WIN: a, b = system.fit(); good += a; bad += b
    else: chip(good, bad, ver)
    good.append('剩余空间 %d GB' % free) if free > 5 else bad.append('只剩 %.1f GB 空间，请先腾出 5 GB' % free)
    def reach(row):
        try: get(row[1], 8, 1); return ''
        except Exception as e: return '' if isinstance(e, urllib.error.HTTPError) else row[0]        # 对方有回应就算连得上
    with ThreadPoolExecutor(5) as ex: lost = [x for x in ex.map(reach, (('谷歌', KITS['agy']['script']), ('OpenAI', KITS['codex']['script']), ('LibTV', KITS['libtv']['script']), ('TRAE', KITS['trae']['script']), ('Kimi', KITS['kimi']['script']))) if x]
    home = [x for x in lost if x not in ('谷歌', 'OpenAI')]; note = '%s 现在连不上。可以换成豆包、Kimi 或 DeepSeek，国内网络就能用' % '、'.join(x for x in lost if x not in home) if len(lost) > len(home) else ''
    good.append('网络能连上') if not home else bad.append('现在连不上 %s，请检查网络' % '、'.join(home))
    return dict(ok=not bad, text=' · '.join(good), bad=bad, note=note)

# ---- 装 ----
def shell(k, cmd, note, minutes=60, env=None, cwd=None):
    """在后台跑一条安装命令。进度条没有真实百分比，就只报用了多久，不编数字。"""
    LOGS.mkdir(parents=True, exist_ok=True); log = LOGS / (k + '.log'); begin = time.time()
    with open(log, 'wb') as f:
        p = subprocess.Popen([str(c) for c in cmd], stdin=subprocess.DEVNULL, stdout=f, stderr=f, env=dict(ENV, **proxy(), **(env or {})), **system.apart(), cwd=str(cwd or Path.home()))
        RUNNING[k]['process'] = p
        while p.poll() is None:
            time.sleep(.5); spent = int(time.time() - begin); note('正在下载安装 · 已用 %s' % ('%d 分 %d 秒' % divmod(spent, 60) if spent >= 60 else '%d 秒' % spent))
            if RUNNING[k].get('stop') or spent > minutes * 60:
                system.end(p.pid, signal.SIGTERM)
                p.wait(); raise Trouble('已停止。' if RUNNING[k].get('stop') else '等了 %d 分钟还没装好，多半是网络太慢，可以再试一次。' % minutes)
    text = log.read_text('utf-8', 'replace')
    if p.returncode: raise Trouble(reason(text))
    return text
def reason(text):
    if re.search(r'Could not resolve|remote name could not be|Unable to connect|Network or DNS|Failed to connect|timed out|Connection (refused|reset)|SSL_|Could not connect|curl: \((6|7|28|35|52|56)\)', text, re.I): return '网络没连上，没有装好。检查网络后点「重试」。'
    if re.search(r'No space left', text, re.I): return '电脑空间不够，腾出一些再点「重试」。'
    if re.search(r'Access.{0,20} denied|Permission denied|not permitted|Read-only', text, re.I): return '没有写入权限，没有装好。可以点「官网」手动安装。'
    if re.search(r'checksum|sha256|sha512|digest', text, re.I) and re.search('mismatch|match|不一致|abort', text, re.I): return '下载的文件不完整，已经丢掉。请点「重试」。'
    return '没有装好。可以点「重试」，或点「官网」手动安装。'
def fetch(k, url, to, note, minutes=60): shell(k, [system.CURL, '-fL', '--proto', '=https', '--proto-redir', '=https', '--connect-timeout', '20', '--retry', '2', '-sS', '-o', Path(to).name, url], note, minutes, cwd=Path(to).parent); return Path(to)
TAR = '''import sys, tarfile
a = sys.argv[1:]
if len(a) != 4 or a[0] != '-xzf' or a[2] != '-C': sys.exit('tar: ' + ' '.join(a))
with tarfile.open(a[1]) as t: t.extractall(a[3], filter='data')
'''
def own_tar(d):
    """用户名是中文的电脑：Codex 官方安装脚本用系统自带的 tar 解压，在有的 Windows 上打不开中文路径。安装时在前面垫一个自己的 tar。"""
    (d / 'tar.py').write_text(TAR, 'ascii'); (d / 'tar.cmd').write_text('@"%ZIMU_PY%" -I "%~dp0tar.py" %*\r\n', 'ascii', newline='')
    return dict(ZIMU_PY=sys.executable, PATH=os.pathsep.join((str(d), ENV['PATH'])))
def official(k, note):
    d = DATA / '临时' / uid(); d.mkdir(parents=True)
    try:
        url, more = KITS[k]['script'], {}
        if k == 'libtv':
            try: version, url = libtv_news(); more = dict(LIBTV_CLI_VERSION=version)
            except (OSError, ValueError, KeyError, TypeError): raise Trouble('LibTV 的下载接口没有回应，请过一会儿点「重试」。')
        f = fetch(k, url, d / ('install.ps1' if WIN else 'install.sh'), note, 2); head = f.read_bytes()[:400]
        if (head.lstrip(b'\xef\xbb\xbf \r\n')[:1] in (b'<', b'{', b'') if WIN else head[:2] != b'#!'): raise Trouble('官方地址返回的不是安装程序，多半是网络被拦住了。请换个网络再试。')
        if WIN and k == 'codex' and not str(Path.home()).isascii(): more = own_tar(d)
        shell(k, ['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f] if WIN else ['/bin/bash', f], note, env=dict(CODEX_NON_INTERACTIVE='1', LIBTV_CLI_SKIP_PROFILE='1', **({} if WIN else dict(SHELL='/bin/zsh', TERM='dumb')), **more))
    finally: shutil.rmtree(d, ignore_errors=True)
def unpack(k, pack, to, note):
    """先解到旁边，完整了再换上去，中途停了不会留下半份。"""
    d = pack.with_name('解压'); d.mkdir(); system.unpack(pack, d) if WIN else shell(k, ['/usr/bin/tar', '-xzf', pack, '-C', d, '--strip-components', '1'], note, 5)
    if to.exists(): shutil.rmtree(to)
    to.parent.mkdir(parents=True, exist_ok=True); os.replace(d, to)
def montage(note, k='montage'):
    d = EDIT / 'dl' / uid(); d.mkdir(parents=True); keep = STUDIO / 'node_modules'
    try:
        f = fetch(k, 'https://codeload.github.com/OpenMontageInc/OpenMontage/tar.gz/' + MONTAGE, d / 'a.tar.gz', note, 30)
        if keep.is_dir(): os.replace(keep, d / 'node_modules')                  # 换新版时，装好的 Remotion 组件先留着
        unpack(k, f, EDIT / 'OpenMontage', note)
        if not (EDIT / 'OpenMontage/AGENT_GUIDE.md').is_file() or not (STUDIO / 'package-lock.json').is_file(): raise Trouble('下载的 OpenMontage 不完整，请点「重试」。')
        (EDIT / 'OpenMontage/.zimu').write_text(MONTAGE)
    finally:
        if (d / 'node_modules').is_dir() and STUDIO.is_dir() and not keep.exists(): os.replace(d / 'node_modules', keep)
        shutil.rmtree(d, ignore_errors=True)
def remotion(note):
    """Remotion 跑在 Node 上，工程用 OpenMontage 自带的那一份，缺了一起装。"""
    if not find('montage'): montage(note, 'remotion')
    d = EDIT / 'dl' / uid(); d.mkdir(parents=True); node = NODES
    try:
        if number(run([NODER, '--version'])[1]) != NODE[0]:
            f = fetch('remotion', 'https://nodejs.org/dist/v%s/node-v%s-%s' % (NODE[0], NODE[0], 'win-x64.zip' if WIN else 'darwin-arm64.tar.gz'), d / ('n.zip' if WIN else 'n.tar.gz'), note, 30)
            if hashlib.sha256(f.read_bytes()).hexdigest() != NODE[1]: raise Trouble('下载的 Node 不完整，已经丢掉。请点「重试」。')
            unpack('remotion', f, EDIT / 'node', note)
        env = dict(PATH=os.pathsep.join((str(node), ENV['PATH'])) if WIN else '%s:/usr/bin:/bin' % node, npm_config_cache=str(EDIT / 'dl/npm')); go = lambda *a: shell('remotion', [NODER, *a], note, 40, env, STUDIO)
        go(EDIT / ('node' if WIN else 'node/lib') / 'node_modules/npm/bin/npm-cli.js', 'ci', '--no-audit', '--no-fund', '--loglevel=error'); go(STUDIO / 'node_modules/@remotion/cli/remotion-cli.js', 'browser', 'ensure')
        (STUDIO / 'node_modules/.zimu').write_text(NODE[0])
    finally: shutil.rmtree(EDIT / 'dl', ignore_errors=True)
SETUP = dict(montage=montage, remotion=remotion)
def begin(k):
    if k not in KITS: raise Trouble('没有这个软件。')
    with LOCK:
        if k in RUNNING: raise Trouble(KITS[k]['name'] + ' 正在处理，不用重复点。')
        RUNNING[k] = dict(note='准备中')
def install(b, note):
    k = b['id']; begin(k); say = lambda t: (RUNNING[k].update(note=t), note(t))
    try:
        if FAKE:
            for n in range(4): say('正在下载安装 · 已用 %d 秒' % n); time.sleep(.25)
            if k == os.environ.get('ZIMU_KIT_FAIL'): raise Trouble('网络没连上，没有装好。检查网络后点「重试」。')
            with LOCK: write(MARK, dict(read(MARK) or {}, **{k: dict(version='1.0.0', login=not KITS[k]['account'])}))
        elif not find(k):
            SETUP.get(k, lambda n: official(k, n))(say); say('正在检查能不能用'); path = find(k)
            if not path or k != 'montage' and run([path, '--version'], 60)[0]: raise Trouble('装是装了，但打不开。请点「重试」，或点「官网」手动安装。')
    finally: RUNNING.pop(k, None); SEEN['time'] = 0
    return one(k)
def stop(k):
    if k in RUNNING: RUNNING[k]['stop'] = True

# ---- 登录 ----
def login(k, terminal):
    if FAKE:
        with LOCK: now = read(MARK) or {}; now.setdefault(k, {}).update(login=True); write(MARK, now)
        return '测试：已登录'
    if k == 'pins': pins.door(); return '请在弹出的小窗口里登录 Pinterest，登录好这里会自动变绿。'
    if k == 'kimi': return kimi_door()
    if k == 'buddy': return buddy_door()
    if k == 'trae' and not run([channels.trae(), 'login', '--from-app'], 20)[0]: return '已经沿用 TRAE App 里的登录，不用再登。'
    if k == 'trae': terminal(k); return '已打开登录窗口和网页。网页登录好会给一串代码，粘贴到窗口里按回车，这里会自动变绿。'
    if k != 'libtv': terminal(k); return '已打开登录窗口。在浏览器里点同意，登录好这里会自动变绿。'
    p = subprocess.Popen([channels.libtv(), 'login', 'web'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, env=ENV); got = []; ready = threading.Event()
    def listen():
        for line in p.stderr:
            for url in re.findall(r'https://[^\s\x1b<>"\u3000]+', line):
                u = urllib.parse.urlsplit(url); back = urllib.parse.parse_qs(u.query).get('callback_url', [''])[0]
                if u.hostname in ('www.liblib.tv', 'liblib.tv', 'www.libtv.com', 'libtv.com', 'www.liblib.art') and urllib.parse.urlsplit(back).hostname in ('127.0.0.1', 'localhost'): got.append(url); ready.set()
        ready.set(); p.wait()
    threading.Thread(target=listen, daemon=True).start(); t = threading.Timer(300, lambda: p.poll() is None and p.terminate()); t.daemon = True; t.start(); ready.wait(12)
    if not got: p.terminate(); raise Trouble('没有拿到 LibTV 的登录页面，请检查网络再点一次。')
    system.launch(got[0]); return '已打开 LibTV 登录页，登录好这里会自动变绿。'
DOORS = {}
def kimi_door():
    """Kimi 自己会打开登录页。把页面上要核对的代码也报出来。"""
    old = DOORS.pop('kimi', None); old and old.poll() is None and old.terminate()
    p = DOORS['kimi'] = subprocess.Popen([channels.kimi(), 'login', '--region', 'mainland-cn'], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace', env=ENV); got = []; ready = threading.Event()
    def listen():
        for line in p.stdout:
            m = re.search(r'https://(?:www|auth)\.kimi\.com/\S*user_code=([\w-]+)', line)
            if m: got.append(m[1]); ready.set()
        ready.set(); p.wait(); SEEN['time'] = 0
    threading.Thread(target=listen, daemon=True).start(); t = threading.Timer(1800, lambda: p.poll() is None and p.terminate()); t.daemon = True; t.start(); ready.wait(20)
    if not got:
        if p.poll() == 0: return 'Kimi 已经登录好了。'
        p.terminate(); raise Trouble('没有拿到 Kimi 的登录页面，请检查网络再点一次。')
    return '已打开 Kimi 登录页。网页上的代码是 %s 就点同意，登录好这里会自动变绿。' % got[0]
def buddy_door():
    """CodeBuddy 给出微信登录的网址，由这里打开；登录完它自己收尾。"""
    got = []; ready = threading.Event()
    def seen(line):
        url = str((next(channels.events(line), {}).get('params') or {}).get('authUrl') or '')
        if not got and url.startswith('https://') and re.search(r'(^|\.)(tencent\.com|codebuddy\.cn)$', urllib.parse.urlsplit(url).hostname or ''): got.append(url); ready.set()
    def go():
        try: channels.acp(channels.buddy(), ('authenticate', dict(methodId='internal')), wait=600, until=seen)
        except (Trouble, OSError): pass
        channels.ASKED.clear(); SEEN['time'] = 0; ready.set()
    threading.Thread(target=go, daemon=True).start(); ready.wait(25)
    if not got: raise Trouble('没有拿到微信登录的页面，请检查网络再点一次。')
    system.launch(got[0]); return '已打开微信登录页，扫码后这里会自动变绿。'
def logout(k):
    """只有自带的 Pinterest 能在这里退出；别的软件归它们自己管。"""
    if k != 'pins': raise Trouble('请在它自己的软件里退出登录。')
    if FAKE:
        with LOCK: write(MARK, dict(read(MARK) or {}, pins=dict(login=False)))
    elif not pins.forget(): raise Trouble('没有退出成功，请再点一次。')
    SEEN['time'] = 0; return '已退出 Pinterest。'

# ---- 新版 ----
def source(k, path):
    """当初怎么装的，就用什么更新，免得同一个软件装出两份。"""
    real = Path(path).resolve().as_posix(); m = re.search(r'/Caskroom/([^/]+)/', real)
    if m: return 'brew', m[1]
    if WIN and Path(path).suffix.lower() == '.cmd' and k != 'trae': return 'npm', (str(Path(path).parent), dict(codex='@openai/codex', claude='@anthropic-ai/claude-code', kimi='@moonshot-ai/kimi-code', codebuddy='@tencent-ai/codebuddy-code').get(Path(path).stem.lower(), Path(path).stem))
    m = re.search(r'^(.*)/lib/node_modules/((?:@[^/]+/)?[^/]+)/', real)
    if m: return 'npm', (m[1], m[2])
    return ('app', '') if '.app/' in real else ('own', '')
def latest(k):
    path = find(k)
    if not path: return ''
    how, what = source(k, path)
    try:
        if how == 'brew': return json.loads(get('https://formulae.brew.sh/api/cask/%s.json' % what))['version'].split(',')[0]
        if how == 'npm': return json.loads(get('https://registry.npmjs.org/%s/latest' % what[1]))['version']
        if how == 'app' or k in ('pins', 'montage', 'remotion'): return ''                          # 跟着对方的 App 自己更新
        if k == 'agy': return json.loads(get('https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/%s.json' % ('windows_amd64' if WIN else 'darwin_arm64')))['version']
        if k == 'libtv': return libtv_news()[0]
        if k == 'trae': return number((re.search(r'Latest[^:\n]*:\s*(\S+)', run([path, 'update', 'check'])[1]) or ['', ''])[1])
        if k == 'kimi': return number(get('https://code.kimi.com/kimi-code/latest'))
        if k == 'buddy': return number(get('https://acc-1258344699.cos.accelerate.myqcloud.com/@tencent-ai/codebuddy-code/releases/latest'))
        if k == 'claude': return number(get('https://downloads.claude.ai/claude-code-releases/latest'))
        m = re.search(r'/codex/releases/(\d+\.\d+\.\d+)/', get('https://releases.openai.com/codex/channels/latest')); return m[1] if m else ''
    except Exception: return ''
def check():
    if FAKE: return
    with ThreadPoolExecutor(5) as ex: NEW.update({k: v for k, v in zip(KITS, ex.map(latest, KITS)) if v})
    SEEN['time'] = 0
def update(b, note, busy):
    k = b['id']; path = find(k)
    if not FAKE and not path: raise Trouble('还没有安装，请先安装。')
    if busy(): raise Trouble('还有任务在做，等它做完再更新，免得中断。')
    begin(k); say = lambda t: (RUNNING[k].update(note=t), note(t.replace('下载安装', '更新')))
    try:
        if FAKE: say('正在更新'); time.sleep(.3); return one(k)
        old = number(run([path, '--version'])[1]); how, what = source(k, path)
        if how == 'brew': shell(k, [which('brew') or '/opt/homebrew/bin/brew', 'upgrade', '--cask', what], say, env=dict(HOMEBREW_NO_ENV_HINTS='1', NONINTERACTIVE='1'))
        elif how == 'npm':
            if not which('npm'): raise Trouble('当初是用 npm 装的，但现在找不到 npm。请点「官网」手动更新。')
            shell(k, [which('npm'), 'install', '-g', '--prefix', what[0], what[1] + '@latest'], say)
        elif how == 'app': raise Trouble('它跟着自己的 App 一起更新，打开那个 App 更新就行。')
        elif k == 'libtv' or WIN and k == 'codex' and not str(Path.home()).isascii(): official(k, say)
        else: shell(k, [path, *(('upgrade', '-y') if k == 'kimi' else ('update',))], say)
        now = number(run([find(k), '--version'], 60)[1])
        if not now: raise Trouble('更新后打不开了，请点「官网」重新安装。')
        if not newer(now, old) and newer(NEW.get(k), old): raise Trouble('官方那边还没有准备好，现在还是 %s，过一阵再试。' % old)
    finally: RUNNING.pop(k, None); SEEN['time'] = 0
    return one(k)
