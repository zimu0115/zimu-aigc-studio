#!/usr/bin/env python3
"""从当前工程构建独立的Apple芯片Mac应用。输出到本机新目录，不安装、不覆盖日用版。"""
from pathlib import Path
import argparse, base64, datetime, hashlib, os, platform, plistlib, re, shutil, subprocess, tempfile

ROOT=Path(__file__).resolve().parent
SHARED=ROOT/'公共依赖'
APPS={'1':('子牧AIGC工作台','local.zimu.aigcstudio'),
      '2':('子牧资产工作台 2','local.zimu.assetstudio'),
      '3':('子牧视频生成工作台','studio.zimu.videogenerator'),
      '4':('子牧剧本工作台','local.zimu.scriptstudio')}
def run(*args):
    subprocess.run(list(map(str,args)),check=True)
def copy_tree(source,target):
    shutil.copytree(source,target,symlinks=True,copy_function=shutil.copy,
      ignore=shutil.ignore_patterns('.DS_Store','._*','.git','__pycache__','*.pyc','.env','.env.*','*.log','*.tmp'))
def swift(source,dest,minimum):
    dest.parent.mkdir(parents=True,exist_ok=True)
    run('/usr/bin/xcrun','swiftc','-swift-version','5','-O','-target','arm64-apple-macos'+minimum,
        '-framework','AppKit','-framework','WebKit',source,'-o',dest)
# 自带的Python。仓库里没有时从官方下载并核对指纹，之后用本地这一份
PY = ('https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.13.18%2B20261215-aarch64-apple-darwin-install_only_stripped.tar.gz', 'd48c41b0e03bb060c3a87e18b00e4b1947671fb0286fa6c9066e1637f40c82c8')
SPARE = ('include', 'share', 'lib/pkgconfig', 'lib/itcl*', 'lib/tcl*', 'lib/tk*', 'lib/thread*', 'lib/libtcl*', 'lib/libtk*', 'lib/python3.13/test', 'lib/python3.13/idlelib', 'lib/python3.13/tkinter', 'lib/python3.13/turtle*', 'lib/python3.13/ensurepip', 'lib/python3.13/site-packages/*', 'lib/python3.13/config-*', 'lib/python3.13/lib-dynload/_tkinter*', 'lib/libpython*', 'lib/python3.13/pydoc_data', 'lib/python3.13/unittest', 'lib/python3.13/_pyrepl', 'lib/python3.13/sqlite3', 'lib/python3.13/lib-dynload/_sqlite3*', 'bin/pip*', 'bin/idle*', 'bin/pydoc*', 'bin/2to3*', 'bin/python3*-config')
def runtime():
    home=SHARED/'runtime'
    if (home/'bin/python3.13').exists():return
    work=Path(tempfile.mkdtemp());pack=work/'python.tar.gz'
    run('/usr/bin/curl','-fL','--retry','3','-o',pack,PY[0])
    if hashlib.sha256(pack.read_bytes()).hexdigest()!=PY[1]:raise SystemExit('下载的Python和官方指纹不一致，已停止。')
    run('/usr/bin/tar','-xzf',pack,'-C',work)
    for spare in [x for rule in SPARE for x in (work/'python').glob(rule)]:
        if spare.is_dir() and not spare.is_symlink():shutil.rmtree(spare)
        else:spare.unlink()
    run('/usr/bin/ditto',work/'python',home);shutil.rmtree(work)
