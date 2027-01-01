'use strict'
// 用什么生成：只有一套设置，默认就是正片。想改哪项直接改，改过的会记住。
const USUAL={provider:'libtv',model:'Seedance 2.5',resolution:'720p',ratio:'16:9',sound:true,count:1}
const RATIOS={'16:9':'16:9 横屏','9:16':'9:16 竖屏','4:3':'4:3 文艺','1:1':'1:1 方形'},QUALITIES={'480p':'480P','720p':'720P','1080p':'1080P'}
let chan={...USUAL},info=null,infoWhy='',infoTurn=0,moreOpen=false
const libtv=()=>chan.provider==='libtv',online=()=>chan.provider!=='seedance' // online：LibTV 和其他在线画布都算
const deck=(id=chan.provider)=>state.boot?.online?.find(r=>r.id===id),deckName=()=>libtv()?'LibTV':chan.provider==='seedance'?'火山方舟·Seedance':deck()?.name||'原平台未连接'
const modelsOf=(id=chan.provider)=>id==='libtv'?state.boot?.libtvModels||[]:deck(id)?.models||[]
const chanKey=()=>'zimu-video-channel:'+state.project
const model=()=>online()?modelsOf().find(m=>m.name===chan.model):null
const pickKey=(all,want)=>Object.keys(all).find(k=>k.toLowerCase()===String(want).toLowerCase())
// 有参考图一律走「参考」，绝不把人物四宫格当成视频的第一帧。
function modeOf(images,modes=model()?.modes||{text:1,reference:1}){return !images?modes.text?'text':'':modes.reference?'reference':images===1&&modes.single?'single':''}
// 现在用的模型能收几段参考视频；火山方舟还要先填存储才传得过去
const films=t=>t.kind==='video',filmRoom=(id=chan.provider,name=chan.model)=>id==='seedance'?state.boot?.seedance?.storage?.credentialsSaved&&state.boot.seedance.storage.bucket?10:0:modelsOf(id).find(m=>m.name===name)?.modes?.reference?.counts?.video||0
// 能收参考视频的：先在同一个平台里找，没有再看别的平台
function filmModel(id=chan.provider){
 for(const p of [id,'libtv',...(state.boot?.online||[]).filter(r=>r.on).map(r=>r.id)]){
  if(p==='seedance'||!deck(p)?.on)continue
  const all=modelsOf(p).filter(m=>filmRoom(p,m.name)),m=all.find(m=>m.name===USUAL.model)||all[0];if(m)return {provider:p,model:m.name}
 }
 return null
}
// 剧本页上传运镜参考时来问：这个项目生视频的模型收不收视频，收不了可以换成哪个
function moveFits(key){
 let c=key&&key===state.project?chan:null;if(!c)try{c=JSON.parse(localStorage.getItem('zimu-video-channel:'+key))}catch{}
 c=c?.provider?{...USUAL,...c}:{...USUAL,...firstChannel()}
 const ark=c.provider==='seedance';return {ok:!!filmRoom(c.provider,c.model),ark,name:ark?'火山方舟':state.boot?.writeFor?.find(w=>w[1]===c.model)?.[0]||c.model,to:filmModel(c.provider)}
}
async function moveSwitch({key,to}){
 let previous=key===state.project?chan.provider:firstChannel().provider
 if(key!==state.project)try{previous=JSON.parse(localStorage.getItem('zimu-video-channel:'+key))?.provider||previous}catch{}
 if(to.provider!==previous&&!await confirmSheet('切换视频计费平台？','将改用'+(deck(to.provider)?.name||to.provider)+'的'+to.model+'。生成时使用该平台额度。','切换平台'))return false
 if(aims().some(w=>w[1]===to.model))aimSet(to.model)
 if(key&&key===state.project)return changeChannel(to)
 let c={};try{c=JSON.parse(localStorage.getItem('zimu-video-channel:'+key))||{}}catch{};if(key)localStorage.setItem('zimu-video-channel:'+key,JSON.stringify({...c,...to,only:1}))
}
function specOf(mode,m=model()){
 const s=m?.modes?.[mode]
 return s?{...s,qualities:s.qualities||QUALITIES,ratios:s.ratios||RATIOS,sound:s.sound??true}:{min:4,max:30,seconds:[],counts:{image:30,video:10,audio:10},qualities:QUALITIES,ratios:RATIOS,sound:true}
}
// 收不了参考图的模型默认写纯文字，画幅就按纯文字那一档给
const usual=(m=model())=>specOf(m&&!m.modes?.reference&&modeOf(0,m.modes)||modeOf(1,m?.modes)||modeOf(0,m?.modes)||'text',m)
// 模型换了，画幅和清晰度落到它支持的那一档
function settle(){
 const s=usual(),want=chan.want||chan.resolution;chan.want=want // 记住想要的清晰度：临时换到没有这一档的模型，换回来还是它
 chan.resolution=pickKey(s.qualities,want)||pickKey(s.qualities,'720p')||Object.keys(s.qualities)[0]
 chan.ratio=pickKey(s.ratios,chan.ratio)||pickKey(s.ratios,'16:9')||Object.keys(s.ratios)[0]
}
function firstChannel(){
 let picked={}
 try{picked=JSON.parse(localStorage.getItem('zimu-video-explicit-channel'))||{}}catch{}
 if(typeof picked.provider==='string'&&picked.provider)return {provider:picked.provider,model:picked.model||USUAL.model}
 if(state.boot?.connection?.connected)return {provider:'seedance',model:USUAL.model}
 return {provider:deck('libtv')?.on?'libtv':state.boot?.online?.find(d=>d.on)?.id||'libtv',model:USUAL.model}
}
function restoreChannel(){
 let saved={};try{saved=JSON.parse(localStorage.getItem(chanKey()))||{}}catch{}
 const fresh=!saved.provider
 if(fresh)saved={...firstChannel(),...(saved.ratio?{ratio:saved.ratio}:{})}
 chan={...USUAL,...saved,count:1}
 fitModel()
 settle();if(fresh&&state.project)saveChannel();info=null;infoWhy='';refreshInfo()
}
// 换了平台：优先用在这个平台上次用的型号，再找同一家的，最后落到能收参考图的第一个
function fitModel(want=chan.model){
 const all=modelsOf(),has=n=>all.some(m=>m.name===n);if(!all.length)return
 chan.model=has(want)?want:has(chan.used?.[chan.provider])?chan.used[chan.provider]:libtv()?USUAL.model:(all.find(m=>m.modes.reference&&kin(m.name)===kin(want))||all.find(m=>m.modes.reference)||all[0]).name
}
const saveChannel=()=>{try{localStorage.setItem(chanKey(),JSON.stringify({...chan,only:1}))}catch{}}
const channelInput=()=>libtv()?{provider:'libtv',canvasId:info?.canvas?.id||'',accountId:info?.account?.id||'',libtvModel:chan.model}:online()?{provider:chan.provider,libtvModel:chan.model}:{provider:'seedance'}
const isUsual=()=>Object.keys(USUAL).every(k=>k==='ratio'||k==='provider'||k==='model'&&!libtv()||String(chan[k]).toLowerCase()===String(USUAL[k]).toLowerCase())
async function changeChannel(next){
 const was=chan.provider+chan.model;if(online())chan.used={...chan.used,[chan.provider]:chan.model};Object.assign(chan,next);if(next.provider){info=null;infoWhy='';fitModel(next.model)};if(next.resolution)chan.want=next.resolution;settle();saveChannel()
 if(next.provider||next.model){
  try{localStorage.setItem('zimu-video-explicit-channel',JSON.stringify({provider:chan.provider,model:chan.model}))}catch{}
 }
 if(next.provider)refreshInfo()
 paint();if(was!==chan.provider+chan.model)await openProfile()
}
const call=(name,body={})=>api('/api/libtv/'+name,{project:state.project,...body})
const offline=()=>/^连不上/.test(infoWhy)
async function refreshInfo(){
 const turn=++infoTurn,id=chan.provider;if(!online()||!state.project||!deck()?.on)return
 try{const d=libtv()?await call('info'):await api('/api/online/info',{id});if(turn===infoTurn){info=libtv()?d:{account:{id:d.account,name:deckName()+(d.member?' · '+d.member:'')},credits:d.credits};infoWhy='';if(!libtv()){Object.assign(deck(),{models:d.models,connected:true});fitModel();settle()}}}catch(e){if(turn===infoTurn){info=null;infoWhy=e.message}}
 if(turn===infoTurn)paint()
}
// 登录了但还没选画布：建一张和项目同名的，不用用户操心。
async function channelReady(){
 const origin=state.epoch
 if(!online()){if(state.boot?.connection?.connected)return true;arkDialog();return false}
 if(!deck()?.on){toast('当前项目原选平台未启用。请重新连接或手动选择平台，尚未提交。',true);return false}
 if(!info)await refreshInfo()
 if(origin!==state.epoch)return false
 if(offline()){toast('连不上 '+deckName()+'，请检查网络，连上后再点一次。没有扣积分。',true);return false}
 if(!info?.account){loginDialog();return false}
 if(!libtv()||info.canvas)return true
 if(info.different){canvasDialog();return false}
 const epoch=state.epoch,d=await call('create',{account:info.account.id,previous:info.previous??null,name:projectName().slice(0,60),confirm:true})
 if(epoch!==state.epoch)return false
 Object.assign(info,{canvas:d.canvas,different:false,previous:d.canvas.id});paint();return true
}
const projectName=()=>(state.boot?.projects.find(p=>p.id===state.project)?.name||'我的片子').replace(/^[-\s]+/,'')||'我的片子'

