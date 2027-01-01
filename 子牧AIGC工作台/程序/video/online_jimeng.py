"""即梦画布怎么生成视频和图片：全部走官方小工具（online_kit 装的那个）。
先把素材和节点存进画布、要一个报价，用户看着数点了确认才运行；运行前先记下提交编号，断了只拿编号去查，绝不再交第二次。"""
import hashlib
import re
import struct
import tempfile
import threading
import uuid
import zlib
from pathlib import Path

import online_kit

KEY, NAME = 'jimeng', '即梦'
SKIP = ('样片', '复刻')      # 样片要再转一次正片、复刻要另给原片，和工作台的一段一段做对不上
HOW = {'text': 't2v', 'reference': 'm2v', 'single': 'first_last_frame'}
RATIOS = ('16:9', '9:16', '4:3', '3:4', '1:1', '21:9')
DONE, BAD = ('succeeded', 'success', 'completed'), ('failed', 'rejected', 'cancelled', 'canceled', 'expired')
folders = threading.Lock()


class Refused(ValueError): pass       # 即梦明确没接，没有扣积分


def ask(*args, timeout=60):
    """答对了给内容；答错了把即梦说的原因翻成人话。"""
    code, got = online_kit.run(KEY, *args, timeout=timeout)
    if code == 0 and got.get('ok', True): return got.get('data') or {}
    raise Refused(reason(code, got)) if code in (2, 10, 11, 13) else ValueError(reason(code, got))


def reason(code, got):
    e = got.get('error') or {}
    text = ' '.join([str(e.get('message') or ''), *[str(d.get('detail') or '') for d in e.get('diagnostics') or []]]).strip()
    if code == 11 or e.get('code') == 40011: return '即梦的登录过期了，请在「部署与预登录」里重新连接。'
    if 'vip' in str(e.get('reason')) or re.search(r'\bvip\b|member|会员', text, re.I): return '即梦说这个模型或清晰度要开通会员才能用。可以换一个没标「要会员」的，或去即梦开通会员。'
    if re.search(r'insufficient|not enough|积分不足', text, re.I): return '即梦积分不够这一次用的。'
    return '即梦没有接受：'+text[:300] if text else '即梦暂时没有答复，请稍后再试。'


def models(rows, vip):
    """把即梦自己报的清单，换成工作台的模式、画幅、清晰度、秒数。"""
    out = []
    for m in rows:
        name = re.sub(r'^即梦\s*', '', str(m.get('displayName') or m['model'])).replace('Kling', '可灵')
        if any(w in name for w in SKIP): continue
        modes, free = {}, False
        for mode, theirs in HOW.items():
            for o in m.get('modes') or []:
                refs = o.get('references') or {}
                kinds = {t['mediaType']: t for t in refs.get('types') or []}
                if o['name'] != theirs or mode == 'single' and (refs.get('max') != 1 or 'image' not in kinds): continue
                flag = {f['flag']: f for f in o.get('flags') or []}
                if [n for n, f in flag.items() if f.get('required') and n not in ('--prompt', '--ratio', '--resolution', '--duration')]: continue   # 有不认识的必填项就不开放，不去猜
                long, sizes, ratios = flag.get('--duration') or {}, (flag.get('--resolution') or {}).get('values') or [], (flag.get('--ratio') or {}).get('values') or []
                if not sizes or not ratios or not long.get('min') or not long.get('max'): continue
                paid = {s.lower() for s in o.get('vipResolutions') or []} | ({s.lower() for s in sizes} if o.get('vipRequired') else set())
                open_ = [s for s in sizes if s.lower() not in paid]
                free = free or bool(open_)
                show = {s: s.upper()+('' if vip or not open_ or s in open_ else '（要会员）') for s in sizes}
                count = {k: int((kinds.get(k) or {}).get('max') or 0) for k in ('image', 'video', 'audio')}
                least, most, step = int(long['min']), int(long['max']), int(long.get('step') or 1)
                modes[mode] = dict(tool=theirs, ratios={r: r for r in sorted(ratios, key=lambda r: RATIOS.index(r) if r in RATIOS else 9)}, ratioSwitch=True, qualities=show, sound=False, voice=bool(count['audio']),
                    min=least, max=most, seconds=list(range(least, most+1, step)), default=max(least, min(5, most)), limits=[1, int(refs.get('max') or 1)], counts=count, audioMin=0,
                    promptLimit=int((flag.get('--prompt') or {}).get('maxLength') or 0))
                break
        if modes: out.append(dict(name=name, key=m['model'], group=NAME if vip else '不开会员也能用' if free else '要开通即梦会员', free=free, modes=modes))
    number = lambda m: [-float(x) for x in re.findall(r'\d+(?:\.\d+)?', m['name'])[:1]] or [0]
    return sorted(out, key=lambda m: (not vip and not m['free'], 'Seedance' not in m['name'], number(m), len(m['name'])))


