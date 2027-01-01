// 剧本工作台：从首次引导走到导出。页面里的部分，Mac 和 Windows 共用
import { c, cdp, has, js, key, P, sleep, T, text, type, until, xy } from './ui.mjs'
const api = (op, b = {}) => js(`const r=await fetch('/api/${op}',{method:'POST',headers:{'Content-Type':'application/json','X-Zimu':'1'},body:${JSON.stringify(JSON.stringify(b))}});const d=await r.json();if(d.error)throw Error(d.error);return d.value`)
export default async function () {
  await T('引导', async () => {
    await P('首次引导 选要装的'); await c('开始安装', 1); await until('去登录', 40); await sleep(.8); await P('首次引导 登录账号')
    for (let i = 0; i < 6 && await has('去登录'); i++) await c('去登录', 4.6); await c('css:.setCard .ink', 1.6); if (await has('开始使用')) { await P('首次引导 完成'); await c('开始使用', 1.6) }
  })
  await T('新建项目', async () => { await c('css:#startName', .4); await type('最后一把伞'); await P('新建项目'); await c('创建并进入', 2.5) })
  await T('写想法', async () => { await P('剧本讨论 空的'); await c('css:.ProseMirror', .4); await type('雨夜，便利店夜班店员阿禾看见门外有人躲雨，是出租车司机陈叔。阿禾把店里最后一把旧雨伞借给了他。大概半分钟，两场戏，安静一点。'); await P('剧本讨论 写下想法'); await c('开始讨论', 1) })
  await T('逐场入选', async () => { await until('换一版', 30); await sleep(.8); await P('剧本讨论 写好第一场'); await c('入选', 2); await until('换一版', 30); await sleep(.8); await c('入选', 2); await c('去入选剧本', 1.5); await P('入选剧本') })
  await T('转分镜', async () => { await c('全部转成分镜', 1); await until('css:#rough:not([disabled])', 40); await sleep(1); await c('分镜表', 1.3); await P('分镜表'); await c('分镜轨道', 1.3); await P('分镜轨道') })
  await T('预演', async () => { await c('css:#rough', 1.5); await P('预演 确认窗'); await c('开始画', 1.5); await until('全部重画', 40); await sleep(1); await P('预演 画好了'); await key('Escape'); await sleep(1); if (await has('生成预演视频')) await c('css:[aria-label*=关闭],[title*=关闭]', 1); await c('分镜表', 1.3); await P('分镜表 带图') })
  await T('导入导出', async () => { await c('css:#bring', 1.2); await P('导入窗口'); await key('Escape'); await sleep(.6); await c('css:#give', 1.2); await P('导出窗口'); await key('Escape'); await sleep(.6) })
  await T('选模型', async () => { await c('剧本讨论', 1); await c('css:[data-brain]', 1.2); await P('选模型'); await c('推荐', 1.2); await P('推荐'); await key('Escape'); await sleep(.5); await key('Escape') })
  await T('设置', async () => { await c('css:#gear', 1.2); for (const n of ['通用', 'AI 模型', '额度总览', '部署与预登录', '更新']) { await c(n, 1); await P('设置 ' + n) } await key('Escape'); await c('css:#tasks', 1); await P('全部任务'); await key('Escape'); await c('css:#project', 1); await P('项目列表'); await key('Escape'); await sleep(.5) })
  await T('成果', async () => { const d = await api('projects/list'); const at = await api('projects/folder', { id: d.current, step: 'script' }); console.log('成果在', at) })
  await T('删掉再找回', async () => { const d = await api('projects/list'), p = d.items[0]; await api('projects/drop', { id: p.id }); await api('projects/back', { id: p.id }); await js('location.reload()').catch(() => {}); await sleep(3); await P('找回后') })
  await T('深色', async () => { await js('zimuShell.flip()'); await sleep(1.5); for (const n of ['剧本讨论', '入选剧本', '分镜表', '分镜轨道']) { await c(n, 1); await P('深色 ' + n) } await js('zimuShell.flip()'); await sleep(1) })
  await T('小屏幕', async () => { await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 660, deviceScaleFactor: 1, mobile: false }); await sleep(.6); for (const n of ['剧本讨论', '入选剧本', '分镜表', '分镜轨道']) { await c(n, 1); await P('小屏 ' + n) } await cdp('Emulation.clearDeviceMetricsOverride') })
}
