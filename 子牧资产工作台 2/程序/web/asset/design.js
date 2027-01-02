'use strict'
const profileLabels={facts:'剧本依据',bio:'人物小传',experience:'经历与选择',personality:'性格与动机',face:'脸型与轮廓',features:'眉眼与五官',temperament:'外在气质',hair:'发型与发际线',skin:'肤色与质感',expression:'神态与习惯动作',body:'体态',continuity:'跨镜辨识点',choices:'可调整的方向'}
const wardrobeLabels={outfit:'整套穿搭',collar:'正面肖像可见的衣领与肩线',continuity:'跨镜连续性',reason:'穿搭依据与角色区分'}
const designFields={profile:{hair:'发型',body:'体态',temperament:'气质'},wardrobe:{outfit:'服装'}}
const designTitle=k=>k==='profile'?'人物设定':k==='face'?'长相':'穿搭'
const bioKeys=['facts','bio','experience','personality']
const appearanceKeys=Object.keys(profileLabels).filter(key=>!bioKeys.includes(key))
const sheetReady=x=>separateSheet(x)&&!!portraitFinal(x)&&taskMedia(x).length===1&&taskMedia(x)[0].id===portraitFinal(x).id // 四宫格只认定稿的那张正面肖像
// 每个模型能选的清晰度和最多参考图，要和 asset.py 里的 LIBTV 一致（测试会核对）。
const canvasModels={
 'General image Pro':{sizes:['1K','2K','4K'],refs:7,note:'人物一致性好'},
 'General Image 3':{sizes:['1K','2K','4K','8K'],refs:14,note:'最多带14张参考图'},
 'General image V2.1':{sizes:['1K','2K','4K'],refs:7,note:'多图参考、文字排版'},
 'Seedream 5.5':{sizes:['1.5K','2K','3K'],refs:10,note:'真实质感'},
 'Kling Image 4.0':{sizes:['2K','4K','8K'],refs:10,note:'写实细节'}
}
const imageProviders={
 nano:{name:'Nano Banana 3',via:'谷歌会员额度 · 约1K',detail:'在后台用谷歌会员额度生成图片，不打开网页，做好自动收回。'},
 libtv:{name:'在线画布',via:'LibTV · 用LibTV积分',detail:'提示词、参考图和白模都按工作台的规则准备好，放进在线画布生成，原图自动收回。每张都会用掉LibTV积分。'},
 jimeng:{name:'即梦',via:'即梦账号 · 用即梦积分',detail:'用即梦账号里的 Seedream 画，提示词、参考图和白模都按工作台的规则准备好，原图自动收回。每张都会用掉即梦积分，确认前先报价。'},
 codex:{name:'Image 2.6',via:'ChatGPT会员额度',detail:'用Codex自带的图片工具，走ChatGPT会员额度。'},
 midjourney:{name:'Midjourney',via:'Midjourney官网',detail:'在Midjourney官网提交一次，使用账号额度。作品可能公开，返回多张时收取第一张。'}
}
// 全局默认的生图模型，在左下角「生图模型」里改。每次生成都从它开始，确认时可以只改这一张。
const DRAW_WAYS=['nano','codex','jimeng','libtv'] // 第一个就是默认
// 即梦有哪些型号、清晰度，以它当场报的为准；价钱按型号和清晰度问，问到了记一小时
const jimeng={ready:null,models:[],credits:null,error:''},jimengPrice={}
const seedOf=c=>jimeng.models.find(m=>m.name===c.model)
const priceKey=c=>c.model+'|'+c.size,priceOf=c=>{const r=jimengPrice[priceKey(c)];return r&&Date.now()-r.at<3e6?r:null}
const drawDefault=()=>{const d=db?.draw||{};return tidyDraw({way:d.way,model:d.model,size:d.size})}
function tidyDraw({way,model,size}){
 if(!DRAW_WAYS.includes(way))way=DRAW_WAYS[0]
 if(way==='jimeng'){
  if(!jimeng.models.length)return {way,model:model||'',size:size||''} // 清单还没读到，先记着原来选的
  const free=m=>m.sizes.filter(s=>!m.paid.includes(s)),m=jimeng.models.find(m=>m.name===model)||jimeng.models.find(m=>free(m).includes('2K'))||jimeng.models.find(m=>free(m).length)||jimeng.models[0]
  return {way,model:m.name,size:m.sizes.includes(size)&&(m.name===model||!m.paid.includes(size))?size:free(m).includes('2K')?'2K':free(m)[0]||(m.sizes.includes('2K')?'2K':m.sizes[0])}
 }
 if(!Object.hasOwn(canvasModels,model))model='General image Pro'
 return {way,model,size:canvasModels[model].sizes.includes(size)?size:'2K'}
}
// 换平台、换型号时：两边的型号不通用，清晰度也先落在不用会员的那一档，要会员的由用户自己点
function turnDraw(c,k,v){
 const next={...c,[k]:v}
 if(k==='way'&&v!==c.way&&(v==='jimeng'||c.way==='jimeng'))next.model=next.size=undefined
 if(k==='model'&&c.way==='jimeng')next.size=undefined
 return tidyDraw(next)
}
// 这个资产这一次用哪个：确认弹窗里选好后记在它身上，没确认过就看全局默认。
const drawOf=x=>DRAW_WAYS.includes(x?.imageProvider)?tidyDraw({way:x.imageProvider,model:x.canvasModel,size:x.canvasSize}):drawDefault()
// 上次没成功，再来一次就接着用当时选的平台、型号和清晰度，不跳回全局默认
function drawAgain(x,key){
 const j=p.work.find(j=>j.asset===x.id&&aimOf(x,j)===key)
 if(!j||j.result||['done','running','queued'].includes(j.state))return
 const t=j.request||{}
 return DRAW_WAYS.includes(t.provider)?tidyDraw({way:t.provider,model:t.canvas?.model,size:t.canvas?.size}):drawOf(x)
}
const useDraw=(x,c)=>{Object.assign(x,{imageProvider:c.way,canvasModel:c.model,canvasSize:c.size});if(c.way==='jimeng')x.canvasPrice=c.price;else delete x.canvasPrice}
const byCanvas=way=>way==='libtv'||way==='jimeng' // 要选型号和清晰度、用积分的
const drawText=c=>byCanvas(c.way)&&c.model?c.model+' · '+c.size:imageProviders[c.way].name
const modelKey=x=>drawOf(x).way
const jobProvider=j=>{const t=j?.request||{};return byCanvas(t.provider)?{...imageProviders[t.provider],name:(t.provider==='libtv'?'LibTV':'即梦')+(t.canvas?' · '+t.canvas.model+' · '+t.canvas.size:'')}:imageProviders[t.provider]||imageProviders.nano}
const canvasSet=x=>{const {way,model,size}=drawOf(x);return {model,size,...way==='jimeng'?{price:x.canvasPrice}:{}}}
// 画幅跟着图片种类走：正面肖像 3:4，四宫格 9:16（和白模一致，不能改）。
const FRAMES=['3∶4','9∶16','1∶1','4∶3','16∶9','3∶2','2∶3','21∶9']
const usualFrame=key=>presetRatio(key)||{俯视布局:'16∶9',局部细节:'4∶3',道具四视图:'4∶3',单体特写:'1∶1',状态对比:'16∶9',材质细节:'4∶3',正背全身:'4∶3',表情参考:'4∶3'}[key]||'4∶3'
const frameOf=(x,key=x.layout)=>key!=='人物四宫格'&&FRAMES.includes(x.frames?.[key])?x.frames[key]:''
// ---- 选生图模型：左下角的全局默认、确认弹窗、全部自动生成，用的是同一块 ----
const WAY_NAMES={nano:'Gemini',codex:'Codex',jimeng:'即梦',libtv:'LibTV'}
const pills=(kind,list,now)=>'<div class="zSeg" role="radiogroup">'+list.map(v=>'<button type="button" role="radio" data-draw="'+kind+':'+v+'" aria-checked="'+(v===now)+'">'+v+'</button>').join('')+'</div>'
const drawCost=c=>c.way==='libtv'?'每张都会用掉 LibTV 积分':c.way==='jimeng'?'用你的即梦积分':c.way==='nano'?'用你的谷歌会员额度，不用积分':'用你的 ChatGPT 会员额度，不用积分'
function drawPicker(c){
 return '<div class="zSeg" role="radiogroup" aria-label="生图方式">'+DRAW_WAYS.map(k=>'<button type="button" role="radio" data-draw="way:'+k+'" aria-checked="'+(k===c.way)+'">'+WAY_NAMES[k]+'</button>').join('')+'</div>'+(c.way==='jimeng'?seedPicker(c):'<div class="zList" role="radiogroup" aria-label="模型">'+(c.way==='libtv'?Object.keys(canvasModels):[imageProviders[c.way].name]).map(v=>{const on=c.way!=='libtv'||v===c.model;return '<button type="button" role="radio" data-draw="model:'+(c.way==='libtv'?v:c.model)+'" aria-checked="'+on+'"><span>'+v+'</span>'+ico('check')+'</button>'}).join('')+'</div>'
  +(c.way==='libtv'?'<label class="zLabel">清晰度</label>'+pills('size',canvasModels[c.model].sizes,c.size):'')
  +'<p class="zNote">'+(c.way==='libtv'?canvasModels[c.model].note+'。'  :c.way==='nano'?'清晰度约 1K，不能选。':'清晰度由 Codex 决定，不能选。')+drawCost(c)+'。</p>')
}
// 即梦这一块：没连接就给「去连接」；连着就列型号、清晰度和这一张的价钱
function seedPicker(c){
 if(!jimeng.ready)return '<div class="seedDoor">'+(jimeng.ready===null?'<p class="zNote">正在看即梦连接好了没有…</p>':'<p class="zNote">'+esc(jimeng.error||(jimeng.wait?'等你在网页上点同意，连好这里会自动变。':jimeng.note||'即梦还没有连接。连上你的即梦账号，就能用里面的 Seedream 画图。'))+'</p>'+(jimeng.wait||jimeng.note?'':'<button type="button" class="solid" data-draw="link:jimeng">连接即梦</button>'))+'</div>'
 const m=seedOf(c);if(!m)return '<p class="zNote">即梦现在没有报出能画图的型号，请稍后再试。</p>'
 const r=priceOf(c)
 return '<div class="zList" role="radiogroup" aria-label="模型">'+jimeng.models.map(m=>'<button type="button" role="radio" data-draw="model:'+esc(m.name)+'" aria-checked="'+(m.name===c.model)+'"><span>'+esc(m.name)+'</span>'+(m.paid.length===m.sizes.length?'<small>要会员</small>':'')+ico('check')+'</button>').join('')+'</div><label class="zLabel">清晰度'+(m.paid.length&&m.paid.length<m.sizes.length?'<small>'+m.paid.join('、')+' 要会员</small>':'')+'</label>'+pills('size',m.sizes,c.size)
  +'<p class="zNote seedPrice">'+(!r?'正在问这一张要多少积分…':r.error?esc(r.error):'每张最多 <b>'+r.price+'</b> 积分'+(r.credits==null?'':'，你还剩 '+Math.floor(r.credits)))+'</p>'
}
const seedStop=c=>c.way!=='jimeng'?'':!jimeng.ready?'wait':!seedOf(c)?'wait':(r=>!r||r.error?'wait':r.credits!=null&&r.credits<r.price?'即梦积分不够这一张用的。换一个型号，或去即梦补积分。':'')(priceOf(c))
async function readJimeng(){try{Object.assign(jimeng,{error:'',wait:false,note:''},await desk.call('asset','seedreams',{}))}catch(e){Object.assign(jimeng,{ready:false,error:e.message})}return jimeng}
async function askPrice(c){const k=priceKey(c);if(priceOf(c))return;try{jimengPrice[k]={...await desk.call('asset','seedreamPrice',{model:c.model,size:c.size}),at:Date.now()}}catch(e){jimengPrice[k]={error:e.message,at:Date.now()-3e6+15000}}} // 没问到的，十五秒后可以再问
function mountDraw(el,c,changed=()=>{}){
 let turn=0
 const paint=()=>{c.price=c.way==='jimeng'?priceOf(c)?.price:undefined;el.innerHTML=drawPicker(c);changed(c)}
 // 即梦的连接、型号、价钱都要问：问到一样就重画一次；没连上的每三秒看一眼，连好自动变
 const chase=async()=>{const me=++turn,on=()=>me===turn&&el.isConnected&&c.way==='jimeng'
  if(!on())return
  if(!jimeng.ready||!jimeng.at||Date.now()-jimeng.at>6e4){await readJimeng();jimeng.at=Date.now();while(on()&&!jimeng.ready){paint();await new Promise(r=>setTimeout(r,3000));if(on())await readJimeng()}if(!on())return;Object.assign(c,tidyDraw(c));paint()}
  if(seedOf(c)&&!priceOf(c)){await askPrice(c);if(on())paint()}
 }
 el.onclick=e=>{const b=e.target.closest('[data-draw]');if(!b)return;e.stopPropagation();if(b.dataset.draw==='link:jimeng'){jimeng.wait=true;paint();parent.zimuSettings?.join('jimeng').catch(e=>{jimeng.wait=false;jimeng.error=e.message;paint()});return void setTimeout(chase,700)}const i=b.dataset.draw.indexOf(':') /* 重画后原按钮不在了，别让外面误以为点了空白 */;Object.assign(c,turnDraw(c,b.dataset.draw.slice(0,i),b.dataset.draw.slice(i+1)));paint();chase()}
 paint();setTimeout(chase)
}
const drawShort=c=>byCanvas(c.way)&&c.model?c.model:imageProviders[c.way].name
function paintDraw(){for(const el of $$('[data-draw-now]')){el.textContent=drawShort(drawDefault());el.title=drawText(drawDefault())}parent.zimuQuota?.fill()}
function drawPanel(anchor){
 const r=anchor.getBoundingClientRect(),el=$('#pop')
 pop(anchor,'<div class="drawPanel dock"><div class="dockIn"><h2 class="zHead">生图模型'+(parent.zimuRank?.button('draw')||'')+'</h2><div class="drawPick"></div><p class="zNote">所有项目都默认用它，每次生成前还会请你确认。</p></div></div>')
 mountDraw(el.querySelector('.drawPick'),drawDefault(),c=>{
  const {price,...now}=c;if(JSON.stringify(now)!==JSON.stringify(db.draw||drawDefault())){db.draw=now;save();paintDraw()}
  el.style.left=Math.max(10,r.left)+'px';el.style.top='auto';el.style.bottom=innerHeight-r.top+6+'px' // 底边贴着按钮，内容多了往上长
 })
}
// ---- 生成前的确认：点了「开始生成」才会发出去，关掉或取消就什么都不发 ----
function askGo(title,html,go,wire,lead=''){
 return new Promise(resolve=>{
  const d=document.createElement('dialog');d.className='askGo';d.tabIndex=-1
  d.innerHTML=`<div class="row"><h2 class="truncate">${esc(title)}</h2><button type="button" class="icon soft" data-no aria-label="关闭" title="关闭">${ico('close')}</button></div>${lead?'<p class="askLead">'+esc(lead)+'</p>':''}<div class="askBody">${html}</div><div class="bottomrow"><button type="button" class="soft" data-no>取消</button><button type="button" class="solid" data-yes>${ico('spark')}${go}</button></div>`
  // 在文字框里拖着选字、松手时滑到窗外，不能当成点了空白处
  let outside=false
  d.addEventListener('pointerdown',e=>{const r=d.getBoundingClientRect();outside=e.target===d&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)})
  d.addEventListener('click',e=>{if(e.target===d&&outside||e.target.closest('[data-no]'))d.close();else if(e.target.closest('[data-yes]'))d.close('ok')})
  d.onclose=()=>{const ok=d.returnValue==='ok';d.remove();resolve(ok)}
  document.body.append(d);wire?.(d,d.querySelector('[data-yes]'));d.showModal();d.focus()
 })
}
const askRow=(name,html)=>'<div class="askRow"><span>'+name+'</span><div>'+html+'</div></div>'
// 返回选好的模型和画幅；取消返回 null。frame 为空就是固定的，不能改。
// 标题下面那行：这次到底怎么画。跟着点的按钮走，写的要和实际做法一致
const drawSay={
 again:'条件都不变，按现在的设定重新生成一张，原来的图都留着。',
 addOn:'在上一版提示词上加进你新写、新选的内容，另画一张，原图都留着。',
 face:'照你选的脸，按指定的部位画出一张新面孔。',
 mix:'把你选的几张参考图，按指定的部分融合成一张新图。',
 first:'AI 先按剧本和设定写好提示词，再画出这一张。',
 firstRef:'AI 先按剧本、设定和参考图写好提示词，再画出这一张。',
 samePerson:'照着同一个人的定稿脸来画，保证前后是同一个人。',
 samePlace:'照着同一个地方的定稿图来画，保证前后是同一个地方。',
 sheet:'照着定稿的这张脸，画出正面、侧面、正身和背身，脸不变。',
 stateSheet:'照着这张状态图的脸，画出正面、侧面、正身和背身，衣服照你选的，身形照平时的。',
 outfit:'脸不变，换上新衣服，另画一张四宫格，原来的图都留着。',
 state:'还是这张脸，只换表情或状态，另画一张头肩图。',
 stylePerson:'保留这个人的五官和记忆点，换成参考图的风格，另画一张。',
 stylePlace:'记住有什么、摆在哪，款式、材质和颜色照参考图重新设计。',
 edit:'以这张图为底，只改你写的地方，其他尽量不变，原图还在。',
 rebuild:'不在原图上改，按你的要求从头另画一张，原图还在。',
 ready:'用已经写好的提示词直接画，不再重写。',
 resend:'上次还没发出去就停了，按原来的内容再发一次，不会重复。'}
