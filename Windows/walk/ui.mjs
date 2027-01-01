// 像人一样操作工作台：按看得见的字找按钮，用真的鼠标点、键盘打字。截图：Windows 上截整个桌面，别处只截页面。
import fs from 'node:fs'
import { spawn } from 'node:child_process'
const PORT = process.env.PORT_CDP || '9333', OUT = process.env.OUT || 'shots', VP = process.env.VP || ':8840'
fs.mkdirSync(OUT, { recursive: true })
export const sleep = t => new Promise(r => setTimeout(r, t * 1e3))
let page, ws, n = 0; const w = new Map, ctx = new Map; export const bad = [], notes = []
export const cdp = (method, params = {}) => new Promise((a, b) => { w.set(++n, [a, b]); setTimeout(b, 6e4, Error('页面一分钟没有回应')); ws.send(JSON.stringify({ id: n, method, params })) })
export async function attach(tries = 120) {
  page = null; for (let i = 0; i < tries && !page; i++) { try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(p => p.type === 'page' && p.url.startsWith('http://127.0.0.1')) } catch {} if (!page) await sleep(.5) }
  if (!page) throw Error('没有等到工作台页面')
  ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
  ws.onmessage = e => { const m = JSON.parse(e.data), p = m.params
    if (m.method === 'Runtime.executionContextCreated' && p.context.auxData?.isDefault) ctx.set(p.context.auxData.frameId, p.context.id)
    if (m.method === 'Runtime.exceptionThrown') bad.push('页面报错 ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text).slice(0, 300))
    if (m.method === 'Log.entryAdded' && p.entry.level === 'error' && !/favicon/.test(p.entry.url || '')) bad.push(`${p.entry.text} ${p.entry.url || ''}`.slice(0, 260))
    if (m.id) { const q = w.get(m.id); w.delete(m.id); m.error ? q?.[1](Error(m.error.message)) : q?.[0](m.result) } }
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable')
}
const run = async (code, id) => { const r = await cdp('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true, ...(id ? { contextId: id } : {}) }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || 'js'); return r.result.value }
export const js = code => run(code)
export const inFrame = async (part, code) => { const { frameTree } = await cdp('Page.getFrameTree'), all = []; (function go(t) { all.push(t.frame); (t.childFrames || []).forEach(go) })(frameTree); const f = all.find(f => f.url.includes(part)); if (!f) throw Error('没有这个页面 ' + part); return run(code, ctx.get(f.id)) }
const LIB = `const docs=[];const walk=(d,x,y)=>{docs.push([d,x,y]);for(const f of d.querySelectorAll('iframe')){const r=f.getBoundingClientRect();if(r.width<3||getComputedStyle(f).visibility=='hidden')continue;try{f.contentDocument&&walk(f.contentDocument,x+r.left+f.clientLeft,y+r.top+f.clientTop)}catch{}}};walk(document,0,0);
const nm=s=>(s||'').replace(/\\s+/g,' ').trim(),CL='button,a,[role=button],[role=tab],[role=option],[role=menuitem],[role=radio],summary,label,input,textarea,select,[contenteditable=true],[tabindex]';
const vis=(e,d)=>{const r=e.getBoundingClientRect();if(r.width<2||r.height<2)return 0;const h=d.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return h&&(e.contains(h)||h.contains(e))};
const find=q=>{const all=[];for(const [d,x,y] of docs.slice().reverse()){let L=q.startsWith('css:')?[...d.querySelectorAll(q.slice(4))]:[...d.querySelectorAll(CL)];if(!q.startsWith('css:')){const t=e=>nm(e.innerText||e.value),a=e=>[e.getAttribute('aria-label'),e.title,e.placeholder].map(nm);let M=L.filter(e=>t(e)===q);if(!M.length)M=L.filter(e=>a(e).includes(q));if(!M.length)M=L.filter(e=>t(e).startsWith(q));if(!M.length)M=L.filter(e=>t(e).includes(q));L=M}
for(const e of L)all.push([e,d,x,y])}return all};`
const where = (q, i) => `let a=find(${JSON.stringify(q)}),v=a.filter(([e,d])=>vis(e,d));if(!v.length&&a.length){a[0][0].scrollIntoView({block:'center'});await new Promise(r=>setTimeout(r,400));v=a.filter(([e,d])=>vis(e,d))}const m=v[${i}];if(!m)return null;const r=m[0].getBoundingClientRect();return [Math.round(r.left+m[2]),Math.round(r.top+m[3]),Math.round(r.width),Math.round(r.height),!!m[0].disabled]`
const inV = async code => { const f = await js(`const f=[...document.querySelectorAll('iframe')].find(f=>f.src.includes('${VP}')&&f.getBoundingClientRect().width>3&&getComputedStyle(f).visibility!=='hidden');if(!f)return null;const r=f.getBoundingClientRect();return [r.left,r.top]`); return f && [f, await inFrame(VP, code)] }
export const pos = async (q, i = 0) => { const r = await js(LIB + where(q, i)); if (r) return r; const v = await inV(LIB + where(q, i)); return v && v[1] && [v[1][0] + v[0][0], v[1][1] + v[0][1], v[1][2], v[1][3], v[1][4]] }
export const has = q => pos(q).then(Boolean)
export const xy = async (x, y, o = {}) => { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); if (o.hover) return; for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: o.button || 'left', clickCount: 1 }) }
export const c = async (q, t = .7, i = 0, o = {}) => { let r; for (let k = 0; k < (o.tries || 12) && (!(r = await pos(q, i)) || r[4]); k++) await sleep(.4); if (!r) throw Error('找不到「' + q + '」'); if (r[4]) throw Error('「' + q + '」一直是灰的，点不了'); await xy(r[0] + r[2] / 2, r[1] + r[3] / 2, o); await sleep(t); return r }
export const type = async s => { await cdp('Input.insertText', { text: s }); await sleep(.3) }
export const key = async (k, modifiers = 0) => { for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: { Escape: 27, Enter: 13, Backspace: 8, Delete: 46 }[k] || k.toUpperCase().charCodeAt(0), modifiers }); await sleep(.5) }
export const until = async (q, sec = 30) => { for (let k = 0; k < sec * 2; k++) { const r = await pos(q); if (r && !r[4]) return r; await sleep(.5) } throw Error('等了 ' + sec + ' 秒也没有「' + q + '」') }
export const text = async () => { const a = await js(LIB + `return docs.map(([d])=>nm(d.body.innerText)).join('\\n---\\n')`), v = await inV(`return document.body.innerText`); return a + (v ? '\n---视频页\n' + v[1] : '') }
const LS = LIB + `const o=[];for(const [d,x,y] of docs)for(const e of d.querySelectorAll(CL)){if(!vis(e,d))continue;const r=e.getBoundingClientRect(),t=nm(e.innerText||e.value).slice(0,34),a=nm(e.getAttribute('aria-label')||e.title||e.placeholder).slice(0,40);o.push([Math.round(r.left+x),Math.round(r.top+y),Math.round(r.width),Math.round(r.height),t,a===t?'':a,(e.id||'')+'.'+e.className.toString().slice(0,22),e.disabled?'灰':''].join('|'))}return o.join('\\n')`
export const list = async () => { const v = await inV(LS); return await js(LS) + (v ? '\n-- 视频页 ' + v[0] + '\n' + v[1] : '') }
export const go = async name => { const [x, y] = await js(`const b=[...document.querySelectorAll('#stages button')].find(b=>b.textContent.trim()===${JSON.stringify(name)}).getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]`); await xy(x, y); await sleep(2) }

