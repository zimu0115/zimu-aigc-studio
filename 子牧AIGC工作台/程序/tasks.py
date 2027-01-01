"""任务中心：每个任务一个文件夹、一个独立进程。提交前先记账；断了按账本接着看；可能已经扣额度的，绝不自动重发。"""
import hashlib, os, re, signal, subprocess, sys, threading, time
from pathlib import Path
import channels as people, system
from core import DATA, ENV, PROGRAM, Trouble, copy, read, write

LIVE = ('排队', '生成中')
FAILS = [('login', r'not logged in|login required|authentication required|please (?:log|sign) in|\b401\b|unauthorized|unauthenticated|failed to authenticate|session expired|please run /login|use /login|no model configured|没有本地.{0,12}登录|(?:尚未|还没有|没有|未)登录'),
         ('busy', r'no capacity available|model is overloaded|\boverloaded\b'),
         ('model', r'issue with the selected model|(?:unknown|invalid|unsupported) model|model.{0,80}(?:does not exist|not (?:found|supported|exist|available)|no access)'),
         ('quota', r'usage limit|session limit|weekly limit|hit your .{0,20}limit|limit reached|quota|rate.?limit|resource.?exhausted|\b429\b|\b402\b|insufficient.{0,20}(?:credit|balance)|额度.{0,6}(?:不足|用完|耗尽|上限)|余额不足|积分不足'),
         ('policy', r'content policy|safety system|safety filter|moderation|prohibited content|blocked by'),
         ('network', r'network|connection|timed? ?out|\b50[0234]\b|unavailable|stream disconnected')]
WHY = {'login': '账号没有登录，这次没有生成图片。请重新登录后再试。', 'quota': '当前账号的额度用完了，这次没有生成图片。等额度恢复，或换一个图片模型。',
       'policy': '内容被对方的安全规则拦下，没有生成图片。请调整提示词或参考图。', 'busy': '对方服务器暂时没有空位，没有生成图片，也没有扣额度。过一会儿再点一次。',
       'no_result': '对方已经答复，但没有给出图片或内容。可以直接再点一次。', 'error': '这次没有完成。可以直接再点一次。',
       'network': '发出后网络中断，还没收到结果，可能已经用掉一次额度。请先点「取回结果」，再决定要不要重新生成。'}

# ZIMU-PERSON-failure start
import json

# 只识别 Google 明确要求验证的返回。网络失败、额度不足和账号资格限制分开处理。
GOOGLE_VERIFY = 'Google账号需要验证，请在「全部任务」中点「去验证」。'

def google_verification(message):
    text = str(message or '').lower()
    return any(token in text for token in (
        'verify your account to continue', 'verify your account in your browser',
        'validation_required', 'google账号需要验证',
    ))


def google_model_error(message):
    text = str(message or '').lower()
    return 'invalid model selection' in text or 'not recognized as a known model' in text


def google_model_message(channel):
    if channel == 'agy':
        return 'Google不再支持当前Gemini型号。图片未提交，请检查可用型号后再试。'
    return '当前Gemini型号不可用。请在「文字处理」选择「推荐」或其他可用型号。'


def google_rejected_before_start(j, out, code):
    # 仅确认为启动前的型号校验错误才可以自动修正。缺回执、超时、已开始处理都不能重发。
    selected = j.get('autoGoogleModel')
    if not selected or j.get('rejectedGoogleModel') or not code.strip() or code.strip() == '0':
        return False
    try:
        event = json.loads(out)
    except ValueError:
        return False
    if not isinstance(event, dict) or event.get('event') != 'result':
        return False
    result = event.get('result')
    if not isinstance(result, dict) or result.get('status') != 'ERROR' or result.get('num_turns') != 0:
        return False
    usage = result.get('usage')
    if not isinstance(usage, dict) or usage.get('total_tokens') != 0 or any(usage.values()) or result.get('response'):
        return False
    error = str(result.get('error') or '')
    return google_model_error(error) and ('--model "' + selected + '"') in error
