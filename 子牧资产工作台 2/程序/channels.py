"""把一件事交给谁做。每个渠道只回答三件事：怎么发、成果在哪、对方有没有明说失败。"""
import base64, json, os, re, shutil, signal, subprocess, sys, tempfile, threading, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import system
from core import DATA, ENV, IMAGES, PROGRAM, Trouble, good, read, tool, which, write

CODEX = ['exec', '--ignore-user-config', '--skip-git-repo-check', '--sandbox', 'read-only', '-c', 'approval_policy="never"',
         '-c', 'features.shell_tool=false', '--color', 'never', '--json']
AGY_MODEL = os.environ.get('ZIMU_AGY_MODEL', '').strip()
AGY_WRITER = os.environ.get('ZIMU_AGY_WRITER', '').strip()     # 写文字用的谷歌模型
# 写提示词的 AI：都是调用电脑上装好的官方程序，用各家账号自己的额度，不接按量收费的接口。
# 画图另算：人物、场景、道具在资产页选；参考图调色和氛围跟着这里走，第三项空着的不会画图，见 drawer()。
AIS = {'codex': ('Codex', 'codex-text', 'codex-image'), 'agy': ('Gemini', 'agy-text', 'agy'), 'claude': ('Claude', 'claude-text', ''),
       'trae': ('豆包', 'trae-text', ''), 'kimi': ('Kimi', 'kimi-text', ''), 'buddy': ('DeepSeek', 'buddy-text', '')}
VIA = dict(codex='ChatGPT 账号', agy='谷歌账号', claude='Claude 账号', trae='TRAE 账号', kimi='Kimi 会员', buddy='微信登录')      # 花的是谁的额度
HIDDEN = ('claude',)          # 先藏起来的：选择、账号、安装、引导里都不出现，选过它的自动回到默认。想放回来，把这里清空就行
def shown(): return {k: v for k, v in AIS.items() if k not in HIDDEN}
SETTING = DATA / '设置.json'
# 三份选择各管各的：剧本这一步的文字和创意默认 Gemini（走反重力），预演分镜默认 Codex 画（最快最稳），其余默认 Codex
PICKS = dict(dict.fromkeys(('talk', 'boards', 'story'), ('talkAi', 'agy')), rough=('roughAi', 'codex'))
def who(step=''):
    name, usual = PICKS.get(step, ('ai', 'codex')); k = (read(SETTING) or {}).get(name)
    if k in shown(): return k
    return next((x for x in (usual, 'agy', 'codex', *(() if step == 'rough' else ('trae', 'kimi', 'buddy'))) if have(x)), usual)      # 默认的那个没装，就给装了的；预演分镜要会画图
def have(k):
    try: return bool(globals()[k]())
    except Trouble: return False
def drawer(k):
    """这个 AI 自己不会画图时，氛围图交给谁：Gemini 优先，没装就 Codex。"""
    return AIS[k][2] or ('codex-image' if have('codex') and not have('agy') else 'agy')
def choose(k, step=''):
    if k not in shown() or step == 'rough' and not AIS[k][2]: raise Trouble('没有这个 AI。')
    write(SETTING, dict(read(SETTING) or {}, **{PICKS.get(step, ('ai',))[0]: k}))
def model(k=None):
    """这个 AI 用哪个模型。空的就是推荐：Codex、Claude 用它们自己的默认，Gemini 用 AGY_WRITER。"""
    return ((read(SETTING) or {}).get('models') or {}).get(k or who()) or ''
LEVEL = dict(low='快', medium='标准', high='细致', xhigh='最细致')
def spell(slug):
    """把对方给的型号编号写成看得懂的全名：gemini-4-neon-medium → Gemini 4 Neon · 标准，claude-opus-5-5 → Claude Opus 5.5。"""
    m = re.fullmatch(r'((?:gemini|claude)-[a-z0-9.-]+?)(?:-(low|medium|high|xhigh))?(?:-\d{8})?(?:\[\w+\])?', slug or '')
    if not m: return ''
    name = re.sub(r'(?<=\d)-(?=\d)', '.', m[1]).replace('-', ' ')
    return ' '.join(w[:1].upper() + w[1:] for w in name.split()) + (' · ' + LEVEL[m[2]] if m[2] else '')
WORD = dict(deepseek='DeepSeek', glm='GLM', minimax='MiniMax', doubao='豆包', qwen='Qwen', hy3='混元 Hy3', hy4='混元 Hy4')
def nice(slug):
    """国内几家的型号编号写成人看的：deepseek-v4.1-flash → DeepSeek V4.1 Flash。"""
    return ' '.join(WORD.get(w.lower()) or w[:1].upper() + w[1:] for w in re.split(r'[-_\s]+', str(slug).split('/')[-1]) if w)