const sayFor=(x,t)=>drawSay[t.adjustment?(t.adjustment.mode==='rebuild'?'rebuild':'edit'):t.styleTransfer?(x.type===1?'stylePlace':'stylePerson'):t.look?(t.look.kind==='state'?(t.key==='人物四宫格'?'stateSheet':'state'):'outfit'):t.key==='人物四宫格'?'sheet':t.text?.trim()?'ready':t.refs.length?'firstRef':'first']
async function confirmDraw({name,kind,refs=[],wish='',before='',frame='',usual='',fixed='',from,lead='',preview}){
 const c={...(from||drawDefault())};let shape=frame,ok
 const thumbs=refs.length?'<div class="askRefs">'+refs.map(r=>'<img alt="" title="'+esc(r.name||'')+'" src="'+source(r,160)+'">').join('')+'</div>':'<span class="sub">不带参考图，按剧本和设定画</span>'
 ok=await askGo('确认生成 · '+name,'<div class="drawPick"></div>'+askRow('画什么',esc(kind)+' · 1 张'+(before?'<small>'+esc(before)+'</small>':''))+askRow('画幅',frame?'<div class="askFrame"></div>':esc(fixed))+askRow('参考图',thumbs)+(preview?preview.html:'')+(wish?askRow('你的要求','<p class="askWish">'+esc(wish)+'</p>'):'')+'<p class="askStop" role="alert" hidden></p>','开始生成',(d,yes)=>{
  if(preview)preview.wire(d)
  const f=d.querySelector('.askFrame'),stop=d.querySelector('.askStop')
  const draw=()=>{f.innerHTML=frameShapes([...new Set([...FRAMES,frame])],shape,v=>'data-draw="frame:'+v+'"',usual)}
  if(f){draw();f.onclick=e=>{const b=e.target.closest('[data-draw]');if(b){shape=b.dataset.draw.slice(6);draw()}}}
  mountDraw(d.querySelector('.drawPick'),c,()=>{const most=c.way==='libtv'?canvasModels[c.model].refs:c.way==='jimeng'?seedOf(c)?.refs??10:10,over=refs.length>most,seed=seedStop(c);yes.disabled=over||!!seed;stop.hidden=!over&&(!seed||seed==='wait');stop.textContent=!over?seed:over?'这个模型一次最多带 '+most+' 张参考图，现在有 '+refs.length+' 张。换一个模型，或先去掉几张。':''})
 },lead)
 return ok?{...c,frame:shape}:null
}
function setFrame(x,key,f){x.frames={...x.frames,[key]:f};if(f===usualFrame(key))delete x.frames[key]}
function frameButton(x,key){
 const now=frameOf(x,key)||usualFrame(key)
 return key==='人物四宫格'?'<span class="sub">画幅 '+now+'</span>':'<div class="imageFrame">'+frameShapes(FRAMES,now,v=>'data-a="pickFrame:'+v+'"',usualFrame(key))+'</div>'
}
function pickFrame(f){
 if(!a||!FRAMES.includes(f))return
 setFrame(a,a.layout,f)
 hidePop();for(const el of $$('.imageFrame'))el.outerHTML=frameButton(a,a.layout)
 save();syncGuideAndRefs();syncSceneSend()
}
// 放大过的图换了文件，但还是同一张：放大前的、放大到别的倍数的都算
const sameFile=(m,f)=>m.file===f||m.raw===f||!!m.ups?.includes(f)
const canBanana=x=>!!x&&x.type<3&&x.layout!=='仅文字'
const headReady=x=>!!resultFor(x,'正面肖像')
const hasDesign=x=>!!(x?.profile||x?.profileDraft||x?.wardrobe||x?.wardrobeDraft)
// The decision belongs to this age version and the accepted portrait design.
const secondaryFace=x=>false // 次要人物不再单独选路线：入选了参考脸就用，没选就按文字出
const directPortrait=x=>secondaryFace(x)&&x.faceRoute==='text'
function chooseFaceRoute(){
 if(!secondaryFace(a))return
 if(busy(lastWork(p,a.id)))return taskCenter()
 if(!a.profile||a.profileDraft)return designDialog('profile')
 const choice=(id,i,title,note)=>btn('faceRoute:'+id,ico(i)+`<span><strong>${title}</strong><small>${note}</small></span>`+(a.faceRoute===id?ico('check'):ico('right')),'routeChoice')
 modal('选择生成方式 · '+a.name,`<div class="routeOptions" data-owner="${esc(a.id)}">
 ${choice('text','doc','只用文字生成','按人物设定生成正面肖像，不看参考图。')}
 ${choice('pinterest','search','网上找图','AI 按人物设定找好一批正脸，你挑着用。')}
 </div>`,btn('close','稍后选择','soft'))
}
function applyFaceRoute(route){
 if(!secondaryFace(a)||$('.routeOptions')?.dataset.owner!==a.id||!['text','pinterest'].includes(route))return
 a.faceRoute=route;delete a.skipCasting;delete a.handoff
 close();filter='全部';mode=0;render();save()
 if(route==='pinterest')return searchDialog()
 return promptDialog()
}
// 选了参考图就照着图画，没选就只按文字。旧项目里明确选过只用文字的，仍不带图。
const sceneImage=x=>x?.type===1&&x.layout!=='仅文字'
const visualImage=x=>[1,2].includes(x?.type)&&x.layout!=='仅文字'
// A script revision is a separate project document, even when it shares a chat.
function visualBasis(pr,x){
 return JSON.stringify([pr.id,pr.version,x.name,x.description,x.links,fields[x.type].filter(k=>!['形状','陈设'].includes(k)||x.fields[k]).map(k=>x.fields[k]),x.locked,x.notes||'',
  pr.work.filter(j=>j.kind==='discussion'&&j.approvedForProject&&j.state==='done').map(j=>j.id)])
}
function sceneRoute(x){
 if(!sceneImage(x))return ''
 if(x.sceneRoute==='text')return 'text'
 return x.items.some(m=>m.enabled&&!m.archived&&!m.offBoard)?'reference':'text' // 没选参考就按剧本直接出图，不再先问一遍
}
function visualRequestMatches(x,t,pr=p){
 if(!t.adjustment&&(t.frame||'')!==frameOf(x,t.key))return false
 if(![1,2].includes(x.type))return true
 if(t.styleTransfer)return true // 换风格只用原图和新风格图，和现在选了什么参考无关
 if(t.adjustment)return true // 改图用的是那张图自己当时的材料，和现在选了什么参考无关
 if(x.layout!==t.key)return false
 if(t.key==='仅文字')return true
 const route=t.sceneRoute||(t.refs.length?'reference':'text')
 const items=taskMedia(x)
 if(x.type===1&&route!==sceneRoute(x))return false
 if((t.refs.length||t.visualBasis)&&t.visualBasis!==visualBasis(pr,x))return false
 if(x.type===1&&route==='text'&&!t.visualBasis&&(t.requirements||'')!==(x.notes||''))return false
 return items.length===t.refs.length&&items.every((item,i)=>
  item.id===t.refs[i].id&&sameFile(item,t.refs[i].file)&&JSON.stringify(item.roles)===JSON.stringify(t.refs[i].roles))
}
// The dialog explicitly selects its own displayed originals, independently of the canvas.
function sceneDialogIssue(x,t){
 if(x?.type!==1||t?.asset!==x.id||t.category!=='场景'||t.key==='仅文字'||!Object.hasOwn(assetPresets[1],t.key))return '请重新打开对应场景的提示词'
 if(!Array.isArray(t.refs))return '没有找到这份提示词的参考记录'
 const issue=referenceIssue(t)
 if(issue)return issue
 for(const [index,ref] of t.refs.entries()){
  const item=x.items.find(m=>m.id===ref.id&&m.file===ref.file)
  if(!item||item.archived||ref.template||!ref.roles?.length)return '图'+(index+1)+'已不可用，请先恢复这张参考图'
 }
 return ''
}
function syncSceneSend(){
 const button=$('[data-a="sendScenePrompt"]'),notice=$('#draftInfo')
 if(!button||!notice)return
 const issue=sceneDialogIssue(a,task)
 const pending=imagePending(a)
 const source=task.refs?.length?'下方'+task.refs.length+'张原图和编辑后的提示词':'下方提示词，不附图'
 button.disabled=!!issue||!!busy(lastWork(p,a.id))
 notice.textContent=issue||(busy(lastWork(p,a.id))?
  '任务正在进行，暂不重复提交。你可以编辑并另存草稿。':
  (visualRequestMatches(a,task)?'':'仅使用这版内容，不带入资产页的新选择。')+
  '点「生成图片」后会先请你确认模型，再使用'+source+'。'+
  (pending?'上次结果未确认，工作台会先核对是否为同一请求，避免重复生成。':''))
}
function sendScenePrompt(){
 const button=$('[data-a="sendScenePrompt"]'),field=$('#prompt')
 if(!button||button.disabled||!field||field.readOnly)return
 const issue=sceneDialogIssue(a,task)
 if(issue)return toast(issue)
 const text=field.value.trim()
 if(!text){field.focus();return toast('请先填写场景提示词')}
 const t={...structuredClone(task),text,id:uid(),date:Date.now(),fromSceneDialog:true}
 delete t.previousSceneJob
 const previous=imagePending(a)
 if(previous?.state==='unknown')t.previousSceneJob=previous.id
 return submitImageRequest(p,a,t,true)
}
function imageInputIssue(x,t,pr){
 if(t.fromSceneDialog&&x.type===1)return sceneDialogIssue(x,t)||(!t.text?.trim()?'请先填写场景提示词':'')
 return visualRequestMatches(x,t,pr)?'':'参考图、用途或设定已变化，请重新生成提示词'
}
function currentStep(x){
 const j=lastWork(p,x.id),gen=blockingImage(x)
 if(j?.withdrawn&&j.notStarted&&j.request?.fromSceneDialog&&j.request.text?.trim())return ['readWriting:'+j.id,'查看提示词','本次未提交，已保留提示词和参考图']
 if(gen)return ['bananaStatus:'+gen.id,gen.state==='running'?'查看生成进度':'查看生成任务',gen.state==='running'?gen.phase+' · 可继续编辑其他资产':'有一项生成任务需要处理']
 if(j?.kind==='generate'&&j.state==='resolved'&&j.notStarted)return ['bananaStatus:'+j.id,!j.skillUnavailable&&canRetryUpload(j,x)?'查看上传记录':'查看原因','本次未提交 · 点击查看详情']
 if(busy(j))return ['queue','查看进度',j.detail]
 if(j?.kind==='prompt'&&j.state==='done'&&!j.reviewed&&j.request?.key===x.layout&&j.request.extensionFrom===x.extensionFrom)return ['readWriting:'+j.id,'查看提示词','提示词写好了，点开查看。']
 if(x.profileDraft)return ['design:profile','查看人物设定','小传、长相和穿搭写好了，可以分别修改，满意就采用。']
 if(x.wardrobeDraft)return ['design:wardrobe','查看穿搭','对照穿搭依据和上身细节，修改后再采用。']
 if(secondaryFace(x)&&x.profile&&!x.faceRoute&&!currentResult(x)&&!approved(x))return ['chooseRoute','选择生成方式','只用文字生成，或先网上找图。']
 if((j?.state==='failed'||j?.state==='paused')&&!(directPortrait(x)&&!j.kind))return ['queue','查看任务',jobDetail(j)]
 if(x.extensionFrom)return ['prompt','生成'+presetName(x.layout,0),'会按已定稿的正面肖像生成。']
 const master=portraitFinal(x)
 if(x.styleVariant&&approved(x)?.output==='人物四宫格')return ['showApproved','查看定稿','新风格单独保存，原人物定稿未变。']
 if(x.styleVariant&&currentResult(x)&&!master&&!approved(x)&&['正面肖像','人物四宫格'].includes(x.layout))return ['viewCandidates','查看新风格',x.layout==='正面肖像'?'满意后点「定稿」，就可以用这张脸生成四宫格。':'检查四格的人物和服装，满意后点「定稿」。']
 if(x.styleVariant&&master&&x.layout==='正面肖像'&&!resultFor(x,'人物四宫格'))return ['expandTo:'+master.id+',人物四宫格','生成四宫格','沿用这张新脸，可从项目选择服装。']
 if(master&&x.layout==='正面肖像')return ['expandPortrait:'+master.id,'用这张生成其他图','选择要生成哪一种，比如四宫格。']
 const face=needsFace(x),sheet=needsSheet(x)
 if(!sheet&&approved(x))return ['showApproved','查看定稿','已完成定稿，后续镜头可直接复用。']
 if(x.layout==='正面肖像'&&headReady(x)&&!master)return ['viewCandidates','选一张定稿','在满意的正面肖像上点「定稿」，就能接着生成四宫格。']
 if(sheet&&resultFor(x,'人物四宫格'))return ['viewCandidates','选一张定稿','放大查看四宫格，选择满意的版本定稿。']
 if(sheet&&headReady(x)&&!sheetReady(x))return ['chooseFace','选一张定稿','选一张作为四宫格的长相依据。']
 if(sheetReady(x))return ['prompt','生成四宫格','下一步确认身高和头身比，也可以填写服装要求、添加服装图。']
 if(!sheet&&currentResult(x))return ['viewCandidates','选一张定稿',face?'选择满意的正面肖像，点「定稿」即可完成。':'选择满意的版本定稿。']
 if(!x.profile)return ['design:profile','生成人物设定',secondaryFace(x)?'一次设计小传、五官和穿搭，再由你选择是否找脸。':face?'先看小传、长相和穿搭，再按长相找参考脸。':'按剧本中可见的部分提炼设定。']
 if(x.layout==='仅文字')return ['prompt','查看人物描述','已采用人物设定，可继续编辑或复制。']
 if(face&&!taskMedia(x).length&&!directPortrait(x)&&(secondaryFace(x)||!x.skipCasting)){
  if(inOrder(x).some(m=>m.kind==='参考'))return ['step:reference','挑选参考','点图片上的「用作参考」，只有选中的图会给 AI 看。']
  return ['findPics','网上找图','AI 会找好一批图摆出来，你挑喜欢的当参考。']
 }
 return [x.layout==='人物四宫格'?'makePortrait':'prompt','生成'+presetName(x.layout,0),directPortrait(x)?'仅使用文字设定，不附图。缺少穿搭会先自动补齐。':face?'按选中的脸和穿搭生成。缺少穿搭会先自动补齐。':'只制作镜头所需的素材。']
}
function designLead(compact=false,search=''){
 const [act,title,desc]=currentStep(a)
 const hint=a.profile?.bio||a.description
 const action=btn(act,ico(busy(lastWork(p,a.id))?'tasks':'spark')+esc(title),compact?'soft':'solid tiny nextDesign')
 const style=compact?'soft':'tiny dim'
 const links=[
  act!=='design:profile'&&btn('design:profile',a.profile||a.profileDraft?'查看人物设定':'生成人物设定',style),
  act!=='design:wardrobe'&&btn('design:wardrobe',a.wardrobeDraft||a.wardrobe||a.autoWardrobe?'查看穿搭':'只生成穿搭',style),
  !secondaryFace(a)&&(act==='findPics'||act==='step:reference')&&btn('skipCast','不用参考脸',style),
  imageJob(a)&&!act.startsWith('bananaStatus')&&btn('bananaStatus:'+imageJob(a).id,'生成记录',style)
 ].filter(Boolean).join('')
 if(compact){
  const extra=directPortrait(a)?btn('chooseRoute','切换生成方式','soft'):act==='findPics'||act==='queue'?'':search
  return empty('person','人物设定',desc,action+links+extra)
 }
 return `<section class="designLead"><div class="row"><div class="grow"><h2>人物设定</h2><p class="sub">${esc(act.startsWith('design:')?desc:'小传、长相和穿搭。改了以后，再生成的图会按新的来。')}</p></div>${act.startsWith('design:')?action:''}</div>
 ${a.profile&&hint?`<p class="designExcerpt copyable">${esc(hint)}</p>`:''}
 <div class="designLinks">${links}</div></section>`
}
function linkedText(pr,x){
 const links=new Set(x.links||[])
 return pr.shots.filter(s=>links.has(s.n)).map(s=>'镜'+s.n+' '+s.name+'\n'+s.body).join('\n\n')
}
function designDialog(k,renew=false){
 if(a?.type!==0||(!designFields[k]&&k!=='face'))return
 const draft=a[k+'Draft']
 if(!renew&&(draft||a[k]||k==='wardrobe'&&a.autoWardrobe))return reviewDesign(k)
 if(busy(lastWork(p,a.id)))return taskCenter()
 const linked=linkedText(p,a),script=scriptOf(p)
 const info=k==='face'?'只重新生成长相，小传、穿搭和参考图不变。':k==='wardrobe'?'只重新生成穿搭。会结合人物经历、场合和同剧其他人的造型，写出整套穿搭和正面肖像能看见的细节。':needsFace(a)?'一次写好小传、长相和穿搭，会避免和其他角色穿得太像。写好后都能单独改。':'只设计镜头中需要的部分，包含可见衣着。'
 modal(designTitle(k)+' · '+a.name,`<div class="designAsk"><strong>${esc(p.name)} · ${faceTier(a)}人物</strong><p>${info}</p>
 <p class="sub">${linked?'只写当前这个人物。取消勾选后，只读关联的'+a.links.length+'个镜头。':script?'未关联镜头，会通读剧本，只写当前这个人物。':'没有剧本，会按现有的文字设定来写。'}</p>
 ${linked?'<label class="checkLine"><input id="fullContext" type="checkbox" checked>通读整份剧本，补充上下文</label>':''}
 <label for="designNotes">这次想调整什么（选填）</label><textarea id="designNotes" rows="3" placeholder="${k==='wardrobe'?'例如，保留旧毛衣，外套换成适合户外干活的款式':'例如，保留少年的眼型，成年后神态更克制'}"></textarea>
 <p class="sub">会用一次账号额度。只写这一个人物，不上传图片。${draft?'新写的会单独保留，等你确认。':''}</p></div>`,btn('close','取消','soft')+btn('runDesign:'+k,ico('spark')+(k==='profile'?'生成人物设定':k==='face'?'只重新生成长相':'只重新生成穿搭'),'solid'))
}
function startDesign(k){
 if(!$('#designNotes')||busy(lastWork(p,a.id)))return
 const note=$('#designNotes').value.trim()
 if(!note&&!a.description&&!scriptOf(p)&&!Object.values(a.fields).some(Boolean))return toast('请先补充人物的信息或导入剧本')
 const j=enqueue(p,a)
 Object.assign(j,{kind:k==='face'?'profile':k,faceOnly:k==='face',name:a.name+' · '+designTitle(k),whole:!!$('#fullContext')?.checked||!linkedText(p,a),note})
 close();refreshFlow(p,false,a);pump()
}
function designInput(pr,x,j){
 const script=j.whole?scriptOf(pr):linkedText(pr,x)
 if(!j.whole&&!script)throw Error('关联镜头已变更，请重新选择')
 return JSON.stringify({角色:x.name,同一个人已定的样貌:kinLook(x),分级:assetTier(pr,x),镜号:x.links,剧本:script,原始描述:x.description,既有设定:x.fields,不可更改:x.locked,已采用的人物设计:x.profile,本次人物草稿:j.faceOnly||j.kind==='wardrobe'?x.profileDraft:undefined,已有戏服:x.wardrobe,供调整的穿搭草稿:j.kind==='wardrobe'?x.wardrobeDraft||x.autoWardrobe:undefined,补充:x.notes,本轮要求:j.note,所需视角:x.layout})
}
function castingInput(pr,x){
 if(x.type)return JSON.stringify({[categories[x.type]]:x.name,剧本:scriptOf(pr),关联镜头:linkedText(pr,x),描述:x.description,
  设定:x.fields,锁定:x.locked,补充:x.notes,画面:presetName(x.layout,x.type),
  已有来源:[...new Set(x.items.flatMap(m=>[m.origin,m.sourceImage]).filter(Boolean))]})
 return JSON.stringify({角色:x.name,剧本:scriptOf(pr),关联镜头:x.links,人物描述:x.description,
  人物小传:x.profile,已采用的设定:x.fields,锁定:x.locked,补充:x.notes,
  已有来源:[...new Set(x.items.flatMap(m=>[m.origin,m.sourceImage]).filter(Boolean))]})
}
// 同一个人的另一个年纪已经写好样貌，就沿用，只按年龄调整。
function kinLook(x){
 const y=typeof kinOf==='function'&&kinOf(x).find(y=>y.profile?.features||y.profile?.face)
 return y?{来自:y.name,脸型:y.profile.face,五官:y.profile.features,肤色:y.profile.skin,辨识点:y.profile.continuity,身高体态:y.profile.body}:undefined
}
function receiveDesign(x,j,rows,wardrobe){
 const d=rows[0]
 if(rows.length!==1||!d)throw Error('人物设定没有写完整，原设定已保留')
 if(j.faceOnly){
  const changes=Object.fromEntries(appearanceKeys.filter(key=>d[key]?.trim()).map(key=>[key,d[key]]))
  if(!Object.keys(changes).length)throw Error('没有收到长相，原设定已保留')
  x.profileDraft={...(x.profileDraft||x.profile),...changes}
 }else if(j.kind==='wardrobe'){
  if(!d.outfit?.trim())throw Error('没有收到穿搭，原设定已保留')
  x.wardrobeDraft={...d}
 }else{
  if(!(d.bio||d.facts)?.trim()||!wardrobe?.outfit?.trim()||needsFace(x)&&!(d.face?.trim()||d.features?.trim()))throw Error('没有收到完整的人物设定，原设定已保留')
  x.profileDraft={...d};x.wardrobeDraft={...wardrobe}
 }
 if(j.quiet||j.kind==='profile'&&!j.faceOnly&&!x.profile){adoptAll(x,true);delete x.toWrite;j.placed=true;j.detail='写好了，已经放进去';return} // 第一次写，直接放好，不弹窗；想改随时点「人物设定」
 j.detail='写好了，等你确认'
}
function rememberOutfit(x,t,reply){
 if(x.type!==0||!reply.wardrobe?.outfit)return
 t.wardrobe={...reply.wardrobe}
 if(!x.wardrobeDraft&&!x.wardrobe?.collar&&!x.locked.includes('服装')&&(t.clothingAtStart??'')===(x.fields.服装||'')){
  x.autoWardrobe={...t.wardrobe}
 }
}
function designValues(x,part){
 if(x[part+'Draft'])return {...x[part+'Draft']}
 const values={...x[part]}
 for(const [key,field] of Object.entries(designFields[part]))values[key]=x.fields[field]||values[key]||''
 if(part==='wardrobe'&&x.autoWardrobe&&!x.wardrobe?.collar){
  return {...x.autoWardrobe,...Object.fromEntries(Object.entries(x.wardrobe||{}).filter(([,v])=>v))}
 }
 return values
}
function reviewDesign(k){
 const section=(part,title,keys,redo='')=>{
  const labels=part==='profile'?profileLabels:wardrobeLabels,active=designValues(a,part)
  const rows=keys.map(id=>{
   const field=designFields[part][id],locked=field&&a.locked.includes(field)
   const val=(locked?a.fields[field]:active[id])||''
   if(!val&&!needsFace(a)&&part==='profile'&&!['bio','facts','features'].includes(id))return ''
   const old=field?a.fields[field]:a[part]?.[id],name='d_'+part+'_'+id
   return `<div class="designField ${['bio','facts','choices','outfit','collar','continuity','reason'].includes(id)?'span':''}"><label for="${name}">${labels[id]}${locked?' · 已锁定':''}</label><textarea id="${name}" data-part="${part}" data-design="${id}" rows="${Math.max(2,Math.min(5,Math.ceil(val.length/31)))}" ${locked?'readonly':''}>${esc(val)}</textarea>${old&&old!==val?`<small class="sub">当前 · ${esc(old)}</small>`:''}</div>`
  }).join('')
  if(!rows)return ''
  return `<div class="span row designSection"><strong class="grow">${title}</strong>${redo?btn('redesign:'+redo,redo==='face'?'只重新生成长相':'只重新生成穿搭','tiny soft'):''}</div>`+rows
 }
 const full=k==='profile'
 const intro=full?'长相和穿搭可以单独重新生成，另一项不变。':'只改穿搭，小传、长相和参考图不变。'
 const rows=(full?section('profile','人物小传',bioKeys)+section('profile','长相',appearanceKeys,'face'):'')+
  section('wardrobe','穿搭',Object.keys(wardrobeLabels),'wardrobe')
 const route=full&&secondaryFace(a)&&!a.faceRoute&&!headReady(a)
 const search=full&&needsFace(a)&&!secondaryFace(a)&&!taskMedia(a).length&&!headReady(a)
 modal(designTitle(k)+' · '+a.name,`<div class="reviewDesign" data-kind="${k}" data-id="${esc(a.id)}"><p class="span sub">${intro} 锁定项保持不变，修改自动暂存。</p>${rows}</div>`,
 (full?btn('redesign:profile','重新生成人物设定','dim tiny'):'')+'<span class="grow"></span>'+btn('close','稍后处理','soft')+btn('adopt:'+k,route?'采用，再选生成方式':full?'采用人物设定':'采用穿搭',search?'soft':'solid')+(search?btn('adoptFind','采用，再去找参考图','solid'):''),true)
}
document.addEventListener('input',e=>{
 const box=e.target.closest('.reviewDesign'),{design:field,part}=e.target.dataset
 if(!field||!box||box.dataset.id!==a?.id||!designFields[part])return
 a[part+'Draft']??=designValues(a,part)
 a[part+'Draft'][field]=e.target.value;save()
})
function adoptDesign(k,find=false){
 const box=$('.reviewDesign')
 if(!box||box.dataset.id!==a.id||box.dataset.kind!==k)return
 const parts=k==='profile'?['profile','wardrobe']:['wardrobe'],changes={}
 for(const part of parts){
  const d=designValues(a,part)
  for(const t of box.querySelectorAll('[data-part="'+part+'"]'))d[t.dataset.design]=t.value.trim()
  if(part==='profile'&&!d.bio&&!d.facts)return toast('请补充人物小传或剧本依据')
  if(part==='wardrobe'&&!d.outfit&&a.locked.includes('服装')){delete a.wardrobeDraft;continue}
  if(part==='wardrobe'&&!d.outfit){
   if(k==='wardrobe'||a.wardrobeDraft||a.wardrobe?.outfit)return toast('请补充整套穿搭')
   continue
  }
  if(part==='wardrobe'&&k==='profile'&&!a.wardrobeDraft&&!a.autoWardrobe)continue
  changes[part]=d
 }
 for(const [part,d] of Object.entries(changes)){
  for(const [id,key] of Object.entries(designFields[part]))if(!a.locked.includes(key)&&d[id])a.fields[key]=d[id]
  a[part]=d;delete a[part+'Draft']
  if(part==='wardrobe')delete a.autoWardrobe
 }
 a.edited=true;delete a.handoff
 close();render();save();syncRoomFiles(p)
 if(k==='profile'&&secondaryFace(a)&&!a.faceRoute&&!headReady(a))return chooseFaceRoute()
 if(find)searchDialog()
 else toast('已采用'+designTitle(k)+'，仅更新当前人物')
}
async function designAction(k,v){
 switch(k){
 case 'chooseRoute':return chooseFaceRoute()
 case 'faceRoute':return applyFaceRoute(v)
 case 'design':return designDialog(v)
 case 'runDesign':return startDesign(v)
 case 'redesign':return designDialog(v,true)
 case 'adopt':return adoptDesign(v)
 case 'adoptFind':return adoptDesign('profile',true)
 case 'skipCast':a.skipCasting=true;keepPosition();return promptDialog()
 case 'chooseFace':return openFiltered('候选')
 case 'takeHead':close();return pick('candidate','正面肖像')
 case 'makePortrait':close();if(faceTier(a)==='主要'||a.layout==='人物四宫格')chooseLayout('正面肖像');return promptDialog()
 case 'sendScenePrompt':return sendScenePrompt()
 case 'bananaReview':return bananaReview()
 case 'bananaStatus':return imageStatus(v)
 case 'bananaFetch':return fetchImage(v)
 case 'bananaRetryUpload':return retryUpload(v)
 case 'bananaImport':return importImageJob(v)
 case 'bananaResolve':return resolveImage(v)
 case 'bananaEnd':return endImage(v)
 case 'copyRequest':return bridge('copy',p.work.find(j=>j.id===v).request.text||p.work.find(j=>j.id===v).request.requirements||'').then(()=>toast('已复制本次文字'))
 }
}