// ---- 截图和记录 ----
let grab, told = []; if (process.env.GRAB) { grab = spawn(process.env.GRAB, ['-I', new URL('./grab.py', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')].map(decodeURIComponent), { stdio: ['pipe', 'pipe', 'inherit'] }); grab.stdout.setEncoding('utf8'); grab.stdout.on('data', s => s.split('\n').filter(Boolean).forEach(l => { console.log('  桌面', l); told.shift()?.(l) })) }
export const ask = line => new Promise(r => { told.push(r); grab.stdin.write(line + '\n') })
let no = +(process.env.FROM || 0)
export const P = async (name, say = '') => { const f = `${String(++no).padStart(2, '0')} ${name}`; if (grab) await ask('shot ' + OUT + '/' + f + '.png'); else { const r = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${OUT}/${f}.png`, Buffer.from(r.data, 'base64')) } notes.push({ file: f + '.png', name, say, bad: bad.splice(0) }); console.log('图', f, notes.at(-1).bad.length ? '页面报错：' + notes.at(-1).bad.join(' ; ') : ''); save() }
const save = () => fs.writeFileSync(OUT + '/记录.json', JSON.stringify(notes, null, 1))
// 出错时留下证据：后台停在哪一行、任务是什么状态、接口多久才回
let dumps = 0; async function why() {
  if (process.platform !== 'win32' || dumps++ > 2) return; const D = process.env.LOCALAPPDATA + '/子牧AIGC工作台', say = (...a) => console.log('  证据', ...a)
  try { const t = Date.now(), r = await fetch('http://127.0.0.1:' + (process.env.PORT_APP || 8830) + '/health', { signal: AbortSignal.timeout(8e3) }); say('后台回应', r.status, Date.now() - t, '毫秒') } catch (e) { say('后台没有回应', e.message) }
  try { for (const id of fs.readdirSync(D + '/任务')) { const j = JSON.parse(fs.readFileSync(`${D}/任务/${id}/job.json`, 'utf8')), at = `${D}/任务/${id}/${j.attempt}`; if (j.state === '完成') continue
    say(j.step, j.title, j.state, j.kind, j.why, '已过', Math.round(Date.now() / 1e3 - j.time), '秒', fs.existsSync(at) ? fs.readdirSync(at).join(' ') : '没有文件夹'); for (const f of ['err.log', 'out.log', 'exit', 'started']) if (fs.existsSync(at + '/' + f)) say(f, fs.readFileSync(at + '/' + f, 'utf8').slice(-900)) } } catch (e) { say('任务读不了', e.message) }
  try { const { execFileSync: x } = await import('node:child_process'), o = { encoding: 'utf8', timeout: 25e3, stdio: ['ignore', 'pipe', 'pipe'] }
    for (const l of x('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"name='python.exe' or name='pythonw.exe'\" | % { \"$($_.ProcessId) $($_.CommandLine)\" }"], o).split('\n').filter(l => /ZimuAIGC/.test(l))) { say(l.slice(0, 200)); try { say(x('py-spy', ['dump', '--pid', l.trim().split(' ')[0]], o).slice(0, 6000)) } catch (e) { say('看不了', String(e.stderr || e.message).slice(0, 200)) } } } catch (e) { say('进程列不出', e.message.slice(0, 200)) }
  try { say('日志', fs.readFileSync(D + '/日志.txt', 'utf8').slice(-2500)) } catch {}
}
export const fail = []
export const T = async (name, f) => { try { await f(); if (grab) { const r = await ask('wait 0 System Error'); if (r.startsWith('有')) throw Error('冒出系统报错窗：' + r) } } catch (e) { fail.push(name); console.log('没过', name, String(e.message || e).slice(0, 400)); try { console.log((await list()).slice(0, +(process.env.LONG || 2600))) } catch {} await P('没走通 ' + name, String(e.message || e).slice(0, 300)).catch(() => {}); await why(); try { await key('Escape') } catch {} } }
export const end = () => { save(); console.log(fail.length ? '没过 ' + fail.length + ' 步：' + fail.join('、') : '全部走通'); grab?.stdin.end(); process.exit(fail.length ? 1 : 0) }