ROWS = DATA / '模型清单.json'
def stock(k, ask=True):
    """豆包、Kimi、DeepSeek 这三家能选的型号：问它们自己的程序，记在本机。登录后才有清单，没问到就用上次的。"""
    old = [tuple(r) for r in (read(ROWS) or {}).get(k) or []]
    if not ask or k == 'buddy' and old or os.environ.get('ZIMU_FAKE') == '1': return old
    try: out = subprocess.run([globals()[k](), *dict(trae=('debug', 'models'), kimi=('provider', 'list', '--json'), buddy=('--help',))[k]], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=25, env=ENV, stdin=subprocess.DEVNULL).stdout
    except (Trouble, OSError, subprocess.SubprocessError): return old
    try:
        if k == 'trae': rows = [(m.get('slug') or m.get('id'), m.get('display_name') or m.get('name') or '') for m in json.loads(out)['models'] if m.get('visibility') in (None, 'list')]
        elif k == 'kimi': rows = [(i, (m or {}).get('displayName') or '') for i, m in json.loads(out)['models'].items()]
        else: rows = [(i, '') for i in re.split(r'[,\s]+', re.search(r'supported:\s*\(([^)]+)\)', out)[1]) if re.match('deepseek|hy|glm|kimi|qwen|minimax', i)]      # 国内账号用不了的不列
    except (ValueError, KeyError, TypeError, AttributeError): return old
    rows = [(i, n if re.search('[A-Z一-龥]', n or '') else nice(n or i)) for i, n in rows if i]
    if rows and rows != old: write(ROWS, dict(read(ROWS) or {}, **{k: rows}))
    return rows or old
def pick(k):
    """真正交给它的型号。没选就用推荐：豆包要在 TRAE 的清单里认出豆包自己的那个，DeepSeek 同理，Kimi 用它自己的默认。"""
    if model(k) or k not in ('trae', 'buddy'): return model(k)
    rows = stock(k, False) or (stock(k) if k == 'trae' else [])
    return next((i for i, n in rows if re.search('doubao|豆包|seed' if k == 'trae' else '^deepseek', i + n, re.I)), '' if k == 'trae' else 'deepseek-v4.1-flash')
def codex_rows():
    home = Path(os.environ.get('CODEX_HOME') or Path.home() / '.codex')
    rows = [m for m in (read(home / 'models_cache.json') or {}).get('models', []) if m.get('visibility') == 'list' and m.get('slug')]
    return [(m['slug'], m.get('display_name') or m['slug']) for m in sorted(rows, key=lambda m: m.get('priority') or 999)]   # 排第一的就是 Codex 自己的默认
CLAUDE = ('', 'fable', 'opus', 'sonnet', 'haiku')
def claude_ids(ask=True):
    """Claude 只让选 Opus 这样的统称，实际是哪一代由它决定。启动时它会先报出型号，读到就停，不用额度；Claude 更新后重新问一次。"""
    if os.environ.get('ZIMU_FAKE') == '1': return {k: 'claude-%s-9-9' % (k or 'opus') for k in CLAUDE}
    f = DATA / 'Claude型号.json'; old = read(f) or {}
    try: path = Path(claude()).resolve(); key = '%s|%d' % (path, path.stat().st_mtime)
    except (Trouble, OSError): return old.get('ids') or {}
    if old.get('key') == key or not ask: return old.get('ids') or {}
    def one(k):
        p = stop = None
        try:
            p = subprocess.Popen([str(path), '-p', *(['--model', k] if k else []), '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--tools', '', '--safe-mode', '--strict-mcp-config', '--no-session-persistence'],
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env=ENV)
            stop = threading.Timer(15, p.kill); stop.start()
            p.stdin.write(json.dumps({'type': 'user', 'message': {'role': 'user', 'content': '好'}}, ensure_ascii=False) + '\n'); p.stdin.flush()
            for line in p.stdout:
                try: e = json.loads(line)
                except ValueError: continue
                if e.get('subtype') == 'init': return k, e.get('model') or ''
        except OSError: pass
        finally:
            if stop: stop.cancel()
            if p: p.kill(); p.wait()
        return k, ''
    with ThreadPoolExecutor(5) as pool: ids = {k: v for k, v in pool.map(one, CLAUDE) if v}
    if len(ids) == len(CLAUDE): write(f, dict(key=key, ids=ids))
    return ids or old.get('ids') or {}
