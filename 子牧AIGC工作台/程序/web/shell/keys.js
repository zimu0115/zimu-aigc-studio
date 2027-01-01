'use strict'
// 焦点框只给键盘用：弹窗打开时系统会自动选中第一个按钮，用鼠标的人不该看到它带着框。按 Tab 或方向键后才显示。所有页面共用。
;(()=>{
 const root=document.documentElement,css=document.createElement('style'),typing=t=>t?.closest?.('input,textarea,select,[contenteditable]')
 css.textContent=':root:not(.keys) :is(button,a,summary,dialog,[tabindex],[popover]):focus-visible{outline-color:transparent!important}'
 document.head.append(css)
 addEventListener('keydown',e=>{if(e.key==='Tab'||/^(Arrow|Home|End)/.test(e.key)&&!typing(e.target))root.classList.add('keys')},true)
 addEventListener('pointerdown',()=>root.classList.remove('keys'),true)
})()

// ---- 选画幅：小矩形 + 比例 + 两个字的用途。常用的四种直接摆出来，其余收在「更多」里 ----
const FRAME_NOTES={'16:9':'横屏','9:16':'竖屏','4:3':'文艺','1:1':'方形','21:9':'电影','3:4':'肖像','3:2':'摄影','2:3':'海报','adaptive':'跟随'}
const FRAME_MAIN=['16:9','9:16','4:3','1:1']
const frameKey=v=>String(v).replace(/[∶：]/,':')
function frameShapes(all,now,attr,usual='',open=false){
 const front=v=>open||FRAME_MAIN.includes(frameKey(v))||v===now||v===usual,rank=v=>{const i=FRAME_MAIN.indexOf(frameKey(v));return i<0?(v===usual?-1:9):i}
 const list=[...all].sort((x,y)=>rank(x)-rank(y)),rest=list.filter(v=>!front(v))
 const one=v=>{const k=frameKey(v),[w,h]=k.split(':').map(Number),m=16/Math.max(w,h);return `<button type="button" role="radio" ${attr(v)} aria-checked="${v===now}" class="${front(v)?'':'rare'}"><i>${w&&h?`<u style="width:${Math.round(w*m)}px;height:${Math.round(h*m)}px"></u>`:'<u class="auto"></u>'}</i><b>${w&&h?k:'自动'}</b><small>${v===usual&&!FRAME_MAIN.includes(k)?'默认':FRAME_NOTES[k]||''}</small></button>`}
 return `<div class="zShapes" role="radiogroup" aria-label="画幅">${[...list.filter(front),...rest].map(one).join('')}${rest.length?`<button type="button" class="moreShapes" data-more-shapes title="${rest.map(frameKey).join('、')}"><i>···</i><b>更多</b><small>不常用</small></button>`:''}</div>`
}
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-more-shapes]');if(b){e.stopPropagation();b.parentNode.classList.add('all')}},true)

