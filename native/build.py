#!/usr/bin/env python3
"""打包：把程序、网页、规则装进一个 .app。用法：python3 native/build.py [输出文件夹] [资产]
最后加上「资产」两个字，做出来的是只有资产这一步的「子牧资产工作台」，和完整的工作台互不影响。"""
import base64, hashlib, plistlib, re, shutil, subprocess, sys, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent; SOLO = '资产' in sys.argv[1:]; ARGS = [a for a in sys.argv[1:] if a != '资产']
NAME, ID, LOGO = ('子牧资产工作台', 'local.zimu.assetstudio', 'web/asset/AssetDesk.png') if SOLO else ('子牧AIGC工作台', 'local.zimu.aigcstudio', 'native/logo.png')
VERSION = (ROOT / '版本.txt').read_text('utf-8').strip(); TARGET = ['-target', 'arm64-apple-macos13.0']      # 版本号只写在这一处；最低支持 macOS 13
# 自带的 Python：用户的 Mac 不用另装。第一次打包时从官方下载并核对指纹，之后用本地这一份
PY = ('https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.13.18%2B20261215-aarch64-apple-darwin-install_only_stripped.tar.gz', 'd48c41b0e03bb060c3a87e18b00e4b1947671fb0286fa6c9066e1637f40c82c8')
SPARE = ('include', 'share', 'lib/pkgconfig', 'lib/itcl*', 'lib/tcl*', 'lib/tk*', 'lib/thread*', 'lib/libtcl*', 'lib/libtk*', 'lib/python3.13/test', 'lib/python3.13/idlelib', 'lib/python3.13/tkinter', 'lib/python3.13/turtle*', 'lib/python3.13/ensurepip', 'lib/python3.13/site-packages/*', 'lib/python3.13/config-*', 'lib/python3.13/lib-dynload/_tkinter*', 'lib/libpython*', 'lib/python3.13/pydoc_data', 'lib/python3.13/unittest', 'lib/python3.13/_pyrepl', 'lib/python3.13/sqlite3', 'lib/python3.13/lib-dynload/_sqlite3*', 'bin/pip*', 'bin/idle*', 'bin/pydoc*', 'bin/2to3*', 'bin/python3*-config')
def run(*a): subprocess.run([str(x) for x in a], check=True)
def prune(home):
    for p in [x for g in SPARE for x in home.glob(g)]: shutil.rmtree(p) if p.is_dir() and not p.is_symlink() else p.unlink()
def runtime():
    home = ROOT / 'runtime'
    if (home / 'bin/python3').exists(): return prune(home) or home
    work = Path(tempfile.mkdtemp()); pack = work / 'python.tar.gz'; run('/usr/bin/curl', '-fL', '--retry', '3', '-o', pack, PY[0])
    if hashlib.sha256(pack.read_bytes()).hexdigest() != PY[1]: raise SystemExit('下载的 Python 和官方指纹不一致，已停止。')
    run('/usr/bin/tar', '-xzf', pack, '-C', work)
    prune(work / 'python')
    run('/usr/bin/ditto', work / 'python', home); shutil.rmtree(work); return home
def seal():
    """剧本页的脚本带指纹，内容改过就要重算，否则整页不运行。"""
    f = ROOT / 'web/script/index.html'; s = f.read_text('utf-8')
    body = next(m[2] for m in re.finditer(r'<script([^>]*)>(.*?)</script>', s, re.S) if 'src=' not in m[1] and 'json' not in m[1])
    f.write_text(re.sub(r"'sha256-[^']+'", "'sha256-" + base64.b64encode(hashlib.sha256(body.encode()).digest()).decode() + "'", s, count=1), 'utf-8')
