#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Local storyboard workbench. Standard library; Pillow is optional for thumbnails."""
import argparse
import base64
import copy
import datetime as dt
import hashlib
import io
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
import uuid
import webbrowser
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
sys.path.append(str(Path(__file__).resolve().parents[1]))
import system
from seedance_backend import SeedanceWorkflow
from libtv_models import CATALOG as LIBTV_MODELS
from online_make import READY as ONLINE
from reference_library import ReferenceLibrary

PROGRAM = Path(__file__).resolve().parent
HERE = Path(os.environ.get('ZIMU_VIDEO_OUT') or system.movies() / '子牧AIGC工作台/视频')
DATA = Path(os.environ.get('ZIMU_VIDEO_DATA') or system.store('子牧AIGC工作台') / '视频')
SHELL = os.environ.get('ZIMU_SHELL', '')
PROJECT = HERE / '项目' / '我的视频'
PROJECT.mkdir(parents=True, exist_ok=True)
SKILL = Path.home() / '.codex/skills/zimu-storyboard-4x3/SKILL.md'
IMAGE_EXT = {'.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'}
AUDIO_EXT = {'.mp3', '.wav'}
VIDEO_EXT = {'.mp4', '.m4v', '.mov', '.webm'}
MAX_IMPORT_BYTES = 60 * 1024 * 1024
MAX_VIDEO_IMPORT_BYTES = 8 * 1024 * 1024 * 1024
SKIP = {'.git', '.local', 'node_modules', '__pycache__', '.venv', 'venv', 'skill-package', '分镜工作台', '子牧视频工作台', 'fonts', '.DS_Store'}
ROLE_NAMES = {'reference': '分镜图', 'source': '导入的图片', 'background': '背景', 'subject': '人物与物件', 'image': '配图', 'text': '文字', 'label': '标签', 'decoration': '装饰', 'other': '其他', 'video': '视频'}
ACTIVE = {'queued', 'connecting', 'running', 'waiting', 'collecting'}

def plain(exc):
    """给用户看的话。系统自己的英文报错换成白话，原文记进日志方便查。"""
    text=str(exc)
    if any('\u4e00'<=c<='\u9fff' for c in text) and ' is not ' not in text: return text
    import traceback; traceback.print_exception(exc)
    return '这一步没有做成，请再试一次。还不行就退出工作台重新打开。'

def uid(): return uuid.uuid4().hex[:16]
def now(): return dt.datetime.now().astimezone().isoformat(timespec='seconds')
def folder_created_ms(path):
    # Older local projects predate creation records. Adding files changes mtime.
    try: return int(getattr(Path(path).stat(), 'st_birthtime', 0) * 1000)
    except OSError: return 0

def key(value): return hashlib.sha256(str(value).encode()).hexdigest()[:20]
def inside(path, root):
    try: Path(path).resolve().relative_to(Path(root).resolve()); return True
    except ValueError: return False
def safe_name(value, fallback='未命名'):
    value = re.sub(r'[\\/:*?"<>|\x00-\x1f]', '-', str(value)).strip(' .')
    return value[:100] or fallback
def read_json(path, default=None):
    try: return json.loads(Path(path).read_text('utf-8'))
    except (OSError, ValueError): return default
def write_json(path, value):
    path = Path(path); path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + '.' + uid() + '.tmp')
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2), 'utf-8')
    os.replace(temp, path)

# Claim the single server instance before Store can recover interrupted jobs.
# A second launcher must never rewrite the running instance's task records.
INSTANCE_LOCK=None
if __name__=='__main__':
    DATA.mkdir(parents=True,exist_ok=True)
    INSTANCE_LOCK=(DATA/'server.lock').open('a')
    try:
        system.lock(INSTANCE_LOCK)
    except BlockingIOError:
        running=read_json(DATA/'runtime.json',{})
        url=running.get('url','')
        parsed=urllib.parse.urlparse(url)
        if '--open' in sys.argv and parsed.scheme=='http' and parsed.hostname in ('127.0.0.1','localhost'):
            webbrowser.open(url)
        raise SystemExit(0)


LOCAL = DATA / '编辑内容.json'; LOCAL_LOCK = threading.Lock()
def local_values(changes=None):
    """页面里还没提交的编辑内容（分段、提示词、输入框草稿）。值为 None 表示删掉。"""
    with LOCAL_LOCK:
        try: values = json.loads(LOCAL.read_text('utf-8'))
        except (OSError, ValueError): values = {}
        if changes:
            for k, v in changes.items():
                if v is None: values.pop(k, None)
                elif isinstance(v, str): values[k] = v
            write_json(LOCAL, values)
        return values

