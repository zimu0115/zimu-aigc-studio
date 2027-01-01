// 总台：从首次引导一路走到成片，再看设置、深色和小屏幕。页面里的部分，Mac 和 Windows 共用
import { c, cdp, go, has, inFrame, js, key, P, pos, sleep, T, text, type, until, xy } from './ui.mjs'
const on = p => !process.env.PART || process.env.PART.split(',').includes(p)
// 生成前的确认：有台词提醒就先过，再点真正的那一个
const sure = async () => { if (await has('就用这一版')) await c('就用这一版', 1.5); for (const b of ['确认扣积分，开始生成', '确认收费，开始生成', '确认生成', '开始生成']) if (await has(b)) { await P('视频 扣积分确认窗'); return c(b, 2) } throw Error('没有找到确认按钮') }
export default async function () {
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
  await T('人物肖像', async () => { await c('生成图片', 1.2); await P('资产 生图确认窗'); await c('开始生成', 1.2); await P('资产 正在生图'); await until('css:[data-a^="final:"]', 40); await sleep(.8); await P('资产 肖像好了'); await c('css:[data-a^="final:"]', 2); await P('资产 肖像定稿') })
  await T('四宫格', async () => { await sleep(3); await c('生成四宫格', 1.2); await P('资产 四宫格设置'); await c('生成四宫格', 1.2); await P('资产 四宫格确认窗'); await c('开始生成', 1.2); await until('css:[data-a^="final:"]', 40); await sleep(.8); await P('资产 四宫格好了'); await c('css:[data-a^="final:"]', 2) })
  await T('其余自动', async () => { await c('全部自动生成', 1.2); await P('资产 全部自动生成'); await c('生成并自动定稿', 2); for (let i = 0; i < 60 && await has('停止自动生成'); i++) await sleep(1); await sleep(2); await P('资产 人物都定稿'); await c('场景', 1.2); await P('资产 场景'); await c('道具', 1.2); await P('资产 道具'); await c('音色', 1.2); await P('资产 音色') })
}
if (on('调色')) await T('调色', async () => { await go('调色'); await sleep(1); await P('调色 打开'); await c('css:.fold', 1); await c('冷蓝夜色', 2.5); await P('调色 现成颜色'); await c('并排看', 1); await P('调色 并排对比'); await c('定稿这张', 2); await P('调色 定稿') })
if (on('提示词')) await T('提示词', async () => {
  await go('提示词'); await sleep(1.5); if (!await has('开始写')) await c('写提示词', 1.2); await P('提示词 选模型'); await c('开始写', 1.5); await P('提示词 正在写'); await until('重写', 40); await sleep(1); await P('提示词 写好了')
  const all = await text(); console.log('第一段带了阿禾：', /阿禾/.test(all.split('视频页')[1]?.split('本段资产')[1] || '')); await c('css:.entity', 1.2, 1); await P('提示词 第二段'); await c('全部定稿', 3); await P('视频 提示词带过来了')
})
if (on('视频')) await T('视频', async () => {
  await c('全部生成（2 段）', 1.8); await sure(); await P('视频 正在生成'); await until('定稿这条', 60); await sleep(1.5); await P('视频 做好了'); await c('定稿这条', 1.5)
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
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 660, deviceScaleFactor: 1, mobile: false })
  for (const n of ['剧本', '资产', '调色', '提示词', '视频', '剪辑']) { await go(n); await sleep(.6); await P('小屏 ' + n) } await go('剪辑'); await c('重新剪', 1.2); await P('小屏 剪辑选感觉'); await key('Escape'); await c('css:#gear', 1.2); await P('小屏 设置'); await key('Escape')
})
await cdp('Emulation.clearDeviceMetricsOverride').catch(() => {})
}
