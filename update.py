"""工作台自己的新版本：去 GitHub 的发布页看有没有，下载、核对、备份，等用户点了才换，换完打不开就自动退回旧版。
仓库地址写在「更新地址.json」里，空着就不检查。发布办法见「发布说明.md」。"""
import json, os, plistlib, re, shlex, shutil, subprocess, threading, time, urllib.parse
from pathlib import Path
import kit
from core import BRAND, DATA, PROGRAM, SOLO, Trouble, read

HOME = DATA / '更新'; ID = 'local.zimu.assetstudio' if SOLO else 'local.zimu.aigcstudio'; NAME = BRAND + '.app'; API = os.environ.get('ZIMU_UPDATE_API') or 'https://api.github.com'
VERSION = ((PROGRAM / '版本.txt').read_text('utf-8') if (PROGRAM / '版本.txt').is_file() else '0').strip()
LOCK = threading.Lock(); NOW = dict(checked=0, latest='', notes='', error='', note='', page='')
def repo():
    r = str((read(PROGRAM / '更新地址.json') or {}).get('repo') or '').strip()
    r = os.environ.get('ZIMU_UPDATE_REPO', r); return r if re.fullmatch(r'[\w.-]+/[\w.-]+', r) else ''
def bundle():
    """正在运行的这一份软件在哪。直接跑源码时没有。"""
    p = Path(os.environ.get('ZIMU_UPDATE_APP') or PROGRAM.parents[2]); return p if p.suffix == '.app' and p.is_dir() else None
def info(app): return plistlib.loads((app / 'Contents/Info.plist').read_bytes())
def ready():
    """已经下载好、核对过、比现在新的那一份。"""
    app = HOME / '新版' / NAME
    try: v = info(app)['CFBundleShortVersionString']
    except (OSError, ValueError, KeyError): return ''
    return v if kit.newer(v, VERSION) else ''
def state():
    now = kit.setting(); return dict(NOW, version=VERSION, repo=repo(), home='https://github.com/' + repo() if repo() else '', ready=ready(), has=kit.newer(NOW['latest'], VERSION),
                                     autoCheck=now.get('autoCheck', True), autoDownload=now.get('autoDownload', True), done=(read(HOME / '结果.json') or {}))
def check():
    r = repo(); NOW['checked'] = time.time(); NOW['error'] = ''
    if not r: return state()
    try: d = json.loads(kit.get('%s/repos/%s/releases/latest' % (API, r)))
    except Exception as e:
        NOW['error'] = '还没有发布过版本。' if getattr(e, 'code', 0) == 404 else 'GitHub 暂时限制了查询次数，过一会儿会再查。' if getattr(e, 'code', 0) in (403, 429) else '没连上 GitHub，过一会儿会再查。'; return state()
    file = next((a for a in d.get('assets', []) if re.fullmatch(('zimu-asset' if SOLO else 'zimu-aigc') + r'-[\d.]+-mac-arm64\.zip', a['name'])), None)
    NOW.update(latest=kit.number(d.get('tag_name')) if file else '', notes=str(d.get('body') or '')[:4000], page=str(d.get('html_url') or ''), file=file and dict(url=file['browser_download_url'], digest=str(file.get('digest') or ''), size=file.get('size') or 0))
    return state()
