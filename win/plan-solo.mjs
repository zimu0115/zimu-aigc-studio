// 资产独立版：打开、建项目、资产和调色各截一张。
export default async ({ js, shot, ok, sleep }) => {
  await sleep(6000); await shot('资产版 1 第一次打开')
  ok('名字是子牧资产工作台', /子牧资产工作台/.test(await js(`document.title+document.body.innerText`)))
  const r = await js(`fetch('/health').then(r=>r.json())`); ok('用自己的端口', location_ok(await js('location.port')), JSON.stringify(r))
  ok('只有资产和调色', await js(`[...document.querySelectorAll('#stages button')].filter(b=>b.offsetParent).map(b=>b.textContent.trim()).join()`) === '资产,调色', await js(`[...document.querySelectorAll('#stages button')].map(b=>b.textContent.trim()).join()`))
  ok('没有 Mac 的说法', !/⌘|访达|废纸篓|这台 Mac/.test(await js(`document.body.innerText+[...document.querySelectorAll('iframe')].map(f=>{try{return f.contentDocument.body.innerText}catch{return ''}}).join()`)))
}
const location_ok = p => p === '8850'