// ---- 下拉框：点开的列表和左下角的面板一个样，不用系统自带的蓝色菜单。原来的下拉框还在，值和事件都照旧 ----
;(()=>{
 let box=null,from=null,marks=''
 const mark=s=>s.id?'#'+CSS.escape(s.id):s.dataset.set?`[data-set="${s.dataset.set}"]`:'',TICK='<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>'
 const title=s=>s.getAttribute('aria-label')||[...s.labels||[]].map(l=>[...l.childNodes].filter(n=>n!==s&&!n.contains(s)).map(n=>n.textContent).join('').trim())[0]||''
 function shut(back){if(!box)return;const s=from;box.remove();box=from=null;if(back&&s.isConnected)s.focus({preventScroll:true})}
 function choose(i){
  const s=from.isConnected?from:marks&&document.querySelector('select'+marks);shut(true)
  if(!s||s.selectedIndex===i)return
  s.selectedIndex=i;s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}))
 }
 function open(s){
  if(box&&from===s)return shut(true)
  shut();if(s.disabled||!s.options.length)return
  from=s;marks=mark(s);box=document.createElement('div');box.className='zPick';box.popover='manual'
  const name=title(s),list=document.createElement('div');list.className='zList';list.setAttribute('role','radiogroup');list.setAttribute('aria-label',name||'选择')
  if(name){const h=document.createElement('h2');h.className='zHead';h.textContent=name;box.append(h)}
  let group=null
  for(const o of s.options){
   const g=o.parentElement.matches('optgroup')?o.parentElement:null
   if(g&&g!==group){const l=document.createElement('span');l.className='zLabel';l.textContent=g.label;list.append(l)}group=g
   const b=document.createElement('button'),t=document.createElement('span');b.type='button';b.setAttribute('role','radio');b.setAttribute('aria-checked',o.selected);b.disabled=o.disabled;t.textContent=o.label;b.append(t);b.insertAdjacentHTML('beforeend',TICK)
   b.onclick=e=>{e.stopPropagation();choose(o.index)};list.append(b)
  }
  box.append(list);(s.closest('dialog[open]')||document.body).append(box);box.showPopover()
  const a=s.getBoundingClientRect(),low=innerHeight-a.bottom-14,high=a.top-14
  box.style.minWidth=Math.max(200,Math.min(a.width,320))+'px'
  const up=box.offsetHeight>low&&high>low;box.style.maxHeight=Math.min(460,up?high:low)+'px'
  box.style.left=Math.max(8,Math.min(a.width>200?a.left:a.right-box.offsetWidth,innerWidth-box.offsetWidth-8))+'px'
  box.style.top=(up?a.top-box.offsetHeight-6:a.bottom+6)+'px'
  const now=box.querySelector('[aria-checked=true]')||box.querySelector('button');now?.focus({preventScroll:true});now?.scrollIntoView({block:'nearest'})
 }
 const hit=e=>e.target.closest?.('select:not([multiple],[size])')
 addEventListener('mousedown',e=>{const s=hit(e);if(!s||e.button)return;e.preventDefault();open(s)},true)
 addEventListener('pointerdown',e=>{if(box&&!box.contains(e.target)&&hit(e)!==from)shut()},true)
 addEventListener('wheel',e=>{if(box&&!box.contains(e.target))shut()},{capture:true,passive:true})
 for(const t of ['blur','resize'])addEventListener(t,e=>{if(e.target===window)shut()})
 addEventListener('keydown',e=>{
  const s=hit(e);if(!box){if(s&&!e.metaKey&&!e.ctrlKey&&['Enter',' ','ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();e.stopImmediatePropagation();open(s)}return}
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();return shut(true)}
  if(e.key==='Tab')return shut(true)
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
  e.preventDefault();e.stopImmediatePropagation()
  const all=[...box.querySelectorAll('button:not(:disabled)')],i=all.indexOf(document.activeElement)
  all[e.key==='Home'?0:e.key==='End'?all.length-1:(i+(e.key==='ArrowDown'?1:-1)+all.length)%all.length]?.focus()
 },true)
})()


