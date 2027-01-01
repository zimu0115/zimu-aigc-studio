"""预演图：按内容存一份，编号就是内容的指纹。"""
import hashlib, re
from core import DATA, Trouble, tool, uid, write_bytes

BOARDS = DATA / '分镜图'
def board(key):
    if not re.fullmatch('[0-9a-f]{64}', str(key)): raise Trouble('无效的分镜图编号。')
    return BOARDS / (key + '.jpg')
def store(data):
    key = hashlib.sha256(data).hexdigest(); dest = board(key)
    if not dest.exists():
        tmp = BOARDS / (uid() + '.bin'); write_bytes(tmp, data)
        try: tool('thumb', tmp, BOARDS / (tmp.stem + '.jpg'), 2400); (BOARDS / (tmp.stem + '.jpg')).replace(dest)
        finally: tmp.unlink()
    return key
