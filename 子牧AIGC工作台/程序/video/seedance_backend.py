"""Seedance adapter for the existing local workbench; no Codex task dispatch."""
import base64
import libtv_backend
import copy
import importlib.util
import json
import mimetypes
import os
from pathlib import Path
import re
import threading
import time
import urllib.parse
import urllib.request
import uuid
from datetime import datetime
import reference_media
import studio_link
from libtv_backend import LibTV
from online_make import Online, READY

CLIENT_PATH = Path(__file__).with_name('seedance.py')
spec = importlib.util.spec_from_file_location('local_seedance_client', CLIENT_PATH)
client = importlib.util.module_from_spec(spec)
spec.loader.exec_module(client)
OFFICIAL = 'https://ark.cn-beijing.volces.com/api/v3'


def recent(job, hours=12):
    """隔了很久才重开的，不替用户自动花积分。"""
    try: return (datetime.now().astimezone()-datetime.fromisoformat(job['created'])).total_seconds() < hours*3600
    except (KeyError, ValueError, TypeError): return False


class SeedanceWorkflow:
    def __init__(self, app):
        self.a = app
        self.prepared = {}
        self.lock = threading.RLock()
        self.running = set()
        self.slots = threading.Semaphore(2)
        self.libtv = LibTV(self)
        self.libtv_slots = threading.Semaphore(2)
        self.online = Online(self)

    def config(self):
        config = client.read_json(client.CONFIG) if client.CONFIG.is_file() else {'base_url': OFFICIAL}
        if config.get('base_url') != OFFICIAL:
            raise ValueError('当前工作台只使用已确认的国内火山方舟地址。请先确认配置来源。')
        if not (client.ROOT / 'api_key').is_file():
            raise ValueError('尚未保存API密钥，请在设置中填写。')
        return config

    def info(self):
        config = client.read_json(client.CONFIG) if client.CONFIG.is_file() else {'base_url': OFFICIAL}
        saved = bool((client.ROOT / 'api_key').is_file() and config.get('video_model'))
        return {'configured': saved, 'verified': bool(config.get('credentials_verified')),
                'model': config.get('video_model', ''), 'baseUrl': config.get('base_url', ''),
                'provider': '火山方舟·Seedance', 'keySaved': (client.ROOT / 'api_key').is_file(),
                'lastModel': self.a.STORE.data.get('lastSeedanceModel'), 'storage': reference_media.info(),
                'styleProfiles': self.style_profiles()}

    def style_profiles(self):
        data = client.read_json(self.a.PROGRAM / 'style_profiles.json')
        return data.get('profiles', [])

    def connection(self):
        info = self.info()
        return dict(connected=info['configured'], mode='seedance', verified=info['verified'], error='')

    def settings(self, body):
        model = str(body.get('model', '')).strip()
        if not re.fullmatch(r'[A-Za-z0-9_.-]{1,150}', model):
            raise ValueError('请填写准确的模型或ep接入点编号。')
        if isinstance(body.get('storage'), dict):
            reference_media.save_settings(body['storage'])
        config = client.read_json(client.CONFIG) if client.CONFIG.is_file() else {'base_url': OFFICIAL}
        config.update(video_model=model, base_url=OFFICIAL, credentials_verified=False, model_verified=False)
        replacement = str(body.get('newKey', '')).strip()
        if replacement:
            if not replacement.isascii() or any(c.isspace() for c in replacement) or len(replacement) > 512:
                raise ValueError('密钥中不能包含中文标点、空格或换行。')
            client.ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
            temporary = client.ROOT / ('.new-key-' + uuid.uuid4().hex)
            fd = os.open(str(temporary), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, 'w', encoding='utf-8') as stream:
                stream.write(replacement + '\n')
            os.replace(temporary, client.ROOT / 'api_key')
        client.save_json(client.CONFIG, config)
        return self.info()

    def approve(self, body):
        a = self.a
        if body.get('confirm') is not True: raise ValueError('请先确认把这个视频定稿。')
        asset = a.asset_for(body['project'],body['asset'])
        if asset.get('mediaType') != 'video': raise ValueError('请选择一个生成好的视频。')
        with a.STORE.lock:
            meta = a.STORE.data['assets'].setdefault(asset['id'],{})
            meta.update(approved=True,approvedAt=a.now(),role='video',mediaType='video'); a.STORE.save()
        a.invalidate(body['project']); return {'ok':True}

    def new_project(self, body):
        a = self.a
        name = a.safe_name(body.get('name', ''))
        if name == '未命名':
            raise ValueError('先填写项目名称。')
        root = a.HERE / '项目' / name
        root.mkdir(parents=True, exist_ok=True)
        pid = a.key(root)
        with a.STORE.lock:
            projects = a.STORE.data['projects']
            existing = projects.get(pid, {})
            projects[pid] = {**existing, 'id':pid, 'name':name, 'path':str(root), 'localVideo':True,
                             'createdAt':existing.get('createdAt') or time.time_ns() // 1_000_000}
            a.STORE.save()
            a.STORE.projects_at = 0
        return {'id': pid}

    def prepare(self, body):
        a = self.a
        provider = body.get('provider','seedance')
        if provider not in ('seedance','libtv',*READY):
            raise ValueError('请选择生成渠道。')
        via_cli = provider != 'seedance'   # LibTV 和其他在线画布：参数由平台说了算
        config = {'video_model':body.get('libtvModel'), 'base_url':'https://www.liblib.tv' if provider == 'libtv' else provider} if via_cli else self.config()
        body = copy.deepcopy(body)
        pid = body['project']
        project = a.STORE.project(pid)
        prompt = str(body.get('prompt', '')).strip()
        if not prompt or len(prompt) > 20000:
            raise ValueError('请填写提示词，长度不超过20000字。')
        style_id = str(body.get('styleProfile') or 'none')
        profiles = {item['id']: item for item in self.style_profiles()}
        if style_id not in ('none', 'custom') and style_id not in profiles:
            raise ValueError('这个风格预设已变化，请重新选择。')
        style_text = '' if style_id == 'none' else str(body.get('styleText', profiles.get(style_id, {}).get('prompt', ''))).strip()
        if style_id != 'none' and (not style_text or len(style_text) > 4000):
            raise ValueError('请填写1至4000字的风格说明，或选择「原提示词」。')
        style_name = '原提示词' if style_id == 'none' else profiles.get(style_id, {}).get('name', '自定义风格')
        body.update(styleProfile=style_id, styleText=style_text, styleName=style_name)
        resolved = a.REFERENCES.resolve(pid, prompt) if '@' in prompt else None
        if resolved and resolved['issues']:
            raise ValueError('\n'.join(resolved['issues']))
        excluded = body.get('referenceExclusions') or []
        if not isinstance(excluded, list) or not all(isinstance(x, str) for x in excluded) or len(excluded) > 10000:
            raise ValueError('已移除的素材列表无效，请新建一条视频再试。')
        if resolved:
            if any(m['target']['kind']=='asset' and m['target']['id'] in excluded for m in resolved['mentions']):
                raise ValueError('提示词中有@引用的文件已被手动移除，请删掉该@引用，或重新选择这份素材。')
            resolved['assetIds'] = [aid for aid in resolved['assetIds'] if aid not in excluded]
        if resolved and resolved['assetIds']:
            if body.get('videoMode') in ('single', 'keyframes'):
                raise ValueError('@素材匹配用于全能参考，请先切换到「全能参考」。')
            body['videoMode'] = 'reference'
            supplied = body.get('refs') or []
            if not isinstance(supplied, list) or not all(isinstance(x, str) for x in supplied):
                raise ValueError('参考素材列表无效。')
            body['refs'] = list(dict.fromkeys(supplied + resolved['assetIds']))
            body['matchedIds'] = resolved['assetIds']
        mode = body.get('videoMode', 'text')
        if mode not in ('text', 'single', 'keyframes', 'reference'):
            raise ValueError('请选择文生视频、图生视频、首尾帧或全能参考。')
        duration = body.get('duration', 5)
        if isinstance(duration, bool) or not isinstance(duration, (int, float)) or int(duration) != duration or not ((1 <= duration <= 60) if via_cli else (4 <= duration <= 30)):
            raise ValueError('请按模型支持的范围填写整数秒数。' if via_cli else '视频时长需要为4至30秒的整数。')
        resolution = body.get('resolution', '720p')
        if not via_cli and resolution not in ('480p', '720p', '1080p'):
            raise ValueError('请选择480p、720p或1080p。')
        ratio = body.get('aspectRatio', '16:9')
        if not via_cli and ratio not in ('16:9', '9:16', '4:3', '1:1', 'adaptive'):
            raise ValueError('画面比例无效。')
        content = [{'type': 'text', 'text': prompt}]
        image_limit = 50 if via_cli else 30
        refs = body.get('refs') or []
        if not isinstance(refs, list) or not all(isinstance(x, str) for x in refs) or len(refs) > image_limit+20:
            raise ValueError('每次最多%d张图片、10段视频及10段音频。'%image_limit)
        refs = list(dict.fromkeys(refs))
        image_fields = []
        if mode == 'single':
            image_fields = [(body.get('referenceId'), 'first_frame')]
        elif mode == 'keyframes':
            image_fields = [(body.get('firstFrameId'), 'first_frame'), (body.get('lastFrameId'), 'last_frame')]
        elif mode == 'reference':
            if not refs:
                raise ValueError('全能参考模式需要至少一份图片、视频或音频素材。')
            image_fields = [(aid, None) for aid in refs]
        if refs and mode != 'reference':
            raise ValueError('当前附带了参考素材。请切换到全能参考，或移除素材后使用其他模式。')
        media = []
        total = 0
        counts = {'image': 0, 'video': 0, 'audio': 0}
        seconds = {'video': 0, 'audio': 0}
        labels = {'image': '图片', 'video': '视频', 'audio': '音频'}
        storage_stamp = None
        talkers = sum(bool(aid) and bool(a.asset_for(pid, aid).get('relay')) and a.asset_for(pid, aid)['mediaType'] == 'audio' for aid, _ in image_fields)
        for aid, role in image_fields:
            if not aid:
                raise ValueError('请先添加该模式需要的图片。')
            asset = a.asset_for(pid, aid)
            source = Path(asset['path'])
            kind = asset['mediaType']
            if kind == 'audio' and asset.get('relay'): source = studio_link.short(source, a.DATA / '提交音色' / pid / a.key(str((source,source.stat().st_mtime_ns,source.stat().st_size))), studio_link.share(talkers))
            mime = mimetypes.guess_type(source.name)[0] or ''
            if kind not in counts or (mode != 'reference' and kind != 'image'):
                raise ValueError('首帧和尾帧只能使用图片；音视频请放入全能参考。')
            counts[kind] += 1
            if counts[kind] > (image_limit if kind == 'image' else 10):
                raise ValueError('每次最多%d张图片、10段视频及10段音频。'%image_limit)
            size = source.stat().st_size
            limit = {'image': 60, 'video': 200, 'audio': 15}[kind]
            if not size or size >= limit * 1024 * 1024:
                raise ValueError('%s：单份%s素材需要小于%dMB。' % (asset['name'], labels[kind], limit))
            details = {}
            if kind == 'image':
                if source.suffix.lower() not in ('.png', '.jpg', '.jpeg', '.webp', '.gif'):
                    raise ValueError('参考图片请使用PNG、JPG、WebP或GIF；其他格式请先转换。')
            else:
                allowed = ('.mp4', '.mov') if kind == 'video' else ('.mp3', '.wav')
                if source.suffix.lower() not in allowed:
                    raise ValueError('视频参考使用MP4或MOV，音频参考使用MP3或WAV。')
                details = reference_media.metadata(source)
                duration_seconds = details['duration']
                if not 2 <= duration_seconds <= 30.05:
                    raise ValueError('%s：参考%s时长需要在2至30秒内。' % (asset['name'], labels[kind]))
                seconds[kind] += duration_seconds
                if seconds[kind] > 30.05:
                    raise ValueError('所有参考%s的总时长不能超过30秒。' % labels[kind])
                if kind == 'video':
                    if not details.get('width'):
                        raise ValueError('该文件没有可读取的视频画面。')
                    if not via_cli: storage_stamp = reference_media.stamp()
                else:
                    mime = 'audio/' + source.suffix.lower()[1:]
            if kind != 'video':
                total += 4 * ((size + 2) // 3)
            role = role or 'reference_' + kind
            field = kind + '_url'
            media.append({'id': aid, 'name': asset['name'], 'label': labels[kind] + str(counts[kind]),
                          'kind': kind, 'path': str(source), 'mime': mime, 'role': role, **details,
                          'source': asset.get('relative', source.name),
                          'sha256': reference_media.fingerprint(source)})
            content.append({'type': field, 'role': role, field: {'url': str(source)}})
        if not via_cli and total > 60 * 1024 * 1024:
            raise ValueError('图片和音频总大小过大，请减少素材或压缩文件后再提交。')
        if not via_cli and counts['audio'] and body.get('generateAudio') is not True:
            raise ValueError('已添加音频参考，请勾选右侧的「生成声音」后再提交。')
        # Seedance2.5 keyframe modes follow the first image aspect ratio.
        if not via_cli and mode in ('single', 'keyframes'):
            ratio = 'adaptive'
        previous = a.STORE.data['jobs'].get(body.get('continueJobId'))
        if body.get('continueJobId') and (not previous or previous['project'] != pid or previous.get('provider') not in ('seedance','libtv',*READY)):
            raise ValueError('找不到要复用的视频任务。')
        title = a.safe_name(body.get('title') or prompt[:24], '新视频')[:60]
        category = str(body.get('category') or '未分类').strip()[:40] or '未分类'
        canvas = self.libtv.validate(body,counts,media) if provider == 'libtv' else self.online.validate(provider,body,counts,media) if via_cli else None
        watermark = False
        payload = {'model': config['video_model'], 'content': content, 'duration': body['duration'] if via_cli else int(duration), 'ratio': ratio,
                   'resolution': resolution, 'generate_audio': body.get('generateAudio') is True, 'watermark': watermark}
        payload['content'][0]['text'] = a.REFERENCES.compile_prompt(prompt, resolved, media)
        if style_text:
            payload['content'][0]['text'] += '\n\n' + style_text
        if len(payload['content'][0]['text']) > 20000:
            raise ValueError('提示词与风格说明合计过长，请精简后重新准备生成。')
        # Style text can contain references too; check the final text without rewriting it again.
        a.REFERENCES.compile_prompt(style_text, None, media)
        if provider == 'libtv' and media:
            labels = {'图片':'Image','视频':'Video','音频':'Audio'}
            def mention(match):
                return '{{'+labels[match[1]]+' '+match[2]+'}}' if match[0] in {m['label'] for m in media} else match[0]
            payload['content'][0]['text'] = re.sub(r'(图片|视频|音频)([1-9][0-9]*)', mention, payload['content'][0]['text'])
        elif mode == 'reference' and not via_cli:
            payload['omni_reference_task_type'] = 'reference'
        if via_cli:
            if not canvas['hasSoundSwitch']: payload['generate_audio']=None
            limit=canvas.get('promptLimit') or 20000
            if len(payload['content'][0]['text'])>limit:
                raise ValueError('本模型支持的提示词最多%d字，请缩短描述。'%limit)
            if provider in READY: canvas = self.online.price(provider,canvas,payload['content'][0]['text'],media,project['name'],title)
        token = uuid.uuid4().hex
        item = {'token': token, 'created': time.time(), 'project': pid, 'prompt': prompt, 'payload': payload,
                'media': media, 'body': copy.deepcopy(body), 'title': title, 'category': category,
                'baseUrl': config['base_url'], 'provider':provider,'canvas':canvas,
                'keyStamp': None if via_cli else (client.ROOT / 'api_key').stat().st_mtime_ns,
                'storageStamp': storage_stamp}
        with self.lock:
            self.prepared = {k: v for k, v in self.prepared.items() if time.time() - v['created'] < 900}
            self.prepared[token] = item
        return {'token': token, 'provider':provider,'canvas':canvas,'project': project['name'], 'title': title, 'category': category, 'prompt': prompt,
                'model': payload['model'], 'duration': payload['duration'], 'ratio': ratio, 'resolution': resolution,
                'generateAudio': payload['generate_audio'], 'watermark': watermark, 'images': [m['name'] for m in media], 'count': 1,
                'media': [{k: m[k] for k in ('id', 'name', 'label', 'kind', 'duration', 'source') if k in m} for m in media],
                'submittedPrompt': payload['content'][0]['text'], 'videoMode': mode,
                'styleProfile': style_id, 'styleName': style_name, 'styleText': style_text,
                'counts': counts, 'storageBucket': reference_media.info()['bucket'] if storage_stamp else '',
                'price': canvas.get('price') if via_cli else None,
                'costNote': '确认后将提示词和所列素材提交到此画布，使用当前LibTV账号的积分或套餐。实际消耗以LibTV为准。' if provider == 'libtv' else '会用你'+canvas['name']+'账号里的额度，扣多少以'+canvas['name']+'为准。' if via_cli else '本次生成会消耗你的火山方舟API额度，费用以火山账单为准。'}

    def submit(self, body):
        if body.get('confirmCost') is not True:
            raise ValueError('请先查看本次生成信息并确认收费。')
        a = self.a
        with self.lock:
            prepared = self.prepared.get(body.get('token'))
            if not prepared or time.time() - prepared['created'] > 900:
                raise ValueError('生成确认已过期，请重新点击生成。')
            # 一次确认可以做几条：第几条就是第几条，同一条点几下都只提交一次
            made = prepared.setdefault('jobs', {}); turn = body.get('copy', 0)
            if type(turn) is not int or not 0 <= turn < 4:
                raise ValueError('一次最多生成4条。')
            if turn in made:
                return copy.deepcopy(a.STORE.data['jobs'][made[turn]])
            if prepared['provider']=='libtv':
                if body.get('confirmLibTV') is not True:
                    raise ValueError('请先确认上传到LibTV画布及使用账号积分。')
                self.libtv.check(prepared['project'],prepared['canvas'])
            elif prepared['provider'] in READY:
                if body.get('confirmOnline') is not True:
                    raise ValueError('请先确认上传素材及使用账号额度。')
                self.online.check(prepared['provider'],prepared['canvas'])
            else:
                config = self.config()
                if config['base_url'] != prepared['baseUrl'] or config['video_model'] != prepared['payload']['model'] or (client.ROOT/'api_key').stat().st_mtime_ns != prepared['keyStamp']:
                    raise ValueError('API设置已变化，请重新确认生成。')
            for media in prepared['media']:
                if reference_media.fingerprint(media['path']) != media['sha256']:
                    raise ValueError('参考素材已变化，请重新确认生成。')
            if prepared['storageStamp'] and reference_media.stamp() != prepared['storageStamp']:
                raise ValueError('TOS设置已变化，请重新确认生成。')
            source = prepared['body']
            previous = a.STORE.data['jobs'].get(next(iter(made.values()), source.get('continueJobId')))
            pid = prepared['project']
            with a.STORE.lock:
                scene = a.STORE.data['scenes'].get(previous['sceneId']) if previous else None
                if not scene:
                    number = max([s['number'] for s in a.STORE.data['scenes'].values() if s['project'] == pid] or [0]) + 1
                    scene = {'id': a.uid(), 'project': pid, 'number': number, 'title': prepared['title'], 'threadId': None}
                    a.STORE.data['scenes'][scene['id']] = scene
                version = max([j['version'] for j in a.STORE.data['jobs'].values() if j['sceneId'] == scene['id']] or [0]) + 1
                jid = a.uid()
                root = Path(a.STORE.project(pid)['path'])
                out = root/'output'/'Seedance工作台'/a.safe_name(prepared['category'])/('V%02d-' % scene['number'] + a.safe_name(scene['title']))/('v%02d-' % version + jid[:6])
                out.mkdir(parents=True, exist_ok=False)
                job = {'id': jid, 'project': pid, 'sceneId': scene['id'], 'title': prepared['title'], 'kind': 'video',
                       'provider': prepared['provider'], 'canvas':{**prepared['canvas'],'turn':turn} if prepared['provider']=='jimeng' else prepared['canvas'], 'category': prepared['category'], 'version': version, 'status': 'queued',
                       'prompt': prepared['prompt'], 'duration': prepared['payload']['duration'], 'aspectRatio': prepared['payload']['ratio'],
                       'submittedPrompt': prepared['payload']['content'][0]['text'],
                       'styleProfile': source.get('styleProfile', 'none'), 'styleText': source.get('styleText', ''),
                       'styleName': source.get('styleName', '原提示词'),
                       'referenceExclusions': source.get('referenceExclusions', []),
                       'matchedIds': source.get('matchedIds', []),
                       'resolution': prepared['payload']['resolution'], 'generateAudio': prepared['payload']['generate_audio'],
                       'watermark': prepared['payload']['watermark'],
                       'videoMode': source['videoMode'], 'refIds': source.get('refs', []), 'refs': [m['path'] for m in prepared['media']],
                       'referenceMedia': [{k: m[k] for k in ('id', 'name', 'label', 'kind', 'source', 'role', 'sha256', 'duration') if k in m} for m in prepared['media']],
                       'referenceId': source.get('referenceId'), 'firstFrameId': source.get('firstFrameId'), 'lastFrameId': source.get('lastFrameId'),
                       'out': str(out), 'created': a.now(), 'updated': a.now(), 'message': '已确认，等待提交',
                       'error': '', 'reply': '', 'images': [], 'videos': [], 'log': [], 'template': 'auto', 'fps': None,
                       'model': prepared['payload']['model'], 'baseUrl': prepared['baseUrl'], 'confirmedAt': a.now()}
                client.save_json(out/'.request.json', {'payload': prepared['payload'], 'media': prepared['media'], 'base_url': prepared['baseUrl'], 'storageStamp': prepared['storageStamp']})
                (out/'提示词.txt').write_text(prepared['prompt'], encoding='utf-8')
                a.STORE.data['jobs'][jid] = job
                made[turn] = jid
                a.STORE.save()
            self.launch(jid, create=True)
            return copy.deepcopy(job)

    def update(self, jid, **fields):
        self.a.JOBS.update(jid, **fields)

    def launch(self, jid, create=False):
        with self.lock:
            if jid in self.running:
                return
            self.running.add(jid)
        threading.Thread(target=self.run, args=(jid, create), daemon=True).start()

    def recover(self):
        for job in list(self.a.STORE.data['jobs'].values()):
            if job.get('provider')=='libtv' and not job.get('deletedAt') and (job['status'] in self.a.ACTIVE or job['status']=='needs_input' and job.get('remoteTaskId')):
                # 只有存下节点编号之后才会扣积分：有编号的只查询，没编号的可以放心接着做。
                if job.get('remoteTaskId'):
                    self.launch(job['id'])
                elif recent(job) and (Path(job['out'])/'.request.json').is_file():
                    self.update(job['id'], status='queued', message='上次没来得及提交，正在接着做', error='')
                    self.launch(job['id'], True)
                else:
                    self.update(job['id'], status='interrupted',error='上次关闭前还没有提交，没有扣积分。需要的话请重新生成。')
                continue
            if job.get('provider') in READY and not job.get('deletedAt') and (job['status'] in self.a.ACTIVE or job['status']=='needs_input' and job.get('remoteTaskId')):
                name = job['canvas']['name']
                if job.get('remoteTaskId'): self.launch(job['id'])
                elif (Path(job['out'])/'.submitted').exists(): self.update(job['id'], status='interrupted', error='关闭前刚交给'+name+'，还没等到回执。请先去'+name+'网页看有没有在生成，工作台没有重新提交。')
                elif recent(job) and (Path(job['out'])/'.request.json').is_file():
                    self.update(job['id'], status='queued', message='上次没来得及提交，正在接着做', error=''); self.launch(job['id'], True)
                else: self.update(job['id'], status='interrupted', error='上次关闭前还没有提交，没有扣额度。需要的话请重新生成。')
                continue
            if job.get('provider') != 'seedance' or job['status'] not in self.a.ACTIVE:
                continue
            if job.get('remoteTaskId'):
                self.launch(job['id'])
            elif job['status'] == 'queued' and (Path(job['out'])/'.request.json').is_file() and not (Path(job['out'])/'.submitted').exists():
                self.update(job['id'], status='paused', message='已暂停，尚未提交。可复用参数，确认后再生成。', error='',
                            reply='本地已保存提示词和生成参数，尚未向平台提交。')
            else:
                self.update(job['id'], status='interrupted', error='工作台重启前未获得任务ID，未自动重复提交。请先在火山控制台确认是否已有生成任务。')

    def resume(self, body):
        job = self.a.STORE.data['jobs'].get(body.get('job'))
        if not job or job['project'] != body.get('project') or not job.get('remoteTaskId'):
            raise ValueError('此任务没有可继续查询的API任务编号。')
        if job.get('provider') not in ('seedance','libtv',*READY) or job.get('deletedAt') or job['status']!='needs_input':
            raise ValueError('当前任务无需重新查询。')
        self.launch(job['id'])
        return {'ok': True}

    def run(self, jid, create):
        a = self.a
        job = a.STORE.data['jobs'][jid]
        try:
            if job.get('provider')=='libtv':
                with self.libtv_slots:
                    return self.libtv.run(job,create)
            if job.get('provider') in READY:
                return self.online.run(job,create)
            with self.slots:
                config = self.config()
                if job['baseUrl'] != config['base_url']:
                    raise ValueError('接口地址已变化，已暂停。')
                if create:
                    saved = client.read_json(Path(job['out'])/'.request.json')
                    payload = saved['payload']
                    if len(saved['media']) != len(payload['content']) - 1:
                        raise ValueError('本次参考素材与提交附件数量不一致，已停止提交，请重新准备生成。')
                    for media, item in zip(saved['media'], payload['content'][1:]):
                        if reference_media.fingerprint(media['path']) != media['sha256']:
                            raise ValueError('参考素材在排队期间发生变化，未提交。')
                        kind = media.get('kind', 'image')
                        if item.get('type') != kind + '_url' or item.get('role') != media['role']:
                            raise ValueError('本次参考素材与提交附件类型不一致，已停止提交，请重新准备生成。')
                        if kind == 'video':
                            self.update(jid, status='connecting', message='正在准备参考视频（优先复用）：' + media['name'])
                            value = reference_media.upload_video(media, saved['storageStamp'])
                        else:
                            file = libtv_backend.light(media['path'], 28 << 20) if kind == 'image' else Path(media['path'])   # 高清超分后的大图先压小
                            data = file.read_bytes()
                            value = 'data:%s;base64,%s' % (media['mime'] if str(file) == str(media['path']) else 'image/jpeg', base64.b64encode(data).decode('ascii'))
                        item[kind + '_url']['url'] = value
                    manifest = {'status': 'prepared', 'prompt': payload['content'][0]['text'],
                                'media': [{k: m[k] for k in ('id', 'name', 'label', 'kind', 'path', 'source', 'role', 'sha256') if k in m} for m in saved['media']]}
                    client.save_json(Path(job['out'])/'提交素材清单.json', manifest)
                    marker = Path(job['out'])/'.submitted'
                    fd = os.open(str(marker), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                    os.close(fd)
                    self.update(jid, status='connecting', message='正在向火山方舟·Seedance提交一次生成请求')
                    result = client.api(config, client.TASKS, payload)
                    if not isinstance(result, dict) or not isinstance(result.get('id'), str):
                        raise ValueError('接口未返回任务编号。提交结果未知，请先检查火山控制台，勿重复生成。')
                    self.update(jid, remoteTaskId=result['id'], status='running', message='任务已提交，等待火山方舟·Seedance生成')
                    manifest.update(status='accepted', taskId=result['id'])
                    client.save_json(Path(job['out'])/'提交素材清单.json', manifest)
                task_id = job.get('remoteTaskId')
                if not task_id:
                    raise ValueError('缺少API任务编号，未重新提交。')
                deadline = time.monotonic() + 48 * 3600
                errors = 0
                while time.monotonic() < deadline:
                    try:
                        result = client.api(config, client.TASKS + '/' + urllib.parse.quote(task_id, safe=''))
                        if not isinstance(result, dict):
                            raise ValueError('任务查询返回格式异常。')
                        errors = 0
                    except Exception:
                        errors += 1
                        if errors >= 5:
                            raise ValueError('暂时无法查询任务。可点击「继续查询／下载」，不会重新生成。')
                        self.update(jid, status='running', message='查询暂时中断，正在重连已有任务')
                        time.sleep(min(60, 10 * errors))
                        continue
                    status = result.get('status')
                    if status == 'succeeded':
                        self.update(jid, status='collecting', message='视频生成完成，正在保存到本地', error='')
                        self.collect_result(job, result)
                        return
                    if status in ('failed', 'cancelled', 'expired'):
                        failure = result.get('error') or {}
                        code = str(failure.get('code') or status)[:160]
                        message = str(failure.get('message') or '请查看火山控制台中的任务详情。')[:1200]
                        self.update(jid, status='failed', error=code + '：' + message, reply=message, message='任务未生成成功')
                        return
                    self.update(jid, status='running', error='', message='火山方舟·Seedance排队中' if status == 'queued' else '火山方舟·Seedance正在生成视频')
                    time.sleep(15)
                raise ValueError('查询时间已到上限，可稍后继续查询原任务。')
        except Exception as exc:
            message = str(exc) if isinstance(exc, (ValueError, RuntimeError)) else '本地处理未完成（%s）。' % type(exc).__name__
            if job.get('provider')=='libtv':
                message += ' 请先查看LibTV画布。工作台不会自动重新生成。' if job.get('remoteTaskId') else ' 还没开始生成，没有扣积分，处理好后可以再点一次生成。'
            elif job.get('provider') in READY:
                if not job.get('remoteTaskId') and not (Path(job['out'])/'.submitted').exists(): message += ' 还没开始生成，没有扣额度，处理好后可以再点一次生成。'
            elif not job.get('remoteTaskId') and (Path(job['out'])/'.submitted').exists():
                message += ' 已停止自动提交；请先在火山控制台确认任务状态。'
            self.update(jid, status='needs_input' if job.get('remoteTaskId') else 'failed', error=message, message='需要处理后再继续')
        finally:
            with self.lock:
                self.running.discard(jid)

    def collect_result(self, job, result):
        a = self.a
        out = Path(job['out'])
        url = result.get('content', {}).get('video_url', '')
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError('没有可用的HTTPS视频下载地址。')
        suffix = '.mov' if result.get('output_format') == 'mov' or parsed.path.lower().endswith('.mov') else '.mp4'
        target = out/(a.safe_name(job['title']) + '-v%02d' % job['version'] + suffix)
        if not target.exists():
            partial = out/('.download-' + uuid.uuid4().hex + '.part')
            opener = urllib.request.build_opener(client.HttpsRedirect())
            with opener.open(url, timeout=60) as source, partial.open('xb') as destination:
                content_type = source.headers.get('Content-Type', '').lower()
                if 'text/html' in content_type or 'application/json' in content_type:
                    raise ValueError('下载地址没有返回视频，请稍后继续下载。')
                total = 0
                while True:
                    data = source.read(1024*1024)
                    if not data:
                        break
                    total += len(data)
                    destination.write(data)
                expected = source.headers.get('Content-Length')
                if not total or (expected and total != int(expected)):
                    raise ValueError('视频下载未完成，请稍后继续下载。')
            os.replace(partial, target)
        self.register_video(job,result,target)

    def register_video(self,job,result,target):
        a = self.a
        out = Path(job['out'])
        aid = a.key(target)
        duration = result.get('duration') or job['duration']
        ratio = result.get('ratio') or job['aspectRatio']
        with a.STORE.lock:
            a.STORE.data['assets'][aid] = {'name': job['title'], 'role': 'video', 'mediaType': 'video',
                'sceneId': job['sceneId'], 'jobId': job['id'], 'version': job['version'], 'sourceKind': 'derived',
                'approved': False, 'videoKind': 'motion', 'category': job['category'], 'aspectRatio': ratio,
                'duration': duration, 'fps': result.get('framespersecond')}
            if job['provider']=='seedance': a.STORE.data['lastSeedanceModel'] = result.get('model')
            a.STORE.save()
        record = {k: result.get(k) for k in ('id', 'model', 'status', 'duration', 'ratio', 'resolution', 'usage')}
        if job['provider']=='libtv':
            record.update(provider='LibTV',downloadWithoutAIWatermark=True,canvas=job['canvas']['id'],canvasName=job['canvas']['name'],
                          node=job['remoteTaskId'],inputs=job.get('libtvInputs'),resolution=job['resolution'],
                          duration=duration,ratio=ratio,generateAudio=job['generateAudio'])
        elif job['provider'] in READY:
            record.update(provider=job['canvas']['name'],resolution=job['resolution'],generateAudio=job['generateAudio'],spent=job.get('spent'))
        record.update(prompt=job['prompt'], submittedPrompt=job.get('submittedPrompt'),
                      watermark=job.get('watermark', True),
                      referenceMedia=job.get('referenceMedia', []),
                      title=job['title'], category=job['category'], file=target.name)
        client.save_json(out/'生成记录.json', record)
        self.update(job['id'], status='completed', message='视频已保存，等待你查看', error='', videos=[aid],
                    actualModel=result.get('model'), duration=duration, aspectRatio=ratio,
                    reply='生成完成，视频和提示词已保存到本地。', usage=result.get('usage'))
        a.invalidate(job['project'])
