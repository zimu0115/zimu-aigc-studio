"""和电脑系统打交道的事都在这里：文件夹放哪、打开文件、独立进程、复制、转图。
Mac 上的做法和以前一样；Windows 另有一套。别的文件只管叫这里的名字，不用知道是哪种电脑。"""
import os, re, shutil, subprocess, sys, time
from pathlib import Path

WIN = os.name == 'nt'
PROGRAM = Path(__file__).resolve().parent
QUIET = 0x08000000                                                          # Windows：命令行小工具不弹黑窗口

if WIN:
    import builtins, ctypes, io, msvcrt
    from ctypes import wintypes as W
    K = ctypes.WinDLL('kernel32', use_last_error=True)
    K.SetErrorMode(0x8003)                                                  # 带出来的小程序缺文件时，不许 Windows 自己弹英文报错窗；原因由我们用中文说
    K.OpenProcess.restype = W.HANDLE; K.OpenProcess.argtypes = (W.DWORD, W.BOOL, W.DWORD); K.CloseHandle.argtypes = (W.HANDLE,)
    K.WaitForSingleObject.argtypes = (W.HANDLE, W.DWORD); K.WaitForSingleObject.restype = W.DWORD
    K.GetProcessTimes.argtypes = (W.HANDLE, *[ctypes.POINTER(W.FILETIME)] * 4)

    # 所有小工具默认不弹黑窗口；要弹的（登录）自己写明
    class Popen(subprocess.Popen):
        def __init__(self, *a, creationflags=None, **k):
            if (k.get('text') or k.get('universal_newlines')) and not k.get('errors'): k['errors'] = 'replace'      # 有的小工具会夹几个中文系统编码的字
            super().__init__(*a, creationflags=QUIET if creationflags is None else creationflags, **k)
    subprocess.Popen = Popen

    # 别的线程、杀毒软件正开着一个文件时，Windows 会拒绝改名或读取，Mac 不会。等一下再试，不能当成文件坏了
    def patient(fn, spot=0):
        def go(*a, **k):
            for wait in (.01, .02, .05, .1, .2, .4, .8, 0):
                try: return fn(*a, **k)
                except PermissionError:
                    if not wait or not isinstance(a[spot], (str, os.PathLike)) or os.path.isdir(a[spot]): raise
                    time.sleep(wait)
        return go
    os.replace, os.rename, os.unlink, os.remove = map(patient, (os.replace, os.rename, os.unlink, os.remove))
    io.open = builtins.open = patient(io.open)

    # 网页文件的类型不看注册表：有的软件会把 .js 改成别的，页面就打不开
    import mimetypes
    mimetypes._winreg = None; mimetypes.init()

    class GUID(ctypes.Structure): _fields_ = [('a', W.DWORD), ('b', W.WORD), ('c', W.WORD), ('d', ctypes.c_ubyte * 8)]
    def known(code, name):
        """用户可能把「视频」「下载」挪到别的盘，要问系统，不能猜。"""
        try:
            import uuid
            g = GUID.from_buffer_copy(uuid.UUID(code).bytes_le); p = ctypes.c_wchar_p()
            if ctypes.WinDLL('shell32').SHGetKnownFolderPath(ctypes.byref(g), 0, None, ctypes.byref(p)) == 0 and p.value:
                got = Path(p.value); ctypes.WinDLL('ole32').CoTaskMemFree(p); return got
        except (OSError, ValueError): pass
        return Path.home() / name