def model_name(k):
    """界面上显示的名字，写到具体型号。选「推荐」时写它实际用的那个；对方没告诉我们的就只写 AI 的名字，不猜。"""
    m = model(k); known = (read(SETTING) or {}).get('labels') or {}
    if k == 'agy': return (spell(m) or known.get(m) or m) if m else google_writer_label()
    if k == 'claude': return spell(claude_ids(False).get(m, '')) or spell(m) or known.get(m) or (m and 'Claude ' + m.capitalize()) or 'Claude'
    if k in ('trae', 'kimi', 'buddy'):
        rows = stock(k, False); m = m or (pick(k) if k == 'buddy' or rows else '') or k == 'kimi' and rows and rows[0][0] or ''
        return dict(rows).get(m) or known.get(m) or nice(m) or AIS[k][0]
    rows = codex_rows(); return dict(rows).get(m) or known.get(m) or m or (rows[0][1] if rows else 'Codex')
IMAGE = {'agy': 'Nano Banana 3', 'codex-image': 'Image 2.6'}          # Nano Banana 的代数以谷歌命令行日志里报的 gemini-nano-banana-3 为准
def maker(channel, request=None):
    """这一次实际用的模型，记在任务上。"""
    if channel in ('libtv', 'jimeng'): s = (request or {}).get('settings') or {}; return s.get('name') or s.get('model') or label(channel)
    return IMAGE.get(channel) or next((model_name(k) for k, row in AIS.items() if row[1] == channel), channel)
def choose_model(k, name, show=''):
    if k not in AIS or name and not re.fullmatch(r'(?!-)[\w./:@\[\]-]{1,80}', name): raise Trouble('没有这个模型。')
    now = read(SETTING) or {}; write(SETTING, dict(now, models=dict(now.get('models') or {}, **{k: name}), labels=dict(now.get('labels') or {}, **({name: show} if show else {}))))
LIST = {}
# ZIMU-PERSON-models start
# 首次没有成功记录时，用这台工作台上次读到的可用型号。图片仍交给 Nano Banana。
_google_current = {'image': 'gemini-helium-low', 'text': 'gemini-helium-medium'}
_google_success = {}
_google_lock = threading.Lock()
_google_loading = False
_google_revision = time.time_ns()  # 每次启动有独立的版本号，没有到期时间。
_google_ids = None


def remember_google_model(j):
    # 启动时只用任务中心已经在读取的记录。正常出图不联网查型号，也不另存缓存文件。
    name = j.get('autoGoogleModel')
    if j.get('state') != '完成' or j.get('channel') not in ('agy', 'agy-text') or not name:
        return
    if not re.fullmatch(r'gemini-[\w.-]+', name):
        return
    lane = 'image' if j['channel'] == 'agy' else 'text'
    at = j.get('begin') or j.get('time') or 0
    if at > _google_success.get(lane, 0):
        _google_success[lane] = at
        _google_current[lane] = name


def google_override(lane):
    return AGY_MODEL if lane == 'image' else model('agy') or AGY_WRITER


def google_writer_label():
    selected = AGY_WRITER or _google_current['text']
    return spell(selected) or selected


def _load_google_models():
    global _google_loading, _google_revision, _google_ids
    ids = ()
    try:
        LIST['agy'] = []
        ids = tuple(k for k, _ in models('agy') if k.startswith('gemini-'))
    except (Trouble, OSError, subprocess.SubprocessError):
        pass
    finally:
        with _google_lock:
            # 即便查询失败，也结束本轮查询，不能让任务队列反复拉取列表。
            _google_ids = ids
            _google_revision += 1
            _google_loading = False


def preparing_google_models(j):
    global _google_loading
    # 只有已取得明确的零用量、零轮次型号错误回执的任务才能走到这里。
    if not j.get('rejectedGoogleModel') or os.environ.get('ZIMU_FAKE') == '1':
        return False
    if google_override('image' if j['channel'] == 'agy' else 'text'):
        return False
    with _google_lock:
        # 同一批遇到失效型号的任务复用一次查询。重启时列表为空，仍可恢复待处理的任务。
        if _google_ids is not None and j.get('googleRevision') != _google_revision:
            return False
        if not _google_loading:
            _google_loading = True
            threading.Thread(target=_load_google_models, daemon=True).start()
        return True


