"""高清超分：用自带的 Upscayl 引擎和「高保真」模型在本机放大。不联网，不花额度，不用另装软件。"""
import re, subprocess, threading
from pathlib import Path
import system
from core import PROGRAM, Trouble

HOME = PROGRAM / 'upscayl'; ENGINE = HOME / ('upscayl-bin.exe' if system.WIN else 'upscayl-bin'); MODEL = 'high-fidelity-4x'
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
            said = []
            try:
                for line in p.stderr:
                    said = [*said[-30:], line]
                    m = re.match(r'\s*(\d+)[.,]\d+%', line)
                    if m: note('本机正在做高清超分 · %s%%' % m[1])
                p.wait()
            finally: stop.cancel()
        except OSError: raise Trouble('放大程序没能启动，请重新安装工作台。')
    if system.WIN and not out.is_file() and (p.returncode & 0xffffffff == 0xc0000135 or re.search(r'vulkan|vkCreate|invalid gpu|no gpu', ''.join(said), re.I)): raise Trouble('这台电脑的显卡用不了高清放大（需要支持 Vulkan 的显卡，更新显卡驱动有时能解决）。原图没有变，可以照常用。')
    if p.returncode or not out.is_file() or not out.stat().st_size: raise Trouble('这张图没有放大成功，原图没有变。可以再试一次。')
    if out.stat().st_size <= LIMIT: return out
    small = out.with_suffix('.jpg')
    if not system.jpeg(out, small): return out
    out.unlink(); return small
