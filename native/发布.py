#!/usr/bin/env python3
"""做好可以上传到 GitHub 发布页的两个安装包：完整的工作台，和只有资产的独立版。用法：python3 native/发布.py。只在本机生成文件，不会上传。"""
import json, re, subprocess, sys, tempfile, shutil
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent; OUT = ROOT.parent / '发布'; V = (ROOT / '版本.txt').read_text('utf-8').strip()
KINDS = (('子牧AIGC工作台', 'zimu-aigc-%s-mac-arm64.zip' % V, []), ('子牧资产工作台', 'zimu-asset-%s-mac-arm64.zip' % V, ['资产']))      # zip 的名字是工作台认更新用的，不要改
if not re.fullmatch(r'\d+\.\d+\.\d+', V): raise SystemExit('版本.txt 里要写成 1.2.0 这样的三段数字。')
if any((OUT / z).exists() for _, z, _ in KINDS): raise SystemExit('%s 已经做过了。改了东西就先把 版本.txt 里的数字加大，再做。' % V)
OUT.mkdir(exist_ok=True); work = Path(tempfile.mkdtemp())
for name, z, more in KINDS:
    subprocess.run([sys.executable, '-B', str(ROOT / 'native/build.py'), str(work), *more], check=True)
    subprocess.run(['/usr/bin/ditto', '-ck', '--keepParent', work / (name + '.app'), work / z], check=True)
for _, z, _ in KINDS: shutil.move(work / z, OUT / z)
shutil.rmtree(work); print('\n做好了：\n%s\n在 GitHub 新建发布，标签填 v%s，把这两个文件都传上去。' % ('\n'.join(str(OUT / z) for _, z, _ in KINDS), V))
if not json.loads((ROOT / '更新地址.json').read_text('utf-8')).get('repo'): print('注意：更新地址.json 里还没填仓库，这一版装到别人电脑上不会自动更新。')