class Store:
    def __init__(self):
        DATA.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.project_sync_lock = threading.Lock()
        self.projects_at = 0
        self.project_sync = {'source':'cache', 'message':'正在读取Codex项目…'}
        default = {'settings': {'skill': str(SKILL), 'connection': 'auto', 'codex': ''},
                   'projects': {key(PROJECT): {'id': key(PROJECT), 'path': str(PROJECT), 'name': PROJECT.name}},
                   'scenes': {}, 'jobs': {}, 'assets': {}}
        self.data = read_json(DATA / 'state.json', default)
        self.data.setdefault('customTemplates', {})
        self.data.setdefault('hiddenTemplates', [])
        self.data.setdefault('templateRevision', 0)
        self.data.setdefault('projectActivity', {})
        for pid, project in self.data['projects'].items():
            if (pid == key(PROJECT) or project.get('localVideo')) and not project.get('createdAt'):
                project['createdAt'] = folder_created_ms(project['path'])
        for job in self.data['jobs'].values():
            if job['status'] in ACTIVE and job.get('provider') not in ('seedance','libtv',*ONLINE):
                job['status'] = 'interrupted'
                job['error'] = '工作台上次退出时任务尚未结束。未自动重发；可在Codex查看原对话，或继续修改。'
        self.save()
    def save(self):
        with self.lock: write_json(DATA / 'state.json', self.data)
    def note_arrival(self, pid, kind):
        # Called with the store locked, saved together with the arriving asset.
        activity = self.data['projectActivity'].setdefault(pid, {})
        activity[kind] = max(activity.values(), default=0) + 1
    def activity(self):
        with self.lock:
            return copy.deepcopy(self.data['projectActivity'])
    def rename(self, pid, name):
        with self.lock: self.project(pid)['name'] = safe_name(name); self.save(); return dict(ok=True)
    def mark_seen(self, pid, revision):
        with self.lock:
            self.project(pid)
            entry = self.data['projectActivity'].get(pid, {})
            if type(revision) is not int or not 0 <= revision <= max(entry.values(), default=0):
                raise ValueError('项目动态已变化，请刷新后再试。')
            # New arrivals during the library request must remain unread.
            if revision > entry.get('seen', 0):
                entry['seen'] = revision
                self.save()
            return {'projectActivity': {pid: dict(entry)}}
    def projects(self, force=False):
        with self.project_sync_lock:
            if force or time.monotonic()-self.projects_at > 15:
                snapshot = {}
                entries = snapshot.get('local-projects', {})
                discovered = {}
                if isinstance(entries, dict):
                    for item in entries.values():
                        roots = item.get('rootPaths', []) if isinstance(item, dict) else []
                        if not roots or not isinstance(roots[0], str) or not Path(roots[0]).is_absolute(): continue
                        root = Path(roots[0]).resolve(); pid = key(root)
                        created = item.get('createdAt')
                        if not isinstance(created, (int, float)) or created <= 0:
                            created = folder_created_ms(root)
                        elif created < 10**11:
                            created *= 1000
                        discovered[pid] = {'id':pid, 'path':str(root), 'name':item.get('name') or root.name,
                                           'createdAt':int(created)}
                with self.lock:
                    projects = self.data['projects']
                    changed = self.data.get('codexProjectIds') != list(discovered)
                    for pid, item in discovered.items():
                        if pid == key(PROJECT) or projects.get(pid, {}).get('localVideo'): continue
                        if projects.get(pid) != item:
                            projects[pid] = item
                            changed = True
                    if changed:
                        self.data['codexProjectIds'] = list(discovered)
                        self.save()
                self.project_sync = {'source':'local', 'message':'本地项目'}
                self.projects_at = time.monotonic()
        with self.lock:
            ids = list(dict.fromkeys([key(PROJECT)] + [pid for pid,p in self.data['projects'].items() if p.get('localVideo')] + self.data.get('codexProjectIds', [])))
            rows = [dict(self.data['projects'][pid], available=Path(self.data['projects'][pid]['path']).is_dir())
                    for pid in reversed(ids) if pid in self.data['projects']]
            return sorted(rows, key=lambda p:p.get('createdAt') or 0, reverse=True)
    def project(self, pid):
        p = self.data['projects'].get(pid)
        if not p: raise ValueError('没有找到这个项目，请重新选择。')
        if not Path(p['path']).is_dir(): raise ValueError('项目文件夹已移动或暂时无法访问。')
        return p


STORE = Store()
REFERENCES = ReferenceLibrary(sys.modules[__name__])
CACHE = {}
CACHE_LOCK = threading.RLock()
VIDEO_THUMB_SLOTS = threading.BoundedSemaphore(2)

def video_thumbnail(path):
    # Decode a still once, outside WebKit, and limit simultaneous native decoders.
    cache = DATA / 'thumbnails'
    cache.mkdir(exist_ok=True)
    stat = path.stat()
    output = cache / (key('video-v2:' + str(path) + str(stat.st_mtime_ns) + ':' + str(stat.st_size)) + '.jpg')
    if not output.exists():
        with VIDEO_THUMB_SLOTS:
            if not output.exists():
                subprocess.run([*system.media('video/bin'), str(path), '--thumbnail', str(output)],
                               capture_output=True, timeout=20, check=True)
    return output

def infer_role(path):
    if path.suffix.lower() in VIDEO_EXT: return 'video'
    if path.suffix.lower() in AUDIO_EXT: return 'source'
    s = str(path); name = path.stem
    if '01-sources' in s or '原始素材' in s: return 'source'
    if '排版参考' in name or (name.startswith('分镜') and '02-elements' not in s): return 'reference'
    for term, role in [('背景','background'),('标签','label'),('标题','text'),('字样','text'),('transparent','subject'),('箭头','decoration'),('圈线','decoration'),('配图','image')]:
        if term in s: return role
    return 'other'

