'use strict'
// 提示词页和视频页共用的底子：读写后台、素材和任务、弹窗、菜单、提示。
const $=id=>document.getElementById(id),root=document.documentElement
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt()+';')
const nap=ms=>new Promise(r=>setTimeout(r,ms))
const state={csrf:'',boot:null,project:null,epoch:0,assets:[],jobs:[],loaded:false}
const btn=(act,html,cls='',title='',off=false)=>`<button type="button" data-act="${esc(act)}" class="${cls}"${title?` title="${esc(title)}"`:''}${off?' disabled':''}>${html}</button>`
const icon=(act,name,label,cls='',off=false)=>`<button type="button" data-act="${esc(act)}" class="icon ${cls}" title="${esc(label)}" aria-label="${esc(label)}"${off?' disabled':''}>${ico(name)}</button>`
// 内容没变就不重画：不闪、不丢光标，正在放的视频也不会断。
function put(el,html){if(!el||el._html===html)return false;const inner=el.querySelector?.('.scroll'),top=el.scrollTop,deep=inner?.scrollTop||0;el._html=html;el.innerHTML=html;if(el.id==='film')attachMovieControls(el);el.scrollTop=top;if(deep){const now=el.querySelector('.scroll');if(now)now.scrollTop=deep}return true}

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

// 每个弹窗保留原来的内容与操作。标题、退回上一级、键盘和焦点由这里统一处理。
let backFromSheet=null
function dismissSheet(){
 const back=backFromSheet
 if(back)return act(null,back)
 close()
}
function modal(title,body,buttons='',cls='',back=null){
 pop();const box=$('box');document.body.append($('toast'))
 const from=box.open?box.className:''
 const finishSplit=box.open&&(from==='analysisDialog'||cls==='analysisDialog')?window.beginSplitTransition?.(box):null
 backFromSheet=back
 box.className=cls
 box.setAttribute('aria-labelledby','sheetTitle')
 const controls=window.scriptFooterActions?.(cls)||''
 const leading=controls?`<div class="scriptFooterActions">${controls}</div>`:''
 box.innerHTML=`<header class="row"><h2 class="truncate" id="sheetTitle" title="${esc(title)}">${esc(title)}</h2>${icon('dismissSheet','close',back?'返回上一级':'关闭')}</header><div class="scroll boxBody">${body}</div>${buttons||leading?`<footer class="row">${leading}${buttons}</footer>`:''}`
 attachMovieControls(box)
 if(!box.open)box.showModal()
 else if(from!==cls)box.querySelector('header button').focus({preventScroll:true})
 finishSplit?.()
}
function close(){const box=$('box');if(box.open){backFromSheet=null;box.close()}}
$('box').addEventListener('cancel',e=>{e.preventDefault();dismissSheet()})
$('box').addEventListener('close',()=>{if($('box').open)return;backFromSheet=null;document.body.append($('toast'));for(const m of $('box').querySelectorAll('video,audio'))m.pause();$('box').innerHTML='';window.boxClosed?.()})
$('box').addEventListener('pointerdown',e=>{
 if(e.target!==$('box'))return
 const r=e.target.getBoundingClientRect()
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismissSheet()
})

// 二次确认覆盖在表单上，取消后保留原输入和光标。
function confirmSheet(title,message,action,danger=false){
 if(document.querySelector('#sheetQuestion:not(.zBye)'))return Promise.resolve(false) // 上一个窗淡出时留的影子不算，不然接着问的第二个窗会被当成取消
 const parent=$('box'),q=document.createElement('dialog'),epoch=state.epoch,owner=parent.open
 q.id='sheetQuestion';q.setAttribute('role','alertdialog')
 q.setAttribute('aria-labelledby','questionTitle');q.setAttribute('aria-describedby','questionBody')
 q.innerHTML=`<h2 id="questionTitle">${esc(title)}</h2><p id="questionBody">${esc(message)}</p><footer class="row"><button type="button" class="soft" autofocus>取消</button><button type="button" class="${danger?'warn soft':'solid'}">${esc(action)}</button></footer>`
 return new Promise(resolve=>{
  const stop=()=>q.close('cancel')
  if(owner)parent.addEventListener('close',stop,{once:true})
  q.addEventListener('close',()=>{parent.removeEventListener('close',stop);q.remove();resolve(q.returnValue==='ok'&&state.epoch===epoch&&(!owner||parent.open))},{once:true})
  q.querySelector('button').onclick=stop
  q.querySelector('button:last-child').onclick=()=>q.close('ok')
  document.body.append(q);q.showModal()
 })
}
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
 state.assets=d.assets;state.readiness=d.readiness||[];state.loaded=true;follow();paint()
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


