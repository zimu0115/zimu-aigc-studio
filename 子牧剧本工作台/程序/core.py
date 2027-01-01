"""公共部分：数据放哪、怎么安全写文件、怎么调本机小工具。只用系统自带 Python（3.9 起）。"""
import errno, hashlib, json, os, re, shutil, subprocess, threading, time, uuid
from pathlib import Path
import system
from system import WIN

PROGRAM = Path(__file__).resolve().parent
SOLO = False                                                                  # 资产独立版的开关，这里用不上
BRAND = '子牧剧本工作台'                                                       # 从总台拆出来、只有剧本这一步。数据、端口、成果文件夹都和总台分开
FROM = '子牧AIGC工作台'                                                        # 第一次打开时，沿用总台里选好的模型和外观
DATA = Path(os.environ.get('ZIMU_HOME') or system.store(BRAND))
OUT = Path(os.environ.get('ZIMU_OUT') or system.movies() / BRAND)
DOWNLOADS = Path(os.environ.get('ZIMU_DOWNLOADS') or system.downloads())
TOOL = PROGRAM / 'bin/zimu-tool'
IMAGES = {'.png', '.jpg', '.jpeg', '.webp', '.heic', '.heif', '.tiff', '.tif', '.gif', '.bmp', '.avif'}
AUDIO = {'.mp3', '.wav', '.m4a', '.aac', '.flac', '.aiff'}
DOCS = {'.md', '.markdown', '.txt', '.json', '.pdf', '.docx', '.doc', '.rtf'}
PATHS = system.paths()
ENV = dict({k: v for k, v in os.environ.items() if not k.startswith(('CLAUDE', 'ANTHROPIC_')) and not (WIN and k.upper() == 'PSMODULEPATH')}, PATH=os.pathsep.join(dict.fromkeys(PATHS + os.environ.get('PATH', '').split(os.pathsep))), LANG='zh_CN.UTF-8', **(dict(PYTHONUTF8='1') if WIN else {}))

class Trouble(Exception):
    """给用户看的问题，文字直接显示在界面上。"""
    def __init__(self, text=''): super().__init__(system.speak(text) if isinstance(text, str) else text)

def uid(): return uuid.uuid4().hex[:16]
def which(name): return shutil.which(name, path=ENV['PATH'])
def read(path, default=None):
    try: return json.loads(Path(path).read_text('utf-8'))
    except (OSError, ValueError): return default

def write_bytes(path, data):
    path = Path(path); path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + '.' + uid() + '.tmp')
    with open(tmp, 'wb') as f: f.write(data); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, path)
if not WIN: import ctypes; LIBC = ctypes.CDLL(None, use_errno=True)
def copy(src, dst):
    """复制一份。同一块硬盘上用系统的「克隆」，内容各管各的，但几乎不多占地方；dst 已经在就报错，不覆盖。"""
    if not WIN:                                                              # Windows 的硬盘没有这个本事，就老老实实复制
        if LIBC.clonefile(os.fsencode(os.path.realpath(src)), os.fsencode(str(dst)), 0) == 0: os.chmod(dst, 0o644); os.utime(dst); return
        if ctypes.get_errno() == errno.EEXIST: raise FileExistsError(str(dst))
    try:
        with open(src, 'rb') as a, open(dst, 'xb') as b: shutil.copyfileobj(a, b, 1 << 20)
    except FileExistsError: raise
    except BaseException: Path(dst).unlink(missing_ok=True); raise
def write(path, value): write_bytes(path, json.dumps(value, ensure_ascii=False, indent=1).encode())

class Book:
    """一个大账本（剧本、资产、调色各一份）。先备份再覆盖；文件坏了自动退回上一份备份。"""
    def __init__(self, name):
        self.path = DATA / (name + '.json'); self.name = name; self.lock = threading.RLock(); self.backups = DATA / '备份'
    def text(self):
        with self.lock:
            if not self.path.exists(): return ''
            text = self.path.read_text('utf-8')
            try: json.loads(text); return text
            except ValueError: pass
            for old in sorted(self.backups.glob(self.name + '-*.json'), reverse=True):
                if read(old) is not None:
                    os.replace(self.path, self.path.with_name(self.name + '-损坏-' + time.strftime('%m%d%H%M%S') + '.json'))
                    shutil.copyfile(old, self.path); return old.read_text('utf-8')
            raise Trouble('「%s」的记录文件无法读取，也没有可用备份。请先不要继续编辑。' % self.name)
    def load(self): return json.loads(self.text() or '{}')
    def save(self, text):
        json.loads(text)
        with self.lock:
            if self.path.exists():
                stamp = self.backups / (self.name + time.strftime('-%Y%m%d-%H.json'))      # 每小时最多一份，留最近 40 份
                if not stamp.exists() and read(self.path) is not None:
                    self.backups.mkdir(parents=True, exist_ok=True); shutil.copyfile(self.path, stamp)
                    for old in sorted(self.backups.glob(self.name + '-2*.json'), reverse=True)[40:]: old.unlink()
            write_bytes(self.path, text.encode())

def tool(*args, timeout=90):
    if WIN:                                                                  # Windows 上直接在后台里做，不用每张图都开一个新进程
        t = system.tools()
        try: return t.run(*args)
        except (t.Fail, OSError, ValueError, MemoryError) as e: raise Trouble(str(e)[:200] or '本机图片处理未完成') from None
    r = subprocess.run([str(TOOL), *map(str, args)], capture_output=True, timeout=timeout, stdin=subprocess.DEVNULL, env=ENV)
    if r.returncode: raise Trouble(r.stderr.decode(errors='replace').strip()[:200] or '本机图片处理未完成')
    return r.stdout
def size(path, least=0): return json.loads(tool('check', path, least))
def good(path, least=512):
    try: return size(path, least)
    except (Trouble, ValueError, subprocess.SubprocessError, OSError): return None
def thumb(path, limit):
    path = Path(path); s = path.stat()
    out = DATA / '缩略图' / (hashlib.sha1(('%s|%s|%s|%s' % (path, s.st_mtime_ns, s.st_size, limit)).encode()).hexdigest() + '.jpg')
    if not out.exists():
        out.parent.mkdir(parents=True, exist_ok=True); tmp = out.with_name(uid() + '.jpg')
        tool('thumb', path, tmp, limit); os.replace(tmp, out)
    return out

def safe(name, fallback='未命名'):
    name = re.sub(r'[/\\:\x00-\x1f\x7f]+', '-', str(name)).strip(' ._')
    while len(name.encode()) > 180: name = name[:-1]
    return system.short(name) or fallback
def free(path):
    """同名就加编号，永远不覆盖已有文件。"""
    path = Path(path); n = 2; out = path
    while out.exists(): out = path.with_name('%s_%d%s' % (path.stem, n, path.suffix)); n += 1
    return out
def place(src, dest):
    dest = Path(dest); dest.parent.mkdir(parents=True, exist_ok=True)
    while True:
        dest = free(dest)
        try: copy(src, dest); return dest
        except FileExistsError: continue
def reveal(path):
    if not Path(path).exists(): raise Trouble('文件已移动或不存在。')
    system.reveal(path)
def show(path):
    Path(path).mkdir(parents=True, exist_ok=True); system.launch(path)
def copy_text(text):
    if WIN: return system.tools().words(text)
    subprocess.run(['/usr/bin/pbcopy'], input=str(text).encode(), env=ENV, timeout=10, check=True)
