'use strict'
// 和外壳说话：外壳告诉它打开哪个项目、现在是提示词页还是视频页；它告诉外壳做到哪了。
{
 const home=document.referrer?new URL(document.referrer).origin:'',sent={}
 window.tellShell=data=>{const k=Object.keys(data)[0],v=JSON.stringify(data);if(k==='count'||k==='deck'){if(sent[k]===v)return;sent[k]=v}if(parent!==window)parent.postMessage({zimu:'video',...data},home||'*')}
 const ready=()=>tellShell({ready:true,key:state.project,title:state.project?projectName():''})
 async function open(key){await readSelectedAI();if(!state.boot?.projects.some(p=>p.id===key&&p.available))await boot(true);if(state.project===key){await library(true);await openPlan();paint()}else await chooseProject(key);ready()}
 const HEAR={open,undo(){return window.zimuUndo.run()},resetUndo(){window.zimuUndo.reset()},
  renamed({key,name}){
   const project=state.boot?.projects.find(p=>p.id===key)
   if(project)project.name=name
  },
  intake(v){if($('box').open)return toast('请先完成当前窗口的操作。');return v==='script'?reviewImport('whole'):showAssets()},desk(v){if(v==='video'||desk!==v&&tab==='gallery')tab='make';desk=v;close();pop();paint()},write(){if(desk==='prompt')autoWrite()},async flush(){await flushStudio()},ark(){arkDialog()},decks,moveFits,moveSwitch,writeFor(v){if(v)aimSet(v);return {all:aims().map(([n,m,good])=>[m,n,good]),now:aimNow()[1]}},brain(v){$('brain').querySelector('b').textContent=v;readSelectedAI().catch(fail)},quota:ringsIn,place(v){$('folder').querySelector('b').textContent=v.name;$('folder').title=v.show?'打开 '+v.show:''},
  theme(v){root.classList.toggle('dark',!!v);try{localStorage.setItem('zimu-workbench-theme',v?'dark':'light')}catch{}}}
 addEventListener('message',async e=>{
  if(e.source!==parent||home&&e.origin!==home||!e.data?.zimuShell)return
  const {id,act,value}=e.data
  try{const got=await HEAR[act]?.(value);tellShell({done:true,id,value:got})}catch(error){tellShell({done:true,id,error:error.message})}
 })
 root.classList.toggle('dark',localStorage.getItem('zimu-workbench-theme')==='dark')
 addEventListener('beforeunload',persist)
 ;(async()=>{
  for(;;){try{await boot();break}catch(e){fail(e);await nap(2000)}}
  paint();ready()
  setInterval(poll,2200);setInterval(()=>{if(!document.hidden)library().catch(()=>{})},9000)
 })()
}


