"""工作台自己的新版本：去 GitHub 的发布页看有没有，下载、核对、备份，等用户点了才换，换完打不开就自动退回旧版。
仓库地址写在「更新地址.json」里，空着就不检查。发布办法见「发布说明.md」。"""
import hashlib, json, os, plistlib, re, shlex, shutil, subprocess, threading, time, urllib.parse
from pathlib import Path
import kit, system
from system import WIN
from core import BRAND, DATA, PROGRAM, SOLO, Trouble, read, write

HOME = DATA / '更新'; ID = 'local.zimu.assetstudio' if SOLO else 'local.zimu.aigcstudio'; NAME = BRAND + ('.exe' if WIN else '.app'); API = os.environ.get('ZIMU_UPDATE_API') or 'https://api.github.com'
VERSION = ((PROGRAM / '版本.txt').read_text('utf-8') if (PROGRAM / '版本.txt').is_file() else '0').strip()
LOCK = threading.Lock(); NOW = dict(checked=0, latest='', notes='', error='', note='', page='', date='', stars=None)
DAY = 86400; LAST = HOME / '上次检查.json'      # 一天只查一次，所以上次查到的要记在电脑上，重开软件接着用
def keep(): write(LAST, dict(good=time.time(), new=kit.NEW, **{k: NOW.get(k) for k in ('checked', 'latest', 'notes', 'page', 'date', 'file', 'stars')}))
def recall():
    d = read(LAST)
    if isinstance(d, dict) and d.get('good'): NOW.update({k: d[k] for k in ('checked', 'latest', 'notes', 'page', 'date', 'file', 'stars') if k in d}); kit.NEW.update(d.get('new') or {})
def due(): return not 0 <= time.time() - ((read(LAST) or {}).get('good') or 0) < DAY      # 电脑时间往回调过，也当该查了
def repo():
    r = str((read(PROGRAM / '更新地址.json') or {}).get('repo') or '').strip()
    r = os.environ.get('ZIMU_UPDATE_REPO', r); return r if re.fullmatch(r'[\w.-]+/[\w.-]+', r) else ''
def bundle():
    """正在运行的这一份软件在哪。直接跑源码时没有。"""
    if WIN: return PROGRAM.parent if (PROGRAM.parent / NAME).is_file() else None
    p = Path(os.environ.get('ZIMU_UPDATE_APP') or PROGRAM.parents[2]); return p if p.suffix == '.app' and p.is_dir() else None
def info(app): return plistlib.loads((app / 'Contents/Info.plist').read_bytes())
def ready():
    """已经下载好、核对过、比现在新的那一份。"""
    if WIN: v = str((read(HOME / '新版/版本.json') or {}).get('version') or ''); return v if v and kit.newer(v, VERSION) and (HOME / '新版/安装.exe').is_file() else ''
    app = HOME / '新版' / NAME
    try: v = info(app)['CFBundleShortVersionString']
    except (OSError, ValueError, KeyError): return ''
    return v if kit.newer(v, VERSION) else ''
NOTES = PROGRAM / '更新内容.md'      # 这一版更新了什么。跟着软件走，GitHub 发布页也用这一份
def own(): return NOTES.read_text('utf-8') if NOTES.is_file() else ''
def state():
    now = kit.setting(); return dict(NOW, version=VERSION, own=own(), win=WIN, size=(NOW.get('file') or {}).get('size') or 0, told=str(now.get('told') or ''), repo=repo(), home='https://github.com/' + repo() if repo() else '', ready=ready(), has=kit.newer(NOW['latest'], VERSION),
                                     autoCheck=now.get('autoCheck', True), autoDownload=now.get('autoDownload', True), done=(read(HOME / '结果.json') or {}))
PACK = ('zimu-asset' if SOLO else 'zimu-aigc') + (r'-[\d.]+-windows-x64\.exe' if WIN else r'-[\d.]+-mac-arm64\.zip')
def mine(releases):
    """Mac 和 Windows 各走各的：只看带着自己这种系统安装包的发布，取版本最高的一个。别的系统出了新版，这边不提醒。草稿和预发布不算。"""
    best, file = {}, None
    for d in releases:
        a = next((a for a in d.get('assets', []) if re.fullmatch(PACK, a['name'])), None)
        if a and not d.get('draft') and not d.get('prerelease') and (not file or kit.newer(kit.number(d.get('tag_name')), kit.number(best.get('tag_name')))): best, file = d, a
    return best, file
