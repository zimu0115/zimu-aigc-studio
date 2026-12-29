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
 put($('news'),scriptNews?`<p class="tip">剧本有新改动。${btn('news','按新剧本更新','tiny soft')}<span class="sub">没改动的段落会原样保留</span></p>`:'')
 document.body.dataset.desk=desk;paintRail();paintHeading();paintStage();put($('inspector'),desk==='prompt'?assetPanel():settingsPanel())
 tell({count:{parts:plan.parts.length,done:plan.parts.filter(p=>p.done).length,made:plan.parts.filter(p=>takes(p).length).length,film:plan.parts.filter(film).length}})
}
function paintRail(){
 const now=desk==='prompt'?writeState:makeState,done=plan.parts.filter(p=>now(p)[0]==='done').length
 put($('railHead'),`<h2>段落 <small>${plan.parts.length||''}</small></h2><span class="sub">${plan.parts.length?done===plan.parts.length?'全部定稿':'已定稿 '+done:''}</span>`)
 put($('partList'),plan.parts.map((p,i)=>{const [kind,word]=now(p);return btn('part:'+i,`<span class="no">${num(i+1)}</span><span class="grow truncate">${esc(titleOf(p))}</span><small class="st ${kind}">${word}</small>`,'entity'+(i===active&&(desk==='prompt'||tab==='make')?' current':''),titleOf(p))}).join('')||vacant('script','有了剧本，这里会自动分好段','','','tiny'))
 $('where').hidden=desk!=='video';$('brain').hidden=$('aim').hidden=desk==='video' // 视频页不写字，用不到它们
 $('aim').querySelector('b').textContent=aimNow()[0]
 put($('where'),whereRow());tell({deck:online()?chan.provider:''})
 const n=others().length,b=$('others');b.hidden=desk!=='video'||!n;b.querySelector('b').textContent=n;b.classList.toggle('on',tab==='others')
}
// 右上角固定两个位置：一个总按钮，一个更多。文字会变，位置不变。
function paintHeading(){
 const p=part();let main='',title='',sub=''
 if(desk==='prompt'){
  const write=toWrite(),ready=plan.parts.filter(p=>written(p)&&!p.done&&!p.stale&&!pending(p))
  title=p?titleOf(p):'提示词';sub=p?['第 '+(active+1)+' 段',secondsOf(p)+' 秒',p.items.filter(t=>t.kind!=='audio').length+' 份资产'].join('　·　'):'从剧本写成生视频用的提示词'
  main=!p?'':plan.pending?btn('none','<i class="spin"></i>正在写 '+plan.pending.parts.length+' 段','soft','',true):(write.length?btn('writeAll',ico('spark')+(write.length===plan.parts.length?'自动写全部提示词（':'写剩下的（')+write.length+' 段）',ready.length?'soft':'solid','先选好用哪个模型生成视频，确认后再写'):'')+(ready.length?btn('importAll',ico('check')+(write.length?'定稿写好的（':'全部定稿，导入视频（')+ready.length+' 段）','solid','写好的提示词全部定稿，带进视频页'):'')
 }else{
  title={make:p?titleOf(p):'视频',assets:'资产定稿',films:'定稿视频',others:'其他视频'}[tab]
  sub={make:p?['第 '+(active+1)+' 段',secondsOf(p)+' 秒',makeState(p)[1]].join('　·　'):'拿定稿的提示词和资产生成视频',assets:'人物、道具、音色在资产页定稿，场景在调色页定稿',films:best().length?'共 '+best().length+' 条':'每一段挑最满意的一条',others:'没有对应到现在这些段落的视频'}[tab]
  const ready=toMake().length;main=ready>1?btn('makeAll',ico('spark')+'全部生成（'+ready+' 段）','soft','还没有视频的段落，按右边的设置一起生成'):''
 }
 put($('heading'),`<div class="titleBlock"><h1 class="truncate">${esc(title)}</h1><div class="sub truncate">${esc(sub)}</div></div>${desk==='prompt'&&p?`<div class="seg sizes" role="group" aria-label="字号">${btn('smaller','A−','','字小一点')}${btn('bigger','A+','','字大一点')}</div>`:''}${main}${icon('more','more','更多操作','',!state.project)}`)
}
function paintStage(){
 const el=$('stage')
 if(!state.project||!state.loaded||!ctx)return void put(el,vacant(state.project?'wait':'script',state.project?'正在打开':'先有一个项目',state.project?'马上就好。':'在「剧本」里导入或新建一份剧本，项目会自动建立。'))
 if(!plan.parts.length)return void put(el,vacant('script','还没有剧本','在「剧本」里写好或导入以后，这里会自动分段。',btn('go:script','去剧本页','solid')))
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
 <section><div class="paneHead"><h3>预演分镜</h3></div><div id="shotBoards"></div></section>
 <section class="scriptCard"><div class="paneHead"><h3>剧本</h3><span class="sub truncate grow">要改内容请回剧本页</span>${btn('cutSmart',ico('spark')+'智能切分','soft','AI 看一遍剧本，按剧情分段，你确认了才生效')}${btn('cut',ico('layers')+'手动切分','soft','自己决定每一段提示词对应哪几个镜头')}</div><div class="copyable" id="scriptText"></div></section></div>
 <section class="promptSide"><div class="paneHead" id="promptHead"></div><div id="promptNote"></div><textarea id="promptText" aria-label="这一段的视频提示词" maxlength="20000" placeholder="点「写提示词」，会按左边的剧本和右边的资产写好。也可以自己写。"></textarea><div id="promptFoot"></div></section></div>`)
 const pics=boardsOf(p)
 put($('shotBoards'),pics.length?`<div class="boards ${pics.length>1?'many':''}">${pics.map(b=>`<button type="button" data-act="board:${b.key}" title="看大图"><img src="/board/${b.key}/small" alt="镜${esc(b.shot)}" loading="lazy"><span class="truncate">镜${esc(b.shot)}　${esc(b.name)}</span></button>`).join('')}</div>`:vacant('board','这一段还没有预演分镜','',btn('go:script','去剧本页生成','soft'),'small'))
 if(put($('scriptText'),tidy(p.text)))$('leftSide').scrollTop=$('scriptText').scrollTop=0
 const secs=specOf(modeOf(slotsOf(p).filter(t=>t.kind!=='audio').length)||'text'),n=d?.duration||secondsOf(p),list=secs.seconds?.length?secs.seconds:Array.from({length:Math.min(secs.max,60)-secs.min+1},(_,i)=>secs.min+i)
 put($('promptHead'),`<h3>视频提示词</h3>${written(p)?`<span class="fits truncate" title="${d.model?'按 skill「'+esc(saySkill(d.skill||''))+'」写，适用于 '+esc(sayModel(d.model)):'这一段是自己写的，或写得比较早，没有记下模型'}">${d.model?'适用 '+esc(sayModel(d.model)):'未标明模型'}</span>`:''}<span class="grow"></span><label class="secs" title="这一段的时长"><select id="seconds" aria-label="时长" ${lock?'disabled':''}>${(list.includes(n)?list:[...list,n].sort((a,b)=>a-b)).map(t=>`<option value="${t}" ${t===n?'selected':''}>${t} 秒</option>`).join('')}</select></label>${icon('copy','copy','复制提示词','',!written(p))}`)
 const moved=changedLook(p),why=now?'<i class="spin"></i>正在写这一段，可以先看别的段。':late.length?`${esc(late.map(t=>t.name.replace(/ · .*/,'')).join('、'))} 刚定稿，要用在这一段吗？${btn('late','加进来','tiny soft')}${btn('lateNo','不用','tiny dim')}`:otherModel(d)&&!p.done?`这一段是为 ${esc(sayModel(d.model))} 写的，视频页现在选的是 ${esc(sayModel(modelName()))}，建议重写一次。`:moved.length?`${esc(moved.map(t=>plain(t).replace(/ · .*/,'')).join('、'))} 换了新的定稿图，这段文字写的还是原来的样子。样子变了就重写一次。${btn('lookOk','不用改','tiny dim')}`:p.stale?'资产有变化，建议重写一次，或核对提示词里的图片编号。':''
 put($('promptNote'),why?`<p class="tip">${why}</p>`:'')
 const t=$('promptText');if(t.value!==(d?.prompt||''))t.value=d?.prompt||'';t.readOnly=lock;t.classList.toggle('locked',p.done)
 if(!$('writeActs'))put($('promptFoot'),'<div class="row" id="writeActs"></div>')
 put($('writeActs'),p.done?`<span class="ok">${ico('check')}已定稿，视频页会用这一版</span>${btn('write',ico('spark')+'重写','soft','按剧本和资产重新写一版，写好后要再定稿；现在这一版会留着，能换回来',!!plan.pending)}${btn('reopen',ico('pen')+'手动修改','soft','自己改字，改完再定稿',now)}`
  :`${p.past?.length?btn('previous',written(p)?'换回上一版':'用原来的提示词','dim',written(p)?'再点一次可以换回来':'切分以前写好的那一版，拿来自己改',now):''}<span class="grow"></span>${btn('write',ico('spark')+(written(p)?'重写':'写提示词'),written(p)?'soft':'solid','先选好用哪个模型生成视频，确认后再写',!!plan.pending)}${btn('finish',ico('check')+'定稿这一段','soft','定稿后，视频页就用这一版',!written(p)||now)}`)
}
function assetPanel(){
 const p=part();if(!p||!ctx)return '<div class="railhead"><h2>本段资产</h2></div>'
 const now=pending(p)||p.done,lack=p.done?[]:p.draft?.missing||[]
const more=TYPES.filter(([k])=>finals(k).length&&!p.items.some(t=>t.group===k)&&(!now||k==='audio')) // 没用到的不摆空楼层；有定稿可加的，收在最后一行
 return `<div class="railhead"><h2>本段资产</h2><span class="sub">${p.manual?'自己选的':'按剧本自动匹配'}</span></div><div class="scroll stack">${[...TYPES,['move','运镜参考','film']].map(([k,name,sign])=>{
  const mine=p.items.filter(t=>t.group===k);if(!mine.length)return ''
  return `<div class="block"><div class="row"><h3>${ico(sign)}${name} <small>${mine.length}</small></h3><span class="grow"></span>${k==='move'?icon('go:script','right','去剧本页换','mini'):finals(k).length?icon('pick:'+k,'plus','选'+name,'mini',now&&k!=='audio'):''}</div><div class="tiles ${k==='audio'?'voices':''}">${mine.map(t=>assetTile(p,t,now)).join('')}</div></div>`}).join('')}${more.length?`<div class="row moreKinds"><span class="sub">还可以加</span>${more.map(([k,name,sign])=>btn('pick:'+k,ico(sign)+name,'tiny soft','选定稿的'+name)).join('')}</div>`:p.items.length?'':TYPES.some(([k])=>finals(k).length)?'<p class="sub">这一段只用文字生成，没有用参考。</p>':vacant('person','还没有定稿的资产','在资产页定稿后，会按剧本自动放到这里。','','small')}${lack.length?`<details class="noRefs"><summary>${lack.length} 处没有现成参考，由模型发挥</summary><ul>${lack.map(t=>`<li>${esc(t)}</li>`).join('')}</ul></details>`:''}</div>
 <div class="bottom">${btn('go:asset','去资产页定稿更多资产','soft')}</div>`
}
function assetTile(p,t,lock){
 const u=usable(t),a=u&&!lost.has(u.thumb)?u:null,slot=slotsOf(p).find(x=>x.id===t.id)
 if(t.kind==='audio')return `<div class="voiceRow">${a?icon('hear:'+t.id,ownVoice===t.id?'pause':'play','试听'):icon('fix:'+t.id,'voice','声音找不到了，点一下重新选','mini')}<span class="grow truncate">${esc(a?plain(a):t.name)}</span>${icon('drop:'+t.id,'close','这一段不用它','mini dim')}</div>`
 return `<div class="assetTile ${written(p)&&!slot?'unused':''}">${a?btn('look:'+t.id,picture(a),'preview','放大查看'):blank(t.group,'fix:'+t.id)}${slot?`<span class="tag">${esc(slot.label)}</span>`:''}${lock?'':icon('drop:'+t.id,'close','这一段不用它','mini drop')}<span class="truncate">${esc(a?plain(a):t.name)}</span></div>`
}
let picked=new Set(),fixing=null
function picker(k,fix=null){
 const p=part(),name=typeName(k),to=k==='scene'?'color':'asset';fixing=fix;picked=new Set(p.items.filter(t=>t.group===k&&t.id!==fix&&usable(t)).map(t=>t.id))
 const none=!finals(k).length;if(none||fix&&finals(k).every(a=>picked.has(a.id)))return modal('这一段用哪些'+name,vacant(signOf(k),none?'还没有定稿的'+name:'定稿的'+name+'都用上了',`${k==='scene'?'场景在调色页点「定稿」':'在资产页点「定稿」'}后，回到这里就能选${none?'':'新的'}。`,'','small'),btn('close','取消','soft')+btn('go:'+to,k==='scene'?'去调色页':'去资产页','solid'))
 modal('这一段用哪些'+name,`<p class="sub">只列出已经定稿的${name}。点一下选中，再点一下取消。</p><div class="tiles pickTiles ${k==='audio'?'voices':''}">${finals(k).map(a=>`<button type="button" class="assetTile" data-toggle="${esc(a.id)}" aria-pressed="${picked.has(a.id)}">${picture(a)}<span class="truncate">${esc(plain(a))}</span></button>`).join('')}</div>`,btn('close','取消','soft')+btn('picked:'+k,'用选中的','solid'))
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
function paintMake(box){
 const p=part(),items=[...liveOf(p),...badOf(p)].map(j=>({id:j.id,j,name:'第 '+j.version+' 版'})).concat(takes(p).map(a=>itemOf(a,'第 '+(a.version||1)+' 版'))).sort((x,y)=>(y.j?.version||y.a.version||0)-(x.j?.version||x.a.version||0))
 if(items.length)reel(box,items,p.id)
 else put(box,`<div class="slot vacant"><span class="vArt">${artIcon(p.done?'video':'script')}</span><b>${p.done?'还没有视频':'这一段的提示词还没定稿'}</b><p>${p.done?'会用定稿的提示词和 '+slotsOf(p).length+' 份资产，生成 '+secondsOf(p)+' 秒的视频。在右边选好设置，点「生成」。':written(p)?'提示词写好了，看一遍再定稿。':'先按剧本写好提示词。'}</p>${p.done?'':`<div class="line">${btn('go:prompt','去定稿提示词','solid')}</div>`}</div><div id="usedPrompt"></div>`)
 put($('usedPrompt'),`${slotsOf(p).length?`<section class="card"><h3>参考图 <small>${slotsOf(p).length}</small></h3><div class="tiles small">${slotsOf(p).map(t=>assetTile(p,t,true)).join('')}</div>${chan.sound&&talks(p)&&voicesOf(p).length?`<p class="sub">音色：${esc(voicesOf(p).map(v=>plain(asset(v.id))).join('、'))}</p>`:''}</section>`:''}
 <section class="card"><div class="row"><h3>提示词</h3><span class="grow"></span>${p.done?btn('go:prompt','修改','tiny dim'):''}</div>${p.done?`<p class="copyable promptRead">${esc(p.draft.prompt)}</p>`:'<p class="sub">还没有定稿。</p>'}</section>`)
}
function assetWall(){
 const has=TYPES.filter(([k])=>finals(k).length) // 没有定稿的那一类，不摆空楼层
 if(!has.length)return vacant('person','还没有定稿的资产','人物、道具和音色在资产页定稿，场景在调色页定稿，定好就会出现在这里。',btn('go:asset','去资产页','solid'))
 return has.map(([k,name,sign])=>{
  const list=finals(k)
  return `<section class="wall"><div class="row"><h3>${ico(sign)}${name} <small>${list.length}</small></h3><span class="grow"></span>${btn('go:'+(k==='scene'?'color':'asset'),k==='scene'?'去调色页':'去资产页','tiny dim')}</div><div class="${k==='audio'?'voices':'tiles'}">${list.map(a=>{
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
function record(id){
 const j=jobOf(id);if(!j)return toast('这条记录已经不在了。')
 const row=(k,v)=>v?`<div class="setRow"><span>${k}</span><b class="copyable truncate">${esc(v)}</b></div>`:''
 modal('生成记录',`${j.error?`<p class="tip">${esc(j.error)}</p>`:''}${row('用什么生成',(j.provider==='libtv'?'LibTV':j.canvas?.name||'火山方舟·Seedance')+' · '+j.model)}${row('画布',j.provider==='libtv'&&j.canvas?.name)}${row('花了',j.spent&&j.spent+' '+(deck(j.provider)?.paid||''))}${row('规格',[j.duration+' 秒',j.resolution,j.aspectRatio,j.generateAudio?'带声音':'无声'].join(' · '))}${row('任务编号',j.remoteTaskId)}<h3>实际提交的提示词</h3><p class="copyable promptRead">${esc(j.submittedPrompt||j.prompt)}</p>`,(j.provider==='libtv'?btn('canvasOpen:'+j.id,'打开画布','soft'):'')+btn('close','好','solid'))
}
const player=new Audio();player.onended=player.onpause=()=>{ownVoice=null;paint()}
function hear(id){const same=ownVoice===id;player.pause();if(same)return;player.src=asset(id).url;ownVoice=id;player.play().catch(()=>{ownVoice=null;toast('这段声音打不开。',true);paint()});paint()}

for(const [id,name] of [['others','grid'],['folder','folder'],['placeSet','sliders'],['aim','film'],['brain','spark']])$(id).insertAdjacentHTML('afterbegin',ico(name))

// ---- 点击 ----
const ACTS={
 none(){},close,part(v){active=+v;if(desk==='video')tab='make';paint()},
 tab(v){tab=v;paint()},others(){tab='others';paint()},go(v){close();tell({go:v})},
 more(v,b){
  const p=part(),shots=p?P.byShot(p.text).length:0,free=p&&!pending(p)&&!busy(p)
  pop(b,(desk==='prompt'&&p?btn('byShot',ico('layers')+'按镜头拆开','','每个镜头各生成一条视频',shots<2||!free)+btn('join',ico('link')+'和下一段合并','','',!plan.parts[active+1]||!free||pending(plan.parts[active+1]))+btn('rematch',ico('search')+'重新匹配资产','','',!free||p.done)+'<hr>':'')+btn('reload',ico('view')+'刷新'))
 },
 writeAll:()=>askWrite(toWrite()),write:()=>askWrite([part()]),writeFor,writeShape,writeGo,importAll,finish(){finish([part()])},
 reopen(){part().done=false;touch(part());$('promptText').focus()},previous(){previous(part())},
 async copy(){await navigator.clipboard.writeText(part().draft.prompt);toast('提示词已复制'+(part().draft.model?'，适用 '+sayModel(part().draft.model):'')+'。')},
 bigger(){readSize(1)},smaller(){readSize(-1)},
 late(){const p=part();changeItems(p,[...p.items,...lateItems(p)])},lookOk(){const p=part();for(const t of changedLook(p))t.look=asset(t.id).relay.origin.look;touch(p)},lateNo(){const p=part();p.skip=[...(p.skip||[]),...lateItems(p).map(t=>t.asset)];touch(p)},
 pick:k=>picker(k),fix(v){const p=part(),t=p.items.find(t=>t.id===v)||slotsOf(p).find(t=>t.id===v);if(!t)return;if(pending(p)&&t.kind!=='audio')return toast('这一段正在写，写完再换。');picker(t.group,v)},picked:takePicked,drop(v){const p=part(),t=p.items.find(t=>t.id===v);if(t?.kind==='audio'){p.skip=[...(p.skip||[]),t.asset];p.items=p.items.filter(x=>x!==t);return touch(p)}changeItems(p,p.items.filter(t=>t.id!==v))},
 rematch(){const p=part(),next=P.match(p.text,records(),plan.source);changeItems(p,next);p.manual=false;touch(p)},
 cut:openCut,cutAt,cutAuto,cutDone,cutSmart,cutGo,cutNo,
 byShot(){reshape(1,P.byShot(part().text));toast('已按镜头拆开，每一段会各自生成一条视频。')},join(){reshape(2,[P.compose([part(),plan.parts[active+1]].flatMap(p=>P.units(p.text)))]);toast('两段已合成一段，请重新写提示词。')},
 board(v){const b=boards.find(b=>b.key===v);if(b)modal('镜'+b.shot+'　'+b.name,`<img class="big preview" src="/board/${b.key}" alt="">`,'','wide')},
 look(v){const a=asset(v);if(a?.mediaType==='video')return modal(plain(a),`<video class="big preview" src="${esc(a.url)}" controls autoplay loop muted playsinline></video>`,'','wide');if(a)modal(plain(a),`<img class="big preview" src="${esc(a.url)}" alt="">`,'','wide')},hear,
 make:()=>ask([part()]),async filmSwitch(){const {list,to}=filmAsk;close();await changeChannel(to);return ask(list)},filmSkip(){const l=filmAsk.list;close();return ask(l,true)},makeAll:()=>ask(toMake()),sendBatch,show(v){shown[reelAt]=v;paint()},approve,
 hide(v){const p=part();p.hide=[...(p.hide||[]),v];touch(p)},count(v){return changeChannel({count:+v})},usual(){const {ratio,...rest}=USUAL;return changeChannel(rest)},
 async unapprove(v){await api('/api/asset/unapprove',{project:state.project,asset:v});await library(true)},
 async resume(v){await api('/api/seedance/resume',{project:state.project,job:v});toast('正在取回原来那条，不会重新生成。');await poll()},
 take(v,b){const a=asset(v),j=jobOf(a.jobId);pop(b,btn('reveal:'+v,ico('folder')+'在访达中显示')+`<a class="button" href="/download?project=${esc(state.project)}&asset=${esc(v)}" download>${ico('import')}下载</a>`+(a.approved?btn('unapprove:'+v,ico('close')+'删除定稿'):'')+btn('record:'+a.jobId,ico('doc')+'生成记录','','',!j)+(j?.provider==='libtv'?btn('canvasOpen:'+j.id,ico('expand')+'打开 LibTV 画布'):''))},
 record,canvasOpen:v=>call('open',{job:v}),reveal:v=>api('/api/open',{project:state.project,asset:v}),folder(){tell({folder:true})},place(){const r=document.querySelector('.placeRow').getBoundingClientRect();tell({place:{left:r.left,top:r.top,width:r.width}})},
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
document.addEventListener('change',e=>{if(e.target.id==='seconds'){const p=part();p.draft??={mode:'reference',slots:p.items.filter(t=>t.kind!=='audio').map(t=>({...t})),prompt:'',missing:[],title:''};P.label(p.draft.slots);p.draft.duration=+e.target.value;touch(p)}})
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
function readSize(step=0){
 let k=2;try{k=+(localStorage.getItem('zimu-prompt-size')??2)}catch{}
 k=Math.max(0,Math.min(SIZES.length-1,(k||0)+step));document.documentElement.style.setProperty('--read',SIZES[k]+'px')
 if(step)try{localStorage.setItem('zimu-prompt-size',k)}catch{}
}
readSize()
