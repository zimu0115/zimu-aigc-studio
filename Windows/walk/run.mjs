// 一个软件从打开走到最后。W=总台/资产/视频/剧本，EXE=装好的程序。有 GRAB（Windows）时每步截整个桌面，再试几样只有真窗口才有的本事
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { ask, attach, bad, c, cdp, end, fail, go, has, key, P, pos, sleep, T } from './ui.mjs'
const W = process.env.W, NAME = { 总台: '子牧AIGC工作台', 资产: '子牧资产工作台', 视频: '子牧视频生成工作台', 剧本: '子牧剧本工作台' }[W], WIN = !!process.env.GRAB
if (WIN) {
  console.log(await ask('size 1920x1080')); await ask('min GitHub'); spawn(process.env.EXE, [], { detached: true, stdio: 'ignore' }).unref()
  await sleep(2); await P('刚点开'); console.log(await ask('wait 60 ' + NAME)); await attach(); await sleep(5); await P('窗口出来了')
} else await attach(20)
const walk = (await import('./' + W + '.mjs')).default
await walk()
if (WIN && W === '视频') {
  const home = process.env.USERPROFILE, box = path.join(home, '参考 资产'), to = path.join(home, 'Downloads')
  await T('拖文件夹进来', async () => {
    fs.mkdirSync(path.join(box, '场景'), { recursive: true }); fs.copyFileSync('Windows/对照/in/图1.jpg', path.join(box, '场景/便利店.jpg')); fs.copyFileSync('Windows/对照/in/图2.jpg', path.join(box, '陈叔.jpg'))
    await go('提示词'); await sleep(1); await c('参考资产', 1.5); await P('参考资产'); const at = await pos('css:.libraryBody,#gridAssets,#box') || [700, 300, 200, 200], x = at[0] + at[2] / 2, y = at[1] + at[3] / 2
    for (const type of ['dragEnter', 'dragOver', 'drop']) { await cdp('Input.dispatchDragEvent', { type, x, y, data: { items: [], files: [box], dragOperationsMask: 1 } }); await sleep(.4) }
    await sleep(6); await P('拖进文件夹以后'); if (!await has('css:img[src*="media"]')) throw Error('图没有进来'); await key('Escape'); await sleep(.6) })
  await T('批量下载', async () => {
    await go('视频'); await sleep(1); await c('视频库', 1.5); await c('批量管理', 1); await c('css:.galleryTile', .4); const was = fs.readdirSync(to).length; await c('批量下载', 1.5); console.log(await ask('wait 15 选择文件夹')); await sleep(1); await P('选保存位置'); await ask('key enter'); await sleep(4); await P('下载之后')
    console.log('下载文件夹', fs.readdirSync(to).slice(0, 8)) })
}
if (WIN) await T('关掉再打开', async () => {
  await ask('close ' + NAME); await sleep(7); spawn(process.env.EXE, [], { detached: true, stdio: 'ignore' }).unref(); console.log(await ask('wait 60 ' + NAME)); await attach(); await sleep(6); await P('重新打开 东西还在'); await ask('close ' + NAME); await sleep(5) })
const real = bad.filter(x => !/autofocus|favicon/.test(x)); if (real.length) { fail.push('页面报错'); console.log('页面报错', real.slice(0, 8).join('\n')) }
end()