# ---- 位置 ----
def store(brand): return Path(os.environ.get('LOCALAPPDATA') or Path.home() / 'AppData/Local') / brand if WIN else Path.home() / 'Library/Application Support' / brand
def movies(): return known('18989b1d-99b5-455b-841c-ab7c74e4ddfc', 'Videos') if WIN else Path.home() / 'Movies'
def downloads(): return known('374de290-123f-4565-9164-39c4925e467b', 'Downloads') if WIN else Path.home() / 'Downloads'
def paths():
    """从图标打开的软件拿不到终端里的 PATH，所以这里写全。"""
    home = Path.home()
    if not WIN: return [str(home / '.local/bin'), str(home / '.kimi-code/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']
    local, root = Path(os.environ.get('LOCALAPPDATA') or home / 'AppData/Local'), Path(os.environ.get('SystemRoot') or r'C:\Windows')
    return [str(p) for p in (local / 'agy/bin', local / 'Programs/OpenAI/Codex/bin', local / 'Programs/TraeCLI/bin', local / 'codebuddy/bin', home / '.local/bin', home / '.kimi-code/bin', home / '.libtv', Path(os.environ.get('APPDATA') or home / 'AppData/Roaming') / 'npm', root / 'System32', root, root / 'System32/WindowsPowerShell/v1.0')]
CURL = str(Path(os.environ.get('SystemRoot') or r'C:\Windows') / 'System32/curl.exe') if WIN else '/usr/bin/curl'
def libtv(): return Path.home() / ('.libtv/libtv.exe' if WIN else '.libtv/libtv')
def full(raw):
    """是不是一个写全了的位置。"""
    return raw.startswith('~/') or (Path(raw).is_absolute() if WIN else raw.startswith('/'))
def fromurl(path): return path[1:] if WIN and re.match(r'/[A-Za-z]:', path) else path      # file:///C:/图.png
def short(text):
    """文件名里 Windows 不收的字符。"""
    if not WIN: return text
    text = re.sub(r'[*?"<>|]+', '-', text).rstrip(' .')
    while len(text.encode()) > 120: text = text[:-1].rstrip(' .')
    return text + '_' if re.fullmatch(r'(?i)(con|prn|aux|nul|com\d|lpt\d)(\..*)?', text) else text

def link(src, dst):
    """文件夹的替身。Windows 上用「联接」，不要管理员权限。"""
    if WIN: import _winapi; _winapi.CreateJunction(str(src), str(dst))
    else: Path(dst).symlink_to(src, target_is_directory=True)
def libraries():
    """Windows 没有随叫随到的全盘搜索：只翻常放东西的地方，往里看三层。"""
    home = Path.home(); out = []; end = time.time() + 6
    tops = [home / 'Desktop', home / 'Documents', movies(), downloads(), home / 'Pictures', home, *(Path(os.environ[k]) for k in ('OneDrive',) if os.environ.get(k)), *(Path(d + ':/') for d in 'DEFGHIJ' if os.path.isdir(d + ':/'))]
    def walk(d, deep):
        try: rows = [x for x in os.scandir(d) if x.is_dir(follow_symlinks=False) and x.name[:1] not in '.$' and x.name not in ('Windows', 'AppData', 'node_modules')]
        except OSError: return
        for x in rows:
            if time.time() > end: return
            if x.name.endswith('.library'): out.append(x.path)
            elif deep: walk(x.path, deep - 1)
    for d in tops: walk(d, 1 if d == home else 2)
    return list(dict.fromkeys(out))

# ---- 两边做法不同的几件事 ----
def wait_lock(f):
    """等到轮到自己再往下走。关掉文件就放开。"""
    if not WIN: import fcntl; return fcntl.flock(f.fileno(), fcntl.LOCK_EX)
    while True:
        try: f.seek(0); return msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError: time.sleep(.2)
def plain(raw, ext):
    """Word、RTF、PDF 里的文字。读不出来报 ValueError，话可以直接给用户看。"""
    import tempfile
    with tempfile.TemporaryDirectory(prefix='zimu-doc-') as d:
        f = Path(d) / ('in' + ext); f.write_bytes(raw)
        if WIN:
            t = tools()
            try: return t.text(f)
            except t.Fail as e: raise ValueError('PDF没有可提取的文字，请粘贴文案。' if ext == '.pdf' else str(e) + '。') from None
            except Exception: raise ValueError('这份文件打不开，请打开它，全选复制，再粘贴到这里。') from None
        if ext == '.pdf':
            code = "ObjC.import('PDFKit');function run(a){let p=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0]));return ObjC.unwrap(p.string)||''}"
            r = subprocess.run(['/usr/bin/osascript', '-l', 'JavaScript', '-e', code, str(f)], capture_output=True, timeout=60); text = '' if r.returncode else r.stdout.decode('utf-8', 'replace')
            if not text.strip(): raise ValueError('PDF没有可提取的文字，请粘贴文案。')
            return text
        r = subprocess.run(['/usr/bin/textutil', '-convert', 'txt', '-encoding', 'UTF-8', '-stdout', '-format', ext[1:], str(f)], capture_output=True, stdin=subprocess.DEVNULL, timeout=60)
        if r.returncode: raise ValueError('这份文件打不开，请打开它，全选复制，再粘贴到这里。')
        return r.stdout.decode('utf-8', 'replace')
def binned(src, same):
    """刚放进回收站的文件现在在哪（只给 Windows 用）。回收站里每个文件都配一张小条子，写着它原来的位置；same 再核对一次是不是同一个文件。"""
    want = os.path.normcase(os.path.abspath(src)); root = Path(Path(want).anchor) / '$Recycle.Bin'; hit = []
    try: homes = list(os.scandir(root))
    except OSError: return None
    for home in homes:
        try: notes = [x for x in os.scandir(home.path) if x.name.startswith('$I')]
        except OSError: continue                                                # 别的用户的，看不了也不该看
        for x in notes:
            try:
                raw = Path(x.path).read_bytes(); text = raw[28:] if raw[:8] == b'\2' + bytes(7) else raw[24:]
                if os.path.normcase(text.decode('utf-16-le', 'ignore').split('\0')[0]) == want: hit.append((x.stat().st_mtime, Path(x.path).with_name('$R' + x.name[2:])))
            except OSError: continue
    return next((f for _, f in sorted(hit, reverse=True) if f.is_file() and same(f)), None)
def unbin(at, src):
    """放回原处。原处已经有东西就不动，返回 False。"""
    if WIN:
        try: os.rename(at, src)                                                 # Windows 上目标已经在就会报错，不会盖掉
        except OSError: return False
        if at.name.startswith('$R'): at.with_name('$I' + at.name[2:]).unlink(missing_ok=True)
        return True
    import ctypes
    fn = ctypes.CDLL(None, use_errno=True).renamex_np; fn.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]; fn.restype = ctypes.c_int
    return not fn(os.fsencode(at), os.fsencode(src), 4)                         # 4：目标已经在就不动

