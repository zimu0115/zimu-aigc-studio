"""剧本台后台：保存剧本、分镜图、导出。"""
import base64, hashlib, json, re, shutil, subprocess, zipfile
from pathlib import Path
import system
from core import DATA, DOWNLOADS, PROGRAM, Book, Trouble, copy_text, free, reveal, safe, tool, uid, write_bytes

BOOK = Book('剧本'); BOARDS = DATA / '分镜图'; MOVES = DATA / '运镜参考'; INFO = system.media()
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
def gather(paths, limit):
    out = dict(keys=[], failed=0, excess=max(0, len(paths) - limit))
    for p in paths[:limit]:
        try: out['keys'].append(store(Path(p).read_bytes()))
        except (OSError, Trouble): out['failed'] += 1
    return out

# ---- 自定义运镜的参考：一张图，或一小段视频。视频另存首帧，分镜表里显示它 ----
LONGEST = 10                                                                  # 各家模型一次收的参考视频都不长，多出来的不要
def move_file(ref):
    """这份运镜参考在电脑里的原件；没有就是 None。"""
    key = str((ref or {}).get('key') or '')
    if not re.fullmatch('[0-9a-f]{64}', key): return None
    f = MOVES / (key + '.mp4') if ref.get('kind') == 'video' else board(key); return f if f.is_file() else None
def film_info(path):
    r = subprocess.run([*INFO, str(path)], capture_output=True, stdin=subprocess.DEVNULL, timeout=60)
    try: got = json.loads(r.stdout) if not r.returncode else {}
    except ValueError: got = {}
    if not got.get('width'): raise Trouble('这段视频打不开。请换成能正常播放的 MP4 或 MOV。')
    return got
def frames(path, out, count=1, cols=1, wide=1280):
    """按时间均匀取几张画面拼成一张；只取 1 张就是首帧。"""
    r = subprocess.run([*INFO, str(path), '--strip', str(out), str(count), str(cols), str(wide)], capture_output=True, stdin=subprocess.DEVNULL, timeout=60)
    if r.returncode or not Path(out).is_file(): raise Trouble('这段视频读不出画面，请换一段。')
def move_ref(path):
    src = Path(path); name = src.stem[:60]
    if not src.is_file(): raise Trouble('没有找到这个文件，请重新选择。')
    if src.suffix.lower() not in ('.mp4', '.mov', '.m4v'):
        if src.suffix.lower() in ('.webm', '.mkv', '.avi', '.flv', '.wmv'): raise Trouble('这种视频格式读不了。请换成 MP4 或 MOV。')
        key = store(src.read_bytes()); return dict(kind='image', key=key, first=key, name=name)
    if src.stat().st_size > 2 << 30: raise Trouble('视频太大了，请先剪出要参考的那几秒。')
    info = film_info(src); whole = info['duration']
    if whole < 2: raise Trouble('参考视频太短，要 2 秒以上。')
    with src.open('rb') as f: key = hashlib.file_digest(f, 'sha256').hexdigest()      # 按原文件认：同一段传两次还是同一份
    d = DATA / '临时' / uid(); d.mkdir(parents=True); dest = MOVES / (key + '.mp4')
    try:
        use = dest if dest.is_file() else src
        if use == src and (whole > LONGEST + .04 or src.suffix.lower() != '.mp4' or max(info['width'], info['height']) > 1920 or src.stat().st_size > 60 << 20):
            use = d / '参考.mp4'
            r = subprocess.run([*INFO, str(src), '--cut', str(use), str(LONGEST)] if system.WIN else ['/usr/bin/avconvert', '-s', str(src), '-o', str(use), '-p', 'Preset1280x720', '--duration', str(LONGEST)], capture_output=True, stdin=subprocess.DEVNULL, timeout=300)
            if not use.is_file(): raise Trouble('这段视频没能转成可用的格式。请换成能正常播放的 MP4 或 MOV。')
        info = film_info(use); frames(use, d / '首帧.jpg')
        if use != dest: write_bytes(dest, use.read_bytes())
        return dict(kind='video', key=key, first=store((d / '首帧.jpg').read_bytes()), name=name, sec=round(info['duration'], 1), whole=round(whole, 1))
    finally: shutil.rmtree(d, ignore_errors=True)

def words(path):
    """剧本文档在本机转为纯文字；只认刚传进来的文件。"""
    p = Path(path).resolve()
    if (DATA / '拖入').resolve() not in p.parents: raise Trouble('请重新选择文件。')
    ext = p.suffix.lower()
    if ext not in {'.pdf','.docx','.doc','.rtf','.odt'} or not p.is_file(): raise Trouble('请选择剧本文档。')
    if ext == '.pdf':
        try: text = tool('text', p).decode('utf-8', 'replace').strip()
        except (OSError, Trouble, subprocess.TimeoutExpired): text = ''
        if not text or text.startswith('%PDF-'):
            raise Trouble('没有读到PDF文字。扫描件请先识别文字，加密文件请先解锁。')
        return text
    if system.WIN:
        text = tool('text', p).decode().strip()
        if text: return text
        raise Trouble('这份文件里没有文字。请打开它，全选复制，再粘贴到这里。')
    r = subprocess.run(['/usr/bin/textutil', '-convert', 'txt', '-encoding', 'UTF-8', '-stdout', str(p)], capture_output=True, stdin=subprocess.DEVNULL, timeout=60)
    text = r.stdout.decode('utf-8', 'replace').strip()
    if r.returncode or not text: raise Trouble('这份文件打不开，或里面没有文字。请打开它，全选复制，再粘贴到这里。')
    return text

class Script:
    quiet = False
    def drafts(self): return BOOK.load() or dict(active=None, drafts={})
    def call(self, op, b):
        if op == 'boot': return self.drafts()
        if op == 'save':
            with BOOK.lock:
                db = self.drafts(); db['drafts'][b['id']] = json.loads(b['entry']); db['active'] = b['id']; BOOK.save(json.dumps(db, ensure_ascii=False)); return None
        if op == 'activateDraft':
            with BOOK.lock:
                db = self.drafts()
                if b['id'] not in db['drafts']: raise Trouble('找不到这份剧本。')
                db['active'] = b['id']; BOOK.save(json.dumps(db, ensure_ascii=False)); return None
        if op == 'copy': return copy_text(b['text'])
        if op == 'words': return words(b['path'])
        if op == 'export':
            dest = free(DOWNLOADS / safe(b['name'])); write_bytes(dest, b['text'].encode()); self.quiet or reveal(dest); return True
        if op == 'storeStoryboard': return store(base64.b64decode(b['bytes']))
        if op == 'hasStoryboard': return board(b['key']).exists()
        if op == 'chooseStoryboard': return gather(b.get('paths') or [], b['limit']) if b.get('paths') else None
        if op == 'moveRef': return move_ref((b.get('paths') or [''])[0])
        if op == 'pasteStoryboard':
            d = DATA / '临时' / uid(); d.mkdir(parents=True); return gather(json.loads(tool('paste', d)), b['limit'])
        if op == 'importStoryboard': raise Trouble('请把配图和剧本一起选中导入。')
        if op == 'exportStoryboard': return base64.b64encode(board(b['key']).read_bytes()).decode()
        if op == 'exportBoardPackage':
            dest = free(DOWNLOADS / safe(b['name']))
            with zipfile.ZipFile(dest, 'x', zipfile.ZIP_DEFLATED) as z:
                z.writestr('图文分镜.md', b['manuscript'])
                for i in b['images']: z.write(board(i['key']), '分镜图/' + safe(i['name']))
            self.quiet or reveal(dest); return True
        raise Trouble('操作不存在：' + op)