// ---- 右侧「生成设置」 ----
const select=(name,all,now)=>`<select data-set="${name}" ${Object.keys(all).length<2?'disabled':''}>${Object.entries(all).map(([k,v])=>`<option value="${esc(k)}" ${k===now?'selected':''}>${esc(v)}</option>`).join('')}</select>`
const setRow=(name,html,sub='')=>`<label class="setRow"><span>${name}</span>${html}</label>${sub?`<p class="sub">${sub}</p>`:''}`
// 圆环是外壳画好送来的：这一家账号还剩多少。悬停、点击都交给外壳弹卡片
let rings={}
function ringsIn(v){rings=v||{};const el=document.querySelector('#brain .qRing');if(el&&rings.rest)el.outerHTML=rings.rest;put($('where'),whereRow())}
{
 const at=(e,pin)=>{const el=e.target.closest?.('[data-quota]');if(!el)return false;const r=el.getBoundingClientRect();tell({quota:{id:el.dataset.quota,left:r.left,top:r.top,width:r.width,height:r.height,pin}});return true}
 document.addEventListener('pointerover',e=>at(e));document.addEventListener('pointerout',e=>{if(e.target.closest?.('[data-quota]'))tell({quota:null})})
 document.addEventListener('click',e=>{if(at(e,true)){e.preventDefault();e.stopImmediatePropagation()}},true)
}
// 在哪里生成：视频页左下角常驻，随时能换
const whereRow=()=>btn('where',`<img class="deckLogo" alt="" src="/logo/${online()?esc(chan.provider):'ark'}.png">在哪里生成<b>${online()?esc(deckName()):'火山方舟'}</b>${online()?rings[chan.provider]||'<i class="qRing none"></i>':''}`,'','选择用哪个平台生成视频')
// 点开的面板和「撰写模型」一个样：上面横着切两种方式，下面打勾选一个。只切换不算选，点了下面的才换
function whereMenu(tab=online()?'deck':'api'){
 const el=$('pop'),one=(id,name,logo)=>`<button type="button" role="radio" data-act="whereGo:${esc(id)}" aria-checked="${id===chan.provider}"><img class="deckLogo" alt="" src="/logo/${esc(logo)}.png"><span>${esc(name)}</span>${ico('check')}</button>`
 const more=(act,text)=>`<button type="button" data-act="${act}" class="zMore">${text}</button>`,key=state.boot?.connection?.connected
 el.innerHTML=`<div class="dock"><div class="dockIn"><h2 class="zHead">在哪里生成</h2><div class="zSeg" role="radiogroup" aria-label="生成方式">${[['deck','在线画布'],['api','本地连接 API']].map(([k,n])=>`<button type="button" role="radio" data-act="whereTab:${k}" aria-checked="${k===tab}">${n}</button>`).join('')}</div>
 <div class="zList" role="radiogroup" aria-label="用哪个平台">${tab==='deck'?(state.boot?.online||[]).filter(r=>r.on||r.id===chan.provider).map(r=>one(r.id,r.name,r.id)).join('')+more('whereMore','添加或删除平台…'):one('seedance','火山方舟·Seedance','ark')+more('whereKey',key?'修改密钥…':'填写密钥…')}</div>
 <p class="zNote">${tab==='deck'?'用平台账号里的积分生成。每个平台能选的模型不一样，换了以后在右边「生成设置」里看。':key?'用自己的密钥生成，按火山方舟的用量计费，不花在线画布的积分。':'还没有填写密钥，填好才能用它生成。按火山方舟的用量计费，不花在线画布的积分。'}</p></div></div>`
 seatPop()
}
const seatPop=()=>{const el=$('pop'),a=popFrom.getBoundingClientRect();el.style.left=Math.max(12,a.left)+'px';el.style.top=Math.max(8,a.top-el.offsetHeight-8)+'px'}
// 提示词照哪个视频模型的写法来：提示词页左下角常驻。写之前的弹窗、全局设置里是同一个选择
const aims=()=>state.boot?.writeFor||[] // [名字, 型号, 擅长]
const aimNow=()=>{let m='';try{m=localStorage.getItem('zimu-write-for:'+state.project)}catch{};return aims().find(w=>w[1]===m)||aims()[0]||['','']}
const aimSet=m=>{try{localStorage.setItem('zimu-write-for:'+state.project,m)}catch{};paintRail()}
function aimMenu(){
 $('pop').innerHTML=`<div class="dock"><div class="dockIn"><h2 class="zHead">用哪个模型生成视频<button type="button" class="rankBtn" data-act="rank">推荐</button></h2><div class="zList" role="radiogroup" aria-label="用哪个模型生成视频">${aims().map(([n,m,good])=>`<button type="button" role="radio" data-act="aimGo:${esc(m)}" aria-checked="${m===aimNow()[1]}"><span>${esc(n)}</span><small>${esc(good)}</small>${ico('check')}</button>`).join('')}</div><p class="zNote">每个模型有自己的一套写法，写提示词时照它来。已经写好的不会变，想换就点「重写」。</p></div></div>`
 seatPop()
}
function settingsPanel(){
 const s=usual(),p=part(),on=online(),other=otherModel(p?.draft)
 const sound=s.sound?`<input type="checkbox" class="switch" data-set="sound" ${chan.sound?'checked':''}>`:'<span class="sub">由模型决定</span>'
 // 换生成方式时每一行都不许挪：登录状态放在「账号和画布」右边，换模型的提醒放最下面，都不占中间的位置
 const who=!on||info?.account?'':`<span class="sub truncate" title="${esc(infoWhy)}">${esc(infoWhy||'正在查看登录状态')}</span>${infoWhy?offline()?btn('again','重试','tiny soft'):btn('login',libtv()?'登录':'连接','tiny soft'):''}`
 const more=!moreOpen?'':(!on?`<div class="setRow"><span>火山密钥</span>${btn('ark',state.boot?.connection?.connected?'已保存':'去填写','tiny soft')}</div>`:info?.account?`<div class="setRow"><span>${esc(deckName())} 账号</span><b class="truncate">${esc(info.account.name)}</b></div><div class="setRow">${!libtv()?`<span>剩余${esc(deck()?.paid||'额度')}</span><b>${info.credits==null?'请去网页看':esc(Math.floor(info.credits))}</b>`:'<span>画布</span>'+btn('canvas','<b class="truncate">'+esc(info.canvas?.name||'生成时自动新建')+'</b>'+ico('right'),'tiny soft','换一张画布')}</div>`:'')
 const n=p?liveOf(p).length:0,why=!p?'':!p.done?'先把这一段的提示词定稿':n?'正在做 '+n+' 条，可以接着再生成':''
 return `<div class="railhead setHead"><h2>生成设置</h2>${isUsual()?'<span class="sub">默认</span>':btn('usual','恢复默认','tiny dim','换回 '+(libtv()?USUAL.model+'、':'')+USUAL.resolution.toUpperCase()+'、带声音、每次 1 条')}</div><div class="scroll stack">
 <div class="block">${on?setRow('模型',modelSelect()):`<div class="setRow"><span>模型</span><b class="truncate" title="${esc(state.boot?.seedance?.model||'')}">${esc(niceModel(state.boot?.seedance?.model)||'还没填型号')}</b></div>`}
 ${setRow('清晰度',select('resolution',s.qualities,chan.resolution),'越清晰，扣得越多，等得也越久。')}${setRow('画幅',select('ratio',Object.fromEntries(Object.entries(s.ratios).map(([k,v])=>[k,FRAME_NOTES[k]&&k!=='adaptive'?k+' '+FRAME_NOTES[k]:v])),chan.ratio))}
 ${p?`<div class="setRow"><span>本段时长</span><b>${fit(secondsOf(p),specOf(modeOf(slotsOf(p).filter(t=>t.kind!=='audio').length)||'text'))} 秒</b></div><p class="sub">按剧本的秒数来，要改请在提示词页改。</p>`:''}</div>
 <div class="block">${setRow('生成声音',sound)}<p class="sub hold">${chan.sound&&(s.sound||s.voice)?voiceNote(s):''}</p></div>
 <div class="block"><div class="moreRow">${btn('moreSet',(moreOpen?'收起':libtv()?'账号和画布':online()?'账号和额度':'密钥')+ico(moreOpen?'up':'down'),'tiny dim moreSet')}${who}</div>${more}</div>${other?`<p class="sub">这一段的提示词是为 ${esc(sayModel(other))} 写的，换模型后建议回提示词页重写。</p>`:''}</div>
${tab!=='make'?'':`<div class="bottom make"><div class="setRow"><span>一次生成</span><div class="seg" role="group" aria-label="一次生成几条">${[1,2,3,4].map(k=>btn('count:'+k,k+' 条',k===chan.count?'on':'')).join('')}</div></div>${btn('make',ico('spark')+(p&&takes(p).length||n?'再生成 ':'生成 ')+chan.count+' 条','solid','用定稿的提示词和资产生成这一段',!p||!canMake(p))}<p class="sub">${why||''}</p></div>`}`
}
// 火山方舟的型号是一串内部编号，给人看的地方换成名字
const niceModel=m=>{const r=String(m||'').match(/^doubao-seedance-(\d+)-(\d+)(?:-(pro|lite|fast|flash|mini))?/i);return r?'Seedance '+r[1]+'.'+r[2]+(r[3]?' '+r[3][0].toUpperCase()+r[3].slice(1):''):m}
const modelName=()=>online()?chan.model:state.boot?.seedance?.model||'火山方舟·Seedance（还没填型号）'
// 同一家的提示词通用，换了一家才提醒重写
const KIN=[[/kling|可灵/i,'可灵'],[/seedance|即梦/i,'即梦'],[/happy ?wan/i,'HappyWan'],[/happy ?horse/i,'Happy Horse'],[/(?<![a-z])wan(?![a-z])|万相/i,'万相'],[/minimax|hailuo|海螺|h3-highspeed/i,'海螺'],[/vidu/i,'Vidu'],[/pixverse/i,'PixVerse'],[/(?<![a-z])magi(?![a-z])/i,'MAGI']]
const kin=m=>KIN.find(([r])=>r.test(m))?.[1]||m
const otherModel=d=>d?.prompt?.trim()&&d.model&&kin(d.model)!==(online()?kin(chan.model):'即梦')?d.model:''
const sayModel=m=>profile?.choices?.find(c=>c.model===m)?.name||m
const saySkill=s=>profile?.choices?.find(c=>c.skill===s)?.title||s
function modelSelect(){
 const groups=new Map();for(const m of modelsOf()){if(!groups.has(m.group))groups.set(m.group,[]);groups.get(m.group).push(m.name)}
 if(!groups.size)return '<span class="sub">连接后显示</span>'
 return `<select data-set="model" aria-label="视频模型">${[...groups].map(([g,l])=>`<optgroup label="${esc(g)}">${l.map(n=>`<option ${n===chan.model?'selected':''}>${esc(n)}</option>`).join('')}</optgroup>`).join('')}</select>`
}
const voiceNote=s=>finals('audio').length?s.counts?.audio?'有台词的段落会带上人物定稿的音色。':'这个模型不能参考音色，声音由它自己配。':'还没有定稿的音色，声音由模型自己配。'
document.addEventListener('change',e=>{
 const k=e.target.dataset?.set;if(!k)return
 act(null,()=>changeChannel({[k]:k==='sound'?e.target.checked:e.target.value}))
})

