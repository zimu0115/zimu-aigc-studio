"""高清超分：用自带的 Upscayl 引擎和「高保真」模型在本机放大。不联网，不花额度，不用另装软件。"""
import re, subprocess, threading
from pathlib import Path
from core import PROGRAM, Trouble

HOME = PROGRAM / 'upscayl'; ENGINE = HOME / 'upscayl-bin'; MODEL = 'high-fidelity-4x'
LIMIT = 28 << 20                                 # 视频平台单张图要小于 30MB，留一点余量
ONE = threading.Lock()                           # 很吃显卡，一次只放大一张

def ready(): return ENGINE.is_file() and all((HOME / 'models' / (MODEL + e)).is_file() for e in ('.param', '.bin'))
def enlarge(src, out, scale, note=lambda t: None):
    """放大到 out（.png）。返回真正的文件：太大时换成高质量 .jpg。"""
    if scale not in (2, 3, 4): raise Trouble('放大倍数无效。')
    if not ready(): raise Trouble('缺少「高保真」模型文件，请重新安装工作台。')
    out = Path(out)
    if ONE.locked(): note('排队中，前一张放大完就开始')
    with ONE:
        note('本机正在做高清超分')
        try:
            p = subprocess.Popen([str(ENGINE), '-i', str(src), '-o', str(out), '-z', '4', '-s', str(scale), '-m', str(HOME / 'models'), '-n', MODEL, '-f', 'png'],
                                 stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL, text=True, errors='replace')
            stop = threading.Timer(900, p.kill); stop.start()
            try:
                for line in p.stderr:
                    m = re.match(r'\s*(\d+)[.,]\d+%', line)
                    if m: note('本机正在做高清超分 · %s%%' % m[1])
                p.wait()
            finally: stop.cancel()
        except OSError: raise Trouble('放大程序没能启动，请重新安装工作台。')
    if p.returncode or not out.is_file() or not out.stat().st_size: raise Trouble('这张图没有放大成功，原图没有变。可以再试一次。')
    if out.stat().st_size <= LIMIT: return out
    small = out.with_suffix('.jpg')
    r = subprocess.run(['/usr/bin/sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '92', str(out), '--out', str(small)], capture_output=True, stdin=subprocess.DEVNULL, timeout=120)
    if r.returncode or not small.is_file(): return out
    out.unlink(); return small