# ---- 打开、指给用户看 ----
def launch(what):
    """用系统默认的软件打开：网址用浏览器，文件夹用文件管理器。"""
    os.startfile(str(what)) if WIN else subprocess.Popen(['/usr/bin/open', str(what)])
def reveal(path): subprocess.Popen('explorer /select,"%s"' % Path(path)) if WIN else subprocess.Popen(['/usr/bin/open', '-R', str(path)])
def view(path): os.startfile(str(path)) if WIN else subprocess.Popen(['/usr/bin/open', '-a', 'Preview', str(path)])
def console(cmd, script):
    """开一个看得见的命令行窗口，让用户自己登录。"""
    if WIN: return subprocess.Popen('cmd /d /k "chcp 65001 >nul & title 登录 & "%s" %s & echo. & echo 登录完成后可以关掉这个窗口。"' % (cmd[0], ' '.join(cmd[1:])), creationflags=subprocess.CREATE_NEW_CONSOLE)
    f = Path(script); f.write_text('#!/bin/zsh\n' + ' '.join("'%s'" % c for c in cmd) + '\necho\necho 登录完成后可以关掉这个窗口。\n'); f.chmod(0o700); return subprocess.Popen(['/usr/bin/open', str(f)])

# ---- 进程 ----
def lock(f):
    """同一份数据只允许一个后台。已经有人占着就报 BlockingIOError。"""
    if not WIN: import fcntl; return fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    try: f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError: raise BlockingIOError('有别的后台正在用') from None
