"""假的找图结果：现画几张色块，不联网、不开浏览器。"""
import sys, zlib, struct
from pathlib import Path
def draw(folder, n=6):
    folder = Path(folder); folder.mkdir(parents=True, exist_ok=True); out = []
    chunk = lambda k, v: struct.pack('>I', len(v)) + k + v + struct.pack('>I', zlib.crc32(k + v))
    for i in range(n):
        w, h = 600, 800; c = bytes((60 + i * 30 % 190, 90 + i * 47 % 150, 120 + i * 61 % 130)); f = folder / ('%d.png' % i)
        f.write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress((b'\0' + c * w) * h)) + chunk(b'IEND', b'')); out.append(f)
    return out
