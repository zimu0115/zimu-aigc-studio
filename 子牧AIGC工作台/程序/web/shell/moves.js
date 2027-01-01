'use strict'
// 弹窗动效，全工作台共用：打开、关闭、弹窗里切换。各页的代码不用改，这里只看页面上发生了什么。样子在 same.css。
// 关闭：程序那边立刻就算关好了，屏幕上淡出的只是一份点不到的影子。
// 切换：只有人刚点过才动；后台自己刷新内容、写进度的时候，一动不动。
;(()=>{
 const CARD='.modal,.viewer,.setCard',HOST='#overlay,#settings',MENU='.zPick,.zmenu',LIST=MENU+',#shotPicker,#workbench-choice-list,#blockPalette',PANEL='.pop,.drawer',PILL='.zSeg>[aria-checked=true],.zShapes>[aria-checked=true],.drawer .seg>[aria-pressed=true],.setCard nav>[aria-selected=true]'
 const SOFT='cubic-bezier(.2,.9,.3,1)',GLIDE='cubic-bezier(.3,1.2,.45,1)'
 const calm=matchMedia('(prefers-reduced-motion:reduce)'),up=new WeakSet(),cards=new WeakMap()
 let acted=-1e9,point=null,seen=new Map(),pills=new Map(),running=[]
 const all=(q,root=document)=>[...root.querySelectorAll(q)],shown=e=>e.isConnected&&e.getClientRects().length>0,live=e=>!e.closest('.zBye')
 const heading=e=>(e.querySelector('h1,h2')?.textContent||e.getAttribute('aria-label')||'').trim()
 const recent=()=>performance.now()-acted<900
 // 剧本页复用同一弹窗。字数、暂存状态和后台刷新都不代表换页。
 const scriptSizes=new WeakMap()
 function scriptView(e){
  if(e.matches('dialog#box.writingDialog'))return 'writing'
  if(!e.matches('dialog#box.sourceDialog'))return ''
  if(!e.querySelector('.intakeForm.isEmpty'))return 'preview'
  return e.querySelector('.hasRefs')?'assets':'empty'
 }
 function stopScriptSize(e){
  scriptSizes.get(e)?.cancel()
  scriptSizes.delete(e)
 }
 // AI分段的确认、进度与预览共用一个窗口。换内容前记下可见外框，
 // 用新内容的最终布局做一次居中过渡，不在每一帧重新排版。
 const splitMotions=new WeakMap()
 window.beginSplitTransition=e=>{
  if(calm.matches||document.hidden||!e.animate)return
  const from=e.getBoundingClientRect()
  if(!from.width||!from.height)return
  stopScriptSize(e)
  seen.delete(e)
  return ()=>{
   const to=e.getBoundingClientRect()
   if(!to.width||!to.height||!e.open)return
   const sx=from.width/to.width,sy=from.height/to.height
   const dx=from.left+from.width/2-to.left-to.width/2
   const dy=from.top+from.height/2-to.top-to.height/2
   const motion=e.animate([
    {transform:`translate(${dx}px,${dy}px) scale(${sx},${sy})`,transformOrigin:'center'},
    {transform:'none',transformOrigin:'center'}
   ],{duration:215,easing:'cubic-bezier(.22,.82,.23,1)'})
   splitMotions.set(e,motion)
   scriptSizes.set(e,motion)
   const clear=()=>{
    if(splitMotions.get(e)!==motion)return
    splitMotions.delete(e)
    if(scriptSizes.get(e)===motion)scriptSizes.delete(e)
    const old=seen.get(e)
    if(old&&e.open)old.rect=e.getBoundingClientRect()
   }
   motion.onfinish=clear
   motion.oncancel=clear
   for(const n of e.children)if(n.matches('header,.boxBody,footer')){
    n.animate([{opacity:0},{opacity:1}],{duration:118,delay:98,fill:'backwards',easing:'ease-out'})
   }
  }
 }
 function switchScript(e,old,view){
  if(view===old.view)return
  const previous=scriptSizes.get(e)
  // 快速返回时从当前画面接续。先撤去旧动效，再量最终高度，避免把中间帧当终点。
  const start=previous?.playState==='running'?e.getBoundingClientRect().height:old.rect.height
  stopScriptSize(e)
  const rect=e.getBoundingClientRect()
  Object.assign(old,{view,rect,name:heading(e),parts:partsOf(e)})
  if(Math.abs(start-rect.height)<2||!e.animate)return
  const motion=e.animate([{height:start+'px'},{height:rect.height+'px'}],{duration:180,easing:SOFT})
  scriptSizes.set(e,motion)
  motion.onfinish=()=>{if(scriptSizes.get(e)===motion)scriptSizes.delete(e)}
 }
 // 正开着的弹窗和面板
 const surfaces=()=>all('dialog[open],'+CARD+',#pop:not(:empty),'+PANEL).filter(e=>live(e)&&!e.hidden&&shown(e))
 const kids=e=>e.matches('dialog')&&e.children.length===1?e.firstElementChild:e
 // ---- 人动手的那一刻，记下现在的样子 ----
 function look(){
  for(const a of running)try{a.finish()}catch{}
  running=[];seen=new Map();if(calm.matches)return
  for(const e of surfaces()){
   const scrolls=[];all('*',e).forEach((n,i)=>{if(n.scrollTop)scrolls.push([i,n.scrollTop])})
   seen.set(keyOf(e),{view:scriptView(e),rect:e.getBoundingClientRect(),name:heading(e),scrolls,parts:partsOf(e),shade:e.matches('dialog')?getComputedStyle(e,'::backdrop').backgroundColor:''})
  }
  pills=pillSpots()
 }
 const keyOf=e=>e.matches(CARD)&&e.parentElement.matches(HOST)?e.parentElement:e
 function run(e,frames,o){if(!e.animate)return null;const a=e.animate(frames,{easing:SOFT,...o});running.push(a);return a}
 // ---- 选中的底块从上一个滑到这一个 ----
 function pillSpots(){
  const got=new Map();for(const b of all(PILL)){
   if(!live(b)||!shown(b))continue
   const box=b.parentElement,key=box.getAttribute('aria-label')||box.closest('[aria-label]')?.getAttribute('aria-label')||box.className,r=b.getBoundingClientRect(),p=box.getBoundingClientRect();got.set(key,{b,box,x:r.left-p.left,y:r.top-p.top,w:r.width,h:r.height})
  }
  return got
 }
 function slide(){
  if(!pills.size)return null
  const next=pillSpots();let moved=null
  for(const [k,n] of next){
   const o=pills.get(k);if(!o)continue
   const dx=o.x-n.x,dy=o.y-n.y;if(Math.abs(dx)<2&&Math.abs(dy)<2){if(o.until>performance.now()&&o.b!==n.b)glide(n,o.from,320-(o.until-performance.now()));if(o.until>performance.now())Object.assign(n,{from:o.from,until:o.until});continue}
   n.from={dx,dy,w:o.w,h:o.h};n.until=performance.now()+320;glide(n,n.from,0);tint(o,n);moved={box:n.box,way:Math.abs(dx)>=Math.abs(dy)?-Math.sign(dx):0}
  }
  pills=next;return moved
 }
 // 整块重画的地方，字的颜色不会自己过渡：跟着底块一起慢慢换，免得有一瞬间看不见字
 function tint(o,n){
  const prev=o.b.isConnected?null:[...n.box.children].find(x=>x!==n.b&&x.textContent===o.b.textContent);if(!prev)return
  const on=getComputedStyle(n.b).color,off=getComputedStyle(prev).color;run(n.b,[{color:off},{color:on}],{duration:200});run(prev,[{color:on},{color:off}],{duration:200})
 }
 function glide(n,f,at){const a=run(n.b,[{transform:`translate(${f.dx}px,${f.dy}px)`,width:f.w+'px',height:f.h+'px'},{transform:'none',width:n.w+'px',height:n.h+'px'}],{duration:320,easing:GLIDE,pseudoElement:'::before'});if(a&&at>0)a.currentTime=at}
 // 换了一项以后，跟着变的那几块内容轻轻进来；没变的不动
 const said=n=>n.dataset.at||n.innerText // 全局设置：换一页才动，同一页里点选不动
 const partsOf=e=>all('.zList,.zNote,.zShapes,#setBody,.askBody,.drawer .body',e).map(n=>[n.id||n.className,said(n)])
 function refresh(e,old,way=0){
  const was=old.parts.slice();for(const n of all('.zList,.zNote,.zShapes,#setBody,.askBody,.drawer .body',e)){
   const i=was.findIndex(([k])=>k===(n.id||n.className)),before=i<0?'':was.splice(i,1)[0][1];if(before===said(n)||n.parentElement.closest('[data-zin]'))continue
   n.dataset.zin='';setTimeout(()=>delete n.dataset.zin,0);run(n,[{opacity:0,transform:way?`translateX(${way*12}px)`:'translateY(7px)'},{opacity:1,transform:'none'}],{duration:240})
  }
 }
 // 高矮、宽窄变了：外框平滑过去，不是一下子跳
 function reshape(e,old){
  const now=e.getBoundingClientRect(),a=old.rect,dh=a.height-now.height,dw=a.width-now.width;if(Math.abs(dh)<3&&Math.abs(dw)<3)return
  const from={height:a.height+'px',width:a.width+'px',overflow:'hidden'},to={height:now.height+'px',width:now.width+'px',overflow:'hidden'}
  if(getComputedStyle(e).boxSizing!=='border-box')return
  if(e.style.top&&getComputedStyle(e).position==='fixed'){const t=parseFloat(e.style.top);from.top=t+a.top-now.top+'px';to.top=t+'px'}
  run(e,[{...from,maxHeight:'none',maxWidth:'none',minHeight:0},{...to,maxHeight:'none',maxWidth:'none',minHeight:0}],{duration:260})
 }
 function change(e,old,moved){
  if(splitMotions.has(e)||e.matches('dialog#box.analysisDialog'))return
  const view=scriptView(e)
  if(view&&old.view)return switchScript(e,old,view)
  if(old.view)stopScriptSize(e)
  old.view=view
  const box=kids(e);if(old.name!==heading(e))[...box.children].forEach((n,i)=>run(n,[{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'}],{duration:260,delay:i*25,fill:'backwards'}))
  else refresh(e,old,moved&&e.contains(moved.box)?moved.way:0)
  reshape(e,old);old.rect=e.getBoundingClientRect();old.name=heading(e);old.parts=partsOf(e)
 }
 // ---- 打开 ----
 // 都等页面算好位置以后才开始动，免得它量到缩小的尺寸摆歪。大弹窗轻轻托上来，里面的几块一块接一块跟上
 function arrive(e,quick){
  if(e.matches('.viewer'))return
  if(scriptView(e))return run(e,[{opacity:0},{opacity:1}],{duration:150})
  run(e,[{opacity:0,transform:quick?'translateX(18px)':'translateY(16px) scale(.96)'},{opacity:1,transform:'none'}],{duration:quick?240:340,easing:quick?SOFT:'cubic-bezier(.2,1.18,.35,1)'})
  const box=kids(e);[...box.children].slice(0,6).forEach((n,i)=>{if(!n.matches('.ring,.spin,script,style'))run(n,[{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'none'}],{duration:300,delay:40+i*35,fill:'backwards'})})
 }
 // 小面板从点的那个地方长出来
 function grow(e){
  if(e.matches('.drawer')||!shown(e))return
  const r=e.getBoundingClientRect(),near=point&&recent();e.style.transformOrigin=near?Math.max(0,Math.min(point.x-r.left,r.width))+'px '+Math.max(0,Math.min(point.y-r.top,r.height))+'px':''
  run(e,[{opacity:0,transform:'scale(.92)'},{opacity:1,transform:'none'}],{duration:220,easing:'cubic-bezier(.2,1.25,.4,1)'})
 }
 // ---- 关闭 ----
 let last=null
 function bye(ghost,where,old,flat){
  for(const k of ['hidden','popover'])ghost.removeAttribute(k)
  ghost.classList.add('zBye');ghost.inert=true;ghost.setAttribute('aria-hidden','true');where(ghost)
  if(old)(e=>{const list=e.querySelectorAll('*');for(const [i,y] of old.scrolls)if(list[i])list[i].scrollTop=y})(ghost.matches(HOST)?ghost.firstElementChild:ghost)
  const card=ghost.matches(HOST)?ghost.firstElementChild:ghost,time=flat?120:180
  if(ghost!==card)ghost.animate([{opacity:1},{opacity:0}],{duration:time,easing:'ease-out',fill:'forwards'})
  card.animate([{opacity:1,transform:'none'},{opacity:0,transform:flat?card.matches('.drawer')?'translateX(24px)':'scale(.96)':'translateY(8px) scale(.975)'}],{duration:time,easing:'ease-in',fill:'forwards'})
  setTimeout(()=>ghost.remove(),time);return ghost
 }
 function shadow(e,old){
  const g=e.cloneNode(true),from=all('input,textarea,select,canvas,video',e);all('input,textarea,select,canvas,video',g).forEach((n,i)=>{const o=from[i]
   if(o.matches('canvas,video')){const c=document.createElement('canvas'),w=o.videoWidth||o.width,h=o.videoHeight||o.height;c.className=n.className;c.style.cssText=n.style.cssText;if(w&&h){c.width=w;c.height=h;try{c.getContext('2d').drawImage(o,0,0)}catch{}}n.replaceWith(c)}
   else if(o.type==='checkbox'||o.type==='radio')n.checked=o.checked;else if(o.type!=='file')n.value=o.value})
  if(e.matches('dialog'))g.setAttribute('open','')
  for(const n of all('[aria-busy]',g))n.removeAttribute('aria-busy')
  return bye(g,x=>e.after(x),old,!e.matches('dialog'))
 }
 function dim(color){
  const s=document.createElement('div');s.className='zBye zShade';if(color)s.style.background=color;document.body.append(s);s.animate([{opacity:1},{opacity:0}],{duration:180,easing:'ease-out',fill:'forwards'});setTimeout(()=>s.remove(),180);return s
 }
 const gone=(...list)=>{last={at:performance.now(),list}}
 // 一个刚关、另一个就开：背景不闪，直接接上
 function takeOver(e){if(!last||performance.now()-last.at>200||!last.list.some(n=>n.matches('.zShade,'+HOST)))return false;last.list.forEach(n=>n.remove());last=null;e.dataset.zkeep='';setTimeout(()=>delete e.dataset.zkeep,400);return true}
 // ---- 每次页面有变化，在画出来之前看一眼 ----
 function watch(records){
  if(calm.matches||document.hidden)return
  const touched=new Set(),dropped=[]
  for(const r of records){
   const t=r.target;if(t.nodeType!==1||t.classList.contains('zBye'))continue
   if(r.type==='attributes'){if(r.attributeName==='open'?t.matches('dialog'):r.attributeName==='hidden'&&t.matches(PANEL))touched.add(t);continue}
   if(t.matches(HOST)||t.id==='pop')touched.add(t)
   for(const n of r.removedNodes)if(n.nodeType===1&&n.matches(MENU)&&!n.classList.contains('zBye')&&!n.isConnected)dropped.push([n,t])
   if(t.id==='pop'&&r.removedNodes.length)(cards.get(t)||cards.set(t,[]).get(t)).push(...r.removedNodes)
  }
  const user=recent(),moved=user?slide():null,done=new Set()
  for(const t of touched){
   if(t.matches('dialog')){
    if(t.open===up.has(t))continue
    done.add(t);if(t.open){up.add(t);arrive(t,takeOver(t))}
    else{stopScriptSize(t);up.delete(t);const old=seen.get(t);seen.delete(t);gone(shadow(t,old),...(document.querySelector('dialog:modal')?[]:[dim(old?.shade)]))}
   }else if(t.matches(PANEL)){
    if(!t.hidden===up.has(t))continue
    done.add(t);if(!t.hidden){up.add(t);grow(t)}else{up.delete(t);const old=seen.get(t);seen.delete(t);shadow(t,old)}
   }else if(t.id==='pop'){
    const on=t.childNodes.length>0,was=up.has(t),out=cards.get(t)||[];cards.delete(t)
    if(on===was)continue
    done.add(t);if(on){up.add(t);grow(t)}else{up.delete(t);const old=seen.get(t);seen.delete(t);const g=t.cloneNode(false);g.append(...out.filter(n=>!n.isConnected));bye(g,x=>t.after(x),old,true)}
   }else{
    const card=t.hidden?null:all(CARD,t).find(n=>n.parentElement===t)||null,was=cards.get(t)||null;if(card===was)continue
    done.add(t);card?cards.set(t,card):cards.delete(t);const old=seen.get(t)
    if(card&&was){for(const a of card.getAnimations())a.finish();if(old&&user)change(card,old,moved)}
    else if(card)arrive(card,takeOver(t))
    else if(!was.isConnected){seen.delete(t);const g=t.cloneNode(false);g.append(was);gone(bye(g,x=>t.after(x),old))}
   }
  }
  if(user)for(const [k,old] of seen){if(done.has(k)||!k.isConnected)continue;const e=k.matches(HOST)?cards.get(k):k;if(e&&shown(e))change(e,old,moved)}
  for(const [n,t] of dropped)if(t.isConnected)bye(n,x=>t.append(x),null,true)
 }
 const act=e=>{if(e.type==='keydown'&&(e.metaKey||e.ctrlKey||e.key.length===1&&e.key!==' '))return;acted=performance.now();if(e.type==='pointerdown')point={x:e.clientX,y:e.clientY};look()}
 addEventListener('pointerdown',act,true);addEventListener('keydown',act,true);addEventListener('click',e=>{if(!e.detail||performance.now()-acted>350)act(e)},true)
 // 下拉列表这类浮层：开关都有系统通知，关之前先留影子
 addEventListener('beforetoggle',e=>{
  const t=e.target;if(calm.matches||!t.matches?.(LIST)||t.classList.contains('zBye'))return
  if(e.newState==='open')return queueMicrotask(()=>{if(t.isConnected)grow(t)})
  const r=t.getBoundingClientRect();if(r.width)shadow(t,null).style.cssText+=`;position:fixed;inset:auto;margin:0;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;box-sizing:border-box`
 },true)
 new MutationObserver(watch).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['open','hidden','aria-checked','aria-pressed','aria-selected']})
 // 这一页开着居中弹窗时告诉外壳：顶栏跟着一起变暗、点不到，和设置弹窗一个样
 let shaded=false
 function shade(){
  const on=!!document.querySelector('dialog:modal,#overlay:not([hidden])>:is(.modal,.viewer)');if(on===shaded||parent===window)return
  shaded=on;try{parent.zimuShade?.(on,window)}catch{window.tellShell?.({shade:on})}
 }
 new MutationObserver(shade).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['open','hidden']})
})()