# ZIMU-PERSON-failure end
class Engine:
    pause = 12                                                       # 对方没空位时隔多久再试：先等一份，之后每次两份，最多 5 次
    def __init__(self, channels, root=None):
        self.root = Path(root or DATA / '任务'); self.root.mkdir(parents=True, exist_ok=True)
        self.channels = channels; self.lock = threading.RLock(); self.jobs = {}
        for d in self.root.iterdir():
            j = read(d / 'job.json')
            if j: self.jobs[j['id']] = j
            if j and j.get('channel')=='libtv' and j.get('step')=='sound' and j.get('state')=='待核对':
                self.restore_audio(j)

            # ZIMU-PERSON-restore start
            if j: people.remember_google_model(j)
            # ZIMU-PERSON-restore end
    def start(self):
        def loop():
            while True:
                try: self.tick()
                except Exception as e: print('任务中心：', repr(e), file=sys.stderr, flush=True)
                time.sleep(.4)
        threading.Thread(target=loop, daemon=True).start()

    def restore_audio(self, j):
        d=self.step(j)
        receipt=read(d/'audio-receipt.json') or {}
        if not receipt or receipt.get('task')!=j['id'] or not receipt.get('node') or receipt['node']!=(read(d/'node.json') or {}).get('node'): return
        digest=str(receipt.get('sha256',''))
        f=DATA/'素材'/str(receipt.get('file',''))
        if not re.fullmatch('[a-f0-9]{64}',digest) or f.parent!=DATA/'素材' or f.stem!=digest[:32] or f.suffix.lower() not in ('.wav','.mp3'): return
        try:
            if f.is_symlink() or not f.is_file() or hashlib.sha256(f.read_bytes()).hexdigest()!=digest:return
        except OSError:return
        j['result']=[str(f)]
        self.finish(j,'完成',why='已关联同一云端任务的本机音色。')
    def folder(self, j): return self.root / j['id']
    def step(self, j): return self.folder(j) / str(j['attempt'])
    def save(self, j): write(self.folder(j) / 'job.json', j)
    def get(self, jid):
        with self.lock: return dict(self.jobs[jid])
    def mark(self, jid, **more):
        with self.lock: j = self.jobs[jid]; j.update(more); self.save(j)
    def forget(self, names):
        """删掉的项目：它的任务记录一起清走，返回这些任务的文件夹。"""
        with self.lock: return [self.root / k for k in [k for k, j in self.jobs.items() if j.get('project') in names and j['state'] not in LIVE] if self.jobs.pop(k)]
    def find(self, **want):
        with self.lock: return sorted((dict(j) for j in self.jobs.values() if all(j.get(k) == v for k, v in want.items())), key=lambda j: j['time'])

    def hand(self, kind, request, ticket, **info):
        """交给你选的那个 AI（kind：text 写文字，image 画预演分镜和氛围）。中途换了 AI，已经发出的还是跟原来那次，不会重复发。"""
        mine = people.AIS[people.who('rough' if kind == 'image' and info.get('desk') == '剧本' else info.get('step', ''))]; mine = mine[1] if kind == 'text' else people.drawer(people.who('rough' if info.get('desk') == '剧本' else info.get('step', '')))
        for ch in dict.fromkeys(row[1 if kind == 'text' else 2] for row in people.AIS.values()):
            if hashlib.sha256((ch + '|' + ticket).encode()).hexdigest()[:16] in self.jobs: mine = ch
        return self.submit(mine, request, ticket, **info)

    def submit(self, channel, request, ticket, **info):
        """ticket 是「这一次确认」。同一次确认不管点几下、断几次，都是同一个任务。"""
        jid = hashlib.sha256((channel + '|' + ticket).encode()).hexdigest()[:16]
        with self.lock:
            if jid in self.jobs: return jid
            if channel=='libtv' and info.get('step')=='sound' and info.get('page'):
                for pending in self.jobs.values():
                    if pending.get('step')=='sound' and pending.get('page')==info['page'] and pending['state'] in (*LIVE, '待核对'):
                        raise Trouble('该音色还有任务未取回。请先查看原任务，避免重复扣费。')
            d = self.root / jid; d.mkdir(exist_ok=True); refs = []
            for i, r in enumerate(request.get('refs', []), 1):          # 参考图在提交时定格，之后改原图不影响这次
                dst = d / ('ref%d%s' % (i, Path(r).suffix.lower())); dst.unlink(missing_ok=True); copy(r, dst); refs.append(str(dst))
            j = dict(info, id=jid, channel=channel, model=people.maker(channel, request), ticket=ticket, request=dict(request, refs=refs), state='排队', why='', kind='', attempt=1, time=time.time())
            self.save(j); self.jobs[jid] = j
        return jid

    def tick(self):
        with self.lock:
            live = [j for j in self.jobs.values() if j['state'] in LIVE]
            for j in live:
                if j['state'] == '生成中': self.check(j)
            for j in sorted(live, key=lambda j: j['time']):
                ch = self.channels[j['channel']]
                if j['state'] != '排队' or j.get('after', 0) > time.time(): continue
                if sum(o['state'] == '生成中' and o['channel'] == j['channel'] for o in live) < ch.limit: self.launch(j)

    def launch(self, j):
        d = self.step(j); d.mkdir(exist_ok=True)
        if (d / 'started').exists(): j['state'] = '生成中'; j.setdefault('begin', time.time()); return self.save(j)   # 账本说发过了，就不再发
        # ZIMU-PERSON-models start
        if j.get('rejectedGoogleModel') and people.preparing_google_models(j): return
        # ZIMU-PERSON-models end
        try: args, text = self.channels[j['channel']].command(j, d)
        except Trouble as e: return self.finish(j, '失败', 'login', str(e))
        write(d / 'run.json', dict(args=args, input=text))
        j.update(state='生成中', begin=time.time()); self.save(j)
        subprocess.Popen([sys.executable, str(PROGRAM / 'runner.py'), str(d)], **system.apart(), env=ENV,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def alive(self, j):
        f = self.step(j) / 'started'
        try: pid = int(f.read_text() or 0); return pid if system.running(pid, ('runner.py', j['id']), f.stat().st_mtime) else 0
        except (OSError, ValueError): return 0
    def kill(self, j):
        pid = self.alive(j)
        if pid: system.end(pid, getattr(signal, 'SIGKILL', signal.SIGTERM))
    def block(self, j):
        """抢先占住“已发出”的位置。抢到了，说明确实还没发，之后也不可能再发。"""
        try: os.close(os.open(str(self.step(j) / 'started'), os.O_CREAT | os.O_EXCL | os.O_WRONLY)); return True
        except FileExistsError: return False
    def logs(self, j):
        out = []
        for name in ('out.log', 'err.log'):
            f = self.step(j) / name; out.append(f.read_text('utf-8', errors='replace') if f.exists() else '')
        return out

    def check(self, j, final=False):
        d = self.step(j); ch = self.channels[j['channel']]; now = time.time()
        if not (d / 'started').exists():
            if now - j['begin'] > 8 and self.block(j): self.finish(j, '未发送', '', '还没发出就中断了，没有用掉额度，可以直接再点一次。')
            return
        ended = (d / 'exit').exists()
        if not ended and not final:
            if now - j.get('looked', 0) < 1.5: return
            j['looked'] = now
            if self.alive(j):
                early = hasattr(ch, 'early') and ch.early(d) and ch.collect(j, d, '')            # 图已经完整写好：直接收下，不等对方的程序慢慢退出
                if early: self.kill(j); j['result'] = early; return self.finish(j, '完成')
                if now - j['begin'] <= j['request'].get('timeout', 900): return
                self.kill(j)                                        # 是我们停的，不看它留下的退出码：Windows 上会先记一个“出错”，其实说不清做没做成
            else: ended = (d / 'exit').exists()
        out, err = self.logs(j)
        result = ch.collect(j, d, out)                              # 不管进程怎么结束，先找成果，再判断对错
        if result: j['result'] = result; return self.finish(j, '完成')
        bad = ch.failed(d) if hasattr(ch, 'failed') else None               # 对方明确说没做成，原因已经写好
        if bad: return self.finish(j, '失败', bad['kind'], bad['why'])
        reason = (read(d/'download.json') or {}).get('why')
        if reason: return self.finish(j, '待核对', 'download', reason)
        code = (d / 'exit').read_text() if ended else ''
        said = (ch.said(j, d, out) + '\n' + err).lower()
        # ZIMU-PERSON-verify start
        if j['channel'] in ('agy', 'agy-text') and google_verification(said):
            for other in self.jobs.values():
                if other.get('channel')!=j['channel'] or other.get('state')!='排队': continue
                if other.get('attempt')!=1 or (self.step(other)/'started').exists(): continue
                self.finish(other, '失败', 'google_verify', '同一通道需要验证。这项还没发出，请验证后手动重试。')
            return self.finish(j, '失败', 'google_verify', GOOGLE_VERIFY)
        if j['channel'] in ('agy', 'agy-text') and google_model_error(said):
            if ended and not final and google_rejected_before_start(j, out, code):
                j.update(state='排队', kind='google_model', rejectedGoogleModel=j['autoGoogleModel'],
                         attempt=j['attempt'] + 1, after=0)
                return self.save(j)
            return self.finish(j, '失败', 'google_model', google_model_message(j['channel']))
        # ZIMU-PERSON-verify end
        writing = ch.lane == 'text'
        kind = next((k for k, p in FAILS if (writing or k != 'model') and re.search(p, said)), '')      # 选错模型只会发生在写文字
        # ZIMU-PERSON-limit start
        if j.get('rejectedGoogleModel') and kind == 'busy': return self.finish(j, '失败', kind)
        # ZIMU-PERSON-limit end
        # 只有两种情况自动再来一次：写稿（不出图）断了；出图方明确回答“没有空位”。
        if ended and (kind == 'busy' and not hasattr(ch, 'failed') and j['attempt'] < 5 or writing and kind in ('network', '') and j['attempt'] < 2):
            j.update(state='排队', attempt=j['attempt'] + 1, after=now + (self.pause * min(j['attempt'], 2) if kind == 'busy' else 2), kind=kind); return self.save(j)
        if writing and kind == 'model': return self.finish(j, '失败', kind, '你的%s账号用不了现在选的模型，这次没有写完。请在左下角换一个模型。' % people.label(j['channel']))
        if writing and kind in ('login', 'quota'):
            return self.finish(j, '失败', kind, '%s%s，这次没有写完。可以在左下角%s换一个 AI 写。' % (people.label(j['channel']), *(('还没有登录', '登录，或') if kind == 'login' else ('的额度用完了', ''))))
        if kind in ('login', 'quota', 'policy', 'busy'): return self.finish(j, '失败', kind)
        if writing: return self.finish(j, '失败', kind or 'no_result', '没有写完，可以直接再试一次。')
        if not code or kind == 'network': return self.finish(j, '待核对', 'network')
        self.finish(j, '失败', 'no_result' if code == '0' else 'error')

    def finish(self, j, state, kind='', why=None):
        j.update(state=state, kind=kind, why=why if why is not None else WHY.get(kind, ''), end=time.time())
        # ZIMU-PERSON-private start
        if state == '完成' and j.get('autoGoogleModel'): people.remember_google_model(j)
        if kind == 'google_verify':
            j.pop('said', None)
            return self.save(j)
        # ZIMU-PERSON-private end
        if state == '失败': j['said'] = self.channels[j['channel']].said(j, self.step(j), self.logs(j)[0])[-400:]
        self.save(j)

    def stop(self, jid):
        with self.lock:
            j = self.jobs[jid]; ch = self.channels[j['channel']]
            if j['state'] == '排队': self.finish(j, '已取消', '', '没有发出，也没有用掉额度。')
            elif j['state'] == '生成中':
                if self.block(j): self.finish(j, '已取消', '', '没有发出，也没有用掉额度。'); return dict(j)
                self.kill(j); d = self.step(j); result = ch.collect(j, d, self.logs(j)[0])
                if result: j['result'] = result; self.finish(j, '完成')
                elif ch.lane == 'image': self.finish(j, '待核对', 'network', '已停止跟进。可能已经提交，不会自动重发。')
                else: self.finish(j, '已取消', '', '已停止。')
            return dict(j)

    def look(self, jid):
        """待核对的任务再找一次成果，只看不发。"""
        j = self.get(jid); ch = self.channels[j['channel']]
        if hasattr(ch, 'fetch') and j['state'] in ('待核对', '已取消'):          # 成果还在对方那里：先取回来，这一步可能要几秒，不能占着锁
            try: ch.fetch(j, self.step(j))
            except (OSError, subprocess.SubprocessError): pass
        with self.lock:
            j = self.jobs[jid]
            if j['state'] in ('待核对', '失败', '已取消') and self.channels[j['channel']].lane != 'text':
                for n in range(j['attempt'], 0, -1):
                    d = self.folder(j) / str(n)
                    if not d.is_dir(): continue
                    log = (d / 'out.log').read_text('utf-8', errors='replace') if (d / 'out.log').exists() else ''
                    found = self.channels[j['channel']].collect(j, d, log)
                    if found: j['result'] = found; self.finish(j, '完成'); break
                    bad = ch.failed(d) if hasattr(ch, 'failed') and j['state'] == '待核对' else None
                    if bad: self.finish(j, '失败', bad['kind'], bad['why']); break
                    reason = (read(d/'download.json') or {}).get('why')
                    if reason and n==j['attempt'] and j['state']=='待核对':
                        self.finish(j, '待核对', 'download', reason)
            return dict(j)

    def wait(self, jid, note=lambda text: None):
        told = None
        while True:
            j = self.get(jid)
            if j['state'] not in LIVE: return j
            state = (j['state'], j['attempt'])
            if state != told:
                told = state
                # ZIMU-PERSON-progress start
                if j.get('kind') == 'google_model' and j.get('rejectedGoogleModel'):
                    note('Gemini型号已更新，继续本次任务' if j['state'] == '生成中' else '正在更新可用的Gemini型号')
                    continue
                # ZIMU-PERSON-progress end
                if j['state'] == '生成中': note('已发出' if j['attempt'] == 1 else '第%d次尝试' % j['attempt'])
                elif j['attempt'] > 1: note('对方服务器没有空位，正在等位，轮到就自动继续' if j['kind'] == 'busy' else '连接断了，正在重写')
                else: note('排队中')
            time.sleep(.25)
