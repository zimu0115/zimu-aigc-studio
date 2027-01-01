"""云端 Windows 的桌面：调分辨率、截整个屏幕、用真鼠标点。一行一条命令，从输入里读。"""
import ctypes, sys, time
from ctypes import wintypes as W
sys.stdin.reconfigure(encoding='utf-8'); sys.stdout.reconfigure(encoding='utf-8', line_buffering=True)
u = ctypes.WinDLL('user32'); u.FindWindowW.restype = W.HWND; u.SetForegroundWindow.argtypes = u.IsWindowVisible.argtypes = [W.HWND]; u.PostMessageW.argtypes = [W.HWND, W.UINT, W.WPARAM, W.LPARAM]; u.GetWindowTextW.argtypes = [W.HWND, W.LPWSTR, ctypes.c_int]; u.GetWindowRect.argtypes = [W.HWND, ctypes.c_void_p]; u.ShowWindow.argtypes = [W.HWND, ctypes.c_int]; u.MoveWindow.argtypes = [W.HWND] + [ctypes.c_int] * 4 + [ctypes.c_bool]; ctypes.WinDLL('shcore').SetProcessDpiAwareness(2)
from PIL import ImageGrab
class Mode(ctypes.Structure): _fields_ = [('name', W.WCHAR * 32), ('v', W.WORD * 2), ('size', W.WORD), ('extra', W.WORD), ('fields', W.DWORD), ('pos', W.LONG * 2), ('o', W.DWORD * 2), ('s', W.SHORT * 5), ('form', W.WCHAR * 32), ('log', W.WORD), ('bits', W.DWORD), ('w', W.DWORD), ('h', W.DWORD), ('rest', W.DWORD * 10)]
def size(w, h):
    m = Mode(); m.size = ctypes.sizeof(Mode); seen = set(); i = 0
    while u.EnumDisplaySettingsW(None, i, ctypes.byref(m)): seen.add((m.w, m.h)); i += 1
    m.w, m.h, m.fields = w, h, 0x180000; r = u.ChangeDisplaySettingsW(ctypes.byref(m), 0); return '%s 能用 %s 现在 %dx%d' % ('好' if r == 0 else '不行 %d' % r, sorted(seen)[-6:], u.GetSystemMetrics(0), u.GetSystemMetrics(1))
def window(title):
    h = u.FindWindowW(None, title); r = W.RECT(); u.GetWindowRect(h, ctypes.byref(r)); return h, r.left, r.top, r.right, r.bottom
def windows():
    out = []
    def each(h, _):
        if u.IsWindowVisible(h):
            b = ctypes.create_unicode_buffer(300); u.GetWindowTextW(h, b, 300)
            if b.value: out.append((h, b.value))
        return True
    u.EnumWindows(ctypes.WINFUNCTYPE(ctypes.c_bool, W.HWND, W.LPARAM)(each), 0); return out
def like(part): return next(((h, t) for h, t in windows() if part in t), (0, ''))
KEYS = dict(enter=13, escape=27, y=0x59, tab=9)
for line in sys.stdin:
    a = line.rstrip('\n').split(' ', 1); do, rest = a[0], a[1] if len(a) > 1 else ''
    try:
        if do == 'shot': im = ImageGrab.grab(); im.save(rest); print('已截 %dx%d %s' % (*im.size, rest))
        elif do == 'size': print(size(*map(int, rest.split('x'))))
        elif do == 'max': h = window(rest)[0]; u.ShowWindow(h, 3); u.SetForegroundWindow(h); print('最大化', h)
        elif do == 'where': print(*window(rest))
        elif do == 'click': x, y = map(int, rest.split(',')); u.SetCursorPos(x, y); time.sleep(.2); u.mouse_event(2, 0, 0, 0, 0); u.mouse_event(4, 0, 0, 0, 0); print('点了', x, y)
        elif do == 'wait':
            sec, part = rest.split(' ', 1); end = time.time() + int(sec)
            while not like(part)[0] and time.time() < end: time.sleep(.3)
            h, t = like(part); h and u.SetForegroundWindow(h); print('有 ' + t if h else '没有，现在开着：%s' % [t for _, t in windows()])
        elif do == 'key': k = KEYS[rest]; u.keybd_event(k, 0, 0, 0); time.sleep(.05); u.keybd_event(k, 0, 2, 0); print('按了', rest)
        elif do == 'close': h, t = like(rest); h and u.PostMessageW(h, 0x10, 0, 0); print('关', t or '没找到')
        elif do == 'blue': r, g, b = ImageGrab.grab().getpixel((760, 560))[:3]; print('蓝' if b > 120 and r < 40 else '没有蓝窗', r, g, b)      # Windows 的「已保护你的电脑」在不在
        elif do == 'min': print('收起', [t for h, t in windows() if rest in t and (u.ShowWindow(h, 6) or 1)])
        elif do == 'place': t, x, y, w, h = rest.rsplit(',', 4); k = window(t)[0]; u.ShowWindow(k, 9); u.MoveWindow(k, int(x), int(y), int(w), int(h), True); print('放到', *window(t))
        else: print('不认识', do)
    except Exception as e: print('出错', type(e).__name__, e)