// 剧本、分段和视频定稿共用同一段编辑历史。不回放生成、上传或下载命令。
;(()=>{
 const h=window.zimuUndo,soloMode=typeof studio!=='undefined'
 let cutOwner,cutBase,reviewOwner,reviewBase,cutSteps=[],reviewSteps=[]
 const cutState=()=>({cuts:[...cutting.cuts],why:cutting.why,said:cutting.said})
 const drawCuts=paintCut
 paintCut=function(){
  if(cutting){
   const now=cutState()
   if(cutOwner!==cutting){cutSteps=[];cutOwner=cutting}
   else if(!h.working&&!h.eq(now.cuts,cutBase.cuts)){cutSteps.push(cutBase);if(cutSteps.length>50)cutSteps.shift()}
   cutBase=now
  }
  return drawCuts.apply(this,arguments)
 }
 if(soloMode){
  const storeReview=saveReview
  saveReview=function(){
   if(inHere(review)){
    const now={index:review.index,rows:h.copy(review.rows)}
    if(reviewOwner!==review){reviewOwner=review;reviewSteps=[]}
    else if(!h.working&&!h.eq(now.rows,reviewBase.rows)){
     const t=document.activeElement,typing=t===$('reviewText')&&now.rows.length===reviewBase.rows.length
     if(!typing||reviewSteps.at(-1)?.editor!==t){
      reviewSteps.push({...reviewBase,editor:typing?t:null})
      if(reviewSteps.length>30)reviewSteps.shift()
     }
    }
    reviewBase=now
   }
   return storeReview.apply(this,arguments)
  }
 }
 const snapshot=()=>{const {pending,...data}=plan;return data}
 const key=()=>ctx&&ctx.epoch===state.epoch&&ctx.project===state.project&&state.project+':'+state.epoch
 h.bind({key,read:snapshot,focus:()=>({active,id:part()?.id,news:scriptNews,empty:noScript,removed:soloMode?lastRemoved:null}),
  notify:toast,prefer:()=>!$('box').open&&!!h.top||h.top?.script===true||!!$('cutList')||!!$('reviewText'),
  clear(){cutOwner=reviewOwner=cutBase=reviewBase=null;cutSteps=[];reviewSteps=[]},
  local(){
   if($('sheetQuestion')||document.querySelector('dialog[open]:not(#box)'))return true
   if($('box').open&&$('cutList')){
    if(smart==='work')return true
    const old=cutSteps.pop()
    if(old&&cutOwner===cutting){
     const top=$('cutList').scrollTop
     Object.assign(cutting,old,{cuts:new Set(old.cuts)});paintCut();$('cutList').scrollTop=top
     toast('已撤销分段调整')
    }else toast('还没有调整分段')
    return true
   }
   if(soloMode&&$('box').open&&$('reviewText')){
    const old=reviewSteps.pop()
    if(old&&reviewOwner===review){review.rows=old.rows;review.index=old.index;saveReview();paintReview();toast('已撤销预览修改')}
    else toast('当前预览没有可撤销的修改')
    return true
   }
   return false
  },
  block(step){
   if($('box').open&&!(step?.script&&soloMode&&inHere(scriptUndo)&&scriptUndo===step.token&&$('box').matches('.sourceDialog,.writingDialog')&&!meaningfulDraft(intake))){
    toast('请先完成当前窗口的操作');return true
   }
   if(plan.pending||auto||plan.parts.some(held)||soloMode&&(studio.importing||studio.analysis.has(state.project))||videoGallery.processing()){
    toast('正在处理任务，完成后可撤销');return true
   }
   if(step?.preview&&getTemp('review',null)!==null){toast('已有新的分段预览，请先处理');return true}
  },
  async apply(v,where){
   clearTimeout(writeTimer)
   for(const k of Object.keys(plan))if(k!=='pending'&&!(k in v))delete plan[k]
   Object.assign(plan,v)
   const i=plan.parts.findIndex(x=>x.id===where.id)
   active=i>=0?i:Math.max(0,Math.min(where.active,plan.parts.length-1))
   noScript=where.empty;scriptNews=where.news
   if(soloMode)lastRemoved=where.removed
   const preview=h.top?.preview
   if(preview)putTemp('review',preview)
   pop();resetDesk();persist();paint()
   if(preview)resumeReview()
   if(await localStorage.flush?.()===false)toast('已撤销，正在重试保存。请先不要退出。',true)
   else toast('已撤销上一步')
   return 'silent'
  }
 })
 for(const action of ['approve','unapprove']){
  const old=ACTS[action]
  if(!old)continue
  ACTS[action]=async function(...args){
   const id=key(),before=new Map(state.assets.filter(motion).map(x=>[x.id,!!x.approved]))
   await old.apply(this,args)
   if(!id||key()!==id)return
   const changed=state.assets.filter(x=>before.has(x.id)&&before.get(x.id)!==!!x.approved).map(x=>x.id)
   if(changed.length)h.push({message:'已恢复视频定稿状态',async run(){
    const project=state.project
    for(const k of changed)h.check(asset(k)&&!!asset(k).approved!==before.get(k))
    for(const k of changed.sort((a,b)=>Number(before.get(b))-Number(before.get(a)))){
     h.check(id===key())
     await api('/api/asset/'+(before.get(k)?'approve':'unapprove'),{project,asset:k,confirm:true})
    }
    if(id===key())await library(true)
   }})
  }
 }
})()