def main():
    seal(); runtime()
    for src, outs in (('Tool', ('bin/zimu-tool',)), ('Pins', ('bin/zimu-pins',)), ('MediaInfo', ('bin/media-info', 'video/bin/media-info'))):      # 小工具跟着源码一起重编，不会忘
        for o in outs:
            if not (ROOT / o).exists() or (ROOT / o).stat().st_mtime < (ROOT / 'native' / (src + '.swift')).stat().st_mtime: run('/usr/bin/xcrun', 'swiftc', *TARGET, '-swift-version', '5', '-O', '-suppress-warnings', ROOT / 'native' / (src + '.swift'), '-o', ROOT / o)
    out = Path(ARGS[0] if ARGS else ROOT.parent).resolve(); work = Path(tempfile.mkdtemp()); app = work / (NAME + '.app'); res = app / 'Contents/Resources'; exe = app / 'Contents/MacOS'
    res.mkdir(parents=True); exe.mkdir()
    program = res / '程序'; program.mkdir()
    for f in ROOT.glob('*.py'): shutil.copy2(f, program)
    for d in ('web', 'rules', 'video', 'bin', 'upscayl', 'runtime'): shutil.copytree(ROOT / d, program / d, symlinks=True, ignore=shutil.ignore_patterns('__pycache__', '.DS_Store', '_t.*'))
    big = program / 'upscayl/upscayl-bin'; run('/usr/bin/lipo', big, '-thin', 'arm64', '-output', big)      # 官方给的是两种芯片合在一起的；工作台只支持 M 芯片，留一半就够
    run('/usr/bin/codesign', '--force', '--sign', '-', big)      # 官方给的这一份签名不全，换台电脑可能被拦
    for f in ('版本.txt', '更新内容.md', '更新地址.json', 'LICENSE', '许可说明.md'): shutil.copy2(ROOT / f, program)
    if SOLO: (program / '独立版.txt').write_text('有这个文件，就只开资产和调色。\n', 'utf-8')
    shutil.copy2(ROOT / ('web/asset/AssetDesk.png' if SOLO else 'web/shell/zimu-logo.png'), res / 'zimu-logo.png')
    run('/usr/bin/xcrun', 'swiftc', '-swift-version', '5', '-O', ROOT / 'native/Icon.swift', '-o', work / 'icon'); run(work / 'icon', ROOT / LOGO, work / 'App.iconset')
    run('/usr/bin/iconutil', '-c', 'icns', work / 'App.iconset', '-o', res / 'App.icns')
    run('/usr/bin/xcrun', 'swiftc', *TARGET, '-swift-version', '5', '-O', '-suppress-warnings', '-framework', 'AppKit', '-framework', 'WebKit', ROOT / 'native/App.swift', '-o', exe / 'App')
    ask = NAME + '需要读取你选择的剧本和图片。'
    (app / 'Contents/Info.plist').write_bytes(plistlib.dumps(dict(CFBundleName=NAME, CFBundleDisplayName=NAME, CFBundleIdentifier=ID, CFBundleExecutable='App', CFBundlePackageType='APPL', CFBundleInfoDictionaryVersion='6.0', CFBundleDevelopmentRegion='zh-Hans', CFBundleLocalizations=['zh-Hans'],
        CFBundleShortVersionString=VERSION, CFBundleVersion=VERSION, CFBundleIconFile='App.icns', LSMinimumSystemVersion='13.0', LSMultipleInstancesProhibited=True, NSHighResolutionCapable=True, NSPrincipalClass='NSApplication', LSApplicationCategoryType='public.app-category.video',
        NSAppTransportSecurity=dict(NSAllowsLocalNetworking=True), NSDesktopFolderUsageDescription=ask, NSDocumentsFolderUsageDescription=ask, NSDownloadsFolderUsageDescription=NAME + '会把导出的图片和文件放在下载文件夹里。')))
    run('/usr/bin/xattr', '-cr', app)                          # 不把这台电脑的文件标记带到别的电脑
    run('/usr/bin/codesign', '--force', '--deep', '--sign', '-', app)
    # 外壳再签一次，写明“认名字，不认这一次打包的指纹”。不写的话每更新一版，Mac 都当成新软件，桌面权限要重新问一遍
    same = 'designated => identifier "%s"' % ID; run('/usr/bin/codesign', '--force', '--sign', '-', '--requirements', '=' + same, app)
    if same not in subprocess.run(['/usr/bin/codesign', '-d', '-r-', app], capture_output=True, text=True).stdout: raise SystemExit('固定身份没有写进去，更新后会反复问权限。')
    target = out / app.name; new = out / ('.' + NAME + '.new.app')
    if new.exists(): shutil.rmtree(new)
    run('/usr/bin/ditto', app, new)
    if target.exists():
        old = plistlib.loads((target / 'Contents/Info.plist').read_bytes())
        if old.get('CFBundleIdentifier') != ID: raise SystemExit('目标位置有别的同名应用，没有覆盖。')
        shutil.rmtree(target)
    new.rename(target); shutil.rmtree(work); print('已生成：' + str(target))
if __name__ == '__main__': main()