def check():
    r = repo(); NOW['checked'] = time.time(); NOW['error'] = ''
    if not r: return state()
    stars()
    try: all_ = json.loads(kit.get('%s/repos/%s/releases?per_page=100' % (API, r)))
    except Exception as e:
        NOW['error'] = '还没有发布过版本。' if getattr(e, 'code', 0) == 404 else 'GitHub 暂时限制了查询次数，过一会儿会再查。' if getattr(e, 'code', 0) in (403, 429) else '没连上 GitHub，过一会儿会再查。'; return state()
    if not all_: NOW['error'] = '还没有发布过版本。'; return state()
    d, file = mine(all_)
    NOW.update(latest=kit.number(d.get('tag_name')) if file else '', date=str(d.get('published_at') or '')[:10], notes=str(d.get('body') or '')[:4000], page=str(d.get('html_url') or ''), file=file and dict(url=file['browser_download_url'], digest=str(file.get('digest') or ''), size=file.get('size') or 0)); keep()
    return state()
def stars():
    try: NOW['stars'] = int(json.loads(kit.get('%s/repos/%s' % (API, repo()), 6))['stargazers_count'])
    except Exception: pass                                                    # 只是个数字，没查到就不显示
    return NOW['stars']
def star():
    """用户点了「打星」。登录过 GitHub 官方小工具 gh 的，直接打好；其余的打开项目网页，由用户自己点。工作台不碰 GitHub 的密码和令牌。"""
    gh = shutil.which('gh', path=os.pathsep.join([kit.ENV.get('PATH') or '', os.environ.get('PATH') or '']))
    if gh and not kit.run([gh, 'api', '--silent', '-X', 'PUT', 'user/starred/' + repo()])[0]:
        code, who = kit.run([gh, 'api', 'user', '--jq', '.login']); stars(); return dict(done=True, who='' if code else who.strip(), stars=NOW['stars'])
    system.launch('https://github.com/' + repo()); return dict(done=False, stars=NOW['stars'])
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
        work = HOME / '下载'; shutil.rmtree(work, ignore_errors=True); work.mkdir(parents=True); pack = work / 'new.zip'; cmd = [system.CURL, '-fL', '-sS', '--connect-timeout', '20', '--retry', '3', '-o', pack.name, f['url']]
        p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=dict(kit.ENV, **kit.proxy()), cwd=str(work))
        while p.poll() is None:
            time.sleep(.4); got = pack.stat().st_size if pack.exists() else 0; NOW['note'] = '正在下载 %d%%' % min(99, got * 100 // f['size']) if f['size'] else '正在下载'; note(NOW['note'])
        if p.returncode: raise Trouble('新版没有下载完，过一会儿会再试。')
        NOW['note'] = '正在核对'; note('正在核对')
        with open(pack, 'rb') as got: mark = hashlib.file_digest(got, 'sha256').hexdigest() if WIN else subprocess.run(['/usr/bin/shasum', '-a', '256', str(pack)], capture_output=True, text=True).stdout[:64]
        if mark != f['digest'][7:]: raise Trouble('下载的文件和发布的不一致，已经丢掉。')
        if WIN:
            shutil.rmtree(HOME / '新版', ignore_errors=True); (HOME / '新版').mkdir(); os.replace(pack, HOME / '新版/安装.exe'); (HOME / '新版/版本.json').write_text(json.dumps(dict(version=NOW['latest'])), 'utf-8'); return state()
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
# Windows 的同一套：等退干净 → 备份 → 静默安装 → 打开；没起来就把旧的整个放回去
SWAPWIN = r'''$App=%(app)s; $H=%(home)s; $D=%(data)s; $Want=%(want)s; $Exe=Join-Path $App %(name)s; $Old=Join-Path $H '旧版'; $Keep=Join-Path $D '备份\更新前-%(old)s'
function Say($ok,$why){ $t=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds(); [IO.File]::WriteAllText((Join-Path $H '结果.json'), ('{"ok": '+$ok+', "version": "'+$Want+'", "why": "'+$why+'", "time": '+$t+'}')) }
function Alive{ foreach($p in @(%(pids)s)){ if(Get-Process -Id $p -ErrorAction SilentlyContinue){ return $true } }; return $false }
function Mine{ Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($App+'\',[StringComparison]::OrdinalIgnoreCase) } }
function Mirror($a,$b){ & robocopy.exe $a $b /MIR /R:5 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null; return ($LASTEXITCODE -lt 8) }
for($i=0; $i -lt 240 -and (Alive); $i++){ Start-Sleep -Milliseconds 500 }
if(Alive){ Say 'false' '软件没有退出，没有更新'; exit 1 }
Start-Sleep 1; New-Item -ItemType Directory -Force $Keep | Out-Null
Copy-Item (Join-Path $D '*.json') $Keep -ErrorAction SilentlyContinue; Copy-Item (Join-Path $D '视频\state.json') (Join-Path $Keep '视频-state.json') -ErrorAction SilentlyContinue
if(-not (Mirror $App $Old)){ Say 'false' '旧版没有备份成功，所以没有更新'; Start-Process $Exe; exit 1 }
$p=Start-Process (Join-Path $H '新版\安装.exe') -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART',('/DIR="'+$App+'"') -PassThru -Wait
if($p.ExitCode -ne 0){ Mirror $Old $App | Out-Null; Say 'false' '没有换成功，已退回旧版'; Start-Process $Exe; exit 1 }
Remove-Item (Join-Path $D 'runtime.json') -Force -ErrorAction SilentlyContinue; Start-Process $Exe
for($i=0; $i -lt 180; $i++){
  try{ $u=([IO.File]::ReadAllText((Join-Path $D 'runtime.json')) | ConvertFrom-Json).url; if($u){ $r=(& %(curl)s -s --noproxy '*' -m 3 "$u/health") -join ''; if($r.Contains('"version": "'+$Want+'"')){ Say 'true' ''; Remove-Item (Join-Path $H '新版') -Recurse -Force; exit 0 } } }catch{}
  Start-Sleep -Milliseconds 500 }
Mine | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 3; Mirror $Old $App | Out-Null
Remove-Item (Join-Path $H '新版') -Recurse -Force -ErrorAction SilentlyContinue; Say 'false' '新版没有打开成功，已自动退回旧版'; Start-Process $Exe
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
    (HOME / '结果.json').unlink(missing_ok=True)
    if WIN:
        f = HOME / '换新.ps1'; q = lambda s: "'%s'" % str(s).replace("'", "''")
        f.write_text(SWAPWIN % dict(app=q(app), home=q(HOME), data=q(DATA), want=q(want), name=q(NAME), old=old, pids=','.join(map(str, pids)), curl=q(system.CURL)), 'utf-8-sig')
        subprocess.Popen(['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', str(f)], **system.apart(), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, cwd=str(HOME), env={k: v for k, v in os.environ.items() if k.upper() != 'PSMODULEPATH'}); return
    f = HOME / '换新.sh'; q = shlex.quote
    f.write_text(SWAP % dict(app=q(str(app)), home=q(str(HOME)), data=q(str(DATA)), want=q(want), name=NAME, old=old, pids=' '.join(map(str, pids)), open=q(os.environ.get('ZIMU_UPDATE_OPEN') or '/usr/bin/open')), 'utf-8')
    subprocess.Popen(['/bin/bash', str(f)], start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, cwd='/')
def watch():
    """一天查一次，关了自动检查就不查。没查成的一小时后再试。每 10 分钟看一眼钟，电脑睡过去也不会漏。"""
    recall(); time.sleep(20); tried = 0
    while True:
        s = kit.setting()
        wait = state()['has'] and not ready() and s.get('autoDownload', True) and bundle()      # 查到了还没下完的，接着下
        if s.get('autoCheck', True) and (due() or wait) and not 0 <= time.time() - tried < 3600:
            tried = time.time()
            try:
                if due(): kit.check(); check()
                now = state()
                if now['has'] and not now['ready'] and s.get('autoDownload', True) and bundle(): download(lambda t: None)
            except Exception as e: NOW['error'] = str(e) if isinstance(e, Trouble) else '这次没有查成，过一会儿会再查。'
        time.sleep(600)
