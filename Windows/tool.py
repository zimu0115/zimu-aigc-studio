"""Windows 上的本机小工具，做的事和 Mac 的 native/Tool.swift 一样：看图、缩略图、调色、联系表、剪贴板、读文稿。全部离线，不改原图。
参数和返回的内容与 zimu-tool 完全一致，所以上层不用管是哪种电脑。"""
import json, math, os, re, sys, threading, time, zipfile
from pathlib import Path
import numpy as np
from PIL import Image, ImageCms, ImageDraw, ImageFont, ImageOps
try: import pillow_heif; pillow_heif.register_heif_opener()
except ImportError: pass
Image.MAX_IMAGE_PIXELS = 600_000_000
HERE = Path(__file__).resolve().parent
class Fail(Exception): pass

# ---- 读写 ----
def flat(im):
    """统一成 sRGB 的 RGB，透明的地方垫白。"""
    icc = im.info.get('icc_profile')
    if im.mode.startswith('I') or im.mode == 'F':
        a = np.asarray(im, dtype=np.float32); im = Image.fromarray(np.clip(a / (257 if a.max() > 255 else 1), 0, 255).astype(np.uint8)).convert('RGB'); icc = None
    if im.mode in ('RGBA', 'LA', 'PA') or 'transparency' in im.info:
        im = im.convert('RGBA'); back = Image.new('RGBA', im.size, 'white'); back.alpha_composite(im); im = back
    im = im.convert('RGB') if im.mode != 'CMYK' or not icc else im
    if icc:
        try:
            import io
            src = ImageCms.ImageCmsProfile(io.BytesIO(icc))
            if 'srgb' not in ImageCms.getProfileDescription(src).lower(): im = ImageCms.profileToProfile(im, src, ImageCms.createProfile('sRGB'), outputMode='RGB')
        except (ImageCms.PyCMSError, OSError, ValueError): pass
    return im.convert('RGB')
def load(path, limit=0):
    """按拍摄方向摆正后解码；limit 为 0 时用原尺寸。"""
    try:
        with Image.open(path) as im:
            if not im.size[0] or not im.size[1]: raise Fail('无法读取图片')
            if limit and im.format == 'JPEG': im.draft('RGB', (limit * 2, limit * 2))
            im.load(); im = flat(ImageOps.exif_transpose(im))
    except Fail: raise
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as e: raise Fail('图片不完整' if 'truncated' in str(e) else '无法读取图片') from None
    if limit and max(im.size) > limit: k = limit / max(im.size); im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS, reducing_gap=3)
    return im
def save(im, path, quality=90):
    path = Path(path); tmp = path.with_name(path.name + '.%x.tmp' % time.time_ns())
    try:
        with open(tmp, 'wb') as f: im.save(f, 'PNG') if path.suffix.lower() == '.png' else im.save(f, 'JPEG', quality=quality, subsampling=0 if quality > 90 else 2)
        os.replace(tmp, path)
    finally: tmp.unlink(missing_ok=True)
def dims(path):
    with Image.open(path) as im: w, h = im.size; return (h, w) if im.getexif().get(0x112, 1) in (5, 6, 7, 8) else (w, h)
def jpeg(src, out, quality=92, longest=0): save(load(src, int(longest or 0)), out, int(quality))
def check(path, least=0):
    im = load(path); data = Path(path).read_bytes()                            # 有的解码器会把残缺的图补全，所以再核对文件尾
    if data[:4] == b'\x89PNG' and b'IEND' not in data[-32:] or data[:2] == b'\xff\xd8' and b'\xff\xd9' not in data[-4096:]: raise Fail('图片没有下载完整')
    if data[:4] == b'RIFF' and len(data) < int.from_bytes(data[4:8], 'little') + 8: raise Fail('图片没有下载完整')
    if min(im.size) < int(least): raise Fail('图片太小，可能只是缩略图')
    return dict(w=im.width, h=im.height)

