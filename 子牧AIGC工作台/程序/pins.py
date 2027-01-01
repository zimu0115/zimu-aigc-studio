"""去 Pinterest 找图，用自带的小工具 zimu-pins（源码在 native/Pins.swift），不用另装浏览器。
找图时在后台静默进行，没有窗口、不碰鼠标；只有登录和自己逛的时候才开一个窗口。登录只存在这台电脑上。"""
import json, os, subprocess, threading, time
import system
from core import ENV, PROGRAM, Trouble

TOOL = PROGRAM / ('bin/zimu-pins.exe' if system.WIN else 'bin/zimu-pins')
FAKE = os.environ.get('ZIMU_FAKE') == '1' or os.environ.get('ZIMU_KIT_FAKE') == '1'
GATE = threading.Lock(); DOOR = threading.Lock()                            # 同时只找一次；登录窗口只开一个
OPEN = dict(login=None)

def start(op, **more):
    if FAKE: raise Trouble('测试时不连 Pinterest。')
    p = subprocess.Popen([str(TOOL)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=ENV)
    p.stdin.write(json.dumps(dict(more, op=op, **(dict(parent=os.getpid()) if system.WIN else {}))).encode()); p.stdin.close(); p.stdin = None; return p
def call(op, timeout, **more):
    p = start(op, **more)
    try: return json.loads(p.communicate(timeout=timeout)[0])
    except (subprocess.TimeoutExpired, ValueError): return {}
    finally:
        if p.poll() is None: p.kill(); p.wait()

def signed(): return call('state', 15).get('login')                         # 没查到就是 None，不当成没登录
def forget(): return call('forget', 20).get('login') is False
def door():
    """打开登录小窗口。已经开着就用那一个，不会开出两个。"""
    with DOOR:
        p = OPEN['login']
        if not p or p.poll() is not None: p = OPEN['login'] = start('login'); threading.Thread(target=p.wait, daemon=True).start()
        return p
def wait_login(note, minutes=5):
    note('请在弹出的小窗口里登录 Pinterest，登录好会自动接着找'); p = door(); end = time.time() + minutes * 60
    while p.poll() is None and time.time() < end: time.sleep(.3)
    if p.poll() is None: p.terminate()
    if not signed(): raise Trouble('还没有登录 Pinterest。再点一次「网上找图」，在弹出的小窗口里登录就行；也可以自己把图拖进来。')

def search(words, seen=(), each=20, note=lambda t: None):
    """返回 [{page, image, title, key, word}]，几个词的结果轮流排，前面的都是最靠前的。"""
    with GATE:
        ask = lambda: call('search', 80, words=list(words), seen=list(seen), each=each); out = ask()
        if out.get('login'): wait_login(note); note('登录好了，正在找图'); out = ask()
        if not any(out.get('rows') or []) and not out.get('login'): time.sleep(2); out = ask()      # 网络抖一下，或者 Pinterest 偶尔回一张空页，自动再试一次
        if out.get('login'): raise Trouble('Pinterest 的登录没有保存下来，请再点一次「网上找图」。')
    lists, rows, have = out.get('rows') or [], [], set()
    for n in range(max(map(len, lists), default=0)):
        for part in lists:
            if n < len(part) and part[n]['key'] not in have: have.add(part[n]['key']); rows.append(part[n])
    if not rows and (out.get('error') or 'rows' not in out): raise Trouble('Pinterest 这次没有打开，请检查网络，再点一次「网上找图」。')
    return rows

def show(word):
    """想自己多看看时，开一个窗口显示这组搜索结果，看中的直接拖进工作台。"""
    p = start('look', word=word.strip()[:80]); threading.Thread(target=p.communicate, daemon=True).start()
