'use strict'
// 段落：剧本切成几段，每一段有自己的资产、提示词和视频。提示词页写它，视频页用它。
const P=WriterPlan
let plan={parts:[],source:''},profile=null,ctx=null,active=0,scriptNews=null,noScript=false,auto=null,writeTimer
const part=()=>plan.parts[active]
const num=n=>String(n).padStart(2,'0')
const planKey=pid=>'writerScriptV2:'+pid
const persist=()=>{if(ctx)try{if(part())plan.focusId=part().id;window.zimuUndo?.save();localStorage.setItem(planKey(ctx.project),JSON.stringify(plan))}catch{toast('刚才的修改没有存上，请先复制提示词。',true)}}
// 回执可能比项目切换晚到。只更新发起项目的最新记录，不用旧快照覆盖另一窗口的修改。
function saveReceipt(project,apply){
 if(state.project===project&&ctx?.project===project){
  if(!apply(plan))return false
  persist();return true
 }
 const key=planKey(project),other=JSON.parse(localStorage.getItem(key)||'null')
 if(other?.parts&&apply(other))localStorage.setItem(key,JSON.stringify(other))
 return false
}
function leavePlan(){persist();window.zimuUndo?.reset();clearTimeout(writeTimer);auto=null;batch=[];filmAsk=null;intake=null;selectionBox=null;review=null;inlineBank=null;state.readiness=[];ctx=null;profile=null;plan={parts:[],source:''};active=0;scriptNews=null;noScript=false;boards=[];lastRemoved=null;scriptUndo=null;window.rightMenu.shut()}
const rpc=(op,body={})=>{if(!ctx||ctx.epoch!==state.epoch)throw Error('项目刚切换，请再点一次。');return api('/api/writer/'+op,{...ctx,...body})}