def catalog(pid, refresh=False):
    project = STORE.project(pid); root = Path(project['path'])
    with CACHE_LOCK:
        old = CACHE.get(pid)
        if old and time.time() - old['at'] < 8 and not refresh: return old
    assets = []; manifests = {}; truncated = False
    with STORE.lock:
        video_outputs = {j['out'] for j in STORE.data['jobs'].values() if j['project']==pid and j['kind']=='video'}
    for folder, dirs, files in os.walk(root, followlinks=False):
        dirs[:] = [d for d in dirs if d not in SKIP and not d.startswith('.') and not (Path(folder)/d).is_symlink()]
        if str(Path(folder)) in video_outputs:
            dirs[:] = [d for d in dirs if d != '工程']
        # This tool's generated output is intentionally included, though its source folder is excluded.
        if Path(folder) == root / 'output':
            if (Path(folder)/'分镜工作台').is_dir() and '分镜工作台' not in dirs: dirs.append('分镜工作台')
        # 大项目的普通素材达到上限后，仍收齐各个生成任务的视频版本。
        if len(assets) >= 5000 and str(Path(folder)) not in video_outputs:
            truncated = True
            continue
        for name in files:
            p = Path(folder)/name
            if len(assets) >= 5000 and (str(p.parent) not in video_outputs or p.suffix.lower() not in VIDEO_EXT):
                truncated = True
                continue
            if p.is_symlink() or not inside(p, root): continue
            if name == 'asset-manifest.json':
                manifest = read_json(p, {})
                for layer in manifest.get('layers', []):
                    if isinstance(layer, dict) and isinstance(layer.get('file'), str):
                        lp = (p.parent/layer['file']).resolve()
                        if inside(lp, root): manifests[str(lp)] = dict(layer, manifest=str(p.relative_to(root)))
            if p.suffix.lower() not in IMAGE_EXT | VIDEO_EXT | AUDIO_EXT: continue
            try: stat = p.stat()
            except OSError: continue
            aid = key(p); meta = STORE.data['assets'].get(aid, {})
            assets.append({'id': aid, 'name': meta.get('name',p.name), 'filename':p.name,
                           'relative': str(p.relative_to(root)), 'path':str(p), 'size':stat.st_size,
                           'modified':stat.st_mtime, 'role':meta.get('role', infer_role(p)),
                           'sceneId':meta.get('sceneId'), 'jobId':meta.get('jobId'),
                           'approved':meta.get('approved',False), 'approvedAt':meta.get('approvedAt'),
                           'sourceKind':meta.get('sourceKind','unknown'), 'version':meta.get('version'),
                           'category':meta.get('category','未分类'),'aspectRatio':meta.get('aspectRatio'), 'mediaType':'video' if p.suffix.lower() in VIDEO_EXT else 'audio' if p.suffix.lower() in AUDIO_EXT else 'image',
                           'duration':meta.get('duration'),'fps':meta.get('fps'),
                           'url':f'/media?project={pid}&asset={aid}', 'thumb':f'/media?project={pid}&asset={aid}&thumb=1'})
    shared, notices, reference_folders = REFERENCES.scan(pid)
    present = {asset['id']: asset for asset in assets}
    for asset in shared:
        if asset['id'] in present:
            present[asset['id']]['referenceFolders'] = asset['referenceFolders']
        else:
            assets.append(asset)
    LINK.merge(pid, assets, notices)
    with STORE.lock:
        associations = {}
        reference_copies = {}
        for job in STORE.data['jobs'].values():
            if job['project'] != pid: continue
            if job.get('approvedReference'): reference_copies[job['approvedReference']] = job.get('referenceId')
            for path in job.get('refs',[]) + [job[k] for k in ('reference','firstFrame','lastFrame') if job.get(k)]:
                associations.setdefault(path,set()).add(job['sceneId'])
    for asset in assets:
        asset['isReferenceCopy'] = asset['path'] in reference_copies
        asset['extractionSourceId'] = reference_id(reference_copies.get(asset['path']) or asset['id'])
        asset['sceneIds'] = sorted(associations.get(asset['path'],set()) | ({asset['sceneId']} if asset['sceneId'] else set()))
        if asset['mediaType'] == 'video':
            relative = asset['relative'].replace('\\','/')
            explicit = STORE.data['assets'].get(asset['id'],{}).get('videoKind')
            if explicit in ('motion','other'):
                asset['videoKind'] = explicit
            elif asset['role'] == 'source' or asset['sourceKind'] == 'user':
                asset['videoKind'] = 'other'
            elif asset['sourceKind'] == 'derived' or asset['jobId'] or relative == 'output' or relative.startswith('output/'):
                # 兼容任务记录功能上线前直接导出到 output 的 Remotion 成片。
                asset['videoKind'] = 'motion'
            else:
                asset['videoKind'] = 'other'
        layer = manifests.get(asset['path'])
        if layer:
            asset['layer'] = layer
            if asset['role'] == 'other': asset['role'] = layer.get('role','other')
    assets.sort(key=lambda a:a['modified'], reverse=True)
    if truncated:
        notices[f'project:{pid}:asset-limit'] = '这个项目图片超过5000张，初版先显示前5000张。建议把旧资料移到单独归档项目。'
    result = {'at': time.time(), 'assets':assets, 'notices':notices, 'referenceFolders':reference_folders}
    with CACHE_LOCK: CACHE[pid] = result
    return result


# 生成记录跟随任务和版本。不能用当前段落的草稿、定稿或同名图片替代当时的输入。
def clip_record(pid, jid, clip=''):
    with STORE.lock:
        job = STORE.data['jobs'].get(jid)
        if job and (job.get('project') != pid or job.get('kind') != 'video'):
            raise ValueError('这条生成记录不属于当前项目。')
        job = copy.deepcopy(job or {})
    if clip:
        video = asset_for(pid, clip)
        if video.get('jobId') != jid or video.get('mediaType') != 'video':
            raise ValueError('视频版本已变化，请重新打开。')
        path = Path(video['path'])
        # 早期项目只有成片旁边的一份记录；只读本项目和本片对应的文件。
        if not job or not (job.get('submittedPrompt') and 'referenceMedia' in job):
            side = path.parent / '生成记录.json'
            if not side.is_symlink() and inside(side, STORE.project(pid)['path']):
                old = read_json(side, {}) or {}
                if isinstance(old, dict) and old.get('file') == path.name:
                    for k in ('submittedPrompt','prompt','referenceMedia','model','duration','title','aspectRatio','resolution'):
                        if k in old and not job.get(k): job[k] = old[k]
    if not job:
        raise ValueError('这条视频没有保存生成记录。')
    return job