def apart(): return dict(creationflags=QUIET | subprocess.CREATE_NEW_PROCESS_GROUP) if WIN else dict(start_new_session=True)      # 独立进程：工作台关了它也接着做
def running(pid, marks, since=0):
    """这个编号还是不是当初那个进程（编号会被系统拿去重用）。Mac 看它的命令，Windows 看它的出生时间。"""
    if not pid: return False
    if not WIN: line = subprocess.run(['/bin/ps', '-o', 'command=', '-p', str(pid)], capture_output=True).stdout.decode(errors='replace'); return all(m in line for m in marks)
    h = K.OpenProcess(0x101000, False, pid)
    if not h: return False
    try:
        t = [W.FILETIME() for _ in range(4)]
        if K.WaitForSingleObject(h, 0) == 0 or not K.GetProcessTimes(h, *map(ctypes.byref, t)): return False
        born = ((t[0].dwHighDateTime << 32) + t[0].dwLowDateTime) / 1e7 - 11644473600; return -120 < born - since < 5
    finally: K.CloseHandle(h)
def end(pid, sig):
    """连它带出来的子进程一起停。"""
    if WIN: subprocess.run(['taskkill', '/T', '/F', '/PID', str(pid)], capture_output=True, stdin=subprocess.DEVNULL); return
    try: os.killpg(pid, sig)
    except (ProcessLookupError, PermissionError): pass                      # 已经自己退出了
def watch(parent, done):
    """外壳没了就收工。"""
    h = WIN and K.OpenProcess(0x100000, False, parent)
    while True:
        if WIN:
            if not h or K.WaitForSingleObject(h, 2000) == 0: return done()
        else:
            time.sleep(2)
            if os.getppid() != parent: return done()

def held(done):
    """Windows 外壳关掉输入，就是叫后台收尾退出。只能隔一会儿看一眼，不能一直读着等：读着的时候别处加载 numpy 会查这个输入，两边互相等，整个后台卡死。"""
    h = W.HANDLE(msvcrt.get_osfhandle(sys.stdin.fileno())); K.PeekNamedPipe.argtypes = [W.HANDLE, ctypes.c_void_p, W.DWORD, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p]
    while K.PeekNamedPipe(h, None, 0, None, None, None): time.sleep(.2)
    done()

# ---- 只有 Windows 用 ----
def fit():
    """这台电脑合不合适。"""
    v = sys.getwindowsversion(); good, bad = [], []; name = 'Windows 11' if v.build >= 22000 else 'Windows 10'
    good.append(name) if v.build >= 17763 else bad.append('系统版本太旧，请先更新到 Windows 10 的 1809 或更新的版本')
    if os.environ.get('PROCESSOR_ARCHITEW6432', os.environ.get('PROCESSOR_ARCHITECTURE')) not in ('AMD64', 'ARM64'): bad.append('这台是 32 位的系统，工作台要 64 位的')
    return good, bad
def unproxied():
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Microsoft\Windows\CurrentVersion\Internet Settings') as k: return [x for x in winreg.QueryValueEx(k, 'ProxyOverride')[0].split(';') if x and x != '<local>' and '*' not in x.lstrip('*')]
    except OSError: return []
def unpack(pack, to):
    """解压，去掉最外面那一层。系统自带的 tar 碰到中文路径会出错，所以自己来。"""
    import tarfile, zipfile
    def spot(name):
        parts = Path(name).parts[1:]
        if not parts or '..' in parts: return None
        d = Path(to, *parts); d.parent.mkdir(parents=True, exist_ok=True); return d
    if str(pack).endswith('.zip'):
        with zipfile.ZipFile(pack) as z:
            for m in z.infolist():
                d = not m.is_dir() and spot(m.filename)
                if d:
                    with z.open(m) as a, open(d, 'wb') as b: shutil.copyfileobj(a, b, 1 << 20)
    else:
        with tarfile.open(pack) as t:
            for m in t:
                d = m.isfile() and spot(m.name)
                if d:
                    with t.extractfile(m) as a, open(d, 'wb') as b: shutil.copyfileobj(a, b, 1 << 20)

# ---- 本机小工具 ----
def media(where='bin'):
    """读视频和声音的小工具。"""
    return [sys.executable, str(PROGRAM / 'win/media.py')] if WIN else [str(PROGRAM / where / 'media-info')]
def tools():
    sys.path.append(str(PROGRAM / 'win')) if str(PROGRAM / 'win') not in sys.path else None
    import tool; return tool
