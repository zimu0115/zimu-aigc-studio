"""在 Windows 上打包：python win/build.py [输出文件夹] [资产]。做出一个能直接运行的文件夹，再压成安装包。
下载的东西都核对指纹；版本号只看「版本.txt」。"""
import base64, hashlib, io, json, os, re, shutil, subprocess, sys, tarfile, urllib.request, zipfile
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent; HERE = ROOT / 'win'; SOLO = '资产' in sys.argv[1:]; ARGS = [a for a in sys.argv[1:] if a != '资产']; OUT = Path(ARGS[0] if ARGS else ROOT / 'dist').resolve(); CACHE = ROOT / '.cache'
NAME, ID, FILE = ('子牧资产工作台', 'ZimuAssetStudio', 'zimu-asset') if SOLO else ('子牧AIGC工作台', 'ZimuAIGCStudio', 'zimu-aigc')
VERSION = (ROOT / '版本.txt').read_text('utf-8').strip()
GET = dict(
    python=('https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.13.18%2B20261215-x86_64-pc-windows-msvc-install_only_stripped.tar.gz', '8eeb270d51cc9cd544cb6c314719f170b251859b61016ec7915494d016ef5932'),
    webview=('https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4443.33/microsoft.web.webview2.1.0.4443.33.nupkg', 'a570cb0767db31c525040c4f889aa32cedbd71ff92d5fc2e0e98b85f9530d44b'),
    upscayl=('https://github.com/upscayl/upscayl-ncnn/releases/download/20251207-174704/upscayl-bin-20251207-174704-windows.zip', '1f0f65c5d2ade866555e2ac467d35952c35a47080a4060fe56a1ab028f67258a'),
    face=('https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx', '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4'),
    voice=('https://raw.githubusercontent.com/snakers4/silero-vad/v6.2.1/src/silero_vad/data/silero_vad.onnx', '1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3'),
    setup=('https://go.microsoft.com/fwlink/p/?LinkId=2124703', None),      # 微软的网页组件安装程序，内容会更新，改核对它的签名
    chinese=('https://raw.githubusercontent.com/jrsoftware/issrc/main/Files/Languages/ChineseSimplified.isl', None))
LIBS = ['av==19.1.0', 'numpy==2.5.5', 'onnxruntime==1.32.0', 'pillow==13.0.0', 'pillow-heif==1.9.0', 'pypdf==7.4.2']
SPARE = ('include', 'libs', 'share', 'tcl', 'Scripts', 'DLLs/tcl*', 'DLLs/tk*', 'DLLs/_tkinter*', 'DLLs/_test*', 'Lib/test', 'Lib/idlelib', 'Lib/tkinter', 'Lib/turtle*', 'Lib/ensurepip', 'Lib/lib2to3', 'Lib/pydoc_data',
         'Lib/site-packages/pip*', 'Lib/site-packages/sympy*', 'Lib/site-packages/mpmath*', 'Lib/site-packages/isympy*', 'Lib/site-packages/numpy/**/tests', 'Lib/site-packages/numpy/_core/include', 'Lib/site-packages/numpy/_core/lib', 'Lib/site-packages/numpy/f2py',
         'Lib/site-packages/onnxruntime/transformers', 'Lib/site-packages/onnxruntime/quantization', 'Lib/site-packages/onnxruntime/tools', 'Lib/site-packages/onnxruntime/datasets', 'Lib/site-packages/av/include', 'Lib/site-packages/**/*.pyi', '**/__pycache__')
os.environ.pop('PSModulePath', None)      # 新版 PowerShell 留下的这一项会让系统自带的那个找不到命令
def run(*a, **k): print('>', *[str(x)[:120] for x in a][:6], flush=True); return subprocess.run([str(x) for x in a], check=True, **k)
def get(key):
    url, mark = GET[key]; f = CACHE / (key + '-' + hashlib.sha1(url.encode()).hexdigest()[:8])
    if not f.is_file(): CACHE.mkdir(exist_ok=True); data = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'zimu-build'}), timeout=120).read(); f.write_bytes(data)
    got = hashlib.sha256(f.read_bytes()).hexdigest(); print(key, f.stat().st_size, got)
    if mark and got != mark: f.unlink(); raise SystemExit(key + ' 和记录的指纹不一致，已停止。')
    return f