def pictures(rows, vip):
    """能画图的型号：只留 Seedream 和即梦自己的。清晰度、画幅、能带几张参考图都照即梦当场报的。"""
    out = []
    for m in rows:
        name = re.sub(r'^即梦\s*', '', str(m.get('displayName') or m['model']))
        ways = {o['name']: o for o in m.get('modes') or []}; text, image = ways.get('t2i'), ways.get('i2i')
        if not text or not image or not re.search('seedream|即梦', str(m.get('displayName'))+m['model'], re.I): continue
        flag = {f['flag']: f for f in image.get('flags') or []}
        if [n for n, f in flag.items() if f.get('required') and n not in ('--prompt', '--ratio', '--resolution')]: continue   # 有不认识的必填项就不开放，不去猜
        sizes, ratios = (flag.get('--resolution') or {}).get('values') or [], (flag.get('--ratio') or {}).get('values') or []
        if not sizes or not ratios: continue
        paid = {s for o in (text, image) for s in (sizes if o.get('vipRequired') else o.get('vipResolutions') or [])}
        out.append(dict(name=name, key=m['model'], sizes=sizes, paid=[] if vip else [s for s in sizes if s in paid], ratios=ratios, refs=int((image.get('references') or {}).get('max') or 1)))
    number = lambda m: [-float(x) for x in re.findall(r'\d+(?:\.\d+)?', m['name'])[:1]] or [0]
    return sorted(out, key=lambda m: ('Seedream' not in m['name'], number(m)))


def info():
    who = ask('auth', 'account')
    vip = who.get('isVip') is True
    rows = models(ask('model', 'ls', '--type', 'video').get('items') or [], vip)
    left = (who.get('credits') or {}).get('available', who.get('availableCredits'))
    if not who.get('userId') or not rows: raise ValueError('没有读到即梦的账号或模型，请稍后再试。')
    try: images = pictures(ask('model', 'ls', '--type', 'image').get('items') or [], vip)
    except ValueError: images = []       # 图片清单没读到，不耽误生成视频
    return dict(images=images, account=str(who['userId']), member='会员' if vip else '非会员，能用 %d 个型号' % sum(m['free'] for m in rows), credits=float(left) if left not in (None, '') else None, models=rows)