# ---- 调色。只动颜色和明暗，不重画 ----
def lab(im):
    x = np.arange(256, dtype=np.float32) / 255; lin = np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4).astype(np.float32)
    p = lin[np.asarray(im)]; r, g, b = p[..., 0], p[..., 1], p[..., 2]
    x = np.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b); y = np.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b); z = np.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b)
    return [(.2104542553 * x + .7936177850 * y - .0040720468 * z).astype(np.float32), (1.9779984951 * x - 2.4285922050 * y + .4505937099 * z).astype(np.float32), (.0259040371 * x + .7827717662 * y - .8086757660 * z).astype(np.float32)]
def unlab(v):
    L, A, B = v; x = L + .3963377774 * A + .2158037573 * B; y = L - .1055613458 * A - .0638541728 * B; z = L - .0894841775 * A - 1.2914855480 * B; l, m, s = x ** 3, y ** 3, z ** 3
    out = np.stack([4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.7076147010 * s], -1)
    t = np.arange(4097, dtype=np.float64) / 4096; gamma = np.clip(np.where(t <= .0031308, t * 12.92, 1.055 * t ** (1 / 2.4) - .055) * 255 + .5, 0, 255).astype(np.uint8)
    return Image.fromarray(gamma[(np.clip(out, 0, 1) * 4096 + .5).astype(np.int32)], 'RGB')
def percentiles(v, at):
    bins = np.cumsum(np.bincount((np.clip(v, 0, 1) * 4096).astype(np.int32).ravel(), minlength=4097)); return [int(np.searchsorted(bins[:4096], int(v.size * q / 100), 'left')) / 4096 for q in at]
def grade(src, ref, k, out):
    k = float(k); s = lab(load(src)); r = lab(load(ref, 640)); q = [2 + i * 8 for i in range(13)]; a, b = percentiles(s[0], q), percentiles(r[0], q); m = [0.0]
    for i in range(1, 13): d = max(a[i] - a[i - 1], .001); m.append(m[-1] + max(.4, min(1.8, (b[i] - b[i - 1]) / d)) * (a[i] - a[i - 1]))
    shift = percentiles(r[0], [50])[0] - sorted(m)[6]; m = [x + shift for x in m]; curve = np.zeros(4097, np.float32); j = 1
    for i in range(4097):
        L = i / 4096
        if L < a[0]: curve[i] = m[0] * L / max(a[0], .001)
        elif L > a[12]: curve[i] = m[12] + (L - a[12]) * .5
        else:
            while j < 12 and L > a[j]: j += 1
            curve[i] = m[j - 1] + (m[j] - m[j - 1]) * (L - a[j - 1]) / max(a[j] - a[j - 1], .0001)
    s[0] = s[0] + k * .7 * (curve[(np.clip(s[0], 0, 1) * 4096).astype(np.int32)] - s[0])
    for n in (1, 2):
        mean, dev, to, wide = (float(f(x, dtype=np.float64)) for x in (s[n], r[n]) for f in (np.mean, np.std)); gain = max(.6, min(1.4, wide / max(dev, .001)))
        s[n] = s[n] + k * ((s[n] - mean) * gain + to - s[n])
    save(unlab(s), out)
def fade(src, percent, out):
    v = lab(load(src)); k = 1 - max(0, min(100, float(percent))) / 100; v[1] = v[1] * k; v[2] = v[2] * k; save(unlab(v), out)

# ---- 拼图和切图 ----
def font(size):
    for name in ('arialbd.ttf', 'segoeuib.ttf', 'arial.ttf'):
        try: return ImageFont.truetype(name, size)
        except OSError: pass
    return ImageFont.load_default(size)
