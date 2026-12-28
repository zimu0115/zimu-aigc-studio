# 用中文用户名的账号跑一遍。user.ps1 走＝装好、从引导走到剪辑；user.ps1 装＝真装官方小工具、真合成一条。由 build.yml 的 zhuser 任务用新建的账号启动
param($part)
[Console]::OutputEncoding = [Text.Encoding]::UTF8; Set-Location $PSScriptRoot\..\..; $bad = 0
$h = [Environment]::GetFolderPath('UserProfile'); $env:USERPROFILE = $h; $env:HOMEDRIVE = $h.Substring(0, 2); $env:HOMEPATH = $h.Substring(2); $env:LOCALAPPDATA = "$h\AppData\Local"; $env:APPDATA = "$h\AppData\Roaming"; $env:TEMP = $env:TMP = "$h\AppData\Local\Temp"; $env:USERNAME = [Environment]::UserName
mkdir $env:TEMP -Force | Out-Null; "我是 $env:USERNAME，家在 $h"; if ($h -notmatch '[\u4e00-\u9fff]') { '没过 用户文件夹不是中文的'; exit 1 }
$w = Get-Content where.json -Encoding utf8 | ConvertFrom-Json; $env:ZIMU_FF = $w.ff; $env:ZIMU_STUB = $w.stub; $env:PYTHONUTF8 = '1'; $env:PYTHONDONTWRITEBYTECODE = '1'
$e = (Get-ChildItem dist\zimu-aigc-*.exe)[0].FullName; $p = Start-Process $e -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/LOG=setup.log' -PassThru; $null = $p.Handle; if (-not $p.WaitForExit(180000)) { $p.Kill() }; "安装退出码 $($p.ExitCode)"
$app = "$env:LOCALAPPDATA\Programs\ZimuAIGCStudio"; $py = "$app\app\runtime\python.exe"; if (-not (Test-Path $py)) { '没过 没装到自己的文件夹'; Get-Content setup.log -Tail 30; exit 1 }
if ($part -eq '走') {
  & $py -B win/walk/stage.py "$app\app" .; $env:ZIMU_FAKE = '1'; $env:ZIMU_FAKE_DELAY = '1.5'; $env:ZIMU_DEBUG_PORT = '9333'; $env:PORT_CDP = '9333'; $env:OUT = 'out'
  Start-Process "$app\子牧AIGC工作台.exe"; & $w.node win/walk/walk.mjs; $bad += $LASTEXITCODE
  '== 存档'; Get-ChildItem "$env:LOCALAPPDATA\子牧AIGC工作台" | Select-Object Name, Length | Format-Table -Auto; '== 成果'; Get-ChildItem $h -Recurse -File -ErrorAction SilentlyContinue | Where-Object FullName -match '子牧AIGC成果' | Select-Object -First 12 -ExpandProperty FullName
  Get-Content "$env:LOCALAPPDATA\子牧AIGC工作台\日志.txt" -Encoding utf8 -Tail 30 -ErrorAction SilentlyContinue
} else {
  & $py win/live.py "$app\app" agy libtv codex pins enlarge montage remotion; $bad += $LASTEXITCODE
  Copy-Item "$app\app\win\models" win\models -Recurse -Force; & $py -B tests/剪辑测试.py; $bad += $LASTEXITCODE
}
"没过 $bad"; exit $bad