function referenceIssue(t){
 if(t.sceneRoute==='reference'&&!t.refs.length)return '请先选一张场景参考图'
 if(t.sceneRoute==='text'&&t.refs.length)return '现在是「只用文字生成」，请重新选择生成方式'
 if(t.key==='人物四宫格'&&t.shapeConfirmation&&!t.adjustment){
  if(t.styleTransfer&&t.refs.length!==2)return '请确认风格图和四宫格白模'
  const clothes=t.refs.slice(2)
  if(!t.refs[1]?.template||!t.refs[0]?.file)return '请先确认四宫格的正面肖像和白模'
  if(clothes.some(m=>!m.outfit||!m.roles?.length||clothes.length>1&&m.roles.includes('整套服装')))return '请为每张服装图选择参考部位'
 }
 if(t.refs.some(retiredTemplate))return '此白模已停用，请重新确认身高和比例后生成四宫格'
 if(t.extensionFrom&&t.refs[0]?.id!==t.extensionFrom)return '本次已定稿的正面肖像已变更，请重新选择'
 const refs=t.refs.filter(r=>!r.template)
 if(refs.length>10)return '一次最多使用10张参考图'
 return ''
}
const imageJob=x=>p.work.find(j=>j.asset===x.id&&j.kind==='generate')
const imagePending=x=>p.work.find(j=>j.asset===x.id&&j.kind==='generate'&&['running','unknown'].includes(j.state))
// A stopped Codex turn remains available for recovery, but does not block a
// new instruction. The native side includes its receipt for duplicate checks.
const blockingImage=x=>p.work.find(j=>j.asset===x.id&&j.kind==='generate'&&(j.state==='running'||j.state==='unknown'&&!j.interrupted))
// A text request can wait for the current chat without taking over its image job.
const canQueueWriting=(x,j)=>visualImage(x)&&j?.kind==='generate'&&j.phase!=='正在写提示词'
const canRetryUpload=(j,x)=>!!(x&&j?.state==='resolved'&&j.notStarted&&!j.sentAt&&!j.result&&
 j.request?.key&&j.request.key!=='人物四宫格'&&imageJob(x)===j&&visualRequestMatches(x,j.request))
