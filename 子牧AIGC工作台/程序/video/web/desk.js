'use strict'
// 两张桌子共用左边的段落：「提示词」页写和定稿；「视频」页只有生成视频、资产定稿、定稿视频三样。
let desk='video',tab='make',shown={},ownVoice=null,seen=''
function resetDesk(){tab='make';shown={};for(const id of ['heading','stage','inspector'])$(id)._html=null}
const tell=data=>window.tellShell?.(data)
const tidy=t=>esc(t).replace(/^镜头用途[：:].*$/gm,'').replace(/　?时间待定\s*｜\s*/g,'　').replace(/\*\*/g,'').replace(/^#{1,6}\s*(.+)$/gm,'<b>$1</b>').replace(/\n\s*\n+/g,'\n').trim()
const picture=a=>a?.mediaType==='audio'?`<span class="note">${ico('voice')}</span>`:a?`<img loading="lazy" draggable="false" src="${esc(a.thumb)}" alt="${esc(plain(a))}">`:'<span class="note">'+ico('close')+'</span>'
// 缺图的位置：放这一类资产的小图标，点一下就打开这一类的选图窗口
const lost=new Set() // 列表里有、图却打不开的
const signOf=k=>TYPES.find(t=>t[0]===k)?.[2]||'grid'
const blank=(k,act)=>`<button type="button" data-act="${esc(act)}" class="lack${k==='audio'?' flat':''}" title="点一下选${typeName(k)}">${k==='audio'?ico('voice'):`<span class="vArt">${artIcon(signOf(k))}</span>`}<small>选${typeName(k)}</small></button>`
document.addEventListener('error',e=>{const t=e.target;if(t.matches?.('.assetTile>.preview img')&&!lost.has(t.getAttribute('src'))){lost.add(t.getAttribute('src'));paint()}},true)
const motion=a=>a.mediaType==='video'&&!!a.jobId
const others=()=>{const mine=new Set(plan.parts.map(sceneOf).filter(Boolean));return state.assets.filter(a=>motion(a)&&!mine.has(a.sceneId))}
const best=()=>state.assets.filter(a=>motion(a)&&a.approved)
function paint(){
 videoGallery.sync()
 put($('news'),scriptNews?`<p class="tip">剧本有新改动。${btn('news','按新剧本更新','tiny soft')}<span class="sub">没改动的段落会原样保留</span></p>`:'')
 paintIntake();document.body.dataset.desk=desk;paintRail();paintHeading();paintStage()
 const panel=$('inspector'),p=desk==='prompt'&&ctx?part():null
 const top=panel._part===p?panel.querySelector('.partStack')?.scrollTop:0
 const shelfTop=panel._bank===inlineBank?panel.querySelector('.inlineShelf .tiles')?.scrollTop:0
 panel._part=p
 put(panel,desk==='prompt'?assetPanel():settingsPanel())
 if(p){
  panel._bank=inlineBank
  updateScenePane(p,pending(p)||p.done)
  const shelf=panel.querySelector('.inlineShelf .tiles')
  if(shelf&&shelfTop)shelf.scrollTop=shelfTop
  const stack=panel.querySelector('.partStack')
  if(stack&&top!=null&&stack.scrollTop!==top)stack.scrollTop=top
 }
 tell({count:{parts:plan.parts.length,done:plan.parts.filter(p=>p.done).length,made:plan.parts.filter(p=>takes(p).length).length,film:plan.parts.filter(film).length}})
}
function paintRail(){
 $('galleryEntry').hidden=false
 $('galleryEntry').disabled=!state.loaded||!ctx
 const now=desk==='prompt'?writeState:makeState,done=plan.parts.filter(p=>desk==='prompt'?writeState(p)[0]==='done':film(p)).length // 正在再生成一版时，原来的定稿仍然算数
 put($('railHead'),`<div class="scriptSummary"><h2>段落 <small>${plan.parts.length||''}</small></h2>${plan.parts.length?'<span class="sub">'+(done===plan.parts.length?'全部定稿':'已定稿 '+done)+'</span>':''}</div>`)
 put($('partList'),plan.parts.map((p,i)=>{const [kind,word]=now(p);return btn('part:'+i,`<span class="no">${num(i+1)}</span><span class="grow truncate">${esc(titleOf(p))}</span><small class="st ${kind}">${word}</small>`,'entity'+(i===active&&(desk==='prompt'||tab==='make')?' current':''),titleOf(p))}).join('')||vacant('script','段落会排在这里','','','tiny'))
 $('where').hidden=desk!=='video';$('brain').hidden=$('aim').hidden=desk==='video' // 视频页不写字，用不到它们
 $('aim').querySelector('b').textContent=aimNow()[0]
 $('aim').title='提示词按 '+aimNow()[0]+' 的写法来写。生成视频用 '+deckName()+' 的 '+niceModel(modelName())
 put($('where'),whereRow());tell({deck:online()?chan.provider:''})
 const n=others().length,b=$('others');b.hidden=desk!=='video'||!n;b.querySelector('b').textContent=n;b.classList.toggle('on',tab==='others')
}
// 右上角固定两个位置：一个总按钮，一个更多。文字会变，位置不变。
function paintHeading(){
 if(videoGallery.current())return
 const p=part();let main='',title='',sub=''
 if(desk==='prompt'){
  const write=toWrite(),ready=plan.parts.filter(p=>written(p)&&!p.done&&!p.stale&&!pending(p))
  title=p?titleOf(p):'提示词';sub=p?['第 '+(active+1)+' 段',secondsOf(p)+' 秒',(online()?deckName():'火山方舟')+' · '+niceModel(modelName()),assetSummary(p)].join('　·　'):'从剧本写成生视频用的提示词'
  main=!p?'':plan.pending?btn('none','<i class="spin"></i>正在写 '+plan.pending.parts.length+' 段','soft','',true):(write.length?btn('writeAll',ico('spark')+(write.length===plan.parts.length?'自动写全部提示词（':'写剩下的（')+write.length+' 段）',ready.length?'soft':'solid','先选好用哪个模型生成视频，确认后再写'):'')+(ready.length?btn('importAll',ico('check')+(write.length?'定稿写好的（':'全部定稿，导入视频（')+ready.length+' 段）','solid','写好的提示词全部定稿，带进视频页'):'')
 }else{
  title={make:p?titleOf(p):'视频',assets:'资产定稿',films:'定稿视频',others:'其他视频'}[tab]
  sub={make:p?['第 '+(active+1)+' 段',secondsOf(p)+' 秒',makeState(p)[1]].join('　·　'):'拿定稿的提示词和资产生成视频',assets:'查看已导入的人物、道具、音色和场景',films:best().length?'共 '+best().length+' 条':'每一段挑最满意的一条',others:'没有对应到现在这些段落的视频'}[tab]
  const ready=toMake().length;main=ready>1?btn('makeAll',ico('spark')+'全部生成（'+ready+' 段）','soft','还没有视频的段落，按右边的设置一起生成'):''
 }
 put($('heading'),`<div class="titleBlock"><h1 class="truncate">${esc(title)}</h1><div class="sub truncate">${esc(sub)}</div></div>${desk==='prompt'&&p?`<div class="seg sizes" role="group" aria-label="字号">${btn('smaller','A−','',readAt<=0?'已经最小了':'字小一点',readAt<=0)}${btn('bigger','A+','',readAt>=SIZES.length-1?'已经最大了':'字大一点',readAt>=SIZES.length-1)}</div>`:''}${main}${icon('more','more','更多操作','',!state.project)}`)
}
function paintStage(){
 if(videoGallery.current())return videoGallery.paintGrid()
 const el=$('stage')
 if(!state.project||!state.loaded||!ctx)return void put(el,vacant(state.project?'wait':'script',state.project?'正在打开':'先有一个项目',state.project?'马上就好。':'点左上角的项目名，新建一个项目。'))
 if(!plan.parts.length&&(desk==='prompt'||tab==='make'))return void put(el,vacant('script','还没有剧本','可以从头写，也可以导入已有的文件。',btn('source',ico('plus')+'添加剧本','solid')))
 if(desk==='prompt')return paintWriter(el)
 const tabs=[['make','生成视频'],['assets','资产定稿 '+stills().length],['films','定稿视频 '+best().length]]
 if(put(el,'<div class="shelf"><div class="shelfbar" id="tabs"></div><div class="scroll"><div class="deskBody" id="deskBody"></div></div></div>'))seen=''
 put($('tabs'),`${tabs.map(([k,t])=>btn('tab:'+k,t,k===tab?'soft bold':'dim')).join('')}<span class="grow"></span>${btn('export',ico('import')+'打包定稿','tiny dim','把定稿的视频打包成一个文件',!best().length)}`)
 const box=$('deskBody'),where=tab+(tab==='make'?part().id:'');if(seen!==where){seen=where;box.parentElement.scrollTop=0}
 if(tab==='make')return paintMake(box)
 if(tab==='assets')put(box,assetWall());else filmWall(box,tab==='films'?best().sort((a,b)=>order(a)-order(b)):others())
}
const order=a=>{const i=plan.parts.findIndex(p=>sceneOf(p)===a.sceneId);return i<0?999:i}

// ---- 提示词页 ----
// 这一段包含的镜头，在剧本页画好的预演分镜
const shotNo=n=>String(n).replace(/^0+(?=\d)/,'').toUpperCase()
const boardsOf=p=>{const have=new Set([...p.text.matchAll(/^[#*\s]*镜头?\s*(\d+[A-Za-z]?)/gm)].map(m=>shotNo(m[1])));return boards.filter(b=>have.has(shotNo(b.shot)))}
function paintWriter(el){
 const p=part(),d=p.draft,now=pending(p),lock=now||p.done,late=lateItems(p)
 put(el,`<div class="writerDesk"><div class="leftSide scroll" id="leftSide">
 <section id="boardPane"><div class="paneHead"><h3>预演分镜</h3><span class="grow"></span>${btn('go:script','去剧本页','tiny dim')+btn('importBoards','补充预演图','tiny soft','仅本段',removalBusy(p)||p.done)}</div><div id="shotBoards"></div></section>
 <section class="scriptCard"><div class="paneHead"><h3>本段剧本</h3><span class="sub truncate grow">只改这里，剧本页不变</span>${btn('editShot',ico('pen')+'编辑本段','soft','只改这一段，剧本页的原文不动',removalBusy(p))}</div><div class="copyable" id="scriptText"></div></section></div>
 <section class="promptSide"><div class="paneHead" id="promptHead"></div><div id="promptNote"></div><textarea id="promptText" aria-label="这一段的视频提示词" maxlength="20000" placeholder="点「写提示词」，会按左边的剧本和右边的资产写好。也可以自己写。"></textarea><div id="promptFoot"></div></section></div>`)
 const pics=[...new Map([...boardsOf(p),...(p.shotBoards||[])].map(b=>[b.key,b])).values()]
 $('boardPane').hidden=false
 put($('shotBoards'),pics.length?`<div class="boards ${pics.length>1?'many':''}">${pics.map(b=>`<button type="button" data-act="board:${b.key}" title="看大图"><img src="/board/${b.key}/small" alt="镜${esc(b.shot)}" loading="lazy"><span class="truncate">镜${esc(b.shot)}　${esc(b.name)}</span></button>`).join('')}</div>`:'')
 if(put($('scriptText'),tidy(p.text)))$('leftSide').scrollTop=$('scriptText').scrollTop=0
 const secs=specOf(modeOf(slotsOf(p).filter(t=>t.kind!=='audio').length)||'text'),n=d?.duration||secondsOf(p),list=secs.seconds?.length?secs.seconds:Array.from({length:Math.min(secs.max,60)-secs.min+1},(_,i)=>secs.min+i)
 put($('promptHead'),`<h3>视频提示词</h3>${written(p)?`<span class="fits truncate" title="${d.model?'按 skill「'+esc(saySkill(d.skill||''))+'」写，适用于 '+esc(sayModel(d.model)):'这一段是自己写的，或写得比较早，没有记下模型'}">${d.model?'适用 '+esc(sayModel(d.model)):'未标明模型'}</span>`:''}<span class="grow"></span><label class="secs" title="这一段的时长"><select id="seconds" aria-label="时长" ${lock?'disabled':''}>${(list.includes(n)?list:[...list,n].sort((a,b)=>a-b)).map(t=>`<option value="${t}" ${t===n?'selected':''}>${t} 秒</option>`).join('')}</select></label>`)
 const moved=changedLook(p),why=now?'<i class="spin"></i>正在写这一段，可以先看别的段。':late.length?`${esc(late.map(t=>t.name.replace(/ · .*/,'')).join('、'))} 刚定稿，要用在这一段吗？${btn('late','加进来','tiny soft')}${btn('lateNo','不用','tiny dim')}`:otherModel(d)&&!p.done?`这一段是为 ${esc(sayModel(d.model))} 写的，视频页现在选的是 ${esc(sayModel(modelName()))}，建议重写一次。`:moved.length?`${esc(moved.map(t=>plain(t).replace(/ · .*/,'')).join('、'))} 换了新的定稿图，这段文字写的还是原来的样子。样子变了就重写一次。${btn('lookOk','不用改','tiny dim')}`:p.stale?'剧本、场景或资产有变化，请核对或重写提示词。':''
 const notes=[voicePlan(p).note,...(written(p)?dialogueCheck(p,d.prompt):[])].filter(Boolean).map(esc).join(' · ')
 put($('promptNote'),(notes?'<p class="sub" style="white-space:normal">'+notes+'</p>':'')+(why?`<p class="tip">${why}</p>`:''))
 const t=$('promptText');if(t.value!==(d?.prompt||''))t.value=d?.prompt||'';t.readOnly=lock;t.classList.toggle('locked',p.done)
 if(!$('writeActs'))put($('promptFoot'),'<div class="row" id="writeActs"></div>')
 const copyButton=btn('copy',ico('copy')+'复制提示词','soft','',!written(p))
 const actions=p.done?`<span class="ok">${ico('check')}已定稿，视频页会用这一版</span>${btn('write',ico('spark')+'重写','soft','按剧本和资产重新写一版，写好后要再定稿；现在这一版会留着，能换回来',!!plan.pending)}${btn('reopen',ico('pen')+'手动修改','soft','自己改字，改完再定稿',now)}`
  :`${p.past?.length?btn('previous',written(p)?'换回上一版':'用原来的提示词','dim',written(p)?'再点一次可以换回来':'切分以前写好的那一版，拿来自己改',now):''}${btn('write',ico('spark')+(written(p)?'重写':'写提示词'),written(p)?'soft':'solid','先选好用哪个模型生成视频，确认后再写',!!plan.pending)}${btn('finish',ico('check')+'定稿这一段','soft','定稿后，视频页就用这一版',!written(p)||now)}`
 put($('writeActs'),copyButton+`<div class="line promptActions">${actions}</div>`)
}
// 侧栏直接勾选已有资产，单击即保存，不影响项目资产库中的原文件和分类。
let inlineBank=null
function openInlineAssets(filter=''){
 const p=part()
 if(!p||p.done||pending(p))return
 inlineBank=inlineBank?.part===p&&inlineBank.filter===filter?null:{part:p,filter,limit:36}
 paint()
 const scroller=$('inspector').querySelector('.stack')
 if(scroller)scroller.scrollTop=0
}
function inlineReference(id){
 const p=part(),a=asset(id)
 if(!a||p!==inlineBank?.part||pending(p)||p.done)return
 const old=p.items.find(t=>t.id===id)
 if(old)return ACTS.drop(id)
 changeItems(p,[...p.items,P.ref(a)])
}
function inlineShelf(p){
 const bank=inlineBank
 const list=finals(bank.filter).filter(a=>P.group(a)!=='move'),used=new Set(p.items.map(t=>t.id))
 const tabs=[['','全部'],...TYPES].map(([k,name])=>btn('inlineFilter:'+k,name,'tiny '+(bank.filter===k?'solid':'dim'))).join('')
 const tiles=list.slice(0,bank.limit).map(a=>`<button type="button" class="assetTile" aria-pressed="${used.has(a.id)}" title="${esc(plain(a))}" data-act="inlineRef:${esc(a.id)}">${picture(a)}<span class="truncate">${esc(plain(a))}</span>${used.has(a.id)?'<i>'+ico('check')+'</i>':''}</button>`).join('')
 return `<div class="inlineShelf"><div class="row"><h3>项目资产</h3>${icon('inlineBank','close','收起项目资产','mini dim')}</div><div class="bankFilters">${tabs}</div>
 ${tiles?'<div class="tiles">'+tiles+'</div>':'<p class="sub">还没有可选的'+typeName(bank.filter)+'资产</p>'}
 ${list.length>bank.limit?btn('inlineMore','显示更多','tiny soft'):''}</div>`
}
function assetPanel(){
 const p=part();if(!p||!ctx){inlineBank=null;return '<div class="railhead"><h2>本段资产</h2></div>'}
 const now=pending(p)||p.done,lack=now?[]:(p.draft?.missing||p.gaps||[]).filter(w=>!voiceMissing(p,w))
 if(now||inlineBank?.part!==p)inlineBank=null
 const busy=now||studio.importing
 const group=inlineBank?.filter||''
 const actions=now?'':icon('partFiles',group==='audio'?'voice':'picture','导入'+(typeName(group)||'图片'),'dim',busy)
  +icon('partFolder','folder','导入'+typeName(group)+'文件夹','dim',busy)
  +btn('matchHere',ico('spark')+'AI配图','tiny soft','重新匹配本段',busy)
 const floors=TYPES.map(([k,name,sign])=>{
  const mine=p.items.filter(t=>t.group===k)
  const moves=k==='scene'?p.items.filter(t=>t.group==='move'):[]
  const choosing=inlineBank?.filter===k
  const count=k==='scene'&&!mine.length&&sceneTextOn(p)?'文字':mine.length
  const tools=now?'':btn('partFiles:'+k,'导入','tiny dim','从本机添加'+name+(k==='audio'?'':'图'),busy)
   +btn('inlineGroup:'+k,ico(choosing?'check':'plus')+(choosing?'完成':'选择'),'tiny '+(choosing?'solid':'soft'),'从项目资产中选择'+name,busy)
  return `<section class="assetFloor" data-asset-group="${k}" aria-labelledby="floor-${k}">
   <div class="floorHead"><h3 id="floor-${k}">${ico(sign)}${name}<small>${count}</small></h3>${tools}</div>
   ${mine.length?`<div class="tiles ${k==='audio'?'voices':''}">${mine.map(t=>assetTile(p,t,now)).join('')}</div>`:''}
   ${k==='scene'?'<div id="locationPane"></div>':''}
   ${moves.length?`<div class="moveRefs"><h4>运镜参考</h4><div class="tiles">${moves.map(t=>assetTile(p,t,now)).join('')}</div></div>`:''}
  </section>`
 }).join('')
 return `<div class="railhead partHead"><h2>本段资产${p.items.length?`<small>${p.items.length}份</small>`:''}</h2>${actions}</div>
 <div class="scroll stack partStack">${inlineBank?inlineShelf(p):''}
 ${floors}
 ${upstreamNotes(p)}${lack.length?`<details class="noRefs"><summary>有 ${lack.length} 处要看一眼</summary><ul>${lack.map(t=>`<li>${esc(t)}</li>`).join('')}</ul></details>`:''}</div>`
}
function assetTile(p,t,lock){
 const u=usable(t),a=u&&!lost.has(u.thumb)?u:null,slot=slotsOf(p).find(x=>x.id===t.id)
 if(t.kind==='audio')return `<div class="voiceRow">${a?icon('hear:'+t.id,ownVoice===t.id?'pause':'play','试听'):icon('fix:'+t.id,'voice','声音找不到了，点一下重新选','mini')}<span class="grow truncate">${esc(a?plain(a):t.name)}</span>${icon('drop:'+t.id,'close','这一段不用它','mini dim',lock)}</div>`
 return `<div class="assetTile ${written(p)&&!slot?'unused':''}">${a?btn('look:'+t.id,picture(a),'preview','放大查看'):blank(t.group,'fix:'+t.id)}${slot?`<span class="tag">${esc(slot.label)}</span>`:''}${lock?'':icon('drop:'+t.id,'close','这一段不用它','mini drop')}<span class="truncate">${esc(a?plain(a):t.name)}</span>${!a?'<small>文件不可用</small>':written(p)&&!slot?'<small>本稿未引用</small>':''}</div>`
}
let picked=new Set(),fixing=null

function picker(k,fix=null,keep=null){
 const p=part(),name=typeName(k),available=finals(k)
 if(!p||!name)return
 fixing=fix;picked=keep||new Set(p.items.filter(t=>t.group===k&&t.id!==fix&&usable(t)).map(t=>t.id))
 const empty=!available.length||fix&&available.every(a=>picked.has(a.id))
 const title=(fix?'替换':'选择')+name+(k==='audio'?'':'参考图')
 const add=btn('intakePics',ico(k==='audio'?'voice':'picture')+'导入'+name,'soft')+btn('intakeFolder',ico('folder')+'导入文件夹','soft','将文件夹中的素材导入'+name+'分类')
 const info=k==='audio'?'支持MP3、WAV音频，可直接拖入。':'可拖入或粘贴'+name+'图片，也可以导入整个'+name+'文件夹。'
 const head=empty?'':`<div class="partActions"><span class="sub grow">${fix?'选择一份新资产，替换缺失的'+name:'点击选中，再次点击取消'}</span>${add}</div>`
 const list=empty?vacant(signOf(k),!available.length?'还没有'+name+'资产':'已用上全部'+name+'资产',info,add,'small'):
  `<div class="tiles pickTiles ${k==='audio'?'voices':''}">${available.map(a=>`<button type="button" class="assetTile" data-toggle="${esc(a.id)}" aria-pressed="${picked.has(a.id)}">${picture(a)}<span class="truncate">${esc(plain(a))}</span></button>`).join('')}</div>`
 modal(title,`<div id="partPicker" data-group="${k}">${head}${list}</div>`,
  btn('close','取消','soft')+(empty?'':btn('picked:'+k,fix?'确认替换':'使用所选资产','solid')),'partPickerDialog')
}
// 缺的那一份换成新选的：图片编号不变，提示词里的「图片1」不会错位
function refill(p,old,k){
 const id=[...picked].find(id=>!p.items.some(t=>t.id===id&&t.id!==old&&usable(t)));if(!id)return false
 const was=[...p.items,...slotsOf(p)].find(t=>t.id===old),now=P.ref(asset(id),k),other=was.asset!==now.asset
 for(const list of [p.items,slotsOf(p)])for(const t of list)if(t.id===old){const label=t.label;Object.assign(t,now);if(label)t.label=label}
 lost.delete(asset(id).thumb);p.manual=true;if(other&&k!=='audio'&&written(p)){p.stale=true;p.done=false;toast('换好了。提示词写的还是原来那张，建议重写一次再定稿。')}
 return true
}
function takePicked(k){
 const p=part(),fix=fixing;if(pending(p)&&k!=='audio')return toast('这一段正在写，写完再换。')
 if(fix&&[...p.items,...slotsOf(p)].some(t=>t.id===fix)&&!refill(p,fix,k))return toast('先点选一'+(k==='audio'?'段声音':'张图')+'。')
 fixing=null
 const rest=p.items.filter(t=>t.group!==k||!usable(t)&&!picked.has(t.id)),keep=[...picked].map(id=>p.items.find(t=>t.id===id&&usable(t))||P.ref(asset(id),k));close();if(k==='audio'){p.skip=[...new Set([...(p.skip||[]),...finals('audio').map(a=>a.relay.origin?.assetId)])].filter(id=>!keep.some(t=>t.asset===id));p.items=[...rest,...keep];return touch(p)}changeItems(p,[...rest,...keep])}

// ---- 视频页 ----
const since=j=>{const s=Math.max(0,Math.round((Date.now()-new Date(j.confirmedAt||j.created))/1000));return s<60?'刚开始':'已用 '+Math.floor(s/60)+' 分钟'}
const spec=j=>[j.duration+' 秒',String(j.resolution||'').toUpperCase(),j.generateAudio===false?'无声':''].filter(Boolean).join(' · ')
// 像访达的「画廊」：上面一个大画面，能直接放、直接定稿；下面一排缩略图，点哪条看哪条，正在做的也排在里面。
let reelIds=[],reelAt='',reelNow='' // 左右方向键用
const DONE_WORD={needs_input:'还没取回',failed:'没有生成成功'}
const itemOf=(a,name)=>({id:a.jobId||a.id,a,j:jobOf(a.jobId),name})
function reel(box,items,where){
 if(put(box,'<div class="reel"><div id="film"></div><div class="row" id="filmBar"></div><div id="strip" role="group" aria-label="全部视频"></div></div><div id="usedPrompt"></div>'))$('strip').onwheel=e=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)&&$('strip').scrollWidth>$('strip').clientWidth&&e.shiftKey)$('strip').scrollLeft+=e.deltaY}
 const now=items.find(t=>t.id===shown[where])||items.find(t=>t.a?.approved)||items.find(t=>t.a)||items[0],{a,j}=now
 const live=!a&&LIVE.has(j.status),why=!a&&(DONE_WORD[j.status]||'没有提交')
 put($('film'),a?`<video class="preview" controls playsinline preload="metadata" poster="${esc(a.thumb)}" src="${esc(a.url)}"></video>`
  :`<div class="slot vacant">${live?'<i class="spin big"></i>':`<span class="vArt">${artIcon('video')}</span>`}<b>${live?j.status==='queued'?'排队中':'正在生成':why}</b><p>${esc(live?j.status==='queued'?'前面的做完就轮到它，可以先看别的。':(j.message||'正在核对进度')+' · '+since(j):j.error||(j.status==='needs_input'?'可能已经做好了，取回不会重复扣费。':j.status==='failed'?'可以直接再生成一次。':'这一次没有扣费。'))}</p></div>`)
 put($('filmBar'),`<span class="grow truncate"><b>${esc(now.name)}</b><small>${esc([j?.model,j?spec(j):''].filter(Boolean).join(' · '))}</small></span>`+(a?`${icon('take:'+a.id,'more','更多操作')}<a class="button soft" href="/download?project=${esc(state.project)}&asset=${esc(a.id)}" download>${ico('import')}下载</a>${a.approved?btn('unapprove:'+a.id,ico('check')+'已定稿','tint','点一下删除定稿'):btn('approve:'+a.id,'定稿这条','solid','这一段就用这条')}`
  :live?'':j.status==='needs_input'?btn('resume:'+j.id,'取回视频','solid'):btn('record:'+j.id,'查看记录','soft')+btn('hide:'+j.id,'移除','dim')))
 const el=$('strip'),left=el.scrollLeft
 const drew=put(el,items.map(t=>`<button type="button" data-act="show:${esc(t.id)}" class="frame${t===now?' on':''}" aria-pressed="${t===now}" title="${esc(t.name)}"><span class="pic">${t.a?`<img draggable="false" src="${esc(t.a.thumb)}" alt="">`:LIVE.has(t.j.status)?'<i class="spin"></i>':ico('close')}${t.a?.approved?'<b class="tag done">已定稿</b>':''}</span><small class="truncate">${esc(t.a?t.name:LIVE.has(t.j.status)?t.j.status==='queued'?'排队中':'生成中':DONE_WORD[t.j.status]||'没有提交')}</small></button>`).join(''))
 if(drew){el.scrollLeft=left;if(reelNow!==where+now.id)el.querySelector('.on')?.scrollIntoView({block:'nearest',inline:'nearest'})}
 reelIds=items.map(t=>t.id);reelAt=where;reelNow=where+now.id
}
const grabbingFrame=new Set()
async function usePreviousFrame(){
 const p=part(),src=previousVideo(p),stamp=ownerStamp()
 if(!p||!src||grabbingFrame.has(p))return
 const valid=()=>inHere(stamp)&&plan.parts.includes(p)&&previousVideo(p)?.id===src.id&&previousVideo(p)?.modified===src.modified
 const attach=a=>{
  if(!a||!valid())throw Error('原视频或项目已变化，请重新选择。')
  p.continuity={id:a.id,size:a.size,modified:a.modified,video:src.id,stamp:src.modified};touch(p)
 }
 const name='接戏-'+src.id.slice(0,20)+'-'+Math.round(src.modified*1000)+'.jpg'
 const old=state.assets.find(a=>a.sourceKind==='continuity'&&a.filename===name)
 if(old)return attach(old)
 const player=document.createElement('video')
 grabbingFrame.add(p);player.muted=true;player.playsInline=true;player.preload='auto'
 try{
  toast('正在本机提取上一段的结尾画面')
  const wait=event=>new Promise((yes,no)=>{
   const cleanup=()=>{clearTimeout(timer);player.removeEventListener(event,done);player.removeEventListener('error',bad)}
   const done=()=>{cleanup();yes()},bad=()=>{cleanup();no(Error('无法读取上一段画面，原片未变。请确认片段可以播放。'))}
   const timer=setTimeout(bad,14000)
   player.addEventListener(event,done);player.addEventListener('error',bad)
  })
  const loaded=wait('loadedmetadata');player.src=src.url;player.load();await loaded
  if(!Number.isFinite(player.duration)||player.duration<=0)throw Error('上段视频时长不可读')
  const seek=wait('seeked')
  player.currentTime=Math.max(.001,player.duration-1/Math.max(12,Number(src.fps)||25))
  await seek
  if(!valid())return
  if(!player.videoWidth||!player.videoHeight)throw Error('结尾帧读取失败，请重新选择')
  const canvas=document.createElement('canvas')
  const scale=Math.min(1,1920/Math.max(player.videoWidth,player.videoHeight))
  canvas.width=Math.round(player.videoWidth*scale);canvas.height=Math.round(player.videoHeight*scale)
  canvas.getContext('2d').drawImage(player,0,0,canvas.width,canvas.height)
  const data=canvas.toDataURL('image/jpeg',.94).split(',')[1]
  const r=await api('/api/import',{project:stamp.project,name,data,sourceKind:'continuity'})
  if(!valid())return
  await library(true)
  if(valid())attach(asset(r.asset))
 }finally{grabbingFrame.delete(p);player.removeAttribute('src');player.load()}
}
function continuityPanel(p){
 const v=voicePlan(p),q=quoted(p.text)
 // 生成之前值得看一眼的事，一行一件；没有就不出这张卡
 const line=(k,t)=>'<div class="lookRow"><b>'+k+'</b><span>'+t+'</span></div>';let html=''
 const differences=p.draft?.prompt?dialogueCheck(p,p.draft.prompt):[]
 if(differences.length)html+=differences.map(t=>'<p class="tip">'+esc(t)+'</p>').join('')
 if(q.length)html+=line('台词',q.map(t=>'「'+esc(t)+'」').join('　'))
 if(v.note)html+=line('声音',esc(v.note))
 const props=v.visuals.filter(t=>t.group==='prop').map(t=>t.name.replace(/[_ ·-]*(道具四视图|单体特写).*$/,''))
 if(props.length)html+=line('道具',esc(props.join('、'))+'。留意正反面、位置，和动作前后的样子'+(/表盘|怀表|手表|秒针/.test(p.text)?'，还有指针指在几点':''))
 if(plan.parts.indexOf(p)>0||p.continuity){
  const prev=previousVideo(p),ref=continuitySource(p)
  html+='<div class="row" style="margin-top:10px;flex-wrap:wrap">'+
   (ref?'<img src="'+esc(ref.thumb)+'" alt="上段结尾" style="width:96px;max-height:96px;object-fit:contain">':'')+
   '<span class="grow sub">'+(ref?'已经接上一段的最后一帧，人物和东西的位置会连上':p.continuity?'接上一段用的那张图不能用了，更新或取消':prev?'想和上一段连着演，可以接上它的最后一帧':'想和上一段连着演，先把上一段生成好并定稿')+'</span>'+
   (prev&&!ref?btn('linkEnd',p.continuity?'换成最新的':'接上一段的最后一帧','soft tiny'):'')+
   (p.continuity?btn('unlinkEnd','不接了','dim tiny'):'')+'</div>'
 }
 return html&&'<section class="card lookCard"><h3>生成前看一眼</h3>'+html+'</section>'
}
function paintMake(box){
 const p=part(),items=[...liveOf(p),...badOf(p)].map(j=>({id:j.id,j,name:'第 '+j.version+' 版'})).concat(takes(p).map(a=>itemOf(a,'第 '+(a.version||1)+' 版'))).sort((x,y)=>(y.j?.version||y.a.version||0)-(x.j?.version||x.a.version||0))
 if(items.length)reel(box,items,p.id)
 else put(box,`<div class="slot vacant"><span class="vArt">${artIcon(p.done?'video':'script')}</span><b>${p.done?'还没有视频':'这一段的提示词还没定稿'}</b><p>${p.done?'会用定稿的提示词和'+esc(assetSummary(p))+'，生成'+secondsOf(p)+' 秒的视频。在右边选好设置，点「生成」。':written(p)?'提示词写好了，看一遍再定稿。':'先按剧本写好提示词。'}</p>${p.done?'':`<div class="line">${btn('go:prompt','去定稿提示词','solid')}</div>`}</div><div id="usedPrompt"></div>`)
 put($('usedPrompt'),continuityPanel(p)+`${slotsOf(p).length?`<section class="card"><h3>画面参考 <small>${slotsOf(p).length}</small></h3><div class="tiles small">${slotsOf(p).map(t=>assetTile(p,t,true)).join('')}</div></section>`:''}
 <section class="card"><div class="row"><h3>提示词</h3><span class="grow"></span>${p.done?btn('go:prompt','修改','tiny dim'):''}</div>${p.done?`<p class="copyable promptRead">${esc(p.draft.prompt)}</p>`:'<p class="sub">还没有定稿。</p>'}</section>`)
}
function assetWall(){
 const has=TYPES.filter(([k])=>finals(k).length) // 没有定稿的那一类，不摆空楼层
 if(!has.length)return vacant('person','还没有参考资产','导入或粘贴人物、场景和道具图片。',btn('assets','导入参考资产','solid'))
 return has.map(([k,name,sign])=>{
  const list=finals(k)
  return `<section class="wall"><div class="row"><h3>${ico(sign)}${name} <small>${list.length}</small></h3><span class="grow"></span>${btn('assets','管理参考资产','tiny dim')}</div><div class="${k==='audio'?'voices':'tiles'}">${list.map(a=>{
   const used=plan.parts.map((p,i)=>p.items.some(t=>t.id===a.id)?i+1:0).filter(Boolean),use=`<small class="sub truncate">${used.length?'用在第 '+used.join('、')+' 段':'还没有段落用它'}</small>`
   return k==='audio'?`<div class="voiceRow">${icon('hear:'+a.id,ownVoice===a.id?'pause':'play','试听')}<span class="grow truncate">${esc(plain(a))}</span>${use}</div>`:`<div class="assetTile">${btn('look:'+a.id,picture(a),'preview','放大查看')}<span class="truncate">${esc(plain(a))}</span>${use}</div>`}).join('')}</div></section>`}).join('')
}
function filmWall(box,list){
 if(!list.length)return put(box,vacant('video','还没有定稿视频','在「生成视频」里挑最满意的一条，点「定稿这条」，就会按段落顺序排在这里。'))
 reel(box,list.map(a=>{const i=plan.parts.findIndex(p=>sceneOf(p)===a.sceneId);return itemOf(a,i>=0?'第'+num(i+1)+'段 · '+titleOf(plan.parts[i]):a.name)}),tab);put($('usedPrompt'),'')
}
// 一段只留一条定稿；换一条，原来那条自动退下来
async function approve(id){
 const a=asset(id),p=plan.parts.find(p=>sceneOf(p)&&sceneOf(p)===a.sceneId)
 await api('/api/asset/approve',{project:state.project,asset:id,confirm:true})
 for(const o of p?takes(p):[])if(o.approved&&o.id!==id)await api('/api/asset/unapprove',{project:state.project,asset:o.id})
 await library(true);toast(plan.parts.length&&plan.parts.every(film)?'全部段落都定稿了，可以点「打包定稿」。':'已定稿，可以在「定稿视频」里看。')
}

// “详情”只按成片的任务编号取数，不读取当前段落的提示词和配图。
async function record(id,clip='',back=null){
 const project=state.project,epoch=state.epoch,query=new URLSearchParams({project,job:id})
 if(clip)query.set('clip',clip)
 const footer=(back?btn('recordBack',ico('left')+'返回视频','soft'):'')+btn('close','完成','solid')
 modal('生成记录','<div id="clipLoading" class="sub" role="status">正在读取生成记录…</div>',footer,'clipRecord',back)
 const token=$('clipLoading'),box=$('box')
 const bindBack=()=>{const b=box.querySelector('[data-act=recordBack]');if(b)b.onclick=e=>{e.stopPropagation();back()}}
 bindBack()
 const here=()=>epoch===state.epoch&&box.open&&token===$('clipLoading')
 let j
 try{j=await api('/api/clip-record?'+query)}catch(e){
  if(here())token.textContent=e.message||'暂时无法读取生成记录。'
  return
 }
 if(!here())return
 const text=j.submittedPrompt||j.prompt||'',media=j.media||[],version=j.version||asset(clip)?.version
 const row=(k,v)=>v?'<div><span>'+k+'</span><b class="copyable">'+esc(v)+'</b></div>':''
 const spec=[j.duration?j.duration+'秒':'',j.resolution,j.aspectRatio,j.generateAudio==null?'':j.generateAudio?'带声音':'无声'].filter(Boolean).join(' · ')
 const model=[j.provider==='libtv'?'LibTV':j.canvasName||'火山方舟',j.actualModel||j.model].filter(Boolean).join(' · ')
 const tile=(m,i)=>{
  const src='/clip-medium?'+esc(query.toString())+'&amp;index='+i
  const role=({first_frame:'首帧',last_frame:'尾帧'})[m.role]
  const label=[m.label||({image:'图片',audio:'音频',video:'视频'})[m.kind]+(i+1),role].filter(Boolean).join(' · ')
  const name=esc(m.name||label)
  const card=m.kind==='audio'?'<audio controls preload="metadata" src="'+src+'"></audio>':m.kind==='video'?'<video controls playsinline preload="metadata" src="'+src+'"></video>':
   '<button type="button" class="clipZoom" aria-expanded="false" title="放大查看" aria-label="查看'+name+'"><img alt="'+name+'" src="'+src+'&amp;thumb=1" data-full="'+src+'"></button>'
  return '<figure class="clipInput '+(m.kind==='audio'?'sound':'')+'"><div class="clipMedia">'+card+'</div><figcaption><b>'+esc(label)+'</b><span title="'+name+'">'+name+'</span></figcaption></figure>'
 }
 const refs=media.length?'<div class="clipRefs">'+media.map(tile).join('')+'</div>':'<p class="sub">'+(j.recorded?'这次生成没有使用参考资产。':'旧记录未保存参考资产信息。')+'</p>'
 const actions=(j.provider==='libtv'?btn('canvasOpen:'+id,'打开画布','soft'):'')+footer
 modal('生成记录'+(version?' · 第'+version+'版':''),
  (j.title?'<p class="clipTitle copyable">'+esc(j.title)+'</p>':'')+(j.error?'<p class="tip">'+esc(j.error)+'</p>':'')+
  '<section class="clipCard"><div class="row"><h3>'+ico('layers')+'生成时的参考资产'+(media.length?' <small>'+media.length+'份</small>':'')+'</h3></div>'+refs+'</section>'+
  '<section class="clipCard"><div class="row"><h3 class="grow">'+ico('doc')+(j.submittedPrompt?'实际提交的提示词':'生成时的提示词')+'</h3>'+
  (text?'<button type="button" class="clipCopy soft">'+ico('copy')+'复制提示词</button>':'')+'</div><p class="clipWords copyable">'+esc(text||'这条记录没有保存提示词。')+'</p></section>'+
  '<section class="clipCard clipFacts">'+row('平台与模型',model)+row('画布',j.provider==='libtv'&&j.canvasName)+row('视频规格',spec)+row('实际消耗',j.spent!=null?j.spent+' '+(deck(j.provider)?.paid||''):'')+row('任务编号',j.remoteTaskId)+'</section>',
  actions,'clipRecord',back)
 bindBack()
 const copy=box.querySelector('.clipCopy')
 if(copy)copy.onclick=()=>act(copy,async()=>{
  if(typeof nativeStudioCall==='function')await nativeStudioCall('copy',{text})
  else await navigator.clipboard.writeText(text)
  toast('提示词已复制')
 })
 for(const m of box.querySelectorAll('.clipMedia img,.clipMedia video,.clipMedia audio')){
  const host=m.closest('.clipMedia')
  const lost=()=>{host.textContent='原素材已移动、变更或无法读取';host.classList.add('lost')}
  m.addEventListener('error',lost,{once:true})
  if(m.error||m.tagName==='IMG'&&m.complete&&!m.naturalWidth){lost();continue}
  if(m.tagName!=='IMG')continue
  const b=m.closest('button'),card=b.closest('figure')
  b.onclick=()=>{
   const zoom=card.classList.toggle('large')
   b.setAttribute('aria-expanded',String(zoom));b.title=zoom?'收起图片':'放大查看'
   if(zoom)m.src=m.dataset.full
   card.scrollIntoView({block:'nearest'})
  }
 }
}
const player=new Audio();player.onended=player.onpause=()=>{ownVoice=null;paint()}
function hear(id){const same=ownVoice===id;player.pause();if(same)return;player.src=asset(id).url;ownVoice=id;player.play().catch(()=>{ownVoice=null;toast('这段声音打不开。',true);paint()});paint()}

for(const [id,name] of [['galleryEntry','grid'],['others','grid'],['folder','folder'],['placeSet','sliders'],['aim','film'],['brain','spark']])$(id).insertAdjacentHTML('afterbegin',ico(name))

// 复用总工作台的右键菜单。只接管段落行，文字编辑和素材右键仍走原来的菜单。
$('partList').addEventListener('contextmenu',e=>{
 const row=e.target.closest('button[data-act^="part:"]')
 if(!row)return
 e.preventDefault();e.stopPropagation();pop()
 const i=Number(row.dataset.act.slice(5)),p=plan.parts[i]
 if(!p||!ctx)return
 const name='第'+(i+1)+'段 · '+titleOf(p)
 const askRemove=()=>{
  if(plan.parts[i]!==p)return toast('段落已变化，请重新选择。')
  if(removalBusy(p))return toast('这段正在写提示词或生成视频，请等任务结束后再删除。')
  modal('删除第'+(i+1)+'段？',
   '<p><b>'+esc(titleOf(p))+'</b></p><p>这段的文案、提示词和配图关系会从项目中移除。素材原件和已生成的视频都会保留。</p>'+
   '<p class="sub">成果文件夹会按新段落顺序更新。切换项目或退出前，可在「更多操作」里撤销最近一次删除。</p>',
   btn('close','取消','soft')+'<button type="button" class="soft warn" id="confirmPartRemoval">删除段落</button>','removeDialog')
  $('confirmPartRemoval').onclick=event=>act(event.currentTarget,()=>removePart(p))
 }
 window.rightMenu.open(e.clientX,e.clientY,name,[{text:'删除段落',warn:true,run:askRemove}])
})
$('partList').addEventListener('scroll',()=>window.rightMenu.shut())

// ---- 点击 ----
const ACTS={
 inlineBank:()=>inlineBank?(inlineBank=null,paint()):openInlineAssets(),
 inlineFilter:k=>{if(inlineBank&&inlineBank.filter!==k)openInlineAssets(k)},
 inlineGroup:openInlineAssets,inlineRef:inlineReference,
 inlineMore(){if(inlineBank){inlineBank.limit+=36;paint()}},
 partFiles:k=>receiveAssets('images',null,k||inlineBank?.filter||''),
 partFolder:()=>receiveAssets('folder',null,inlineBank?.filter||''),
 undoRemovePart,
 none(){},close,dismissSheet,part(v){active=+v;plan.focusId=part()?.id;persist();if(desk==='video')tab='make';paint()},
 tab(v){tab=v;paint()},others(){tab='others';paint()},go(v){close();tell({go:v})},
 more(v,b){
  const p=part(),shots=p?P.byShot(p.text).length:0,free=p&&!pending(p)&&!busy(p)
  const restore=''
  const undo=lastRemoved?btn('undoRemovePart',ico('undo')+'撤销删除段落','','恢复「'+titleOf(lastRemoved.item)+'」'):''
  pop(b,(desk==='prompt'&&p?btn('byShot',ico('layers')+'按镜头拆开本段','','仅拆开当前段落，每个镜头独立成段',shots<2||!free)+btn('join',ico('link')+'本段与下一段合并','','仅合并相邻两段',!plan.parts[active+1]||removalBusy(p)||removalBusy(plan.parts[active+1]))+btn('rematch',ico('search')+'重新匹配资产','','',!free||p.done)+btn('skillMenu',ico('sliders')+'视频模型与Skill')+'<hr>':'')+restore+undo+btn('reload',ico('view')+'刷新'))
 },
 writeAll:()=>askWrite(toWrite()),write:()=>askWrite([part()]),writeFor,writeShape,writeGo,importAll,finish(){finish([part()])},
 reopen(){part().done=false;touch(part());$('promptText').focus()},previous(){previous(part())},
 async copy(){await nativeStudioCall('copy',{text:part().draft.prompt});toast('提示词已复制'+(part().draft.model?'，适用 '+sayModel(part().draft.model):'')+'。')},
 bigger(){readSize(1)},smaller(){readSize(-1)},
 late(){const p=part();changeItems(p,[...p.items,...lateItems(p)])},lookOk(){const p=part();for(const t of changedLook(p))t.look=asset(t.id).relay.origin.look;touch(p)},lateNo(){const p=part();p.skip=[...(p.skip||[]),...lateItems(p).map(t=>t.asset)];touch(p)},
 pick:k=>picker(k),fix(v){const p=part(),t=p.items.find(t=>t.id===v)||slotsOf(p).find(t=>t.id===v);if(!t)return;if(pending(p)&&t.kind!=='audio')return toast('这一段正在写，写完再换。');picker(t.group,v)},picked:takePicked,drop(v){const p=part(),t=p.items.find(t=>t.id===v);if(t?.kind==='audio'){p.skip=[...(p.skip||[]),t.asset];p.items=p.items.filter(x=>x!==t);return touch(p)}changeItems(p,p.items.filter(t=>t.id!==v))},
 rematch(){const p=part(),next=P.match(p.text,records(),plan.source);changeItems(p,next);p.manual=false;touch(p)},
 cut:openCut,cutAt,cutAuto,cutDone,cutSmart,cutGo,cutNo,
 byShot(){reshape(1,P.byShot(part().text));toast('已按镜头拆开，每一段会各自生成一条视频。')},join(){reshape(2,[P.compose([part(),plan.parts[active+1]].flatMap(p=>P.units(p.text)))]);toast('两段已合成一段，请重新写提示词。')},
 board(v){const b=[...(part()?.shotBoards||[]),...boards].find(b=>b.key===v);if(b)modal('镜'+b.shot+'　'+b.name,`<img class="big preview" src="/board/${b.key}" alt="">`,'','wide')},
 look(v){const a=asset(v);if(a?.mediaType==='video')return modal(plain(a),`<video class="big preview" src="${esc(a.url)}" controls autoplay loop muted playsinline></video>`,'','wide');if(a)modal(plain(a),`<img class="big preview" src="${esc(a.url)}" alt="">`,'','wide')},hear,
 linkEnd:usePreviousFrame,unlinkEnd(){const p=part();delete p.continuity;touch(p)},make:()=>ask([part()]),async filmSwitch(){const {list,to}=filmAsk;close();await changeChannel(to);return ask(list)},filmSkip(){const l=filmAsk.list;close();return ask(l,true)},makeAll:()=>ask(toMake()),sendBatch,show(v){shown[reelAt]=v;paint()},approve,
 hide(v){const p=part();p.hide=[...(p.hide||[]),v];touch(p)},count(v){return changeChannel({count:+v})},usual(){const {ratio,provider,model,...rest}=USUAL;return changeChannel({...rest,...(libtv()?{model}:{})})},
 async unapprove(v){await api('/api/asset/unapprove',{project:state.project,asset:v});await library(true)},
 async resume(v){await api('/api/seedance/resume',{project:state.project,job:v});toast('正在取回原来那条，不会重新生成。');await poll()},
 take(v,b){const a=asset(v),j=jobOf(a.jobId);pop(b,btn('reveal:'+v,ico('folder')+'在访达中显示')+`<a class="button" href="/download?project=${esc(state.project)}&asset=${esc(v)}" download>${ico('import')}下载</a>`+(a.approved?btn('unapprove:'+v,ico('close')+'删除定稿'):'')+btn('clipInfo:'+v,ico('doc')+'生成记录','','',!a.jobId)+(j?.provider==='libtv'?btn('canvasOpen:'+j.id,ico('expand')+'打开 LibTV 画布'):''))},
 record:id=>record(id),clipInfo(v){
  const a=asset(v)
  if(!a?.jobId)return toast('暂时找不到这条视频的生成记录。')
  return record(a.jobId,v)
 },canvasOpen:v=>call('open',{job:v}),reveal:v=>api('/api/open',{project:state.project,asset:v}),folder(){tell({folder:true})},place(){const r=document.querySelector('.placeRow').getBoundingClientRect();tell({place:{left:r.left,top:r.top,width:r.width}})},
 async reload(){lost.clear();await boot(true);await library(true);await openPlan();paint()},news:updateScript,
 async export(){await api('/api/export',{project:state.project});toast('已打包，在访达里选中了。')},
 moreSet(){moreOpen=!moreOpen;paint()},login:loginDialog,async again(){await refreshInfo();paint();if(info?.account)toast('连上了，可以生成了。')},loginGo:login,canvas:canvasDialog,canvasNew:()=>bindCanvas(''),canvasPick:v=>bindCanvas(v),canvasTurn:v=>canvasRows(+v),ark:arkDialog,arkSave:saveArk,
 where(v,b){if(popFrom===b)return pop();pop();popFrom=b;whereMenu()},
 whereTab(v){whereMenu(v)},
 whereGo(v){pop();if(v!==chan.provider)return changeChannel({provider:v})},
 aim(v,b){if(popFrom===b)return pop();pop();popFrom=b;aimMenu()},
 aimGo(v){if(v===aimNow()[1])return;aimSet(v);toast('已换成 '+aimNow()[0]+'，下一次写就照它的写法来。')},
 rank(){pop();tell({rank:'film'})},
 whereMore(){pop();tell({canvas:true})},
 whereKey(){pop();arkDialog()},
 brain(v,b){const r=b.getBoundingClientRect();tell({ai:{left:r.left,top:r.top,width:r.width}})}
}
document.addEventListener('click',e=>{
 const t=e.target.closest('[data-toggle]');if(t){const id=t.dataset.toggle;picked.has(id)?picked.delete(id):picked.add(id);return t.setAttribute('aria-pressed',picked.has(id))}
 const b=e.target.closest('[data-act]');if(!b||b.disabled)return
 const [,name,value]=b.dataset.act.match(/^(\w+):?(.*)$/s);if(popFrom&&b.closest('#pop')&&name!=='whereTab')setTimeout(pop) // 面板里横着切换时不关
 act(b,()=>ACTS[name](value,b))
})
document.addEventListener('input',e=>{
 const p=part();if(!p)return
 if(e.target.id==='promptText'){p.draft??={mode:'reference',slots:p.items.filter(t=>t.kind!=='audio').map(t=>({...t})),duration:secondsOf(p),prompt:'',missing:[],title:''};P.label(p.draft.slots);p.draft.prompt=e.target.value;p.revision++;persist();paint()}
})
document.addEventListener('change',e=>{if(e.target.id==='seconds'){const p=part();p.draft??={mode:'reference',slots:p.items.filter(t=>t.kind!=='audio').map(t=>({...t})),prompt:'',missing:[],title:''};P.label(p.draft.slots);p.manualSeconds=p.draft.duration=+e.target.value;touch(p)}})
// 同时只放一条视频
document.addEventListener('play',e=>{for(const v of document.querySelectorAll('video'))if(v!==e.target)v.pause()},true)

// 和访达一样，左右方向键换着看
document.addEventListener('keydown',e=>{
 if(!['ArrowLeft','ArrowRight'].includes(e.key)||e.metaKey||e.altKey||desk!=='video'||tab==='assets'||!$('strip')||$('box').open||e.target.closest('input,select,textarea,video'))return
 const i=reelIds.indexOf(reelNow.slice(reelAt.length)),next=reelIds[i+(e.key==='ArrowRight'?1:-1)];if(!next)return
 e.preventDefault();shown[reelAt]=next;paint()
})
// 提示词页的字号：剧本、分镜、提示词一起变，记住上次调的
const SIZES=[13,14.5,16,18,20,23]
let readAt=2
function readSize(step=0){
 let k=2;try{k=+(localStorage.getItem('zimu-prompt-size')??2)}catch{}
 k=readAt=Math.max(0,Math.min(SIZES.length-1,(k||0)+step));document.documentElement.style.setProperty('--read',SIZES[k]+'px')
 if(step){try{localStorage.setItem('zimu-prompt-size',k)}catch{}paint()}
}
readSize()