class Canvas:
    """一个项目对应一张即梦画布；传过的素材记住编号，不传第二遍。"""
    def __init__(self, owner, book='jimeng-画布.json'): self.owner, self.book = owner, book

    def memory(self): return self.owner.read(self.book, {})
    def remember(self, spot, value):
        with folders: self.owner.store(self.book, {**self.memory(), spot: value})

    def place(self, spot, title):
        got = self.memory().get(spot)
        if got: return got
        mine = str(uuid.uuid4())       # 编号自己先定好，网断了再来还是这一张
        made = ask('canvas', 'create', title[:60], '--project-id', mine)
        got = dict(id=(made.get('project') or {}).get('projectId') or mine, sent={}); self.remember(spot, got)
        return got

    def material(self, spot, where, m):
        if m['sha256'] in where['sent']: return where['sent'][m['sha256']]
        path = self.owner.file_for(m)
        got = ask('resource', 'upload', '--project-id', where['id'], '--file', str(path), '--type', m['kind'], '--name', 'ref-'+m['sha256'][:12], timeout=600)   # 不把本机文件名带出去
        if not got.get('resourceId'): raise ValueError('参考素材没有传上去：'+m['name'])
        where['sent'][m['sha256']] = got['resourceId']; self.remember(spot, where)
        return got['resourceId']

    def draw(self, plan, text, media, say=lambda *_: None):
        """在画布上摆好一个还没运行的节点，不花积分。"""
        where = self.place(plan['spot'], plan['title'])
        ids = []
        for n, m in enumerate(media):
            say(n+1, len(media)); ids.append(self.material(plan['spot'], where, m))
        text = text.replace('{{', r'\{{')
        for m, one in zip(media, ids): text = re.sub(re.escape(m['label'])+r'(?!\d)', lambda _: '{{res:'+one+'}}', text) if plan['mode'] in ('m2v', 'i2i') else text
        a = plan['args']
        made = ask('node', 'create', plan.get('kind', 'video'), '--project-id', where['id'], '--title', plan['part'][:40], '--mode', plan['mode'], '--model', plan['model'], '--prompt', text, '--ratio', a['ratio'],
                   '--resolution', a['resolution'], *(('--duration', str(a['duration'])) if 'duration' in a else ()), '--count', '1', *[x for one in ids for x in ('--ref', 'res:'+one)], timeout=120)
        node = (made.get('node') or {}).get('nodeId')
        if not node: raise ValueError('即梦没有建好这一段，请再点一次。没有扣积分。')
        return where['id'], node

    def quote(self, plan, text, media):
        """给确认窗看的准确价钱。画布在网页上被删过，就换一张新的重来一次。"""
        try: board, node = self.draw(plan, text, media)
        except ValueError:
            if not self.memory().get(plan['spot']) or self.alive(plan['spot']): raise
            self.remember(plan['spot'], None); board, node = self.draw(plan, text, media)
        got = ask('node', 'quote', '--project-id', board, '--node-id', node)
        bad = next((i['error'] for i in got.get('items') or [] if i.get('error')), None)
        if bad: raise ValueError(reason(1, {'error': bad}))
        price = got.get('totalMaxCredits')
        if type(price) is not int or got.get('confirmable') is False: raise ValueError('即梦没有给出这一段的价钱，先不生成。请稍后再点一次。')
        return dict(plan, board=board, node=node, price=price)

    def tag(self, account, model, size, ratio):
        """画一张图要多少积分：在专门的一张画布上摆一个样子，只报价、不运行、不扣分。带不带参考图都问，取高的那个。"""
        with tempfile.TemporaryDirectory(prefix='zimu-tag-') as d:
            f = Path(d)/'样.png'; piece = lambda k, b: struct.pack('>I', len(b))+k+b+struct.pack('>I', zlib.crc32(k+b))
            f.write_bytes(b'\x89PNG\r\n\x1a\n'+piece(b'IHDR', struct.pack('>IIBBBBB', 512, 512, 8, 0, 0, 0, 0))+piece(b'IDAT', zlib.compress((b'\0'+b'\x80'*512)*512))+piece(b'IEND', b''))
            plain = dict(kind='image', spot=account+':报价', title='子牧工作台 · 只用来报价', part='报价 '+size, model=model, args=dict(ratio=ratio, resolution=size))
            one = dict(kind='image', path=str(f), name='样图', label='图1', sha256=hashlib.sha256(f.read_bytes()).hexdigest())
            return max(self.quote(dict(plain, mode='t2i'), '一只杯子', [])['price'], self.quote(dict(plain, mode='i2i'), '照图1画一只杯子', [one])['price'])

    def alive(self, spot):
        """只有明确翻完了还找不到，才当它没了。"""
        mine, at = self.memory()[spot]['id'], ''
        for _ in range(30):
            try: got = ask('canvas', 'ls', '--limit', '100', *(['--cursor', at] if at else []))
            except ValueError: return True
            if any(i.get('projectId') == mine for i in got.get('items') or []): return True
            at = got.get('nextCursor') or ''
            if not got.get('hasMore') or not at: return False
        return True

    def approve(self, plan, board, node):
        """上限就是用户看到的那个数：涨了一分，即梦也不会放行。"""
        try: token = ask('node', 'confirm', '--project-id', board, '--node-id', node, '--credit-ceiling', str(plan['price'])).get('creditConfirmationToken')
        except Refused as e: raise ValueError(str(e)+' 刚才看到的是 %d 积分，请重新点生成看新价钱。' % plan['price'] if '没有接受' in str(e) else str(e)) from None
        if not token: raise ValueError('即梦没有放行，请重新点一次生成。')
        return token


def submit(board, node, token, task):
    ask('node', 'run', '--project-id', board, '--node-id', node, '--submit-id', task, '--credit-token', token, timeout=180)


def look(board, task):
    """(正在做/做好了/没做成/没交上去, 视频编号或原因)"""
    got = ask('operation', 'status', task, '--project-id', board)
    low = lambda x: str(x or '').lower()
    if low(got.get('state')) == 'awaiting_confirmation': return 'never', '即梦没有收下这一次，没有扣积分，可以再点一次生成。'
    films = got.get('resources') or []
    good = next((r['resourceId'] for r in films if low(r.get('state')) in DONE), None)
    if good: return 'done', good
    if got.get('submissionError') or films and all(low(r.get('state')) in BAD for r in films) or not films and low(got.get('state')) in BAD:
        whys = [reason(1, {'error': got['submissionError']})] if got.get('submissionError') else [' '.join([str(r.get('message') or ''), *[str(d.get('detail') or '') for d in r.get('diagnostics') or []]]).strip() for r in films]
        return 'bad', next((w for w in whys if w), '') or '请去即梦网页看具体提示。'
    if not films and low(got.get('state')) in ('unknown', 'absent', '') and low((got.get('submission') or {}).get('state')) != 'accepted': raise ValueError('还查不到')
    return 'busy', ''


def address(board, film):
    return ask('resource', 'download', film, '--project-id', board, '--url-only').get('downloadUrl') or ''
