'use strict'
const channelNames=['人物设计','场景设计','场景调色','道具资产','分镜设计','视频提示词']
const channelHints=['人物设定、参考脸和图片','找参考图和生成图片','光线、色彩与跨镜连续性','造型、材质、使用状态和图片','清单整理、镜头拆解与调度','逐镜动作、运镜和提示词']
const roomGroup=pr=>pr.roomGroup||pr.id
const roomContext=pr=>({project:roomGroup(pr),projectName:pr.name,documentId:pr.id})
// A sleeping task keeps its place in this room, but gives the execution slot
// back to unrelated work. No native process is left running between attempts.
const roomWaiters=new Map()
function waitForRoom(j,delay){
 return new Promise(resolve=>{
  const managed=j.kind!=='generate'
  const waiter={managed,ready:false,wake(){
   if(roomWaiters.get(j.id)!==waiter)return
   clearTimeout(timer);roomWaiters.delete(j.id)
   if(managed)capacity++
   resolve()
  }}
  const timer=setTimeout(()=>{
   waiter.ready=true
   if(managed)pump()
   else waiter.wake()
  },delay)
  roomWaiters.set(j.id,waiter)
  if(managed){capacity--;pump()}
 })
}
// 任务列表里写清楚是谁的，几个人物一起做时才分得开
const TASK_NAME={profile:'人物设定',face:'长相',wardrobe:'穿搭',prompt:'写提示词',search:'网上找图',discussion:'讨论',match:'匹配参考图'}
async function sendCodexTask(pr,j,step,input,asset=null){
 const context={...roomContext(pr),id:j.id,step,channel:j.channel||'',assetId:asset?.id||'',pinterestOnly:!!j.pinterestOnly,title:asset&&TASK_NAME[step]?asset.name+' · '+TASK_NAME[step]:''}
 const phase=j.phase,detail=j.detail
 let waitingSince=0
 delete j.temporaryRoom
 await bridge('save',JSON.stringify(db))
 for(let attempt=0;;attempt++){
  if(j.state!=='running')throw Error('已暂停')
  if(!db.projects.includes(pr)||!pr.work.includes(j)||roomGroup(pr)!==context.project||asset&&!pr.assets.includes(asset))throw Error('任务所属的剧本或资产已变更，已停止。')
  if(attempt&&j.kind==='generate')await bridge('save',JSON.stringify(db))
  if(j.state!=='running')throw Error('已暂停')
  const reply=await bridge('codexTask',input,context)
  if(reply?.interrupted&&j.state==='running'){
   j.interrupted=true
   if(step!=='imageGenerate'&&step!=='imageFetch'){
    j.state='paused';j.phase='已暂停';j.detail=reply.detail
    if(!j.asset)pr.analysisLabel='已暂停整理'
    throw Error(j.detail)
   }
  }
  if(reply?.waitingForRoom!==true)return reply
  if(j.state!=='running')throw Error('已暂停')
  const now=Date.now(),channel=j.channel||'人物设计'
  if(!waitingSince)waitingSince=now
  const reason='另一项工作台任务正在使用「'+channel+'」'
  const remaining=90000-(now-waitingSince)
  if(remaining<=0||attempt>=10){
   if(step==='imageGenerate')return {status:'notStarted',detail:reason+'，这次没有提交，没有生成图片，已保留本次要求和参考。'}
   throw Error(reason+'，已停止等待。本次未发送，可稍后重试。')
  }
  j.phase='排队中';j.detail=reason+'，最多等待90秒，可暂停'
  appendTaskProgress(pr,j,'工作台',j.detail)
  refreshFlow(pr,false,asset)
  if(pr===p&&$('[data-image-job]')?.dataset.imageJob===j.id)imageStatus(j.id)
  await waitForRoom(j,Math.min(remaining,12000,1000*2**attempt))
  if(j.state!=='running')throw Error('已暂停')
  j.phase=phase;j.detail=detail
 }
}
function syncRoomFiles(pr){
 bridge('syncRoom','',roomContext(pr)).catch(e=>toast(e.message))
}
const assetChannel=x=>channelNames[[0,1,3,5][x.type]]
const channelFor=j=>j.kind==='generate'?'':j.channel||(j.asset?'人物设计':'分镜设计')
const threadJobs=(pr,channel)=>db.projects.filter(o=>roomGroup(o)===roomGroup(pr)).flatMap(o=>o.work.filter(j=>(j.kind==='generate'?(j.channel||'人物设计'):channelFor(j))===channel).map(j=>({o,j}))).sort((l,r)=>l.j.date-r.j.date)
const roomLocks=new Set()
const roomKey=(pr,j)=>roomGroup(pr)+'/'+channelFor(j)
const scriptProjects=pr=>[...new Map(db.projects.filter(o=>o.id!==pr.id).map(o=>[roomGroup(o),o])).values()]
function bindRoom(){
 const id=$('#roomLink')?.value
 if(id&&scriptProjects(p).some(o=>roomGroup(o)===id))p.roomGroup=id
 bridge('rooms','',roomContext(p)).catch(e=>toast(e.message))
 save()
}
function roomDialog(idx=[0,1,3,5][p.tab]||0){
 if(!channelNames[idx])idx=0
 const tabs=channelNames.map((name,i)=>btn('room:'+i,esc(name)+(i===idx?ico('check'):''),i===idx?'soft':'dim')).join('')
 modal('剧本对话 · '+p.name,`<section id="roomPanel" data-index="${idx}"><nav>${tabs}</nav><div class="roomMain">
 <div class="row"><strong>${channelNames[idx]}</strong><small id="roomInfo" class="sub"></small></div>
 <p class="sub">${channelHints[idx]} · 对话过大时在本剧本项目内自动接续，保留旧对话。</p>
 <div class="scroll copyable" id="roomLog"></div>
 <textarea id="roomLine" rows="3" placeholder="写下当前对象和要做的一步…">${esc(p.roomDrafts?.[idx]||'')}</textarea>
 ${canBanana(a)&&channelNames[idx]===assetChannel(a)?`<div class="row roomImage"><span class="grow sub truncate">${esc(a.name)} · ${esc(presetName(a.layout,a.type))} · ${taskMedia(a).length}张参考</span>${btn('roomImage:'+a.id,ico('spark')+'按这条要求生成图片','soft tiny','先看提示词，确认后生成')}</div>`:''}
 <label class="checkLine"><input id="roomScript"  type="checkbox" ${scriptOf(p)?'checked':'disabled'}>使用当前剧本作为参考 · 发送会用一点账号额度</label></div></section>`,
 btn('taskRules','任务规则','tiny dim')+btn('queue','本项目任务','tiny dim')+'<span class="grow"></span>'+btn('roomSend',canBanana(a)&&channelNames[idx]===assetChannel(a)?'仅发送文字':'发送给 AI','solid'),true)
 $('#roomLine').oninput=e=>{(p.roomDrafts??={})[idx]=e.target.value;save()}
 refreshRooms(p,true)
}
function refreshRooms(pr,bottom=false){
 const panel=$('#roomPanel')
 if(!panel||p!==pr)return
 const idx=+panel.dataset.index,channel=channelNames[idx],log=$('#roomLog')
 const entries=threadJobs(pr,channel),follow=bottom||log.scrollHeight-log.clientHeight-log.scrollTop<25
 const rows=entries.map(({o,j})=>{
  const title=j.kind==='discussion'?j.question:j.kind==='generate'?j.name+' · '+jobProvider(j).name+(j.request?.roomBrief?'\n'+j.request.roomBrief:''):j.name+(isImageWork(j)&&j.kind!=='generate'?(j.channel==='场景设计'?' · 网上找图':' · 找参考脸'):'')
  const reply=j.answer||(busy(j)?progressText(j):jobDetail(j))
  const adopt=o===pr&&j.kind==='discussion'&&j.state==='done'&&j.answer
   ?btn('adoptDiscussion:'+j.id,j.approvedForProject?'已采用 · 取消':'采用到项目资料',j.approvedForProject?'tiny tint':'tiny soft'):''
  return `<article><small class="sub">${esc([o.name,o.version].filter(Boolean).join(' · '))} · ${new Date(j.date).toLocaleString('zh-CN')}${j.withScript?' · 参考当前剧本':''}${j.temporaryRoom?' · 仅工作台':''}</small><strong>${esc(title)}</strong><div data-room-job="${esc(j.id)}">${esc(reply)}</div>${o===pr?pauseJobButton(j):''}${adopt}</article>`
 }).join('')
 log.innerHTML=rows||'<p class="sub">首次发送或运行对应任务时建立对话。默认只发送本次提问，会用一点账号额度。记录保存在本机。</p>'
 if(follow)log.scrollTop=log.scrollHeight
 bridge('rooms','',roomContext(pr)).then(ids=>{
  if(panel!==$('#roomPanel'))return
  const info=$('#roomInfo')
  info.textContent=ids[channel]?'已绑定原对话 · '+entries.length+'条工作台记录':'首次使用时建立'
  info.title=ids[channel]||''
 }).catch(e=>toast(e.message))
}
function roomImage(id){
 if(!canBanana(a)||channelNames[+$('#roomPanel')?.dataset.index]!==assetChannel(a)||a.id!==id)return toast('请重新选择当前资产')
 const pending=blockingImage(a)
 if(pending)return imageStatus(pending.id)
 const brief=$('#roomLine').value.trim()
 if(a.layout==='人物四宫格'&&!sheetReady(a))return toast('请先在人物页选定用于四宫格的正面肖像')
 promptDialog(null,brief)
}
function roomSend(){
 const question=$('#roomLine')?.value.trim()
 if(!question)return toast('请先填写问题')
 const idx=+$('#roomPanel').dataset.index,channel=channelNames[idx]
 const job=enqueue(p,null)
 Object.assign(job,{channel,kind:'discussion',asset:'room/'+idx,name:channel,question,withScript:$('#roomScript').checked})
 if(p.roomDrafts)delete p.roomDrafts[idx]
 $('#roomLine').value=''
 refreshFlow(p);refreshRooms(p,true);pump()
}
async function discuss(pr,j){
 j.state='running';j.phase='回复中';j.detail='正在等待 AI 回复'
 refreshFlow(pr)
 try{
  const value=JSON.stringify({问题:j.question,剧本:j.withScript?scriptOf(pr):undefined})
  const result=await sendCodexTask(pr,j,'discussion',value)
  if(!busy(j))return
  const answer=typeof result==='string'?result.trim():''
  if(!answer?.trim())throw Error('没有收到有效回复')
  j.answer=answer;j.state='done';j.detail='已回复 · 查看剧本对话'
 }catch(e){if(busy(j)){j.state='failed';j.detail=e.message||String(e)}}
 finally{appendTaskProgress(pr,j,'工作台',j.detail);refreshFlow(pr)}
}
async function adoptDiscussion(id){
 const pr=p,j=pr.work.find(item=>item.id===id&&item.kind==='discussion'&&item.state==='done'&&item.answer)
 if(!j)return
 j.approvedForProject=!j.approvedForProject
 await bridge('save',JSON.stringify(db))
 syncRoomFiles(pr)
 if(pr===p)refreshRooms(pr)
}