def clip_refs(pid, job):
    media = job.get('referenceMedia') or []
    paths = job.get('refs') or []
    ids = job.get('refIds') or [job[k] for k in ('referenceId','firstFrameId','lastFrameId') if job.get(k)]
    if not paths:
        paths = [job[k] for k in ('reference','firstFrame','lastFrame') if job.get(k)]
    current = {x['id']:x for x in catalog(pid)['assets']} if media or paths or ids else {}
    for i in range(max(len(media),len(paths),len(ids))):
        item = media[i] if i<len(media) and isinstance(media[i],dict) else {}
        path = paths[i] if i<len(paths) and isinstance(paths[i],str) else ''
        aid = item.get('id') or (ids[i] if i<len(ids) else '') or (key(path) if path else '')
        found = current.get(aid) or {}
        name = item.get('name') or Path(path).name or found.get('name') or '参考素材'
        kind = item.get('kind') or found.get('mediaType') or 'image'
        src = path or found.get('path')
        yield dict(name=name, kind=kind, label=item.get('label',''),role=item.get('role',''),
                   src=src, listed=bool(src and found.get('path')==src), sha=item.get('sha256'))

def clip_media(pid, job, index):
    import reference_media
    item = next((r for n,r in enumerate(clip_refs(pid,job)) if n==index),None)
    if not item or not item['src']:
        raise ValueError('原资产未找到。')
    f = Path(item['src'])
    ext = {'image':IMAGE_EXT,'video':VIDEO_EXT,'audio':AUDIO_EXT}.get(item['kind'],set())
    if not f.is_absolute() or f.suffix.lower() not in ext or f.is_symlink() or not f.is_file():
        raise ValueError('原资产未找到。')
    try:
        changed = f.stat().st_mtime >= dt.datetime.fromisoformat(job['created']).timestamp()
    except (KeyError,ValueError,TypeError):
        changed = False
    # 已移出当前资产列表或后来改动过的素材，须与提交时的完整指纹相同。
    if changed or not item['listed']:
        sha = item['sha']
        if not sha or reference_media.fingerprint(f)!=sha:
            raise ValueError('原资产已变化，保留原始引用信息。')
    return f

def asset_for(pid, aid):
    for a in catalog(pid)['assets']:
        if a['id'] == aid: return a
    for a in catalog(pid, True)['assets']:
        if a['id'] == aid: return a
    raise ValueError('素材不在当前项目或常用素材库中，可能已经移动或解除关联。')

def invalidate(pid):
    with CACHE_LOCK: CACHE.pop(pid, None)

def resolve_media_url(raw):
    raw=str(raw or '')
    if not raw or len(raw)>4096: raise ValueError('没有找到需要定位的本地素材。')
    parsed=urllib.parse.urlparse(raw)
    if parsed.scheme and (parsed.scheme not in ('http','https') or parsed.hostname not in ('127.0.0.1','localhost')):
        raise ValueError('只能定位工作台中的本地素材。')
    query={key:values[-1] for key,values in urllib.parse.parse_qs(parsed.query).items() if values}
    if parsed.path=='/media':
        target=Path(asset_for(query.get('project',''),query.get('asset',''))['path'])
    else:
        raise ValueError('这个画面没有可定位的本地素材。')
    if not target.is_file(): raise ValueError('素材文件已经移动或不存在。')
    return target

def shown(path):
    """「在访达中显示」：指给用户看成果文件夹里的那个文件，和软件里的是同一份。"""
    try:
        import results
        return results.visible(path, False)
    except Exception: return path

def reveal_media(body):
    target=shown(resolve_media_url(body.get('url')))
    system.reveal(target)
    return {'ok':True}


def reference_id(aid):
    # Reference copies in exported packs still belong to the exact approved original.
    seen=set()
    while aid and aid not in seen:
        seen.add(aid)
        meta=STORE.data['assets'].get(aid,{})
        job=STORE.data['jobs'].get(meta.get('jobId'),{})
        if job.get('kind')!='extract' or not job.get('approvedReference') or key(job['approvedReference'])!=aid: break
        aid=job.get('referenceId') or aid
    return aid


class Jobs:
    def update(self, jid, **values):
        with STORE.lock:
            job = STORE.data['jobs'][jid]
            if (job.get('kind') == 'video' and values.get('status') == 'completed'
                    and values.get('videos') and not job.get('videos')):
                STORE.note_arrival(job['project'], 'video')
            job.update(values,updated=now()); STORE.save()
    def log(self, jid, message):
        with STORE.lock:
            job = STORE.data['jobs'][jid]
            job.setdefault('log',[]).append({'time':now(),'text':message[:5000]}); job['log']=job['log'][-80:]
            STORE.save()
    def approve_only(self, body):
        if body.get('confirm') is not True: raise ValueError('请先确认把这张分镜图定稿。')
        pid=body['project']; source=asset_for(pid,body['asset'])
        if source.get('mediaType')=='video': return MOTION.approve(body)
        refs=[asset_for(pid,aid)['path'] for aid in body.get('refs',[])[:8]]
        with STORE.lock:
            meta=STORE.data['assets'].setdefault(source['id'],{})
            scene=STORE.data['scenes'].get(source.get('sceneId'))
            if not scene:
                number=max([s['number'] for s in STORE.data['scenes'].values() if s['project']==pid] or [0])+1
                scene={'id':uid(),'project':pid,'number':number,'title':safe_name(Path(source['filename']).stem),'threadId':None}
                STORE.data['scenes'][scene['id']]=scene
            meta.update(approved=True,approvedAt=meta.get('approvedAt') or now(),role='reference',sceneId=scene['id'],version=source.get('version') or 1)
            if refs: meta['approvedRefs']=refs
            STORE.save()
        invalidate(pid)
        return {'ok':True,'sceneId':scene['id']}
    def unapprove(self, body):
        pid=body['project']; source=asset_for(pid,body['asset'])
        with STORE.lock:
            meta=STORE.data['assets'].setdefault(source['id'],{})
            meta['approved']=False
            meta.pop('approvedAt',None)
            STORE.save()
        invalidate(pid)
        return {'ok':True}
    def delete_record(self, body):
        if body.get('confirm') is not True: raise ValueError('请先确认删除这条任务记录。')
        with STORE.lock:
            job=STORE.data['jobs'].get(body.get('job'))
            if not job or job['project']!=body.get('project'): raise ValueError('没有找到当前项目的这条记录。')
            if job['status'] in ACTIVE: raise ValueError('任务仍在执行，请先停止任务再删除记录。')
            # Hide only the list entry; preserve version numbering, provenance and exports.
            if not job.get('deletedAt'):
                job['deletedAt']=now()
                STORE.save()
        return {'ok':True,'job':job['id']}