// 提示词按哪家的写法：其他在线画布的型号，对到同一家的那一套
const writeAs=()=>libtv()||!online()?{provider:chan.provider,libtvModel:chan.model}:{provider:'libtv',libtvModel:state.boot?.writeFor?.find(w=>kin(w[1])===kin(chan.model))?.[1]||USUAL.model}
// ---- 打开：剧本从第一步自动带过来 ----
async function openProfile(){
 const epoch=state.epoch,next={project:state.project,...writeAs()},d=await api('/api/writer/open',next)
 if(epoch!==state.epoch)return null
 profile=d.profile;ctx={...next,key:profile.key,epoch};return d
}
let boards=[]
async function openPlan(){
 if(!state.project)return
 persist();const d=await openProfile();if(!d)return
 let saved=null;try{saved=JSON.parse(localStorage.getItem(planKey(state.project)))}catch{}
 const kept=part()?.id;plan=saved?.parts?saved:{parts:[],source:''}
 const from=d.scripts.find(s=>!s.local&&(s.text.trim()||s.shots.trim()))||d.scripts.find(s=>s.text.trim()),text=from?P.normalize(from.text.trim()?from.text:from.shots):''
 noScript=!text;scriptNews=null;boards=d.boards||[]
 if(text&&plan.hand===undefined&&plan.parts.length)plan.hand=plan.script===text&&plan.parts.map(p=>same(p.text)).join('|')!==P.partition(text).parts.map(same).join('|') // 以前拆过、合过段的，也算自己切的，别再自动重分
 if(text){
  if(plan.upstream===undefined&&plan.script===text)plan.upstream=text
  if((!plan.parts.length&&!plan.hand)||(!plan.hand&&plan.parts.length&&plan.parts.every(p=>!p.manual&&!p.draft?.prompt&&!p.done&&!p.scene&&!p.job)))divide(text,from.id||'')
  else if((plan.upstream??plan.script)!==text){
   if(!plan.script){const all=fullText();if(text.split('\n').every(l=>all.includes(l.trim())))plan.script=text} // 旧存档没记原文：每一行都还在，就是没改过
   if((plan.upstream??plan.script)!==text)scriptNews={text,source:from.id||''}
  }
 }
 for(const p of plan.parts)if(p.done===undefined)p.done=!!(p.draft?.prompt&&(p.job||p.last)) // 旧存档里已经拿去生成过的，就算定稿
 active=Math.max(0,plan.parts.findIndex(p=>p.id===(kept||plan.focusId)))
 for(const p of plan.parts)if(written(p)&&!p.draft.model){const j=d.history.find(j=>j.heads?.includes(p.draft.prompt.slice(0,60)));if(j){p.draft.model=j.model;p.draft.skill=j.skill}} // 以前写的，从写稿记录里补上适用模型
 const run=d.history.find(j=>j.state==='running'),epoch=state.epoch,opened=plan
 if(run){
  const running=await rpc('job',{id:run.id})
  if(epoch!==state.epoch||opened!==plan)return
  plan.pending={id:run.id,parts:running.parts.map(p=>p.id)}
 }else if(plan.pending&&!d.history.some(j=>j.id===plan.pending.id))plan.pending=null
 // 原文来自外部剧本时保留原文。已采用的预览只修正段界，不重建段落和定稿。
 if(!plan.titlesAligned){
  const fromParts=plan.script===fullText()
  if(P.repairTitles(plan.parts,p=>held(p)||p.done||written(p)||p.scene)&&fromParts)plan.script=fullText()
  // 进行中的段落等下次打开再处理；之后尊重手动调整的段界。
  if(!plan.parts.some(held))plan.titlesAligned=true
 }
 follow();window.zimuUndo?.start();persist();watchWriting()
}
const fullText=()=>[plan.intro,...plan.parts.map(p=>p.text)].filter(Boolean).join('\n\n')
const newPart=text=>({id:crypto.randomUUID(),text,revision:0,items:P.match(text,records(),plan.source),manual:false,direction:'',draft:null,done:false})
// 重新分段：没改过的段落，提示词和视频都原样保留；改过的段落从头写，原来的提示词留在「用原来的提示词」里。
const same=t=>t.replace(/\s+/g,'')
const named=u=>{const t=u.text.split('\n')[0].split('｜').at(-1).replace(/\*\*/g,'').replace(/^#+\s*/,'').trim();return /^(?:镜头?\s*\d+\w?)?[\s　]*[\d:：.—–\-（）()\s]*秒?[）)]?$/.test(t)?'':t} // 标题只写了秒数的，不算有名字
const brief=u=>(u.text.match(/\*\*人物与动作\*\*[\s　]*([^\n]+)/)?.[1]||u.text.split('\n').slice(1).find(l=>l.trim()&&!/^(?:\*\*机位|镜头用途|镜内|出场人物)/.test(l.trim()))||'').replace(/^\*\*[^*]+\*\*[\s　]*/,'').replace(/\*\*/g,'')
// 每个镜头的记号：用镜头自己的名字认，镜号变了也认得；重名的按先后分开
function marks(list){const n=Object.create(null);return list.map(u=>{const k=same(named(u)||brief(u)||u.text).slice(0,60);n[k]=(n[k]||0)+1;return k+'#'+n[k]})}
function arrange(texts){
 const was=plan.parts,shelf=plan.shelf||[],archived=new Map(),owner=new Map(),used=new Set()
 const split=list=>{
  const groups=list.map(t=>P.units(t)),all=marks(groups.flat())
  let at=0;return groups.map(g=>all.slice(at,at+=g.length))
 }
 for(const p of shelf){
  const key=same(p.text)
  if(!archived.has(key))archived.set(key,[])
  archived.get(key).push(p)
 }
 split(was.map(p=>p.text)).forEach((keys,i)=>keys.forEach(k=>owner.set(k,was[i])))
 const mine=split(texts)
 plan.parts=texts.map((t,i)=>{
  // 同一段台词可以出现多次。先按镜头在原稿中的位置，再按合并前的段落编号找回各自的图。
  const sources=[...new Set(mine[i].map(k=>owner.get(k)).filter(Boolean))]
  const key=same(t),candidates=archived.get(key)||[]
  const direct=sources.find(p=>!used.has(p)&&same(p.text)===key)
  const history=sources.length===1?sources[0].mergedIds:null
  const restored=history?.map(id=>candidates.find(p=>p.id===id&&!used.has(p))).find(Boolean)
  const kept=direct||restored||candidates.find(p=>!used.has(p)&&(written(p)||sceneOf(p)||!sources.length))
  if(kept){used.add(kept);return kept}
  const p=newPart(t),from=sources[0]
  if(!from)return p
  if(sources.length===1){
   for(const field of ['location','placeTitle','sceneTextEnabled','textScene','peopleOnly','manual','intake','savedScenes','shotBoards'])
    if(field in from)p[field]=structuredClone(from[field])
   if(from.manual||from.intake)p.items=structuredClone(from.items)
  }else{
   const unique=(field,key)=>structuredClone([...new Map(sources.flatMap(x=>x[field]||[]).map(t=>[t[key],t])).values()])
   const combined=(field,sep)=>[...new Set(sources.map(x=>x[field]).filter(Boolean))].join(sep)
   p.mergedIds=[...new Set(sources.flatMap(x=>[x.id,...(x.mergedIds||[])]))].slice(0,30)
   p.items=unique('items','id')
   p.savedScenes=unique('savedScenes','id').filter(x=>!p.items.some(t=>x.id===t.id))
   p.shotBoards=unique('shotBoards','key')
   p.location=combined('location','\n');p.placeTitle=combined('placeTitle','、')
   p.textScene=!p.items.some(t=>t.group==='scene')
   p.peopleOnly=sources.every(x=>x.peopleOnly)
   // 合并时不把手动关闭的描述意外带进新提示词。
   if(sources.some(x=>x.sceneTextEnabled===false))p.sceneTextEnabled=false
   else if(sources.some(x=>x.sceneTextEnabled===true))p.sceneTextEnabled=true
   p.manual=true;p.intake=from.intake||'manual'
  }
  p.direction=[...new Set(sources.map(x=>x.direction).filter(Boolean))].join('\n')
  p.past=[...(written(from)?[{...from.draft,time:Date.now()}]:[]),...(from.past||[])].slice(0,5).map(d=>({...d,duration:fit(scriptSeconds(t)||5,usual())}))
  return p
 })
 plan.shelf=[...was,...(plan.shelf||[])].filter(p=>!used.has(p)&&(p.manual||p.intake||p.shotBoards?.length||written(p)||p.past?.length||sceneOf(p))).slice(0,30) // 切回原来的样子，提示词和视频就跟着回来
 active=Math.min(active,Math.max(0,texts.length-1))
}
// 剧本改了，动手切过的位置照旧；新加的镜头跟着前一段，新的一场自己成一段
function keepCuts(text){
 const list=P.partition(text).parts.flatMap(P.units),keys=marks(list),have=new Set(keys),known=marks(plan.parts.flatMap(p=>P.units(p.text))),start=new Set(),all=new Set(known);let at=0
 for(const p of plan.parts){const n=P.units(p.text).length,first=known.slice(at,at+n).find(k=>have.has(k));at+=n;if(first)start.add(first)}
 const out=[];let head='';list.forEach((u,i)=>{if(!i||start.has(keys[i])||!all.has(keys[i])&&u.head&&u.head!==head)out.push([]);head=u.head||head;out.at(-1).push(u)})
 return out.map(P.compose)
}
function divide(text,source){
 const auto=P.partition(text),texts=plan.hand&&plan.parts.length?keepCuts(text):auto.parts
 plan.source=source;plan.upstream=text;plan.intro=auto.intro;plan.script=text;arrange(texts)
}
async function updateScript(){
 if(!scriptNews)return
 const start=scriptNews,stamp=ownerStamp()
 if(plan.parts.some(removalBusy))return toast('请等待当前任务完成，再同步剧本。')
 if(plan.hand&&!await confirmSheet('按剧本页更新视频工作稿？','将按新剧本重新对应镜头。手动编辑过的本段文字可能被替换，未改过的段落和历史视频保留。','更新视频工作稿'))return
 if(start!==scriptNews||!inHere(stamp)||plan.parts.some(removalBusy))return
 window.zimuUndo?.force();const was=plan.parts.length;divide(scriptNews.text,scriptNews.source);scriptNews=null;follow();persist();paint();toast('已按新剧本更新，没改动的段落都保留着。'+(plan.hand?'你切的位置也没变。':'')+(was!==plan.parts.length?'现在共 '+plan.parts.length+' 段。':''))}

// ---- 手动切分：整份剧本按镜头排开，点两镜之间就切开，点两段之间就合上；秒数自己跟着算 ----
let cutting=null
const held=p=>pending(p)||busy(p)

// 直接按段落对象操作。相同文案可能有多段，不能按文本重新匹配或按当前选中项删除。
let lastRemoved=null
const removalBusy=p=>held(p)||auto?.ids.includes(p.id)||submittingParts.has(p)
async function savePartList(message){
 const epoch=state.epoch
 plan.hand=true
 plan.script=fullText()
 paint()
 await flushStudio()
 if(epoch===state.epoch)toast(message)
}
function removePart(p){
 const index=plan.parts.indexOf(p),current=part()
 if(index<0||!ctx||ctx.epoch!==state.epoch)throw Error('段落已变化，请重新选择。')
 if(removalBusy(p))throw Error('这段正在写提示词或生成视频，请等任务结束后再删除。')
 window.zimuUndo.force();lastRemoved={item:p,index,next:plan.parts[index+1]?.id}
 plan.parts.splice(index,1)
 active=current===p?Math.max(0,Math.min(index,plan.parts.length-1)):plan.parts.indexOf(current)
 if(!plan.parts.length)tab='make'
 close()
 plan.hand=true;plan.script=fullText();window.zimuUndo.save(true)
 if(window.zimuUndo.top)window.zimuUndo.top.token=lastRemoved
 return savePartList('已删除第'+(index+1)+'段，可在「更多操作」里撤销。')
}
function undoRemovePart(){
 if(!ctx||ctx.epoch!==state.epoch||!lastRemoved)return
 const {item,index,next}=lastRemoved
 if(plan.parts.some(p=>p.id===item.id))return toast('这段已经在列表中。')
 const before=plan.parts.findIndex(p=>p.id===next)
 active=before<0?Math.min(index,plan.parts.length):before
 plan.parts.splice(active,0,item)
 window.zimuUndo.remove(lastRemoved)
 plan.script=fullText();plan.hand=true;window.zimuUndo.start()
 lastRemoved=null
 tab='make'
 return savePartList('已恢复第'+(active+1)+'段。')
}
const longest=()=>{const s=usual();return s.seconds?.length?Math.max(...s.seconds):s.max}
function openCut(){
 if(!plan.parts.length)return
 const list=[],cuts=new Set(),lock=new Set();let here=0
 plan.parts.forEach((p,i)=>{const own=P.units(p.text);cuts.add(list.length);if(i===active)here=list.length;if(held(p))for(let n=0;n<=own.length;n++)lock.add(list.length+n);list.push(...own)})
 smart='';cutting={list,cuts,lock,first:[...cuts].join()};modal('调整分段 · 整份剧本','<div id="cutTip"></div><div id="cutList"></div>','<div class="grow sub" id="cutSum"></div>'+btn('cutAuto','本地重新分段','dim','在本机重新划分整份剧本，应用后生效')+btn('cutSmart',ico('spark')+'AI重新分段','soft','让AI重新划分整份剧本，应用后生效')+btn('close','取消','soft')+btn('cutDone','按这样切分','solid'),'cutter')
 paintCut();$('cutList').querySelector('[data-unit="'+here+'"]')?.scrollIntoView({block:'center'})
}
const cutGroups=()=>{const at=[...cutting.cuts].sort((a,b)=>a-b);return at.map((from,n)=>({from,to:at[n+1]??cutting.list.length}))}
function paintCut(){
 const {list,lock}=cutting,groups=cutGroups(),keep=new Map(plan.parts.map(p=>[same(p.text),p])),max=longest(),texts=groups.map(g=>P.compose(list.slice(g.from,g.to)))
 const row=(u,i)=>{const top=u.text.split('\n')[0].replace(/^#+\s*/,''),no=top.match(/^(?:镜头?|分镜头?)\s*(\d+\w?)/)?.[1],s=scriptSeconds(u.text);return `<div class="cutShot" data-unit="${i}"><b>${esc(no||String(i+1))}</b><span class="grow"><span class="truncate">${esc(no?named(u)||brief(u):top.replace(/\*\*/g,''))}</span>${no&&named(u)?`<small class="truncate">${esc(brief(u))}</small>`:''}</span>${s?`<small>${s} 秒</small>`:''}</div>`}
 put($('cutList'),groups.map((g,n)=>{
  const s=scriptSeconds(texts[n]),was=keep.get(same(texts[n])),still=lock.has(g.from)&&lock.has(g.to)&&was&&held(was),state=still?['work',pending(was)?'正在写，先不能动':'视频正在生成，先不能动']:was?written(was)?['done','提示词保留']:['idle','']:['ready','要重新写提示词']
  const over=s>max?`<span class="st warn">${g.to-g.from>1?'超过一条视频最长 '+max+' 秒，建议再切一刀':'这一镜超过 '+max+' 秒，会按 '+max+' 秒生成'}</span>`:''
  return (n?`<button type="button" class="cutJoin" data-act="cutAt:${g.from}" ${lock.has(g.from)?'disabled':''}>${ico('merge')}合并上下两段</button>`:'')+`<section class="cutPart"><header><b>第 ${n+1} 段</b><span class="sub">${g.to-g.from>1||/^\s*#*\s*镜/.test(list[g.from].text)?g.to-g.from+' 个镜头':''}${s?' · '+Math.max(s,fit(s,usual()))+' 秒':''}</span>${over}<span class="grow sub truncate" title="${esc(whyOf(g))}">${esc(whyOf(g))}</span><small class="st ${state[0]}">${list.length&&(plan.parts.some(written)||still)?state[1]:''}</small></header>${list.slice(g.from,g.to).map((u,k)=>(k?`<button type="button" class="cutGap" data-act="cutAt:${g.from+k}" aria-label="在这里切开" ${lock.has(g.from+k)?'disabled':''}><span>${ico('scissors')}在这里切开</span></button>`:'')+row(u,g.from+k)).join('')}</section>`}).join(''))
 const lost=plan.parts.some(written)?texts.filter(t=>!plan.parts.some(p=>written(p)&&same(p.text)===same(t))).length:0,changed=[...cutting.cuts].sort((a,b)=>a-b).join()!==cutting.first
 put($('cutSum'),`共 ${groups.length} 段${lost?'　·　'+lost+' 段要写提示词，原来写过的会留着':'　·　点镜头中间切开'}`)
 $('box').querySelector('[data-act=cutDone]').disabled=!changed||smart==='work'
 $('box').querySelector('[data-act=cutSmart]').disabled=!!smart;$('cutList').inert=smart==='work'
 put($('cutTip'),smart==='ask'?`<div class="cutTip"><span class="grow">AI会查看整份剧本的${list.length}个镜头，把剧情连着的放在一段，每段不超过 ${max} 秒。用 1 次文字额度，约半分钟。分好先给你看，点「按这样切分」才生效。</span>${btn('cutNo','先不用','soft')}${btn('cutGo','开始','solid')}</div>`:smart==='work'?'<div class="cutTip"><i class="spin"></i><span>AI 正在看剧本分段，约半分钟</span></div>':cutting.said?`<div class="cutTip"><span class="grow">${esc(cutting.said)}</span></div>`:'')
}
// AI 智能切分：结果先摆在窗口里，和自己切的一样可以再改，点「按这样切分」才生效
let smart=''
const whyOf=g=>cutting.why?.find(w=>w.from===g.from&&w.to===g.to)?.why||''
function cutSmart(){if(!cutting||!$('cutList'))openCut();if(!cutting)return;if(cutting.list.length<2)return toast('只有一个镜头，不用切分。');smart='ask';paintCut();$('cutTip').scrollIntoView({block:'nearest'})}
function cutNo(){smart='';paintCut()}
async function cutGo(){
 const mine=cutting,s=usual();smart='work';paintCut()
 try{
  const r=await rpc('split',{units:mine.list.map(u=>({scene:u.head,text:u.text,seconds:scriptSeconds(u.text)||0})),max:longest(),min:s.seconds?.length?Math.min(...s.seconds):s.min})
  if(cutting!==mine||!$('cutList'))return
  const next=new Set(r.parts.map(p=>p.at));for(const i of mine.lock)mine.cuts.has(i)?next.add(i):next.delete(i) // 正在写、正在生成的段不动
  next.add(0);mine.cuts=next;const same=[...next].sort((a,b)=>a-b).join()===mine.first;mine.why=r.parts.map((p,n)=>({from:p.at,to:r.parts[n+1]?.at??mine.list.length,why:p.why}));mine.said=r.writer+(same?' 看过了：现在的分法就很合适，不用改。':' 分成了 '+next.size+' 段，每段后面写着理由。不合适的地方可以接着自己切、自己合。')
 }catch(e){if(cutting===mine)toast(e.message,true)}
 finally{smart='';if(cutting===mine&&$('cutList'))paintCut()}
}
function cutAt(v){const i=+v,c=cutting?.cuts;if(!c||!i||cutting.lock.has(i))return;c.has(i)?c.delete(i):c.add(i);paintCut()}
function autoCuts(){let at=0;const out=[];for(const t of P.partition(plan.parts.length?plan.script||fullText():'').parts){out.push(at);at+=P.units(t).length}return at===cutting.list.length?out:null}
function cutAuto(){
 const auto=autoCuts();if(!auto)return toast('剧本有新改动，先关掉这里，点「按新剧本更新」。',true)
 const next=new Set(auto);for(const i of cutting.lock)cutting.cuts.has(i)?next.add(i):next.delete(i) // 正在写、正在生成的段不动
 cutting.cuts=next;paintCut()
}
function cutDone(){
 for(const p of plan.parts)if(held(p)){let at=0;for(const o of plan.parts){if(o===p)break;at+=P.units(o.text).length}if(!cutting.lock.has(at)){openCut();return toast('第 '+(plan.parts.indexOf(p)+1)+' 段刚刚开始生成，请重新切一次。',true)}} // 打开窗口以后才开始写的
 const first=plan.parts[active]?.id,texts=cutGroups().map(g=>P.compose(cutting.list.slice(g.from,g.to)));plan.hand=[...cutting.cuts].sort((a,b)=>a-b).join()!==autoCuts()?.join()
 arrange(texts);active=Math.max(0,plan.parts.findIndex(p=>p.id===first));follow();persist();close();paint()
 const left=toWrite().length;toast('已切成 '+plan.parts.length+' 段，秒数也跟着算好了。'+(left?'还有 '+left+' 段要写提示词。':''))
}

// ---- 资产：只用定稿，换了定稿自动跟着换 ----
const records=()=>P.index(finals())
// 拿掉一份运镜参考，提到它的那一句一起去掉
function dropMove(d,id){
 const i=d.slots.findIndex(t=>t.id===id);if(i<0)return;P.label(d.slots)
 d.prompt=d.prompt.replace(new RegExp('[^。\\n]*'+d.slots[i].label+'(?!\\d)[^。\\n]*。?','g'),'').replace(/\n{2,}$/,'').trimEnd();P.removeSlot(d,i)
}
function follow(){
 if(!ctx||!plan.parts.length)return
 const all=finals(),hasMoves=all.some(a=>a.relay?.origin?.move),now=new Map(all.filter(a=>a.relay.origin).map(a=>[a.relay.origin.assetId,a]))
 if(state.loaded&&hasMoves)for(const p of plan.parts)if(!pending(p)){ // 运镜参考跟着剧本走：那一镜换了、删了，这里就跟着换；写好的要重写
  const want=P.match(p.text,records(),'').filter(t=>t.group==='move'&&!p.skip?.includes(t.asset)),had=p.items.filter(t=>t.group==='move')
  if(want.map(t=>t.id).sort().join()===had.map(t=>t.id).sort().join())continue
  p.items=[...p.items.filter(t=>t.group!=='move'),...want]
  if(p.draft?.prompt){for(const t of had)if(!want.some(x=>x.id===t.id))dropMove(p.draft,t.id);p.stale=true;p.done=false}
 }
 // 一项资产定稿了几张，其中一张撤掉了：这里也拿掉它；写好的提示词提到过它，要重写
 if(state.loaded)for(const p of plan.parts)if(!pending(p))for(const list of [p.items,p.draft?.slots||[]])for(let i=list.length-1;i>=0;i--){
  const t=list[i],a=now.get(t.asset),gone=a?a.id!==t.id&&list.some((o,n)=>n!==i&&o.id===a.id):/~p[^~]+$/.test(t.asset||'')
  if(!gone)continue
  if(list===p.items)list.splice(i,1);else{P.removeSlot(p.draft,i);p.stale=true;p.done=false}
 }
 for(const p of plan.parts){
  for(const list of [p.items,p.draft?.slots||[]])for(const t of list){const a=now.get(t.asset);if(a&&!t.look&&a.relay.origin?.look)t.look=a.id===t.id?a.relay.origin.look:'旧定稿';if(a&&(a.id!==t.id||a.size!==t.size||a.modified!==t.modified))Object.assign(t,{id:a.id,name:a.name,size:a.size,modified:a.modified})}
  if(!p.manual)for(const t of P.match(p.text,records(),plan.source))if(t.kind==='audio'&&!p.items.some(x=>x.asset===t.asset)&&!p.skip?.includes(t.asset))p.items.push(t) // 音色不影响提示词，定稿了就自动带上
  if(!p.manual&&!p.draft?.prompt&&!pending(p))p.items=P.match(p.text,records(),plan.source)
 }
}
const usable=t=>{const a=asset(t.id);return a&&a.size===t.size&&Math.abs(a.modified-t.modified)<.001?a:null}
const slotsOf=p=>p.draft?.slots||[]
// 写好以后，同一个人（或物）换了另一张定稿图：图已经跟着换了，但文字写的还是原来的样子
const changedLook=p=>written(p)&&!p.stale?slotsOf(p).filter(t=>{const now=asset(t.id)?.relay?.origin?.look;return t.kind!=='audio'&&t.look&&now&&now!==t.look}):[]
const voicesOf=p=>p.items.filter(t=>t.kind==='audio'&&usable(t))
// 写好以后又定稿了新的资产：提醒一声，不自作主张
const lateItems=p=>p.draft?.prompt&&!p.manual?P.match(p.text,records(),plan.source).filter(t=>t.kind!=='audio'&&t.group!=='move'&&!p.items.some(x=>x.id===t.id)&&!(p.skip||[]).includes(t.asset)):[]
function changeItems(p,next){
 if(next.some(x=>x.group!=='person'))p.peopleOnly=false
 if(next.some(x=>x.group==='scene')){p.textScene=false;p.savedScenes=[]}

 const d=p.draft
 if(d?.prompt){
  for(const t of p.items)if(t.group==='move'&&!next.some(x=>x.id===t.id))dropMove(d,t.id)
  for(let i=d.slots.length-1;i>=0;i--)if(!next.some(x=>x.id===d.slots[i].id))P.removeSlot(d,i)
  for(const t of next)if(t.kind!=='audio'&&!p.items.some(x=>x.id===t.id)&&!d.slots.some(x=>x.id===t.id))d.slots.push({...t})
  P.label(d.slots);if(next.some(t=>t.kind!=='audio'&&!p.items.some(x=>x.id===t.id))||p.items.some(t=>t.kind!=='audio'&&!next.some(x=>x.id===t.id))){p.stale=true;p.done=false}
 }
 p.items=next;p.manual=true;touch(p)
}
const touch=p=>{p.revision++;persist();paint()}

// ---- 每一段的名字、时长、状态 ----
function titleOf(p){
 const shots=p.text.match(/^#+\s*镜.*$/gm)||[],own=shots.length===1&&shots[0].split('｜').at(-1).trim();if(own&&own!==shots[0].trim()&&!/^[\d.\s]*秒?$/.test(own))return own.slice(0,24) // 一段就一个镜头，用镜头自己的名字
 const line=(p.text.split('\n').find(l=>/^#{1,3}\s/.test(l))||p.text.split('\n')[0]).replace(/^#+\s*/,'').replace(/^\d{1,3}[\s、.．　]+/,'').replace(/^第.{1,4}[场段幕集]\s*/,'').replace(/^镜头?\s*\d+[\s　]*/,'').replace(/^[\d:：—\-（）()秒\s]+｜/,'').replace(/[*#｜]/g,' ').trim()
 return line.slice(0,24)||'第 '+(plan.parts.indexOf(p)+1)+' 段'
}
function scriptSeconds(text){
 const groups=[],loose=[]
 for(const raw of String(text||'').normalize('NFKC').split(/\r?\n/)){
  const line=raw.trim().replace(/^[#*【\[\s]+/,'')
  const parent=/^(?:第\s*[零〇一二三四五六七八九十百两\d]+\s*(?:段|场|幕)|(?:段落|片段|场景|场次|段|场|part|scene)\s*[:#.-]?\s*[零〇一二三四五六七八九十百两\d]+)/i.test(line)
  const shot=/^(?:第\s*[零〇一二三四五六七八九十百两\d]+\s*镜|(?:分?镜头?|shot)\s*[:#.-]?\s*[零〇一二三四五六七八九十百两\d]+)/i.test(line)
  if(!parent&&!shot)continue
  const value=line.match(/(?:^|[^\d.:])(?:(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*(?:[-–—~～至→]+)\s*)?(\d+(?:\.\d+)?)\s*(?:秒|s\b)/i)
  const n=value?Number(value[2])-Number(value[1]||0):0
  const seconds=n>0&&n<=3600?n:0
  if(parent)groups.push({seconds,shots:[]})
  else (groups.at(-1)?.shots||loose).push(seconds)
 }
 const sum=a=>a.length&&a.every(n=>n>0)?a.reduce((x,y)=>x+y,0):0
 return Math.ceil(sum([...loose,...groups.map(g=>g.seconds||sum(g.shots))]))
}
function fit(n,s){const list=s.seconds||[];return s.derived?n:list.length?list.find(t=>t>=n)||Math.max(...list):Math.min(Math.max(n,s.min||1),s.max||n)}
const secondsOf=p=>p.draft?.duration||fit(p.proposedSeconds||scriptSeconds(p.text)||5,usual())
const quoted=text=>Array.from(String(text||'').matchAll(/[“「『"]([^”」』"\n]+)[”」』"]/g),m=>m[1].trim()).filter(Boolean)
const talks=p=>quoted(p.text).length>0||/^(?:\s*(?:旁白|画外音|独白|对白|台词|VO|OS)|\s*(?!画面|场景|镜头|动作|音效|时间|特写|环境|道具|人物|字幕|景别|运镜|声音|光线)[\u4e00-\u9fa5A-Za-z·]{1,8}(?:[（(][^）)\n]{1,16}[）)])?)\s*[:：]\s*\S/im.test(p.text)
const secLabel=n=>Number(Number(n).toFixed(2))+'秒'
function voicePlan(p,mode,s){
 const visuals=(p.draft?.slots||p.items).filter(t=>t.kind!=='audio'&&(!films(t)||filmRoom()))
 mode??=modeOf(visuals.length+(p.continuity?1:0))
 s??=specOf(mode)
 const all=p.items.filter(t=>t.kind==='audio'),usableVoices=voicesOf(p)
 const why=!all.length?'':!talks(p)?'未识别到对白':!chan.sound?'生成声音已关闭':mode!=='reference'||!(s.sound||s.voice)||!s.counts?.audio?'当前模式不支持音色参考':''
 const use=[],skip=[]
 const total=usableVoices.filter(t=>asset(t.id)?.relay).length
 const limit=({1:9,2:7.4,3:5})[total]||Math.round(148/Math.max(1,total))/10
 let left=30
 for(const v of all){
  const a=asset(v.id),original=Number(a?.duration)||0
  const trim=!!(a?.relay&&/\.wav$/i.test(a.filename||a.path||''))
  const long=original&&trim?Math.min(original,limit):original
  const reason=why||(!usable(v)?'音色文件失效':use.length>=s.counts.audio?'超过音色数量上限':long&&long<Math.max(2,s.audioMin||0)?'音色过短':long>left+.05?'音频总时长超限':'')
  if(reason){skip.push((a?plain(a):v.name)+'（'+reason+'）');continue}
  use.push({...v,original,seconds:long});left-=long
 }
 const notes=use.map(v=>plain(asset(v.id))+(v.original?' · 原音'+secLabel(v.original)+(v.seconds<v.original?'，取前'+secLabel(v.seconds):'，全段使用'):' · 时长在提交前核对'))
 return {use,skip,note:[...notes,...skip.map(n=>'没带上：'+n)].join('；'),visuals}
}
function assetSummary(p){
 const v=voicePlan(p),pics=v.visuals.filter(t=>t.kind==='image').length+(p.continuity?1:0),movies=v.visuals.filter(films).length
 return [pics&&pics+'张图',movies&&movies+'段视频',v.use.length&&v.use.length+'段音色'].filter(Boolean).join('＋')||'纯文字'
}
function voiceMissing(p,word){
 if(!/(音色|声音|音频|声线|人声)/.test(word)||!/(?:未提供|缺少|没有提供|未附|未给|未绑定|缺失)/.test(word)||/场景|图片|环境音|音效|配乐/.test(word))return false
 return voicePlan(p).use.some(v=>{
  const name=plain(asset(v.id)).replace(/[_ ·-]*(?:定稿|音色|声音|试音|\.wav|\.mp3).*$/i,'')
  return name&&word.includes(name)
 })
}
function dialogueCheck(p,text){
 const source=quoted(p.text),sent=quoted(text),unused=sent.slice(),issues=[]
 if(!source.length){
  if(talks(p)){
   for(const raw of p.text.split('\n')){
    const m=raw.match(/^\s*(?:旁白|画外音|独白|对白|台词|VO|OS|[\u4e00-\u9fa5A-Za-z·]{1,8}(?:[（(][^）)\n]{1,16}[）)])?)\s*[:：]\s*(.+)$/i)
    if(m&&!/^(?:画面|动作|环境|镜头|道具|场景|声音|音效|时间|运镜|景别|光线|字幕|人物)/.test(raw.trim())&&!text.includes(m[1].trim()))issues.push('看一眼这句台词有没有写进去：「'+m[1].trim()+'」')
   }
  }
  return issues
 }
 for(const q of source){
  const i=unused.indexOf(q)
  if(i===-1)issues.push('这句台词没写进去，或字不一样：「'+q+'」')
  else unused.splice(i,1)
 }
 for(const q of unused)issues.push('剧本里没有这句话：「'+q+'」。如果是招牌或环境声，不用管')
 if(!issues.length&&source.join('\n')!==sent.join('\n'))issues.push('台词的先后顺序和剧本不一样')
 return issues
}
function cleanDirections(p,prompt){
 const source=quoted(p.text)
 return prompt.replace(/(?:说完|念完|说到|讲到|说出)\s*[“「"]([^”」"\n]{1,8})[”」"](?:后|时)?\s*(?:稍停一下|略停|稍停|停顿(?:一下|半拍)?|停一下)/g,(all,word)=>{
  return source.some(line=>line!==word&&line.includes(word)&&prompt.includes(line))&&!source.includes(word)?'句中自然停顿':all
 })
}
const pending=p=>!!plan.pending?.parts.includes(p.id)
const sceneOf=p=>p.scene||(p.scene=jobOf(p.job)?.sceneId||jobOf(p.last)?.sceneId||'')
const takes=p=>{const s=sceneOf(p);return s?state.assets.filter(a=>a.mediaType==='video'&&a.jobId&&a.sceneId===s).sort((a,b)=>(b.version||0)-(a.version||0)):[]}
const jobsOf=p=>{const s=sceneOf(p);return state.jobs.filter(j=>!j.deletedAt&&(j.id===p.job||s&&j.sceneId===s)).sort((a,b)=>(b.version||0)-(a.version||0))}
const liveOf=p=>jobsOf(p).filter(j=>LIVE.has(j.status))
// 没做成的也留一格，说清楚原因；点「移除」就不再出现。以前的旧记录不翻出来。
const badOf=p=>jobsOf(p).filter(j=>j.status==='needs_input'||['failed','interrupted','paused'].includes(j.status)&&!p.hide?.includes(j.id)&&Date.now()-new Date(j.updated||j.created)<864e5)
const busy=p=>liveOf(p).length>0
const film=p=>takes(p).find(a=>a.approved)
const written=p=>!!p.draft?.prompt.trim()
function writeState(p){return pending(p)?['work','写作中']:changedLook(p).length?['warn','换了图']:p.done?['done','已定稿']:written(p)?[p.stale?'warn':'ready',p.stale?'内容有变':'待定稿']:['idle','待写']}
function makeState(p){
 const n=takes(p).length,live=liveOf(p).length,bad=badOf(p)
 if(live)return ['work','生成中'+(live>1?' '+live:'')]
 if(bad.some(j=>j.status==='needs_input'))return ['warn','待取回']
 if(film(p))return ['done','已定稿']
 if(!n&&bad.length)return ['warn',bad[0].status==='failed'?'没成功':'未提交']
 return n?['ready',n>1?n+' 条待选':'待定稿']:p.done?['ready','可生成']:['idle','待提示词']
}

// ---- 写提示词 ----
const toWrite=()=>plan.parts.filter(p=>!pending(p)&&!p.done&&(!written(p)||p.stale))
// 写之前先确认：给哪个模型写（必选，记住上次选的）、有什么额外要求（选填）。点了「开始写」才发出去。
let writing=null
// 各个模型的标志，和全局设置里的一样
const AIM_LOGO=[[/seedance|即梦/i,'seedance'],[/kling|可灵/i,'kling'],[/happy ?wan/i,'happywan'],[/horse/i,'happyhorse'],[/wan|万相/i,'wan'],[/magi/i,'magi'],[/hailuo|minimax|海螺/i,'hailuo'],[/vidu/i,'vidu'],[/pixverse/i,'pixverse']]
const aimLogo=x=>{const k=AIM_LOGO.find(([t])=>t.test(x.name)||t.test(x.model))?.[1];return k?`<img class="aimLogo" alt="" src="/logo/${k}.png">`:''}
const lastPick=()=>profile.choices.find(c=>c.model===aimNow()[1])||profile.choices[0]

function writeRoute(name){
 if(libtv())return {model:name}
 if(kin(online()?chan.model:'即梦')===kin(name))return {}
 const same=online()&&modelsOf().find(m=>m.name===name)||online()&&modelsOf().find(m=>kin(m.name)===kin(name))
 return same?{model:same.name}:{provider:'libtv',model:name}
}
const pickNote=c=>{
 const lines=['按「'+esc(c.title)+'」'+(c.own?'':'这套通用规则')+'来写。']
 const target=writeRoute(c.model)
 lines.unshift('<b>'+esc(target.provider?deckName()+' 没有这个模型，开始写之前会问你要不要换成 LibTV':'生成视频时用 '+(online()?deckName():'火山方舟')+' 的 '+niceModel(target.model||modelName()))+'</b><br>')
 const n=writing.list.filter(sceneTextOn).length
 if(n)lines.push(writing.list.length===1?'会带上这一段的场景描述。':n+' 段会带上场景描述。')
 if(!c.own)lines.push('还没有 '+esc(c.name)+' 专用的写法。')
 if(!c.words)lines.push('至少需要一张定稿图。')
 if(!c.refs)lines.push('这个模型收不了人物和场景图，会把长相和环境写进文字里。')
 if(!c.refs&&writing?.list.some(p=>p.items.some(films)))lines.push('运镜参考也会写成文字。')
 return lines.join('')
}
async function askWrite(list){
 const original=state.epoch;await readSelectedAI();if(original!==state.epoch)return
 if(list.some(p=>!plan.parts.includes(p)))return toast('段落已变化，请重新选择。')
 if(plan.pending||auto)return toast('正在写别的段落，写完就能接着写。')
 if(!list.length||!profile)return
 const one=list.length===1?list[0]:null,c=lastPick();writing={list,model:c.model,ratio:chan.ratio,ai:studio.ai}
 modal(one?'写提示词 · 第'+(plan.parts.indexOf(one)+1)+'段':'写提示词 · '+list.length+'段',`<div class="writeAsk"><section class="pad writeModel"><div class="padTitle"><h3>${ico('film')}视频模型</h3><small>选哪个，就按哪个的写法来写</small></div><div class="zList" role="radiogroup" aria-label="用哪个模型生成视频">${profile.choices.map(x=>`<button type="button" role="radio" data-act="writeFor:${esc(x.model)}" aria-checked="${x===c}">${aimLogo(x)}<span>${esc(x.name)}</span><small>${esc(x.good)}</small>${ico('check')}</button>`).join('')}</div><p class="zNote" id="writeNote">${pickNote(c)}</p>
 </section>
 <div class="padTitle"><h3>${ico('picture')}视频画幅</h3></div><div id="writeFrame">${writeFrames()}</div>
 <section class="pad wishCard"><div class="padTitle"><h3><label for="writeWish">${ico('doc')}额外要求</label><small>选填</small></h3>${btn('sceneFile:writeWish',ico('import')+'导入要求','chic')}</div>
 <textarea id="writeWish" class="plainEditor" maxlength="2000" rows="3" placeholder="例如，保留对白，动作慢一点，多用近景。">${esc((one?one.direction:plan.direction)||'')}</textarea></section></div>`,
 `<span class="sub truncate grow">用 ${esc(writing.ai?.label||'当前的 AI')} 写，不花视频积分</span>`+btn('close','取消','soft')+btn('writeGo',ico('spark')+'开始写','solid'),'writeDialog')
}
// 这个模型能选的画幅；换了模型，原来那种没有就落到横屏
function writeFrames(){
 const r=usual(state.boot?.libtvModels?.find(m=>m.name===writing.model)).ratios;writing.ratio=pickKey(r,writing.ratio)||pickKey(r,'16:9')||Object.keys(r)[0]
 return frameShapes(Object.keys(r),writing.ratio,v=>`data-act="writeShape:${esc(v)}"`)
}
function writeShape(v){writing.ratio=v;$('writeFrame').innerHTML=writeFrames()}
function writeFor(m){writing.model=m;$('writeFrame').innerHTML=writeFrames();for(const b of $('box').querySelectorAll('[data-act^="writeFor:"]'))b.setAttribute('aria-checked',b.dataset.act==='writeFor:'+m);$('writeNote').innerHTML=pickNote(profile.choices.find(c=>c.model===m))}
async function writeGo(){
 if(plan.pending||auto||!writing||!$('writeWish'))return
 const {list,model,ratio}=writing,choice=profile.choices.find(c=>c.model===model),wish=$('writeWish').value.trim(),alone=list.length===1
 const route=writeRoute(model),epoch=state.epoch,previousChannel=JSON.stringify(chan)
 if(route.provider&&!await confirmSheet('换到 LibTV 来生成视频？',deckName()+' 没有 '+model+'。换过去以后，这个项目生成视频就用 LibTV 的积分。不想换，就取消，再选别的模型。','换到 LibTV，开始写'))return
 if(epoch!==state.epoch||previousChannel!==JSON.stringify(chan)||auto||plan.pending)return
 if(alone)list[0].direction=wish;else plan.direction=wish
 aimSet(model)
 close();if(plan.pending)return toast('正在写别的段落，写完就能接着写。')
 const go=auto={ai:writing.ai,project:state.project,epoch:state.epoch,ids:list.map(p=>p.id),tries:0,choice,direction:alone?'':wish}
 try{
  if(route.provider||route.model&&route.model!==chan.model||chan.ratio!==ratio)await changeChannel({...route,ratio})
  if(auto===go)await writeNext()
 }catch(e){if(auto===go)auto=null;throw e}
}
async function writeNext(){
 if(!auto||auto.epoch!==state.epoch){auto=null;return}
 const run=auto;await library(true).catch(()=>{});if(auto!==run||run.epoch!==state.epoch)return // 刚定稿的图会在后台换成放大的那张，写之前先读一遍最新的
 const left=plan.parts.filter(p=>auto.ids.includes(p.id)),go=[],images=new Set() // 一次最多 8 段、20 张图，多的分批写
 for(const p of left){
  const own=p.items.filter(t=>t.kind!=='audio').map(t=>t.id)
  if(go.length&&(go.length>=8||new Set([...images,...own]).size>20))break
  own.forEach(id=>images.add(id));go.push(p)
 }
 if(!go.length){auto=null;return}
 try{
  for(const p of go)for(const t of p.items)if(!usable(t))throw Error('第 '+(plan.parts.indexOf(p)+1)+' 段的「'+t.name+'」找不到了，请先换一张。')
  const r=await rpc('start',{channel:run.ai?.now,textModel:run.ai?.model,parts:go.map(p=>({id:p.id,number:plan.parts.indexOf(p)+1,text:p.text,includeSceneText:sceneTextOn(p),location:sceneTextOn(p)?p.location||'':'',place:sceneTextOn(p)?p.placeTitle||'':'',seconds:p.draft?.duration||p.proposedSeconds||scriptSeconds(p.text),voiceNames:voicePlan(p).use.map(t=>plain(asset(t.id))),previousEnd:plan.parts[plan.parts.indexOf(p)-1]?.text.slice(-240)||'',nextStart:plan.parts[plan.parts.indexOf(p)+1]?.text.slice(0,240)||'',direction:p.direction,revision:p.revision,items:p.items.filter(t=>t.kind!=='audio').map(({id,group,modified,size})=>({id,group,modified,size}))})),provider:'libtv',libtvModel:auto.choice.model,key:auto.choice.key,skill:auto.choice.skill,direction:auto.direction,quality:chan.resolution,ratio:chan.ratio,confirmed:true})
  const parts=go.map(p=>p.id)
  const visible=saveReceipt(run.project,owner=>{
   if(owner.pending&&owner.pending.id!==r.id)return false
   if(!owner.parts.some(p=>parts.includes(p.id)))return false
   owner.pending={id:r.id,parts};return true
  })
  if(visible){paint();watchWriting()}
  else if(auto===run)auto=null
 }catch(e){if(auto===run)auto=null;if(run.epoch===state.epoch){paint();throw e}}
}
async function watchWriting(){
 clearTimeout(writeTimer);const job=plan.pending,epoch=state.epoch;if(!job)return
 try{
  const j=await rpc('job',{id:job.id});if(epoch!==state.epoch||job!==plan.pending)return
  if(j.state==='running'){writeTimer=setTimeout(watchWriting,2500);return}
  plan.pending=null;let got=0
  if(j.state==='ready')for(const row of j.parts){
   const p=plan.parts.find(p=>p.id===row.id),s=j.segments.find(t=>t.part===row.part)
   if(p&&s&&p.revision===row.revision){receive(p,s);p.draft.model=j.model;p.draft.skill=j.skill;got++}
  }
  if(auto)auto.ids=auto.ids.filter(id=>!(got&&job.parts.includes(id)))
  persist();paint()
  if(got){if(auto?.ids.length)return void act(null,writeNext);auto=null;return toast('写好了 '+got+' 段，看一遍，满意就点「定稿」。')}
  const why=j.error||'没有写完，原来的提示词还在。'

  auto=null;toast(why,true)
 }catch(e){if(epoch===state.epoch&&plan.pending)writeTimer=setTimeout(watchWriting,6000)}
}
function receive(p,seg){
 if(written(p))p.past=[{...p.draft,time:Date.now()},...(p.past||[])].slice(0,5)
 if(sceneTextOn(p)&&!p.location?.trim()&&seg.sceneDescription)p.location=seg.sceneDescription
 p.draft=structuredClone(seg)
 p.draft.prompt=cleanDirections(p,p.draft.prompt)
 p.draft.missing=(p.draft.missing||[]).filter(w=>!voiceMissing(p,w))
 const wanted=p.manualSeconds||p.proposedSeconds||scriptSeconds(p.text)
 if(wanted)p.draft.duration=fit(wanted,specOf(seg.mode))
 for(const t of p.draft.slots){const o=p.items.find(r=>r.id===t.id);t.group=o?.group||t.kind;if(o?.asset)t.asset=o.asset;t.look=asset(t.id)?.relay?.origin?.look}
 P.label(p.draft.slots);p.stale=false;p.done=false;p.revision++
}
function previous(p){const [d,...rest]=p.past||[];if(!d)return;p.past=[...rest,...(written(p)?[{...p.draft,time:Date.now()}]:[])].slice(-5);p.draft=structuredClone(d);p.done=false;touch(p)}
// 定稿前查一遍，视频页就不会再卡住
function problem(p){
 if(changedLook(p).length)return '参考定稿已更换，请先确认造型或重写'
 if(!written(p))return '还没有提示词'
 if(/\{\{[^}]+\}\}/.test(p.draft.prompt))return '提示词里有素材被移走了，请改掉花括号那几处，或重写一次'
 const gone=slotsOf(p).find(t=>!usable(t));if(gone)return '「'+gone.name+'」找不到了，请换一张'
 const max=slotsOf(p).length,said=[...p.draft.prompt.matchAll(/图片\s*(\d+)/g)].map(m=>+m[1]).find(n=>n>max)
 return said?'提示词里写了「图片'+said+'」，但这一段只有 '+max+' 份资产':''
}
// 一键导入：把写好的提示词全部定稿，直接带进视频页
function importAll(){
 finish(plan.parts.filter(p=>written(p)&&!p.done&&!p.stale&&!pending(p)))
 if(!plan.parts.every(p=>canMake(p)))return
 active=0;tell({go:'video'});toast('提示词和资产都带过来了，在右边点「生成」就开始。')
}
// 图片都定稿了，走到这一步就自动弹出确认，点「开始写」就全部写好。一份剧本只自动问一次。
function autoWrite(){
 const list=toWrite();if(!plan.parts.length||plan.pending||auto||plan.wrote===plan.script||plan.parts.some(written)||!list.length)return
 plan.wrote=plan.script;persist();askWrite(list)
}
function finish(list){
 const bad=list.map(p=>[p,problem(p)]).filter(x=>x[1]);for(const p of list)if(!problem(p)){p.done=true;p.stale=false}
 persist();paint()
 if(bad.length)toast('第 '+(plan.parts.indexOf(bad[0][0])+1)+' 段还不能定稿：'+bad[0][1]+'。',true)
 else toast(plan.parts.every(p=>p.done)?'提示词都定稿了，可以去「视频」生成。':'这'+(list.length>1?' '+list.length+' 段':'一段')+'已定稿。')
}
function reshape(count,texts){const all=plan.parts.map(p=>p.text);all.splice(active,count,...texts);plan.hand=true;arrange(all);follow();persist();paint()}

// ---- 生成视频 ----
const takeOf=p=>[p.job,p.last].find(id=>jobOf(id))||jobsOf(p)[0]?.id||null // 同一段再生成，算原来那段的下一版
const canMake=p=>p.done&&!p.stale&&!changedLook(p).length&&!problem(p)
const toMake=()=>plan.parts.filter(p=>canMake(p)&&!takes(p).length&&!busy(p))
function previousVideo(p){
 const prev=plan.parts[plan.parts.indexOf(p)-1]
 if(!prev)return null
 const shots=takes(prev),approved=shots.filter(a=>a.approved)
 return approved.length===1?approved[0]:shots.length===1?shots[0]:null
}
function continuitySource(p){
 const f=p.continuity,src=previousVideo(p),a=f&&asset(f.id)
 return src&&src.id===f?.video&&src.modified===f.stamp&&a&&a.sourceKind==='continuity'&&usable(f)?a:null
}
async function prepare(p){
 const stamp=ownerStamp(),revision=p.revision,settings=JSON.stringify(chan)
 const d=structuredClone(p.draft);if(!filmRoom())for(const t of d.slots.filter(films))dropMove(d,t.id)
 if(p.continuity){
  const a=continuitySource(p)
  if(!a)throw Error('接上一段用的那张图变了，点「换成最新的」，或点「不接了」。')
  d.slots.push({...P.ref(a,'scene'),purpose:'上一段结尾，保持动作和物件朝向'})
 }
 const images=d.slots.filter(t=>t.kind!=='audio').length,mode=modeOf(images);if(!mode)throw Error(chan.model+' 每段最多放 1 张图当开头画面，这一段有 '+images+' 张。请回提示词页去掉多的，或换一个模型。')
 const s=specOf(mode),slots=structuredClone(d.slots.filter(t=>t.kind!=='audio'));let prompt=d.prompt
 if(p.continuity){
  if(mode!=='reference')throw Error('这个模型不能接上一段的画面，请换一个模型，或点「不接了」。')
  prompt+='\n图片'+slots.filter(t=>t.kind==='image').length+'是上一段结尾。开场承接图中人物位置、视线、持物手和物件朝向，延续开合、光向与动作，避免左右翻转。只作衔接参考，不替代角色身份图。'
 }
 const voice=voicePlan(p,mode,s)
 for(const [i,v] of voice.use.entries()){
  slots.push({...v})
  prompt+='\n'+plain(asset(v.id))+'说话用音频'+(i+1)+'的声音，只学音色和语气，不念音频里的话。'
 }
 if(talks(p))prompt+='\n对白严格照原句说一次。动作、停顿、表情和镜头说明不出声，不加旁白或额外台词。'
 const segment=await rpc('apply',{...(online()&&!libtv()?{provider:chan.provider,libtvModel:chan.model,key:chan.provider+':'+chan.model}:{}),segment:{mode,slots,prompt,duration:fit(d.duration||p.proposedSeconds||scriptSeconds(p.text)||5,s),title:titleOf(p)},quality:chan.resolution}),ids=slots.map(t=>t.id)
 if(!inHere(stamp)||!plan.parts.includes(p)||revision!==p.revision||settings!==JSON.stringify(chan))throw Error('项目、段落或参数已变化，请重新确认。')
 return api('/api/seedance/prepare',{...channelInput(),project:state.project,videoMode:mode,prompt,duration:segment.duration,aspectRatio:!online()&&mode==='single'?'adaptive':pickKey(s.ratios,chan.ratio)||Object.keys(s.ratios)[0],resolution:chan.resolution,generateAudio:chan.sound&&s.sound,watermark:false,
  title:('第'+num(plan.parts.indexOf(p)+1)+'段 '+titleOf(p)).slice(0,60),category:'',styleProfile:'none',styleText:'',refs:mode==='reference'?ids:[],matchedIds:[],referenceExclusions:[],referenceId:mode==='single'?ids[0]:null,firstFrameId:null,lastFrameId:null,continueJobId:takeOf(p)})
}
let batch=[]
const submittingParts=new Set()
// 有参考视频、模型又收不了：先问清楚，不悄悄丢掉
let filmAsk=null
function filmWarn(list){
 const to=filmModel(),ark=!online();filmAsk={list,to}
 modal((ark?'火山方舟还传不了参考视频':esc(modelName())+' 不支持参考视频'),`<p>${list.some(p=>slotsOf(p).some(films))?'第 '+list.filter(p=>slotsOf(p).some(films)).map(p=>plan.parts.indexOf(p)+1).join('、')+' 段带了运镜的参考视频。':''}${ark?'要先在「密钥」里填好 TOS 存储，视频才传得过去。':'它只收文字'+(model()?.modes?.reference?'和图片':'')+'，视频传不过去。'}</p><p class="sub">可以换一个收得了的模型，也可以不带视频，只照提示词里写的运镜生成。</p>`,
  btn('close','取消','soft')+btn('filmSkip','不带视频，照文字生成','soft')+(to?btn('filmSwitch','切换至 '+esc((deck(to.provider)?.name||to.provider)+' · '+to.model),'solid'):''))
}
async function ask(list,sure=false){
 if(!list.length||list.some(p=>submittingParts.has(p)))return
 if(list.some(p=>!plan.parts.includes(p)))return toast('段落已变化，请重新选择。')
 list.forEach(p=>submittingParts.add(p))
 try{return await prepareBatch(list,sure)}
 finally{list.forEach(p=>submittingParts.delete(p))}
}
async function prepareBatch(list,sure){
 const stamp=ownerStamp()
 const changed=list.find(p=>changedLook(p).length)
 if(changed)throw Error('第'+(plan.parts.indexOf(changed)+1)+'段的定稿图或调色已变，请回提示词页确认或重写。')
 if(!list.every(p=>canMake(p)&&!pending(p)))throw Error('请先在提示词页核对并定稿要生成的段落。')
 const warnings=list.flatMap(p=>{
  const warn=dialogueCheck(p,p.draft.prompt),v=voicePlan(p)
  if(chan.sound&&talks(p)&&v.skip.length)warn.push('未附音色 '+v.skip.join('、'))
  return warn.length?['第'+(plan.parts.indexOf(p)+1)+'段 '+warn.join('，')]:[]
 })
 if(warnings.length&&!await confirmSheet('台词和声音，先看一眼',warnings.join('。')+'。要改就取消，回提示词页改。','就用这一版'))return
 if(!inHere(stamp))return
 if(!sure&&!filmRoom()&&list.some(p=>slotsOf(p).some(films)))return filmWarn(list)
 if((chan.provider==='jimeng'||(libtv()&&!info?.canvas))&&!await confirmSheet(...(chan.provider==='jimeng'?['先向即梦问个价？','会先把这一段用到的图传给即梦，问清楚要多少积分。真正扣积分之前，还会再问你一次。','去问价']:['先准备一张画布','生成的图片和视频都会放进 LibTV 的画布里，还没有就建一张和项目同名的。这一步不花积分，扣积分之前还会再问你。','继续'])))return
 if(!inHere(stamp)||!await channelReady()||!inHere(stamp))return
 const prepared=[],settings=JSON.stringify(chan)
 toast(chan.provider==='jimeng'?'正在把素材传给即梦要报价，还没有扣积分':'正在核对每一段的素材')
 for(const p of list){
  const revision=p.revision
  try{prepared.push({p,revision,signature:batchInputs(p),info:await prepare(p)})}
  catch(e){if(!inHere(stamp))return;throw Error('第 '+(plan.parts.indexOf(p)+1)+' 段：'+e.message)}
  if(!inHere(stamp))return
  if(!plan.parts.includes(p)||revision!==p.revision||settings!==JSON.stringify(chan))throw Error('段落或参数已变化，请重新确认。')
 }
 if($('box').open||desk!=='video')return
 batch=prepared;batch.settings=settings;batch.project=state.project;batch.epoch=state.epoch
 const total=batch.reduce((t,b)=>t+b.info.duration,0),one=batch[0].info,n=chan.count,price=batch.every(b=>b.info.price!=null)?batch.reduce((t,b)=>t+b.info.price,0)*n:null,left=price==null?null:info?.credits,cheap=one.provider==='libtv'&&one.model==='Wan 3.0'&&/480/.test(one.resolution)&&!one.generateAudio;batch.count=n
 modal('确认生成视频','<p class="tip"><b>计费平台　'+esc(deckName())+'</b> · '+esc(one.model)+' · '+esc(one.ratio)+'</p><div class="pickRows">'+batch.map(({p,info})=>`<div class="askRow"><span class="grow"><b class="truncate">第${num(plan.parts.indexOf(p)+1)}段 · ${esc(titleOf(p))}</b><small>${info.duration} 秒${n>1?' × '+n+' 条':''} · ${esc(info.media.map(m=>asset(m.id)?plain(asset(m.id))+(m.kind==='audio'?'（音色'+(asset(m.id).duration?'，原音'+secLabel(asset(m.id).duration):'')+'，本次'+secLabel(m.duration)+'）':''):m.name).join('、')||'只用文字')}</small></span>${info.media.filter(m=>m.kind==='image').slice(0,4).map(m=>`<img src="${esc(asset(m.id)?.thumb||'')}" alt="">`).join('')}</div>`).join('')+'</div>'+batch.map(({p,info})=>'<details style="margin:8px 0"><summary>第'+num(plan.parts.indexOf(p)+1)+'段 · 查看实际提交稿</summary><p class="copyable" style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(info.submittedPrompt||info.prompt)+'</p></details>').join('')+`
 <p class="askSum"><b>${batch.length*n} 条 · 共 ${total*n} 秒${price!=null?' · 最多扣 '+price+' 积分':cheap?' · 大约 '+total*n*4+' 积分':''}</b></p><p class="sub">${esc(one.resolution)}，${one.generateAudio===null?'声音由模型决定':one.generateAudio?'带声音':'不带声音'}，${esc(one.provider==='libtv'?'模型 '+one.model+'，放进画布「'+one.canvas.name+'」':one.canvas?'用'+one.canvas.name+'账号，模型 '+one.model:'火山方舟·Seedance '+one.model)}。${cheap?'积分按之前实测估算，以 LibTV 实际扣除为准。':price!=null?'这是'+esc(one.canvas.name)+'刚给的报价，涨了价就不会提交。'+(left==null?'':left<price?'<b>你还剩 '+Math.floor(left)+' 积分，不够这一次用。</b>':'你还剩 '+Math.floor(left)+' 积分。'):esc(one.costNote)}</p>`,
  btn('close','返回修改','soft')+btn('sendBatch',one.canvas?'确认扣'+(deck(one.provider)?.paid||'积分')+'，开始生成':'确认收费，开始生成','solid'),'quoteDialog')
}
async function sendBatch(){
 const go=batch,project=state.project,button=$('box').querySelector('[data-act="sendBatch"]'),name=projectName()
 if(!go.length||!button)return
 batch=[];let sent=0
 if(go.project!==project||go.epoch!==state.epoch||go.settings!==JSON.stringify(chan)){close();return toast('项目、平台或参数已变化，未提交。请重新确认。',true)}
 if(go.some(({p,revision,signature})=>!plan.parts.includes(p)||revision!==p.revision||!canMake(p)||signature!==batchInputs(p))){close();return toast('段落已变化，请重新选择。')}
 go.forEach(({p})=>submittingParts.add(p))
 try{
  for(const {p,revision,signature,info:i} of go)for(let copy=0;copy<go.count;copy++){
   if(!plan.parts.includes(p)||revision!==p.revision||signature!==batchInputs(p)||!canMake(p))throw Error('素材或文字已更改，后续段落未发送。')
   if(go.epoch!==state.epoch||go.settings!==JSON.stringify(chan)||project!==state.project)throw Error('项目或生成设置已变化，已停止后续提交。')
   const job=await api('/api/seedance/submit',{token:i.token,copy,confirmCost:true,confirmLibTV:i.provider==='libtv',confirmOnline:!!i.canvas})
   sent++
   const visible=saveReceipt(project,owner=>{
    const item=owner.parts.find(x=>x.id===p.id)
    if(!item)return false
    if(item.job&&item.job!==job.id)item.last=item.job
    item.job=job.id;item.scene=job.sceneId;return true
   })
   if(visible){
    if(!jobOf(job.id))state.jobs.push(job)
    if(!copy)shown[p.id]=job.id
   }
  }
 }catch(e){throw Error('「'+name+'」已收到'+sent+'条提交回执。请先核对任务记录，再决定是否重试。'+e.message)}
 finally{
  go.forEach(({p})=>submittingParts.delete(p))
  if(button.isConnected)close()
  if(project===state.project){paint();poll()}
 }
 if(project===state.project)toast('已提交 '+sent+' 条，'+(sent>2?'同时做两条，其余排队，':'')+'做好会自动出现，可以先去看别的。')
}

// Keep the quote bound to this exact segment and ordered references.
function batchInputs(p){
 const id=t=>[t.id,t.look,t.group,t.label,t.size,t.modified,t.purpose]
 return JSON.stringify([p.id,p.revision,p.text,p.draft?.prompt,p.draft?.duration,slotsOf(p).map(id),p.items.map(id),p.continuity])
}
function upstreamNotes(p){
 const ids=new Set([...p.text.matchAll(/^[#*\s]*镜头?\s*(\d+[A-Za-z]?)/gm)].map(m=>shotNo(m[1])))
 const waiting=(state.readiness||[]).filter(x=>{
  const links=x.links||[]
  if(p.items.some(t=>t.asset===x.id))return true
  if(links.length&&ids.size)return links.some(n=>ids.has(shotNo(n)))
  return x.name&&p.text.includes(x.name)
 })
 return waiting.map(x=>'<div class="upstreamTip"><span>'+esc(x.name)+' · '+esc(x.reason)+'</span>'+btn(x.type==='scene'?'go:color':'go:asset',x.type==='scene'?'去调色':'去资产','tiny soft')+'</div>').join('')
}