def google_model_args(j, lane):
    override = google_override(lane)
    rejected = j.get('rejectedGoogleModel')
    if rejected and override:
        raise Trouble('Gemini设置已改变，请确认型号后手动重试。')
    selected = override or _google_current[lane]
    if rejected:
        candidates = [name for name in (_google_ids or ()) if name != rejected]
        if not candidates:
            raise Trouble('Google暂时没有返回其他可用的Gemini型号，任务已停止。请稍后重试。')
        suffix = '-low' if lane == 'image' else '-medium'
        selected = next((name for name in candidates if name.endswith(suffix)), candidates[0])
    if not override:
        j['autoGoogleModel'] = selected
        j['googleRevision'] = _google_revision
    else:
        j.pop('autoGoogleModel', None)
    if lane == 'text':
        j['model'] = spell(selected) or selected
    return ['--model', selected]
# ZIMU-PERSON-models end
def models(k):
    """能选哪些模型，直接问对方，不写死；对方出新模型会自己多出来。"""
    if k == 'claude':
        ids = claude_ids(); full = {i: spell(ids.get(i, '')) for i in CLAUDE}
        return [('', '推荐（%s）' % (full[''] or '跟随 Claude 默认'))] + [(i, full[i] or 'Claude ' + i.capitalize()) for i in CLAUDE if i]
    if k == 'codex': rows = codex_rows(); return [('', '推荐（%s）' % (rows[0][1] if rows else '跟随 Codex 默认'))] + rows
    if k in ('trae', 'kimi', 'buddy'): rows = stock(k); now = pick(k) or (rows[0][0] if k == 'kimi' and rows else ''); return [('', '推荐（%s）' % (dict(rows).get(now) or nice(now or '') or '登录后显示'))] + rows
    if not LIST.get('agy'):
        try: out = subprocess.run([agy(), 'models'], capture_output=True, text=True, timeout=25, env=ENV, stdin=subprocess.DEVNULL).stdout
        except (OSError, subprocess.SubprocessError): out = ''
        rows = [m.groups() for m in re.finditer(r'^([\w.-]+)\t(.+?) \((\w+)\)$', out, re.M) if m[3].lower() in LEVEL]
        LIST['agy'] = [(i, spell(i) or '%s · %s' % (n, LEVEL[v.lower()])) for i, n, v in sorted(rows, key=lambda r: ([x[1] for x in rows].index(r[1]), list(LEVEL).index(r[2].lower())))]
    return [('', '推荐（%s）' % google_writer_label())] + LIST['agy']
def label(channel): return next((n for n, text, image in AIS.values() if channel == text), IMAGE.get(channel) or ('即梦' if channel == 'jimeng' else 'LibTV'))

def codex():
    path = which('codex')
    for p in ([path] if path else []) + [str(p) for p in sorted((Path.home() / '.codex/packages/standalone/releases').glob('*/bin/codex.exe'), key=lambda p: -p.stat().st_mtime)] * system.WIN + ['/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex']:
        if p and Path(p).exists(): return p
    raise Trouble('这台 Mac 没有找到 Codex，请先安装并登录。')
def claude():
    path = which('claude')
    if path: return path
    inside = sorted((Path.home() / 'Library/Application Support/Claude/claude-code').glob('*/*/claude.app/Contents/MacOS/claude'), key=lambda p: p.stat().st_mtime)
    if inside: return str(inside[-1])                                 # Claude App 自带的那一份
    raise Trouble('这台 Mac 没有找到 Claude，请先安装 Claude App。')
def agy():
    path = which('agy')
    if not path: raise Trouble('这台 Mac 没有找到 agy（谷歌命令行），请先安装并登录。')
    return path

def program(k, name, app):
    path = which(name)
    if not path: raise Trouble('这台 Mac 没有找到 %s，请先在「部署与预登录」里安装。' % app)
    return path
def trae(): return program('trae', 'traecli', 'TRAE（豆包）')
def kimi(): return program('kimi', 'kimi', 'Kimi')
def buddy(): return program('buddy', 'codebuddy', 'CodeBuddy（DeepSeek）')

def events(log):
    for line in log.splitlines():
        try: e = json.loads(line)
        except ValueError: continue
        if isinstance(e, dict): yield e

def keep(files, d):
    """把真正完整的图复制进任务文件夹，后面不再依赖对方的目录。"""
    out = []
    for f in sorted(files, key=lambda f: f.stat().st_mtime):
        if f.suffix.lower() not in IMAGES or not good(f): continue
        head = f.read_bytes()[:12]        # 扩展名可能和内容不符，按内容定
        ext = '.png' if head[:4] == b'\x89PNG' else '.jpg' if head[:2] == b'\xff\xd8' else '.webp' if head[:4] == b'RIFF' else f.suffix.lower()
        dst = d / ('成图%d%s' % (len(out) + 1, ext)); shutil.copyfile(f, dst); out.append(str(dst))
    return out or None