def jpeg(src, out, quality=92, longest=0, timeout=120):
    """另存一份 JPG，原图不动。做成了返回 True。"""
    if WIN:
        try: tools().jpeg(src, out, quality, longest); return True
        except Exception: return False
    r = subprocess.run(['/usr/bin/sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', str(quality), *(['-Z', str(longest)] if longest else []), str(src), '--out', str(out)], capture_output=True, stdin=subprocess.DEVNULL, timeout=timeout)
    return not r.returncode and Path(out).is_file()
def edge(path):
    """长边有多少像素；读不出来是 0。"""
    if WIN:
        try: return max(tools().dims(path))
        except Exception: return 0
    text = subprocess.run(['/usr/bin/sips', '-g', 'pixelWidth', '-g', 'pixelHeight', str(path)], capture_output=True, text=True, timeout=30).stdout
    return max([int(n) for n in re.findall(r'pixel(?:Width|Height): (\d+)', text)] or [0])

# ---- 说法：页面和提示里写的是 Mac 的叫法，在 Windows 上发出去之前换掉 ----
WORDS = [(re.compile(a), b) for a, b in (('⌘(?:回车|↩\ufe0e?|↵)', 'Ctrl+Enter'), ('⇧ ?(?=Enter)', 'Shift+'), ('点「放回」', '点「还原」'), ('从废纸篓放回', '从回收站还原'), ('在访达中放回', '在回收站里还原'), ('请在访达中检查', '请打开回收站看一看'), ('这台Mac', '这台电脑'), ('在访达中显示', '在文件夹中显示'), ('在访达里', '在文件夹里'), ('访达', '文件资源管理器'), ('用预览打开', '打开看大图'), ('⇧⌘(?=[A-Z])', 'Ctrl+Shift+'), ('按住 ⌘', '按住 Ctrl'), ('⌘(?=[A-Z回])', 'Ctrl+'), ('⌘', 'Ctrl'),
    ('随 Mac 的深浅色', '随系统的深浅色'), ('这台 Mac 的系统太旧', '这台电脑的系统太旧'), ('这台 Mac', '这台电脑'), ('废纸篓', '回收站'),
    (r'请到「系统设置 → 隐私与安全性 → 文件与文件夹」，给子牧\w+工作台打开对应的开关，再选一次', '请换一个你自己能打开的位置，再选一次'), (r'请到「系统设置 → 隐私与安全性 → 文件与文件夹」里，允许子牧\w+工作台访问它所在的位置', '请确认你自己能打开它所在的文件夹'))]
SPEAK = WIN or os.environ.get('ZIMU_SPEAK') == 'win'
LOG = '<svg viewBox="0 0 32 24" style="width:1.35em;height:1em;vertical-align:-.13em;stroke:none" aria-hidden="true"><path d="M7 3h18a7 9 0 0 1 0 18H7z" fill="#8a5a3c"/><path d="M12 7h10M14 12h13M12 17h9" stroke="#6b432b" stroke-width="1.6" stroke-linecap="round"/><ellipse cx="7.5" cy="12" rx="6" ry="9" fill="#e3b98a"/><ellipse cx="7.5" cy="12" rx="3.6" ry="5.6" fill="none" stroke="#b98556" stroke-width="1.3"/><ellipse cx="7.5" cy="12" rx="1.2" ry="1.9" fill="#b98556"/></svg>'
def page(text):
    """网页文件：换说法、换成 Windows 的中文字体。剧本页的脚本带指纹，换过要重算，不然整页不运行。"""
    if not SPEAK: return text.encode()
    text = speak(text).replace('"PingFang SC"', '"Segoe UI","Microsoft YaHei UI","Microsoft YaHei"').replace('🪵', LOG)      # Windows 10 的字体里没有这个表情，会变成方框
    if "'sha256-" in text:
        import base64, hashlib
        body = next(m[2] for m in re.finditer(r'<script([^>]*)>(.*?)</script>', text, re.S) if 'src=' not in m[1] and 'json' not in m[1])
        text = re.sub(r"'sha256-[^']+'", "'sha256-" + base64.b64encode(hashlib.sha256(body.encode()).digest()).decode() + "'", text, count=1)
    return text.encode()
def speak(text):
    if SPEAK:
        for a, b in WORDS: text = a.sub(b, text)
    return text
