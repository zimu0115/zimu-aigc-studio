'use strict'
// 段落：剧本切成几段，每一段有自己的资产、提示词和视频。提示词页写它，视频页用它。
const P=WriterPlan
let plan={parts:[],source:''},profile=null,ctx=null,active=0,scriptNews=null,noScript=false,auto=null,writeTimer
const part=()=>plan.parts[active]
const num=n=>String(n).padStart(2,'0')
const planKey=pid=>'writerScriptV2:'+pid
const persist=()=>{if(ctx)try{localStorage.setItem(planKey(ctx.project),JSON.stringify(plan))}catch{toast('刚才的修改没有存上，请先复制提示词。',true)}}
function leavePlan(){persist();clearTimeout(writeTimer);auto=null;ctx=null;profile=null;plan={parts:[],source:''};active=0;scriptNews=null;noScript=false;boards=[]}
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
  if(!plan.parts.length||plan.parts.every(p=>!p.manual&&!p.draft?.prompt))divide(text,from.id||'')
  else if(plan.script!==text){
   if(!plan.script){const all=fullText();if(text.split('\n').every(l=>all.includes(l.trim())))plan.script=text} // 旧存档没记原文：每一行都还在，就是没改过
   if(plan.script!==text)scriptNews={text,source:from.id||''}
  }
 }
 for(const p of plan.parts)if(p.done===undefined)p.done=!!(p.draft?.prompt&&(p.job||p.last)) // 旧存档里已经拿去生成过的，就算定稿
 active=Math.max(0,plan.parts.findIndex(p=>p.id===kept))
 for(const p of plan.parts)if(written(p)&&!p.draft.model){const j=d.history.find(j=>j.heads?.includes(p.draft.prompt.slice(0,60)));if(j){p.draft.model=j.model;p.draft.skill=j.skill}} // 以前写的，从写稿记录里补上适用模型
 const run=d.history.find(j=>j.state==='running');plan.pending=run?{id:run.id,parts:(await rpc('job',{id:run.id})).parts.map(p=>p.id)}:plan.pending&&d.history.some(j=>j.id===plan.pending.id)?plan.pending:null
 follow();persist();watchWriting()
}
const fullText=()=>[plan.intro,...plan.parts.map(p=>p.text)].filter(Boolean).join('\n\n')
const newPart=text=>({id:crypto.randomUUID(),text,revision:0,items:P.match(text,records(),plan.source),manual:false,direction:'',draft:null,done:false})
// 重新分段：没改过的段落，提示词和视频都原样保留；改过的段落从头写，原来的提示词留在「用原来的提示词」里。
const same=t=>t.replace(/\s+/g,'')
const named=u=>{const t=u.text.split('\n')[0].split('｜').at(-1).replace(/\*\*/g,'').replace(/^#+\s*/,'').trim();return /^(?:镜头?\s*\d+\w?)?[\s　]*[\d:：.—–\-（）()\s]*秒?[）)]?$/.test(t)?'':t} // 标题只写了秒数的，不算有名字
const brief=u=>(u.text.match(/\*\*人物与动作\*\*[\s　]*([^\n]+)/)?.[1]||u.text.split('\n').slice(1).find(l=>l.trim()&&!/^(?:\*\*机位|镜头用途|镜内|出场人物)/.test(l.trim()))||'').replace(/^\*\*[^*]+\*\*[\s　]*/,'').replace(/\*\*/g,'')
// 每个镜头的记号：用镜头自己的名字认，镜号变了也认得；重名的按先后分开
function marks(list){const n={};return list.map(u=>{const k=same(named(u)||brief(u)||u.text).slice(0,60);n[k]=(n[k]||0)+1;return k+'#'+n[k]})}
function arrange(texts){
 const old=new Map(),was=plan.parts,count=t=>P.units(t).length,split=list=>{const all=marks(list.flatMap(t=>P.units(t)));let at=0;return list.map(t=>new Set(all.slice(at,at+=count(t))))}
 for(const p of [...was,...(plan.shelf||[])]){const k=same(p.text);if(!old.has(k))old.set(k,[]);old.get(k).push(p)}
 const mine=split(texts),theirs=split(was.map(p=>p.text)),used=new Set()
 plan.parts=texts.map((t,i)=>{
  const kept=old.get(same(t))?.shift();if(kept){used.add(kept);return kept}
  const p=newPart(t),from=was.map((o,n)=>[o,[...theirs[n]].filter(k=>mine[i].has(k)).length]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1])[0]?.[0]
  if(from){p.direction=from.direction||'';p.past=[...(written(from)?[{...from.draft,time:Date.now()}]:[]),...(from.past||[])].slice(0,5).map(d=>({...d,duration:fit(scriptSeconds(t)||5,usual())}))}
  return p
 })
 plan.shelf=[...was,...(plan.shelf||[])].filter(p=>!used.has(p)&&(written(p)||p.past?.length||sceneOf(p))).slice(0,30) // 切回原来的样子，提示词和视频就跟着回来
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
 plan.source=source;plan.intro=auto.intro;plan.script=text;arrange(texts)
}
function updateScript(){if(!scriptNews)return;const was=plan.parts.length;divide(scriptNews.text,scriptNews.source);scriptNews=null;follow();persist();paint();toast('已按新剧本更新，没改动的段落都保留着。'+(plan.hand?'你切的位置也没变。':'')+(was!==plan.parts.length?'现在共 '+plan.parts.length+' 段。':''))}

// ---- 手动切分：整份剧本按镜头排开，点两镜之间就切开，点两段之间就合上；秒数自己跟着算 ----
let cutting=null
const held=p=>pending(p)||busy(p)
const longest=()=>{const s=usual();return s.seconds?.length?Math.max(...s.seconds):s.max}
function openCut(){
 if(!plan.parts.length)return
 const list=[],cuts=new Set(),lock=new Set();let here=0
 plan.parts.forEach((p,i)=>{const own=P.units(p.text);cuts.add(list.length);if(i===active)here=list.length;if(held(p))for(let n=0;n<=own.length;n++)lock.add(list.length+n);list.push(...own)})
 smart='';cutting={list,cuts,lock,first:[...cuts].join()};modal('切分','<div id="cutTip"></div><div id="cutList"></div>','<div class="grow sub" id="cutSum"></div>'+btn('cutAuto','恢复自动切分','dim')+btn('cutSmart',ico('spark')+'智能切分','soft','AI 看一遍剧本，按剧情分段')+btn('close','取消','soft')+btn('cutDone','按这样切分','solid'),'cutter')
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
 put($('cutSum'),`共 ${groups.length} 段${lost?'　·　'+lost+' 段要写提示词，原来写过的会留着':'　·　点两个镜头之间切开，秒数自动算'}`)
 $('box').querySelector('[data-act=cutDone]').disabled=!changed||smart==='work'
 $('box').querySelector('[data-act=cutSmart]').disabled=!!smart;$('cutList').inert=smart==='work'
 put($('cutTip'),smart==='ask'?`<div class="cutTip"><span class="grow">AI 会看一遍 ${list.length} 个镜头，把剧情连着的放在一段，每段不超过 ${max} 秒。用 1 次文字额度，约半分钟。分好先给你看，点「按这样切分」才生效。</span>${btn('cutNo','先不用','soft')}${btn('cutGo','开始','solid')}</div>`:smart==='work'?'<div class="cutTip"><i class="spin"></i><span>AI 正在看剧本分段，约半分钟</span></div>':cutting.said?`<div class="cutTip"><span class="grow">${esc(cutting.said)}</span></div>`:'')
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
 const all=finals(),now=new Map(all.filter(a=>a.relay.origin).map(a=>[a.relay.origin.assetId,a]))
 if(state.loaded)for(const p of plan.parts)if(!pending(p)){ // 运镜参考跟着剧本走：那一镜换了、删了，这里就跟着换；写好的要重写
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
  for(const list of [p.items,p.draft?.slots||[]])for(const t of list){const a=now.get(t.asset);if(a&&a.id===t.id)t.look??=a.relay.origin.look;if(a&&(a.id!==t.id||a.size!==t.size||a.modified!==t.modified))Object.assign(t,{id:a.id,name:a.name,size:a.size,modified:a.modified})}
  for(const t of P.match(p.text,records(),plan.source))if(t.kind==='audio'&&!p.items.some(x=>x.asset===t.asset)&&!p.skip?.includes(t.asset))p.items.push(t) // 音色不影响提示词，定稿了就自动带上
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
function scriptSeconds(text){ // 剧本每个镜头都写了秒数，就按合计来
 const shots=text.split(/^(?=#+\s*镜)/m).filter(t=>/^#+\s*镜/.test(t)).map(t=>Number(t.match(/(\d+(?:\.\d+)?)\s*秒/)?.[1])||0)
 return !shots.length||shots.includes(0)?0:Math.ceil(shots.reduce((a,b)=>a+b))
}
function fit(n,s){const list=s.seconds||[];return s.derived?n:list.length?list.find(t=>t>=n)||Math.max(...list):Math.min(Math.max(n,s.min||1),s.max||n)}
const secondsOf=p=>p.draft?.duration||fit(scriptSeconds(p.text)||5,usual())
const talks=p=>/[“「"]/.test(p.text)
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
function writeState(p){return pending(p)?['work','写作中']:changedLook(p).length?['warn','换了图']:p.done?['done','已定稿']:written(p)?[p.stale?'warn':'ready',p.stale?'资产有变':'待定稿']:['idle','待写']}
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
const lastPick=()=>profile.choices.find(c=>c.model===aimNow()[1])||profile.choices[0]
const pickNote=c=>`用「${esc(c.title)}」这个 skill 来写。${c.own?'':esc(c.name)+' 专用的 skill 还没装，先用这个通用的。'}${c.words?'':'它要有图才能拍，至少带一张定稿图。'}${c.refs?'视频页也会用这个模型。':'视频页也会换成它。它收不了人物、场景的参考图，长相和场景会写进文字里。'}${!c.refs&&writing?.list.some(p=>p.items.some(films))?'运镜的参考视频它也收不了，会把镜头怎么动写成文字。':''}`
function askWrite(list){
 if(plan.pending)return toast('正在写别的段落，写完就能接着写。')
 if(!list.length||!profile)return
 const one=list.length===1?list[0]:null,c=lastPick();writing={list,model:c.model,ratio:chan.ratio}
 modal(one?'写提示词 · 第 '+(plan.parts.indexOf(one)+1)+' 段':'写提示词 · '+list.length+' 段',`<div class="writeAsk"><h3 class="zLabel">用哪个模型生成视频</h3><div class="zList" role="radiogroup" aria-label="用哪个模型生成视频">${profile.choices.map(x=>`<button type="button" role="radio" data-act="writeFor:${esc(x.model)}" aria-checked="${x===c}"><span>${esc(x.name)}</span><small>${esc(x.good)}</small>${ico('check')}</button>`).join('')}</div><p class="zNote" id="writeNote">${pickNote(c)}</p>
 <h3 class="zLabel">画幅</h3><div id="writeFrame">${writeFrames()}</div>
 <h3 class="zLabel">额外要求（选填）</h3><textarea id="writeWish" maxlength="2000" rows="4" aria-label="额外要求" placeholder="例如：保留对白，动作慢一点，多用近景">${esc((one?one.direction:plan.direction)||'')}</textarea></div>`,btn('close','取消','soft')+btn('writeGo',ico('spark')+'开始写','solid'))
}
// 这个模型能选的画幅；换了模型，原来那种没有就落到横屏
function writeFrames(){
 const r=usual(state.boot?.libtvModels?.find(m=>m.name===writing.model)).ratios;writing.ratio=pickKey(r,writing.ratio)||pickKey(r,'16:9')||Object.keys(r)[0]
 return frameShapes(Object.keys(r),writing.ratio,v=>`data-act="writeShape:${esc(v)}"`)
}
function writeShape(v){writing.ratio=v;$('writeFrame').innerHTML=writeFrames()}
function writeFor(m){writing.model=m;$('writeFrame').innerHTML=writeFrames();for(const b of $('box').querySelectorAll('[data-act^="writeFor:"]'))b.setAttribute('aria-checked',b.dataset.act==='writeFor:'+m);$('writeNote').innerHTML=pickNote(profile.choices.find(c=>c.model===m))}
async function writeGo(){
 const {list,model,ratio}=writing,choice=profile.choices.find(c=>c.model===model),wish=$('writeWish').value.trim(),alone=list.length===1
 if(alone)list[0].direction=wish;else plan.direction=wish
 aimSet(model)
 close();if(plan.pending)return toast('正在写别的段落，写完就能接着写。')
 const go=auto={epoch:state.epoch,ids:list.map(p=>p.id),tries:0,choice,direction:alone?'':wish}
 // 视频页跟着用同一个模型；用火山方舟的，写 Seedance 时不动它
 if(!libtv()&&kin(online()?chan.model:'即梦')===kin(model)){if(chan.ratio!==ratio)await changeChannel({ratio})}
 else if(online()&&!libtv()&&modelsOf().some(m=>kin(m.name)===kin(model)))await changeChannel({model:modelsOf().find(m=>kin(m.name)===kin(model)).name,ratio})
 else if(chan.model!==model||!libtv())await changeChannel({provider:'libtv',model,ratio})
 else if(chan.ratio!==ratio)await changeChannel({ratio})
 if(auto===go)await writeNext()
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
  const r=await rpc('start',{parts:go.map(p=>({id:p.id,number:plan.parts.indexOf(p)+1,text:p.text,direction:p.direction,revision:p.revision,items:p.items.filter(t=>t.kind!=='audio').map(({id,group,modified,size})=>({id,group,modified,size}))})),provider:'libtv',libtvModel:auto.choice.model,key:auto.choice.key,skill:auto.choice.skill,direction:auto.direction,quality:chan.resolution,ratio:chan.ratio,confirmed:true})
  plan.pending={id:r.id,parts:go.map(p=>p.id)};persist();paint();watchWriting()
 }catch(e){auto=null;paint();throw e}
}
async function watchWriting(){
 clearTimeout(writeTimer);const job=plan.pending,epoch=state.epoch;if(!job)return
 try{
  const j=await rpc('job',{id:job.id});if(epoch!==state.epoch||job!==plan.pending)return
  if(j.state==='running'){writeTimer=setTimeout(watchWriting,2500);return}
  plan.pending=null;let got=0
  if(j.state==='ready')for(const row of j.parts){
   const p=plan.parts.find(p=>p.id===row.id),s=j.segments.find(t=>t.part===row.part)
   if(p&&s){receive(p,s);p.draft.model=j.model;p.draft.skill=j.skill;got++}
  }
  if(auto)auto.ids=auto.ids.filter(id=>!(got&&job.parts.includes(id)))
  persist();paint()
  if(got){if(auto?.ids.length)return void act(null,writeNext);auto=null;return toast('写好了 '+got+' 段，看一遍，满意就点「定稿」。')}
  const why=j.error||'没有写完，原来的提示词还在。'
  if(auto&&!/额度|登录|模型/.test(why)&&auto.tries++<1)return void act(null,writeNext) // 没写完先自动再试一次
  auto=null;toast(why,true)
 }catch(e){if(epoch===state.epoch&&plan.pending)writeTimer=setTimeout(watchWriting,6000)}
}
function receive(p,seg){
 if(written(p))p.past=[{...p.draft,time:Date.now()},...(p.past||[])].slice(0,5)
 p.draft=structuredClone(seg);for(const t of p.draft.slots){const o=p.items.find(r=>r.id===t.id);t.group=o?.group||t.kind;if(o?.asset)t.asset=o.asset;t.look=asset(t.id)?.relay?.origin?.look}
 P.label(p.draft.slots);p.stale=false;p.done=false;p.revision++
}
function previous(p){const [d,...rest]=p.past||[];if(!d)return;p.past=[...rest,...(written(p)?[{...p.draft,time:Date.now()}]:[])].slice(-5);p.draft=structuredClone(d);p.done=false;touch(p)}
// 定稿前查一遍，视频页就不会再卡住
function problem(p){
 if(!written(p))return '还没有提示词'
 if(/\{\{[^}]+\}\}/.test(p.draft.prompt))return '提示词里有素材被移走了，请改掉花括号那几处，或重写一次'
 const gone=slotsOf(p).find(t=>!usable(t));if(gone)return '「'+gone.name+'」找不到了，请换一张'
 const max=slotsOf(p).length,said=[...p.draft.prompt.matchAll(/图片\s*(\d+)/g)].map(m=>+m[1]).find(n=>n>max)
 return said?'提示词里写了「图片'+said+'」，但这一段只有 '+max+' 份资产':''
}
// 一键导入：把写好的提示词全部定稿，直接带进视频页
function importAll(){
 finish(plan.parts.filter(p=>written(p)&&!p.done&&!p.stale&&!pending(p)))
 if(!plan.parts.every(p=>p.done))return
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
const canMake=p=>p.done
const toMake=()=>plan.parts.filter(p=>canMake(p)&&!takes(p).length&&!busy(p))
async function prepare(p){
 const d=structuredClone(p.draft);if(!filmRoom())for(const t of d.slots.filter(films))dropMove(d,t.id)
 const images=d.slots.filter(t=>t.kind!=='audio').length,mode=modeOf(images);if(!mode)throw Error(chan.model+' 每段最多放 1 张图当开头画面，这一段有 '+images+' 张。请回提示词页去掉多的，或换一个模型。')
 const s=specOf(mode),slots=structuredClone(d.slots.filter(t=>t.kind!=='audio'));let prompt=d.prompt
 if(chan.sound&&(s.sound||s.voice)&&s.counts?.audio&&mode==='reference'&&talks(p)){ // 这一段有人说话、说话的人又定稿了音色，就带上，合计不超过 30 秒
  let left=30;for(const v of voicesOf(p)){const long=asset(v.id).duration||15;if(long>left||long<(s.audioMin||0)||slots.filter(t=>t.kind==='audio').length>=s.counts.audio)continue;left-=long;slots.push({...v});prompt+='\n'+plain(asset(v.id))+'说话用音频'+slots.filter(t=>t.kind==='audio').length+'的声音，只学音色和语气，不念音频里的话。'}
 }
 const segment=await rpc('apply',{...(online()&&!libtv()?{provider:chan.provider,libtvModel:chan.model,key:chan.provider+':'+chan.model}:{}),segment:{mode,slots,prompt,duration:fit(d.duration||5,s),title:titleOf(p)},quality:chan.resolution}),ids=slots.map(t=>t.id)
 return api('/api/seedance/prepare',{...channelInput(),project:state.project,videoMode:mode,prompt,duration:segment.duration,aspectRatio:!online()&&mode==='single'?'adaptive':pickKey(s.ratios,chan.ratio)||Object.keys(s.ratios)[0],resolution:chan.resolution,generateAudio:chan.sound&&s.sound,watermark:false,
  title:('第'+num(plan.parts.indexOf(p)+1)+'段 '+titleOf(p)).slice(0,60),category:'',styleProfile:'none',styleText:'',refs:mode==='reference'?ids:[],matchedIds:[],referenceExclusions:[],referenceId:mode==='single'?ids[0]:null,firstFrameId:null,lastFrameId:null,continueJobId:takeOf(p)})
}
let batch=[]
// 有参考视频、模型又收不了：先问清楚，不悄悄丢掉
let filmAsk=null
function filmWarn(list){
 const to=filmModel(),ark=!online();filmAsk={list,to}
 modal((ark?'火山方舟还传不了参考视频':esc(modelName())+' 不支持参考视频'),`<p>${list.some(p=>slotsOf(p).some(films))?'第 '+list.filter(p=>slotsOf(p).some(films)).map(p=>plan.parts.indexOf(p)+1).join('、')+' 段带了运镜的参考视频。':''}${ark?'要先在「密钥」里填好 TOS 存储，视频才传得过去。':'它只收文字'+(model()?.modes?.reference?'和图片':'')+'，视频传不过去。'}</p><p class="sub">可以换一个收得了的模型，也可以不带视频，只照提示词里写的运镜生成。</p>`,
  btn('close','取消','soft')+btn('filmSkip','不带视频，照文字生成','soft')+(to?btn('filmSwitch','换成 '+esc(to.model),'solid'):''))
}
async function ask(list,sure=false){
 if(!list.length)return
 if(!sure&&!filmRoom()&&list.some(p=>slotsOf(p).some(films)))return filmWarn(list)
 if(!await channelReady())return
 const epoch=state.epoch;batch=[];toast(chan.provider==='jimeng'?'正在把素材传给即梦要报价，还没有扣积分':'正在核对每一段的素材')
 for(const p of list){try{batch.push({p,info:await prepare(p)})}catch(e){throw Error('第 '+(plan.parts.indexOf(p)+1)+' 段：'+e.message)}if(epoch!==state.epoch)return}
 const total=batch.reduce((t,b)=>t+b.info.duration,0),one=batch[0].info,n=chan.count,price=batch.every(b=>b.info.price!=null)?batch.reduce((t,b)=>t+b.info.price,0)*n:null,left=price==null?null:info?.credits,cheap=one.provider==='libtv'&&one.model==='Wan 3.0'&&/480/.test(one.resolution)&&!one.generateAudio;batch.count=n
 modal('确认生成视频','<div class="pickRows">'+batch.map(({p,info})=>`<div class="askRow"><span class="grow"><b class="truncate">第${num(plan.parts.indexOf(p)+1)}段 · ${esc(titleOf(p))}</b><small>${info.duration} 秒${n>1?' × '+n+' 条':''} · ${esc(info.media.map(m=>asset(m.id)?plain(asset(m.id))+(m.kind==='audio'?'的声音':''):m.name).join('、')||'只用文字')}</small></span>${info.media.filter(m=>m.kind==='image').slice(0,4).map(m=>`<img src="${esc(asset(m.id)?.thumb||'')}" alt="">`).join('')}</div>`).join('')+`</div>
 <p class="askSum"><b>${batch.length*n} 条 · 共 ${total*n} 秒${price!=null?' · 最多扣 '+price+' 积分':cheap?' · 大约 '+total*n*4+' 积分':''}</b></p><p class="sub">${esc(one.resolution)}，${one.generateAudio===null?'声音由模型决定':one.generateAudio?'带声音':'不带声音'}，${esc(one.provider==='libtv'?'模型 '+one.model+'，放进画布「'+one.canvas.name+'」':one.canvas?'用'+one.canvas.name+'账号，模型 '+one.model:'火山方舟·Seedance '+one.model)}。${cheap?'积分按之前实测估算，以 LibTV 实际扣除为准。':price!=null?'这是'+esc(one.canvas.name)+'刚给的报价，涨了价就不会提交。'+(left==null?'':left<price?'<b>你还剩 '+Math.floor(left)+' 积分，不够这一次用。</b>':'你还剩 '+Math.floor(left)+' 积分。'):esc(one.costNote)}</p>`,
  btn('close','返回修改','soft')+btn('sendBatch',one.canvas?'确认扣'+(deck(one.provider)?.paid||'积分')+'，开始生成':'确认收费，开始生成','solid'))
}
async function sendBatch(){
 const go=batch;batch=[];let sent=0
 try{for(const {p,info:i} of go)for(let copy=0;copy<go.count;copy++){const job=await api('/api/seedance/submit',{token:i.token,copy,confirmCost:true,confirmLibTV:i.provider==='libtv',confirmOnline:!!i.canvas});if(p.job&&p.job!==job.id)p.last=p.job;p.job=job.id;p.scene=job.sceneId;if(!jobOf(job.id))state.jobs.push(job);if(!copy)shown[p.id]=job.id;sent++;persist()}}
 catch(e){throw Error('已提交 '+sent+' 条，后面的没有提交，也没有扣费。'+e.message)}
 finally{close();paint();poll()}
 toast('已提交 '+sent+' 条，'+(sent>2?'同时做两条，其余排队，':'')+'做好会自动出现，可以先去看别的。')
}
