// 云端试开用：连上工作台窗口的调试口，点页面、截图、收报错。用法：node see.mjs 端口 输出文件夹 脚本名
import fs from 'node:fs'
const [,, port, out, plan] = process.argv, sleep = ms => new Promise(r => setTimeout(r, ms)); fs.mkdirSync(out, { recursive: true })
let page; for (let i = 0; i < 120 && !page; i++) { try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(p => p.type === 'page' && p.url.startsWith('http://127.0.0.1')) } catch {} if (!page) await sleep(500) }
if (!page) { console.log('没过 窗口里没有出现工作台页面'); process.exit(1) }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j }); let n = 0; const wait = new Map, bad = []
ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (/favicon\.ico|libtv\/info/.test(JSON.stringify(m.params?.entry || ''))) return; if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id) } else if (m.method === 'Runtime.exceptionThrown') bad.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') bad.push(m.params.entry.text + ' ' + (m.params.entry.url || '')) }
const cdp = (method, params = {}) => new Promise(r => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })) })
const js = async code => { const r = await cdp('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result?.exceptionDetails) throw Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result?.result?.value }
const shot = async name => { const r = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); fs.writeFileSync(`${out}/${name}.jpg`, Buffer.from(r.result.data, 'base64')) }
let missed = 0; const ok = (name, yes, why = '') => { console.log(yes ? '通过' : '没过', name, yes ? '' : why); if (!yes) missed++ }
await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable')
await (await import(new URL('./' + plan, import.meta.url))).default({ js, shot, ok, sleep, cdp, bad })
ok('页面没有报错', !bad.length, bad.slice(0, 8).join('\n')); process.exit(missed ? 1 : 0)
