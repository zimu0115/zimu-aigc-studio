"""Windows 上读视频和声音的小工具，用法和结果与 Mac 的 native/MediaInfo.swift 一样，全在本机算。
media.py 文件；加 --thumbnail 出图；加 --strip 出图 张数 列数 每格宽；加 --sheet 出图 秒数,秒数… 列数 每格宽；加 --scan；加 --cut 出视频 秒数（压到 720p）。"""
import json, math, sys
from fractions import Fraction
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import av, numpy as np
from PIL import Image, ImageDraw, ImageFont
av.logging.set_level(av.logging.PANIC)
two = lambda n: math.floor(n * 100 + .5) / 100

def upright(frame):
    im = frame.to_image(); turn = int(getattr(frame, 'rotation', 0) or 0) % 360; return im.rotate(turn, expand=True) if turn else im
def at(box, video, t):
    """第 t 秒的画面。"""
    box.seek(max(0, int((t - .001) / video.time_base) + (video.start_time or 0)), stream=video, backward=True); last = None; zero = float((video.start_time or 0) * video.time_base)
    for f in box.decode(video):
        if f.time is None: continue
        if f.time - zero > t + .0005 and last is not None: break
        last = f
        if f.time - zero >= t - .0005: break
    return last and upright(last)
def seen(box, video, whole):
    """缩成很小的灰图，比前后两格差多少：猛地一跳是换镜头，一直很小是几乎不动。"""
    old = bins = None; rows = []; zero = float((video.start_time or 0) * video.time_base); video.thread_type = 'AUTO'
    for f in box.decode(video):
        p = f.reformat(64, 36, 'rgb24', interpolation='AREA').to_ndarray().astype(np.int32); g = (p[..., 2] * 29 + p[..., 1] * 150 + p[..., 0] * 77) >> 8; b = np.bincount(((p[..., 0] >> 6) * 16 + (p[..., 1] >> 6) * 4 + (p[..., 2] >> 6)).ravel(), minlength=64)
        if old is not None: rows.append(((f.time or 0) - zero, float(np.abs(g - old).mean()), float(np.abs(b - bins).sum()) / (2 * 64 * 36)))
        old, bins = g, b
    cuts, still, begin = [], [], -1
    for i, (t, d, c) in enumerate(rows):
        near = sorted(r[1] for n, r in enumerate(rows[max(0, i - 8):i + 9], max(0, i - 8)) if n != i); usual = near[len(near) // 2] if near else 0
        if d > max(9, usual * 4) and (c > .12 or d > 26) and t - (cuts[-1] if cuts else -1) > .4: cuts.append(two(t))
    for t, d, _ in [*rows, (whole, 99, 0)]:
        if d < .35: begin = t if begin < 0 else begin
        else:
            if begin >= 0 and t - begin >= .6: still.append([two(begin), two(t)])
            begin = -1
    return dict(shots=cuts, still=still)
def heard(box, audio, whole):
    """声音起伏（每 0.1 秒一格），和哪里有人说话（Silero 小模型）。"""
    turn = av.AudioResampler('flt', 'mono', 16000); parts = []
    for f in box.decode(audio):
        f.pts = None
        parts += [x.to_ndarray().ravel() for x in turn.resample(f)]
    parts += [x.to_ndarray().ravel() for x in turn.resample(None)]
    a = np.concatenate(parts).astype(np.float32) if parts else np.zeros(0, np.float32); n = len(a) // 1600
    wave = [int(math.floor(max(-60, 10 * math.log10(max(float(x), 1e-9))) + .5)) for x in (a[:n * 1600].reshape(n, 1600) ** 2).mean(1)] if n else []; talk = []
    try:
        import tool
        net = tool.net('silero_vad.onnx'); state = np.zeros((2, 1, 128), np.float32); tail = np.zeros(64, np.float32); rate = np.array(16000, np.int64)
        for i in range(0, len(a) - 511, 512):
            piece = a[i:i + 512]; p, state = net.run(None, dict(input=np.concatenate([tail, piece])[None], state=state, sr=rate)); tail = piece[-64:]
            if float(p[0][0]) > .5:
                x, y = i / 16000, (i + 512) / 16000
                if talk and x <= talk[-1][1] + .25: talk[-1][1] = y
                else: talk.append([x, y])
    except (ImportError, OSError, RuntimeError, ValueError): pass
    return dict(wave=wave, talk=[[two(max(0, x - .05)), two(min(whole, y + .05))] for x, y in talk if y - x > .15])
def cut(src, out, most):
    """压成 720p 的 MP4，只留开头几秒。"""
    with av.open(src) as box, av.open(out, 'w', format='mp4', options=dict(movflags='+faststart')) as new:
        v = box.streams.video[0]; s = box.streams.audio[0] if box.streams.audio else None; zero = float((v.start_time or 0) * v.time_base); rate = v.guessed_rate or v.average_rate or Fraction(30); rate = Fraction(60) if rate > 60 else rate
        x = y = turn = None; count = 0
        for f in box.decode(*(t for t in (v, s) if t)):
            t = (f.time or 0) - zero
            if t >= most or t < 0:
                if t >= most + 1: break
                continue
            if isinstance(f, av.VideoFrame):
                if t * float(rate) < count - .5: continue
                im = upright(f) if int(getattr(f, 'rotation', 0) or 0) % 360 else None; w, h = im.size if im else (f.width, f.height)
                if x is None:
                    k = min(1, 1280 / max(w, h), 720 / min(w, h)); x = new.add_stream('libx264', rate=rate, options=dict(crf='20', preset='veryfast')); x.width, x.height, x.pix_fmt = max(2, round(w * k / 2) * 2), max(2, round(h * k / 2) * 2), 'yuv420p'
                    if s: y = new.add_stream('aac', rate=44100); y.layout = 'stereo'; turn = av.AudioResampler('fltp', 'stereo', 44100)
                g = (av.VideoFrame.from_image(im) if im else f).reformat(x.width, x.height, 'yuv420p'); g.time_base = 1 / rate; g.pts = max(count, round(t * float(rate))); count = g.pts + 1
                for p in x.encode(g): new.mux(p)
            elif y:
                f.pts = None
                for g in turn.resample(f):
                    for p in y.encode(g): new.mux(p)
        if x is None: raise ValueError('没有画面')
        for q in (x, y):
            for p in q.encode(None) if q else []: new.mux(p)
def main(src, mode='', out='', *more):
    if mode == '--cut': return cut(src, out, float(more[0]))
    import tool
    with av.open(src) as box:
        v = box.streams.video[0] if box.streams.video else None; s = box.streams.audio[0] if box.streams.audio else None; one = v or s
        if not one: sys.exit(1)
        whole = float(one.duration * one.time_base) if one.duration else (box.duration or 0) / 1e6
        if box.duration and not v: whole = box.duration / 1e6
        if whole <= 0: sys.exit(2)
        got = dict(duration=whole, audio=bool(s))
        if v:
            im = at(box, v, 0)
            if im is None: sys.exit(3)
            w, h = im.size; got.update(fps=float(v.guessed_rate or v.average_rate or 0), width=w, height=h)
            if mode == '--thumbnail':
                im = at(box, v, whole * .6) or im; im.thumbnail((680, 680), Image.LANCZOS); tool.save(im, out, 82)
            elif mode in ('--strip', '--sheet'):
                sheet = mode == '--sheet'; times = [float(x) for x in more[0].split(',') if x] if sheet else [whole * n / max(1, int(more[0])) for n in range(max(1, int(more[0])))]; cols, wide = max(1, int(more[1])), max(16, int(more[2])); tall = max(9, math.floor(wide * h / w + .5)); rows = (len(times) + cols - 1) // cols
                board = Image.new('RGB', (wide * cols, tall * rows)); pen = ImageDraw.Draw(board); size = max(12, wide // 14); face = tool.font(size)
                for n, t in enumerate(times):
                    im = at(box, v, min(t, max(0, whole - .05))); x, y = n % cols * wide, n // cols * tall
                    if im is None: continue
                    board.paste(im.convert('RGB').resize((wide, tall), Image.LANCZOS), (x, y))
                    if sheet: word = '%.1f' % t; long = pen.textlength(word, font=face); pen.rectangle((x, y, x + long + size * .8, y + size * 1.45), (12, 12, 12)); pen.text((x + size * .4, y + size * .16), word, 'white', face)
                tool.save(board, out, 82)
        elif mode in ('--thumbnail', '--strip', '--sheet'): sys.exit(3)
    if mode == '--scan':
        if v:
            with av.open(src) as box: got.update(seen(box, box.streams.video[0], whole))
        if s:
            with av.open(src) as box: got.update(heard(box, box.streams.audio[0], whole))
    sys.stdout.write(json.dumps(got))
if __name__ == '__main__':
    try: main(*sys.argv[1:])
    except (av.FFmpegError, OSError, ValueError, IndexError, MemoryError) as e: sys.stderr.write(str(e)[:300]); sys.exit(3)