JOBS=Jobs()
MOTION=SeedanceWorkflow(sys.modules[__name__])
from studio_link import StudioLink
from prompt_writer import PromptWriter, WRITE_FOR
LINK=StudioLink(sys.modules[__name__])
WRITER=PromptWriter(sys.modules[__name__])

def bootstrap(refresh=False):
    settings=STORE.data['settings']; skill=Path(settings['skill']).expanduser()
    projects=STORE.projects(force=refresh)
    return {'projects':projects,'projectActivity':STORE.activity(),'projectSync':STORE.project_sync,'defaultProject':key(PROJECT),'settings':settings,'connection':MOTION.connection(),
            'skill':{'exists':skill.is_file(),'path':str(skill),'modified':skill.stat().st_mtime if skill.is_file() else None},
            'roles':ROLE_NAMES,'videoEnabled':True,'seedance':MOTION.info(),'libtvModels':LIBTV_MODELS,'online':MOTION.online.rows(),'writeFor':WRITE_FOR}

def export_project(pid):
    project=STORE.project(pid); root=Path(project['path']); stamp=dt.datetime.now().strftime('%Y%m%d-%H%M%S')
    out=root/'output'/'分镜工作台导出'
    try:
        import results
        mine=LINK.owner(pid); out=results.ready(mine)/results.STEPS['video']/'定稿打包'      # 打包也放进成果文件夹
    except Exception: pass
    out.mkdir(parents=True,exist_ok=True)
    target=out/(safe_name(project['name'])+'-定稿打包-'+stamp+'-'+uid()[:4]+'.zip')
    approved=[a for a in catalog(pid,True)['assets'] if a['approved']]
    jobs=[j for j in STORE.data['jobs'].values() if j['project']==pid and j['kind']=='extract' and j['status'] in ('completed','needs_input')]
    if not approved and not jobs: raise ValueError('这个项目还没有定稿的视频或图片。')
    def order(row):
        job=STORE.data['jobs'].get(row.get('jobId')) or {}
        name=job.get('title') or row.get('filename') or ''
        number=re.search(r'第\s*(\d+)\s*段', name)
        return (int(number[1]) if number else 999999, name, row.get('version') or 0)
    approved.sort(key=order)
    used=set()
    with zipfile.ZipFile(target,'x',zipfile.ZIP_DEFLATED,allowZip64=True) as archive:
        for job in jobs:
            folder=Path(job['out'])
            if not inside(folder,root): continue
            for p in folder.rglob('*'):
                if p.is_file() and not p.is_symlink() and inside(p,root):
                    arc=str(p.relative_to(root)); archive.write(p,arc); used.add(str(p))
        for index,a in enumerate(approved,1):
            if a['path'] in used: continue
            stem='%03d-%s-'%(index,a['id'][:6])
            video=a.get('mediaType')=='video'
            archive.write(a['path'],('定稿视频/' if video else '定稿分镜图/')+stem+safe_name(a['filename']))
            j=STORE.data['jobs'].get(a.get('jobId')) or {}
            if video and j.get('project')==pid and j.get('submittedPrompt'):
                summary=[j.get('title',''),str(j.get('provider') or '')+' · '+str(j.get('model') or ''),'']
                for m in j.get('referenceMedia') or []:
                    summary.append((m.get('label') or '')+' '+(m.get('name') or '')+(' · %g秒'%m['duration'] if m.get('duration') else ''))
                summary.extend(['','实际提交稿',j['submittedPrompt']])
                summary.extend(['','平台任务号　'+str(j.get('taskId') or j.get('id') or a.get('jobId') or ''),'本次参考顺序'])
                for seq,media in enumerate(j.get('referenceMedia') or [],1):
                    summary.append('%s　%s　%s　%s' % (seq,media.get('label',''),media.get('name',''),media.get('id','')))
                archive.writestr('提交记录/'+stem+'实际提交稿.txt','\n'.join(summary))
        archive.writestr('定稿清单.json',json.dumps({'project':project['name'],'created':now(),
            'references':[{'file':a['relative'],'name':a['name'],'sceneId':a['sceneId'],'version':a['version']} for a in approved],
            'jobs':[{'sceneId':j['sceneId'],'version':j['version'],'folder':str(Path(j['out']).relative_to(root)) if inside(Path(j['out']),root) else '','pending':j.get('pending',[])} for j in jobs]},ensure_ascii=False,indent=2))
    return {'path':str(target)}


