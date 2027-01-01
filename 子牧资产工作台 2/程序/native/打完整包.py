#!/usr/bin/env python3
"""做一个能传给别的 Mac 的完整压缩包：软件 + 源码 + 说明 + 教程。用法：runtime/bin/python3 -B native/打完整包.py [资产]
最后加上「资产」，打的是「子牧资产工作台」：换成它自己的说明，不带完整工作台的教程。
不带项目、账号、密钥和测试产出。只在本机生成文件，不会上传。"""
import shutil, subprocess, sys, tempfile
from pathlib import Path
import build
HOME = build.ROOT.parent.parent / build.NAME if build.SOLO else build.ROOT.parent; OUT = HOME / '发布'; name = '%s_%s_完整版.zip' % (build.NAME, build.VERSION)
work = Path(tempfile.mkdtemp()); box = work / build.NAME; box.mkdir(); build.ARGS[:] = [str(box)]; build.main()
shutil.copytree(build.ROOT, box / '源码', symlinks=True, ignore=shutil.ignore_patterns('.git', '__pycache__', '.DS_Store', '._*', '_t.*', *(['教程'] if build.SOLO else [])))      # .git 记着这台电脑的路径，不带
shutil.copy2(build.ROOT / ('native/先看这里_资产.txt' if build.SOLO else 'native/先看这里.txt'), box / '先看这里.txt'); shutil.copy2(HOME / '使用说明.md', box)
if not build.SOLO:
    learn = HOME / '最终测试与教程'; to = box / learn.name; to.mkdir()
    for f in [*learn.glob('*.html'), *learn.glob('*.pdf')]: shutil.copy2(f, to)
    shutil.copytree(learn / '教学skill', to / '教学skill', ignore=shutil.ignore_patterns('.DS_Store'))
subprocess.run(['/usr/bin/xattr', '-cr', box], check=True); subprocess.run(['/usr/bin/codesign', '--verify', '--deep', '--strict', box / (build.NAME + '.app')], check=True)
OUT.mkdir(exist_ok=True); new = OUT / ('.' + name); new.unlink(missing_ok=True)
subprocess.run(['/usr/bin/ditto', '-ck', '--norsrc', '--noextattr', '--noqtn', '--keepParent', box, new], check=True)
new.replace(OUT / name); shutil.rmtree(work); print('做好了：%s（%d MB）' % (OUT / name, (OUT / name).stat().st_size >> 20))
