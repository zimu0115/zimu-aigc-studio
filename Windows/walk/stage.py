"""把装好的工作台临时换上替身（只在试验机或临时文件夹里用）：python stage.py 程序文件夹 源码最上层
四个软件都用总台那一套替身；剧本、视频工作台里没有的演示图片，从总台借。"""
import os, shutil, subprocess, sys
from pathlib import Path
APP, SRC = Path(sys.argv[1]), Path(sys.argv[2]); T = APP / 'tests'; FF = os.environ.get('ZIMU_FF') or '/opt/homebrew/bin/ffmpeg'
BOSS = SRC / '子牧AIGC工作台/程序'; shutil.copytree(BOSS / 'tests', T, dirs_exist_ok=True)
for d in ('web/color/films', 'web/asset/layouts'): (APP / d).is_dir() or shutil.copytree(BOSS / d, APP / d)
shutil.copy2(SRC / 'Windows/walk/acts.py', T / 'acts.py'); (T / 'faces').mkdir(exist_ok=True)
for f in ('图0.jpg', '图1.jpg', '图2.jpg', '图3.jpg', '四宫格.png'): shutil.copy2(SRC / 'Windows/对照/in' / f, T / 'faces')
def sub(f, *pairs):
    s = (T / f).read_text('utf-8')
    for a, b in pairs: assert s.count(a) == 1, (f, a, s.count(a)); s = s.replace(a, b)
    (T / f).write_text(s, 'utf-8')
sub('fake.py', ("    (d / 'answer.json').write_text(", "    import acts; v = acts.say(step, p, v, r)\n    (d / 'answer.json').write_text("), ("(d / 'raw').mkdir(exist_ok=True); (d / 'raw/a.png').write_bytes(", "(d / 'raw').mkdir(exist_ok=True); import acts\nif acts.picture(r, d / 'raw/a.png'): sys.exit(0)\n(d / 'raw/a.png').write_bytes("))
clips = []
for n, i in enumerate(('03', '07', '06', '02')):      # 四条 5 秒的小片子：图片慢慢推近
    to = T / ('片%d.mp4' % n); clips.append(to); subprocess.run([FF, '-v', 'error', '-y', '-loop', '1', '-i', str(APP / ('web/color/films/%s.jpg' % i)), '-f', 'lavfi', '-i', 'sine=frequency=%d:sample_rate=44100' % (180 + n * 40), '-t', '5', '-vf', "scale=2560:1440,zoompan=z='1+0.0012*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1280x720:fps=24", '-af', 'volume=0.05', '-pix_fmt', 'yuv420p', str(to)], check=True)
sub('bin/libtv', ("    subprocess.run([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:d=2:r=24', '-pix_fmt', 'yuv420p', opt('-o') + '/result.mp4'], check=True); sys.exit()", "    import shutil; T = Path(__file__).resolve().parents[1]; got = T / '取过几条.txt'; k = len(got.read_text('utf-8')) if got.exists() else 0; got.write_text('一' * (k + 1), 'utf-8'); shutil.copy2(T / ('片%d.mp4' % (k % 4)), opt('-o') + '/result.mp4'); sys.exit()"))
sub('bin/codex', ("'在雨夜推门走进老旧咖啡馆，发梢滴水，镜头缓慢推近。'", "'雨夜，街角便利店亮着暖白的灯。镜头从玻璃门上的雨痕缓慢推近，人物抬头，眼神停住。柔和侧光，浅景深，真实皮肤纹理。'"))
print('替身换好了', [c.stat().st_size for c in clips])
if os.name == 'nt':
    sys.path.insert(0, str(T)); import plat
    for n in ('libtv', 'codex'): print(plat.fake(n))
