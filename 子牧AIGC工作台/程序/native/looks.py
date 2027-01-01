#!/usr/bin/env python3
"""生成「一键色调」用的参考色样（调色只看颜色统计，不需要真实照片）。改了数值后重跑一次即可。"""
import math, random, struct, zlib
from pathlib import Path
# 名称：明暗中位、反差、红绿偏移、红绿浓度、黄蓝偏移、黄蓝浓度（OKLab）
LOOKS = dict(film=(.50, .17, .010, .022, .036, .034), night=(.36, .16, -.010, .024, -.034, .038), teal=(.45, .19, -.004, .036, .004, .052),
             fresh=(.68, .15, -.010, .022, .012, .034), faded=(.56, .11, .008, .016, .020, .020), grey=(.47, .18, .000, .009, .002, .011))
def gamma(x): x = max(0, min(1, x)); return round(255 * (x * 12.92 if x <= .0031308 else 1.055 * x ** (1 / 2.4) - .055))
def rgb(L, a, b):
    l, m, s = (L + .3963377774 * a + .2158037573 * b) ** 3, (L - .1055613458 * a - .0638541728 * b) ** 3, (L - .0894841775 * a - 1.2914855480 * b) ** 3
    return bytes((gamma(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s), gamma(-1.2684380046 * l + 2.6097574011 * m - .3413193965 * s), gamma(-.0041960863 * l - .7034186147 * m + 1.7076147010 * s)))
def png(path, n, px):
    raw = b''.join(b'\0' + b''.join(px[y * n:(y + 1) * n]) for y in range(n)); chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    path.write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>2I5B', n, n, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))
for name, (L, dl, a, da, b, db) in LOOKS.items():
    r = random.Random(7); out = []
    for i in range(128 * 128):
        z = r.gauss(0, 1); k = z / 2.2          # 亮部偏暖、暗部偏冷，更像胶片
        out.append(rgb(max(.03, min(.97, L + dl * z)), a + da * r.gauss(0, 1), b + db * (.5 * k + .87 * r.gauss(0, 1))))
    png(Path(__file__).resolve().parent.parent / 'web/color/looks' / (name + '.png'), 128, out)
