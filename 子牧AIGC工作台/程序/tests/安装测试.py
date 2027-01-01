"""软件检查与安装：版本比较、出错的说法、停止、只演一遍的安装和引导。不联网，不碰真的软件。"""
import os, sys, tempfile, threading, time
from pathlib import Path
sys.path.append(str(Path(__file__).resolve().parent)); import plat
T = tempfile.mkdtemp(prefix='zimu-kit-'); os.environ.update(ZIMU_HOME=T, ZIMU_KIT_FAKE='1', ZIMU_KIT_FAIL='codex', ZIMU_FAKE='1'); sys.path.insert(0, str(Path(__file__).resolve().parent.parent)); sys.dont_write_bytecode = True
import channels, kit, update
from core import Trouble
bad = []
def ok(name, yes): print('通过' if yes else '没过', name); yes or bad.append(name)
def err(f, *a):
    try: f(*a); return ''
    except Trouble as e: return str(e)
ok('版本比较', kit.newer('1.10.0', '1.9.9') and not kit.newer('1.2', '1.2.0') and not kit.newer('', '1') and kit.newer('v1.2.1', '1.2.0-beta'))
ok('出错说人话', '网络' in kit.reason('curl: (6) Could not resolve host') and '空间' in kit.reason('No space left on device') and '不完整' in kit.reason('checksum mismatch'))
ok('不认识的软件不装', '没有' in err(kit.install, dict(id='rm'), print))
said = []; r = kit.install(dict(id='agy'), said.append); ok('装好能认出来', r['here'] and r['login'] is False and said)
ok('装失败能说原因，还能再试', '重试' in err(kit.install, dict(id='codex'), lambda t: 0) and 'codex' not in kit.RUNNING)
r = kit.one('pins'); ok('找图是自带的，不用装，只要登录', r['here'] and r['size'] == 0 and r['login'] is False)
kit.login('pins', None); a = kit.one('pins')['login']; kit.logout('pins'); ok('Pinterest 能登录也能退出', a is True and kit.one('pins')['login'] is False)
ok('别的软件不能从这里退出', '它自己' in err(kit.logout, 'agy'))
kit.login('agy', None); ok('登录后变绿', kit.one('agy')['login'] is True)
kit.begin('codex'); threading.Timer(1, kit.stop, ['codex']).start(); t = time.time(); why = err(kit.shell, 'codex', plat.SLEEP, lambda t: 0); kit.RUNNING.clear(); ok('安装能中途停下', why == '已停止。' and time.time() - t < 5)
kit.begin('codex'); ok('同一个不会装两遍', '不用重复' in err(kit.begin, 'codex')); kit.RUNNING.clear()
ok('有任务时不更新', '等它做完' in err(kit.update, dict(id='agy'), print, lambda: True) and '还没有下载好' in err(update.apply, lambda: True))
real = channels.have; channels.have = lambda k: k == 'agy'; ok('没装 Codex，它的活自动给 Gemini', channels.who() == 'agy'); channels.have = lambda k: True; ok('装了 Codex 就还是它', channels.who() == 'codex'); channels.have = real
for how, p in (('brew', '/opt/homebrew/Caskroom/antigravity-cli/1/agy'), ('npm', '/opt/homebrew/lib/node_modules/@openai/codex/bin/codex.js'), ('own', T + '/.local/bin/claude')): ok('认得出是怎么装的：' + how, kit.source('agy', p)[0] == how)
channels.write(channels.SETTING, dict(ai='claude', talkAi='claude')); ok('Claude 藏好了，选过它的回到默认', 'claude' not in kit.KITS and 'claude' not in channels.shown() and channels.who() != 'claude' and channels.who('talk') == 'agy' and err(channels.choose, 'claude'))
keep = kit.run; kit.run = lambda *a: (1, ''); ok('查登录超时不冤枉人', kit.login_ok('agy', 'x')[0] is None); kit.run = lambda *a: (1, 'Not signed in'); ok('真没登录要说', kit.login_ok('agy', 'x')[0] is False); kit.run = keep
real = update.repo; ok('正式的发布地址已经填好', real() == 'zimu0115/zimu-aigc-studio'); update.repo = lambda: ''; s = update.check(); update.repo = real; ok('没填发布地址就安静不查', not s['repo'] and not s['has'] and not s['error'])
# 一天只查一次，重开软件也记得；打星
import json; keep, seen = kit.get, []
def page(url, *a):
    seen.append(url)
    return json.dumps(dict(stargazers_count=7) if url.endswith('aigc-studio') else [dict(tag_name='v99.0.0', body='新东西', assets=[dict(name='zimu-aigc-99.0.0-' + x, browser_download_url='u-' + x, digest='', size=1) for x in ('mac-arm64.zip', 'windows-x64.exe')])])
kit.get = page; ok('没查过就该查', update.due()); s = update.check(); ok('Mac 和 Windows 各认各的安装包', s['has'] and update.NOW['file']['url'] == ('u-windows-x64.exe' if update.WIN else 'u-mac-arm64.zip') and s['stars'] == 7)
ok('去的是 zimu0115 的项目', all('/repos/zimu0115/zimu-aigc-studio' in u for u in seen)); ok('查过了一天内不再查', not update.due())
update.NOW.update(latest='', checked=0, stars=None, file=None); update.recall(); ok('重开软件还记得有新版', update.state()['has'] and update.NOW['file'] and update.state()['stars'] == 7)
d = json.loads(update.LAST.read_text('utf-8')); update.LAST.write_text(json.dumps(dict(d, good=time.time() - 86401)), 'utf-8'); ok('过了一天就该查', update.due()); update.LAST.write_text(json.dumps(dict(d, good=time.time() + 9999)), 'utf-8'); ok('电脑时间往回调过也会查', update.due())
def down(*a): raise OSError()
update.LAST.unlink(); kit.get = down; s = update.check(); ok('没联网不算查过', update.due() and s['error']); kit.get = page
naps, did = [], []
def nap(t):
    naps.append(t)
    if len(naps) > 3: raise SystemExit
real = update.time.sleep, kit.check, update.check; update.time.sleep, kit.check, update.check = nap, lambda: did.append(1), lambda: (update.keep(), update.state())[1]
try: update.watch()
except SystemExit: pass
update.time.sleep, kit.check, update.check = real; ok('一直开着，一天内也只查一次', did == [1])
went, cmds = [], []; real = kit.run, update.system.launch, update.shutil.which; update.system.launch = went.append; update.shutil.which = lambda *a, **k: ''
r = update.star(); ok('没有 gh 就打开项目网页', r['done'] is False and went == ['https://github.com/zimu0115/zimu-aigc-studio'])
update.shutil.which = lambda *a, **k: 'gh'; kit.run = lambda c, *a: (cmds.append(c), (0, 'someone\n'))[1]; r = update.star(); ok('登录过 gh 就直接打好', r['done'] and r['who'] == 'someone' and len(went) == 1 and cmds[0][-1] == 'user/starred/zimu0115/zimu-aigc-studio')
kit.run = lambda *a: (1, ''); r = update.star(); ok('gh 没登录也退回到打开网页', r['done'] is False and len(went) == 2); kit.run, update.system.launch, update.shutil.which = real; kit.get = keep
print('安装 全部通过' if not bad else '安装 没过：' + '、'.join(bad)); sys.exit(bool(bad))