def sheet(start, out, *files, big=False):
    n = len(files); cols = min((3 if n > 6 else 2) if big and n > 3 else 4, n); rows = (n + cols - 1) // cols; cell = (560 if n > 4 else 720) if big else 360; bar = 34
    c = Image.new('RGB', (cols * cell, rows * (cell + bar)), (41, 41, 41)); pen = ImageDraw.Draw(c); face = font(21)
    for i, f in enumerate(files):
        im = load(f, cell); x, y = i % cols * cell, i // cols * (cell + bar); k = min((cell - 12) / im.width, (cell - 12) / im.height); w, h = max(1, round(im.width * k)), max(1, round(im.height * k))
        c.paste(im.resize((w, h), Image.LANCZOS), (x + (cell - w) // 2, y + bar + (cell - h) // 2)); pen.text((x + 10, y + 5), '#%d' % (int(start) + i), 'white', face)
    save(c, out)
def cells(cols, rows, W, H, ratio):
    """整图里每个格子的位置：每格严格按比例，居中摆，四周和缝都是黑的。版式图和切图用同一套算法。"""
    if cols * rows == 1: return [(0, W)], [(0, H)]
    g = max(W, H) / 100; w, h = (W - g * (cols + 1)) / cols, (H - g * (rows + 1)) / rows
    if w / h > ratio: w = h * ratio
    else: h = w / ratio
    x, y = (W - w * cols - g * (cols - 1)) / 2, (H - h * rows - g * (rows - 1)) / 2
    return [(x + (w + g) * i, x + (w + g) * i + w) for i in range(cols)], [(y + (h + g) * i, y + (h + g) * i + h) for i in range(rows)]
def grey(im): p = np.asarray(im, dtype=np.float64); return p[..., 0] * .3 + p[..., 1] * .6 + p[..., 2] * .1
near = lambda x: math.floor(x + .5)
def panels(path, cols, rows, outW, outH, folder):
    """把一张多格整图切成一格一张，统一成纯黑白线稿。先找黑色分隔条，没有就找纯色的缝，都没有就等分。没画东西的格子不输出。"""
    cols, rows, outW, outH = map(int, (cols, rows, outW, outH)); im = load(path); W, H = im.size; G = grey(im); found = 0
    def bands(plan, size, vertical):
        nonlocal found
        part = G[::2, :] if vertical else G[:, ::2].T; mean, dev = part.mean(0), part.std(0); n = len(plan); reach = int((plan[0][1] - plan[0][0]) / 5); first, last = near(plan[0][0]), near(plan[-1][1])
        def seam(want, edge):
            lo, hi = max(0, want - reach), min(size - 1, want + reach)
            for test in (lambda i: mean[i] < 70, lambda i: not edge and dev[i] < 7):
                hits = [i for i in range(lo, hi + 1) if test(i)]
                if not hits: continue
                a = b = min(hits, key=lambda i: abs(i - want))
                while a > lo and test(a - 1): a -= 1
                while b < hi and test(b + 1): b += 1
                return a, b
        plain = lambda a, b: b - a < 3 or bool((dev[a:b] < 7).all())           # 外圈没画成黑的：空白就按版式切，画了东西说明画面铺到了边上
        s = seam(max(0, first - 2), True); at = s[1] + 1 if s else first if plain(0, first) else 0; out = []
        for k in range(1, n):
            want = int((plan[k - 1][1] + plan[k][0]) / 2); s = seam(want, False); found += bool(s); out.append((at, s[0] if s else want)); at = (s[1] if s else want - 1) + 1
        s = seam(min(size - 1, last + 2), True); return out + [(at, s[0] if s else last if plain(last, size) else size)]
    X, Y = cells(cols, rows, W, H, outW / outH); xs, ys = bands(X, W, True), bands(Y, H, False); inset = max(2, W // 400); made, ink = [], []
    for y in ys:
        for x in xs:
            w, h = x[1] - x[0] - inset * 2, y[1] - y[0] - inset * 2
            if w <= 40 or h <= 40: raise Fail('切图失败')
            mx, my, want = (x[0] + x[1]) / 2, (y[0] + y[1]) / 2, outW / outH
            if w / h > want: w = h * want
            else: h = w / want
            box = (max(0, math.floor(mx - w / 2)), max(0, math.floor(my - h / 2)), min(W, math.ceil(mx + w / 2)), min(H, math.ceil(my + h / 2)))
            t = np.clip((grey(im.crop(box).resize((outW, outH), Image.LANCZOS)) - 70) / 125, 0, 1); k = (t * t * (3 - 2 * t) * 255).astype(np.uint8); share = float((k < 128).mean()); ink.append(share)      # 去色，浅灰推成白、深灰推成黑
            if share < .002 or share > .9: made.append(None)
            else: name = os.path.join(folder, '%d.jpg' % (len(made) + 1)); save(Image.fromarray(k).convert('RGB'), name); made.append(name)
    return dict(cells=made, found=found, seams=cols + rows - 2, ink=ink)
def grid(cols, rows, W, H, rw, rh, out):
    """空白格子的版式图，给出图的 AI 照着画，格子才会整齐。"""
    cols, rows, W, H = map(int, (cols, rows, W, H)); X, Y = cells(cols, rows, W, H, float(rw) / float(rh)); c = Image.new('RGB', (W, H)); pen = ImageDraw.Draw(c)
    for x in X:
        for y in Y: pen.rectangle((near(x[0]), near(y[0]), near(x[1]) - 1, near(y[1]) - 1), 'white')
    save(c, out)
def split(path, cols, rows, folder):
    """按行列切开拼图：先在预计的分界附近找真正的缝，再把每格四周的边框修掉。"""
    im = load(path); W, H = im.size; G = grey(im); X, Y = G[::3, :].std(0), G[:, ::3].std(1); names = []
    def cuts(n, size, r):
        out, at = [], 0
        for k in range(1, n):
            want, reach = size * k // n, size // n // 6; hits = [i for i in range(want - reach, want + reach + 1) if r[i] < 7]; a = b = want
            if hits:
                a = b = min(hits, key=lambda i: abs(i - want))
                while a > want - reach and r[a - 1] < 7: a -= 1
                while b < want + reach and r[b + 1] < 7: b += 1
            out.append((at, a)); at = b + 1
        return out + [(at, size)]
    def trimmed(s, r):
        a, b = s; most = (b - a) // 12; k = 0
        while k < most and r[a] < 5: a += 1; k += 1
        k = 0
        while k < most and r[b - 1] < 5: b -= 1; k += 1
        return a + 2, b - 2
    xs, ys = [trimmed(s, X) for s in cuts(int(cols), W, X)], [trimmed(s, Y) for s in cuts(int(rows), H, Y)]
    for y in ys:
        for x in xs:
            if x[1] <= x[0] or y[1] <= y[0]: raise Fail('切图失败')
            name = os.path.join(folder, '%d.jpg' % (len(names) + 1)); save(im.crop((x[0], y[0], x[1], y[1])), name); names.append(name)
    return names

# ---- 找脸：YuNet 小模型，在本机算 ----
MODEL = {}; LOCK = threading.Lock()
def net(name):
    with LOCK:
        if name not in MODEL:
            import onnxruntime as ort
            o = ort.SessionOptions(); o.intra_op_num_threads = 2; o.log_severity_level = 3; MODEL[name] = ort.InferenceSession(str(HERE / 'models' / name), o, providers=['CPUExecutionProvider'])
        return MODEL[name]
def spot(path, limit=800):
    """有几张脸、脸占多高、转了多少。转头的角度用鼻尖偏离两眼中线多少来估。"""
    try: im = load(path, limit)
    except Fail: return dict(n=-1)
    k = 640 / max(im.size); w, h = max(1, round(im.width * k)), max(1, round(im.height * k)); pad = Image.new('RGB', (640, 640)); pad.paste(im.resize((w, h), Image.BILINEAR))
    s = net('face_detection_yunet_2023mar.onnx'); names = [o.name for o in s.get_outputs()]; out = dict(zip(names, s.run(None, {s.get_inputs()[0].name: np.asarray(pad, np.float32)[..., ::-1].transpose(2, 0, 1)[None].copy()}))); rows = []
    for t in (8, 16, 32):
        n = 640 // t; score = np.sqrt(np.clip(out['cls_%d' % t].reshape(-1), 0, 1) * np.clip(out['obj_%d' % t].reshape(-1), 0, 1)); box, dots = out['bbox_%d' % t].reshape(-1, 4), out['kps_%d' % t].reshape(-1, 10)
        for i in np.flatnonzero(score > .7):
            c, r = i % n, i // n; cx, cy, bw, bh = (c + box[i][0]) * t, (r + box[i][1]) * t, math.exp(box[i][2]) * t, math.exp(box[i][3]) * t
            rows.append((float(score[i]), cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2, [((dots[i][2 * p] + c) * t, (dots[i][2 * p + 1] + r) * t) for p in range(5)]))
    kept = []
    for a in sorted(rows, key=lambda r: -r[0]):
        def over(b): x = max(0, min(a[3], b[3]) - max(a[1], b[1])) * max(0, min(a[4], b[4]) - max(a[2], b[2])); return x / ((a[3] - a[1]) * (a[4] - a[2]) + (b[3] - b[1]) * (b[4] - b[2]) - x + 1e-6)
        if all(over(b) < .3 for b in kept): kept.append(a)
    row = dict(n=len(kept), tall=0.0, yaw=0.0, roll=0.0, w=im.width, h=im.height)
    if kept:
        f = max(kept, key=lambda r: r[4] - r[2]); (ax, ay), (bx, by), (nx, ny) = f[5][:3]; dx, dy = bx - ax, by - ay; wide = max(1e-3, math.hypot(dx, dy)); side = ((nx - (ax + bx) / 2) * dx + (ny - (ay + by) / 2) * dy) / wide / wide
        row.update(tall=float((f[4] - f[2]) / h), roll=abs(math.atan2(dy, dx)), yaw=math.atan(abs(side) / .55))
    return row
def faces(*files): return [spot(f) for f in files]
def look(*files): return [dict(spot(f, 640), labels=[]) for f in files]          # Windows 没有自带的认场景能力：只看脸，场景靠名称、标签和文件夹来对

# ---- 文稿 ----
def rtf(data):
    """RTF 里的正文。只要文字，不管格式。"""
    s = data.decode('latin-1'); page = re.search(r'\\ansicpg(\d+)', s); code = 'cp' + (page[1] if page else '1252'); out, raw, stack, skip, hide = [], bytearray(), [], 1, False
    def flush():
        if raw: out.append(raw.decode(code, 'replace')); raw.clear()
    for m in re.finditer(r"\\'([0-9a-fA-F]{2})|\\([a-z]+)(-?\d+)? ?|\\([^a-z])|([{}])|([^\\{}\r\n])", s):
        h, word, num, sym, brace, ch = m.groups()
        if brace == '{': stack.append((skip, hide)); continue
        if brace == '}': flush(); skip, hide = stack.pop() if stack else (1, False); continue
        if sym == '*' or word in ('fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'themedata', 'datastore', 'listtable', 'listoverridetable', 'generator'): hide = True
        if hide: continue
        if stack and stack[-1] and getattr(rtf, 'eat', 0) and (h or ch): rtf.eat -= 1; continue       # \u 后面跟着的替代字不要
        if h: raw.append(int(h, 16)); continue
        if ch: raw.extend(ch.encode('latin-1')); continue
        flush()
        if word == 'uc': skip = int(num or 1)
        elif word == 'u': out.append(chr(int(num) % 65536)); rtf.eat = skip
        elif word in ('par', 'line', 'row', 'sect', 'page'): out.append('\n')
        elif word in ('tab', 'cell'): out.append('\t')
        elif word in ('emdash', 'endash'): out.append('—')
        elif word in ('ldblquote', 'rdblquote'): out.append('“' if word[0] == 'l' else '”')
        elif word in ('lquote', 'rquote'): out.append('‘' if word[0] == 'l' else '’')
        elif sym in ('\\', '{', '}'): out.append(sym)
        elif sym == '~': out.append(' ')
        elif sym in ('\n', '\r'): out.append('\n')      # 反斜杠后面直接换行，也是换段
    flush(); rtf.eat = 0; return ''.join(out).encode('utf-16', 'surrogatepass').decode('utf-16', 'replace')
def docx(path):
    import xml.etree.ElementTree as ET
    n = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    with zipfile.ZipFile(path) as z: root = ET.fromstring(z.read('word/document.xml'))
    def line(p): return ''.join(x.text or '' if x.tag == n + 't' else '\t' if x.tag == n + 'tab' else '\n' if x.tag in (n + 'br', n + 'cr') else '' for x in p.iter())
    return '\n'.join(line(p) for p in root.iter(n + 'p'))
def text(path):
    kind = Path(path).suffix.lower(); data = Path(path).read_bytes()
    if kind == '.pdf':
        import pypdf
        try: s = '\n'.join(p.extract_text() or '' for p in pypdf.PdfReader(path).pages)
        except Exception: s = ''
        if not s.strip(): raise Fail('没有读到可选文字，请先转换扫描件')
        return s
    if data[:2] == b'PK':
        try: return docx(path)
        except (KeyError, ValueError, SyntaxError, zipfile.BadZipFile): raise Fail('这份 Word 文件打不开') from None
    if data[:5] == b'{\\rtf': return rtf(data)
    if data[:8] == b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1': raise Fail('这是老式的 .doc 文件。请用 Word 或 WPS 打开，另存为 .docx 再导入')
    for code in ('utf-8-sig', 'utf-16' if data[:2] in (b'\xff\xfe', b'\xfe\xff') else 'utf-8', 'gb18030'):
        try: return data.decode(code)
        except UnicodeDecodeError: pass
    raise Fail('无法识别文稿编码')

# ---- 剪贴板和回收站 ----
def board(items):
    """[(格式编号, 内容)] 一起放进剪贴板。"""
    import ctypes; from ctypes import wintypes as W
    U, K = ctypes.WinDLL('user32', use_last_error=True), ctypes.WinDLL('kernel32', use_last_error=True); P = ctypes.c_void_p
    U.CreateWindowExW.restype = P; U.CreateWindowExW.argtypes = (W.DWORD, W.LPCWSTR, W.LPCWSTR, W.DWORD, *[ctypes.c_int] * 4, P, P, P, P); U.OpenClipboard.argtypes = U.DestroyWindow.argtypes = (P,); U.SetClipboardData.argtypes = (W.UINT, P); U.SetClipboardData.restype = P
    K.GlobalAlloc.restype = K.GlobalLock.restype = P; K.GlobalAlloc.argtypes = (W.UINT, ctypes.c_size_t); K.GlobalLock.argtypes = K.GlobalUnlock.argtypes = K.GlobalFree.argtypes = (P,)
    win = U.CreateWindowExW(0, 'STATIC', None, 0, 0, 0, 0, 0, P(-3), None, None, None)      # 剪贴板要有个主人，用一个看不见的窗口
    try:
        for wait in (.02, .05, .1, .2, .4, .8, 0):                               # 别的软件正占着，等一下
            if U.OpenClipboard(win): break
            if not wait: raise Fail('剪贴板正被别的软件占用，请再试一次')
            time.sleep(wait)
        try:
            U.EmptyClipboard()
            for kind, data in items:
                h = K.GlobalAlloc(2, len(data)); at = K.GlobalLock(h); ctypes.memmove(at, data, len(data)); K.GlobalUnlock(h)
                if not U.SetClipboardData(kind, h): K.GlobalFree(h); raise Fail('无法复制到剪贴板')
        finally: U.CloseClipboard()
    finally: U.DestroyWindow(win)
def words(s): board([(13, str(s).replace('\r\n', '\n').replace('\n', '\r\n').encode('utf-16-le') + b'\0\0')])
def copy(*files):
    import ctypes, io
    drop = (20).to_bytes(4, 'little') + bytes(12) + (1).to_bytes(4, 'little') + ''.join(str(Path(f).resolve()) + '\0' for f in files).encode('utf-16-le') + b'\0\0'; items = [(15, drop)]
    if len(files) == 1 and Path(files[0]).suffix.lower() not in ('.mp4', '.mov', '.m4v', '.webm', '.mp3', '.wav'):                                                          # 单张图：文件和画面一起放，文件夹、微信、修图软件都能贴
        im = load(files[0]); a, b = io.BytesIO(), io.BytesIO(); im.save(a, 'BMP'); im.save(b, 'PNG', compress_level=1)
        items += [(8, a.getvalue()[14:]), (ctypes.WinDLL('user32').RegisterClipboardFormatW('PNG'), b.getvalue())]
    board(items)
def paste(folder):
    from PIL import ImageGrab
    for wait in (.05, .15, .4, 0):
        try: got = ImageGrab.grabclipboard(); break
        except OSError:
            if not wait: return []
            time.sleep(wait)
    if isinstance(got, list): return [str(f) for f in got if os.path.exists(f)]
    if got is None: return []
    f = os.path.join(folder, '粘贴图片.png'); save(got.convert('RGB'), f); return [f]
def trash(*files):
    """放进回收站，用户还能拿回来。U 盘、网络盘没有回收站，那里会先弹窗问一次，不会悄悄抹掉。"""
    import ctypes; from ctypes import wintypes as W
    class Op(ctypes.Structure): _fields_ = [('hwnd', W.HWND), ('func', W.UINT), ('src', ctypes.c_void_p), ('dst', ctypes.c_void_p), ('flags', ctypes.c_ushort), ('stopped', W.BOOL), ('map', ctypes.c_void_p), ('title', W.LPCWSTR)]
    names = ctypes.create_unicode_buffer(''.join(str(Path(f).absolute()) + '\0' for f in files) + '\0'); op = Op(None, 3, ctypes.addressof(names), None, 0x40 | 0x10 | 0x4 | 0x400 | 0x4000, False, None, None)
    if ctypes.WinDLL('shell32').SHFileOperationW(ctypes.byref(op)) or op.stopped: raise Fail('有文件正被别的软件打开，没能放进回收站')

DO = dict(check=check, thumb=lambda src, out, n: save(load(src, int(n)), out), grade=grade, fade=fade, sheet=sheet, board=lambda *a: sheet(*a, big=True), panels=panels, grid=grid, split=split, faces=faces, look=look, text=text, trash=trash, copy=copy, paste=paste)
GATE = threading.Semaphore(max(2, min(6, (os.cpu_count() or 4) // 2)))            # 一次打开很多张图时，不把电脑占满
def run(op, *args):
    """和 zimu-tool 一样：返回要打印的内容（字节）。"""
    if op not in DO: raise Fail('不支持的操作')
    with GATE: got = DO[op](*[a if isinstance(a, (int, float)) else str(a) for a in args])
    return b'' if got is None else got.encode() if isinstance(got, str) else json.dumps(got, ensure_ascii=False).encode()
if __name__ == '__main__':
    try: sys.stdout.buffer.write(run(*sys.argv[1:]))
    except (Fail, OSError, ValueError, TypeError, MemoryError) as e: sys.stderr.buffer.write((str(e) or '图片过大').encode()); sys.exit(1)
