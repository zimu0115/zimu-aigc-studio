"""在 Mac 上做「标准答案」：同样的图、视频、文稿，用 Mac 版小工具处理一遍存下来。Windows 版再做一遍，由 compare.py 比。"""
import json, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw
R = Path(__file__).resolve().parents[1]; I, O = R / 'win/对照/in', R / 'win/对照/out'; T, M, FF = R / 'bin/zimu-tool', R / 'bin/media-info', '/opt/homebrew/bin/ffmpeg'
def sh(*a, **k): return subprocess.run([str(x) for x in a], check=True, capture_output=True, **k).stdout
moods = sorted((R / 'web/asset/moods').glob('*.jpg'))
for n, p in enumerate(moods[:4]): Image.open(p).convert('RGB').save(I / ('图%d.jpg' % n), quality=92)
a = Image.open(I / '图0.jpg'); w, h = a.size
e = Image.Exif(); e[0x112] = 6; a.save(I / '横过来.jpg', exif=e, quality=92)
b = a.convert('RGBA'); m = Image.new('L', a.size, 0); ImageDraw.Draw(m).ellipse((0, 0, w, h), 255); b.putalpha(m); b.save(I / '透明.png')
sh('sips', '-s', 'format', 'heic', I / '图1.jpg', '--out', I / '苹果.heic'); sh('sips', '-m', '/System/Library/ColorSync/Profiles/Display P3.icc', I / '图2.jpg', '--out', I / '广色域.jpg')
# 六格分镜：黑缝、比例稍歪，最后一格空着
g = Image.new('RGB', (1500, 900), 'black'); d = ImageDraw.Draw(g)
for i in range(6):
    x, y = 18 + i % 3 * 494, 18 + i // 3 * 441; d.rectangle((x, y, x + 470, y + 420), (246, 244, 240))
    if i < 5: d.ellipse((x + 60 + i * 30, y + 70, x + 220 + i * 30, y + 230), outline=(40, 40, 40), width=6); d.line((x + 30, y + 300, x + 430, y + 330 - i * 9), (60, 60, 60), 7)
g.save(I / '分镜整图.png')
s = Image.new('RGB', (1232, 1232), 'white')
for i in range(4): p = Image.open(I / ('图%d.jpg' % i)).resize((600, 600)); s.paste(p, (8 + i % 2 * 616, 8 + i // 2 * 616))
s.save(I / '四宫格.png')
V = I / '片子.mp4'
if '--video' in sys.argv:
    sh('say', '-v', 'Tingting', '-o', '/tmp/zimu-say.aiff', '今天的风很大，我们还是先回去吧。'); sh(FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=1.6', '-loop', '1', '-t', '1.4', '-r', '25', '-i', I / '图0.jpg', '-f', 'lavfi', '-i', 'mandelbrot=s=640x360:r=25', '-i', '/tmp/zimu-say.aiff',
       '-filter_complex', '[1:v]scale=640:360,setsar=1,format=yuv420p[b];[0:v]setsar=1,format=yuv420p[a];[2:v]trim=duration=2,setpts=PTS-STARTPTS,setsar=1,format=yuv420p[c];[a][b][c]concat=n=3:v=1[v];[3:a]adelay=900,apad=whole_dur=5[s]', '-map', '[v]', '-map', '[s]', '-t', '5', '-c:v', 'libx264', '-crf', '24', '-c:a', 'aac', '-ar', '44100', V)
    sh(FF, '-v', 'error', '-y', '-display_rotation', '90', '-i', V, '-t', '2', '-c', 'copy', I / '竖着拍.mov'); sh(FF, '-v', 'error', '-y', '-i', '/tmp/zimu-say.aiff', I / '人声.wav')
(I / '国标.txt').write_bytes('第一场 夜 内 客厅\r\n林夏：你回来了。'.encode('gb18030')); (I / '普通.txt').write_text('第一场 夜 内 客厅\n林夏：你回来了。', 'utf-8')
for k in ('rtf', 'docx', 'doc'): sh('textutil', '-convert', k, '-inputencoding', 'UTF-8', I / '普通.txt', '-output', I / ('稿子.' + k))
got = {}
def tool(*a): return sh(T, *a).decode()
for f in ('图0.jpg', '横过来.jpg', '透明.png', '苹果.heic', '广色域.jpg'): got['check ' + f] = json.loads(tool('check', I / f)); tool('thumb', I / f, O / ('缩_' + f.split('.')[0] + '.jpg'), 320)
tool('grade', I / '图0.jpg', I / '图1.jpg', '0.8', O / '调色.jpg'); tool('grade', I / '图2.jpg', I / '图3.jpg', '1', O / '调色2.png'); tool('fade', I / '图0.jpg', 60, O / '褪色.jpg')
tool('sheet', 3, O / '联系表.jpg', *[I / ('图%d.jpg' % i) for i in range(4)]); tool('board', 1, O / '拼板.jpg', *[I / ('图%d.jpg' % i) for i in range(4)])
tool('grid', 3, 2, 1500, 900, 16, 9, O / '版式.png')
for name, args in (('panels', (I / '分镜整图.png', 3, 2, 480, 430)), ('split', (I / '四宫格.png', 2, 2))):
    d = O / name; d.mkdir(exist_ok=True); r = json.loads(tool(name, *args, d)); rows = r['cells'] if name == 'panels' else r; got[name] = dict(cells=[x and Path(x).name for x in rows], **({k: r[k] for k in ('found', 'seams')} if name == 'panels' else {}))
got['faces'] = json.loads(tool('faces', *[I / ('图%d.jpg' % i) for i in range(4)]))
for f in ('稿子.rtf', '稿子.docx', '国标.txt', '普通.txt'): got['text ' + f] = tool('text', I / f)
for f in ('片子.mp4', '竖着拍.mov', '人声.wav'): got['info ' + f] = json.loads(sh(M, I / f))
got['scan'] = json.loads(sh(M, V, '--scan')); sh(M, V, '--thumbnail', O / '视频缩略.jpg'); sh(M, V, '--strip', O / '片条.jpg', 6, 3, 200); sh(M, V, '--sheet', O / '时间表.jpg', '0.5,2,4', 3, 220); sh(M, I / '竖着拍.mov', '--thumbnail', O / '竖缩略.jpg')
(O / '答案.json').write_text(json.dumps(got, ensure_ascii=False, indent=1), 'utf-8'); print(json.dumps(got, ensure_ascii=False)[:2500])