function bananaReview(){
 if(!$('#prompt')||task?.asset!==a?.id||task.key!==a.layout)return
 if(!visualRequestMatches(a,task))return toast('参考图、用途或设定已变化，请重新生成提示词')
 const current=blockingImage(a)
 if(current)return toast('提示词可以另存为草稿。请先看上一次的结果，再生成新图。')
 task.text=$('#prompt').value.trim()
 if(!task.text)return toast('请先填写提示词')
 if(task.key==='人物四宫格'&&!task.shapeConfirmation){close();return promptDialog()}
 if(task.shape&&!task.shape.split('，').slice(0,2).every(v=>task.text.includes(v)))return toast('请保留本次确认的身高和头身比')
 const issue=referenceIssue(task)
 if(issue)return toast(issue)
 return submitImageRequest(p,a,structuredClone(task),true)
}
function receiptPage(value){
 return typeof value==='string'?value.split(/[\r\n\u2028\u2029]/,1)[0].trim():''
}
function imageStatus(id){
 const j=p.work.find(r=>r.id===id&&r.kind==='generate')
 if(!j)return
 const x=p.assets.find(o=>o.id===j.asset)
 const m=x?.items.find(m=>m.id===j.result)
 const pending=j.state==='unknown',working=busy(j),retry=canRetryUpload(j,x)&&!imagePending(x)
 let controls=pauseJobButton(j,'soft')
 if(!working&&!m&&!j.withdrawn)controls+=j.pauseRequested&&j.channel?openRoomButton(j):''
 if(pausingJobs.has(id))controls=btn('close','正在暂停…','soft')
 else if(retry&&j.skillUnavailable)controls+=btn('bananaRetryUpload:'+id,'重新检查并生成','solid')
 else if(retry)controls+=(j.space?btn('bananaFetch:'+id,'已手动发送，取回图片','dim tiny'):'')+btn('bananaRetryUpload:'+id,'确认未发，重新生成','solid')
 else if(pending)controls+=btn('bananaResolve:'+id,'结束跟进','dim tiny')+btn('bananaImport:'+id,'手动导入','soft')+btn('bananaFetch:'+id,'取回图片','solid')
 else controls+=working?btn('close','后台继续','solid'):m?btn('viewResult:'+id,'查看成图','solid'):btn('goto:'+j.asset,'返回资产','solid')
 modal(j.name,`<section class="designAsk" data-image-job="${esc(id)}"><strong>${esc(j.detail)}</strong>
 <p class="sub">${new Date(j.date).toLocaleString('zh-CN')} · ${esc(j.model||jobProvider(j).name)+' · '+esc(jobProvider(j).via)}${j.size?' · '+esc(j.size):''}</p>
 ${retry?'<p>上次没有提交成功。重试会沿用原来的要求和附件，生成前先请你确认模型。</p>':j.notStarted&&j.request.key==='人物四宫格'?'<p>请返回人物，重新确认本次身高和头身比后再生成。</p>':''}
 ${x&&[1,2].includes(x.type)&&j.request.text?.trim()?'<div class="row draftReady"><span>提示词已保存 · '+j.request.refs.length+'张参考图</span>'+btn('readWriting:'+j.id,ico('doc')+'查看提示词','soft tiny')+'</div>':''}
 ${progressLog(j)}
 ${m?`<img class="returnedImage" src="${source(m)}" alt="本次生成的图">`:''}
 ${pending?'<p>请先核对原任务。点「取回图片」只查找已有图片，不会再次生成。也可下载后手动导入。</p>':''}
 ${outfitSummary(j.request)}${j.url?`<p class="sub copyable">${esc(receiptPage(j.url))}</p>`:''}
 ${j.request.adjustment?`<p class="copyable">${adjustmentLabel(j.request.adjustment)} · ${esc(j.request.adjustment.note||'按新增参考图调整')}</p>`:''}
 ${j.request.styleTransfer?'<p class="sub">切换风格 · '+(x?.type===1?'所选场景图只供 AI 记下有什么、摆在哪':'所选人物图只供 AI 提取记忆点')+'。下方是交给图片模型的参考。</p>':''}
 <details ${pending?'open':''}><summary>本次要求和参考图</summary><div class="designLinks">${btn('copyRequest:'+j.id,'复制本次文字','tiny soft')}${j.request.refs.length?btn('revealTask','在访达中显示','tiny soft'):''}</div><div class="reviewSources">${referenceStrip(j.request.refs,true)}</div><div class="copyable sendText">${esc(j.request.text||j.request.adjustment?.note||j.request.requirements||(j.request.sceneRoute==='text'?'由 AI 根据剧本和场景文字设定设计':'由 AI 结合剧本和参考图设计'))}</div></details></section>`,controls)
 task=j.request
}
function imageUpdate(pr,x,j){
 syncSceneSend()
 // Update only the status. Never replace an open editor or send its changes mid-job.
 const notice=$('#draftInfo')
 if(notice?.dataset.waitingImage===j.id&&!busy(j)){
  notice.textContent=j.result?'成图已保存，关闭弹窗后可查看。修改后的文字可另存为草稿。':
   (j.notStarted?'这次没有提交，没有生成图片。':'还不确定这张有没有做好。')+'提示词已保存，可以继续编辑或复制。'
 }
 appendTaskProgress(pr,j,'工作台',j.detail)
 refreshFlow(pr,false,x)
 if(p===pr&&$('[data-image-job]')?.dataset.imageJob===j.id){
  if(editingAddition(j))return
  const details=$('[data-image-job] details').open,offset=$('#overlay .scroll').scrollTop
  imageStatus(j.id)
  $('[data-image-job] details').open=details
  $('#overlay .scroll').scrollTop=offset
 }
}
async function submitImageRequest(pr,x,t,closeOnSubmit,agreed=false){ // agreed：这一轮开始前已经确认过
 if(t.key==='人物四宫格'&&!t.adjustment){ // 只有定稿的正面肖像能生成四宫格，而且一定是现在定稿的这一张
  const face=faceFor(x,t.look)
  if(!face||t.styleTransfer)return toast('先把一张正面肖像定稿，再在它下面点「生成四宫格」')
  if(t.refs[0]?.id!==face.id||!sameFile(face,t.refs[0].file))return toast('定稿的脸刚刚换了，请在新的那张上再点一次')
 }
 const inputIssue=imageInputIssue(x,t,pr)
 if(inputIssue)return toast(inputIssue)
 const pending=imagePending(x)
 const checkPrevious=pending?.state==='unknown'&&(pending.interrupted||x.type===1&&t.fromSceneDialog&&pending.id===t.previousSceneJob)
 if(busy(lastWork(pr,x.id))||(pending&&!checkPrevious))return toast('当前资产还有待处理的任务，请在「资产清单」的「本项目任务」里查看')
 const issue=referenceIssue(t)
 if(issue)return toast(issue)
 if(t.key==='人物四宫格'&&!t.shapeConfirmation)return promptDialog()
 if(!agreed){
  const free=!t.adjustment&&!t.look&&t.key!=='人物四宫格'&&(!t.text?.trim()||t.anyFrame) // 提示词已经写好的、改图的、四宫格，画幅都不变
  const now=(t.adjustment?t.frame:frameOf(x,t.key))||usualFrame(t.key)
  const c=await confirmDraw({request:t,name:x.name,kind:t.layout+(t.adjustment?' · '+adjustmentLabel(t.adjustment):''),refs:t.refs,wish:t.adjustment?t.adjustment.note:t.outfitNote||t.requirements,frame:free?now:'',usual:usualFrame(t.key),fixed:now,from:t.prefer||drawAgain(x,aimOf(x,{kind:'generate',request:t})),lead:sayFor(x,t)})
  if(!c)return
  if(p!==pr||x!==a||busy(lastWork(pr,x.id))||pending!==imagePending(x)||imageInputIssue(x,t,pr))return toast('任务或素材刚刚变了，请再点一次生成')
  useDraw(x,c);if(free){setFrame(x,t.key,c.frame);t.frame=frameOf(x,t.key)||undefined}
 }
 delete t.prefer;t.provider=modelKey(x)
 if(byCanvas(t.provider))t.canvas=canvasSet(x);else delete t.canvas
 const idx=channelNames.indexOf(assetChannel(x))
 if(!t.adjustment&&t.fromExpansionMenu&&t.key==='人物四宫格'){
  x.fields.身高=t.shapeConfirmation.height
  x.fields.头身比=t.shapeConfirmation.ratio
  x.shapePreference=t.shapePreference
  if(!t.look)x.sheetOutfit={portrait:t.refs[0].id,note:t.outfitNote||'',images:structuredClone(t.refs.slice(2))}
  x.edited=true
 }
 if(!t.adjustment&&t.roomBrief&&pr.roomDrafts?.[idx]?.trim()===t.roomBrief)delete pr.roomDrafts[idx]
 const j=enqueue(pr,x)
 // ZIMU-PERSON-clear start
 delete x.autoWhy // 新任务已确认，状态跟随本次请求。
 // ZIMU-PERSON-clear end
 Object.assign(j,{kind:'generate',model:jobProvider({request:t}).name,channel:assetChannel(x),name:x.name+(t.styleVariant?.label?' · '+t.styleVariant.label:'')+' · '+t.layout+(t.adjustment?' · '+adjustmentLabel(t.adjustment):''),request:t,confirmedAt:Date.now(),browserStarted:false,state:'running',phase:'准备中',detail:'正在准备生成任务'})
 if(t.styleTransfer)indexStyleReference(x,j)
 if(t.look&&!t.adjustment)keepLook(x,t.look)
 if(pr===p&&x===a&&['参考','已定稿'].includes(filter))filter='全部' // 进度和新图都在「全部」里
 if(closeOnSubmit)close()
 imageUpdate(pr,x,j)
 await runImage(pr,x,j,false)
}
async function retryUpload(id){
 const pr=p,j=pr.work.find(o=>o.id===id&&o.kind==='generate'),x=pr.assets.find(o=>o.id===j?.asset)
 if(!canRetryUpload(j,x)||$('[data-image-job]')?.dataset.imageJob!==id)return
 if(busy(lastWork(pr,x.id))||imagePending(x))return toast('请先处理当前进行中的任务')
 const issue=referenceIssue(j.request)
 if(issue)return toast(issue)
 const was=j.request
 const c=await confirmDraw({name:x.name,kind:was.layout,refs:was.refs,before:was.text?'沿用原任务文字：'+was.text:'',wish:was.adjustment?.note||was.requirements,fixed:was.frame||usualFrame(was.key),from:tidyDraw({way:was.provider,model:was.canvas?.model,size:was.canvas?.size}),lead:drawSay.resend})
 if(!c)return
 if(p!==pr||!canRetryUpload(j,x)||busy(lastWork(pr,x.id))||imagePending(x))return toast('任务已变化，请再点一次')
 const request={...structuredClone(was),provider:c.way};if(byCanvas(c.way))request.canvas={model:c.model,size:c.size,...c.way==='jimeng'?{price:c.price}:{}};else delete request.canvas
 useDraw(x,c)
 const retry=enqueue(pr,x)
 Object.assign(retry,{kind:'generate',model:jobProvider({request}).name,channel:assetChannel(x),name:j.name,request,retryOf:j.id,
  confirmedAt:Date.now(),browserStarted:false,state:'running',phase:'准备中',detail:'正在准备'})
 close();imageUpdate(pr,x,retry)
 await runImage(pr,x,retry,false)
}
async function runImage(pr,x,j,resume){
 const t=j.request,channel=j.channel=assetChannel(x),lock=roomGroup(pr)+'/'+channel+'/'+j.id // 可以连着提交多张，谁先谁后由本项目任务中心排
 let locked=false
 try{
  if(roomLocks.has(lock)){
   j.phase='排队中';j.detail='等待当前'+channel+'任务完成';imageUpdate(pr,x,j)
   while(roomLocks.has(lock)&&busy(j))await new Promise(done=>setTimeout(done,300))
   if(!busy(j))return
  }
  roomLocks.add(lock);locked=true
  j.submissionStageVersion=5
  // ZIMU-PERSON-reuse start
  if(!resume&&runImage.preparePrompt){
   await runImage.preparePrompt(pr,x,j)
   if(!busy(j))return
  }
  // ZIMU-PERSON-reuse end
  if(!resume&&(t.refPlan||[1,2].includes(x.type))){
   const changed='参考图、用途或设定已变化，请重新生成提示词。'
   const issue=imageInputIssue(x,t,pr)
   if(issue)throw Error(issue)
   if(t.refs.length&&!t.text?.trim()){
    // Keep the room lock and the exact same attachment list across the two turns.
    j.phase='正在写提示词'
    j.detail=t.refPlan?'正在看图，按所选范围调整'+t.category+'提示词':'AI 将结合剧本和关联镜头，逐张分析'+t.refs.length+'张'+t.category+'参考图'
    imageUpdate(pr,x,j)
    const draft=await sendCodexTask(pr,j,'prompt',requestText(pr,x,t),x)
    if(!busy(j))return
    if(!draft.text?.trim())throw Error('没有收到本次参考图的专属提示词。')
    t.text=draft.text.trim()
    if(t.refPlan&&draft.wardrobe)t.wardrobe=draft.wardrobe
    j.promptReadyAt=Date.now()
    save()
    if(!visualRequestMatches(x,t,pr))throw Error(changed)
    appendTaskProgress(pr,j,'工作台','专属提示词已保存，将连同这'+t.refs.length+'张原图交给'+jobProvider(j).name)
    if(x.type!==0)offerWriting(pr,x,j)
   }
  }
  j.phase=resume?'取回中':'连接中'
  j.detail=resume?'正在取回已有成图，不会重发':(j.promptReadyAt?'提示词已保存，':'')+'正在交给'+jobProvider(j).name
  // ZIMU-PERSON-reused start
  if(!resume&&j.reusedPromptFrom)j.detail='沿用上次的出图提示词，正在交给'+jobProvider(j).name
  // ZIMU-PERSON-reused end
  const input=resume?JSON.stringify({资产:t.name,画面:t.layout,操作:'只取回已有结果'}):requestText(pr,x,t)
  j.deliveryUncertain=true
  imageUpdate(pr,x,j)
  const r=await sendCodexTask(pr,j,resume?'imageFetch':'imageGenerate',input,x)
  if(!busy(j))return
  if(r.url)j.url=receiptPage(r.url)
  acceptImagePrompt(j,r)
  if(r.status==='saved'&&r.file)attachResult(pr,x,j,r)
  else{
   rememberOutfit(x,t,r)
   j.notStarted=(!resume||r.definite===true)&&r.status==='notStarted'
   j.skillUnavailable=j.notStarted&&r.skillUnavailable===true
   j.withdrawn=j.notStarted&&r.withdrawn===true
   if(j.notStarted){j.deliveryUncertain=false;j.phase=r.phase||'未提交'}
   j.state=j.notStarted?'resolved':'unknown'
   j.detail=r.detail||'还未收到图片，请稍后再查一次。'
  }
 }catch(e){
  if(!busy(j))return
  if(!resume&&!j.deliveryUncertain){
   j.notStarted=true;j.state='resolved';j.phase='未提交';j.detail=(e.message||String(e))+' 这次没有提交，没有生成图片。'
  }else{
   j.notStarted=false;j.state='unknown';j.detail=(e.message||String(e))+' 请先点「取回图片」核对，不会自动重发。'
  }
 }finally{
  if(locked){roomLocks.delete(lock);pump()}
  imageUpdate(pr,x,j)
  if(j.result)presentResult(pr,x,j)
 }
}
function acceptImagePrompt(j,r){
 const actual=r.finalPrompt?.trim()
 if(!actual||!j.request||j.request.text===actual)return
 if(j.request.text){
  if(!j.progress?.some(row=>row.source==='追加要求'))return
  j.originalPrompt??=j.request.text
 }
 // Preserve the original editor object and other jobs sharing this request.
 j.request={...j.request,text:actual}
}
function attachResult(pr,x,j,r){
 rememberOutfit(x,j.request,r)
 completeImage(pr,x,j,r.file,true)
 j.size=r.size;j.preview=!!r.preview
 if(r.url)j.url=receiptPage(r.url)
 acceptImagePrompt(j,r)
 if(j.preview)j.detail='已保存网页成图，等待你选用。未收到原图下载回执。'
 pr.updated=Date.now()
}
async function recoverImages(){
 let latest
 for(const pr of db.projects)for(const j of pr.work){
  if(j.kind!=='generate'||j.state!=='unknown'||j.result||!j.request)continue
  const x=pr.assets.find(o=>o.id===j.asset)
  if(!x)continue
  try{
   const r=await bridge('imageReceipt',j.id,roomContext(pr))
   if(!r?.file)continue
   attachResult(pr,x,j,r)
   if(!latest||j.date>latest[2].date)latest=[pr,x,j]
  }catch(e){j.detail='成图暂未关联 · '+(e.message||String(e))}
 }
 return latest
}
let waitingResult=null
function editingResultBlocked(){
 return $('#overlay').firstElementChild||drag||popAnchor||document.activeElement?.matches('textarea,input,[contenteditable="true"]')
}
function resumeResult(){
 if(!waitingResult)return
 requestAnimationFrame(()=>{
  if(!waitingResult||editingResultBlocked())return
  const args=waitingResult;waitingResult=null
  presentResult(...args)
 })
}
for(const event of ['focusout','pointerup','keyup','click'])document.addEventListener(event,resumeResult,true)
function presentResult(pr,x,j,requested=false){
 if(!db.projects.includes(pr)||!pr.assets.includes(x))return
 const m=x.items.find(m=>m.id===j.result&&!m.archived)
 if(!m)return
 const viewing=$('[data-image-job]')?.dataset.imageJob===j.id
 if(!requested&&!viewing&&(pr!==p||x!==a||$('#workRows'))){
  toast(pr.name+' · '+x.name+'的成图已保存，可在右上角「全部任务」查看')
  return
 }
 if(viewing)close()
 bridge('activateResult').catch(e=>toast(e.message))
 // Preserve an unrelated editor or dialog until the user finishes it.
 waitingResult=null
 if(editingResultBlocked()){
  waitingResult=[pr,x,j,requested]
  toast(x.name+'的成图已保存，结束编辑后自动显示')
  return
 }
 pr.tab=x.type;pr.choice[x.type]=x.id
 if(pr!==p)selectProject(pr)
 else{query='';collapsed['tier/'+assetTier(pr,x)]=false;bridge('tab',String(x.type));selectAsset(x.id)}
 returnedId=m.id
 if(j.request.fromExpansionMenu||j.request.styleTransfer||j.request.adjustment){mode=a.layout==='仅文字'?1:0;filter='全部';heading()}
 else if(a.layout==='仅文字')mode=1
 stage()
 const tile=$$('.pickTile').find(el=>el.dataset.picture===m.id)
 tile?.scrollIntoView({block:'nearest'})
}
function completeImage(pr,x,j,file,auto){
 const existing=x.items.find(m=>sameFile(m,file))
 if(existing&&existing.output!==j.request.key)throw Error('这张图已用作其他素材，请核对是否为本次成图')
 const m=existing||{id:uid(),file,name:j.request.layout+' · '+new Date().toLocaleString('zh-CN'),kind:'候选',roles:['整体参考'],enabled:false,output:j.request.key,generated:auto,job:j.id}
 if(!existing){
  const version=j.request.styleVariant
  if(version)m.styleLabel=version.label||'新风格'
  if(j.request.look)m.look=j.request.look.id
  x.items.push(m)
 }
 j.state='done';j.result=m.id;j.detail='已放进「成图」，满意就点「定稿」';delete x.handoff
 if(j.request.adjustment&&x.final)x.fresh=m.id // 改好的这张等你决定要不要换上
 if(pr===p&&x===a&&mode===0)castOpen=true
}
async function fetchImage(id){
 const pr=p,j=pr.work.find(j=>j.id===id&&j.kind==='generate'),x=pr.assets.find(x=>x.id===j?.asset)
 if(!x||pausingJobs.has(id)||j?.state!=='unknown'&&!canRetryUpload(j,x))return
 delete j.pauseRequested;j.notStarted=false;j.uploadStopped=false;j.browserStarted=true;j.interrupted=false
 j.state='running';j.phase='取回中';imageUpdate(pr,x,j);await runImage(pr,x,j,true)
}
async function importImageJob(id){
 const pr=p,j=pr.work.find(j=>j.id===id&&j.kind==='generate'),x=pr.assets.find(x=>x.id===j?.asset)
 if(!x||j.state!=='unknown')return
 const files=await bridge('pick','image')
 if(!files.length)return
 if(files.length!==1)return toast('请选择本次生成的1张图片')
 if(!pr.work.includes(j)||!pr.assets.includes(x)||j.state!=='unknown'||j.result)
  return toast('任务已更新，未替换已有结果')
 completeImage(pr,x,j,files[0].value,false);imageUpdate(pr,x,j)
}
function resolveImage(id){
 modal('结束这次跟进？','<p>只结束工作台内的等待，保留本次记录。不会取消已提交的生成，也不会重新发送。可以先去谷歌账号的记录里看一眼有没有出图。</p>',btn('bananaStatus:'+id,'返回','soft')+btn('bananaEnd:'+id,'确认结束','solid'))
}
function endImage(id){
 const j=p.work.find(r=>r.id===id&&r.kind==='generate')
 if(j?.state==='unknown'){delete j.pauseRequested;j.state='resolved';j.detail='已手动结束跟进，未重发';close();render();save()}
}