def tree(src, dst): shutil.copytree(src, dst, ignore=shutil.ignore_patterns('__pycache__', '.DS_Store', '._*'), dirs_exist_ok=True)
def runtime(home):
    with tarfile.open(get('python')) as t: t.extractall(home.parent, filter='data')
    (home.parent / 'python').rename(home); run(home / 'python.exe', '-m', 'pip', 'install', '--no-warn-script-location', '--disable-pip-version-check', '--only-binary', ':all:', '-q', *LIBS)
    for vs in sorted(Path('C:/Program Files/Microsoft Visual Studio').glob('*/*/VC/Redist/MSVC/*/x64/Microsoft.VC14*.CRT'), reverse=True)[:1]:      # 别的电脑上不一定有的微软运行库，一起带上
        for d in ('msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_2.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'concrt140.dll'):
            if (vs / d).is_file(): shutil.copy2(vs / d, home)
    if not (home / 'msvcp140.dll').is_file(): raise SystemExit('没有找到微软运行库。')
    for p in sorted({x for g in SPARE for x in home.glob(g)}, key=lambda p: -len(p.parts)):
        if p.exists(): shutil.rmtree(p) if p.is_dir() else p.unlink()
def shell(home, work):
    """两个小程序：窗口外壳和找图。用云端自带的编译器，目标是系统自带的 .NET Framework。"""
    with zipfile.ZipFile(get('webview')) as z:
        for n in z.namelist():
            if re.fullmatch(r'lib/net4\d+/Microsoft\.Web\.WebView2\.(Core|WinForms)\.dll|runtimes/win-x64/native/WebView2Loader\.dll', n): (home / n.rsplit('/', 1)[1]).write_bytes(z.read(n)); print(n)
            elif n in ('LICENSE.txt',): (home / 'WebView2许可.txt').write_bytes(z.read(n))
    csc = subprocess.run([r'C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe', '-latest', '-products', '*', '-find', r'**\Roslyn\csc.exe'], capture_output=True, text=True).stdout.split('\n')[0].strip(); fx = Path(r'C:\Windows\Microsoft.NET\Framework64\v4.0.30319')
    from PIL import Image
    pic = Image.open(ROOT / ('web/asset/AssetDesk.png' if SOLO else 'native/logo.png')).convert('RGBA'); pic.save(work / 'app.ico', sizes=[(n, n) for n in (16, 20, 24, 32, 40, 48, 64, 128, 256)]); Image.open(ROOT / ('web/asset/AssetDesk.png' if SOLO else 'web/shell/zimu-logo.png')).convert('RGBA').save(home / 'logo.png')
    (work / 'app.manifest').write_text('''<?xml version="1.0" encoding="utf-8"?><assembly manifestVersion="1.0" xmlns="urn:schemas-microsoft-com:asm.v1"><assemblyIdentity version="1.0.0.0" name="%s"/><trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo><compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application><supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/></application></compatibility><application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings><dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware><dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness><longPathAware xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">true</longPathAware></windowsSettings></application><dependency><dependentAssembly><assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/></dependentAssembly></dependency></assembly>''' % ID, 'utf-8')
    for src, exe, title in (('Shell.cs', NAME + '.exe', NAME), ('Pins.cs', 'app/bin/zimu-pins.exe', NAME + ' 找图')):
        info = work / (src + '.info.cs'); info.write_text('[assembly: System.Reflection.AssemblyTitle("%s")][assembly: System.Reflection.AssemblyProduct("%s")][assembly: System.Reflection.AssemblyVersion("%s.0")][assembly: System.Reflection.AssemblyFileVersion("%s.0")][assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.7.2")]' % (title, NAME, VERSION, VERSION), 'utf-8')
        out = home / exe; out.parent.mkdir(parents=True, exist_ok=True)
        run(csc, '/nologo', '/noconfig', '/nostdlib+', '/target:winexe', '/platform:x64', '/optimize+', '/langversion:latest', '/utf8output', '/codepage:65001', '/nowarn:1701,1702', '/win32manifest:%s' % (work / 'app.manifest'), '/win32icon:%s' % (work / 'app.ico'), '/out:%s' % out,
            *['/r:%s' % (fx / d) for d in ('mscorlib.dll', 'System.dll', 'System.Core.dll', 'System.Drawing.dll', 'System.Windows.Forms.dll', 'System.Web.Extensions.dll', 'System.Net.Http.dll', 'System.Runtime.dll')], *['/r:%s' % (home / d) for d in ('Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll')], HERE / src, info)
        Path(str(out) + '.config').write_text('<?xml version="1.0" encoding="utf-8"?><configuration><startup><supportedRuntime version="v4.0" sku=".NETFramework,Version=v4.7.2"/></startup><runtime><AppContextSwitchOverrides value="Switch.System.IO.UseLegacyPathHandling=false;Switch.System.IO.BlockLongPaths=false"/></runtime><System.Windows.Forms.ApplicationConfigurationSection><add key="DpiAwareness" value="PerMonitorV2"/></System.Windows.Forms.ApplicationConfigurationSection></configuration>', 'utf-8')
    for d in ('Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll'): shutil.copy2(home / d, home / 'app/bin')
def main():
    work = OUT / '_work'; home = OUT / NAME
    for d in (work, home): shutil.rmtree(d, ignore_errors=True); d.mkdir(parents=True)
    prog = home / 'app'; prog.mkdir()
    for f in ROOT.glob('*.py'): shutil.copy2(f, prog)
    for d in ('web', 'rules', 'video'): tree(ROOT / d, prog / d)
    shutil.rmtree(prog / 'video/bin', ignore_errors=True); (prog / 'win/models').mkdir(parents=True)
    for f in ('tool.py', 'media.py'): shutil.copy2(HERE / f, prog / 'win')
    shutil.copy2(get('face'), prog / 'win/models/face_detection_yunet_2023mar.onnx'); shutil.copy2(get('voice'), prog / 'win/models/silero_vad.onnx')
    tree(ROOT / 'upscayl', prog / 'upscayl'); (prog / 'upscayl/upscayl-bin').unlink(missing_ok=True)
    with zipfile.ZipFile(get('upscayl')) as z: 
        print(z.namelist())
        for n in z.namelist():
            if Path(n).name in ('upscayl-bin.exe', 'vcomp140.dll'): (prog / 'upscayl' / Path(n).name).write_bytes(z.read(n))
    for f in ('版本.txt', '更新内容.md', '更新地址.json', 'LICENSE', '许可说明.md'): shutil.copy2(ROOT / f, prog)
    if SOLO: (prog / '独立版.txt').write_text('有这个文件，就只开资产和调色。\n', 'utf-8')
    runtime(prog / 'runtime'); shell(home, work)
    for d in ('msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'): shutil.copy2(prog / 'runtime' / d, prog / 'upscayl')      # 放大程序也要用，它只认自己旁边的
    if not (prog / 'upscayl/vcomp140.dll').is_file():
        shutil.copy2(sorted(Path('C:/Program Files/Microsoft Visual Studio').glob('*/*/VC/Redist/MSVC/*/x64/Microsoft.VC14*.OpenMP/vcomp140.dll'))[-1], prog / 'upscayl')
    print('文件夹 %.0f MB' % (sum(f.stat().st_size for f in home.rglob('*') if f.is_file()) / 1e6))
    if '--folder' in ARGS: return
    shutil.copy2(get('setup'), work / 'WebView2Setup.exe'); shutil.copy2(get('chinese'), work / 'zh.isl')
    good = subprocess.run(['powershell', '-NoProfile', '-Command', "$s=Get-AuthenticodeSignature '%s'; \"$($s.Status) $($s.SignerCertificate.Subject)\"" % (work / 'WebView2Setup.exe')], capture_output=True, text=True).stdout; print(good.strip())
    if not good.startswith('Valid') or 'O=Microsoft Corporation' not in good: raise SystemExit('网页组件安装程序的签名不对，已停止。')
    run(r'C:\Program Files (x86)\Inno Setup 6\ISCC.exe', '/Qp', '/DName=' + NAME, '/DId=' + ID, '/DVersion=' + VERSION, '/DHome=' + str(home), '/DWork=' + str(work), '/O' + str(OUT), '/F%s-%s-windows-x64' % (FILE, VERSION), HERE / 'installer.iss')
    f = OUT / ('%s-%s-windows-x64.exe' % (FILE, VERSION)); print('安装包 %.0f MB sha256:%s' % (f.stat().st_size / 1e6, hashlib.sha256(f.read_bytes()).hexdigest()))
if __name__ == '__main__': main()