def download(note):
    f = NOW.get('file'); app = bundle()
    if not f or not kit.newer(NOW['latest'], VERSION): raise Trouble('现在就是最新版。')
    if ready() == NOW['latest']: return state()
    want = '%s/%s/releases/download/' % (os.environ.get('ZIMU_UPDATE_SITE') or 'https://github.com', repo())
    if not f['url'].startswith(want): raise Trouble('下载地址不是这个项目的发布页，已停止。')
    if not re.fullmatch(r'sha256:[0-9a-f]{64}', f['digest']): raise Trouble('这个版本没有校验信息，为了安全没有下载。')
    while not LOCK.acquire(timeout=.4): note(NOW['note'] or '正在下载')      # 后台已经在下了：接着显示进度，等它下完
    try:
        if ready() == NOW['latest']: return state()
        work = HOME / '下载'; shutil.rmtree(work, ignore_errors=True); work.mkdir(parents=True); pack = work / 'new.zip'; cmd = ['/usr/bin/curl', '-fL', '-sS', '--connect-timeout', '20', '--retry', '3', '-o', str(pack), f['url']]
        p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=dict(kit.ENV, **kit.proxy()))
        while p.poll() is None:
            time.sleep(.4); got = pack.stat().st_size if pack.exists() else 0; NOW['note'] = '正在下载 %d%%' % min(99, got * 100 // f['size']) if f['size'] else '正在下载'; note(NOW['note'])
        if p.returncode: raise Trouble('新版没有下载完，过一会儿会再试。')
        NOW['note'] = '正在核对'; note('正在核对')
        if subprocess.run(['/usr/bin/shasum', '-a', '256', str(pack)], capture_output=True, text=True).stdout[:64] != f['digest'][7:]: raise Trouble('下载的文件和发布的不一致，已经丢掉。')
        if subprocess.run(['/usr/bin/ditto', '-xk', str(pack), str(work / 'x')], capture_output=True).returncode: raise Trouble('新版打不开，已经丢掉。')
        new = work / 'x' / NAME
        try: good = info(new)['CFBundleIdentifier'] == ID and info(new)['CFBundleShortVersionString'] == NOW['latest']
        except (OSError, ValueError, KeyError): good = False
        if not good or subprocess.run(['/usr/bin/codesign', '--verify', '--deep', str(new)], capture_output=True).returncode: raise Trouble('新版不完整，已经丢掉。')
        shutil.rmtree(HOME / '新版', ignore_errors=True); (HOME / '新版').mkdir(); new.rename(HOME / '新版' / NAME)
    finally: NOW['note'] = ''; shutil.rmtree(HOME / '下载', ignore_errors=True); LOCK.release()
    return state()
# 换新：等旧的退干净 → 备份存档 → 换上 → 打开。一分钟内没起来，就把旧版换回去
SWAP = r'''#!/bin/bash
APP=%(app)s; H=%(home)s; D=%(data)s; WANT=%(want)s; NEW="$H/新版/%(name)s"; OLD="$H/旧版/%(name)s"; OPEN=%(open)s
say(){ printf '{"ok": %%s, "version": "%%s", "why": "%%s", "time": %%s}' "$1" "$WANT" "$2" "$(date +%%s)" > "$H/结果.json"; }
alive(){ for p in %(pids)s; do kill -0 $p 2>/dev/null && return 0; done; return 1; }
for i in $(seq 240); do alive || break; sleep .5; done; alive && { say false "软件没有退出，没有更新"; exit 1; }
sleep 1; mkdir -p "$H/旧版" "$D/备份/更新前-%(old)s"; cp "$D"/*.json "$D/备份/更新前-%(old)s/" 2>/dev/null; [ -f "$D/视频/state.json" ] && cp "$D/视频/state.json" "$D/备份/更新前-%(old)s/视频-state.json"
T="$(dirname "$APP")/.zimu-new.app"; rm -rf "$T"
/usr/bin/ditto "$NEW" "$T" && /usr/bin/codesign --verify --deep "$T" || { rm -rf "$T"; say false "没有写入权限或空间不够，还是旧版"; $OPEN "$APP"; exit 1; }
rm -rf "$OLD"; /usr/bin/ditto "$APP" "$OLD" || { rm -rf "$T"; say false "旧版没有备份成功，所以没有更新"; $OPEN "$APP"; exit 1; }
rm -rf "$APP" && mv "$T" "$APP" || { rm -rf "$APP"; /usr/bin/ditto "$OLD" "$APP"; say false "没有换成功，已退回旧版"; $OPEN "$APP"; exit 1; }
rm -f "$D/runtime.json"; $OPEN "$APP"
for i in $(seq 120); do
 u=$(sed -n 's/.*"url": "\([^"]*\)".*/\1/p' "$D/runtime.json" 2>/dev/null)
 [ -n "$u" ] && /usr/bin/curl -s --noproxy '*' -m 3 "$u/health" | grep -q "\"version\": \"$WANT\"" && { say true ""; rm -rf "$H/新版"; exit 0; }
 sleep .5
done
/usr/bin/pkill -f "$APP/Contents/MacOS/App"; sleep 3; rm -rf "$APP"; /usr/bin/ditto "$OLD" "$APP"; rm -rf "$H/新版"; say false "新版没有打开成功，已自动退回旧版"; $OPEN "$APP"
'''
def apply(busy):
    app = bundle(); v = ready()
    if not v: raise Trouble('新版还没有下载好。')
    if busy(): raise Trouble('还有任务在做，等它做完再更新，免得中断。')
    if not app: raise Trouble('现在运行的是源码，不能自动更新。')
    if '/AppTranslocation/' in str(app): raise Trouble('请先退出工作台，把它拖进「应用程序」文件夹再打开，然后才能自动更新。')
    if not os.access(app.parent, os.W_OK): raise Trouble('没有权限改动工作台所在的文件夹。请把它移到「应用程序」或桌面再更新。')
    swap(app, v, VERSION, (os.getpid(), os.getppid())); return v
def swap(app, want, old, pids):
    """留一个小脚本在外面等：这几个进程都退了，就把「更新/新版」里的换上去。"""
    f = HOME / '换新.sh'; q = shlex.quote; (HOME / '结果.json').unlink(missing_ok=True)
    f.write_text(SWAP % dict(app=q(str(app)), home=q(str(HOME)), data=q(str(DATA)), want=q(want), name=NAME, old=old, pids=' '.join(map(str, pids)), open=q(os.environ.get('ZIMU_UPDATE_OPEN') or '/usr/bin/open')), 'utf-8')
    subprocess.Popen(['/bin/bash', str(f)], start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, cwd='/')
def watch():
    """打开后过一会儿查一次，之后每 6 小时查一次；关了自动检查就不查。"""
    time.sleep(20)
    while True:
        s = kit.setting()
        if s.get('autoCheck', True):
            try:
                kit.check(); now = check()
                if now['has'] and not now['ready'] and s.get('autoDownload', True) and bundle(): download(lambda t: None)
            except Exception as e: NOW['error'] = str(e) if isinstance(e, Trouble) else '这次没有查成，过一会儿会再查。'
        time.sleep(6 * 3600)
