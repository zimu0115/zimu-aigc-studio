"""Named local folders shared by projects; linking never copies or uploads files."""
import copy
import os
from pathlib import Path
import re
import sys
import time
import unicodedata
sys.path.append(str(Path(__file__).resolve().parents[1]))
import system

MENTION = re.compile(r'(?<![A-Za-z0-9_.+-])@(?:「([^」\n]+)」|\[([^\]\n]+)\]|"([^"\n]+)"|([^\s，,。；;！!？?：:、]+))')
GENERIC_FOLDERS = {'人物', '角色', '场景', '道具', '图片', '视频', '音频', '素材', '资产', '参考', '参考图', 'images', 'videos', 'audio'}
NUMBER_REFERENCE = re.compile(r'(图片|视频|音频)\s*([0-9０-９]+|[一二三四五六七八九十百零〇两]+)')
IMAGE_SUFFIX = re.compile(r'[-_ 　]*(?:(?:人物|角色)(?:三视图|设定图|参考图|参考|立绘|全身照|全身图|半身照|半身图|正面图|侧面图|背面图|头像|大头照)?|三视图|设定图|参考图|立绘|全身照|全身图|半身照|半身图|正面图|侧面图|背面图|大头照|头像|参考)$')


def normalized(value):
    return unicodedata.normalize('NFC', str(value)).casefold()


def reference_number(value):
    value = unicodedata.normalize('NFKC', value)
    if value.isdecimal():
        return int(value)
    digits = dict(zip('零〇一二两三四五六七八九', [0, 0, 1, 2, 2, 3, 4, 5, 6, 7, 8, 9]))
    total, current = 0, 0
    for char in value:
        if char in ('十', '百'):
            total += (current or 1) * (10 if char == '十' else 100)
            current = 0
        else:
            current = current * 10 + digits[char]
    return total + current


def image_alias(filename):
    """Only strip known visual asset suffixes; never infer identity from image contents."""
    stem = Path(filename).stem
    alias = IMAGE_SUFFIX.sub('', stem).rstrip('-_ 　')
    if alias != stem and len(alias) >= 2 and normalized(alias) not in GENERIC_FOLDERS:
        return alias
    return None


def numbered_references(prompt, resolution=None):
    # Names such as @「图片5.png」 are file names, not attachment ordinal 5.
    masked = list(prompt)
    for item in (resolution or {}).get('mentions', []) + (resolution or {}).get('matches', []):
        masked[item['start']:item['end']] = ' ' * (item['end'] - item['start'])
    for match in NUMBER_REFERENCE.finditer(''.join(masked)):
        tail = prompt[match.end():]
        if tail and tail[0] in '张段个次秒分帧些种般样共':
            continue
        yield match.start(), match.end(), match.group(1) + str(reference_number(match.group(2)))


