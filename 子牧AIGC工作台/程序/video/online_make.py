"""在线画布怎么生成视频：选了哪些平台、各有什么模型、提交一次、查结果、收回本地。连接本身在 online.py。"""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import threading
import time
import urllib.parse
import urllib.request
import uuid

import online
import online_jimeng
import online_kit
import reference_media
from libtv_backend import open_page, system

# 已经接好生成的平台。
READY = ('kling', 'jimeng')
# 官方开放了网页授权、可以先连上的平台；生成还没接通，不能勾选，界面上写明，免得选了却用不了。接通一家就挪进 READY。
SOON = {'xiaoyunque': '抖音旗下，用剪映账号', 'tapnow': '无限画布，多家模型', 'runninghub': '国内的云端工作流画布', 'higgsfield': '海外 · 多家模型聚合', 'magnific': '海外 · 原 Freepik，多家模型聚合',
        'runway': '海外 · Runway 自家模型', 'pollo': '海外 · 多家模型聚合', 'openart': '海外 · 多家模型聚合', 'krea': '海外 · 多家模型聚合', 'pixverse': '海外 · PixVerse 自家模型'}
MAIN = ('xiaoyunque', 'tapnow')      # 首次引导和设置里排在前面，一键连接
SITES = {'kling': 'https://klingai.com/app', 'jimeng': 'https://jimeng.jianying.com/ai-tool/home'}
PAID = {'kling': '灵感值', 'jimeng': '积分'}
RATIO_NAMES = {'auto': '自适应', '16:9': '16:9 横屏', '9:16': '9:16 竖屏', '4:3': '4:3 文艺', '3:4': '3:4 竖幅', '1:1': '1:1 方形', '21:9': '21:9 宽银幕'}


def kling_name(key):
    """kling-video-v3_0_turbo → 可灵 3.0 Turbo"""
    return '可灵 '+' '.join(x.capitalize() for x in re.sub(r'^v?(\d)_(\d)', r'\1.\2', re.sub(r'^kling-video-', '', key)).split('_'))


def kling_models(who):
    """把可灵自己报的清单，换成工作台的模式、画幅、清晰度、秒数。"""
    tools = who.get('availableModels') or {}
    found = {}
    for mode, tool in (('text', 'text_to_video'), ('reference', 'omni_ref_video'), ('single', 'image_to_video')):
        rows = tools.get(tool) or []
        if isinstance(rows, dict): rows = rows.get('models') or []
        for m in rows:
            args = {x['name']: x for x in m.get('arguments') or []}
            slots = [i['name'] for i in m.get('inputs') or []]
            if mode == 'single' and 'first_image' not in slots: continue
            if [n for n, x in args.items() if x.get('required') and n != 'prompt']: continue   # 有不认识的必填项就不开放，不去猜
            count = {k: sum(bool(re.fullmatch(k+r'_\d+', s)) for s in slots) for k in ('image', 'video', 'audio')}
            most, audio_min = sum(count.values()), 0
            for rule in m.get('mediaConstraints') or []:
                if rule.get('metric') == 'count' and rule.get('target') == '@allReferences': most = min(most, int(rule['max']))
                if rule.get('metric') == 'durationMs' and rule.get('target') == 'inputs.audio_*': audio_min = rule.get('min', 0)/1000
            values = lambda n: [str(v) for v in args.get(n, {}).get('allowedValues') or []]
            seconds = sorted(int(v) for v in values('duration') if v.isdigit())
            ratios = values('aspect_ratio')
            if not seconds or not values('resolution'): continue
            row = found.setdefault(m['model'], dict(name=kling_name(m['model']), key=m['model'], group='可灵', modes={}))
            row['modes'][mode] = dict(tool=tool, ratios={r: RATIO_NAMES.get(r, r) for r in ratios} or {'adaptive': '跟随素材'}, ratioSwitch=bool(ratios),
                qualities={q: q.upper() for q in values('resolution')}, sound='enable_audio' in args, min=seconds[0], max=seconds[-1], seconds=seconds,
                default=int(args['duration'].get('default') or seconds[0]), limits=[1, 1] if mode == 'single' else [1, most],
                counts={'image': 1, 'video': 0, 'audio': 0} if mode == 'single' else count, audioMin=audio_min)
    order = lambda m: [-float(x) for x in re.findall(r'\d+(?:\.\d+)?', m['name'])[:1]] or [0]
    return sorted(found.values(), key=order)