// ---- 项目编辑历史。仅在内存保留反向修改，图片、视频均为原有引用。----
;(()=>{
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),copy=v=>v===undefined?v:JSON.parse(JSON.stringify(v))
 const record=v=>v&&typeof v==='object'&&!Array.isArray(v)
 const keyed=v=>Array.isArray(v)&&v.every(x=>record(x)&&typeof x.id==='string'&&x.id)&&new Set(v.map(x=>x.id)).size===v.length
 const check=ok=>{if(!ok)throw Error('相关内容已变化，为避免覆盖，未撤销。')}
 // 先检查涉及的字段，再一起执行；其他段落、后台新图和任务保持原状。
 function delta(a,b){
  if(eq(a,b))return null
  if(record(a)&&record(b)){
   const changes=[]
   for(const key of new Set([...Object.keys(a),...Object.keys(b)])){
    const undo=delta(a[key],b[key]);if(undo)changes.push([key,undo])
   }
   return (v,q)=>{check(record(v));for(const [key,f] of changes)f(v[key],q,x=>{if(x===undefined)delete v[key];else v[key]=x})}
  }
  if(keyed(a)&&keyed(b)){
   const prev=new Map(a.map(o=>[o.id,o])),next=new Map(b.map(o=>[o.id,o]))
   const ids=[...prev.keys()],after=[...next.keys()],changes=[],drop=new Map(),add=new Map()
   for(const [k,x] of next){
    if(!prev.has(k))drop.set(k,x)
    else{const undo=delta(prev.get(k),x);if(undo)changes.push([k,undo])}
   }
   for(const [k,x] of prev)if(!next.has(k))add.set(k,x)
   const shape=!eq(ids,after)
   return (v,q)=>{
    check(keyed(v))
    const live=new Map(v.map(x=>[x.id,x]))
    for(const [k,f] of changes)f(live.get(k),q)
    if(!shape)return
    check(eq(v.filter(x=>next.has(x.id)).map(x=>x.id),after))
    for(const [k,x] of drop)check(eq(live.get(k),x))
    for(const [k,x] of add){check(!live.has(k));live.set(k,copy(x))}
    const rows=ids.map(id=>live.get(id))
    for(const [i,x] of v.entries())if(!next.has(x.id))rows.splice(i,0,x)
    q.push(()=>v.splice(0,v.length,...rows))
   }
  }
  return (v,q,set)=>{check(eq(v,b));q.push(()=>set(copy(a)))}
 }
 const stack=[],editors=new WeakSet()
 let config={},owner,working=false,base,focus,group,lastInput,lastAt=0,gesture=0,ticket=0
 function reset(){
  owner=config.key?.();stack.length=0;base=undefined;group=lastInput=null;gesture=0;ticket++
  config.clear?.()
 }
 function sync(){if(config.key?.()!==owner)reset();return owner}
 function push(step){
  if(!sync()||working)return
  stack.push(step);if(stack.length>50)stack.shift()
 }
 function snapshot(){return copy(config.read?.())}
 function start(){if(sync()&&config.read){base=snapshot();focus=config.focus?.()}}
 function save(force=false){
  if(!sync()||!config.read)return
  if(working||base===undefined||(!force&&performance.now()>gesture)){start();return}
  const old=base,where=focus,now=snapshot()
  base=now;focus=config.focus?.()
  if(eq(old,now)||config.ignore?.(old,now))return
  const prior=stack.at(-1)
  const same=group&&prior?.group===group&&prior.source
  const source=same?prior.source:old,at=same?prior.at:where
  const reverse=delta(source,now)
  if(same)stack.pop()
  if(reverse){
   const step={group,at,source,run(){
    const q=[],live=config.read()
    reverse(live,q)
    for(const change of q)change()
    return config.apply(live,at)
   }}
   push(step)
  }
 }
 function begin(e){
  if(!config.read||working||!sync())return
  const now=performance.now()
  if(e.type==='keydown'&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z')return
  const typing=e.type==='input'&&text(e.target)
  if(e.type==='keydown'&&text(e.target)&&!e.ctrlKey&&!e.metaKey)return
  if(!typing||lastInput!==e.target||now-lastAt>1200){
   if(stack.length)delete stack.at(-1).source
   group={}
  }
  lastInput=typing?e.target:null;lastAt=now;gesture=now+1200
  if(base===undefined)start()
  else focus=config.focus?.()
 }
 function text(t){return !!t?.closest?.('textarea:not([readonly]),input:not([type=checkbox],[type=range],[type=file],[type=radio],[type=button],[readonly]),[contenteditable]:not([contenteditable=false])')}
 const notify=m=>config.notify?.(m)
 async function run(){
  if(working||!sync())return
  working=true
  const current=ticket
  try{
   if(config.local && await config.local())return
   if(current!==ticket)return
   const step=stack.at(-1)
   if(config.block?.(step))return
   if(!step){notify('当前页面没有可撤销的操作');return}
   const result=await step.run()
   if(current!==ticket||result===false)return
   if(stack.at(-1)===step)stack.pop()
   if(result!=='silent')notify(step.message||'已撤销上一步')
  }catch(e){notify(e.message||'未能撤销，请稍后重试。')}
  finally{working=false;lastInput=group=null;gesture=0;start()}
 }
 const safe=fn=>(...args)=>{try{return fn(...args)}catch(e){base=undefined;console.warn('撤销记录不可用',e)}}
 const api=window.zimuUndo={run,reset,push,save:safe(save),start:safe(start),check,copy,eq,get top(){return stack.at(-1)},
  remove(token){const i=stack.findLastIndex(x=>x.token===token);if(i>=0)stack.splice(i,1)},
  bind(c){config=c;reset();start()},
  force(){gesture=performance.now()+1200;group={};lastInput=null},
  get working(){return working}}
 for(const name of ['click','drop','change','input','keydown','paste','pointerdown'])addEventListener(name,begin,true)
 addEventListener('input',e=>{if(text(e.target))editors.add(e.target)},true)
 addEventListener('keydown',e=>{
  if(!config.key||e.defaultPrevented||e.isComposing||e.altKey||e.shiftKey||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='z')return
  if(text(e.target)&&(editors.has(e.target)||e.target.isContentEditable||!(config.prefer?.()??stack.length))){
   if(e.ctrlKey&&!e.metaKey){e.preventDefault();e.stopImmediatePropagation();document.execCommand('undo')}
   return
  }
  e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)run()
 },true)
})()