// ---- 登录、画布、密钥 ----

function loginDialog(){
 const name=libtv()?'LibTV':deckName()
 modal('连接'+name,`<section class="pad connectCard"><b>在${esc(name)}官网完成登录</b><p class="sub">将打开官方登录页。确认账号和授权范围后，再决定是否连接。连接成功后可以回到工作台继续。</p></section><p class="sCaption">这一步不会上传素材或开始生成。</p>`,btn('close','取消','soft')+btn('loginGo','打开登录页','solid'),'connectDialog')
}
async function login(){
 if(!libtv())return joinDeck(chan.provider)
 const turn=++infoTurn;await call('login',{confirm:true});close();infoWhy='请在浏览器里完成登录';paint()
 for(let i=0;i<150&&turn===infoTurn;i++){await nap(2000);if(turn!==infoTurn)return;const r=await call('login-state');if(!r.waiting){await refreshInfo();if(info?.account)toast('LibTV 登录好了，可以生成了。');return}}
}
async function joinDeck(id){
 const turn=++infoTurn;await api('/api/online/connect',{id});close();infoWhy='请在浏览器里点同意';paint()
 for(let i=0;i<300&&turn===infoTurn;i++){await nap(2000);if(turn!==infoTurn)return;const r=(await api('/api/online/rows',{})).find(r=>r.id===id);if(!r.waiting){if(r.error){infoWhy=r.error;return paint()}await refreshInfo();if(info?.account)toast(r.name+' 连好了，可以生成了。');return}}
}
// 平台停用时保留原选择，由用户明确指定替代平台。
async function decks(rows){
 if(!state.boot)return;state.boot.online=rows;if(online()&&!deck()?.on){info=null;infoTurn++;paint();return toast('原平台已停用，请手动选择视频平台。',true)}
 if(online())await refreshInfo();paint()
}
let canvasPage=1,canvasRequest=0
function canvasDialog(){
 if(offline())return toast('连不上 LibTV，请检查网络后再试。',true)
 if(!info?.account)return loginDialog()
 modal('选择画布',(info.different?'<p class="tip">现在登录的 LibTV 账号和上次不一样，原来的画布在另一个账号里，请重新选一张。</p>':'')+'<p class="sub">这个项目生成的图片和视频都放在同一张 LibTV 画布上。</p><div id="canvasList" class="pickRows"><p class="sub">正在读取画布</p></div>',`<span class="grow" id="canvasPages"></span>`+btn('canvasNew','新建同名画布','soft'),'canvasDialog')
 act(null,()=>canvasRows(1))
}
async function canvasRows(n){
 const box=$('canvasList');if(!box)return
 const add=$('box').querySelector('footer [data-act="canvasNew"]')
 const request=String(++canvasRequest);box.dataset.request=request;add.hidden=true
 box.innerHTML='<p class="sub" role="status">正在读取画布…</p>'
 let d
 try{d=await call('list',{page:n,account:info.account.id})}
 catch(e){
  if(box===$('canvasList')&&box.dataset.request===request)box.innerHTML=vacant('board','画布暂时无法读取',esc(e.message||'检查网络后再试。'),btn('canvasTurn:'+n,'重新读取','soft'),'small')
  return
 }
 if(box!==$('canvasList')||box.dataset.request!==request)return
 canvasPage=n;add.hidden=!d.items.length
 box.innerHTML=d.items.map(c=>btn('canvasPick:'+c.id,`<span class="grow truncate">${esc(c.name)}</span><small>${esc(c.id.slice(-6))}</small>${c.id===info.canvas?.id?ico('check'):''}`,'pickRow')).join('')||vacant('board',n>1?'这一页没有画布':'还没有可选的画布',n>1?'可以回到上一页，或用项目名称创建画布。':'用项目名称创建一张LibTV画布，集中存放图片和视频。',btn('canvasNew','新建同名画布','solid'),'small')
 $('canvasPages').innerHTML=(n>1?btn('canvasTurn:'+(n-1),'上一页','tiny dim'):'')+(d.more?btn('canvasTurn:'+(n+1),'下一页','tiny dim'):'')
}
async function bindCanvas(id){
 const base={account:info.account.id,previous:info.previous??null},d=await call(id?'bind':'create',id?{...base,canvas:id}:{...base,name:projectName().slice(0,60),confirm:true})
 Object.assign(info,{canvas:d.canvas,different:false,previous:d.canvas.id});close();paint();toast('这个项目改用画布「'+d.canvas.name+'」')
}
function arkDialog(){
 const s=state.boot?.seedance||{},t=s.storage||{}
 const field=(id,name,value='',type='text',hint='')=>`<label>${name}<input id="${id}" type="${type}" value="${esc(value)}" placeholder="${esc(hint)}" spellcheck="false" autocomplete="${type==='password'?'new-password':'off'}"></label>`

 modal('火山方舟 · Seedance',`<section class="pad setupCard">
  ${field('arkModel','模型或接入点编号',s.model,'text','填写模型名称或接入点编号')}
  ${field('arkKey','API密钥','','password',s.keySaved?'已保存，留空继续使用':'输入密钥')}
 </section>
 <details class="storeCard"><summary>参考视频存储 <small>TOS · 选填</small></summary>
 <div class="pad setupCard">${field('tosBucket','存储桶名称',t.bucket)}${field('tosRegion','地域编号',t.region||'cn-beijing') }${field('tosAk','Access Key','','password',t.credentialsSaved?'已保存，留空继续使用':'') }${field('tosSk','Secret Key','','password',t.credentialsSaved?'已保存，留空继续使用':'')}</div></details>
 <p class="sCaption">密钥只保存在这台Mac上。保存设置不会发起视频生成。</p>`,btn('close','取消','soft')+btn('arkSave','保存设置','solid'),'arkDialog')
}
async function saveArk(){
 const v=id=>$(id).value.trim();await api('/api/seedance/settings',{model:v('arkModel'),newKey:v('arkKey'),storage:{bucket:v('tosBucket'),region:v('tosRegion'),ak:v('tosAk'),sk:v('tosSk')}})
 close();await boot(true);await openProfile();paint();toast('已保存，这一步没有生成视频，也没有花钱。')
}