PAGES=('intake.css','intake.js','gallery.js','gallery.css','style.css','store.js','writer-plan.js','core.js','channel.js','parts.js','desk.js','media-context.js','bridge.js')
class Server(ThreadingHTTPServer): allow_reuse_address=not system.WIN; request_queue_size=64   # 「全部自动生成」会同时来很多个，默认只排 5 个，多了会被直接断开
class Handler(BaseHTTPRequestHandler):
    server_version='SeedanceStudio/1.0'
    def log_message(self,*args): pass
    def valid_host(self):
        return self.headers.get('Host') in (f'127.0.0.1:{self.server.server_port}',f'localhost:{self.server.server_port}')
    def send_bytes(self,data,kind='application/json',status=200,filename=None):
        self.send_response(status); self.send_header('Content-Type',kind); self.send_header('Content-Length',str(len(data)))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','same-origin'); self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; frame-src 'none'; frame-ancestors "+(SHELL or "'none'"))
        if filename: self.send_header('Content-Disposition',"attachment; filename*=UTF-8''"+urllib.parse.quote(filename))
        self.end_headers()
        try: self.wfile.write(data)
        except (BrokenPipeError,ConnectionResetError): pass
    def json(self,value,status=200): self.send_bytes(json.dumps(value,ensure_ascii=False).encode(),'application/json; charset=utf-8',status)
    def file(self,p,thumb=False,download=False):
        p=Path(p)
        if thumb and not download and p.suffix.lower() in VIDEO_EXT:
            try:
                return self.send_bytes(video_thumbnail(p).read_bytes(),'image/jpeg')
            except (OSError,subprocess.SubprocessError):
                # Never send an MP4 to an image preview if a local clip cannot be decoded.
                return self.send_bytes(b'<svg xmlns="http://www.w3.org/2000/svg" width="680" height="510"><rect width="680" height="510" fill="#272922"/><path d="M300 205v100l85-50z" fill="#eee5d4"/></svg>','image/svg+xml')
        if p.suffix.lower() in VIDEO_EXT | AUDIO_EXT: return self.video_file(p, download)
        if thumb and p.suffix.lower() in IMAGE_EXT:
            try:
                from PIL import Image, ImageOps
                cache=DATA/'thumbnails'; cache.mkdir(exist_ok=True)
                cp=cache/(key(str(p)+str(p.stat().st_mtime_ns))+'.webp')
                if not cp.exists():
                    with Image.open(p) as im:
                        im=ImageOps.exif_transpose(im); im.thumbnail((680,680))
                        b=io.BytesIO(); im.save(b,'WEBP',quality=80); cp.write_bytes(b.getvalue())
                return self.send_bytes(cp.read_bytes(),'image/webp')
            except Exception: pass
        if system.SPEAK and p.suffix in ('.html','.js','.css') and p.parent==PROGRAM/'web': return self.send_bytes(system.page(p.read_text('utf-8')),mimetypes.guess_type(p.name)[0])
        self.send_bytes(p.read_bytes(),mimetypes.guess_type(p.name)[0] or 'application/octet-stream',filename=p.name if download else None)
    def video_file(self, p, download=False):
        # Stream files and support seeking in WebKit without loading a whole MP4 into memory.
        with p.open('rb') as stream:
            size=os.fstat(stream.fileno()).st_size; start=0; end=size-1; partial=False
            requested=self.headers.get('Range')
            if requested:
                match=re.fullmatch(r'bytes=(\d*)-(\d*)',requested)
                valid=bool(match and any(match.groups()) and size)
                if valid:
                    left,right=match.groups()
                    if left:
                        start=int(left); end=min(int(right),size-1) if right else size-1
                    else:
                        start=max(0,size-int(right)); end=size-1
                    valid=0<=start<=end<size
                if not valid:
                    self.send_response(416); self.send_header('Content-Range',f'bytes */{size}')
                    self.send_header('Content-Length','0'); self.end_headers(); return
                partial=True
            self.send_response(206 if partial else 200)
            self.send_header('Content-Type',mimetypes.guess_type(p.name)[0] or 'video/mp4')
            self.send_header('Accept-Ranges','bytes'); self.send_header('Content-Length',str(max(0,end-start+1)))
            self.send_header('Cache-Control','no-store'); self.send_header('X-Content-Type-Options','nosniff')
            if partial: self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
            if download: self.send_header('Content-Disposition',"attachment; filename*=UTF-8''"+urllib.parse.quote(p.name))
            self.end_headers(); stream.seek(start); remaining=end-start+1
            try:
                while remaining>0:
                    data=stream.read(min(1024*1024,remaining))
                    if not data: break
                    self.wfile.write(data); remaining-=len(data)
            except (BrokenPipeError,ConnectionResetError): pass
    def do_GET(self):
        if not self.valid_host(): return self.json({'error':'仅允许本机访问。'},403)
        u=urllib.parse.urlparse(self.path); q={k:v[0] for k,v in urllib.parse.parse_qs(u.query).items()}
        try:
            if u.path=='/api/media/info':
                target=resolve_media_url(q.get('url'))
                return self.json({'path':str(target),'name':target.name,'mediaType':'video' if target.suffix.lower() in VIDEO_EXT else 'audio' if target.suffix.lower() in AUDIO_EXT else 'image'})
            if u.path=='/media/download': return self.file(resolve_media_url(q.get('url')),download=True)
            if u.path=='/media/original': return self.file(resolve_media_url(q.get('url')))
            if u.path=='/api/local': return self.json({'csrf':self.server.csrf,'values':local_values()})
            if u.path=='/api/bootstrap': return self.json(dict(bootstrap(refresh=q.get('refresh')=='1'),csrf=self.server.csrf))
            if u.path=='/api/library':
                pid=q['project']; result=catalog(pid,q.get('refresh')=='1')
                with STORE.lock:
                    dismissed = set(STORE.data.get('dismissedLibraryNotices', []))
                notices = [{'id': key, 'text': text} for key, text in result['notices'].items() if key not in dismissed]
                return self.json({'assets':result['assets'],'readiness':LINK.readiness(pid),'projectActivity':STORE.activity(),'notices':notices,'notes':[n['text'] for n in notices],'referenceFolders':result['referenceFolders'],
                                  'scenes':[s for s in STORE.data['scenes'].values() if s['project']==pid]})
            if u.path=='/api/status':
                pid=q.get('project')
                with STORE.lock:
                    jobs=copy.deepcopy([j for j in STORE.data['jobs'].values() if j['project']==pid and not j.get('deletedAt')])
                return self.json({'jobs':jobs[-150:],'projectActivity':STORE.activity(),'connection':MOTION.connection()})
            if u.path in ('/api/clip-record','/clip-medium'):
                pid, jid = q['project'], q['job']
                job = clip_record(pid,jid,q.get('clip',''))
                if u.path == '/clip-medium':
                    f = clip_media(pid,job,int(q['index']))
                    return self.file(f,q.get('thumb')=='1')
                fields = ('title','version','model','actualModel','provider','duration','resolution',
                          'aspectRatio','generateAudio','remoteTaskId','spent','submittedPrompt','prompt','error')
                result = {k:job.get(k) for k in fields}
                result['canvasName'] = (job.get('canvas') or {}).get('name')
                result['media'] = [{k:r[k] for k in ('label','name','kind','role')} for r in clip_refs(pid,job)]
                result['recorded'] = any(k in job for k in ('referenceMedia','refs','refIds','videoMode'))
                return self.json(result)
            if u.path=='/api/job':
                with STORE.lock:
                    job=STORE.data['jobs'].get(q.get('job'))
                    if not job or job['project']!=q.get('project'): raise ValueError('没有找到这个项目的视频任务记录。')
                    return self.json(copy.deepcopy(job))
            if u.path=='/media':
                a=asset_for(q['project'],q['asset']); return self.file(a['path'],q.get('thumb')=='1')
            if u.path=='/download':
                if q.get('asset'):
                    return self.file(asset_for(q['project'],q['asset'])['path'],download=True)
                root=Path(STORE.project(q['project'])['path']); p=(root/q['path']).resolve()
                if not inside(p,root) or p.suffix.lower() not in IMAGE_EXT|VIDEO_EXT|AUDIO_EXT|{'.zip','.json','.txt','.md'} or p.is_symlink(): raise ValueError('无法下载这个文件。')
                return self.file(p,download=True)
            if re.fullmatch(r'/logo/[a-z]+\.png',u.path): return self.file(PROGRAM.parent/'web'/u.path[1:])      # 各平台的标志，和设置里是同一份
            if u.path in ('/icons.js','/base.css','/material.css'): return self.file(PROGRAM.parent/'web/asset'/{'/base.css':'style.css'}.get(u.path,u.path[1:]))   # 图标和界面底子和资产页共用一份
            m=re.fullmatch(r'/board/([0-9a-f]{64})(/small)?',u.path)
            if m:
                import core, script
                f=script.board(m[1])
                return self.file(core.thumb(f,720) if m[2] else f)
            if re.fullmatch(r'/mates/[a-z-]+\.webp',u.path): return self.file(PROGRAM.parent/'web/asset'/u.path[1:])   # 空状态图标
            if u.path in ('/keys.js','/moves.js','/menu.js','/same.css'): return self.file(PROGRAM.parent/'web/shell'/u.path[1:])
            if u.path in ('/','/index.html'): return self.file(PROGRAM/'web/index.html')
            if u.path[1:] in PAGES: return self.file(PROGRAM/'web'/u.path[1:])
            self.json({'error':'页面不存在。'},404)
        except Exception as exc: self.json({'error':plain(exc)},400)
    def do_POST(self):
        origin=self.headers.get('Origin')
        if not self.valid_host() or self.headers.get('X-Workbench-Token')!=self.server.csrf or (origin and origin not in (f'http://127.0.0.1:{self.server.server_port}',f'http://localhost:{self.server.server_port}')):
            return self.json({'error':'请求来源无效，请从本机工作台重新操作。'},403)
        try:
            length=int(self.headers.get('Content-Length','0'))
            if length>80*1024*1024: raise ValueError('单张素材请小于60MB。')
            body=json.loads(self.rfile.read(length) or b'{}'); route=urllib.parse.urlparse(self.path).path
            if route.startswith('/api/intake/'):
                import intake
                return self.json(intake.dispatch(sys.modules[__name__],route.rsplit('/',1)[-1],body))
            if route.startswith('/api/writer/'): return self.json(WRITER.api(route.split('/')[-1], body))
            if route=='/api/local': local_values(body.get('values') or {}); return self.json({'ok':True})
            if route=='/api/connect': return self.json(MOTION.connection())
            if route.startswith('/api/libtv/'): return self.json(MOTION.libtv.api(route[11:],body))
            if route.startswith('/api/online/'): return self.json(MOTION.online.api(route[12:],body))
            if route=='/api/seedance/prepare': return self.json(MOTION.prepare(body))
            if route=='/api/seedance/submit': return self.json(MOTION.submit(body))
            if route=='/api/seedance/resume': return self.json(MOTION.resume(body))
            if route=='/api/seedance/settings': return self.json(MOTION.settings(body))
            if route=='/api/seedance/project': return self.json(MOTION.new_project(body))
            if route=='/api/seedance/rename': return self.json(STORE.rename(body['project'],body['name']))
            if route=='/api/project/seen': return self.json(STORE.mark_seen(body['project'],body['revision']))
            if route=='/api/reference-folders/add': return self.json(REFERENCES.add(body))
            if route=='/api/library/dismiss':
                pid = STORE.project(body['project'])['id']
                with STORE.lock:
                    known = {f'project:{pid}:asset-limit', 'shared:asset-limit'}
                    for fid in STORE.data.get('referenceFolders', {}):
                        known.update((f'folder:{fid}:unavailable', f'folder:{fid}:unreadable'))
                    ids = set(body['ids']).intersection(known)
                    old = set(STORE.data.get('dismissedLibraryNotices', []))
                    if ids - old:
                        STORE.data['dismissedLibraryNotices'] = sorted(old | ids)
                        STORE.save()
                return self.json({'ok':True})
            if route=='/api/reference-folders/unlink': return self.json(REFERENCES.unlink(body))
            if route=='/api/reference-folders/resolve':
                result = REFERENCES.resolve(body['project'], str(body.get('prompt', ''))[:20000])
                return self.json({'assetIds':result['assetIds'], 'issues':result['issues'], 'folders':result['folders']})
            if route=='/api/settings':
                with STORE.lock:
                    for field in ('skill','connection','codex'):
                        if field in body:
                            if field=='connection' and body[field] not in ('auto','desktop','standalone'): raise ValueError('连接方式无效。')
                            STORE.data['settings'][field]=body[field]
                    STORE.save()
                return self.json(bootstrap())
            if route=='/api/asset/approve': return self.json(JOBS.approve_only(body))
            if route=='/api/asset/unapprove': return self.json(JOBS.unapprove(body))
            if route=='/api/media/reveal': return self.json(reveal_media(body))
            if route=='/api/media/copy' and system.WIN: system.tools().copy(resolve_media_url(body.get('url'))); return self.json({'ok':True})
            if route.startswith('/api/gallery/'):
                import video_gallery
                return self.json(video_gallery.handle(sys.modules[__name__], route.rsplit('/', 1)[-1], body))
            if route=='/api/job/delete': return self.json(JOBS.delete_record(body))
            if route=='/api/asset':
                a=asset_for(body['project'],body['asset'])
                with STORE.lock:
                    meta=STORE.data['assets'].setdefault(a['id'],{})
                    for field in ('name','role','sourceKind','category'):
                        if field in body: meta[field]=str(body[field])[:200]
                    STORE.save()
                invalidate(body['project']); return self.json({'ok':True})
            if route=='/api/import':
                project=STORE.project(body['project']); folder=Path(project['path'])/'原始素材'/'工作台导入'
                source=None
                if 'path' in body:
                    # Only an explicit picker, paste or drop supplies a local path.
                    value=str(body['path']).strip()
                    if value.startswith('file:'):
                        parsed=urllib.parse.urlparse(value)
                        if parsed.netloc not in ('','localhost') or parsed.query or parsed.fragment:
                            raise ValueError('请选择本机素材文件。')
                        value=system.fromurl(urllib.parse.unquote(parsed.path))
                    if not system.full(value) or '\x00' in value:
                        raise ValueError('请粘贴完整的本机素材路径。')
                    source=Path(value).expanduser()
                    ext=source.suffix.lower()
                    if ext not in IMAGE_EXT|VIDEO_EXT|AUDIO_EXT:
                        raise ValueError('请选择图片、视频或MP3、WAV音频。')
                    try:
                        if not source.is_file(): raise ValueError('素材路径已失效，请重新选择。')
                        maximum=MAX_VIDEO_IMPORT_BYTES if ext in VIDEO_EXT else MAX_IMPORT_BYTES
                        if source.stat().st_size>maximum:
                            raise ValueError('视频素材请小于8GB。' if ext in VIDEO_EXT else '单张素材请小于60MB。')
                    except PermissionError:
                        raise ValueError('无法读取这个素材路径，请从访达重新选择。')
                    name=safe_name(source.name)
                else:
                    name=safe_name(body['name'])
                    data=base64.b64decode(body['data'],validate=True)
                ext=Path(name).suffix.lower()
                if ext not in IMAGE_EXT|VIDEO_EXT|AUDIO_EXT: raise ValueError('请选择图片、视频或MP3、WAV音频。')
                if source is None and not data: raise ValueError('素材为空，请重新选择。')
                if source is None and len(data)>MAX_IMPORT_BYTES: raise ValueError('网页直接导入的单个素材请小于60MB。')
                folder.mkdir(parents=True,exist_ok=True)
                dest=folder/name
                if dest.exists(): dest=folder/(Path(name).stem+'-'+uid()[:6]+ext)
                if source is not None:
                    with source.open('rb') as src, dest.open('xb') as dst: shutil.copyfileobj(src,dst,1024*1024)
                else:
                    with dest.open('xb') as f: f.write(data)
                with STORE.lock:
                    STORE.data['assets'][key(dest)]={'role':'source','sourceKind':body.get('sourceKind','user'),'name':dest.name,
                                                   'mediaType':'video' if ext in VIDEO_EXT else 'audio' if ext in AUDIO_EXT else 'image',
                                                   **({'videoKind':'other'} if ext in VIDEO_EXT else {})}
                    STORE.note_arrival(project['id'], 'asset')
                    STORE.save()
                invalidate(project['id']); return self.json({'asset':key(dest), 'projectActivity':STORE.activity()})
            if route=='/api/open':
                project=STORE.project(body['project']); target=Path(project['path'])
                if body.get('asset'):
                    target=shown(asset_for(project['id'],body['asset'])['path']); system.reveal(target)
                else: system.launch(target)
                return self.json({'ok':True})
            if route=='/api/export':
                made=export_project(body['project']); system.reveal(made['path'])     # 直接在访达里指给用户看，不用「下载」权限
                return self.json(made)
            raise ValueError('操作不存在。')
        except Exception as exc: self.json({'error':system.speak(plain(exc))},400)

def main():
    parser=argparse.ArgumentParser(); parser.add_argument('--port',type=int,default=8788); parser.add_argument('--open',action='store_true'); parser.add_argument('--parent',type=int)
    args=parser.parse_args()
    for port in range(args.port,args.port+20):
        try: httpd=Server(('127.0.0.1',port),Handler); break
        except OSError:
            if port==args.port+19: raise
    httpd.csrf=secrets.token_urlsafe(32); httpd.daemon_threads=True
    url=f'http://127.0.0.1:{httpd.server_port}'
    write_json(DATA/'runtime.json',{'url':url,'pid':os.getpid()}); MOTION.recover()
    print('子牧视频工作台：'+url,flush=True)
    if args.parent: threading.Thread(target=system.watch,args=(args.parent,lambda: os._exit(0)),daemon=True).start()      # 主后台意外没了，这里也退，不然重开时占着存档进不来
    if args.open: webbrowser.open(url)
    try: httpd.serve_forever()
    except KeyboardInterrupt: pass
    finally: httpd.server_close()

if __name__=='__main__': main()
