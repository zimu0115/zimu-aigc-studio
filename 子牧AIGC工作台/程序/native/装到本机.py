#!/usr/bin/env python3
"""改完源码后用这一条：打包 → 等没有任务 → 正常退出（先存好内容）→ 备份、换上、重新打开 → 打不开就退回。不强关。
用法：python3 native/装到本机.py [打好的 App] [资产]。最后加上「资产」，装的是桌面上的「子牧资产工作台」"""
import json, os, shutil, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
import build
if build.SOLO: os.environ['ZIMU_SOLO'] = '1'
sys.path.insert(0, str(build.ROOT)); sys.dont_write_bytecode = True
import update
from core import DATA, read
APP = (build.ROOT.parent.parent / build.NAME if build.SOLO else build.ROOT.parent) / update.NAME
def ask(path, body={}):
    url = (read(DATA / 'runtime.json') or {})['url']; r = urllib.request.Request(url + path, json.dumps(body).encode(), {'Content-Type': 'application/json', 'X-Zimu': '1'})
    d = json.loads(urllib.request.urlopen(r, timeout=20).read())
    if d.get('error'): raise RuntimeError(d['error'])
    return d['value']
def working():
    try: return ask('/api/kit/busy')
    except (RuntimeError, urllib.error.HTTPError): return any(j['state'] in ('排队', '生成中') for j in ask('/api/shell/jobs'))
def pids(what): return [int(x) for x in subprocess.run(['/usr/bin/pgrep', '-f', what], capture_output=True, text=True).stdout.split()]
if build.ARGS: new = Path(build.ARGS[0]).resolve()
else: work = Path(tempfile.mkdtemp()); build.ARGS[:] = [str(work)]; build.main(); new = work / update.NAME
home = update.HOME / '新版'; shutil.rmtree(home, ignore_errors=True); home.mkdir(parents=True); subprocess.run(['/usr/bin/ditto', new, home / update.NAME], check=True)
shell = pids(str(APP) + '/Contents/MacOS/App'); told = False
while shell and working():
    if not told: print('还有任务在做，等它做完再重启。', flush=True); told = True
    time.sleep(5)
old = update.info(APP)['CFBundleShortVersionString']; update.swap(APP, build.VERSION, old, shell + pids(str(APP) + '/Contents/Resources'))
for p in shell: subprocess.run(['/usr/bin/osascript', '-l', 'JavaScript', '-e', 'ObjC.import("AppKit"); $.NSRunningApplication.runningApplicationWithProcessIdentifier(%d).terminate' % p], check=True, capture_output=True)
for _ in range(420):
    time.sleep(.5); r = read(update.HOME / '结果.json')
    if r: print('已换上 %s 并重新打开' % r['version'] if r['ok'] else '没有换成：' + r['why']); sys.exit(not r['ok'])
sys.exit('等了太久没有结果，请看工作台是不是弹了提示。')
