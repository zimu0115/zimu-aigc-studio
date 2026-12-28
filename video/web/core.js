'use strict'
// 提示词页和视频页共用的底子：读写后台、素材和任务、弹窗、菜单、提示。
const $=id=>document.getElementById(id),root=document.documentElement
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt()+';')
const nap=ms=>new Promise(r=>setTimeout(r,ms))
const state={csrf:'',boot:null,project:null,epoch:0,assets:[],jobs:[],loaded:false}
const btn=(act,html,cls='',title='',off=false)=>`<button type="button" data-act="${esc(act)}" class="${cls}"${title?` title="${esc(title)}"`:''}${off?' disabled':''}>${html}</button>`
const icon=(act,name,label,cls='',off=false)=>`<button type="button" data-act="${esc(act)}" class="icon ${cls}" title="${esc(label)}" aria-label="${esc(label)}"${off?' disabled':''}>${ico(name)}</button>`
// 内容没变就不重画：不闪、不丢光标，正在放的视频也不会断。
function put(el,html){if(!el||el._html===html)return false;const inner=el.querySelector?.('.scroll'),top=el.scrollTop,deep=inner?.scrollTop||0;el._html=html;el.innerHTML=html;el.scrollTop=top;if(deep){const now=el.querySelector('.scroll');if(now)now.scrollTop=deep}return true}

async function api(path,body,again=true){
 const send=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Workbench-Token':state.csrf},body:JSON.stringify(body)}
 const r=await fetch(path,send).catch(()=>{throw Error('本机后台没有响应，请稍后再试。')})
 const d=await r.json().catch(()=>({}))
 if(r.status===403&&body!==undefined&&again){state.csrf=(await api('/api/bootstrap')).csrf;return api(path,body,false)} // 后台重启过，换一把新钥匙再来
 if(!r.ok)throw Error(d.error||'没有成功，请再试一次。')
 return d
}
let toastTimer
function toast(text,bad=false){
 const t=$('toast'),host=$('box').open?$('box'):document.body;if(t.parentElement!==host)host.append(t)
 t.textContent=text;t.className='show'+(bad?' bad':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.className='',bad?7000:4200)
}
const fail=e=>toast(e?.message||String(e),true)
// 一个按钮一次只做一件事，做完之前点不动。
async function act(button,fn){
 if(button?.dataset.busy)return
 if(button){button.dataset.busy='1';button.setAttribute('aria-busy','true')}
 try{return await fn()}catch(e){fail(e)}finally{if(button){delete button.dataset.busy;button.removeAttribute('aria-busy')}}
}

// ---- 弹窗和菜单 ----
function modal(title,body,buttons='',cls=''){
 pop();const box=$('box');document.body.append($('toast'));box.className=cls
 box.innerHTML=`<header class="row"><h2 class="truncate">${esc(title)}</h2>${icon('close','close','关闭')}</header><div class="scroll boxBody">${body}</div>${buttons?`<footer class="row">${buttons}</footer>`:''}`
 if(!box.open)box.showModal()
}
function close(){const box=$('box');if(box.open)box.close()}
$('box').addEventListener('close',()=>{document.body.append($('toast'));for(const m of $('box').querySelectorAll('video,audio'))m.pause();$('box').innerHTML='';window.boxClosed?.()})
$('box').addEventListener('pointerdown',e=>{if(e.target===$('box')){const r=$('box').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()}})
let popFrom=null
function pop(anchor,html){
 const el=$('pop');if(!html||popFrom===anchor){popFrom=null;el.innerHTML='';return}
 popFrom=anchor;el.innerHTML=html;const a=anchor.getBoundingClientRect(),b=el.getBoundingClientRect()
 el.style.left=Math.max(8,Math.min(a.right-b.width,innerWidth-b.width-8))+'px'
 el.style.top=(a.bottom+b.height+14<innerHeight?a.bottom+6:Math.max(8,a.top-b.height-6))+'px'
}
document.addEventListener('pointerdown',e=>{if(popFrom&&!e.target.closest('#pop')&&!popFrom.contains(e.target))pop()},true)
document.addEventListener('keydown',e=>{if(e.key==='Escape')pop()})
addEventListener('blur',()=>pop())

// ---- 项目、素材、任务 ----
const LIVE=new Set(['queued','connecting','running','waiting','collecting'])
const asset=id=>state.assets.find(a=>a.id===id)
const jobOf=id=>id?state.jobs.find(j=>j.id===id&&!j.deletedAt):undefined
const TYPES=[['person','人物','person'],['scene','场景','scene'],['prop','道具','box'],['audio','音色','voice']]
const typeName=k=>TYPES.find(t=>t[0]===k)?.[1]||''
// 四类资产定稿：人物、场景、道具、音色
const finals=k=>state.assets.filter(a=>a.relay&&(!k||WriterPlan.group(a)===k))
const stills=()=>finals().filter(a=>!a.relay.origin?.move)
const plain=a=>a.relay?.name||a.name
let libraryTurn=0
async function library(force=false){
 if(!state.project)return
 const epoch=state.epoch,turn=++libraryTurn,d=await api('/api/library?project='+state.project+(force?'&refresh=1':''))
 if(epoch!==state.epoch||turn<libraryTurn)return
 state.assets=d.assets;state.loaded=true;follow();paint()
}
let polling=0
async function poll(){
 const epoch=state.epoch;if(!state.project||polling===epoch)return;polling=epoch
 try{
  const d=await api('/api/status?project='+state.project);if(epoch!==state.epoch)return
  const sign=l=>JSON.stringify(l.map(j=>[j.id,j.status])),was=sign(state.jobs)
  state.jobs=d.jobs.filter(j=>j.kind==='video');if(state.boot)state.boot.connection=d.connection
  if(was!==sign(state.jobs))await library(true);else paint()
 }catch{}finally{if(polling===epoch)polling=0}
}
async function boot(force=false){state.boot=await api('/api/bootstrap'+(force?'?refresh=1':''));state.csrf=state.boot.csrf}
async function chooseProject(pid){
 if(state.project!==pid){
  close();pop();leavePlan()
  Object.assign(state,{project:pid,epoch:state.epoch+1,assets:[],jobs:[],loaded:false});polling=0
  resetDesk();paint()
 }
 if(!pid)return
 const epoch=state.epoch;restoreChannel()
 await Promise.all([library(true),poll()]);if(epoch!==state.epoch)return
 await openPlan();paint()
}
