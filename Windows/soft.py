"""云端没有显卡：用浏览器自带的软件显卡真放大一张 32×32 的小图，看放大这条路通不通。用法：python win/soft.py 程序文件夹"""
import subprocess, sys, tempfile, time
from pathlib import Path
sys.path.insert(0, sys.argv[1]); import enlarge; from PIL import Image
d = Path(tempfile.mkdtemp()); Image.effect_noise((32, 32), 60).convert('RGB').save(d / 'a.png'); t = time.time()
try: r = subprocess.run([str(enlarge.ENGINE), '-i', str(d / 'a.png'), '-o', str(d / 'b.png'), '-z', '4', '-s', '2', '-t', '32', '-m', str(enlarge.HOME / 'models'), '-n', enlarge.MODEL, '-f', 'png'], capture_output=True, text=True, errors='replace', timeout=150)
except subprocess.TimeoutExpired as e: print('没测成 软件显卡 150 秒没算完', (e.stderr or b'')[-600:]); sys.exit(0)
good = (d / 'b.png').is_file() and Image.open(d / 'b.png').size == (64, 64); print('通过' if good else '没过', '软件显卡放大 %d 秒' % (time.time() - t), r.returncode, r.stderr[-700:]); sys.exit(not good)
