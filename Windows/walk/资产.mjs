// 资产工作台：人物从一句话做到定稿，场景、道具、调色都看一遍
import { c, cdp, go, has, js, key, list, P, sleep, T, text, type, until, xy } from './ui.mjs'
export default async function () {
  await T('引导', async () => {
    await P('首次引导 选要装的'); await c(await has('开始安装') ? '开始安装' : '下一步', 1); await until('去登录', 40); await sleep(.8); await P('首次引导 登录账号')
    for (let i = 0; i < 6 && await has('去登录'); i++) await c('去登录', 4.6); await c('css:.setCard .ink', 1.6); if (await has('开始使用')) { await P('首次引导 完成'); await c('开始使用', 1.6) }
  })
  const wait = async (re, sec = 40) => { for (let n = 0; n < sec; n++) { if (re.test(await text())) return; await sleep(1) } throw Error('等了 ' + sec + ' 秒也没有 ' + re) }
  await T('讨论人物', async () => {
    await P('打开 空的'); await c('男', .3); await c('沉稳', .3); await c('现代', .3); if (!await has('css:#pd-background')) await c('基础设定', .8)
    await c('css:#pd-background', .4); await type('陈叔，58 岁，开了三十年夜班出租车。话不多，爱笑，左手腕戴一块旧表。'); await P('选标签 写小传'); await c('开始讨论', 1); await P('AI 正在写'); await until('查看并编辑', 40); await sleep(1); await P('讨论 第一轮')
    await c('探索长相', 1.5); await P('探索长相'); await key('Escape'); await sleep(.8); if (await has('探索 3 个') || !await has('生成肖像')) throw Error('Esc 没有只关小窗') })
  await T('出图', async () => { await c('css:.pd-name input,input.pd-name,#pd-name', .3).catch(() => {}); await c('生成肖像', 1.5); await P('生图确认窗'); await c('开始生成', 1.2); await P('正在生图'); await until('css:[data-a^="final:"]', 40); await sleep(.8); await P('肖像好了'); await c('css:[data-a^="final:"]', 2); await P('肖像定稿') })
  await T('四宫格', async () => { await sleep(3); await c('生成四宫格', 1.2); await P('四宫格设置'); await c('生成四宫格', 1.2); await P('四宫格确认窗'); await c('开始生成', 1.2); await until('css:[data-a^="final:"]', 40); await sleep(.8); await c('css:[data-a^="final:"]', 2); await P('四宫格定稿') })
  for (const n of ['场景', '道具', '音色']) await T(n, async () => { await c(n, 1.2); await P(n + ' 打开') })
  await T('调色', async () => { await c('调色', 1.5); await P('调色 打开') })
  await T('设置', async () => { await c('css:#gear', 1.2); for (const n of ['通用', 'AI 模型', '额度总览', '部署与预登录', '更新']) { await c(n, 1); await P('设置 ' + n) } await key('Escape'); await c('css:#tasks', 1); await P('全部任务'); await key('Escape'); await c('css:#project', 1); await P('项目列表'); await key('Escape'); await sleep(.5) })
  await T('深色', async () => { await js('zimuShell.flip()'); await sleep(1.2); for (const n of ['人物', '场景', '调色']) { await c(n, 1); await P('深色 ' + n) } await js('zimuShell.flip()'); await sleep(1) })
  await T('小屏幕', async () => { await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 660, deviceScaleFactor: 1, mobile: false }); await sleep(.6); for (const n of ['人物', '场景', '音色', '调色']) { await c(n, 1); await P('小屏 ' + n) } await cdp('Emulation.clearDeviceMetricsOverride') })
}