;addEventListener('DOMContentLoaded',()=>{
 const h=window.zimuUndo,deskName=document.querySelector('script[data-desk]')?.dataset.desk
 if(document.querySelector('script[src$="/shell/shell.js"]')){
  let current=db.current
  const draw=paint
  paint=function(...args){
   if(current!==db.current){
    current=db.current
    for(const [id,frame] of Object.entries(views)){
     if(id==='video'){if(video.ready)post('resetUndo').catch(()=>{})}
     else frame.contentWindow?.zimuUndo?.reset()
    }
   }
   return draw.apply(this,args)
  }
  h.bind({key:()=>db.current,notify:toast,async local(){
   if(busy||gating||document.querySelector('dialog[open]'))return true
   const page=seat(stage)
   if(page==='video'){if(video.ready)await post('undo')}
   else await views[page]?.contentWindow?.zimuUndo?.run()
   return true
  }})
 }
 if(deskName==='asset'){
  const store=save
  const fields=['text','shots','lastText','assets','designDrafts','trash']
  h.bind({key:()=>ready&&p?.id,notify:toast,
   focus:()=>({item:a?.id,type:p.tab,mode,part}),
   read:()=>Object.fromEntries(fields.map(k=>[k,p[k]])),
   block(){
    if(p?.assets?.some(x=>x.personDesign?.job)){toast('有资产还在讨论，等回复完成后再撤销。');return true}
    if(document.querySelector('dialog[open]')){toast('请先完成当前窗口的操作');return true}
   },
   apply(v,where){
    if(v.assets)for(const x of v.assets){
     if(x.personDesign?.job)delete x.personDesign.job
    }
    // 资产的任务记录只随该条资产进出「最近删除」，从不重放生成请求。
    for(const k of fields)if(k in v)p[k]=v[k];else delete p[k]
    const ids=new Set(p.assets.map(x=>x.id))
    for(const k of ['work','jobs']){
     const rows=p[k]||[]
     for(const t of h.top.trash||[])for(const row of t[k]||[]){
      if(ids.has(row.asset)&&!rows.some(x=>x.id===row.id))rows.push(row)
     }
     const archived=new Set((p.trash||[]).flatMap(t=>t.rows.map(row=>row.x.id)))
     p[k]=rows.filter(x=>!archived.has(x.asset)||ids.has(x.asset))
    }
    undoLast=null;hidePop();query=''
    const prev=p.assets.find(x=>x.id===where.item)
    p.tab=prev?.type??where.type;bridge('tab',String(p.tab));selectAsset(prev?.id||p.choice[p.tab])
    if(a&&a.id===where.item){mode=where.mode;part=where.part;render()}
    parent.zimuShell?.refresh?.()
   }
  })
  save=function(project=p){
   if(ready&&p&&p===project){
    const last=h.top
    h.save()
    if(h.top&&h.top!==last&&p.trash?.length)h.top.trash=p.trash.slice()
   }
   return store.apply(this,arguments)
  }
 }
 if(deskName==='color'){
  h.bind({key:()=>db?.project,notify:say,focus:()=>db.current,
   read:()=>({assets:db.assets.filter(x=>x.project===db.project),refs:project()?.refs,noRef:project()?.noRef}),
   ignore:(before,now)=>h.eq(before.assets.map(({active,...x})=>x),now.assets.map(({active,...x})=>x))&&h.eq(before.refs,now.refs)&&before.noRef===now.noRef,
   block(){if(document.querySelector('dialog[open]')){say('请先完成当前窗口的操作');return true}},
   apply(v,id){
    const rows=v.assets.slice(),list=[]
    for(const x of db.assets)if(x.project!==db.project)list.push(x);else if(rows.length)list.push(rows.shift())
    db.assets=[...list,...rows]
    Object.assign(project(),{refs:v.refs,noRef:v.noRef})
    db.current=id;picked=[];duel=false;restCut();draw()
    return save().then(()=>parent.zimuShell?.refresh?.())
   }
  })
 }
 if(deskName==='film')h.bind({key:()=>st?.project,local(){if(st&&!st.raw&&doing!=='plan'&&!box.open&&past.length)ACTS.undo();return true}})
 if(deskName==='preview')h.bind({key:()=>true,local(){if(!$('#sheet').open&&!rec)undo();return true}})
})

;addEventListener('DOMContentLoaded',()=>{
 if(document.querySelector('script[data-desk]')?.dataset.desk!=='script')return
 const h=window.zimuUndo
 h.bind({key:()=>true,notify:showToast,
  clear(){stepOwner=null;stepLog=[];stepBase=null;stepKey='';if(p?.shots)lastSteps()},
  block(step){
   if(document.querySelector('dialog[open]')){showToast('请先完成当前窗口的操作');return true}
   if(step?.shot&&step.shot!==p){showToast('请回到原来的分镜稿再撤销');return true}
  }
 })
})