class ReferenceLibrary:
    def __init__(self, app):
        self.a = app
        self.last_folder_scan = {}

    def folders(self):
        with self.a.STORE.lock:
            return copy.deepcopy(list(self.a.STORE.data.get('referenceFolders', {}).values()))

    def add(self, body):
        raw = str(body.get('path', '')).strip().strip('"').strip("'")
        if not system.full(raw) or '\x00' in raw:
            raise ValueError('请填写完整文件夹路径，或点击「选择文件夹」。')
        root = Path(raw).expanduser().resolve()
        if not root.is_dir():
            raise ValueError('这个文件夹不存在或暂时无法访问。')
        if root == Path(root.anchor) or root == Path.home():
            raise ValueError('请选择整理好的素材文件夹，不要选择整个磁盘或个人主目录。')
        alias = str(body.get('name') or root.name).strip()
        if not alias or len(alias) > 80 or any(c in alias for c in '/@「」\n\r'):
            raise ValueError('素材库名称需为1至80字，不能包含斜线、@或换行。')
        a = self.a
        fid = a.key(root)
        pid = body.get('project')
        if pid:
            a.STORE.project(pid)
        with a.STORE.lock:
            folders = a.STORE.data.setdefault('referenceFolders', {})
            if any(normalized(f['name']) == normalized(alias) and f['id'] != fid for f in folders.values()):
                raise ValueError('已有同名素材库，请换一个便于区分的名称。')
            folder = folders.setdefault(fid, {'id': fid})
            folder.update(name=alias, path=str(root))
            if pid and pid not in folder.get('projectIds', []):
                folder.setdefault('projectIds', []).append(pid)
                folder.setdefault('pendingProjectIds', []).append(pid)
            a.STORE.save()
        with a.CACHE_LOCK:
            a.CACHE.clear()
        return {'folder': folders[fid], 'folders': self.folders()}

    def unlink(self, body):
        if body.get('confirm') is not True:
            raise ValueError('请先确认解除素材库关联；原文件不会删除。')
        a = self.a
        with a.STORE.lock:
            a.STORE.data.setdefault('referenceFolders', {}).pop(body.get('folder'), None)
            a.STORE.data.get('linkedAssetIds', {}).pop(body.get('folder'), None)
            a.STORE.save()
        with a.CACHE_LOCK:
            a.CACHE.clear()
        return {'folders': self.folders()}

    def project_folder_ids(self, pid, folders):
        store = self.a.STORE
        project_root = Path(store.project(pid)['path'])
        used_names, used_files = set(), set()
        with store.lock:
            for job in store.data['jobs'].values():
                if job['project'] != pid or job.get('deletedAt'):
                    continue
                used_names.update(m.get('source', '').partition('/')[0] for m in job.get('referenceMedia', []))
                used_files.update(job.get('refs', []))
                used_files.update(job.get(k) for k in ('reference', 'firstFrame', 'lastFrame') if job.get(k))
        used_dirs = {parent for file in used_files if file for parent in Path(file).parents}
        return {f['id'] for f in folders
                if pid in f.get('projectIds', []) or f['name'] in used_names
                or Path(f['path']).is_relative_to(project_root)
                or any(Path(path) in used_dirs for path in (f['path'], f.get('previousPath')) if path)}

    def record_arrivals(self, started, contents):
        # Reuse the normal library listing. Never walk inactive project trees.
        store = self.a.STORE
        with store.lock:
            known = store.data.setdefault('linkedAssetIds', {})
            notify = set()
            changed = False
            for fid, ids in contents.items():
                folder = store.data.get('referenceFolders', {}).get(fid)
                if not folder or started <= self.last_folder_scan.get(fid, 0):
                    continue
                self.last_folder_scan[fid] = started
                previous = set(known.get(fid, ()))
                if fid in known and ids - previous:
                    notify.update(folder.get('projectIds', ()))
                if ids and folder.get('pendingProjectIds'):
                    notify.update(folder.pop('pendingProjectIds'))
                    changed = True
                if fid not in known or previous != ids:
                    known[fid] = sorted(ids)
                    changed = True
            for pid in notify:
                store.note_arrival(pid, 'asset')
            if changed: store.save()

    def scan(self, pid):
        a = self.a
        assets, notices, reports = {}, {}, []
        started, contents = time.monotonic_ns(), {}
        folders = self.folders()
        relevant = self.project_folder_ids(pid, folders)
        for index, folder in enumerate(folders):
            root = Path(folder['path'])
            try:
                available = root.is_dir()
            except OSError:
                available = False
            report = dict(folder, available=available, count=0)
            reports.append(report)
            def warn(reason, text):
                if folder['id'] in relevant:
                    notices[f"folder:{folder['id']}:{reason}"] = text
            if not report['available']:
                warn('unavailable', '常用素材库「%s」暂时无法访问，请检查文件夹位置。' % folder['name'])
                continue
            ids = set()
            if folder.get('projectIds'):
                contents[folder['id']] = ids
            def scan_error(error):
                contents.pop(folder['id'], None)
                warn('unreadable', '素材库「%s」中有文件夹无法读取，请检查访问权限。' % folder['name'])
            for current, dirs, files in os.walk(root, followlinks=False, onerror=scan_error):
                dirs[:] = sorted(d for d in dirs if not d.startswith('.') and d not in a.SKIP and not (Path(current)/d).is_symlink())
                for name in sorted(files):
                    path = Path(current)/name
                    if name.startswith('.') or path.is_symlink() or path.suffix.lower() not in a.IMAGE_EXT | a.VIDEO_EXT | a.AUDIO_EXT or not a.inside(path, root):
                        continue
                    try:
                        stat = path.stat()
                    except OSError:
                        contents.pop(folder['id'], None)
                        continue
                    relative = str(path.relative_to(root))
                    aid = a.key(path)
                    ids.add(aid)
                    meta = a.STORE.data['assets'].get(aid, {})
                    membership = {'id': folder['id'], 'name': folder['name'], 'relative': relative, 'root': folder['path']}
                    if aid in assets:
                        assets[aid]['referenceFolders'].append(membership)
                    else:
                        kind = 'video' if path.suffix.lower() in a.VIDEO_EXT else 'audio' if path.suffix.lower() in a.AUDIO_EXT else 'image'
                        assets[aid] = {'id': aid, 'name': meta.get('name', name), 'filename': name,
                            'relative': folder['name'] + '/' + relative, 'path': str(path), 'size': stat.st_size,
                            'modified': stat.st_mtime, 'role': 'source', 'sourceKind': 'user', 'mediaType': kind,
                            'category': meta.get('category') or (Path(relative).parts[0] if len(Path(relative).parts)>1 else folder['name']),
                            'approved': False, 'jobId': None, 'sceneId': None, 'duration': meta.get('duration'),
                            'referenceFolders': [membership], 'url': f'/media?project={pid}&asset={aid}',
                            'thumb': f'/media?project={pid}&asset={aid}&thumb=1'}
                    report['count'] += 1
                    if len(assets) >= 10000:
                        contents.pop(folder['id'], None)
                        self.record_arrivals(started, contents)
                        if any(f['id'] in relevant for f in folders[index:]):
                            notices['shared:asset-limit'] = '常用素材库本次显示前10000份素材，未显示的文件请分开整理。'
                        return list(assets.values()), notices, reports
        self.record_arrivals(started, contents)
        return list(assets.values()), notices, reports

    def resolve(self, pid, prompt, refresh=True):
        """Resolve explicit @scope/@asset and exact names within selected scopes."""
        a = self.a
        registered = {f['path'] for f in self.folders()}
        for match in MENTION.finditer(prompt):
            token = next(v for v in match.groups() if v is not None).rstrip('/')
            if system.full(token) and Path(token).expanduser().is_dir():
                path = str(Path(token).expanduser().resolve())
                if path not in registered:
                    self.add({'path': path, 'project':pid})
                    registered.add(path)
        catalog = a.catalog(pid, refresh)
        assets = catalog['assets']
        folders = catalog.get('referenceFolders', [])
        targets = {}
        def add(alias, target):
            if alias:
                targets.setdefault(normalized(alias), {})[target['key']] = target
        for folder in folders:
            target = dict(folder, key='folder:' + folder['id'], kind='folder', label=folder['name'])
            add(folder['name'], target)
            add(folder['path'], target)
        for asset in assets:
            for folder in asset.get('referenceFolders', []):
                label = folder['name'] + '/' + folder['relative']
                target = {'key': 'asset:' + asset['id'], 'kind': 'asset', 'id': asset['id'], 'label': label}
                for alias in (label, folder['relative'], asset['filename'], Path(asset['filename']).stem,
                              str(Path(folder['root'])/folder['relative'])):
                    add(alias, target)
        scopes, explicit, issues, mentions = [], [], [], []
        for match in MENTION.finditer(prompt):
            token = next(v for v in match.groups() if v is not None)
            # Numbered provider references remain valid alongside named references.
            if NUMBER_REFERENCE.fullmatch(token):
                continue
            lookup = str(Path(token).expanduser().resolve()) if system.full(token) else token.rstrip('/')
            choices = list(targets.get(normalized(lookup), {}).values())
            if len(choices) != 1:
                if not choices:
                    issues.append('未找到「%s」。请先关联该文件夹，或从@候选列表中选择素材。' % token)
                else:
                    issues.append('「%s」有重名，请使用完整名称：%s。' % (token, '、'.join(t['label'] for t in choices[:5])))
                continue
            target = choices[0]
            if target['kind'] == 'folder':
                if not target['available']:
                    issues.append('素材库「%s」暂时无法访问。' % target['name'])
                scopes.append(target['id'])
            else:
                explicit.append(target['id'])
            mentions.append({'start': match.start(), 'end': match.end(), 'target': target})

        # Mask @tokens so the library name itself cannot accidentally select a file.
        natural = list(prompt)
        for match in MENTION.finditer(prompt):
            natural[match.start():match.end()] = ' ' * (match.end()-match.start())
        sections = list(re.finditer(r'【(?:素材用途|参考素材|素材清单|参考资产)】', prompt))
        if sections:
            # An explicit reference list defines the selection; incidental story nouns do not.
            listed = [' '] * len(prompt)
            for section in sections:
                next_heading = re.search(r'\n\s*【[^】\n]+】', prompt[section.end():])
                end = section.end() + next_heading.start() if next_heading else len(prompt)
                listed[section.end():end] = natural[section.end():end]
            natural = listed
        natural = ''.join(natural)
        index, short_names = {}, []
        scoped_assets = [asset for asset in assets if any(f['id'] in scopes for f in asset.get('referenceFolders', []))]
        for asset in scoped_assets:
            for folder in asset['referenceFolders']:
                if folder['id'] not in scopes:
                    continue
                relative = Path(folder['relative'])
                canonical = folder['name'] + '/' + str(relative)
                entries = [(asset['filename'], 'file:' + canonical), (relative.stem, 'file:' + canonical),
                           (str(relative), 'file:' + canonical), (str(relative.with_suffix('')), 'file:' + canonical)]
                alias = image_alias(asset['filename']) if asset['mediaType'] == 'image' else None
                if alias:
                    short_names.append((alias, 'file:' + canonical, asset['id']))
                # A named character folder can supply its front/side/back references together.
                for depth, name in enumerate(relative.parts[:-1], 1):
                    sub = '/'.join(relative.parts[:depth])
                    if normalized(name) not in GENERIC_FOLDERS:
                        entries += [(name, 'group:' + folder['name'] + '/' + sub)]
                    if normalized(sub) not in GENERIC_FOLDERS:
                        entries += [(sub, 'group:' + folder['name'] + '/' + sub)]
                for alias, key in entries:
                    index.setdefault(alias, {}).setdefault(key, set()).add(asset['id'])
        # A full filename or named folder takes precedence over a derived short name.
        exact_names = {normalized(alias) for alias in index}
        for alias, key, aid in short_names:
            if normalized(alias) not in exact_names:
                index.setdefault(alias, {}).setdefault(key, set()).add(aid)
        hits = []
        for alias, groups in index.items():
            pattern = re.escape(alias)
            if alias.isascii():
                pattern = r'(?<![A-Za-z0-9_])' + pattern + r'(?![A-Za-z0-9_])'
            for match in re.finditer(pattern, natural, re.IGNORECASE):
                hits.append((match.start(), match.end(), alias, groups))
        occupied = set()
        matches = []
        for start, end, alias, groups in sorted(hits, key=lambda h: (-(h[1]-h[0]), h[0])):
            positions = set(range(start, end))
            if occupied & positions:
                continue
            occupied |= positions
            if len({tuple(sorted(ids)) for ids in groups.values()}) > 1:
                issues.append('「%s」有重名，请写明子文件夹或使用@选择具体文件。' % alias)
                continue
            ids = sorted(next(iter(groups.values())))
            matches.append({'start': start, 'end': end, 'ids': ids, 'name': alias})
        selected = list(dict.fromkeys(explicit + [aid for match in sorted(matches, key=lambda m:m['start']) for aid in match['ids']]))
        if scopes and not selected and not issues:
            issues.append('已找到素材库，但提示词中没有匹配到文件或子文件夹名称。请写入素材名称，或用@选择具体文件。')
        return {'assetIds': selected, 'issues': list(dict.fromkeys(issues)), 'mentions': mentions, 'matches': matches,
                'folders': folders, 'hasMentions': bool(mentions or issues)}

    def compile_prompt(self, prompt, resolution, media):
        resolution = resolution or {'mentions': [], 'matches': []}
        labels = {m['id']: m['label'] for m in media}
        numbered = list(numbered_references(prompt, resolution))
        missing = list(dict.fromkeys(label for _, _, label in numbered if label not in labels.values()))
        if missing:
            counts = {kind: sum(m['kind'] == kind for m in media) for kind in ('image', 'video', 'audio')}
            raise ValueError('提示词引用了%s，但本次附件中没有这些编号。当前实际附带%d张图片、%d段视频、%d段音频。请用素材文件名或@选择具体文件替换旧编号，再点击「匹配素材」。不会提交收费生成。' %
                             ('、'.join(missing), counts['image'], counts['video'], counts['audio']))
        changes = [(start, end, label) for start, end, label in numbered]
        for mention in resolution['mentions']:
            target = mention['target']
            value = '' if target['kind'] == 'folder' else labels.get(target['id'], '')
            changes.append((mention['start'], mention['end'], value))
        bound = set()
        for match in sorted(resolution['matches'], key=lambda item: item['start']):
            tags = '、'.join(labels[aid] for aid in match['ids'] if aid in labels)
            if tags and tags not in bound:
                changes.append((match['start'], match['end'], match['name'] + '（' + tags + '）'))
                bound.add(tags)
        for start, end, value in sorted(changes, reverse=True):
            prompt = prompt[:start] + value + prompt[end:]
        prompt = prompt.strip()
        if media:
            prompt += '\n\n【本次实际参考素材】\n' + '\n'.join(m['label'] + '：' + m['name'] for m in media)
        return prompt
