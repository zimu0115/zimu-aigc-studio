// 从打开安装包一路走到卸载，每一步截一张图。Windows 上（有 GRAB）带安装和卸载；别处只走页面里的部分。
import fs from 'node:fs'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { ask, attach, c, cdp, end, fail, go, has, inFrame, js, key, P, pos, sleep, T, text, type, until, xy } from './ui.mjs'
const WIN = !!process.env.GRAB, NAME = '子牧AIGC工作台', APP = process.env.APP_DIR || '', PART = process.env.PART || 'all'
const on = p => PART === 'all' || PART.split(',').includes(p)
const run = (exe, ...a) => spawn(exe, a, { detached: true, stdio: 'ignore' }).unref()
const quiet = t => sleep(t)
// 屏幕上出现某个标题的窗口
const seen = async (part, sec = 60) => { const r = await ask(`wait ${sec} ${part}`); if (!r.startsWith('有')) throw Error('没等到窗口「' + part + '」：' + r); return r }

if (WIN) {
  console.log(await ask('size 1920x1080'))
  await ask('min GitHub'); await ask('close System Properties'); await T('安装', async () => {
    const f = fs.readdirSync('dist').find(n => n.startsWith('zimu-aigc-')), at = process.env.USERPROFILE + '\\Downloads\\' + f; fs.copyFileSync('dist/' + f, at)
    run('explorer.exe', '/select,' + at); await sleep(5); await P('下载好的安装包', '在「下载」文件夹里，双击它')
    fs.writeFileSync(at + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n'); run('explorer.exe', at); await sleep(12); await P('双击以后', '网上下载的文件，Windows 会先拦一下'); fs.writeFileSync(at + ':Zone.Identifier', '')
    if ((await ask('blue')).startsWith('蓝')) { await ask('click 746,379'); await sleep(1.5); await P('点更多信息以后', '再点「仍要运行」就能装') }
    for (const at of ['1149,705', '1203,265']) if ((await ask('blue')).startsWith('蓝')) { await ask('click ' + at); await sleep(1.5) }
    try { execFileSync('taskkill', ['/F', '/T', '/IM', f]) } catch {} await sleep(1); run(at); await seen('安装 -', 40); await sleep(1.5); await P('安装第一页')
    await ask('key enter'); await sleep(3); await P('正在安装')
    for (let i = 0; i < 90 && !(fs.existsSync(APP + '/unins000.exe') && fs.existsSync(APP + '/app/版本.txt') && fs.existsSync(process.env.USERPROFILE + '/Desktop/' + NAME + '.lnk')); i++) await sleep(1); await sleep(5); await P('装好了')
  })
  await T('换替身', async () => console.log(execFileSync(APP + '/app/runtime/python.exe', ['-B', 'win/walk/stage.py', APP + '/app', '.'], { encoding: 'utf8', env: { ...process.env } })))
  await T('第一次打开', async () => { await ask('key enter'); await seen(NAME, 60); await sleep(.4); await P('刚点开', '等软件启动'); await attach(); await sleep(4); await ask('close Downloads') })
  if (fail.length) end()
} else await attach(20)

if (on('引导')) {
  await T('引导', async () => {
    await P('首次引导 选要装的'); await c('开始安装', 1); await P('首次引导 自动安装'); await until('去登录', 40); await sleep(.8); await P('首次引导 登录账号')
    for (let i = 0; i < 4 && await has('去登录'); i++) await c('去登录', 5); await P('首次引导 登录之后')
    await c('css:.setCard .ink', 1.6); if (await has('开始使用')) { await P('首次引导 完成'); await c('开始使用', 1.6) }
  })
  await T('新建项目', async () => { await c('css:#startName', .4); await P('新建项目'); await type('最后一把伞'); await c('创建并进入', 2.5) })
}
if (on('剧本')) {
  await T('写想法', async () => { await c('css:.ProseMirror', .4); await type('雨夜，便利店夜班店员阿禾看见门外有人躲雨，是出租车司机陈叔。阿禾把店里最后一把旧雨伞借给了他。大概半分钟，两场戏，安静一点。'); await P('剧本 写下想法'); await c('开始讨论', 1); await P('剧本 AI 正在写') })
  await T('逐场入选', async () => { await until('换一版', 30); await sleep(.8); await P('剧本 AI 写好第一场'); await c('入选', 2); await until('换一版', 30); await sleep(.8); await P('剧本 第二场'); await c('入选', 2); await c('去入选剧本', 1.5); await P('剧本 入选剧本') })
  await T('转分镜', async () => { await c('全部转成分镜', 1); await until('css:#drawBoards', 40); await sleep(1); await P('剧本 转成分镜'); await c('分镜表', 1.3); await P('剧本 分镜表'); await c('分镜轨道', 1.3); await P('剧本 分镜轨道') })
  await T('预演', async () => { await c('生成预演分镜', 1.5); await P('预演 确认窗'); await c('开始画', 1.5); await until('全部重画', 40); await sleep(1); await P('预演 画好了'); await key('Escape'); await sleep(1); if (await has('生成预演视频')) await c('css:[aria-label*=关闭],[title*=关闭]', 1); await c('分镜表', 1.3); await P('剧本 分镜表带画面') })
}
if (on('资产')) {
  await T('整理资产', async () => { await go('资产'); await P('资产 自动整理清单'); await until('css:.castRow', 40); await sleep(3); await P('资产 清单整理好了') })
  await T('人物肖像', async () => { await c('生成图片', 1.2); await P('资产 生图确认窗'); await c('开始生成', 1.2); await P('资产 正在生图'); await until('css:.tiny.solid', 40); await sleep(.8); await P('资产 肖像好了'); await c('css:.tiny.solid', 2); await P('资产 肖像定稿') })
  await T('四宫格', async () => { await sleep(3); await c('生成四宫格', 1.2); await P('资产 四宫格设置'); await c('生成四宫格', 1.2); await P('资产 四宫格确认窗'); await c('开始生成', 1.2); await until('css:.tiny.solid', 40); await sleep(.8); await P('资产 四宫格好了'); await c('css:.tiny.solid', 2) })
  await T('其余自动', async () => { await c('全部自动生成', 1.2); await P('资产 全部自动生成'); await c('生成并自动定稿', 2); for (let i = 0; i < 60 && await has('停止自动生成'); i++) await sleep(1); await sleep(2); await P('资产 人物都定稿'); await c('场景', 1.2); await P('资产 场景'); await c('道具', 1.2); await P('资产 道具'); await c('音色', 1.2); await P('资产 音色') })
}
if (on('调色')) await T('调色', async () => { await go('调色'); await sleep(1); await P('调色 打开'); await c('css:.fold', 1); await c('冷蓝夜色', 2.5); await P('调色 现成颜色'); await c('并排看', 1); await P('调色 并排对比'); await c('定稿这张', 2); await P('调色 定稿') })
if (on('提示词')) await T('提示词', async () => {
  await go('提示词'); await sleep(1.5); if (!await has('开始写')) await c('写提示词', 1.2); await P('提示词 选模型'); await c('开始写', 1.5); await P('提示词 正在写'); await until('重写', 40); await sleep(1); await P('提示词 写好了')
  const all = await text(); console.log('第一段带了阿禾：', /阿禾/.test(all.split('视频页')[1]?.split('本段资产')[1] || '')); await c('css:.entity', 1.2, 1); await P('提示词 第二段'); await c('全部定稿', 3); await P('视频 提示词带过来了')
})
if (on('视频')) await T('视频', async () => {
  await c('全部生成（2 段）', 1.8); await P('视频 扣积分确认窗'); await c('确认扣积分，开始生成', 2); await P('视频 正在生成'); await until('定稿这条', 60); await sleep(1.5); await P('视频 做好了'); await c('定稿这条', 1.5)
  await c('css:.entity', 1.2); if (await has('定稿这条')) await c('定稿这条', 1.5); else { await c('css:.entity', 1.2, 1); await until('定稿这条', 30); await c('定稿这条', 1.5) } await c('定稿视频', 1.5); await P('视频 定稿视频')
})
if (on('剪辑')) await T('剪辑', async () => {
  await go('剪辑'); await sleep(1); await P('剪辑 打开'); await c('开始剪辑', 1.2); await P('剪辑 选感觉'); for (const q of ['剧情短片', '自然', '温暖', '电影感']) await c(q, .3); await P('剪辑 点选几个之后'); await c('开始剪辑', 2); await P('剪辑 AI 正在剪')
  await until('重新剪', 50); await sleep(1.5); await P('剪辑 成片'); await c('预览', 1.2); await P('剪辑 三条轨道'); await c('css:.cut', 1); await P('剪辑 选中一段')
})
if (on('设置')) {
  await T('设置', async () => { await c('css:#gear', 1.2); for (const n of ['通用', 'AI 模型', '额度总览', '在线画布', '本地连接 API', '部署与预登录', '更新']) { await c(n, 1); await P('设置 ' + n) } await key('Escape'); await c('css:#tasks', 1); await P('全部任务'); await key('Escape'); await c('css:#project', 1); await P('项目列表'); await key('Escape') })
  await T('推荐和额度圆环', async () => {
    await go('资产'); await c('生图模型', 1.2); await c('推荐', 1.2); await P('推荐 用哪个画'); await c('用这个', 1.5); await P('推荐 换好了'); await key('Escape'); await sleep(.5)
    const [x, y] = await js(`const f=document.querySelector('[data-view=asset]'),a=f.getBoundingClientRect(),q=f.contentDocument.querySelector('[data-q=draw]').getBoundingClientRect();return [a.x+q.x+q.width/2,a.y+q.y+q.height/2]`)
    await xy(x, y, { hover: 1 }); await sleep(.9); if (!await js(`const p=document.querySelector('#quotaPop');return !!p&&p.getBoundingClientRect().height>60`)) throw Error('指着圆环没有出现小卡片'); await P('圆环 指一下'); await c('额度总览', 1.2); await P('圆环 进额度总览'); await key('Escape'); await sleep(.5) })
  await T('深色', async () => { await js('zimuShell.flip()'); await sleep(1.5); for (const n of ['剧本', '资产', '剪辑']) { await go(n); await P('深色 ' + n) } await js('zimuShell.flip()'); await sleep(1) })
}
if (on('小屏')) await T('小屏幕', async () => { // 笔记本常见的 1920×1080 放大 150%，页面里只剩约 1280×660
  if (WIN) { console.log(await ask(`place ${NAME},120,80,1296,720`)); await sleep(1.5) } else await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 660, deviceScaleFactor: 1, mobile: false })
  for (const n of ['剧本', '资产', '调色', '提示词', '视频', '剪辑']) { await go(n); await sleep(.6); await P('小屏 ' + n) } await go('剪辑'); await c('重新剪', 1.2); await P('小屏 剪辑选感觉'); await key('Escape'); await c('css:#gear', 1.2); await P('小屏 设置'); await key('Escape')
})
if (WIN) {
  await T('成果文件夹', async () => { const r = await js(`return (await (await fetch('/api/results/where',{method:'POST',headers:{'Content-Type':'application/json','X-Zimu':'1'},body:'{}'}).catch(()=>null))?.json().catch(()=>null))`).catch(() => null); console.log('成果在', JSON.stringify(r)); const home = process.env.USERPROFILE; for (const d of ['Videos', 'Documents', 'Pictures', 'Desktop']) { const p = path.join(home, d, '子牧AIGC成果', '最后一把伞'); if (fs.existsSync(p)) { run('explorer.exe', p); await sleep(3); await P('成果文件夹'); await ask('close 最后一把伞'); break } } })
  await T('有任务时关窗', async () => { await go('资产'); await c('人物', 1); await c('重新生成', 1.2); await c('开始生成', .3); await ask('close ' + NAME); await sleep(1.5); await P('有任务时关窗口'); await ask('key escape'); await sleep(6) })
  await T('卸载', async () => { await ask('close ' + NAME); await sleep(8); await P('关掉以后的桌面'); run(APP + '\\unins000.exe'); await seen('卸载', 20); await sleep(1); await P('卸载 确认'); await ask('key y'); await sleep(2); await P('卸载 正在卸载'); for (let i = 0; i < 60 && fs.existsSync(APP); i++) await sleep(1); await sleep(3); await P('卸载 完成'); await ask('key enter') })
}
end()
