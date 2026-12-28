// 像人一样用一遍外壳：按键、选文件、下载、重复打开、后台断了再连、换深色、关窗。
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
const env = { ...process.env }; delete env.PSModulePath
const ps = code => execFileSync('powershell', ['-NoProfile', '-STA', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8;Add-Type -A System.Windows.Forms,System.Drawing,Microsoft.VisualBasic;' + code], { encoding: 'utf8', env, timeout: 40000 }).trim()
const EXE = process.env.APP_EXE, NAME = '子牧AIGC工作台', out = process.argv[3]
const front = `$p=Get-Process | ? { $_.MainWindowTitle -eq '${NAME}' } | Select -First 1; [Microsoft.VisualBasic.Interaction]::AppActivate($p.Id); Start-Sleep -Milliseconds 400;`
const keys = k => ps(front + `[Windows.Forms.SendKeys]::SendWait('${k}')`), type = (text, wait = 1800) => ps(`Start-Sleep -Milliseconds ${wait}; [Windows.Forms.Clipboard]::SetText('${text}'); [Windows.Forms.SendKeys]::SendWait('^a^v'); Start-Sleep -Milliseconds 400; [Windows.Forms.SendKeys]::SendWait('{ENTER}')`)
const screen = name => ps(`$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save('${process.cwd().replaceAll('\\', '/')}/${out}/${name}.png')`)
const count = n => +ps(`@(Get-Process '${n}' -ErrorAction SilentlyContinue).Count`)
export default async ({ js, ok, sleep, bad }) => {
  const at = () => js(`document.querySelector('#stages [aria-pressed=true]')?.textContent.trim()`), step = async (name, fn) => { try { await fn() } catch (e) { ok(name, false, String(e.message).slice(0, 500)) } }
  await sleep(5000)
  await step('按键换页', async () => { await js(`document.body.focus()`); keys('^3'); await sleep(2500); const a = await at(); keys('^2'); await sleep(2500); const b = await at(); ok('Ctrl+3、Ctrl+2 换页', a === '调色' && b === '资产', a + ' ' + b) })
  await step('放大', async () => { const a = await js('devicePixelRatio'); keys('^{+}'); await sleep(900); const b = await js('devicePixelRatio'); keys('^0'); await sleep(900); ok('Ctrl+加号放大，Ctrl+0 还原', b > a && await js('devicePixelRatio') === a, `${a} ${b}`) })
  await step('全屏', async () => { const a = await js('innerHeight'); keys('{F11}'); await sleep(1500); const b = await js('innerHeight===screen.height'); screen('5 全屏'); keys('{F11}'); await sleep(1500); ok('F11 全屏再退回', b && await js('innerHeight') === a, `${a} ${b} ${await js('innerHeight')}`) })
  await step('选文件', async () => { fs.mkdirSync('D:/选 图', { recursive: true }); fs.copyFileSync('win/对照/in/图0.jpg', 'D:/选 图/林夏.jpg'); const got = js(`webkit.messageHandlers.zimuFiles.postMessage({action:'pick',types:['png','jpg'],multiple:false})`); await sleep(1500); screen('6 选文件窗口'); type('D:\\选 图\\林夏.jpg'); ok('选文件', (await got).paths[0] === 'D:\\选 图\\林夏.jpg', JSON.stringify(await got)) })
  await step('选文件夹', async () => { const got = js(`webkit.messageHandlers.zimuFiles.postMessage({action:'pick',types:[],multiple:false,folders:true,place:true,at:'D:\\\\选 图'})`); await sleep(1500); screen('7 选文件夹窗口'); type('D:\\选 图'); ok('选文件夹', /选 图$/.test((await got).paths[0] || ''), JSON.stringify(await got)) })
  await step('取消选择', async () => { const got = js(`webkit.messageHandlers.zimuFiles.postMessage({action:'pick',types:['png'],multiple:true})`); await sleep(1800); ps(`[Windows.Forms.SendKeys]::SendWait('{ESC}')`); ok('取消选文件', (await got).paths.length === 0) })
  await step('下载', async () => { const d = process.env.USERPROFILE + '/Downloads/'; for (const n of [1, 2]) { await js(`(()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['内容']));a.download='导出 试试.txt';a.click()})()`); await sleep(1800) } ok('下载到「下载」文件夹，重名不覆盖', fs.existsSync(d + '导出 试试.txt') && fs.existsSync(d + '导出 试试-2.txt')); screen('8 下载提示') })
  await step('复制', async () => { await js(`navigator.clipboard.writeText('提示词 é')`); ok('网页里复制文字', ps(`Get-Clipboard`) === '提示词 é', ps(`Get-Clipboard`)) })
  await step('提问框', async () => { const got = js(`confirm('要移除这张图吗？')`); await sleep(1500); screen('9 提问框'); ps(`[Windows.Forms.SendKeys]::SendWait('{ENTER}')`); ok('提问框能确认', await got === true) })
  await step('重复打开', async () => { spawn(EXE, { detached: true, stdio: 'ignore' }).unref(); await sleep(4000); ok('再点一次图标，不会开出两个', count(NAME) === 1, '' + count(NAME)) })
  await step('深色', async () => { await js(`fetch('/health');zimuShell.flip()`); await sleep(1500); screen('10 换深色'); ok('换成深色', await js(`document.documentElement.classList.contains('dark')`)); await js(`zimuShell.flip()`) })
  await step('打开文件夹', async () => { keys('^j'); await sleep(3000); const n = ps(`@((New-Object -ComObject Shell.Application).Windows() | % { $_.Document.Folder.Self.Path }) -join '|'`); ok('Ctrl+J 打开下载文件夹', /Downloads/i.test(n), n) })
  await step('后台断了', async () => { const r = await js(`fetch('/health').then(r=>r.json())`); ps(`Stop-Process -Id ${r.pid} -Force`); await sleep(3000); screen('11 后台停了'); keys('^r'); await sleep(12000); screen('12 重新连上') ; const again = await fetch('http://127.0.0.1:8830/health').then(r => r.json()).catch(() => ({})); ok('后台意外停了，能重新打开', again.pid && again.pid !== r.pid, JSON.stringify(again)) })
  bad.length = 0      // 上一步故意弄断过，那时的报错不算
  await step('关窗', async () => { ps(front + `[Windows.Forms.SendKeys]::SendWait('%{F4}')`); await sleep(9000); ok('关掉窗口，后台都退干净', count(NAME) === 0 && +ps(`@(Get-Process python -ErrorAction SilentlyContinue | ? { $_.Path -like '*工作台*' }).Count`) === 0, count(NAME) + ' ' + ps(`Get-Process python -ErrorAction SilentlyContinue | % { $_.Path }`)) })
}
