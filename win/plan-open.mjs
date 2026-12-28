export default async ({ js, shot, ok, sleep }) => {
  await sleep(6000); await shot('1 第一次打开')
  ok('按 Windows 的样子排', await js(`document.documentElement.classList.contains('win')`))
  ok('能选文件的接口在', await js(`typeof window.webkit?.messageHandlers?.zimuFiles?.postMessage==='function'`))
  ok('Ctrl 当 ⌘ 用', await js(`new KeyboardEvent('keydown',{ctrlKey:true}).metaKey===true`))
  ok('没有 Mac 的说法', !(await js(`/访达|⌘|Mac/.test(document.body.innerText)`)), await js(`(document.body.innerText.match(/.{0,20}(访达|⌘|Mac).{0,20}/)||[''])[0]`))
  const say = await js(`fetch('/health').then(r=>r.text())`); console.log(say)
  await js(`(async()=>{for(const [op,b] of [['add',{name:'云端试用'}]])await fetch('/api/projects/'+op,{method:'POST',headers:{'Content-Type':'application/json','X-Zimu':'1'},body:JSON.stringify(b)}).then(r=>r.text()).then(t=>console.log(t));location.reload()})()`)
  await sleep(9000); await shot('2 有项目以后')
  for (const [i, name] of ['剧本', '资产', '调色', '提示词', '视频', '剪辑'].entries()) { await js(`zimuShell.go(${i})`); await sleep(3500); await shot(`3-${i + 1} ${name}`) }
  await js(`zimuShell.settings()`); await sleep(2500); await shot('4 全局设置')
}