def build(index,helpers):
    runtime()
    name,bundle=APPS[index]
    area=ROOT/name
    src=area/'程序'
    info=plistlib.loads((area/'应用资源/Info.plist').read_bytes())
    if info['CFBundleIdentifier']!=bundle or (src/'独立版.txt').is_file()!=(index in ('2','4')):
        raise SystemExit('应用标识或独立版设置不匹配，请先核对。')
    version=(src/'版本.txt').read_text().strip()
    info.update(CFBundleShortVersionString=version,**({} if index=='3' else {'CFBundleVersion':version}))
    out=Path.home()/'Developer'/'子牧工作台构建'
    out.mkdir(exist_ok=True,parents=True)
    stem=name+'_'+info['CFBundleShortVersionString']+'_'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
    folder=Path(tempfile.mkdtemp(dir=str(out),prefix=stem+'-'))
    app=folder/(name+'.app')
    contents=app/'Contents'
    resources=contents/'Resources'
    program=resources/'程序'
    copy_tree(area/'应用资源/Resources',resources)
    for spare in resources.glob('*.icns'):
        if spare.name!=info['CFBundleIconFile'].removesuffix('.icns')+'.icns':spare.unlink()   # 以前试过的图标不带进软件
    program.mkdir()
    (contents/'Info.plist').write_bytes(plistlib.dumps(info))
    for file in src.iterdir():
        if not file.name.startswith('.') and file.is_file() and (file.suffix=='.py' or file.name in ('LICENSE','许可说明.md','更新内容.md','版本.txt','更新地址.json','独立版.txt')):
            shutil.copy(file,program/file.name)
    for key in ('web','rules','bin') if index=='4' else ('web','video','rules','bin'):copy_tree(src/key,program/key)
    copy_tree(SHARED/'runtime',program/'runtime')
    for key in ('python','python3'):
        alias=program/'runtime/bin'/key
        if not alias.is_symlink() and not alias.exists():alias.symlink_to('python3.13')
    if index in ('1','2'):copy_tree(SHARED/'upscayl',program/'upscayl')
    html=program/'web/script/index.html'
    if html.is_file():
        page=html.read_text('utf-8')
        code=next(m[2] for m in re.finditer(r'<script([^>]*)>(.*?)</script>',page,re.S) if 'src=' not in m[1] and 'json' not in m[1])
        digest=base64.b64encode(hashlib.sha256(code.encode()).digest()).decode()
        html.write_text(re.sub(r"'sha256-[^']+'","'sha256-"+digest+"'",page,count=1),'utf-8')
    minimum=info['LSMinimumSystemVersion']
    if helpers:
        for file,target in [('Tool.swift','zimu-tool'),('MediaInfo.swift','media-info'),('Pins.swift','zimu-pins')]:
            dest=program/'bin'/target
            if not dest.exists():continue
            swift(SHARED/'小工具源码'/file,dest,minimum)
            if target=='media-info' and index!='4':shutil.copy(dest,program/'video/bin/media-info')
    for item in [*program.glob('bin/*'),program/'video/bin/media-info',program/'runtime/bin/python3.13',program/'upscayl/upscayl-bin']:
        if item.is_file():item.chmod(item.stat().st_mode|0o111)
    shell=area/'原生界面/main.swift' if index=='3' else src/'native/App.swift'
    swift(shell,contents/'MacOS'/info['CFBundleExecutable'],minimum)
    run('/usr/bin/codesign','--force','--sign','-','--timestamp=none','--requirements','=designated => identifier "'+bundle+'"',app)
    print('新版已生成',app)
    return folder
PACK={'1':'zimu-aigc','2':'zimu-asset','3':'zimu-video','4':'zimu-script'}   # 工作台靠这个名字认更新，不要改
def public(index,folder,out):
    """压成公开发布用的zip。资产工作台对外不带「2」，老用户的更新程序才认得出。"""
    app=next(folder.glob('*.app'))
    if index=='2':
        app=app.rename(folder/'子牧资产工作台.app');f=app/'Contents/Info.plist';info=plistlib.loads(f.read_bytes())
        for key in ('CFBundleName','CFBundleDisplayName'):
            if key in info:info[key]='子牧资产工作台'
        f.write_bytes(plistlib.dumps(info))
        run('/usr/bin/codesign','--force','--sign','-','--timestamp=none','--requirements','=designated => identifier "'+info['CFBundleIdentifier']+'"',app)
    version=plistlib.loads((app/'Contents/Info.plist').read_bytes())['CFBundleShortVersionString']
    run('/usr/bin/codesign','--verify','--deep','--strict',app)
    out.mkdir(parents=True,exist_ok=True);zip_=out/('%s-%s-mac-arm64.zip'%(PACK[index],version));zip_.unlink(missing_ok=True)
    run('/usr/bin/ditto','-ck','--keepParent',app,zip_);print('公开安装包',zip_)
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('app',choices=APPS)
    parser.add_argument('--helpers',action='store_true',help='修改共用Swift小工具后重新编译')
    parser.add_argument('--show',action='store_true')
    parser.add_argument('--zip',metavar='文件夹',help='顺便压成公开发布用的安装包')
    args=parser.parse_args()
    if platform.system()!='Darwin' or platform.machine()!='arm64':raise SystemExit('请用Apple芯片Mac的原生终端打包。')
    result=build(args.app,args.helpers)
    if args.zip:public(args.app,result,Path(args.zip).resolve())
    if args.show:run('/usr/bin/open','-a','Finder',result)
