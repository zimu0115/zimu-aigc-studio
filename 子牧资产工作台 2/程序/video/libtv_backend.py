"""LibTV canvas adapter. Only the official CLI handles login credentials."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse

sys.path.append(str(Path(__file__).resolve().parents[1]))
import system
import reference_media
import libtv_models


def cli():
    for path in (Path(os.environ.get('ZIMU_LIBTV') or '/nonexistent'), system.libtv(), Path('/opt/homebrew/bin/libtv'), Path('/usr/local/bin/libtv')):
        if path.is_file() and os.access(path, os.X_OK):
            return str(path)
    raise ValueError('这台电脑还没装LibTV命令行工具，装好后点「刷新」。')


class Slow(ValueError):
    """等太久。命令可能已经生效，只能去查，不能重发。"""


class Watermark(ValueError):
    """下载时写的水印状态和账号会员状态不一致。"""


def command(*args, timeout=40, output=True):
    try:
        result = subprocess.run([cli(), *args], cwd=str(Path(__file__).parent), stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout, text=True)
    except subprocess.TimeoutExpired:
        raise Slow('LibTV响应超时，请先核对画布状态。') from None
    except OSError:
        raise ValueError('无法运行LibTV CLI，请检查安装。') from None
    if result.returncode < 0: time.sleep(3)   # 命令行是被系统强制停掉的：多半软件自己也正在被关，先别急着记成失败，重开后才能接着做
    if result.returncode:
        reason = result.stderr + result.stdout
        if re.search('fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ENETUNREACH|ENETDOWN|EHOSTUNREACH|EAI_AGAIN|ETIMEDOUT|UND_ERR', reason):
            raise ValueError('连不上LibTV，请检查网络。')
        if re.search('未登录|登录失效|401|重新登录', reason):
            raise ValueError('请先登录LibTV，再刷新账号。')
        if args[0]=='download' and re.search(r'unknown (?:option|flag)|unrecognized arguments|不支持的参数', reason, re.I):
            raise ValueError('本机LibTV版本不支持此次下载参数。请更新命令行后取回原任务。')
        if args[0]=='download' and re.search('水印|watermark', reason):
            raise Watermark('下载时的水印设置与LibTV会员状态不一致。')
        if re.search('余额不足|积分不足|额度不足', reason):
            raise ValueError('LibTV可用额度不足，请在平台查看。')
        if re.search('合规|审核|真人', reason):
            raise ValueError('请在LibTV画布查看素材审核提示。')
        size = re.search(r'(图片|音频|视频|文件)[^\n]{0,12}不能超过\s*\d+\s*MB', reason)
        if size:
            raise ValueError('素材太大，LibTV不收：'+size[0]+'。')
        if re.search('权限|403|会员', reason):
            raise ValueError('当前账号没有相应权限，请确认LibTV账号、画布及模型。')
        if result.returncode > 0: time.sleep(3)   # 认不出原因：Windows 上被强制停掉没有专门的记号，也会走到这里，同样先等一下
        # Never relay raw CLI logs, which may contain credentials or signed URLs.
        raise ValueError('LibTV未完成操作，请检查网络及画布中的提示。')
    if not output:
        return
    try:
        return json.loads(result.stdout)
    except ValueError:
        for line in reversed(result.stdout.splitlines()):
            try:
                return json.loads(line)
            except ValueError:
                continue
        raise ValueError('LibTV未返回可识别的记录，请检查画布。') from None


def download_original(node, pid, folder, marked, timeout=300):
    """取回做好的原件，不会重新生成。官方程序要求写明带不带水印，写错了会拒绝：
    会员状态和本机记的对不上，就换另一种再取一次；官方以后去掉这个参数，就不带它再取。"""
    get = lambda *flags: command('download', '-n', node, '-p', pid, '-o', str(folder), *flags, output=False, timeout=timeout)
    mark = lambda v: ('--watermark', str(bool(v)).lower())
    try: return get(*mark(marked))
    except Watermark: return get(*mark(not marked))
    except ValueError as exc:
        if '不支持此次下载参数' not in str(exc): raise
        return get()


def light(path, most=19 << 20):
    """LibTV 单张图最大 20MB，高清超分后的图常常超过：上传前另存一份高质量 JPG，原图不动。"""
    path = Path(path)
    if path.stat().st_size <= most: return path
    small = Path(tempfile.mkdtemp(prefix='zimu-up-'))/(path.stem[:40]+'.jpg')
    for extra in ((95,), (88,), (88,4096), (80,3072)):
        system.jpeg(path, small, *extra)
        if small.is_file() and small.stat().st_size <= most: return small
    raise ValueError('这张图太大（超过20MB），也没能自动压小：'+path.name)


def account():
    info = command('account', 'info', timeout=18)
    active = info.get('activeAccount') or {}
    user = info.get('user') or {}
    identity = user.get('uuid') or user.get('id')
    account_id = active.get('accountId')
    if not identity or account_id is None:
        raise ValueError('未能识别LibTV账号，请重新登录。')
    label = str(active.get('accountName') or '个人空间')
    nick = user.get('nickname')
    if nick and nick != label:
        label = str(nick) + ' · ' + label
    member = active.get('memberAccount') or {}
    team = str(info.get('teamId') or active.get('teamId') or 0)
    if not team.isdecimal():
        raise ValueError('无法识别当前团队空间。')
    return {'id': str(identity)+'/'+str(account_id)+'/'+team, 'name': label, 'team': team,
            'verifiedVip': member.get('effective') is True and (member.get('accountLevel') or 0) > 0}


def canvas_item(raw):
    if not isinstance(raw, dict):
        return None
    data = raw.get('projectMeta') or raw.get('project') or raw
    uid = str(data.get('uuid') or data.get('projectUuid') or '')
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{5,127}', uid):
        return None
    return {'id': uid, 'name': str(data.get('name') or data.get('projectName') or data.get('title') or uid)}


def node_key(data, default):
    if isinstance(data, dict):
        return str(data.get('newNodeKey') or data.get('nodeKey') or data.get('nodeId') or default)
    return default


def node_state(node, pid):
    """节点数据、任务信息、状态。LibTV用数字表示状态：0排队 1生成中 2成功 3失败 4超时。"""
    info = command('node',node,'-p',pid)
    if isinstance(info,list): info = info[0] if info else {}
    item = info.get('node') or info
    data = item.get('data') or item
    task = data.get('taskInfo') if isinstance(data.get('taskInfo'),dict) else {}
    raw = task.get('status') if task.get('status') is not None else data.get('status')
    status = '' if raw is None else str(raw).lower()
    return data, task, {'0':'pending','1':'running','2':'success','3':'failed','4':'expired'}.get(status,status)


def open_page(url):
    """官方页面用你平时用的浏览器打开。"""
    system.launch(url)


class LibTV:
    def __init__(self, workflow):
        self.owner = workflow
        self.a = workflow.a
        self.operation = threading.Lock()
        self.canvas_write = threading.Lock()
        self.login_process = None
        self.choices = {}

    def login(self):
        with self.operation:
            if self.login_process and self.login_process.poll() is None:
                raise ValueError('登录已在进行，请在浏览器里完成登录。')
            proc = subprocess.Popen([cli(), 'login', 'web'], stdin=subprocess.DEVNULL,
                                    stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
            self.login_process = proc
            event = threading.Event()
            urls = []
            def listen():
                try:
                    for line in proc.stderr:
                        for url in re.findall(r'https://[^\s\x1b<>"\u3000]+', line):
                            parts = urllib.parse.urlsplit(url)
                            callback = urllib.parse.parse_qs(parts.query).get('callback_url', [''])[0]
                            if (parts.hostname in {'www.liblib.tv','liblib.tv','www.libtv.com','libtv.com','www.liblib.art'}
                                    and urllib.parse.urlsplit(callback).hostname in ('127.0.0.1','localhost')):
                                urls.append(url)
                                event.set()
                finally:
                    event.set()
                    proc.wait()
            threading.Thread(target=listen, daemon=True).start()
            def expire():
                if proc.poll() is None:
                    proc.terminate()
            timer = threading.Timer(300, expire)
            timer.daemon = True
            timer.start()
            event.wait(10)
            if not urls or proc.poll() is not None:
                expire()
                raise ValueError('未取得官方登录链接，请检查CLI版本和网络后重试。')
            try:
                open_page(urls[0])
            except Exception:
                expire()
                raise
            return {'ok': True}

    def binding(self, pid):
        return self.a.STORE.data.get('libtvBindings', {}).get(pid)

    def api(self, op, body):
        pid = body.get('project')
        self.a.STORE.project(pid)
        if op == 'login':
            if body.get('confirm') is not True:
                raise ValueError('请确认前往官方页面登录。')
            return self.login()
        if op == 'open':
            job = self.a.STORE.data['jobs'].get(body.get('job')) if body.get('job') else None
            canvas = job.get('canvas') if job and job['project']==pid else self.binding(pid)
            if not canvas:
                raise ValueError('请先选择画布。')
            open_page('https://www.liblib.tv/canvas?projectId='+urllib.parse.quote(canvas['id'],safe=''))
            return {'ok': True}
        if op == 'login-state':
            return {'waiting': self.login_process is not None and self.login_process.poll() is None}
        if op == 'ensure':
            return self.ensure(pid, max(1,min(20,int(body.get('rows',1)))))
        if op not in ('info','list','bind','create'):
            raise ValueError('未知LibTV操作。')
        acc = account()
        current = self.binding(pid)
        if op == 'info':
            return {'account':acc, 'canvas':current if current and current['account']==acc['id'] else None,
                    'previous':(current or {}).get('id'),'different':bool(current and current['account']!=acc['id'])}
        if body.get('account') != acc['id']:
            raise ValueError('LibTV账号已变化，请刷新后再选择。')
        if op == 'list':
            page = max(1,min(10000,int(body.get('page',1))))
            result = command('project','list','-p',str(page),'-s','30','--team-id',acc['team'])
            raw = result.get('projectMetaList') or result.get('projects') or result.get('list') or []
            items = [c for c in map(canvas_item,raw) if c]
            if raw and not items:
                raise ValueError('无法读取画布编号，请检查CLI版本。')
            with self.operation:
                for item in items:
                    self.choices[(acc['id'],item['id'])] = item
            return {'items':items, 'more':page*30<int(result.get('total',0) or 0)}
        with self.operation:
            if body.get('previous') != (self.binding(pid) or {}).get('id'):
                raise ValueError('当前绑定已更新，请先刷新。')
            if op == 'create':
                name = str(body.get('name') or '').strip()
                if body.get('confirm') is not True or not name or name.startswith('-') or len(name)>60:
                    raise ValueError('请确认新画布名称，长度为1至60字，不能以短横线开头。')
                try:
                    created = command('project','create',name,'--team-id',acc['team'])
                    item = canvas_item(created) or canvas_item(created.get('data'))
                    if not item:
                        raise ValueError()
                except (ValueError,AttributeError):
                    raise ValueError('新建结果待确认，请先刷新已有画布列表，避免重复创建。') from None
                item['name'] = name
            else:
                item = self.choices.get((acc['id'],body.get('canvas')))
                if not item:
                    raise ValueError('请刷新列表，重新选择画布。')
            binding = dict(item,account=acc['id'],accountName=acc['name'])
            with self.a.STORE.lock:
                self.a.STORE.data.setdefault('libtvBindings',{})[pid]=binding
                self.a.STORE.save()
            return {'canvas':binding}

    def ensure(self, pid, rows):
        """资产页要用画布：同一个项目永远用同一张，还没有就按项目名新建。顺便留出几行位置。"""
        acc = account()
        with self.operation:
            canvas = self.binding(pid)
            if canvas and canvas['account'] != acc['id']:
                raise ValueError('这个项目的画布属于另一个LibTV账号，请先在视频页重新选择画布。')
            if not canvas:
                name = re.sub(r'^-+','',str(self.a.STORE.project(pid)['name'])).strip()[:60] or '新项目'
                try:
                    created = command('project','create',name,'--team-id',acc['team'])
                    canvas = canvas_item(created) or canvas_item(created.get('data'))
                    if not canvas: raise ValueError()
                except (ValueError,AttributeError):
                    raise ValueError('新建画布没有得到确认，请在视频页的LibTV画布里查看并选择，避免重复创建。') from None
                canvas = dict(canvas,name=name,account=acc['id'],accountName=acc['name'])
            with self.a.STORE.lock:
                self.a.STORE.data.setdefault('libtvBindings',{})[pid] = canvas
                line = self.a.STORE.data.setdefault('libtvNextRow',{}).get(canvas['id']+'/资产',0)
                self.a.STORE.data['libtvNextRow'][canvas['id']+'/资产'] = line+rows
                self.a.STORE.save()
        # 资产都排在画布左半边，视频在右半边，互不压住
        return {'canvas':{'id':canvas['id'],'name':canvas['name'],'x':-1200,'y':line*700,'vip':acc['verifiedVip']}}

    def validate(self, body, counts, media):
        canvas = self.binding(body['project'])
        if not canvas or body.get('canvasId') != canvas['id'] or body.get('accountId') != canvas['account']:
            raise ValueError('请登录LibTV并为这个项目选择画布。')
        if account()['id'] != canvas['account']:
            raise ValueError('账号已变化，请刷新并重新选择画布。')
        return dict(canvas,**libtv_models.validate(command,body,counts,media))

    def check(self, pid, canvas):
        if (self.binding(pid) or {}).get('id')!=canvas['id'] or account()['id']!=canvas['account']:
            raise ValueError('画布或账号已变化，请重新确认生成。')

    def create_node(self, job):
        a = self.a
        jid = job['id']
        canvas = job['canvas']
        pid = canvas['id']
        update = self.owner.update
        with self.canvas_write:
            self.check(job['project'],canvas)
            doc = a.read_json(Path(job['out'])/'.request.json')
            media = doc['media']
            # Leave existing canvas content in place and add new rows below it.
            listing = command('node','list','-p',pid)
            nodes = listing.get('nodes') if isinstance(listing,dict) else listing
            if isinstance(nodes,dict): nodes = list(nodes.values())
            bottom = 0
            for existing in nodes or []:
                if not isinstance(existing,dict): continue
                pos = existing.get('position') or existing
                if isinstance(pos,dict) and isinstance(pos.get('y'), (int,float)):
                    bottom = max(bottom, int(pos['y']//580)+2)
            if not bottom and nodes: bottom = len(nodes)+1   # 新版CLI不返回位置，就往下多留几行，不盖住已有内容
            with a.STORE.lock:
                row = max(bottom,a.STORE.data.setdefault('libtvNextRow',{}).get(pid,0))
                a.STORE.data['libtvNextRow'][pid] = row+max(1,(len(media)+3)//4)+1
                a.STORE.save()
            y = str(row*580)
            upstream = []
            for index,m in enumerate(media):
                update(jid,status='connecting',message='正在准备LibTV参考素材 %d/%d'%(index+1,len(media)))
                if reference_media.fingerprint(m['path'])!=m['sha256']:
                    raise ValueError('素材发生变化，请重新确认。')
                cache_key = '/'.join((canvas['account'],pid,m['sha256']))
                key = a.STORE.data.get('libtvUploads',{}).get(cache_key)
                if key and key not in upstream:
                    # An unavailable old node must not silently trigger another upload.
                    try:
                        command('node',key,'-p',pid)
                    except ValueError:
                        raise ValueError('无法读取已上传的'+m['label']+'，请检查原画布或换一张画布。') from None
                else:
                    name = '【参考】'+m['label']+' · '+jid[:8]
                    result = command('upload',name,'-p',pid,'-f',str(light(m['path'])) if m['kind']=='image' else m['path'],'-t',m['kind'],
                                     '--x',str((index%4)*450),'--y',str(int(y)+(index//4)*580),timeout=600)
                    key = node_key(result,name)
                    with a.STORE.lock:
                        a.STORE.data.setdefault('libtvUploads',{})[cache_key]=key
                        a.STORE.save()
                upstream.append(key)
            name = '【视频】'+job['title'][:24]+' · '+jid[:8]
            args = ['node','--x',str(min(len(media),4)*450+160),'--y',y,'create',name,'-p',pid,'-t','video',
                    '--prompt',job['submittedPrompt'],'-s','model='+job['model']]
            for field,value in canvas['params'].items():
                args.extend(['-s',field+'='+str(value)])
            for key in upstream:
                args += ['--left',key]
            update(jid,status='connecting',message='正在创建LibTV视频节点',libtvInputs=upstream,nodeName=name)
            result=command(*args,timeout=90)
            node=node_key(result,name)
            self.check(job['project'],canvas)
            # Persist the destination before the sole billable CLI call. Recovery is read-only.
            update(jid,remoteTaskId=node,status='running',message='已交给LibTV生成，正片一般要5到10分钟')

    def run(self, job, create):
        jid = job['id']
        pid = job['canvas']['id']
        update = self.owner.update
        if create:
            self.create_node(job)
            # 新版CLI会一直等到出片才返回；等久了不算失败，转去查询原节点。这一步不占画布的锁，两条可以同时出。
            node = job['remoteTaskId']
            try: command('node',node,'-p',pid,'--run',timeout=1800,output=False)
            except Slow: pass
            except ValueError:   # 断网、软件被关掉都会走到这里：先看画布上是不是已经在生成，是就接着等，绝不重发
                state = None
                for wait in (0,6,20):
                    time.sleep(wait)
                    try: state = node_state(node,pid)[2]; break
                    except ValueError: pass
                if state not in ('running','pending','queued','processing','generating','success','succeeded','completed','done','failed','expired'): raise
        current=account()
        if current['id'] != job['canvas']['account']:
            raise ValueError('请登录提交时使用的LibTV账号，原任务未重发。')
        marked=not current['verifiedVip']   # 会员无社区水印、非会员有；最终以LibTV服务端判定为准
        node = job['remoteTaskId']
        out = Path(job['out'])
        stem = self.a.safe_name(job['title'])+'-v%02d'%job['version']
        deadline = time.monotonic()+7200
        update(jid,status='running',message='等待LibTV画布返回视频',error='')
        misses = 0
        while time.monotonic()<deadline:
            saved = next((out/(stem+suffix) for suffix in ('.mp4','.mov','.m4v','.webm')
                          if (out/(stem+suffix)).is_file()),None)
            if saved:
                self.owner.register_video(job,{'id':node,'model':job['model'],'status':'succeeded'},saved)
                return
            # Download by node ID, never from an arbitrary URL in a prompt or an upstream node.
            data, task, status = node_state(node,pid)
            if status in ('failed','error','cancelled','canceled','expired'):
                update(jid,status='failed',message='LibTV生成未完成',error=str(task.get('failedReason') or '请打开画布查看本次任务的具体提示。')[:600])
                return
            ready = bool(data.get('url') or data.get('videoUrl')) or status in ('success','succeeded','completed','done')
            if not ready and status in ('running','pending','queued','processing','generating'):
                if task.get('progressPercent'): update(jid,message='LibTV正在生成 %d%%'%task['progressPercent'])
                time.sleep(15)
                continue
            if ready:
                update(jid,status='collecting',message='正在把视频保存到本地')
            folder=out/'.libtv-result'
            folder.mkdir(exist_ok=True)
            try:
                download_original(node, pid, folder, marked, timeout=600)
            except ValueError as exc:
                if ready: raise ValueError('云端生成已完成，下载失败。请继续查询原任务，不要重新生成。'+str(exc)) from None
                if '登录' in str(exc) or '权限' in str(exc):
                    raise
                misses+=1
                if misses>=60:
                    raise ValueError('暂时没有可下载的视频，请查看LibTV画布后继续查询。')
                time.sleep(30)
                continue
            files=[f for f in folder.iterdir() if f.is_file() and not f.is_symlink()
                   and f.suffix.lower() in ('.mp4','.mov','.m4v','.webm') and f.stat().st_size]
            if len(files)!=1:
                raise ValueError('未取得唯一的视频文件，请先查看画布。')
            target=out/(stem+files[0].suffix.lower())
            if target.exists():
                raise ValueError('本地已有同名视频，请查看生成记录。')
            files[0].rename(target)
            self.owner.register_video(job,{'id':node,'model':job['model'],'status':'succeeded'},target)
            return
        raise ValueError('查询已超时，可稍后继续查询原画布。')