// 系统播放器的跳转间隔固定。在两个工作台共用控件，始终操作正在看的这条视频。
function attachMovieControls(host){
 for(const v of host.querySelectorAll('video[controls]'))mountMovieControls(v)
}
function mountMovieControls(v){
 const root=document.createElement('div')
 root.className='moviePlayer'
 const svg=body=>'<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+body+'</svg>'
 const play=svg('<path fill="currentColor" stroke="none" d="M6 4.6Q6 3 7.5 3.8L20 11.1Q21.4 12 20 12.9L7.5 20.2Q6 21 6 19.4Z"/>')
 const pause=svg('<path stroke-width="4" d="M8 5v14m8-14v14"/>')
 const skip=forward=>svg('<g'+(forward?' transform="translate(24 0) scale(-1 1)"':'')+'><path d="M12 4a9 9 0 1 1-6.1 2.4M12 1.4 9.3 4 12 6.4"/></g><path d="M14 10h-4l-.3 3c4-1.8 6.3 2.2 3.4 3.8-1.1.6-2.5.4-3.5-.4" stroke-width="1.55"/>')
 const sound=muted=>svg('<path d="M3 9h4l5-4v14l-5-4H3z"/>'+(muted?'<path d="m16 9 6 6m0-6-6 6"/>':'<path d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>'))
 const full=expanded=>svg(expanded?'<path d="M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5"/>':'<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>')
 const button=(cls,label,face)=>'<button type="button" class="'+cls+'" title="'+label+'" aria-label="'+label+'">'+face+'</button>'
 root.innerHTML=button('mvCenter','播放',play)+'<div class="mvBar" role="group" aria-label="视频播放控制">'+
  button('mvBack','后退5秒',skip(false))+button('mvPlay','播放',play)+button('mvNext','前进5秒',skip(true))+
  '<time class="mvTime">00:00</time><input class="mvSeek" type="range" aria-label="播放进度" min="0" max="1" step="0.01" value="0" disabled><time class="mvDuration">00:00</time>'+
  button('mvRate','切换播放倍速','1×')+'<div class="mvAudio">'+button('mvMute','静音',sound(false))+
  '<input type="range" aria-label="音量" class="mvVolume" min="0" max="1" step="0.01" value="1"></div>'+
  button('mvFull','全屏',full(false))+'</div>'
 const ui=name=>root.querySelector('.mv'+name)
 const seek=ui('Seek'),vol=ui('Volume'),rate=ui('Rate'),rates=[1,1.25,1.5,2]
 const clock=t=>{
  const s=Math.max(0,Math.floor(t||0)),n=x=>String(x).padStart(2,'0')
  return (s>=3600?n(Math.floor(s/3600))+':':'')+n(Math.floor(s/60)%60)+':'+n(s%60)
 }
 const duration=()=>Number.isFinite(v.duration)?v.duration:0
 const face=(b,title,html)=>{
  if(b.getAttribute('aria-label')===title)return
  b.title=title;b.setAttribute('aria-label',title);b.innerHTML=html
 }
 let timer
 function wake(){
  clearTimeout(timer);root.classList.remove('mvSleep')
  if(!v.paused)timer=setTimeout(()=>root.classList.add('mvSleep'),2200)
 }
 function position(){
  const d=duration(),t=v.currentTime
  seek.disabled=!d;seek.max=d||1;seek.value=t
  seek.style.setProperty('--played',(d?Math.min(100,t/d*100):0)+'%')
  ui('Time').textContent=clock(t);ui('Duration').textContent=clock(d)
  seek.setAttribute('aria-valuetext',clock(t)+' / '+clock(d))
 }
 function status(){
  const stop=v.paused||v.ended
  ui('Center').hidden=!stop
  face(ui('Play'),stop?'播放':'暂停',stop?play:pause)
  wake()
 }
 function volume(){
  const quiet=v.muted||v.volume===0
  vol.value=quiet?0:v.volume
  vol.style.setProperty('--played',Number(vol.value)*100+'%')
  face(ui('Mute'),quiet?'取消静音':'静音',sound(quiet))
 }
 function speed(){
  const k=v.playbackRate,next=rates[(rates.indexOf(k)+1)%rates.length]
  rate.textContent=k+'×'
  rate.title='切换到'+next+'×'
  rate.setAttribute('aria-label','当前'+k+'倍速，切换到'+next+'倍速')
 }
 function jump(time){
  if(!duration())return
  v.currentTime=Math.min(duration(),Math.max(0,time));position();wake()
 }
 function toggle(){
  if(v.paused||v.ended){
   if(v.ended)jump(0)
   v.play().catch(e=>{if(v.isConnected&&e.name!=='AbortError')toast('这条视频暂时无法播放。',true)})
  }else v.pause()
 }
 function mute(){if(!v.volume){v.volume=1;v.muted=false}else v.muted=!v.muted;volume()}
 function syncFull(){
  const on=document.fullscreenElement===root||root.classList.contains('mvExpanded')
  face(ui('Full'),on?'退出全屏':'全屏',full(on));wake()
 }
 async function expand(){
  if(document.fullscreenElement===root)return document.exitFullscreen()
  if(!root.classList.contains('mvExpanded')&&document.fullscreenEnabled&&root.requestFullscreen){
   try{await root.requestFullscreen();return}catch{}
  }
  root.classList.toggle('mvExpanded');syncFull()
 }
 ui('Back').onclick=()=>jump(v.currentTime-5)
 ui('Next').onclick=()=>jump(v.currentTime+5)
 ui('Play').onclick=ui('Center').onclick=v.onclick=toggle
 ui('Full').onclick=expand
 ui('Mute').onclick=mute
 rate.onclick=()=>{v.playbackRate=rates[(rates.indexOf(v.playbackRate)+1)%rates.length];speed();wake()}
 vol.oninput=()=>{v.volume=Number(vol.value);v.muted=!v.volume;volume()}
 seek.oninput=()=>jump(Number(seek.value))
 root.onpointermove=wake;root.onfocusin=wake;root.onpointerdown=wake
 root.addEventListener('pointerleave',()=>{if(!v.paused)root.classList.add('mvSleep')})
 root.addEventListener('fullscreenchange',syncFull)
 root.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey)return
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
   e.stopPropagation()
   if(e.target!==vol){e.preventDefault();jump(v.currentTime+(e.key==='ArrowRight'?5:-5))}
  }
 })
 for(const name of ['timeupdate','loadedmetadata','durationchange','seeked'])v.addEventListener(name,position)
 for(const name of ['play','pause','ended'])v.addEventListener(name,status)
 v.addEventListener('volumechange',volume);v.addEventListener('ratechange',speed)
 v.controls=false
 v.setAttribute('disablepictureinpicture','')
 v.setAttribute('disableremoteplayback','')
 v.setAttribute('x-webkit-airplay','deny')
 v.before(root);root.prepend(v)
 v.defaultPlaybackRate=1;v.playbackRate=1
 position();volume();status();speed()
}
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape')return
 const root=document.querySelector('.moviePlayer.mvExpanded')
 if(!root)return
 e.preventDefault();e.stopImmediatePropagation();root.querySelector('.mvFull').click()
},true)