class CodexText:
    lane, limit, ai = 'text', 3, 'codex'
    def lead(self): return []
    def command(self, j, d):
        r = j['request']; (d / 'schema.json').write_text(json.dumps(r['schema'], ensure_ascii=False), 'utf-8')
        refs = [a for f in r['refs'] for a in ('-i', f)]
        m = pick(self.ai); return [globals()[self.ai](), *CODEX, *self.lead(), *(['-m', m] if m else []), '--ephemeral', *refs, '--output-schema', str(d / 'schema.json'), '-o', str(d / 'answer.json'), '-'], r['prompt']
    def collect(self, j, d, log):
        try: data = json.loads((d / 'answer.json').read_text('utf-8'))
        except (OSError, ValueError): return None
        return data if isinstance(data, dict) else None
    def said(self, j, d, log):
        return '\n'.join(str(e.get('message') or (e.get('error') or {}).get('message') or '') for e in events(log) if e.get('type') in ('error', 'turn.failed'))

def answer(value):
    """交稿应该是一个 JSON 对象；有的会包一层代码框。"""
    if isinstance(value, dict): return value
    m = re.search(r'\{.*\}', str(value or ''), re.S)
    try: data = json.loads(m[0]) if m else None
    except ValueError: return None
    return data if isinstance(data, dict) else None

class TraeText(CodexText):
    """豆包：走字节的 TRAE 命令行，和 Codex 同一套口令，用 TRAE 账号的额度。"""
    limit, ai = 2, 'trae'
    def lead(self): return ['--ignore-rules']
    def command(self, j, d): args, text = super().command(j, d); return args, '这是一次纯写作任务，不使用任何工具，不执行命令、不联网、不读写文件。\n' + text

def mend(v, s, top=True):
    """对方不会照格式核对的，这里核对一遍。小处缺的字补成空的，关键的没写或类型不对就当没写完。"""
    t = s.get('type')
    if t == 'object':
        if not isinstance(v, dict) or top and any(k not in v for k in s.get('required', [])): raise ValueError
        return {k: mend(v.get(k, '' if p.get('type') == 'string' and not p.get('enum') else [] if p.get('type') == 'array' else None), p, False) for k, p in s.get('properties', {}).items() if k in v or k in s.get('required', [])}
    if t == 'array':
        if not isinstance(v, list): raise ValueError
        return [mend(x, s.get('items') or {}, False) for x in v]
    if t == 'string':
        v = '' if v is None else v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)
        if s.get('enum') and v not in s['enum']: raise ValueError
        return v
    if t in ('integer', 'number'): v = float(v); return int(v) if t == 'integer' else v      # 写成 "3" 的也认
    return v
def fit(value, schema):
    data = answer(value)
    try: return mend(data, schema) if data else None
    except (ValueError, TypeError): return None
def shape(r): return '\n\n最后只交出一个 JSON 对象：不要代码框，不要解释，前后不加别的字。必须符合这个 JSON Schema，每一项都要写：\n' + json.dumps(r['schema'], ensure_ascii=False)
def small(f, i, d):
    """递给对方看的图：太大的、少见格式的先另存一份小的。"""
    f = Path(f); to = d / ('图%d%s' % (i, f.suffix.lower()))
    if f.suffix.lower() in ('.png', '.jpg', '.jpeg', '.webp') and f.stat().st_size <= 3_500_000: shutil.copyfile(f, to); return to
    to = d / ('图%d.jpg' % i); tool('thumb', f, to, 1600); return to
class KimiText:
    """Kimi 官方命令行，用 Kimi 会员的额度。除了看图，其他工具全部关掉。"""
    lane, limit = 'text', 2
    def command(self, j, d):
        r = j['request']; files = [small(f, i, d) for i, f in enumerate(r['refs'], 1)]; m = pick('kimi')
        (d / 'zimu.md').write_text('---\nname: zimu\ndescription: 只写字\ntools: [%s]\n---\n你是写作助手，只按要求写字，交出指定格式的数据。\n' % ('ReadMediaFile' if files else ''), 'utf-8')
        look = '先用 ReadMediaFile 逐张看完这些图片，再动笔：\n%s\n\n' % '\n'.join('图%d：%s' % (i, f) for i, f in enumerate(files, 1)) if files else ''
        return [kimi(), '-p', '--stdin', '--output-format', 'stream-json', '--agent-file', str(d / 'zimu.md'), *(['-m', m] if m else [])], look + r['prompt'] + shape(r)
    def words(self, log):
        for e in events(log):
            c = e.get('content') if e.get('role') == 'assistant' and not e.get('tool_calls') else None
            if c: yield c if isinstance(c, str) else ''.join(str(p.get('text') or '') for p in c if isinstance(p, dict))
    def collect(self, j, d, log): return next((x for x in (fit(w, j['request']['schema']) for w in reversed(list(self.words(log)))) if x), None)
    def said(self, j, d, log): return '\n'.join([str(e.get('error_message') or '') for e in events(log) if e.get('role') == 'meta'][-1:] + [w[:400] for w in self.words(log)][-1:])

