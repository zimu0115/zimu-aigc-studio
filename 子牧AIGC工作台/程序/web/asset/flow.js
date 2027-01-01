'use strict'
// Jobs belong to a project and a single asset, never to the currently visible tab.
const busy=j=>j&&['queued','running'].includes(j.state)
const lastWork=(pr,id='')=>pr.work?.find(j=>j.asset===id)
const pending=pr=>(pr.work||[]).filter(busy)
const faceTier=x=>assetTier(p,x)
const needsFace=x=>x?.type===0&&!['仅文字','背面参考','局部细节'].includes(x.layout)
const needsSheet=x=>x?.type===0&&['人物四宫格','正面肖像'].includes(x.layout) // 主要、次要人物同一条路：先肖像，再四宫格
function setAssetTier(x,tier){
 x.tier=tier;x.manualTier=true
}
const refsIn=x=>x.items.filter(m=>m.short)
const actualName=s=>String(s||'').trim().replace(/[\s·•（()）]/g,'')
const scriptOf=pr=>pr.text&&(!pr.shots.length||parseShots(pr.text).length===pr.shots.length)?pr.text:[pr.text,...pr.shots.map(s=>'镜'+s.n+' '+s.name+'\n'+s.body)].join('\n').trim()
const approved=x=>x.items.find(m=>m.id===x.final)
// 整件资产做完了没有：人物只定稿了正面肖像，还差四宫格，不算做完
const settled=x=>{const m=approved(x);return m&&!m.archived&&(!needsFace(x)||m.output==='人物四宫格')?m:undefined}
const chosenImage=x=>approved(x)||x.items.findLast(m=>!m.archived&&m.kind==='候选')||refsIn(x)[0]||inOrder(x).find(m=>!spare(m))
const spare=m=>m.found&&!m.enabled&&!m.short // 网上找来还没选用的图：照常摆在「参考图」里，但不拿来当头像，也不带进新版本
const inOrder=x=>x.items.filter(m=>!m.archived)
function pinPage(value){
 try{
  const url=new URL(value)
  if(url.protocol!=='https:'||url.port||url.username||url.password||!/(^|\.)pinterest\.(?:com|co\.uk|fr|de|jp|ca|com\.au|es|it|pt|at|ch|nz|ie|cl|dk|se|ru|co\.kr|com\.mx|com\.br|co\.in)$/.test(url.hostname))return ''
  const match=url.pathname.match(/^\/pin\/(?:[^/]+--)?(\d+)\/?$/)
  return match?'https://www.pinterest.com/pin/'+match[1]+'/':''
 }catch{return ''}
}
function pinImage(value){
 try{
  const u=new URL(value)
  if(u.origin!=='https://i.pinimg.com'||u.username||u.password||!/^\/[^/]+\/.+\.(?:jpe?g|png|webp|avif)$/i.test(u.pathname))return ''
  u.hash=''
  return u.href
 }catch{return ''}
}
function photoPageKey(value){
 const image=pinImage(value)
 if(image)return new URL(image).pathname.replace(/^\/(?:originals|\d+x(?:\d+)?(?:_[a-z]+)?)\//i,'/')
 return pinPage(value)||String(value||'').split(/[?#]/)[0].replace(/\/$/,'')
}
function setupFlow(pr){
 pr.work??=[]
 pr.work=pr.work.filter(j=>!(j.quiet&&busy(j))) // 后台写设定写到一半关掉了：重新排队就行
 // Older versions marked even explicit pre-send upload errors as pending results.
 for(const j of pr.work){
  // A legacy read-only failure explicitly reported that nothing reached Gemini.
  // Keep the original response and require a new click. Never infer this on fetch.
  if(j.kind==='generate'&&j.state==='unknown'&&j.phase==='Codex处理中'&&j.browserStarted===false&&
     !j.sentAt&&!j.result&&!j.url&&!j.interrupted&&j.submissionStageVersion===5&&
     /^工作台尚未收到成图。[^。\n]*。工作台目录目前只读，写入授权请求未能通过，因此尚未提交Gemini生图。\s*本轮未消耗生图额度。恢复写入权限后即可继续。$/.test(j.detail||'')){
   Object.assign(j,{state:'resolved',phase:'未提交',notStarted:true,deliveryUncertain:false})
   continue
  }
  // Older queue timeouts also occurred during fetch. A failed fetch tells
  // us nothing about the original generation, so keep those jobs pending.
  if(j.kind==='generate'&&j.state==='unknown'&&j.phase==='连接中'&&j.browserStarted===false&&
     !j.sentAt&&!j.result&&!j.url&&/^桌面端暂未接收「[^」]+」任务，已撤回本次排队请求。/.test(j.detail||'')){
   Object.assign(j,{state:'resolved',phase:'未提交',notStarted:true,withdrawn:true,deliveryUncertain:false,
    detail:'本次请求已从队列撤回，没有提交。已保留本次要求和参考。'})
   continue
  }
  if(j.kind!=='generate'||j.state!=='unknown'||j.sentAt||j.result||j.submissionStageVersion||!j.request?.refs?.length)continue
  if(!/^上传第\d+张参考图未完成。未自动点击发送，请检查原标签。$/.test(j.detail||''))continue
  Object.assign(j,{state:'resolved',phase:'未提交',notStarted:true,browserStarted:false,uploadStopped:true,detail:'上次上传参考图时中断，未提交。'})
 }
 for(const j of pr.work)if(busy(j)){if(j.kind==='generate'){if(j.browserStarted===false&&!j.deliveryUncertain){j.state='resolved';j.notStarted=true;j.detail='上次在提交前中断，尚未上传。';continue}j.state='unknown';j.detail='上次生成中断，请先取回图片，不会重复发送';continue}
  j.state='paused'
  j.waitingAtExit=!!j.searchRequested&&j.phase==='排队中'
  j.detail=j.waitingAtExit?'上次找图在等待连接时暂停，可按原设定继续。':'上次退出时中断，请先查看原对话。'
 }
 for(const x of pr.assets)if(x.type===0)x.fields['头身比']??=''
}
// 内部的阶段名换成看得懂的说法
const phaseName=j=>({连接中:'正在生成',准备中:'正在生成',Codex处理中:'正在生成',正在写:'正在写提示词'}[j.phase]||j.phase)
function statusOf(x){
 const j=lastWork(p,x.id)
 if(busy(j))return j.state==='queued'?'排队中':phaseName(j)||'正在找图'
 if(visualImage(x)&&j?.kind==='prompt'&&j.state==='done'&&visualRequestMatches(x,j.request))return '提示词已就绪'
 if(j?.pauseRequested&&!busy(j)&&['unknown','resolved','paused'].includes(j.state)&&!settled(x))return j.phase
 if(j?.kind==='generate'&&j.withdrawn&&j.notStarted)return '本次未提交'
 if(j?.interrupted&&['paused','unknown'].includes(j.state))return '已暂停'
 if(blockingImage(x))return '成图待取回'
 if(needsFace(x)&&!settled(x)&&(portraitFinal(x)||approved(x)))return inOrder(x).some(m=>m.output==='人物四宫格')?'四宫格待定稿':'已选头肩图 · 待做四宫格'
 if(settled(x))return '已定稿'
 if(j?.kind==='generate'&&j.notStarted)return '没有生成成功'
 if(sceneImage(x)){
  return outputOf(x)?'':'待生成'
 }
 if(secondaryFace(x)&&x.profile&&!x.faceRoute&&!x.profileDraft&&!x.wardrobeDraft&&!outputOf(x))return '待选择方式'
 if(x.profileDraft||x.wardrobeDraft)return '待确认'
 if(x.layout==='仅文字')return '文字设定'
 if(x.type===0&&!x.profile&&!inOrder(x).length)return x.designNote?'已有设计建议':'待写人物设定'
 if(approved(x)&&x.type===0)return inOrder(x).some(m=>m.output==='人物四宫格')?'':'待生成四宫格'
 if(outputOf(x))return '' // 还没定稿就不挂标签
 if(directPortrait(x))return '待生成'
 if(refsIn(x).length)return '用作参考'
 if(j?.state==='failed')return '待重试'
 if(j?.state==='paused')return '已暂停'
 if(inOrder(x).length)return x.items.some(m=>m.origin&&!m.archived)?'待选参考图':''
 return x.type===0&&x.profile?'设定写好了':'待生成'
}
function faceTree(items){
 let s=''
 for(const tier of ['主要','次要','待分级']){
  const list=items.filter(x=>faceTier(x)===tier)
  if(!list.length)continue
  const key='tier/'+tier
  s+=btn('group:'+key,'<span class="grow">'+tier+'人物'+'</span><span>'+list.length+'</span>'+ico(collapsed[key]?'right':'down'),'tierHead')
  if(collapsed[key]&&!query)continue
  for(const x of list){
   const m=chosenImage(x),state=statusOf(x)
   s+=btn('asset:'+x.id,(m?'<img class="faceIcon" src="'+view(m,128,x)+'">':'<i class="faceIcon">'+ico('person')+'</i>')+'<span class="grow truncate">'+esc(x.name)+'</span><small class="'+(settled(x)?'green':busy(lastWork(p,x.id))?'accent':'')+'">'+esc(state)+'</small>','entity castRow '+(a===x?'current':''),x.name+' · '+state)
  }
 }
 return s
}
function footActions(){
 const n=pending(p).length,bad=p.work.filter(j=>needsYou(p,j)).length
 bridge('pending',String(n))
 const line=(key,i,t,end,q)=>btn(key,ico(i)+'<span class="grow">'+t+'</span><span class="sub">'+end+'</span>'+(q?parent.zimuQuota?.spot(q)||'':''))
 return line('overview','layers','资产清单',visibleAssets(p).length)+line('script','doc','查看剧本',p.shots.length+'镜')+line('draw','picture','生图模型','<span data-draw-now>'+esc(drawShort(drawDefault()))+'</span>','draw')+line('ai','spark','文字处理','<span data-brain>'+esc(parent.zimuShell?.brain?.()||'')+'</span>','rest')+'<div class="placeRow">'+line('folder','folder','项目文件夹','<span data-place>'+esc(parent.zimuShell?.where?.().name||'')+'</span>')+btn('place',ico('sliders'),'icon" title="更改项目文件夹的位置" aria-label="更改项目文件夹的位置')+'</div>'
}
// Overview navigation stays independent of the editor until a card is opened.
let overviewState=null
function assetTier(pr,x){
 return ['主要','次要'].includes(x.tier)?x.tier:'待分级'
}
function outputOf(x){
 return approved(x)||x.items.findLast(m=>!m.archived&&(m.output||m.generated||m.kind==='候选'))
}
function assetTile(x){
 const out=outputOf(x)
 const rendering=p.work.some(j=>j.asset===x.id&&j.state==='running'&&j.kind==='generate')
 const state=rendering?'生成中':out?'已完成':'待生成'
 const stateClass=rendering?'working':out?'complete':'waiting'
 const text=x.type===3?x.voice||x.description:x.description||x.reason
 const validImage=out&&x.type!==3
 const image=validImage?`<img loading="lazy" draggable="false" src="${view(out,512,x)}" alt="${esc(x.name)}">`:
  `<span class="ovSymbol">${artIcon(symbols[x.type])}</span>`
 const detail=out?(settled(x)?'已定稿':''):
  busy(lastWork(p,x.id))?lastWork(p,x.id).phase||'排队中':inOrder(x).length?inOrder(x).length+(x.type===3?'段声音':'份参考'):x.links.length?x.links.length+'个关联镜头':x.type===3?'':presetName(x.layout,x.type)
 return `<article class="ovCard">
  ${btn('goto:'+x.id,`<span class="ovPicture ${validImage?'hasImage':''}">${image}</span>
   <span class="ovMeta"><strong class="truncate">${esc(x.name)}</strong><span class="ovStatus ${stateClass}"><i></i>${state}</span></span>
   <span class="ovDetail truncate">${esc(detail)}</span>`,'ovOpen',[x.name,state,text].filter(Boolean).join(' · '))}
  ${icon('ovOptions:'+x.id,'more','调整「'+x.name+'」的分组','ovMore')}
 </article>`
}
function overview(){
 const type=p.tab, tier=a?assetTier(p,a):'主要'
 overviewState={type,tiers:{[type]:tier},positions:{}}
 modal('资产清单 · '+p.name,'<div id="ovGrid" class="ovGrid"></div>','',true)
 const box=$('#overlay .modal')
 box.classList.add('inventory')
 const scroll=box.querySelector('.scroll')
 scroll.classList.add('ovScroll')
 scroll.insertAdjacentHTML('beforebegin',`<div class="ovNav">
 <div class="ovTop"><div class="ovCategories" role="group" aria-label="资产类别"><i></i>${categories.map((c,n)=>btn('ovCategory:'+n,ico(symbols[n])+c+'<small></small>')).join('')}</div></div>
 <div class="row"><div class="ovTiers" role="group" aria-label="资产分级"><i></i>${['主要','次要'].map((t,n)=>btn('ovTier:'+n,t+'资产<small></small>')).join('')}</div>
 ${btn('ovCreate',ico('plus')+'新建','soft tiny')}</div></div>`)
 box.insertAdjacentHTML('beforeend','<div class="bottomrow ovFooter"></div>')
 paintInventory(true)
}
function paintInventory(reset=false){
 if(!$('#ovGrid'))return
 const s=overviewState,t=s.type, list=visibleAssets(p).filter(x=>x.type===t)
 const tiers=['主要','次要','待分级'],groups=tiers.map(tier=>list.filter(x=>assetTier(p,x)===tier))
 const nav=$('.ovTiers')
 if(groups[2].length&&!nav.querySelector('[data-a="ovTier:2"]'))nav.insertAdjacentHTML('beforeend',btn('ovTier:2','待分级<small></small>'))
 if(!groups[2].length){nav.querySelector('[data-a="ovTier:2"]')?.remove();if(s.tiers[t]==='待分级')delete s.tiers[t]}
 nav.style.setProperty('--segments',groups[2].length?3:2)
 nav.style.width=groups[2].length?'358px':''
 s.tiers[t]??=tiers[groups.findIndex(g=>g.length)]||'主要'
 const n=tiers.indexOf(s.tiers[t]), shown=groups[n], sc=$('.ovScroll')
 const top=reset?s.positions[t+'-'+n]||0:sc.scrollTop
 for(const [name,idx,counts] of [['ovCategories',t,categories.map((_,i)=>visibleAssets(p).filter(x=>x.type===i).length)],['ovTiers',n,groups.map(g=>g.length)]]){
  const nav=$('.'+name)
  nav.style.setProperty('--index',idx)
  nav.querySelectorAll('button').forEach((b,i)=>{b.classList.toggle('selected',i===idx);b.setAttribute('aria-pressed',String(i===idx));b.querySelector('small').textContent=counts[i]})
 }
 const active=document.activeElement?.dataset.a
 const grid=$('#ovGrid')
 const html=shown.map(assetTile).join('')||vacant(symbols[t],'暂无'+s.tiers[t]+categories[t],'',btn('ovCreate',ico('plus')+'新建'+categories[t],'soft'),'wide')
 if(grid._content!==html){grid.innerHTML=html;grid._content=html
  if(active)Array.from(grid.querySelectorAll('button')).find(b=>b.dataset.a===active)?.focus({preventScroll:true})
 }
 sc.scrollTop=top
 const jobs=pending(p).length
 const foot=btn('queue',ico('tasks')+'本项目任务'+(jobs?' · '+jobs:''),'dim tiny')+'<span class="grow"></span>'+btn('load','导入剧本','soft')+btn('export','导出清单','soft')+(busy(lastWork(p))?btn('queue','正在整理…','tint')+pauseJobButton(lastWork(p)):scriptOf(p)?btn('aiPlan',ico('spark')+'整理资产清单','solid'):'')
 const footer=$('.ovFooter')
 if(footer._content!==foot){footer.innerHTML=foot;footer._content=foot}
}
function switchInventory(category,tier){
 const s=overviewState
 s.positions[s.type+'-'+['主要','次要','待分级'].indexOf(s.tiers[s.type])]=$('.ovScroll').scrollTop
 if(category!==null)s.type=category
 if(tier!==null)s.tiers[s.type]=tier
 paintInventory(true)
}
function importFlow(pr){
 pr.work=[]
 db.projects.push(pr);selectProject(pr,true)
 const normalize=name=>name.replace(/(?:[·\s_—-]*[vV]?\d+(?:\.\d+)*版?|[·\s_—-]*(?:修订稿|修改稿|分镜头执行脚本))+$/u,'').trim()
 if(db.autoAnalyze===true&&!scriptProjects(pr).some(o=>normalize(o.name)===normalize(pr.name)||scriptOf(o)===scriptOf(pr)))startPlan(pr)
 else planDialog(true)
}
function planDialog(fresh=false){
 if(!scriptOf(p))return toast('请先导入剧本')
 if(busy(lastWork(p)))return taskCenter()
 modal(fresh?'剧本已导入':'整理资产清单',`<div class="flowIntro"><strong>${esc(p.name)}</strong><p>${p.shots.length?'识别到'+p.shots.length+'个镜头':'按剧本文字整理'} · 本地已有${p.assets.length}项资产</p></div>
 <p class="copyable">自动从剧本里找出人物、场景和道具，列成清单，再接着写好主要人物的设定。</p>
 <p class="sub infoText">这一步只写文字，不生成图片。已经编辑过的内容和定稿都会保留。</p>
 <label class="checkLine"><input type="checkbox" id="autoAI" ${db.autoAnalyze?'checked':''}>以后导入剧本，自动整理资产清单</label>`,
 btn('localOnly',fresh?'只导入剧本':'先不整理','soft')+btn('planOnly','整理资产清单','solid'))
}
function startPlan(pr){
 if(busy(lastWork(pr)))return
 let j=enqueue(pr,null)
 j.kind="inventory"
 j.initial=pr.assets.map(x=>x.id)
 pr.analysisLabel='正在整理资产清单'
 refreshFlow(pr,true);pump()
}
function enqueue(pr,x,{search=false,word='',words=[]}={}){
 pr.work??=[]
 const j={searchRequested:search,pinterestOnly:search,id:uid(),asset:x?.id||'',name:x?.name||'剧本拆解',state:'queued',date:Date.now(),detail:'等待处理'}
 if(search&&x)j.channel=assetChannel(x)
 if(word)Object.assign(j,{word,words})
 pr.work.unshift(j)
 return j
}
function startReferenceSearch(){
 if(!a||a.type!==0&&!visualImage(a))return
 if(busy(lastWork(p,a.id)))return toast('这一项还有一件事正在做，做好再找图')
 if(secondaryFace(a)&&a.faceRoute!=='pinterest')return chooseFaceRoute()
 if(sceneImage(a)){
  a.sceneRoute='reference';a.mode='自动匹配';delete a.handoff
 }else if(a.type===0&&['人物四宫格','仅文字'].includes(a.layout))chooseLayout('正面肖像')
 a.findSig=findSig(a);enqueue(p,a,{search:true})
 close();openFiltered('参考');refreshFlow(p,false,a);pump()
}
function searchDialog(){close();return startReferenceSearch()}
function applyAnalysis(pr,j,rows){
 const valid=rows.filter(r=>categories.includes(r.category)&&String(r.name||'').trim())
 if(!valid.length)throw Error('未识别出有效资产，已保留原清单')
 const touched=new Set(),nums=new Set(pr.shots.map(s=>s.n))
 for(const r of valid){
  const t=categories.indexOf(r.category),name=r.name.trim(),group=String(r.group||'').trim()
  let x=visibleAssets(pr).find(o=>o.type===t&&actualName(o.name)===actualName(name))
  if(!x&&(pr.trash||[]).some(d=>d.rows.some(o=>o.x.type===t&&actualName(o.x.name)===actualName(name))))continue // 你删掉的，不会自己又冒出来
  if(!x){x=make(t,name);x.provisional=true;pr.assets.push(x)}
  const replace=x.provisional&&!x.edited&&!x.items.length&&!x.locked.length
  touched.add(x.id)
  if(typeof r.designNote==='string'&&r.designNote.trim())x.designNote=r.designNote.trim()
  if(replace||!x.description&&!x.edited)x.description=r.description||''
  if(replace||!x.voice&&!x.edited)x.voice=r.voice||''
  if(!x.group&&!x.edited)x.group=group===name?'':group
  const links=(r.links||[]).map(n=>String(n).replace(/^镜/,'').padStart(2,'0')).filter(n=>nums.has(n))
  if(!x.edited&&links.length)x.links=[...new Set([...(replace?[]:x.links),...links])]
  for(const f of r.fields||[])if(fields[t].includes(f.key)&&!['身高','头身比'].includes(f.key)&&!x.locked.includes(f.key)&&!x.edited&&(replace||!x.fields[f.key]))x.fields[f.key]=String(f.value||'')
  if(!x.manualTier&&['主要','次要'].includes(r.tier))x.tier=r.tier
  if(t!==0){x.importance=r.importance||'';x.reason=r.reason||''}
  if(t===0){
   x.appearances=Number.isInteger(r.appearances)?r.appearances:-1
   x.reason=r.reason||'';x.importance=r.importance||''
   // Keep individual designs and casting terms separate from inventory tasks.
   if(!x.edited&&!x.items.length)x.layout=r.layout==='仅文字'?'仅文字':'正面肖像' // 人物只有一条路：肖像→四宫格
   if(needWrite(x))x.toWrite=1 // 清单好了，接着在后台写人物设定
  }
  x.provisional=false
 }
 // Only discard untouched, provisional parser guesses. Never replace a user's asset.
 pr.assets=pr.assets.filter(x=>!j.initial.includes(x.id)||!x.provisional||x.edited||x.items.length||x.locked.length||x.notes||pr.jobs.some(d=>d.asset===x.id)||pr.work.some(d=>d.asset===x.id))
 pr.analysisLabel='已整理 · '+touched.size+' 项资产'
 j.detail=pr.analysisLabel+(pr.assets.some(x=>x.toWrite)?' · 正在接着写人物设定':' · 在左侧选一项开始')
 delete j.initial
}
let capacity=0
function pump(){
 for(const waiter of roomWaiters.values()){
  if(capacity>=3)return
  if(waiter.managed&&waiter.ready)waiter.wake()
 }
 for(const pr of db.projects){
  for(const j of [...pr.work].reverse().sort((l,r)=>!!l.quiet-!!r.quiet)){
   if(j.state!=='queued'||capacity>=(j.quiet?2:3))continue
   j.channel=channelFor(j)
   const key=roomKey(pr,j)+(j.quiet?'/'+j.asset:'')
   if(roomLocks.has(key))continue
   roomLocks.add(key);capacity++
   const job=j.kind==='discussion'?discuss(pr,j):executeFlow(pr,j)
   job.finally(()=>{roomLocks.delete(key);capacity--;pump()})
  }
 }
}
const isImageWork=j=>j&&(j.kind==='generate'||!!j.asset&&(j.searchRequested||!!j.terms)&&!j.kind)
// Older versions saved connection contention as a terminal failure. Keep the
// raw history intact, but don't resurface it as a new alert on every launch.
const hasThreadConflict=j=>j?.state==='failed'&&j.detail?.includes('原对话正被另一处Codex连接占用')
const jobDetail=j=>hasThreadConflict(j)?'上次任务未发出，可继续。':j.detail
const latestProgress=j=>j.progress?.at(-1)
const progressText=j=>{
 const entry=latestProgress(j)
 return entry?entry.source+' · '+entry.text:j.detail
}
function appendTaskProgress(pr,j,source,text){
 text=String(text||'').trim().slice(0,1600)
 const last=latestProgress(j)
 if(!text||source!=='追加要求'&&last?.source===source&&last.text===text)return
 j.progress??=[]
 j.progress.push({source,text,at:Date.now()})
 if(j.progress.length>60)j.progress.shift()
 if(pr===p){
  syncAssetProgress()
  for(const el of $$('[data-job-progress]'))if(el.dataset.jobProgress===j.id)el.innerHTML=progressRows(j)
  for(const el of $$('[data-doing]'))if(el.dataset.doing===j.id)el.textContent=el.title=doingText(j)
  for(const el of $$('[data-room-job]'))if(el.dataset.roomJob===j.id)el.textContent=progressText(j)
 }
 save(pr)
}
function receiveTaskProgress(event){
 for(const pr of db.projects){
  const j=pr.work.find(job=>job.id===event?.id)
  if(busy(j)){
   const resumed=event.text?.startsWith('已接入「')
   if(resumed)j.temporaryRoom=false
   if(resumed&&j.kind==='generate'&&!['取回中','正在写提示词'].includes(j.phase))j.phase='Codex处理中'
   appendTaskProgress(pr,j,event.source,event.text)
   if(resumed){
    refreshFlow(pr,false,pr.assets.find(x=>x.id===j.asset))
    if(pr===p&&$('[data-image-job]')?.dataset.imageJob===j.id&&!editingAddition(j))imageStatus(j.id)
   }
   return
  }
 }
}
const pausingJobs=new Set(),addingToJobs=new Set()
// Additions belong to one running job, never to the asset's original notes.
function additionButton(j){
 return btn('addToJob:'+j.id,addingToJobs.has(j.id)?'正在追加…':'追加要求','solid tiny','写提示词时会带上新要求 · 不会重新生成已经在做的图')
}
function editAddition(t){
 const j=p.work.find(item=>item.id===t.dataset.addTo)
 if(!j)return
 j.additionDraft=t.value
 for(const field of $$('textarea[data-add-to]'))if(field!==t&&field.dataset.addTo===j.id)field.value=t.value
 save()
}
async function addToJob(id){
 const pr=p,j=pr.work.find(r=>r.id===id)
 if(!acceptsAddition(j))return toast('当前任务未在执行，文字已保留')
 if(addingToJobs.has(id))return
 const original=j.additionDraft||'',text=original.trim()
 if(!text)return toast('请先输入要追加的要求')
 addingToJobs.add(id)
 if(a)syncGuideAndRefs()
 try{
  await bridge('steerWork',text,{...roomContext(pr),id,assetId:j.asset||''})
  if(j.additionDraft===original){
   delete j.additionDraft
   if(pr===p)for(const field of $$('textarea[data-add-to]'))if(field.dataset.addTo===id&&field.value===original)field.value=''
  }
  appendTaskProgress(pr,j,'追加要求',text)
  if(pr===p)toast('已收到，正在按新要求重写。已经提交的图片不会重新生成。')
 }catch(err){
  if(pr===p)toast(err.message||String(err))
 }finally{
  addingToJobs.delete(id)
  if(pr===p&&a)syncGuideAndRefs()
 }
}
function pauseJobButton(j,style='soft tiny'){
 if(!busy(j))return ''
 if(pausingJobs.has(j.id))return '<button class="'+style+'" disabled>正在暂停…</button>'
 return btn('pauseJob:'+j.id,'暂停任务',style,j.kind==='generate'?'中断本次任务，已提交的图片可能会继续生成':'暂停当前任务，不影响其他任务')
}
function activeAssetJob(){
 if(!p)return null
 const matches=p.work.filter(j=>busy(j)&&j.asset===(a?.id||''))
 return matches.find(j=>j.state==='running')||matches[0]||p.work.find(j=>j.state==='running')||p.work.find(busy)
}
function syncAssetProgress(){
 const bar=$('#assetProgress'),active=activeAssetJob(),j=active||(a&&lastWork(p,a.id))
 const paused=j?.state==='paused'&&j.waitingAtExit
 const failed=(paused||j?.state==='failed')&&j.searchRequested&&!j.dismissed&&!directPortrait(a)&&sceneRoute(a)!=='text'&&!hasThreadConflict(j)
 const stopped=j?.pauseRequested&&!busy(j)&&['unknown','paused','resolved'].includes(j.state)
 const inline=$('#editorProgress')
 if(inline)inline.innerHTML=active&&active.asset===a?.id?pauseJobButton(active):''
 bar.hidden=!active&&!failed&&!stopped||!!p.assets.find(x=>x.id===j?.asset)?.auto // 自动做的进度在引导条里看
 if(bar.hidden){delete bar.dataset.key;return}
 const message=failed||stopped?j.detail:j.state==='queued'?(roomLocks.has(roomKey(p,j))?'当前环节还有工作台任务在执行':'等待工作台分配处理位置'):progressText(j)
 const text=active&&active.asset!==a?.id?j.name+' · '+message:message
 const key=JSON.stringify([j.id,j.state,j.phase,text,pausingJobs.has(j.id)])
 if(bar.dataset.key===key)return
 bar.dataset.key=key;bar.dataset.state=j.state
 const record=btn((j.kind==='generate'?'bananaStatus:':'jobProgress:')+j.id,failed||stopped?'查看记录':'查看进度','soft tiny')
 bar.innerHTML='<i class="workDot '+(failed?'failed':stopped?'paused':'running')+'"></i><div class="progressBrief" role="status">'+esc(text)+'</div>'+
  (active&&/(尚未收到开始记录|没有新进度|正在第\d+次重连)/.test(text)?openRoomButton(j):'')+pauseJobButton(j)+record+
  (failed?btn('retryJob:'+j.id,paused?'继续网上找图':'重试','solid tiny')+icon('dismissSearch:'+j.id,'close','收起提示','mini dim'):'')
}
async function pauseJob(id){
 const pr=p,j=pr.work.find(o=>o.id===id)
 if(!busy(j)||pausingJobs.has(id))return
 const x=pr.assets.find(o=>o.id===j.asset),image=j.kind==='generate'
 const local=j.state==='queued'||roomWaiters.has(id)||image&&j.phase==='排队中'&&!j.deliveryUncertain
 const fetching=image&&j.browserStarted===true
 const mayHaveSent=fetching||image&&j.deliveryUncertain&&!local
 pausingJobs.add(id)
 // Stop the scheduler immediately, including any gap between drafting and sending.
 j.pauseRequested=true
 j.state=mayHaveSent?'unknown':'paused'
 j.detail='正在暂停任务…'
 if(!j.asset)pr.analysisLabel='已暂停整理'
 j.phase='正在暂停'
 roomWaiters.get(id)?.wake()
 const stopping=local?Promise.resolve('idle'):bridge('stopWork',id).catch(()=>'uncertain')
 refreshFlow(pr,false,x)
 const status=await stopping
 pausingJobs.delete(id)
 if(!pr.work.includes(j)||j.result||busy(j))return
 const uncertain=status==='uncertain'||status==='idle'&&mayHaveSent||status==='completed'
 const notSent=!fetching&&(!mayHaveSent||status==='notStarted')
 j.interrupted=!uncertain
 j.phase=uncertain?'暂停待核对':'已暂停'
 j.detail=uncertain?'工作台已停止跟进。':'任务已暂停。'
 if(image){
  j.state=notSent?'resolved':'unknown'
  j.notStarted=notSent
  j.deliveryUncertain=!notSent
  j.detail+=notSent?'尚没有提交。':fetching?'仅停止取回，原生成记录已保留。':'已提交的生成可能继续，请先取回图片，不会自动重发。'
  if(status==='completed'&&!notSent){
   const saved=await bridge('imageReceipt',j.id,roomContext(pr)).catch(()=>null)
   if(saved?.file&&j.state==='unknown'&&!j.result){
    attachResult(pr,x,j,saved)
    j.detail='暂停前已完成，图片已放进「成图」。'
   }
  }
  imageUpdate(pr,x,j)
 }else{
  appendTaskProgress(pr,j,'工作台',j.detail)
  refreshFlow(pr,false,x)
 }
 if(pr===p)toast(j.detail)
}
function progressRows(j){
 const rows=(j.progress||[]).filter(entry=>!/(原对话正被另一处Codex连接占用|暂时被占用，等待释放后接回)/.test(entry.text)).reverse().map(entry=>`<li><small>${esc(entry.source)}　${new Date(entry.at).toLocaleTimeString('zh-CN',{hour12:false})}</small><p class="copyable">${esc(entry.text)}</p></li>`)
 return rows.length?`<ol class="progressRows">${rows.join('')}</ol>`:'<p class="sub">当前没有过程记录。</p>'
}
function openRoomButton(j){
 return channelNames.includes(j.channel)?btn('openCodexRoom:'+j.channel+'/'+j.id,'在 Codex 里看','soft tiny'):''
}
function acceptsAddition(j){
 return j?.state==='running'&&!pausingJobs.has(j.id)&&!roomWaiters.has(j.id)&&j.phase!=='排队中'
}
function editingAddition(j){
 return acceptsAddition(j)&&document.activeElement?.dataset.addTo===j.id
}
function progressLog(j){
 const field=acceptsAddition(j)?`<div class="row"><textarea class="desc grow" data-add-to="${esc(j.id)}" rows="2" placeholder="给当前任务追加要求…" aria-label="给当前任务追加要求">${esc(j.additionDraft||'')}</textarea>${additionButton(j)}</div>`:
  j.additionDraft?`<p class="sub copyable">未确认发送的追加要求　${esc(j.additionDraft)}</p>`:''
 return `${field}<section class="progressLog"><div class="row"><h3 class="grow">进度记录</h3>${j.withdrawn?openRoomButton(j):''}</div><div data-job-progress="${esc(j.id)}">${progressRows(j)}</div></section>`
}
function jobProgressDialog(id){
 const j=p.work.find(job=>job.id===id)
 if(!j)return
 if(j.kind==='generate')return imageStatus(id)
 const log=$('[data-progress-job]')?.dataset.progressJob===id
 const offset=log?$('#overlay .scroll').scrollTop:0
 let actions=''
 if(pausingJobs.has(id))actions='<button disabled>正在暂停…</button>'
 else if(busy(j))actions=pauseJobButton(j,'soft')
 else if(j.state==='done'){
  if(j.kind==='prompt')actions=btn('readWriting:'+id,'查看提示词','solid')
  else if(isImageWork(j))actions=btn('searchResults:'+j.asset,'查看参考图','solid')
  else if(j.kind==='discussion')actions=''
  else actions=j.asset?btn('goto:'+j.asset,'查看资产','solid'):btn('overview','查看清单','solid')
 }else actions=btn('retryJob:'+id,hasThreadConflict(j)||j.state==='paused'?'继续':'重试','solid')
 modal(taskName(j),`<section class="designAsk" data-progress-job="${esc(id)}"><strong>${esc(busy(j)?doingText(j):jobDetail(j))}</strong>${isImageWork(j)&&(j.word||j.words?.length)?`<p class="sub copyable">搜索词　${esc(j.word||j.words.join('　/　'))}</p>`:''}${progressLog(j)}</section>`,btn('queue','本项目任务','soft')+actions)
 $('#overlay .scroll').scrollTop=offset
}
function fileReferences(x,j,reply){
 const existing=new Set(x.items.flatMap(m=>[m.origin,m.sourceImage]).filter(Boolean).map(photoPageKey))
 let count=0
 j.words=reply.words||[]
 if(reply.why)throw Error(reply.why)
 for(const row of reply.picks||[]){
  const page=pinPage(row.page),image=pinImage(row.image)
  const keys=[page,image].filter(Boolean).map(photoPageKey)
  if(!keys.length||keys.some(k=>existing.has(k))||!row.file||x.items.some(m=>m.file===row.file))continue
  x.items.push({id:uid(),name:row.title,file:row.file,roles:['整体参考'],kind:'参考',origin:page||image,
   sourceImage:image||undefined,feature:row.feature,enabled:false,found:x.type===0||undefined,offBoard:{connected:false},batch:j.id,rank:count++})
  keys.forEach(k=>existing.add(k))
 }
 if(!count){j.noPhotos=true;throw Error('这次找到的图之前都给过了，可以换一组搜索词。')}
 j.detail='找到 '+count+' 张'+'，点「用作参考」选一张或几张'
}
async function executeFlow(pr,j){
 const x=pr.assets.find(x=>x.id===j.asset)
 const design=['profile','wardrobe'].includes(j.kind),writing=j.kind==='prompt',casting=!!j.searchRequested||!!j.terms
 j.state='running';j.phase=writing?'正在写':design?'正在写人物设定':casting?'正在网上找图':'正在整理资产清单'
 j.detail=writing?'请 AI 写提示词':design?'请 AI 完成'+designTitle(j.faceOnly?'face':j.kind):casting?j.word?'正在用这组词找图':'正在按设定想搜索词':'请 AI 整理资产清单'
 refreshFlow(pr,false,x)
 try{
  if(j.asset&&!x)throw Error('未找到原资产')
  const data=writing?requestText(pr,x,j.request):design?designInput(pr,x,j):casting?castingInput(pr,x):scriptOf(pr)
  const reply=await sendCodexTask(pr,j,writing?'prompt':design?j.kind:casting?'casting':'analyze',data,x)
  if(!busy(j))return
  if(x&&!pr.assets.includes(x))throw Error('资产已发生变更')
  if(writing){
   if(!reply.text?.trim())throw Error('没有收到 AI 写的提示词')
   rememberOutfit(x,j.request,reply)
   j.request.text=reply.text.trim();j.detail='提示词写好了，等你确认'
  }else if(casting)fileReferences(x,j,reply)
  else if(!Array.isArray(reply.rows))throw Error('没有收到完整资料')
  else if(design)receiveDesign(x,j,reply.rows,reply.wardrobe)
  else applyAnalysis(pr,j,reply.rows)
  if(reply.answer?.trim()){
   j.answer=reply.answer.trim()
   appendTaskProgress(pr,j,'AI',j.answer)
  }
  j.state='done'
 }catch(e){
  if(!busy(j))return
  j.state='failed';j.detail=e.message||String(e)
  if(j.quiet)j.dismissed=true // 后台自己写的没写成：不摆出来吓人，过一会儿自己再试
  if(!j.asset)pr.analysisLabel='清单没有整理完 · 原来的清单还在'
 }finally{
  appendTaskProgress(pr,j,'工作台',j.detail)
  refreshFlow(pr,!j.asset,x)
  if((j.quiet||j.placed)&&pr===p&&a===x&&!document.activeElement?.matches('textarea,input'))inspect(true) // 右边的年龄、发型、服装跟着填上
  if(j.state==='done'&&!j.asset)syncRoomFiles(pr)
  if(pr===p&&writing&&j.state==='done'&&a===x&&a.layout===j.request.key&&visualRequestMatches(x,j.request,pr))offerWriting(pr,x,j)
  else if(pr===p&&!j.quiet&&!x?.auto&&j.state!=='paused'&&!$('#overlay').children.length)toast(taskName(j)+' · '+j.detail)
 }
}
function refreshFlow(pr,structure=false,x){
 pr.updated=Date.now()
 if(pr!==p&&roomGroup(pr)===roomGroup(p))refreshRooms(p)
 if(pr===p){
  const focus=document.activeElement
  if(structure&&(!a||!p.assets.includes(a))){
   if(!cat().length&&p.assets.length){p.tab=p.assets[0].type;bridge('tab',String(p.tab))}
   selectAsset(p.choice[p.tab])
  }else{
   tree();$('.foot').innerHTML=footActions();heading()
   if((structure||a===x)&&!drag&&!viewer&&!popAnchor){
    const top=$('.castScroll,.gallery')?.scrollTop||0
    stage();const sc=$('.castScroll,.gallery');if(sc)sc.scrollTop=top
   }
   if(structure&&!focus?.matches('textarea,input')&&!popAnchor)inspect(true)
   else if($('#flowInfo')&&a&&!popAnchor)$('#flowInfo').innerHTML=castInfo()
  }
  refreshRooms(pr)
  syncGuideAndRefs()
  syncAssetProgress()
  if($('#workRows'))taskCenter()
  else if($('[data-progress-job]')){
   const id=$('[data-progress-job]').dataset.progressJob
   if(!editingAddition(pr.work.find(job=>job.id===id)))jobProgressDialog(id)
  }
  else if($('#ovGrid'))paintInventory()
 }
 save(pr)
}
// 任务窗口只回答三件事：正在做什么、哪件要我处理、做完的去哪看
const taskName=j=>j.name==='剧本拆解'?'整理资产清单':j.name.replace(/ · 人物设计$/,' · 人物设定')+(isImageWork(j)&&j.kind!=='generate'&&!j.name.includes('找图')?' · 网上找图':'')
// 同一件事后来又做过一次，旧的失败就不用再管
const redone=(list,j)=>list.some(o=>o!==j&&o.asset===j.asset&&(o.kind||'')===(j.kind||'')&&o.date>j.date)
const needsYou=(pr,j)=>!busy(j)&&!j.quiet&&(['failed','paused','unknown'].includes(j.state)||!!j.notStarted)&&!redone(pr.work,j)
const tookTime=ms=>{const n=Math.max(0,Math.round(ms/1000));return n<60?n+' 秒':Math.floor(n/60)+' 分 '+n%60+' 秒'}
const doingText=j=>{
 const last=latestProgress(j)?.text||''
 if(j.state==='queued'||j.phase==='排队中'||/ · 排队中$/.test(last))return '正在排队，轮到就自动开始'
 if(!j.asset)return '正在读剧本，找出人物、场景和道具'
 return (last||j.detail).replace(/ · 已发出$/,'')
}
function taskRow(j){
 const now=busy(j),mine=needsYou(p,j),record=btn((j.kind==='generate'?'bananaStatus:':'jobProgress:')+j.id,now?'看进度':'记录',now?'soft tiny':'dim tiny')
 const text=now?doingText(j):jobDetail(j)
 const act=now?record+pauseJobButton(j).replace('>暂停任务<','>暂停<')
  :mine?(j.kind==='generate'?btn('bananaStatus:'+j.id,'去处理','solid tiny'):record+btn('retryJob:'+j.id,j.state==='paused'?'继续':'重试','solid tiny'))
  :record+(j.kind==='prompt'&&j.state==='done'?btn('readWriting:'+j.id,'查看提示词','soft tiny'):j.kind==='discussion'?'':j.asset?btn('goto:'+j.asset,'查看资产','soft tiny'):btn('overview','查看清单','soft tiny'))
 return `<div class="jobLine"><i class="workDot ${mine?'failed':now?j.state:j.state==='done'?'done':'old'}"></i><div class="jobText"><strong class="truncate">${esc(taskName(j))}</strong><p class="copyable" ${now?`data-doing="${esc(j.id)}"`:''} title="${esc(text)}">${esc(text)}</p></div>${now?`<time data-since="${j.date}">已用 ${tookTime(Date.now()-j.date)}</time>`:''}<div class="jobActs">${act}</div></div>`
}
function taskCenter(){
 const scroll=$('#workRows')?.parentElement.scrollTop||0,list=p.work.slice().sort((l,r)=>r.date-l.date)
 const now=list.filter(busy),mine=list.filter(j=>needsYou(p,j)),rest=list.filter(j=>!now.includes(j)&&!mine.includes(j))
 const part=(name,rows)=>rows.length?`<section class="jobPart"><h3>${name}<small>${rows.length}</small></h3>${rows.map(taskRow).join('')}</section>`:''
 const plan=scriptOf(p)&&!busy(lastWork(p)),has=visibleAssets(p).length
 modal('本项目任务',`<div id="workRows">${part('正在做',now)}${part('需要你处理',mine)}${part('已结束',rest)}${list.length?'':vacant('tasks','还没有任务','整理资产、写提示词、生成图片时，进度都会在这里。','','small')}${now.length?'<p class="sub infoText">可以关掉这个窗口去忙别的，做好了会自动出现。</p>':''}${p.jobs.length?btn('drafts','提示词草稿 '+p.jobs.length+ico('right'),'dim tiny'):''}</div>`,
  `<button type="button" class="autoSwitch" role="switch" aria-checked="${!!db.autoAnalyze}" data-a="autoToggle"><i></i><span>导入新剧本后，自动整理资产清单</span></button><div class="grow"></div>`+(plan?btn('aiPlan',has?'重新整理资产清单':'整理资产清单',has?'soft':'solid'):''))
 $('#workRows').parentElement.scrollTop=scroll
}
function castInfo(){
 const j=lastWork(p,a.id),listed=refsIn(a).length
 return `<div class="row"><strong>人物分级</strong>${btn('tierMenu',esc(faceTier(a))+(a.tier?'人物':'')+ico('down'),'tiny soft')}</div>
 <div class="castFacts">${a.appearances>=0?'出场'+a.appearances+'次 · ':''}${a.links.length}个镜头${a.importance?' · 剧情作用'+esc(a.importance):''}</div>
 <p class="sub copyable">${esc(a.reason||'主次由 AI 整理资产清单时判断，也可以手动指定。')}</p>
 ${secondaryFace(a)&&a.profile?btn('chooseRoute',ico('sliders')+(directPortrait(a)?'只用文字生成':a.faceRoute==='pinterest'?'用参考图生成':'选择生成方式')+ico('right'),'soft tiny inspectProfile','切换生成方式'):''}
 ${!needsFace(a)||secondaryFace(a)&&a.faceRoute!=='pinterest'?'':`<div class="row castTools">${busy(j)?btn('queue','<i class="workDot running"></i>'+esc(phaseName(j)||'排队中'),'tiny tint'):''}${listed?btn('showShort','用作参考 '+listed+ico('right'),'dim tiny'):''}</div>`}`
}
// One selection desk. A version belongs to its output type, never to another asset.
const groupOf=m=>m.archived?'已收起':m.kind==='参考'?'参考':m.look?'造型:'+m.look:m.output||'其他成图'
const groupName=(x,key)=>{const l=key.startsWith('造型:')&&x.looks?.find(l=>'造型:'+l.id===key);return key.startsWith('造型:')?({state:'状态',outfit:'服装'}[l?.kind]||'造型')+' · '+(l?.name||'新的'):presetName(key,x.type)}
function pictureGroups(){
 const groups=new Map(),slots=['全部','候选','已定稿'].includes(filter)&&!untouched(a)?slotKeys(a):[]
 for(const key of slots)groups.set(key,[]) // 顺序固定，不会因为刚做好一张就跳来跳去
 const list=a.items.filter(m=>filter==='已收起'?m.archived:!m.archived&&(filter==='全部'||(filter==='已定稿'?isDone(a,m):m.kind===filter)))
 for(const m of list.slice().reverse()){
  const key=groupOf(m)
  if(!groups.has(key))groups.set(key,[])
  groups.get(key).push(m)
 }
 return [...groups].filter(([,list])=>filter!=='已定稿'||list.length).sort(([l],[r])=>(l==='参考')-(r==='参考'))
}
function addPictureMenu(anchor){
 const people=a.type===0
 const keys=new Set(people?['正面肖像','人物四宫格']:[a.layout==='仅文字'?'其他成图':a.layout])
 if(!people){
  for(const m of inOrder(a))if(m.kind==='候选')keys.add(groupOf(m))
 }
 const outputs=[...keys].map(key=>{
  const title=key==='其他成图'?'其他成图':presetName(key,a.type)
  return btn('pickGroup:'+key,ico('import')+'导入成图'+(keys.size>1?' · '+esc(title):''),'','导入'+title)
 })
 pop(anchor,(canFind(a)?btn('findPics',ico('search')+'网上找参考图'):'')+btn('eagleRefs',ico('layers')+'从 Eagle 选参考图')+btn('add',ico('import')+'导入参考图')+'<hr>'+outputs.join(''))
}
function emptyPictureDesk(job,pending,search){
 const symbol=symbols[a.type]
 const add=btn('add',ico('plus')+'添加图片','soft')
 const result=btn('importResult','导入成图','soft')
 if(pending&&filter==='参考')return empty(symbol,'正在网上找图',findText(job),btn('queue','查看进度','soft')+pauseJobButton(job,'soft'))
 if(filter==='候选')return empty(symbol,'还没有成图','生成的图片会显示在这里，也可以导入本地成图。',btn('slotSet:'+a.layout,'加要求生成','soft')+result)
 return empty(symbol,'暂无'+({参考:'参考图',全部:'图片'}[filter]||filter+'的图片'),filter==='已定稿'?'在满意的成图上点「定稿」，就会出现在这里。':'可以导入本地图片，也可以拖入或粘贴图片。',filter==='已定稿'?'':add+(search||result))
}
function pictureDesk(groups){
 const normal=inOrder(a),people=a.type===0,job=lastWork(p,a.id)
 const count=normal.filter(m=>m.kind==='候选').length,refs=normal.length-count
 const has={全部:1,参考:refs,候选:count,已定稿:normal.some(m=>isDone(a,m)),已收起:a.items.some(m=>m.archived)} // 没有的就不摆标签
 const filters=[['全部','全部'],['参考','参考图 '+refs],['候选','成图 '+count],['已定稿','已定稿'],['已收起','已收起']].filter(([v])=>has[v]||filter===v),next=nextStep(a)
 const pending=busy(job)&&!job.kind
 const search=canFind(a)?(pending?btn('queue','正在找图…','soft tiny'):findButton(a,'tiny')):''
 const sections=groups.map(([key,all])=>{
  const ref=key==='参考',title=ref?'参考图':groupName(a,key)
  // 「全部」里参考图只摆两排，选用的在前；其余在「参考图」标签里
  const items=ref&&filter==='全部'&&all.length>8?[...all.filter(m=>m.short||m.enabled),...all.filter(m=>!m.short&&!m.enabled)].slice(0,8):all
  const mine=!ref&&['全部','候选'].includes(filter)&&slotKeys(a).includes(key),slot=mine&&needTile(a,key)
  const tools=ref?(items.length<all.length?btn('filter:参考','看全部 '+all.length+' 张','dim tiny'):'')+eagleButton('tiny')+search:(mine||filter==='已定稿'&&key.startsWith('造型:'))&&!slot?slotState(a,key).act:''
  const total=Math.max(a.type===1?2:ref?4:3,items.length+slot)
  return `<section class="pickGroup" data-output="${esc(key)}"><div class="row pickHead" ${mine?`data-head="${esc(key)}"`:''}><h3 class="grow truncate">${esc(title)} <small>${all.length||''}</small></h3>${tools}</div>
  <div class="pickGrid ${ref?'refs':''} ${a.type===1?'landscape':''} ${key==='人物四宫格'||all[0]?.output==='人物四宫格'?'sheets':''}" style="--total:${total}">${slot?slotTile(key):''}${items.map((m,i)=>[m,items.length-i]).sort(([l],[r])=>rankPic(l)-rankPic(r)).map(([m,n])=>pickTile(m,n)).join('')}</div>${ref?findNote():''}</section>`
 }).join('')
 const toolbar=`<div class="shelfbar">
 ${a.layout==='仅文字'?btn('mode:0',ico('left')+'返回描述','tiny dim'):''}
 ${filters.map(([v,t])=>btn('filter:'+v,t,filter===v?'soft bold':'dim')).join('')}
 <div class="grow"></div>${compare.length?btn('clearCompare','已选 '+compare.length+' 张 · 清空','tiny dim')+(compare.length===2?btn('compare','对比','soft tiny','并排对比两张图片'):'')+icon('downloadPicked','import','下载已勾选的'+compare.length+'张图片到「下载」文件夹'):''}<span class="makeBar">${redoPair(a)}${btn('addPicture',ico('plus')+'添加图片','soft tiny','找参考图，或导入已经做好的图')}</span>

 </div>`
 if(!groups.length)return `<div class="shelf pickShelf">${toolbar}<div class="scroll castScroll">${emptyPictureDesk(job,pending,search)}${filter==='参考'?findNote():''}</div></div>`
 return `<div class="shelf pickShelf">${toolbar}<div class="scroll castScroll"><div class="castBody">
 ${people?styleOriginLine(a):''}
 ${sections}
 ${!refs&&pending&&['全部','参考'].includes(filter)?'<section class="pickGroup"><div class="row pickHead"><h3 class="grow">参考图</h3></div>'+findNote()+'</section>':''}
 </div></div>${next}</div>`
}
function slotSource(m){
 modal('参考图来源','<div class="sourceCard"><img src="'+source(m)+'"><div class="copyable"><strong>'+esc(m.name)+'</strong><p>'+esc(m.feature)+'</p><p class="sub">'+esc(m.origin)+'</p></div></div>',btn('copyPage:'+m.id,'复制来源链接','solid'))
}
function archive(m,owner=a){
 if(isDone(owner,m))return toast('这张是定稿。先点「删除定稿」，再收起')
 if(!m.archived){
  m.wasShort=m.short;m.short=false;m.archived=true
  if(!m.offBoard){m.offBoard={connected:m.enabled};m.archivedNode=true}
  m.enabled=false;compare=compare.filter(id=>id!==m.id)
 }else{
  delete m.archived;m.short=!!m.wasShort;delete m.wasShort
  if(m.archivedNode){restoreNode(m);delete m.archivedNode}
  if(owner===a&&filter==='已收起'&&!a.items.some(x=>x.archived)){filter='全部';toast('已恢复，回到「全部」')}
 }
}
function keepPosition(){
 const sc=$('.castScroll,.gallery'),top=sc?.scrollTop||0
 tree();heading();stage();inspect(true);save()
 const end=$('.castScroll,.gallery');if(end)end.scrollTop=top
}
function openFiltered(name){filter=name;compare=[];switchMode(p.tab===3||a.layout==='仅文字'?1:0);heading()}
function openDesk(){filter='全部';castOpen=true;switchMode(0)}
async function flowAction(k,v,el,m){
 switch(k){
 case 'rooms':roomDialog();break
 case 'room':roomDialog(+v);break
 case 'roomSend':roomSend();break
 case 'roomImage':roomImage(v);break
 case 'adoptDiscussion':await adoptDiscussion(v);break
 case 'openCodexProject':await bridge('openCodexProject','',roomContext(p));break
 case 'openCodexRoom':{
  const [channel,workId]=v.split('/')
  if(channelNames.includes(channel))await bridge('openCodexRoom',channel,{...roomContext(p),workId})
  break
 }
 case 'roomFolder':await bridge('showRooms','',roomContext(p));break
 case 'overview':overview();break
 case 'folder':parent.zimuShell?.folder().catch(e=>toast(e.message));break
 case 'place':parent.zimuShell?.place($('.placeRow').getBoundingClientRect());break
 case 'ai':parent.zimuShell?.ai($('[data-brain]').closest('button').getBoundingClientRect());break
 case 'ovCategory':switchInventory(+v,null);break
 case 'ovTier':switchInventory(null,['主要','次要','待分级'][+v]);break
 case 'ovCreate':{
  const s=overviewState
  close();p.tab=s.type;bridge('tab',String(p.tab));selectAsset(p.choice[p.tab]);nameDialog('create')
  $('#name').dataset.tier=s.tiers[p.tab];break}
 case 'ovOptions':{
  const x=p.assets.find(o=>o.id===v);if(!x)return
  const next=assetTier(p,x)==='主要'?'次要':'主要'
  pop(el,btn('goto:'+v,ico('right')+'打开资产')+btn('ovMove:'+v,ico('layers')+(x.type===0&&x.group?'同组移至':'移至')+next+'资产'));break}
 case 'ovMove':{
  const x=p.assets.find(o=>o.id===v);if(!x)return
  const next=assetTier(p,x)==='主要'?'次要':'主要'
  const matched=p.assets.filter(o=>o===x||x.type===0&&o.type===0&&x.group&&o.group===x.group)
  for(const item of matched)setAssetTier(item,next)
  collapsed['tier/'+next]=false;tree();inspect(true);if(matched.includes(a)){heading();stage()}save();paintInventory()
  toast((matched.length>1?x.group+'的'+matched.length+'个年龄版本':x.name)+'已移至'+next+'资产');break}
 case 'aiPlan':planDialog();break
 case 'localOnly':bindRoom();if($('#autoAI')&&!$('#autoAI').checked)db.autoAnalyze=false;close();save();break
 case 'planOnly':bindRoom();db.autoAnalyze=!!$('#autoAI')?.checked;close();startPlan(p);break
 case 'autoToggle':if(!db.autoAnalyze){modal('导入新剧本后，自动整理资产清单','<p>开启后，每次导入或粘贴新剧本，工作台都会把剧本文字交给你选的 AI 整理资产清单，不会自动生成图片。会用一次账号额度。可随时在「资产清单」的「本项目任务」里关闭。</p>',btn('queue','取消','soft')+btn('autoYes','开启','solid'));break}
 db.autoAnalyze=false;save();taskCenter();break
 case 'autoYes':db.autoAnalyze=true;save();taskCenter();break
 case 'queue':taskCenter();break
 case 'jobProgress':jobProgressDialog(v);break
 case 'dismissSearch':{
  const j=p.work.find(r=>r.id===v)
  if(j?.searchRequested&&(j.state==='failed'||j.waitingAtExit)){j.dismissed=true;syncAssetProgress();save()}
  break}
 case 'searchResults':await run('goto:'+v);if(a?.id===v)openFiltered('参考');break
 case 'drafts':queue();break
 case 'addToJob':return addToJob(v)
 case 'cancelRoomImage':case 'pauseJob':return pauseJob(v)
 case 'retryJob':{
  const j=p.work.find(r=>r.id===v);if(!j)return
  if(pausingJobs.has(v))return toast('正在暂停，请稍候')
  if(busy(lastWork(p,j.asset)))return toast('已有同类任务在运行')
  if(j.kind==='generate')return imageStatus(j.id)
  if(j.kind==='discussion'){
   if(busy(j))return
   delete j.pauseRequested;j.state='queued';j.detail='等待处理';refreshFlow(p);pump();break
  }
  if(j.kind==='prompt'){
   await run('goto:'+j.asset)
   if(a?.id===j.asset)promptDialog(null,j.request.roomBrief||'')
   return
  }
  if(j.kind==='profile'||j.kind==='wardrobe'){
   const x=p.assets.find(o=>o.id===j.asset);if(!x)return toast('找不到原人物')
   Object.assign(enqueue(p,x),{kind:j.kind,faceOnly:j.faceOnly,name:j.name,note:j.note,whole:j.whole})
   p.work=p.work.filter(r=>r!==j);refreshFlow(p,false,x);pump();break
  }
  if(j.asset){
   const x=p.assets.find(x=>x.id===j.asset)
   if(!x)return toast('找不到原资产')
   if(x.type===1){
    if(busy(lastWork(p,x.id)))return taskCenter()
    if(!sceneImage(x)){
     await run('goto:'+x.id)
     if(!sceneImage(a))return toast('请先选择场景图片预设')
     return startReferenceSearch()
    }
    j.channel=assetChannel(x)
   }
   if(secondaryFace(x)&&x.faceRoute!=='pinterest'){close();p.tab=0;bridge('tab','0');selectAsset(x.id);return chooseFaceRoute()}
   let next=j
   if(hasThreadConflict(j)||j.waitingAtExit){
    delete j.waitingAtExit;delete j.phase;delete j.dismissed;delete j.pauseRequested
    j.state='queued';j.detail='等待重新接入原对话'
   }else{
    next=enqueue(p,x,{search:true})
   }
   if($('[data-progress-job]')?.dataset.progressJob===j.id)jobProgressDialog(next.id)
   if(x===a&&!viewer)openFiltered('参考')
   refreshFlow(p,false,x);pump()
  }
  else {p.work=p.work.filter(r=>r!==j);startPlan(p)}
  break}
 case 'tierMenu':pop(el,['主要','次要'].map(t=>btn('changeTier:'+t,t+'人物'+(t===a.tier?ico('check'):''))).join(''));break
 case 'changeTier':{
  const list=p.assets.filter(x=>x.type===0&&(x===a||a.group&&a.group===x.group))
  for(const x of list){
   setAssetTier(x,v);x.edited=true
  }
  collapsed['tier/'+v]=false;render();save();toast('已将'+(a.group||a.name)+'设为'+v+'人物');break}
 case 'findPics':if(!askProfile('find'))searchDialog();break
 case 'searchGo':return startReferenceSearch()
 case 'showShort':openFiltered('参考');break
 case 'showApproved':openFiltered('已定稿');break
 case 'viewCandidates':openFiltered('候选');break
 case 'archive':if(viewer)close();archive(m);keepPosition();break
 case 'sourceInfo':slotSource(m);break
 case 'copyPage':await bridge('copy',m.origin);toast('已复制来源链接');break
 case 'takeOutput':await pick('candidate',v);break
 case 'backCast':openDesk();break
 case 'confirmShape':{
  const ctx=$('#shapeContext')?.dataset
  if(!ctx||ctx.owner!==a?.id||ctx.project!==p.id)return
  const h=$('#shapeHeight').valueAsNumber,r=$('#shapeRatio').valueAsNumber
  if(!Number.isFinite(h)||h<=0||!Number.isFinite(r)||r<=0)return toast('请填写有效的赤脚身高和头身比')
  if(ctx.layout==='人物四宫格'&&r>8)return toast('四宫格白模最高支持8头身，请调整比例')
  const shape={height:h+'厘米',ratio:r+'头身'},preference=$('#shapePref').value.trim()
  if(ctx.frame&&!presetRatio(ctx.layout))shape.frame=ctx.frame
  let outfit
  if(ctx.layout==='人物四宫格'){
   shape.figureGroup=$('#figureGroup').value
   outfit=$('#shapeContext').readOutfit()
   if(!outfit)return
  }
  const mine=ctx.look?a.looks?.find(l=>l.id===ctx.look):null,ofState=isState(mine) // 状态的四宫格：照状态图的脸，衣服和平时一样
  if(ctx.look!==undefined&&!ofState&&!outfit.note&&!outfit.images.length)return toast('写一句换成什么衣服，或加一张服装图')
  if(ctx.portrait){
   const portrait=ofState?lookFace(a,mine):portraitFinal(a)
   if(portrait?.id!==ctx.portrait||!expansionPresets().includes(ctx.layout))return toast('已定稿的正面肖像已变更，请重新选择')
   if(shape.figureGroup&&ctx.overrideGroup)a.figureGroupOverride=ctx.overrideGroup
   const request=collectRequest({...a,layout:ctx.layout,extensionFrom:portrait.id,extensionFace:portrait,sheetOutfit:{...outfit,portrait:portrait.id},notes:''},shape)
   request.shapePreference=preference
   request.fromExpansionMenu=true
   if(ctx.look!==undefined)dressLook(request,ctx.look,outfit)
   await submitImageRequest(p,a,request,true)
   break
  }
  if(ctx.layout!==a.layout)return
  if(shape.figureGroup&&ctx.overrideGroup)a.figureGroupOverride=ctx.overrideGroup
  if(outfit)a.sheetOutfit=outfit
  a.shapePreference=preference;a.fields['身高']=shape.height;a.fields['头身比']=shape.ratio;a.edited=true
  save();inspect(true);close();promptDialog(shape,ctx.roomBrief||'');break
 }
 default:return designAction(k,v)
 }
}
