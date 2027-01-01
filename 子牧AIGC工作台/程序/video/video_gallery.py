"""当前项目生成的视频。请求只接收素材编号，路径从本机任务和成果记录取得。"""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import threading

import system

_batch = threading.Lock()


def _digest(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def _target_folder(chosen=None):
    # 让系统选目录，取消时不写入任何文件。Windows 上由软件窗口先选好再传来。
    if system.SPEAK:
        if not chosen or not Path(str(chosen)).is_absolute() or not Path(chosen).is_dir():
            raise ValueError('保存位置已无法访问，请重新选择。')
        return Path(chosen).resolve()
    prompt = '''try
    set dest to choose folder with prompt "选择批量下载视频的保存文件夹"
    return POSIX path of dest
on error number -128
    return ""
end try'''
    r = subprocess.run(['/usr/bin/osascript', '-e', prompt], capture_output=True, text=True)
    if r.returncode:
        raise ValueError('无法打开系统文件夹选择窗口，请稍后再试。')
    name = r.stdout.rstrip('\n')
    if not name:
        return None
    folder = Path(name).resolve(strict=True)
    if not folder.is_dir():
        raise ValueError('保存位置已无法访问，请重新选择。')
    return folder


def _download(src, folder):
    # 独占创建，包含同一批里的重名文件也不覆盖。
    n = 1
    while True:
        target = folder / (src.name if n == 1 else f'{src.stem} ({n}){src.suffix}')
        try:
            dest = target.open('xb')
            break
        except FileExistsError:
            n += 1
    try:
        with dest, src.open('rb') as stream:
            shutil.copyfileobj(stream, dest, 1024 * 1024)
    except BaseException:
        target.unlink(missing_ok=True)  # 本次创建且未完成的下载
        raise
    return target


def _result_links(pid):
    import results
    owner = next((p for p in results.book(results.ITEMS).get('items', []) if p.get('video') == pid), None)
    if not owner:
        raise ValueError('项目已切换或移除，请重新打开视频库。')
    base = results.base_of(owner)
    records = results.book(results.ledger(owner, base))
    links = {}
    for key, entry in records.items():
        if not key.startswith(results.STEPS['video'] + '/'):
            continue
        src, sep, _ = entry.get('sig', '').rpartition('|')
        if sep:
            links.setdefault(src, []).append((base / entry['at'], entry['mark']))
    return links


def _stamp(path):
    st = path.stat()
    return [st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns]


def _mark(path):
    # 给网页带一圈再回来核对的指纹。用文字：网页里的数字只精确到 16 位，文件时间有 19 位，会对不上。
    return '-'.join(map(str, _stamp(path)))


def _files(app, pid, ids, deleting):
    root = Path(app.STORE.project(pid)['path']).resolve()
    selected = set(ids)
    assets = {a['id']: a for a in app.catalog(pid, True)['assets'] if a['id'] in selected}
    links = _result_links(pid) if deleting else {}
    rows = []
    with app.STORE.lock:
        jobs = app.STORE.data['jobs']
        for aid in ids:
            a = assets.get(aid)
            j = jobs.get(a.get('jobId')) if a else None
            if not j or j['project'] != pid or j.get('kind') != 'video' or aid not in (j.get('videos') or []):
                raise ValueError('选中的视频已变化，请刷新视频库后再选择。')
            f = Path(a['path'])
            if (a['mediaType'] != 'video' or f.is_symlink() or not f.is_file()
                    or not app.inside(f, root) or f.parent.resolve() != Path(j['out']).resolve()
                    or app.key(f) != aid or j['status'] in app.ACTIVE):
                raise ValueError(f'「{f.name}」不是可操作的已完成视频，请重新选择。')
            if deleting and any(t.get('status') in app.ACTIVE and
                                str(f) in [*(t.get('refs') or []), t.get('firstFrame'), t.get('lastFrame'), t.get('reference')]
                                for t in jobs.values()):
                raise ValueError(f'「{f.name}」仍有生成任务在使用，请等任务结束后再删除。')
            paths = [f]
            for other, mark in links.get(str(f), []):
                if other == f or other in paths:
                    continue
                if not other.exists():
                    if not other.parent.is_dir():
                        raise ValueError('找不到成果文件夹，请连接对应磁盘后再试。')
                    continue
                if other.is_symlink() or not other.is_file() or _stamp(other)[2:] != mark:
                    raise ValueError(f'成果文件「{other.name}」已被改动，为保护文件已停止删除。')
                paths.append(other)
            rows.append(dict(id=aid, job=j['id'], approved=bool(app.STORE.data['assets'][aid].get('approved')),
                             files=[dict(path=str(p), stamp=_mark(p)) for p in paths]))
    return rows



# 只接受本进程签发的恢复凭据。记录的是系统实际移动到的位置，不推测同名文件。
_undo_batches = {}

def _where(src, stream, stamp):
    """刚移走的文件现在在哪。记录系统实际移动到的位置，不推测同名文件。"""
    spot = os.environ.get('ZIMU_TRASH')
    same = lambda f: not f.is_symlink() and _stamp(f) == stamp
    if system.WIN:
        return next((f for f in Path(spot).iterdir() if f.is_file() and same(f)), None) if spot else system.binned(src, same)
    import fcntl
    at = Path(os.fsdecode(fcntl.fcntl(stream.fileno(), getattr(fcntl, 'F_GETPATH', 50), bytes(1024)).split(b'\0', 1)[0]))
    inside = any(n in ('.Trash', '.Trashes') for n in at.parts) or (spot and at.parent == Path(spot).resolve())
    return at if inside and at != src and same(at) else None

def _move_video(paths, digest, moved):
    import results
    for src in reversed(paths):
        stamp = _stamp(src)
        parent = src.parent.resolve()
        stream = src.open('rb')
        try:
            if system.WIN:
                stream.close()  # 开着的文件 Windows 不让移走
            results.trash([src])
            try:
                at = _where(src, stream, stamp)
            except OSError:
                at = None
        finally:
            stream.close()
        if at is None:
            if src.exists():
                raise ValueError('移动失败，请检查原文件。')
            raise ValueError('已移入废纸篓，系统未提供可恢复路径，请在访达中放回此文件。')
        moved.append((src, parent, at, stamp, digest))

def _put_back(pid, token):
    entry = _undo_batches.get(token) if isinstance(token, str) else None
    if not entry or entry[0] != pid:
        raise ValueError('这次删除没有可用的撤销记录，请从废纸篓放回。')
    files = entry[1]
    def guard(src, parent, at, stamp):
        if not src.parent.is_dir() or src.parent.resolve() != parent or os.path.lexists(src):
            raise ValueError('原目录已变化或已有同名文件，未覆盖。请检查「%s」。' % src.name)
        if at.is_symlink() or not at.is_file() or _stamp(at) != stamp:
            raise ValueError('废纸篓中的文件已变化，请在访达中检查。')
    for src, parent, at, stamp, digest in files:
        guard(src, parent, at, stamp)
        if _digest(at) != digest:
            raise ValueError('文件内容已变化，已停止恢复。')
    while files:
        src, parent, at, stamp, digest = files[-1]
        guard(src, parent, at, stamp)
        if not system.unbin(at, src):
            raise ValueError('未能放回「%s」，请检查权限及原位置，已恢复的文件保留。' % src.name)
        files.pop()
    _undo_batches.pop(token)
    return {'restored': True}


def _trash(row, moved):
    import results
    paths = [Path(it['path']) for it in row['files']]
    fingerprint = _digest(paths[0])
    for f in paths[1:]:
        if not f.samefile(paths[0]) and _digest(f) != fingerprint:
            raise ValueError('成果目录中的同名文件内容不同，已停止删除。')
    for f, it in zip(paths, row['files']):
        if f.is_symlink() or _mark(f) != it['stamp']:
            raise ValueError('文件在确认后发生了变化，已停止删除。')
    # 先移成果目录里的名称，再移工作台原件。生成记录和版本号保留，放回原位可重新识别。
    _move_video(paths, fingerprint, moved)


def handle(app, op, body):
    pid, ids = body.get('project'), body.get('ids')
    if op == 'restore':
        if not _batch.acquire(blocking=False):
            raise ValueError('上一批视频仍在处理，请稍候。')
        try:
            app.STORE.project(pid)
            return _put_back(pid,body.get('token'))
        finally:
            _batch.release()
            app.invalidate(pid)
    if (op not in ('download', 'check', 'trash') or not isinstance(ids, list) or not ids
            or not all(isinstance(i, str) for i in ids) or len(ids) != len(set(ids))):
        raise ValueError('请先选择要管理的视频。')
    if not _batch.acquire(blocking=False):
        raise ValueError('上一批视频仍在处理，请稍候。')
    try:
        if op == 'download':
            folder = _target_folder(body.get('folder'))
            if folder is None:
                return {'cancelled': True}
        rows = _files(app, pid, ids, op != 'download')
        if op == 'check':
            return {'rows': rows}
        if op == 'trash' and (body.get('confirmed') is not True or rows != body.get('rows')):
            raise ValueError('选中的视频、定稿状态或文件位置已变化，请重新确认。')
        done, moved = [], []
        error = ''
        for row in rows:
            f = Path(row['files'][0]['path'])
            try:
                if op == 'download':
                    _download(f, folder)
                else:
                    _trash(row, moved)
                done.append(row['id'])
            except Exception as exc:
                why = str(exc) if isinstance(exc, ValueError) else (
                    '请检查保存目录的权限和可用空间。' if op == 'download' else '请检查废纸篓和文件访问权限。')
                error = f'「{f.name}」未完成，已停止。{why}'
                break
        if op == 'download' and done:
            try:
                system.launch(folder)
            except OSError:
                pass
        token = None
        if moved:
            import secrets
            token = secrets.token_hex(24)
            _undo_batches[token] = (pid, moved)
            while len(_undo_batches)>50:
                _undo_batches.pop(next(iter(_undo_batches)))
        return {'done': done, 'error': error, 'token': token}
    finally:
        if op == 'trash':
            app.invalidate(pid)
        _batch.release()