def hand(args, text):
    """把要写的话交给 agy。Windows 的一条命令最多 3 万字，长剧本放不下，改从输入里递进去。"""
    if not system.WIN: return [agy(), '-p', text, *args], ''
    return [agy(), *args, '--input-format', 'stream-json', '-p', ''], json.dumps(dict(event='user', message=dict(role='user', content=text)), ensure_ascii=False) + '\n'
class AgyText:
    """反重力（谷歌命令行）写文字。和出图一样，只用会员自带额度。"""
    lane, limit = 'text', 2
    def command(self, j, d):
        r = j['request']; (d / 'schema.json').write_text(json.dumps(r['schema'], ensure_ascii=False), 'utf-8'); (d / 'agy.json').write_text('{"useG1Credits":false}')
        look = '先逐张查看这些图片，再动笔：\n%s\n' % '\n'.join('图%d：%s' % (i, f) for i, f in enumerate(r['refs'], 1)) if r['refs'] else ''
        text = '这是一次纯写作任务。除了查看下面列出的图片，不使用任何工具：不执行命令、不联网、不读写其他文件、不生成图片、不叫子代理。只交出指定格式的结构化数据。\n' + look + '\n' + r['prompt']
        return hand([*google_model_args(j, 'text'), '--output-format', 'stream-json', '--json-schema', str(d / 'schema.json'), '--print-timeout', '9m',
                '--settings', str(d / 'agy.json'), '--disable-slash-commands', *(['--add-dir', str(Path(r['refs'][0]).parent)] if r['refs'] else [])], text)
    def results(self, log): return [e['result'] for e in events(log) if e.get('event') == 'result' and isinstance(e.get('result'), dict)]
    def collect(self, j, d, log):
        for r in self.results(log):
            data = answer(r.get('structured_output')) or answer(r.get('response'))
            if data and all(k in data for k in j['request']['schema'].get('required', [])): return data
    def said(self, j, d, log): return '\n'.join(str(r.get('error') or '') + str(r.get('response') or '')[:400] for r in self.results(log))

class ClaudeText:
    """Claude 命令行写文字。用本机登录的账号；工具、插件、个人设置全部关掉，只写字。"""
    lane, limit = 'text', 2
    KIND = {b'\x89PNG': 'image/png', b'\xff\xd8\xff': 'image/jpeg', b'RIFF': 'image/webp', b'GIF8': 'image/gif'}
    def orders(self, r, d):
        """口令和要写进去的那一行。CodeBuddy 也用这一份，所以这里不碰 Claude 的程序。"""
        parts = []
        for i, f in enumerate(r['refs'], 1):
            data = Path(f).read_bytes(); kind = next((k for h, k in self.KIND.items() if data.startswith(h)), '')
            if not kind or len(data) > 3_500_000: tool('thumb', f, d / ('图%d.jpg' % i), 1600); data = (d / ('图%d.jpg' % i)).read_bytes(); kind = 'image/jpeg'
            parts += [dict(type='text', text='图%d：' % i), dict(type='image', source=dict(type='base64', media_type=kind, data=base64.b64encode(data).decode()))]
        line = json.dumps(dict(type='user', message=dict(role='user', content=parts + [dict(type='text', text=r['prompt'])])), ensure_ascii=False)
        return ['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--json-schema', json.dumps(r['schema'], ensure_ascii=False), '--tools', '', '--strict-mcp-config', '--no-session-persistence'], line + '\n'
    def command(self, j, d):
        args, line = self.orders(j['request'], d); return [claude(), '-p', *(['--model', model('claude')] if model('claude') else []), *args, '--safe-mode'], line
    def results(self, log): return [e for e in events(log) if e.get('type') == 'result']
    def collect(self, j, d, log):
        for r in self.results(log):
            data = None if r.get('is_error') else answer(r.get('structured_output')) or answer(r.get('result'))
            if data and all(k in data for k in j['request']['schema'].get('required', [])): return data
    def said(self, j, d, log): return '\n'.join(str(r.get('result') or '')[:400] + ' '.join(map(str, r.get('errors') or [])) for r in self.results(log))