def picture(path):
    """可灵只收 4K 以内、30MB 以内的 PNG/JPG：不合适的另存一份，原图不动。"""
    path = Path(path)
    edge = system.edge(path)
    if path.suffix.lower() in ('.png', '.jpg', '.jpeg') and edge <= 3840 and path.stat().st_size <= 28 << 20: return path
    small = Path(tempfile.mkdtemp(prefix='zimu-up-'))/(path.stem[:40]+'.jpg')
    system.jpeg(path, small, 92, 3840 if edge > 3840 else 0)
    if small.is_file() and small.stat().st_size <= 28 << 20: return small
    raise ValueError('这张图没能自动转成可灵能收的格式：'+path.name)


class Online:
    def __init__(self, owner):
        self.owner, self.a = owner, owner.a
        self.lock = threading.RLock()
        self.slots = {k: threading.Semaphore(2) for k in READY}
        self.sent, self.fresh, self.tags = {}, {}, {}
        self.canvas = online_jimeng.Canvas(self)

    # ---- 用户选了哪些平台 ----
    def file(self, name): return online.ROOT/name
    def read(self, name, default):
        try: return json.loads(self.file(name).read_text('utf-8'))
        except (OSError, ValueError): return default
    def chosen(self): return [k for k in self.read('选用.json', ['libtv']) if k == 'libtv' or k in READY]
    def store(self, name, value):
        online.ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
        fd, tmp = tempfile.mkstemp(dir=online.ROOT, prefix='.write-')
        with os.fdopen(fd, 'w', encoding='utf-8') as f: json.dump(value, f, ensure_ascii=False)
        os.replace(tmp, self.file(name))
    def rows(self):
        mine = self.chosen()
        out = [dict(id='libtv', name='LibTV', on='libtv' in mine, models=[])]
        for k in READY:
            seen = self.read(k+'-模型.json', {})
            tool = online_kit.TOOLS.get(k); f = online_kit.state(k) if tool else dict(online.login_state(k), connected=online.connected(k))
            out.append(dict(id=k, name=online.PLATFORMS[k]['name'], on=k in mine, connected=f['connected'], waiting=f['waiting'], doing=f.get('note', ''), size=tool['size'] if tool else 0,
                            error=f['error'], credits=seen.get('credits'), paid=PAID[k], member=seen.get('member', ''), models=seen.get('models', []), images=seen.get('images', [])))
        for k, note in SOON.items():
            tool = online_kit.TOOLS.get(k); f = online_kit.state(k) if tool else online.login_state(k)
            out.append(dict(id=k, name=(tool or online.PLATFORMS.get(k))['name'], on=False, soon=True, main=k in MAIN, size=tool['size'] if tool else 0, note=note, connected=f['connected'], waiting=f['waiting'],
                            error=f['error'], doing=f.get('note', ''), models=[]))
        return out

    def api(self, op, body):
        key = body.get('id')
        if op == 'rows': return self.rows()
        if key != 'libtv' and key not in READY and not (key in SOON and op in ('connect', 'forget', 'info')): raise ValueError('这个平台的生成还没有接通。')
        if op == 'pick':
            with self.lock:
                now = [k for k in self.chosen() if k != key]+([key] if body.get('on') is True else [])
                self.store('选用.json', now)
            return self.rows()
        if key == 'libtv': raise ValueError('LibTV 请在「部署与预登录」里登录。')
        if key in online_kit.TOOLS:
            if op == 'connect': self.fresh.pop(key, None); online_kit.connect(key)
            if op == 'forget': online_kit.forget(key); self.fresh.pop(key, None); self.file(key+'-模型.json').unlink(missing_ok=True)
            if op in ('connect', 'forget') or key in SOON: return self.rows()
        if op == 'connect': self.fresh.pop(key, None); online.login(key, open_page); return {'ok': True}
        if op == 'forget': online.forget(key); self.file(key+'-模型.json').unlink(missing_ok=True); self.file(key+'-功能.json').unlink(missing_ok=True); return self.rows()
        if op == 'site': open_page(SITES[key]); return {'ok': True}
        if op == 'info' and key in SOON:                       # 只看它开放了哪些功能，记在本机，接生成时照着写；不提交、不花钱
            tools = online.Session(key).tools(); self.store(key+'-功能.json', tools); return {'tools': len(tools)}
        if op == 'price' and key == 'jimeng': return self.tag(body)
        if op == 'info': return self.info(key, body.get('quick') is True)
        raise ValueError('没有这个操作。')

    def tag(self, body):
        """资产页确认生成之前，先把一张图要多少积分给用户看。同一个型号和清晰度，一小时内不重复问。"""
        now = self.info('jimeng', True); m = next((m for m in now['images'] if m['name'] == body.get('model')), None)
        if not m or body.get('size') not in m['sizes']: raise ValueError('即梦现在没有这个型号或清晰度，请换一个。')
        mark = '%s|%s|%s' % (now['account'], m['key'], body['size'])
        with self.lock: old = self.tags.get(mark)
        if not old or time.time()-old[0] > 3600: old = (time.time(), self.canvas.tag(now['account'], m['key'], body['size'], '1:1' if '1:1' in m['ratios'] else m['ratios'][0])); self.tags[mark] = old
        return dict(price=old[1], credits=now['credits'])

    def info(self, key, quick=False):
        """账号、余额和模型，都以平台当场报的为准。只查，不花钱。"""
        with self.lock:
            old = self.fresh.get(key)
            if old and quick and time.time()-old[0] < 60 and (online_kit if key in online_kit.TOOLS else online).connected(key): return old[1]
        if key == 'jimeng':
            if not online_kit.connected(key): raise ValueError('即梦还没连接，请先在「部署与预登录」里点一键连接。')
            got = online_jimeng.info(); self.store(key+'-模型.json', got); self.fresh[key] = (time.time(), got)
            return got
        s = online.Session(key)
        who = s.call('who_am_i', {})
        models = kling_models(who)
        user = str((who.get('user') or {}).get('userId') or '')
        if not user or not models: raise ValueError('没有读到'+online.PLATFORMS[key]['name']+'的账号或模型，请稍后再试。')
        try: money = s.call('query_membership_and_credits', {})
        except ValueError: money = {}
        got = dict(account=user, member=money.get('membershipTypeDescription') or '', credits=money.get('availableRemainCredits'), models=models)
        self.store(key+'-模型.json', got); self.fresh[key] = (time.time(), got)
        return got

    # ---- 生成 ----
    def validate(self, key, body, counts, media):
        now = self.info(key, True)
        name = online.PLATFORMS[key]['name']
        entry = next((m for m in now['models'] if m['name'] == body.get('libtvModel')), None)
        if not entry: raise ValueError('这个'+name+'账号现在用不了这个模型，请换一个。')
        mode = body['videoMode']; spec = entry['modes'].get(mode)
        if not spec: raise ValueError(entry['name']+'不支持这种做法，请换一个模型。')
        if body['resolution'] not in spec['qualities'] or body['aspectRatio'] not in spec['ratios']: raise ValueError('这个模型的画幅或清晰度已变化，请重新选择。')
        if body['duration'] not in spec['seconds']: raise ValueError('%s支持 %d 到 %d 秒。' % (entry['name'], spec['min'], spec['max']))
        if mode == 'reference':
            for kind, label in (('image', '张图片'), ('video', '段视频'), ('audio', '段声音')):
                if counts[kind] > spec['counts'][kind]: raise ValueError('%s每段最多参考 %d %s。' % (entry['name'], spec['counts'][kind], label))
            if len(media) > spec['limits'][1]: raise ValueError('%s每段最多放 %d 份素材。' % (entry['name'], spec['limits'][1]))
            for m in media:
                if m['kind'] == 'audio' and m['duration'] < spec['audioMin']: raise ValueError('「%s」太短，%s要 %d 秒以上的声音。' % (m['name'], name, round(spec['audioMin'])))
        if key == 'jimeng':
            return dict(id=key, name=name, account=now['account'], mode=spec['tool'], model=entry['key'], args=dict(duration=body['duration'], resolution=body['resolution'], ratio=body['aspectRatio']),
                        spot=now['account']+':'+body['project'], hasSoundSwitch=False, promptLimit=spec['promptLimit'])
        args = dict(duration=str(body['duration']), resolution=body['resolution'], imageCount='1')
        if spec['ratioSwitch']: args['aspect_ratio'] = body['aspectRatio']
        if spec['sound']: args['enable_audio'] = 'true' if body.get('generateAudio') is True else 'false'
        slots = {}; inputs = []
        for m in media:
            slots[m['kind']] = slots.get(m['kind'], 0)+1
            inputs.append('first_image' if mode == 'single' else '%s_%d' % (m['kind'], slots[m['kind']]))
        return dict(id=key, name=name, account=now['account'], tool=spec['tool'], model=entry['key'], args=args, inputs=inputs, hasSoundSwitch=spec['sound'], promptLimit=0)

    def check(self, key, plan):
        if self.info(key, True)['account'] != plan['account']: raise ValueError(plan['name']+'账号已变化，请重新确认生成。')

    def price(self, key, plan, text, media, project, part):
        """能先报价的平台，确认之前就把准确的数给用户看。"""
        return self.canvas.quote(dict(plan, title='工作台 '+project, part=part), text, media) if key == 'jimeng' else plan

    def file_for(self, m):
        return picture(m['path']) if m['kind'] == 'image' else Path(m['path'])

    def upload(self, s, m):
        cache = (s.key, m['sha256'])
        if cache in self.sent and time.time()-self.sent[cache][1] < 3600: return self.sent[cache][0]
        path = self.file_for(m)
        kind = {'.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg'}.get(path.suffix.lower())
        if not kind: raise ValueError('可灵不收这种格式：'+m['name'])
        name = 'ref-'+m['sha256'][:12]+path.suffix.lower()   # 不把本机文件名带出去
        t = s.call('file_upload', dict(filename=name, contentType=kind, size=path.stat().st_size))
        ticket, url = t.get('ticket'), str(t.get('uploadUrl') or t.get('upload_url') or '')
        host = urllib.parse.urlsplit(url)
        if not ticket or host.scheme != 'https' or not re.search(r'(^|\.)klingai\.com$', host.hostname or ''): raise ValueError('可灵没有给出可用的上传地址。')
        mark = uuid.uuid4().hex
        body = b''.join([b'--%s\r\nContent-Disposition: form-data; name="ticket"\r\n\r\n%s\r\n' % (mark.encode(), ticket.encode()),
            ('--%s\r\nContent-Disposition: form-data; name="file"; filename="%s"\r\nContent-Type: %s\r\n\r\n' % (mark, name, kind)).encode(), path.read_bytes(), b'\r\n--%s--\r\n' % mark.encode()])
        code, _, raw = online.fetch(urllib.request.Request(url, body, {'Content-Type': 'multipart/form-data; boundary='+mark}), 600, '可灵')
        got = first_url(raw)
        if code not in (200, 201) or not got: raise ValueError('参考素材没有传上去（%d）：%s' % (code, m['name']))
        self.sent[cache] = (got, time.time())
        return got

    def run(self, job, create):
        key, jid, plan, out = job['provider'], job['id'], job['canvas'], Path(job['out'])
        update, name = self.owner.update, plan['name']
        if key == 'jimeng':
            with self.slots[key]: return self.run_jimeng(job, create)
        with self.slots[key]:
            if create:
                self.check(key, plan)
                saved = json.loads((out/'.request.json').read_text('utf-8'))
                s = online.Session(key); inputs = []
                for n, (slot, m) in enumerate(zip(plan['inputs'], saved['media'], strict=True)):
                    update(jid, status='connecting', message='正在上传参考素材 %d/%d' % (n+1, len(saved['media'])))
                    if reference_media.fingerprint(m['path']) != m['sha256']: raise ValueError('参考素材在排队期间发生变化，没有提交。')
                    inputs.append(dict(name=slot, inputType='URL', url=self.upload(s, m)))
                ask = dict(model=plan['model'], arguments=[dict(name='prompt', value=job['submittedPrompt'])]+[dict(name=k, value=v) for k, v in plan['args'].items()])
                if inputs: ask['inputs'] = inputs
                os.close(os.open(out/'.submitted', os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600))   # 有这个标记就绝不再提交第二次
                update(jid, status='connecting', message='正在提交给'+name)
                try: got = s.call(plan['tool'], ask, timeout=180)
                except online.Unsure: raise ValueError('已经交给'+name+'，但没等到回执。请先去'+name+'网页看有没有在生成，工作台不会自动再提交。') from None
                except ValueError: (out/'.submitted').unlink(missing_ok=True); raise   # 平台明确说没接，这次没有扣
                task = str(got.get('generationId') or got.get('generation_id') or '')
                if not task: raise ValueError(name+'没有给出任务编号。请先去'+name+'网页看有没有在生成，工作台不会自动再提交。')
                update(jid, remoteTaskId=task, status='running', message='已交给'+name+'生成，一般要 5 到 10 分钟', spent=got.get('creditsConsumed') or got.get('credits_consumed'))
            self.wait(self.a.STORE.data['jobs'][jid], key, name)

    def run_jimeng(self, job, create):
        jid, plan, out, update = job['id'], job['canvas'], Path(job['out']), self.owner.update
        if create:
            self.check('jimeng', plan)
            media = json.loads((out/'.request.json').read_text('utf-8'))['media']
            for m in media:
                if reference_media.fingerprint(m['path']) != m['sha256']: raise ValueError('参考素材在排队期间发生变化，没有提交。')
            board, node = plan['board'], plan['node']
            if plan.get('turn'):       # 一次做几条：第一条用报价时摆好的，后面每条各摆一个
                board, node = self.canvas.draw(plan, job['submittedPrompt'], media, lambda n, all_: update(jid, status='connecting', message='正在上传参考素材 %d/%d' % (n, all_)))
                plan = dict(plan, board=board, node=node)
            update(jid, status='connecting', message='正在提交给即梦', canvas=plan)
            token, task = self.canvas.approve(plan, board, node), str(uuid.uuid4())
            os.close(os.open(out/'.submitted', os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600))   # 有这个标记就绝不再提交第二次
            update(jid, remoteTaskId=task, status='running', message='已交给即梦生成，一般要几分钟', spent=plan['price'])      # 先记编号再交：断在哪一步都只拿编号去查
            try: online_jimeng.submit(board, node, token, task)
            except online_jimeng.Refused as e:
                (out/'.submitted').unlink(missing_ok=True); update(jid, remoteTaskId='', spent=None); raise ValueError(str(e)) from None
            except ValueError: pass       # 没等到回执，不当成没交：往下去查
        misses, end = 0, time.monotonic()+7200
        task, board = self.a.STORE.data['jobs'][jid]['remoteTaskId'], plan['board']
        while time.monotonic() < end:
            try: state, more = online_jimeng.look(board, task); misses = 0
            except ValueError as e:
                if '重新连接' in str(e): raise
                misses += 1
                if misses >= 8: raise ValueError('暂时查不到结果，可以点「继续查询」，不会重新生成。') from None
                update(jid, status='running', message='查询断了一下，正在重连'); time.sleep(min(60, 8*misses)); continue
            if state == 'never': (out/'.submitted').unlink(missing_ok=True); update(jid, status='failed', message='没有提交成功', error=more, remoteTaskId='', spent=None); return
            if state == 'bad': update(jid, status='failed', message='即梦没有生成成功', error=more[:600]); return
            if state == 'done':
                update(jid, status='collecting', message='正在把视频保存到本地', error='')
                self.owner.collect_result(job, {'id': task, 'model': job['model'], 'status': 'succeeded', 'content': {'video_url': online_jimeng.address(board, more)}})
                return
            update(jid, status='running', error='', message='即梦正在生成'); time.sleep(10)
        raise ValueError('等太久了，可以稍后点「继续查询」，不会重新生成。')

    def wait(self, job, key, name):
        jid, misses, s, end = job['id'], 0, None, time.monotonic()+7200
        while time.monotonic() < end:
            try:
                s = s or online.Session(key)
                got = s.call('query_tasks', dict(generationId=job['remoteTaskId'])); misses = 0
            except online.Expired: raise
            except ValueError:
                misses += 1; s = None
                if misses >= 8: raise ValueError('暂时查不到结果，可以点「继续查询」，不会重新生成。') from None
                self.owner.update(jid, status='running', message='查询断了一下，正在重连'); time.sleep(min(60, 8*misses)); continue
            state = str(got.get('status') or '').upper()
            works = [w for w in got.get('works') or [] if w.get('contentType', 'video') == 'video' and (w.get('url') or w.get('urlWithoutWatermark'))]
            if state in ('COMPLETED', 'PARTIAL_COMPLETED', 'SUCCEED', 'SUCCEEDED', 'SUCCESS'):
                if not works: raise ValueError(name+'说做好了，但没给出视频，请稍后点「继续查询」。')
                self.owner.update(jid, status='collecting', message='正在把视频保存到本地', error='')
                w = works[0]   # 会员账号会同时给无水印的地址，有就用它
                self.owner.collect_result(job, {'id': job['remoteTaskId'], 'model': job['model'], 'status': 'succeeded', 'content': {'video_url': w.get('urlWithoutWatermark') or w['url']}})
                return
            if state in ('FAILED', 'FAIL', 'CANCELLED', 'CANCELED', 'EXPIRED', 'TIMEOUT'):
                why = got.get('message') or got.get('errorMessage') or next((w.get('message') for w in got.get('works') or [] if w.get('message')), '') or '请去'+name+'网页看具体提示。'
                self.owner.update(jid, status='failed', message=name+'没有生成成功', error=str(why)[:600]); return
            self.owner.update(jid, status='running', error='', message=name+('正在排队' if state in ('QUEUING', 'SUBMITTED') else '正在生成'))
            time.sleep(15)
        raise ValueError('等太久了，可以稍后点「继续查询」，不会重新生成。')


def first_url(raw):
    """上传答复里的文件地址，不同版本放的位置不一样。"""
    try: data = json.loads(raw)
    except ValueError: return ''
    line = [data]
    while line:
        x = line.pop(0)
        if isinstance(x, dict):
            for k in ('url', 'fileUrl', 'file_url', 'resourceUrl'):
                if isinstance(x.get(k), str) and x[k].startswith('https://'): return x[k]
            line += list(x.values())
        elif isinstance(x, list): line += x
    return ''
