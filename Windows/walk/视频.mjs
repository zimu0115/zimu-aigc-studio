// 视频工作台：新建项目、写剧本、分段、写提示词、生成、视频库里删掉再撤销
import { c, cdp, go, has, js, key, P, pos, sleep, T, text, type, until } from './ui.mjs'
export default async function () {
  await T('新建项目', async () => { await P('第一次打开'); await c('css:#startName', .4); await type('最后一把伞'); await c('创建并进入', 3); await until('添加剧本', 40); await sleep(1); await P('空项目') })
  await T('写剧本', async () => {
    await c('添加剧本', 1.5); await P('添加剧本'); await c('手动写剧本', 1.2); await type('第一段 雨夜\n阿禾站在便利店收银台后面擦杯子，抬头看见门外屋檐下有人躲雨。\n\n第二段 借伞\n阿禾推开便利店的门，把旧雨伞递给陈叔。\n阿禾：拿着吧，明天路过再还我。')
    await sleep(.5); await P('手动写剧本'); await c('完成编辑', 1.2); await c('本地分段', .8); await P('准备分段'); await c('预览分段', 2); await P('分段预览'); await c('采用分段', 2); await P('采用分段后') })
  await T('提示词', async () => { await c('自动写全部提示词（2 段）', 1.5); await P('写提示词 选模型'); await c('开始写', 1.5); await until('重写', 50); await sleep(1); await P('提示词写好'); await c(await has('全部定稿，导入视频（2 段）') ? '全部定稿，导入视频（2 段）' : '全部定稿', 2.5); await P('带到视频页') })
  await T('生成', async () => {
    await go('视频'); await sleep(1); await c('全部生成（2 段）', 1.8); if (await has('就用这一版')) { await P('台词提醒'); await c('就用这一版', 1.5) } await P('生成确认窗')
    for (const b of ['确认收费，开始生成', '确认扣积分，开始生成', '确认生成', '开始生成']) if (await has(b)) { await c(b, 2); break } await P('正在生成'); await until('定稿这条', 60); await sleep(1); await P('做好了') })
  await T('视频库', async () => {
    await c('视频库', 1.5); await P('视频库'); const t = await pos('css:.galleryTile'); for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: t[0] + 80, y: t[1] + 130, button: 'right', clickCount: 1 }); await sleep(.8); await P('右键菜单'); await key('Escape')
    await c('批量管理', 1); await c('css:.galleryTile', .4); await c('css:.galleryTile', .4, 1); await c('批量删除', 1.5); await P('删除确认'); await c('css:[data-act="galleryTrash"]', 4); if (await has('css:.galleryTile')) throw Error('没有删掉'); await P('删掉后')
    await key('z', 2); await sleep(4); if (!await has('css:.galleryTile')) throw Error('撤销后没有回来'); await P('撤销后'); await c('返回', 1) })
  await T('定稿', async () => { await c('定稿这条', 1.5); await c('定稿视频', 1.5).catch(() => {}); await P('定稿视频') })
  await T('设置', async () => { await c('css:#gear', 1.2); for (const n of ['通用', 'AI 模型', '额度总览', '在线画布', '本地连接 API', '部署与预登录', '更新']) if (await has(n)) { await c(n, 1); await P('设置 ' + n) } await key('Escape'); await c('css:#tasks', 1); await P('全部任务'); await key('Escape'); await c('css:#project', 1); await P('项目列表'); await key('Escape'); await sleep(.5) })
  await T('深色', async () => { await js('zimuShell.flip()'); await sleep(1.5); for (const n of ['提示词', '视频']) { await go(n); await sleep(.6); await P('深色 ' + n) } await js('zimuShell.flip()'); await sleep(1) })
  await T('小屏幕', async () => { await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 660, deviceScaleFactor: 1, mobile: false }); await sleep(.6); for (const n of ['提示词', '视频']) { await go(n); await sleep(.6); await P('小屏 ' + n) } await cdp('Emulation.clearDeviceMetricsOverride') })
}
