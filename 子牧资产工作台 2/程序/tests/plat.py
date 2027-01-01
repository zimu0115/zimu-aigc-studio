"""测试在 Mac 和 Windows 上都能跑：不同的地方放这里。"""
import io, os, re, subprocess, sys, zipfile
from pathlib import Path
WIN = os.name == 'nt'; HERE = Path(__file__).resolve().parent; sys.path.append(str(HERE.parent)); import system
FF = os.environ.get('ZIMU_FF') or '/opt/homebrew/bin/ffmpeg'
SLEEP = [sys.executable, '-c', 'import time; time.sleep(30)'] if WIN else ['/bin/sleep', '30']
def exe(script, *args):
    """把一个 Python 脚本变成 Windows 能直接启动的程序（和 pip 做的启动器一样）。返回文件内容。"""
    b = io.BytesIO(); z = zipfile.ZipFile(b, 'w'); z.writestr('__main__.py', 'import sys, runpy\nsys.argv[1:1] = %r\nrunpy.run_path(%r, run_name="__main__")\n' % ([str(a) for a in args], str(script))); z.close()
    return Path(os.environ['ZIMU_STUB']).read_bytes() + ('#!"%s" -B\n' % sys.executable).encode() + b.getvalue()
def fake(name):
    """tests/bin 里的假程序。"""
    f = HERE / 'bin' / name
    if not WIN: return str(f)
    g = f.with_suffix('.exe')
    if not g.exists(): t = g.with_suffix('.%d' % os.getpid()); t.write_bytes(exe(f)); os.replace(t, g)
    return str(g)
def private(f):
    """只有本人能读。Windows 看这个文件的权限表里有没有放给别的用户。"""
    if not WIN: return oct(Path(f).stat().st_mode)[-3:] == '600'
    said = subprocess.run(['icacls', str(f), '/findsid', '*S-1-1-0'], capture_output=True).stdout + subprocess.run(['icacls', str(f), '/findsid', '*S-1-5-32-545'], capture_output=True).stdout + subprocess.run(['icacls', str(f), '/findsid', '*S-1-5-11'], capture_output=True).stdout
    return str(f).encode('mbcs', 'replace') not in said and Path(f).name.encode() not in said
def holds(pattern, *dirs):
    """这些文件夹里有没有哪个文件写着这几个字。锁文件是空的，Windows 上读不了，跳过。"""
    return [str(x) for d in dirs for x in Path(d).rglob('*') if x.is_file() and x.name != 'server.lock' and re.search(pattern, x.read_bytes())]
def shape(f): return list(system.tools().dims(f)) if WIN else [int(x) for x in subprocess.run(['sips', '-g', 'pixelWidth', '-g', 'pixelHeight', str(f)], capture_output=True, text=True).stdout.split() if x.isdigit()][-2:]
def tool(*a):
    if WIN: return system.tools().run(*a).decode()
    r = subprocess.run([str(HERE.parent / 'bin/zimu-tool'), *map(str, a)], capture_output=True, text=True); assert not r.returncode, r.stderr; return r.stdout
def docx(src):
    if not WIN: return subprocess.run(['/usr/bin/textutil', '-convert', 'docx', '-inputencoding', 'UTF-8', str(src)], check=True)
    from xml.sax.saxutils import escape
    with zipfile.ZipFile(Path(src).with_suffix('.docx'), 'w') as z: z.writestr('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>%s</w:body></w:document>' % ''.join('<w:p><w:r><w:t>%s</w:t></w:r></w:p>' % escape(x) for x in Path(src).read_text('utf-8').split('\n')))