class BuddyText(ClaudeText):
    """腾讯 CodeBuddy 命令行，微信登录。里面有 DeepSeek，也能换混元、GLM、Kimi。口令和 Claude 命令行一样。"""
    def command(self, j, d):
        if signed(buddy()) is False: raise Trouble('CodeBuddy（DeepSeek）还没有登录，这次没有写。请在「部署与预登录」里登录，或在左下角换一个 AI 写。')      # 没登录时它会一直挂着不退出，所以先问
        r = j['request']; args, line = self.orders(dict(r, prompt=r['prompt'] + shape(r)), d); return [buddy(), '-p', '--model', pick('buddy'), *args], line
    def collect(self, j, d, log):
        for r in reversed(self.results(log)):
            data = None if r.get('is_error') else fit(r.get('structured_output'), j['request']['schema']) or fit(r.get('result'), j['request']['schema'])
            if data: return data
ASKED = {}
def acp(path, *steps, wait=20, until=None):
    """CodeBuddy 没有查登录的口令，借它给编辑器用的标准接口（ACP）问。返回每一步的答复，不花额度。"""
    p = subprocess.Popen([path, '--acp'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding='utf-8', errors='replace', env=ENV, **system.apart()); got = {}
    stop = threading.Timer(wait, lambda: system.end(p.pid, getattr(signal, 'SIGKILL', signal.SIGTERM))); stop.daemon = True; stop.start()
    try:
        for i, (name, body) in enumerate((('initialize', dict(protocolVersion=1, clientCapabilities={})), *steps), 1):
            p.stdin.write(json.dumps(dict(jsonrpc='2.0', id=i, method=name, params=body)) + '\n'); p.stdin.flush()
            for line in p.stdout:
                e = next(events(line), {})
                if until: until(line)
                if e.get('id') == i and 'method' not in e: got[name] = e; break
            else: break
    except OSError: pass
    finally: stop.cancel(); system.end(p.pid, getattr(signal, 'SIGKILL', signal.SIGTERM)); p.wait()
    return got
def signed(path, fresh=False):
    """CodeBuddy 登录了没有，没问到返回 None。登录着的十分钟内不重复问。顺便记下这个账号能用的型号。"""
    if not fresh and time.time() - ASKED.get(path, 0) < 600: return True
    with tempfile.TemporaryDirectory(prefix='zimu-ask-', ignore_cleanup_errors=True) as d: r = acp(path, ('session/new', dict(cwd=d, mcpServers=[]))).get('session/new') or {}
    ok = True if isinstance(r.get('result'), dict) else False if re.search('auth', json.dumps(r.get('error')), re.I) else None
    ASKED[path] = time.time() if ok else 0
    mine = [(m['modelId'], m.get('name') or '') for m in ((r.get('result') or {}).get('models') or {}).get('availableModels') or [] if isinstance(m, dict) and m.get('modelId')] if ok else []
    if mine: write(ROWS, dict(read(ROWS) or {}, buddy=[(i, n or nice(i)) for i, n in mine]))
    return ok

class CodexImage(CodexText):
    """图固定存在 generated_images/<对话编号>/，编号在日志第一行，断线后也找得到。"""
    lane, limit = 'image', 1
    def command(self, j, d):
        r = j['request']; refs = [a for f in r['refs'] for a in ('-i', f)]
        text = ('只调用一次内置生图工具，生成一张图。不执行命令，不联网，失败也不重试。随附图片按顺序是图1、图2……\n' + r.get('rules', '')
                + ('\n画幅：%s' % r['ratio'] if r.get('ratio') and not r.get('keep') else '') + '\n提示词逐字使用，不改写、不补充：\n' + r['prompt'])
        return [codex(), *CODEX, *refs, '-'], text
    def collect(self, j, d, log):
        tid = next((e.get('thread_id') for e in events(log) if e.get('type') == 'thread.started'), None)
        folder = Path(os.environ.get('CODEX_HOME') or Path.home() / '.codex') / 'generated_images' / str(tid)
        return keep(list(folder.iterdir()), d) if tid and folder.is_dir() else None
    def said(self, j, d, log):
        return super().said(j, d, log) + '\n'.join(str((e.get('item') or {}).get('text') or '') for e in events(log))

class Agy:
    """谷歌命令行里的 Nano Banana。用会员自带额度，每次都明确关掉额外积分。
    图名带任务编号，所以就算进程断了、日志没写完，也能按图名找回来，绝不会认错图。"""
    lane, limit, most = 'image', 2, 3
    home = Path(os.environ.get('ZIMU_AGY_HOME') or Path.home() / '.gemini/antigravity-cli') / 'brain'
    def name(self, d): return 'zimu_%s_%s' % (d.parent.name[:12], d.name)
    def command(self, j, d):
        r = j['request']; files, lead = list(r['refs']), ''
        if len(files) > self.most:                                   # 对方一次最多收 3 张：前两张原样给，其余拼成一张带编号的图
            keepers, rest = files[:self.most - 1], files[self.most - 1:]; board = d / 'board.jpg'; tool('board', self.most, board, *rest)
            nums = range(self.most, len(files) + 1); files = keepers + [str(board)]
            lead = '附件说明：第 1、2 张附件就是图1、图2。第 3 张附件是一张对照表，每格左上角标着 %s，依次就是下文的 %s。对照表只用来看参考，成图是一张完整的单幅画面，不能出现格子、编号或拼图。\n' % ('、'.join('#%d' % n for n in nums), '、'.join('图%d' % n for n in nums))
        refs = ['%d. %s' % (i, f) for i, f in enumerate(files, 1)]
        text = '\n'.join(['请用 image-generator 子代理生成一张图，只生成一次，然后结束。不要读写其他文件，不要执行命令，不要联网，失败也不要重试。下面的参数和提示词原样交给子代理：',
                          'AspectRatio: ' + (r.get('ratio') or '1:1'), 'ImageName: ' + self.name(d)]
                         + (['ImagePaths（按顺序，全部带上）：'] + refs if refs else ['不带参考图。'])
                         + ['Prompt（逐字使用，不改写、不翻译、不增删）：', lead + (r['rules'] + '\n' if r.get('rules') else '') + r['prompt']])
        (d / 'agy.json').write_text('{"useG1Credits":false}')
        return hand([*google_model_args(j, 'image'), '--output-format', 'stream-json', '--print-timeout', '8m', '--settings', str(d / 'agy.json')], text)
    def collect(self, j, d, log): return keep(list(self.home.glob('*/' + self.name(d) + '*')), d)
    def early(self, d): return any(f.suffix.lower() in IMAGES and time.time() - f.stat().st_mtime > 4 for f in self.home.glob('*/' + self.name(d) + '*'))      # 四秒没再变，就是写完了
    def said(self, j, d, log):
        rows = [e['result'] for e in events(log) if e.get('event') == 'result' and isinstance(e.get('result'), dict)]
        return '\n'.join(str(r.get('error') or '') + str(r.get('response') or '') for r in rows)

def libtv():
    f = Path(ENV.get('ZIMU_LIBTV') or system.libtv())
    if not f.is_file(): raise Trouble('还没有安装 LibTV 命令行。')
    return str(f)
class LibTV:
    """LibTV 画布上的图片和声音。用 LibTV 积分，成果同时留在画布和本机。"""
    lane, limit = 'image', 2
    def command(self, j, d): return [sys.executable, '-B', str(PROGRAM / 'libtv_make.py'), str(d)], ''
    def collect(self, j, d, log):
        files = list((d / 'raw').glob('*')) if (d / 'raw').is_dir() else []
        return keep(files, d) if j['request']['kind'] == 'image' else [str(f) for f in files if f.stat().st_size > 4000] or None
    def fetch(self, j, d):
        """只找回成果，不会重新生成。"""
        if (d / 'node.json').exists() and not self.collect(j, d, ''): subprocess.run([*self.command(j, d)[0], '--fetch'], env=ENV, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=330)
    def failed(self, d): return read(d / 'failed.json')
    def said(self, j, d, log): return log

class Jimeng(LibTV):
    """即梦账号里的 Seedream。用即梦积分，价钱在确认窗里先报；原图自动收回，也留在即梦画布上。"""
    def command(self, j, d): return [sys.executable, '-B', str(PROGRAM / 'jimeng_make.py'), str(d)], ''

WRITERS = dict(codex=CodexText, agy=AgyText, claude=ClaudeText, trae=TraeText, kimi=KimiText, buddy=BuddyText)
class Fake:
    """测试用的假出图方，只在测试环境里启用。"""
    lane, limit = 'image', 1
    def command(self, j, d): return [sys.executable, str(PROGRAM / 'tests/fake.py'), str(d), json.dumps(j['request'], ensure_ascii=False)], ''
    def collect(self, j, d, log): return keep(list((d / 'raw').glob('*')), d) if (d / 'raw').is_dir() else None
    def said(self, j, d, log): return log
class FakeText(Fake):
    lane, limit = 'text', 3
    collect = CodexText.collect
