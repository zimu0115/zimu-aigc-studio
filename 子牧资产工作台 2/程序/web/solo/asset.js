'use strict'
// 独立的「子牧资产工作台」。资产页还是原来那一套，这里只加一张「新建台」，并去掉剧本、镜头、分级这些用不上的。
// 新建台是一轮对话：文生图——说一段话，AI 写好设定、给几个方向和提示词，挑一个就画；图生图——找图或给图，再选整体参考还是局部对标。
// 说法（剧本、镜头、视频……）的替换在「说法.json」里，由后台发网页时换掉，原文件不动。
;(()=>{ // 包起来，名字不和原来的页面打架
const ART=['写实','日漫','国风','3D 动画','厚涂插画']
const ASKS=[
 {what:'人物',way:'长相方向',hint:'粘贴写好的人物小传、人物设计，或者直接说你想要一个什么样的人。\n例如：二十七八岁的女调香师，话少，左眉尾有一道浅疤',small:'还有什么要求？例如，换成短发、年纪再大一点（选填）',
  picks:{性别:['女','男'],年龄:['儿童','少年','青年','中年','老年'],气质:['清冷','温柔','英气','明朗','阴郁','痞气','书卷气','沧桑'],年代:['现代','民国','古代','奇幻','未来'],画风:ART}},
 {what:'场景',way:'设计方向',hint:'粘贴写好的场景描述，或者直接说你想要一个什么样的地方。\n例如：临街的老照相馆，一面墙挂满相框，下午的光斜着照进来',small:'还有什么要求？例如，不要窗帘、墙面旧一点（选填）',
  picks:{室内外:['室内','室外'],时间:['清晨','白天','黄昏','夜晚'],年代:['现代','民国','古代','奇幻','未来'],氛围:['温馨','冷清','热闹','神秘','破旧','高级'],画风:ART}},
 {what:'道具',way:'设计方向',hint:'粘贴写好的道具描述，或者直接说你想要一个什么样的东西。\n例如：一只铜壳怀表，表盖内侧刻着两个人名，玻璃有裂纹',small:'还有什么要求？例如，颜色再旧一点（选填）',
  picks:{年代:['现代','民国','古代','奇幻','未来'],材质:['金属','木头','布料','皮革','玻璃','陶瓷','纸','塑料'],新旧:['全新','用旧了','破损'],画面:['四视图','单体特写'],画风:ART}},
 {what:'音色',hint:'粘贴声音描述，或者直接说你想要一个什么样的声音。\n例如：四十多岁的男人，嗓子有点哑，说话慢，像在讲故事',
  picks:{性别:['女声','男声'],年龄:['儿童','少年','青年','中年','老年'],音色:['低沉','清亮','沙哑','温柔','磁性','甜美'],语速:['慢','适中','快'],情绪:['平静','亲切','冷淡','活泼','威严']}}]
const MANY=['气质','氛围','材质','音色','情绪'] // 这几项可以多选
const talk=(pr=p,n=pr.tab)=>{pr.compose??=[];return pr.compose[n]??={way:'text',text:'',picks:{}}}
const deskOn=()=>ready&&!!p&&(!a||!!talk().open)
const said=t=>Object.entries(t.picks||{}).filter(([,v])=>v?.length).map(([k,v])=>k+'：'+[].concat(v).join('、'))
const wordsOf=t=>[t.text?.trim(),said(t).join('；')].filter(Boolean).join('\n')
const seg=(act,list,now,label)=>'<div class="zSeg" role="radiogroup" aria-label="'+label+'">'+list.map(([k,n])=>'<button type="button" role="radio" data-solo="'+act+':'+k+'" aria-checked="'+(k===now)+'">'+n+'</button>').join('')+'</div>'
const go=(act,html,style='soft',title='')=>'<button type="button" class="'+style+'" data-solo="'+act+'"'+(title?' title="'+esc(title)+'"':'')+'>'+html+'</button>'

// ---- 新建台的三个样子：说需求、AI 在想、挑方向 ----
function pickRows(t,skip=[]){
 return '<div class="soloPicks">'+Object.entries(ASKS[p.tab].picks).filter(([k])=>!skip.includes(k)).map(([k,list])=>'<div><span>'+k+'</span><p>'+list.map(v=>'<button type="button" data-solo="pick:'+k+':'+v+'" aria-pressed="'+[].concat(t.picks[k]||(k==='画风'?'写实':[])).includes(v)+'">'+v+'</button>').join('')+'</p></div>').join('')+'</div>'
}
function askView(t){
 const k=ASKS[p.tab],voice=p.tab===3,bad=t.job?.state==='bad'?'<p class="soloBad" role="alert">'+esc(t.job.note)+'</p>':''
 if(voice){
  const free=p.assets.filter(x=>x.type===0&&!x.styleParent&&!p.assets.some(v=>v.type===3&&v.name===x.name))
  return '<h2>做一个音色</h2>'+(free.length?'<section class="soloCard soloPeople"><strong>给做好的人物配声音</strong><p>'+free.slice(0,12).map(x=>go('voiceFor:'+x.id,esc(x.name),'soft')).join('')+'</p></section>':'')
   +'<section class="soloCard"><textarea id="soloText" rows="4" maxlength="20000" placeholder="'+esc(k.hint)+'">'+esc(t.text)+'</textarea>'+pickRows(t)+'<div class="soloGo"><span>先写声音描述和台词，看过再生成</span>'+go('voiceFile',ico('import')+'导入本地声音')+go('voiceNew',ico('spark')+'写声音','solid')+'</div></section>'
 }
 const head='<h2>做一个'+k.what+'</h2>'+seg('way',[['text','文生图'],['image','图生图']],t.way,'用什么方式做')
 if(t.way==='text')return head+'<section class="soloCard"><textarea id="soloText" rows="6" maxlength="20000" placeholder="'+esc(k.hint)+'">'+esc(t.text)+'</textarea>'+pickRows(t)+bad+'<div class="soloGo"><span>AI 补全设定，给几个'+k.way+'挑。这一步不画图</span>'+go('think',ico('spark')+(p.tab?'想方案':'想形象'),'solid')+'</div></section>'
 const use=p.tab===0?'<div class="soloUse" role="radiogroup" aria-label="怎么用参考图">'+[['whole','整体参考','照着一张图的长相和感觉，重新设计一个人'],['part','局部对标','指定谁的眉眼、谁的脸型、谁的发型，拼出一张新脸']].map(([v,n,s])=>'<button type="button" role="radio" data-solo="use:'+v+'" aria-checked="'+((t.use||'whole')===v)+'"><b>'+n+'</b><small>'+s+'</small></button>').join('')+'</div>':''
 return head+'<section class="soloCard">'+use+pickRows(t)+'<textarea id="soloText" rows="2" maxlength="20000" placeholder="'+esc(k.small)+'">'+esc(t.text)+'</textarea>'
  +'<div class="soloFrom">'+[['find','search','网上找图','按上面选的条件去 Pinterest 找'],['eagle','layers','从 Eagle 选','用你收藏好的图'],['file','import','导入图片','也可以直接拖进来、粘贴进来']].map(([v,i,n,s])=>go('from:'+v,ico(i)+'<b>'+n+'</b><small>'+s+'</small>','soloSource')).join('')+'</div></section>'
}
const bubble=(t,edit)=>'<div class="soloSaid"><p class="copyable">'+esc(wordsOf(t)||'随便想一个')+'</p>'+(edit?go('again',ico('pen'),'icon','改一改需求，重新想'):'')+'</div>'
const waitView=t=>bubble(t)+'<section class="soloCard soloWait"><b class="easySpin"></b><span id="soloNote">'+esc(t.job.note)+'</span><small id="soloClock"></small>'+go('stop','停止')+'</section>'
const itemOf=t=>t.result.items[Math.min(t.who||0,t.result.items.length-1)]
const wayOf=it=>it.ways[it.on||0]||it.ways[0]
function resultView(t){
 const r=t.result,it=itemOf(t),w=wayOf(it),k=ASKS[p.tab],f=o=>(it.fields||[]).find(x=>x.key===o)?.value
 const facts=p.tab===0?[f('年龄'),it.profile?.body?.split(/[。；]/)[0],f('服装')||it.wardrobe?.outfit?.split(/[。；]/)[0]]:[it.description]
 const lines=o=>p.tab===0?[['脸型',o.face],['五官',o.features],['发型',o.hair]].map(([n,v])=>'<li><i>'+n+'</i><span>'+esc(v)+'</span></li>').join(''):''
 return bubble(t,true)+'<section class="soloCard soloReply">'
  +(r.items.length>1?'<div class="soloWho">'+seg('who',r.items.map((x,i)=>[String(i),esc(x.name)]),String(t.who||0),'看哪一个')+'</div>':'')
  +'<header><h3>'+esc(it.name)+(t.asset?' · 换个'+k.way:'')+'</h3><p>'+esc(it.summary)+'</p></header><p class="soloFacts copyable">'+facts.filter(Boolean).map(esc).join('　·　')+'</p>'
  +'<h4>挑一个'+k.way+'</h4><div class="soloWays" role="radiogroup" aria-label="'+k.way+'">'+it.ways.map((o,i)=>'<button type="button" role="radio" data-solo="choose:'+i+'" aria-checked="'+(o===w)+'"><b>'+esc(o.title)+ico('check')+'</b><span>'+esc(o.look)+'</span>'+(lines(o)?'<ul>'+lines(o)+'</ul>':'')+'</button>').join('')+'</div>'
  +'<details class="soloPrompt"'+(t.peek?' open':'')+'><summary>看提示词，可以直接改</summary><textarea id="soloPrompt" rows="7" aria-label="提示词">'+esc(w.prompt)+'</textarea></details>'
  +(t.job?.state==='bad'?'<p class="soloBad" role="alert">'+esc(t.job.note)+'</p>':'')
  +'<div class="soloGo"><input id="soloFix" maxlength="2000" placeholder="哪里要改？说一句，例如，'+['眼睛再细长一点','窗户再大一点，光从右边来','再旧一点，边角有磕碰'][p.tab]+'" value="'+esc(t.fix||'')+'">'+go('fix','按这句改')+go('draw',ico('spark')+'生成图片','solid')+'</div></section>'
}
function drawDesk(){
 const el=$('#stage'),t=talk(),view=t.job?.state==='run'?'wait':t.result?'result':'ask'
 const sig=JSON.stringify([p.id,p.tab,view,t.way,t.use,t.picks,t.who,t.result?.items.map(i=>[i.name,i.on]),t.result?.at,t.job?.state==='bad'&&t.job.note,p.tab===3&&p.assets.map(x=>x.name),view==='ask'&&t.clean,!!a])
 el.className='casting soloStage'
 if(el._solo===sig&&el.querySelector('.soloDesk'))return tickNote()
 const old=el.querySelector('.soloScroll'),top=old&&el._soloView===view?old.scrollTop:0,inside=old?.contains(document.activeElement)?document.activeElement:null,keep=inside&&[inside.id,inside.dataset.solo]
 el._solo=sig;el._soloView=view
 el.innerHTML=(a?'<div class="soloBack">'+btn('deskClose',ico('left')+'返回','soft tiny')+'</div>':'')+'<div class="soloScroll"><div class="soloDesk '+view+'">'+(view==='wait'?waitView(t):view==='result'?resultView(t):askView(t))+'</div></div>'
 el.querySelector('.soloScroll').scrollTop=top
 if(keep){const back=keep[0]?$('#'+keep[0]):keep[1]&&$('[data-solo="'+CSS.escape(keep[1])+'"]');back?.focus({preventScroll:true})}
 tickNote()
}
function tickNote(){
 const t=talk(),c=$('#soloClock');if(!c||t.job?.state!=='run')return
 if($('#soloNote').textContent!==t.job.note)$('#soloNote').textContent=t.job.note
 c.textContent=clockText(t.job.at)
}
setInterval(()=>{if(ready&&deskOn())tickNote()},1000)

// ---- 一轮对话：发出去、等结果、按一句话重写。刷新或重开软件，会接着等原来那一次 ----
function think(fix=''){
 const t=talk(),b={类别:ASKS[p.tab].what,用户的话:t.text.trim(),已选:Object.fromEntries(Object.entries(t.picks).filter(([k,v])=>k!=='画风'&&v?.length)),画风:t.picks.画风||'写实'}
 if(fix){b.上一版={items:t.result.items.map(({on,...x})=>x)};b.这次要改=(t.result.items.length>1?'「'+itemOf(t).name+'」':'')+fix}
 t.job={id:uid(),state:'run',note:'正在读你的描述',at:Date.now(),words:JSON.stringify(b),fix};save();drawDesk();library();waitJob(p,p.tab,t)
}
async function waitJob(pr,n,t){
 const j=t.job
 try{
  const r=await desk.call('asset','codexTask',{id:j.id,step:'compose',value:j.words,title:ASKS[n].what+' · 想'+ASKS[n].way,project:pr.id},text=>{j.note=text;if(p===pr&&p.tab===n&&deskOn())tickNote()})
  if(t.job!==j)return
  const items=(r.items||[]).filter(x=>x.ways?.length&&x.name?.trim());if(!items.length)throw Error('这次没有写完整，请再点一次。')
  const was=t.result&&itemOf(t);for(const x of items)x.on=j.fix&&was?Math.min(was.on||0,x.ways.length-1):0
  const all=j.fix&&t.result?.items.length>1?t.result.items.map(o=>items.find(x=>x.name===o.name)||(o===was&&items.length===1?items[0]:o)):items // 只改其中一个时，没交回来的那几个照旧留着
  t.result={items:all,answer:r.answer||'',at:Date.now()};t.who=Math.min(j.fix?t.who||0:0,all.length-1);t.fix='';delete t.job
  if(!(p===pr&&p.tab===n&&deskOn()))toast(items[0].name+'的'+ASKS[n].way+'想好了')
 }catch(e){if(t.job===j)t.job={state:'bad',note:e.message||String(e)}}
 save(pr);if(p===pr){library();if(p.tab===n&&deskOn())drawDesk()}
}
{const wait=setInterval(()=>{if(!ready)return;clearInterval(wait);for(const pr of db.projects)(pr.compose||[]).forEach((t,n)=>{if(t?.job?.state==='run')waitJob(pr,n,t)})},300)}

// ---- 从新建台变成一项资产 ----
const freeName=base=>{const has=n=>p.assets.some(x=>x.type===p.tab&&x.name===n);if(!has(base))return base;let n=2;while(has(base+' '+n))n++;return base+' '+n}
function tidy(){ // 只起了个头、什么都没放进去的，离开时收走
 const gone=p.assets.filter(x=>x.blank&&x!==a&&!x.items.length&&!p.work.some(j=>j.asset===x.id));if(gone.length)p.assets=p.assets.filter(x=>!gone.includes(x))
}
function bear(name,description){
 const x=make(p.tab,freeName(name),description);p.assets.push(x);query='';return x
}
const ideaKey=x=>JSON.stringify([x.name,x.description,x.fields,x.profile,x.wardrobe,x.artStyle])
const mainKey=x=>x.type===0?'正面肖像':x.layout
function wearIdea(x,it,t){
 const w=wayOf(it),many=t.result.items.length>1
 x.description=x.type===0?(many?it.profile?.facts||it.summary:wordsOf(t)||it.summary):it.description
 for(const f of it.fields||[])if(f.key in x.fields&&f.value?.trim())x.fields[f.key]=f.value.trim()
 if(x.type===0){x.layout='正面肖像';x.profileDraft={...it.profile,face:w.face,features:w.features,temperament:w.temperament,hair:w.hair};x.wardrobeDraft={...it.wardrobe};adoptAll(x)}
 else if(x.type===2)x.layout=t.picks.画面==='单体特写'?'单体特写':'道具四视图'
 x.artStyle=t.picks.画风||'写实';x.summary=it.summary;x.idea=w.prompt.trim();x.talk={way:'text',text:t.text,picks:structuredClone(t.picks),result:{items:[structuredClone(it)],answer:t.result.answer,at:Date.now()}}
 x.ideaKey=ideaKey(x);delete x.blank
}
async function drawIdea(){
 const pr=p,t=talk(),it=itemOf(t),w=wayOf(it),n=p.tab,key=n===0?'正面肖像':n===1?'场景空镜':t.picks.画面==='单体特写'?'单体特写':'道具四视图'
 if(!w.prompt.trim())return toast('提示词是空的，写一点再生成')
 const bound=t.asset&&p.assets.find(x=>x.id===t.asset);if(bound&&busy(lastWork(p,bound.id)))return toast('「'+bound.name+'」还有一张正在做，做好再点')
 const c=await confirmDraw({name:it.name,kind:presetName(key,n),frame:usualFrame(key),usual:usualFrame(key),lead:drawSay.ready});if(!c||p!==pr||p.tab!==n)return
 let x
 if(bound){x=bound;wearIdea(x,it,t)}
 else for(const o of t.result.items){const y=bear(o.name,'');wearIdea(y,o,t);if(o===it)x=y}
 const more=bound?0:t.result.items.length-1
 p.compose[n]={way:'text',text:'',picks:{}};useDraw(x,c);setFrame(x,key,c.frame);selectAsset(x.id)
 if(more)toast('另外 '+more+' 个也放进左边了，点开就能生成')
 return submitImageRequest(p,x,collectRequest(x),false,true)
}
// 图生图：先有图。条件和要求记在描述里，AI 会看着选中的图补设定
function bearFromPictures(){
 const t=talk(),pk=t.picks,x=bear(p.tab===0?[pk.年龄,['女','男'].includes(pk.性别)&&pk.性别+'性'].filter(Boolean).join('')||'新人物':'新'+ASKS[p.tab].what,wordsOf(t))
 x.blank=true;x.fromPictures=true;x.refUse=t.use||'whole';x.artStyle=pk.画风||'写实'
 if(x.type===0){x.layout='正面肖像';if(pk.年龄)x.fields.年龄=pk.年龄;if(pk.气质?.length)x.fields.气质=[].concat(pk.气质).join('、')}
 else for(const k of ['时间','年代','材质'])if(pk[k]?.length&&k in x.fields)x.fields[k]=[].concat(pk[k]).join('、')
 if(x.type===2)x.layout=pk.画面==='单体特写'?'单体特写':'道具四视图'
 p.compose[p.tab]={way:'image',use:t.use,text:'',picks:{}};selectAsset(x.id);return x
}
async function fromSource(v){
 const t=talk();if(v==='find'&&!t.text.trim()&&!said(t).length)return toast('先点几个条件或写一句，找出来的图才对得上')
 bearFromPictures();return run({find:'findPics',eagle:'eagleRefs',file:'add'}[v])
}
function bearVoice(name,description){
 const t=talk(),x=bear(name,description);x.voice='';x.layout='对白试音'
 for(const [k,f] of [['年龄','年龄感'],['音色','声线'],['语速','语速'],['情绪','情绪']])if(f in x.fields&&t.picks[k]?.length)x.fields[f]=[].concat(t.picks[k]).join('、')
 p.compose[3]={way:'text',text:'',picks:{}};selectAsset(x.id);return x
}
const voiceName=t=>[t.picks.年龄,t.picks.性别].filter(Boolean).join('')||'新音色'

const SOLO={
 way(v){talk().way=v},use(v){talk().use=v},who(v){talk().who=+v;talk().peek=false},choose(v){itemOf(talk()).on=+v},
 pick(k,v){const t=talk(),now=[].concat(t.picks[k]||[]);t.picks[k]=MANY.includes(k)?now.includes(v)?now.filter(x=>x!==v):[...now,v]:now.includes(v)&&k!=='画风'?'':v},
 think(){const t=talk();if(!t.text.trim()&&!said(t).length){$('#soloText')?.focus();return toast('先说一句，或点几个条件')}think()},
 fix(){const v=$('#soloFix').value.trim();if(!v){$('#soloFix').focus();return toast('先写一句要改哪里')}think(v)},
 again(){const t=talk();delete t.result;delete t.job;t.clean=uid()},
 async stop(){const t=talk(),j=t.job;if(j?.state!=='run')return;t.job={state:'bad',note:'已停止，你写的还在，改好可以再点一次。'};if(t.result)delete t.job;await desk.call('asset','stopWork',{value:j.id}).catch(()=>{})},
 draw:drawIdea,from:fromSource,
 voiceNew(){const t=talk();if(!t.text.trim()&&!said(t).length){$('#soloText')?.focus();return toast('先说一句，或点几个条件')}bearVoice(voiceName(t),wordsOf(t));run('voiceWrite')},
 voiceFor(id){const who=p.assets.find(x=>x.id===id);if(who){bearVoice(who.name,'');run('voiceWrite')}},
 voiceFile(){const x=bearVoice(voiceName(talk()),wordsOf(talk()));x.blank=true;return run('voiceImport')}
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-solo]');if(!b||!ready)return
 const [act,...v]=b.dataset.solo.split(':');try{await SOLO[act](...v)}catch(x){toast(x.message||String(x))}
 save();if(deskOn())stage()
})
document.addEventListener('input',e=>{
 const t=ready&&deskOn()&&talk();if(!t)return
 if(e.target.id==='soloText')t.text=e.target.value;else if(e.target.id==='soloFix')t.fix=e.target.value;else if(e.target.id==='soloPrompt')wayOf(itemOf(t)).prompt=e.target.value;else return
 clearTimeout(drawDesk.saving);const pr=p;drawDesk.saving=setTimeout(()=>save(pr),500)
})
document.addEventListener('toggle',e=>{if(e.target.matches?.('.soloPrompt'))talk().peek=e.target.open},true)
document.addEventListener('keydown',e=>{
 if(e.key!=='Enter'||e.isComposing||!deskOn())return
 if(e.target.id==='soloFix'){e.preventDefault();$('[data-solo=fix]').click()}
 else if(e.target.id==='soloText'&&e.metaKey){e.preventDefault();$('[data-solo=think],[data-solo=voiceNew]')?.click()}
})
// 新建台开着时拖进来、粘贴进来的图：先建好一项，再交给原来的办法放进去
for(const type of ['drop','paste'])document.addEventListener(type,e=>{
 const d=e.dataTransfer||e.clipboardData;if(!ready||!deskOn()||$('#overlay').children.length||$('dialog[open]')||!d.files.length&&!(linkIn(d)&&!e.target.closest?.('textarea,input')))return
 if(talk().job?.state==='run'||talk().result)talk().open=false
 p.tab===3?bearVoice(voiceName(talk()),wordsOf(talk())):bearFromPictures()
},true)

// ---- 接到原来的页面上 ----
{const old=stage;stage=function(){const on=deskOn();$('#desk').classList.toggle('composing',on);if(on)return drawDesk();$('#stage')._solo='';old()}}
{const old=heading;heading=function(){if(ready&&deskOn()){const h=$('#heading');if(h._html!=='')h.innerHTML=h._html='';return}old()}}
{const old=library;library=function(){
 old();$('.zimuTabs')?.remove();parent.zimuShell?.kind?.(p.tab)
 const t=talk(),box=$('#library .search');if(!box)return
 const text=t.job?.state==='run'?'<b class="easySpin"></b>正在想'+(p.tab?'方案':'形象'):t.result&&!deskOn()?ico('spark')+(p.tab?'方案':'形象')+'想好了，去挑':ico('plus')+'新建'+categories[p.tab]
 box.insertAdjacentHTML('beforebegin',btn('desk',text,'soloNew'+(deskOn()?' on':'')))
}}
faceTree=items=>items.map(x=>{const m=chosenImage(x),state=statusOf(x);return btn('asset:'+x.id,(m?'<img class="faceIcon" src="'+source(m,128)+'">':'<i class="faceIcon">'+ico('person')+'</i>')+'<span class="grow truncate">'+esc(x.name)+'</span><small class="'+(settled(x)?'green':busy(lastWork(p,x.id))?'accent':'')+'">'+esc(state)+'</small>','entity castRow '+(a===x?'current':''),x.name+' · '+state)}).join('')
footActions=()=>{
 const line=(key,i,t,end,q)=>btn(key,ico(i)+'<span class="grow">'+t+'</span><span class="sub">'+end+'</span>'+(q?parent.zimuQuota?.spot(q)||'':''))
 return line('draw','picture','生图模型','<span data-draw-now>'+esc(drawShort(drawDefault()))+'</span>','draw')+line('ai','spark','文字处理','<span data-brain>'+esc(parent.zimuShell?.brain?.()||'')+'</span>','rest')+'<div class="placeRow">'+line('folder','folder','项目文件夹','<span data-place>'+esc(parent.zimuShell?.where?.().name||'')+'</span>')+btn('place',ico('sliders'),'icon" title="更改项目文件夹的位置" aria-label="更改项目文件夹的位置')+'</div>'
}
castInfo=()=>'';easyButtons=()=>'' // 「探索长相／探索设计」在讨论页里，资产页顶上不再放
askProfile=()=>false // 没有设定也能先找图：条件都在描述里
// 用已经写好的提示词：设定没动过、没带参考图、没加要求，就直接画，不再写一遍
const freshIdea=x=>!!x?.idea&&x.ideaKey===ideaKey(x)&&!x.notes?.trim()&&!x.buildOn
{const old=collectRequest;collectRequest=function(x,...more){const src=p.assets.find(o=>o.id===x.id)||x,t=old(x,...more);if(t.key===mainKey(src)&&!t.refs.length&&freshIdea(src)&&!more[0]){t.text=src.idea;t.anyFrame=true}return t}}
{const old=adoptAll;adoptAll=function(x,...more){old(x,...more);if(x.fromPictures)x.findSig=findSig(x)}} // 图生图的设定是照着图写的，图不算过时
{const old=confirmDraw;confirmDraw=o=>old(o.lead===drawSay.first&&a&&freshIdea(a)?{...o,lead:drawSay.ready}:o)}
// 参考图选好以后：整体参考还是局部对标，两条路都摆出来，先选的那条最重
{const old=nextStep;nextStep=function(x){
 if(!x||x.type!==0||x.layout==='仅文字'||x.profileDraft||portraitFinal(x)&&filter!=='参考')return old(x)
 if(untouched(x)||x.auto||busy(lastWork(p,x.id))||!['全部','参考','候选'].includes(filter))return ''
 const n=chosenRefs(x).length,any=faceRefs(x).length,used=n&&drawnWith(x,'正面肖像'),bar=(tip,...b)=>'<div class="nextBar"><span>'+tip+'</span><div class="line">'+b.join('')+'</div></div>'
 if(!any||used&&portraitFinal(x))return ''
 const part=x.refUse==='part'||n>1,whole=btn('soloWhole',ico('picture')+'整体参考',part?'soft':'solid','照着选中的图，重新设计一个气质和长相相近的人'),lab=btn('faceLab',ico('person')+'局部对标',part?'solid':'soft','选每张图借用哪里：脸型、眉眼、鼻子、嘴巴、发型')
 if(!n)return madeOf(x,'正面肖像').length?'':bar('点图下面的「用作参考」，选一张或几张')
 return used?bar('满意就在图上点「定稿」；不满意，再调一调',lab):bar('已选 '+n+' 张参考图，怎么用？',part?whole+lab:lab+whole)
}}
function wholeRef(){
 const x=a;for(const m of chosenRefs(x)){m.roles=['整体参考'];m.enabled=m.short=true;delete m.offBoard}
 x.mode='自动匹配';delete x.buildOn;x.refUse='whole';save();return askStart(x,'wait',madeOf(x,'正面肖像').length?'face':undefined)
}
// 还没有图的那一页：两条路，不再先要求写设定
{const old=emptyPictureDesk;emptyPictureDesk=function(job,pending,search){
 if(!a||a.type>2||a.layout==='仅文字'||!['全部','参考'].includes(filter)||pending)return old(job,pending,search)
 const miss=job?.searchRequested&&job.state==='failed'&&job.detail,what=a.type===0?'正面肖像':a.type===1?'场景图':'道具图',know=a.idea||a.profile||a.description?.trim(),way=(t,s,b)=>'<section><h3>'+t+'</h3><p>'+s+'</p><div>'+b+'</div></section>'
 return '<div class="empty vacant twoWays"><span class="vArt">'+artIcon(symbols[a.type])+'</span><b>'+(miss?'这次没有找到图':know?'可以开始画了':'先放几张参考图')+'</b><p>'+(miss?esc(miss):know?'右边的设定可以直接改。画之前都会请你确认。':'也可以在右边写一句描述，再直接生成。')+'</p><div class="ways">'
  +(know?way('文生图',freshIdea(a)?'用写好的提示词直接画一张。':'按右边的描述和设定，写好提示词，画一张。',btn('easyOne',ico('spark')+'生成'+what,'solid')):'')
  +way('图生图',a.type===0?'找几张图，整体参考，或者局部对标。':'找几张图，选一张照着画，选两张以上就能融合。',btn('findPics',ico('search')+'网上找图','soft')+eagleButton()+btn('add',ico('import')+'导入图片','soft'))+'</div>'+findNote()+'</div>'
}}
{
 const old=run
 run=async function(action,anchor){
  const k=action.split(':')[0]
  if(!ready)return
  if(k==='desk'||k==='create'){
   const t=talk();if(deskOn()&&t.open!==undefined&&k==='desk'&&t.asset){p.compose[p.tab]={way:'text',text:'',picks:{}}}
   hidePop();talk().open=true;dismissRails();render();save();$('#soloText')?.focus();return
  }
  if(k==='deskClose'){const t=talk();if(t.asset)p.compose[p.tab]={way:'text',text:'',picks:{}};else t.open=false;render();save();return}
  if(k==='soloWhole')return wholeRef()
  if(k==='asset'||k==='goto'){const id=action.slice(k.length+1),n=p.assets.find(x=>x.id===id)?.type??p.tab,t=talk(p,n);if(t.asset)p.compose[n]={way:'text',text:'',picks:{}};else t.open=false}
  const was=p;await old(action,anchor)
  if(p===was&&(k==='asset'||k==='goto')){const n=p.assets.length;tidy();if(p.assets.length!==n){library();save()}}
 }
}
{const old=window.command;window.command=(name,value)=>{old(name,value);if(ready&&name==='tab'){const n=p.assets.length;tidy();if(p.assets.length!==n){library();save()}}}}
Object.assign(window.zimu,{count:()=>{const list=ready?visibleAssets(p):[];return {all:list.length,done:list.filter(settled).length}}})
// ZIMU-PERSON-panel start
// 在独立版资产页内部加载，共用原项目存档、图像导入和生图确认流程。
const designDraft=x=>x?.personDesign?.saved?.trim()||x?.personDesign?.prompt?.trim()||''
function drawBase(x,choice=x?.drawSource){
 if(!x||x.type>2)return ''
 const base=choice==='description'?(x.description||'').trim():designDraft(x)||x.idea?.trim()||''
 const edits=Object.keys(x.drawEdits||{}).filter(k=>String(x.fields?.[k]||'').trim()).map(k=>k+'：'+x.fields[k])
 return [base,edits.length?'【最新设定，替代上文同类描述】'+edits.join('，'):''].filter(Boolean).join('\n')
}
// 在确认窗里手动改过的底稿。原稿不动，只记在旁边；原稿之后有变化，这份就不再用。
const draftEdited=(x,choice=x?.drawSource)=>!!x?.draftEdit?.text&&x.draftEdit.from===drawBase(x,choice)
const draftNow=(x,choice=x?.drawSource)=>draftEdited(x,choice)?x.draftEdit.text:drawBase(x,choice)
;(()=>{
// 沿用旧人物存档结构。草稿按项目和类别区分，保存后的讨论跟着资产走。
const kinds=[
 {draft:'personDraft',intro:'你想设计一个怎样的人？',bio:'人物小传与经历',hint:'说说这个人是谁，靠什么生活，哪段经历改变了这个人，他长得有什么记忆点',example:'林舟',output:'肖像'},
 {draft:'sceneDraft',intro:'故事发生在什么地方？',bio:'场景背景与空间设定',hint:'说说这是什么地方，处在哪个年代，走进去先看到什么，光从哪里来，是什么氛围',example:'河边的老照相馆',output:'场景图',quick:'快速想场景'},
 {draft:'propDraft',intro:'你想设计一件怎样的道具？',bio:'道具来历与用途',hint:'说说这件道具是谁的，用来做什么，长什么样，是什么材质，有什么特别的标记或磨损',example:'旧怀表',output:'道具图',quick:'快速想道具'},
 {draft:'voiceDraft',intro:'你想听到怎样的声音？',bio:'角色背景与对白',hint:'说说是谁在说话，听起来多大，声线和口音有什么特点，这句话要用什么语气说',example:'林舟',output:'音色',quick:'快速配音'}
]
const current=()=>ready&&kinds[p?.tab]&&deskOn()&&!talk().classic&&(talk().personMode||(!talk().result&&!talk().job&&!talk().asset))
const owner=()=>talk().personId&&p.assets.find(x=>x.id===talk().personId&&x.type===p.tab)||null // 还没归到哪一项时是空文字，要当成没有，不然一出草稿就读错
const needsSetup=(d,x)=>!x&&!d.messages.length
const valid=(pr,d)=>db.projects.includes(pr)&&(pr[kinds[d.type].draft]===d||pr.designDrafts?.includes(d)||pr.assets.some(x=>x.personDesign===d))
const visible=d=>current()&&(owner()?.personDesign||p[kinds[p.tab].draft])===d
const node=id=>document.getElementById('pd-'+id)
const clean=s=>typeof s==='string'?s.trim():''
const button=(act,label,symbol='',cls='soft',opt='')=>'<button type="button" data-person="'+act+'" class="'+cls+'" '+opt+'>'+(symbol?ico(symbol):'')+label+'</button>'
const iconButton=(act,label,symbol)=>button(act,'',symbol,'icon','aria-label="'+label+'" title="'+label+'"')
// 讨论与旧的快速方案共用选项。选中状态保存在各自的资产或草稿里。
const characterTags=ASKS[0].picks
characterTags.性别.push('性别保密')
characterTags.气质.push(
 '甜美','灵动','明艳','飒爽','清纯','端庄','知性','干练',
 '温润','儒雅','硬朗','沉稳','少年感','霸气','威严','内敛',
 '冷峻','疏离','神秘','不羁','质朴','亲和','慵懒','贵气'
)
// 只调整展示顺序。存档和点击索引始终使用同一份完整词表。
const traitSuggestions={
 女:['清冷','温柔','明艳','灵动','甜美','飒爽','知性','干练'],
 男:['沉稳','温润','冷峻','硬朗','少年感','痞气','儒雅','霸气'],
 通用:['清冷','温柔','英气','明朗','沉稳','灵动','神秘','书卷气']
}
const expandedTraits=new WeakSet()
const traitTransitions=new WeakMap()
function syncTraits(host,state){
 const group=host.querySelector('.pd-traits')
 if(!group)return
 const more=group.querySelector('.pd-more-traits')
 const gender=state.picks?.性别||''
 if(group.dataset.gender!==gender){
  const first=traitSuggestions[gender]||traitSuggestions.通用
  const chips=new Map([...group.querySelectorAll('.pd-chip')].map(b=>[b.textContent,b]))
  const ordered=[...new Set([...first,...characterTags.气质])]
  more.before(...ordered.map(label=>chips.get(label)))
  group.dataset.gender=gender
 }
 const expanded=expandedTraits.has(state)
 group.classList.toggle('expanded',expanded)
 more.setAttribute('aria-expanded',String(expanded))
 more.textContent=expanded?'收起':'更多'
}
document.addEventListener('click',e=>{
 const more=e.target.closest('.pd-more-traits')
 if(!more||!ready||!deskOn())return
 const host=more.closest('#pd-tags,.pd-quick-tags')
 const state=host.id==='pd-tags'?session():talk()
 const group=more.parentElement,opening=!expandedTraits.has(state)
 // 连点时从眼前的高度反向过渡。目标高度随实际换行和已选标签变化。
 const from=group.getBoundingClientRect().height
 traitTransitions.get(group)?.cancel()
 traitTransitions.delete(group)
 group.classList.remove('pd-traits-moving')
 if(opening)expandedTraits.add(state)
 else expandedTraits.delete(state)
 syncTraits(host,state)
 const to=group.getBoundingClientRect().height
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
 if(reduced||Math.abs(to-from)<1){
  more.scrollIntoView({block:'nearest'})
  return
 }
 // 收起时保留各行，随高度逐行裁掉，结束后才隐藏未选项。
 group.classList.add('pd-traits-moving')
 const motion=group.animate([{height:from+'px'},{height:to+'px'}],{
  duration:opening?300:250,easing:'cubic-bezier(.22,.72,.22,1)',fill:'forwards'
 })
 traitTransitions.set(group,motion)
 motion.onfinish=()=>{
  if(traitTransitions.get(group)!==motion)return
  traitTransitions.delete(group)
  group.classList.remove('pd-traits-moving')
  motion.cancel()
  if(more.isConnected&&document.activeElement===more)
   more.scrollIntoView({block:'nearest',behavior:'smooth'})
 }
})
const ageNumber=value=>{
 const match=/^(100|[1-9]?\d)岁$/.exec(value||'')
 return match?Number(match[1]):null
}
function picksFor(type,values){
 const picks={}
 for(const [key,options] of Object.entries(ASKS[type].picks)){
  // 旧草稿的年龄段仍按原文保留，只有手动滑动才改为具体岁数。
  if(key==='年龄'&&ageNumber(values?.年龄)!==null){picks.年龄=values.年龄;continue}
  const chosen=options.filter(v=>[].concat(values?.[key]||[]).includes(v))
  if(chosen.length)picks[key]=MANY.includes(key)?chosen:chosen[0]
 }
 return picks
}
const tagLabel=value=>value==='性别保密'?'保密':value
const pickSummary=d=>Object.values(d.picks||{}).flat().map(tagLabel).join(' · ')
const lastPicks=d=>d.messages.findLast(m=>m.me)?.picks||d.initialPicks||{}
// 按标签组比较，存档字段顺序和多选的点击顺序都不影响结果。
function changedGroups(d){
 const before=picksFor(d.type,lastPicks(d)),now=picksFor(d.type,d.picks)
 return Object.keys(ASKS[d.type].picks).filter(key=>JSON.stringify(before[key])!==JSON.stringify(now[key]))
}
const changedPicks=d=>changedGroups(d).length>0
const changedBio=d=>d.brainBeforeEdit!==undefined?d.brain.trim()!==d.brainBeforeEdit:!!d.brainDirty
const propView=picks=>picks?.画面==='四视图'?'道具四视图':picks?.画面
const tagIcons={性别:'person',气质:'spark',画风:'palette',室内外:'scene',氛围:'spark',材质:'layers',新旧:'redraw',画面:'grid',音色:'voice',语速:'play',情绪:'chat'}
function tagIcon(key){
 const paths={
  年龄:'M5 3h14M5 21h14M7 3v3c0 3 3 4 5 6-2 2-5 3-5 6v3M17 3v3c0 3-3 4-5 6 2 2 5 3 5 6v3M10 18h4',
  年代:'M7 3v4M17 3v4M3 10h18M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3ZM7 14h2m4 0h3M7 17h2',
  时间:'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18ZM12 7v5l3 2'
 }
 return paths[key]?'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[key]+'"/></svg>':ico(tagIcons[key]||'tag')
}
function ageControl(type,value){
 const age=ageNumber(value),title=type===3?'听感年龄':'年龄'
 return '<div class="pd-age"><span>0岁</span>'+
  '<input type="range" min="0" max="100" step="1" value="'+(age??0)+'" style="--age-fill:'+(age??0)+'%" aria-label="'+title+'" aria-valuetext="'+esc(value||'未选择')+'">'+
  '<span>100岁</span><output>'+esc(value||'未选')+'</output>'+
  '<button type="button" class="icon pd-age-reset" title="清除年龄" aria-label="清除年龄" '+(value?'':'disabled')+'>'+ico('close')+'</button></div>'
}
function tagRows(type,picks,quick=false,skip=[]){
 return Object.entries(ASKS[type].picks).map(([key,labels],r)=>{
  if(skip.includes(key))return ''
  const multiple=MANY.includes(key)
  const chosen=[].concat(picks?.[key]||(quick&&key==='画风'?'写实':[]))
  const traits=type===0&&key==='气质'
  const control=key==='年龄'?ageControl(type,picks?.年龄):'<div class="pd-chips'+(traits?' pd-traits':'')+'">'+labels.map((label,c)=>{
   const pressed='aria-pressed="'+chosen.includes(label)+'"'
   const caption=esc(tagLabel(label))
   if(quick)return '<button type="button" class="pd-chip" data-solo="'+esc('pick:'+key+':'+label)+'" '+pressed+'>'+caption+'</button>'
   return button('tag:'+r+':'+c,caption,'','pd-chip',pressed)
  }).join('')+(traits?'<button type="button" class="pd-more-traits" aria-expanded="false" title="全部气质标签">更多</button>':'')+'</div>'
  return '<div class="pd-tag-row" role="group" aria-label="'+key+(multiple?'，可多选':'')+'"><span>'+tagIcon(key)+key+(multiple?'<small>多选</small>':'')+'</span>'+control+'</div>'
 }).join('')
}
pickRows=function(t,skip=[]){
 return '<div class="pd-quick-tags">'+tagRows(p.tab,t.picks,true,skip)+'</div>'
}
function tagMatrix(d,setup=false){
 const bio=kinds[d.type].bio
 return '<section id="pd-tags" aria-label="基础设定"><header data-person="tags">'+
  button('tags','<b>基础设定</b><span class="truncate" id="pd-picked"></span>','sliders','pd-tag-toggle','aria-controls="pd-options" aria-label="基础设定"')+
  (setup?'':button('sendSettings','发送设定','','tiny pd-send-settings','hidden disabled title="按当前基础设定更新提示词"'))+
  button('resetTags','清空标签','','tiny pd-reset','hidden title="仅清空已选标签，保留文字"')+
  '<span class="pd-disclosure" aria-hidden="true">'+ico('down')+'</span>'+
  '</header><div id="pd-options">'+tagRows(d.type,d.picks)+
  '<label class="pd-bio" for="pd-background">'+ico('doc')+bio+'<small>选填</small></label>'+
  '<textarea id="pd-background" rows="'+(setup?4:3)+'" maxlength="'+Math.max(30000,d.brain.length)+'" placeholder="'+
  (setup?(d.pendingPhotos?.length?photoHint(d):kinds[d.type].hint):'写下或粘贴'+bio+'，每次讨论都会参考。')+'">'+esc(d.brain)+'</textarea>'+
  (setup?photoTray(d)+'<footer class="pd-start">'+attachButton(d)+
   button('confirmSettings','开始讨论','','solid pd-confirm','disabled title="用这些设定开始讨论"')+
   '</footer>':'')+'</div></section>'
}
function syncAge(box,value){
 if(!box)return
 const range=box.querySelector('input'),age=ageNumber(value)??0
 if(range.valueAsNumber!==age)range.value=String(age)
 range.style.setProperty('--age-fill',age+'%')
 range.setAttribute('aria-valuetext',value||'未选择')
 box.querySelector('output').textContent=value||'未选'
 box.querySelector('button').disabled=!value
}
function syncTags(d){
 const host=node('tags'),toggle=host.querySelector('.pd-tag-toggle')
 const open=d.tagsOpen??!!host.querySelector('.pd-confirm')
 if(d.type===0)syncTraits(host,d)
 syncAge(host.querySelector('.pd-age'),d.picks?.年龄)
 toggle.setAttribute('aria-expanded',String(open))
 node('options').hidden=!open
 const groups=Object.entries(ASKS[d.type].picks)
 for(const b of host.querySelectorAll('.pd-chip')){
  const [,r,c]=b.dataset.person.split(':')
  const [key,options]=groups[r]
  b.setAttribute('aria-pressed',String([].concat(d.picks?.[key]||[]).includes(options[c])))
 }
 syncTagStatus(d)
}
function syncTagStatus(d){
 const summary=pickSummary(d),count=Object.values(d.picks||{}).flat().length
 const open=!node('options').hidden,bio=!!d.brain.trim()
 const text=[summary,bio?kinds[d.type].bio+'已填写':''].filter(Boolean).join(' · ')
 node('picked').textContent=text||(open?'':'选择标签或补充设定')
 node('picked').title=text
 const reset=node('tags').querySelector('.pd-reset')
 reset.hidden=!open
 reset.disabled=!count
 const confirm=node('tags').querySelector('.pd-confirm')
 if(confirm){
  const readyToDiscuss=count||bio||d.pendingPhotos?.length
  confirm.disabled=!!d.job||!readyToDiscuss
  confirm.title=readyToDiscuss?'用这些设定开始讨论':'先选标签、写下想法或附参考图'
  return
 }
 const submit=node('tags').querySelector('.pd-send-settings')
 submit.hidden=!open||!changedPicks(d)
 submit.disabled=submit.hidden||!!d.job
 submit.title=d.job?'正在处理上一条消息':'仅发送基础设定，直接更新提示词'
 const input=node('input')
 input.placeholder=d.pendingPhotos?.length?photoHint(d):d.messages.length?(!submit.disabled?'可以补充想法继续聊，也可以在上方发送设定…':'继续聊，或直接说「帮我出一版提示词」'):
  count||bio?'可以再补一句具体想法，也可以直接开始讨论…':kinds[d.type].hint
 $('.pd-compose [data-person="send"]').textContent=!d.messages.length&&(count||bio)?'开始讨论':'发送'
}
function setAge(box,age){
 if(!ready||!deskOn()||!box.isConnected)return
 const design=!!box.closest('#pd-tags')
 const state=design?session():talk()
 state.picks=picksFor(p.tab,{...state.picks,年龄:age})
 syncAge(box,state.picks.年龄)
 if(design)syncTagStatus(state)
 stash(p)
}
// 按住拖动时只更新滑轨和文字，保留原生滑块的焦点与拖动状态。
document.addEventListener('input',e=>{
 if(e.target.matches('.pd-age input'))setAge(e.target.parentElement,e.target.value+'岁')
})
document.addEventListener('click',e=>{
 const box=e.target.closest('.pd-age')
 if(!box)return
 if(e.target.closest('.pd-age-reset')){
  setAge(box,'')
  box.querySelector('input').focus({preventScroll:true})
 }else if(e.target.matches('input')&&e.target.value==='0'){
  // 未选和0岁是两个状态，点击最左端也能选中0岁。
  setAge(box,'0岁')
 }
})
function changeTags(d,action,r,c){
 if(action==='tags')d.tagsOpen=node('options').hidden
 else if(action==='resetTags')d.picks={}
 else{
  const [key,options]=Object.entries(ASKS[d.type].picks)[r],v=options[c]
  const now=[].concat(d.picks?.[key]||[])
  const next=now.includes(v)?now.filter(item=>item!==v):MANY.includes(key)?[...now,v]:[v]
  d.picks=picksFor(d.type,{...d.picks,[key]:next})
 }
 const list=node('thread'),atEnd=list.scrollHeight-list.clientHeight-list.scrollTop<12
 syncTags(d)
 if(d.messages.length&&atEnd)list.scrollTop=list.scrollHeight
 if(action==='resetTags')node('tags').querySelector('.pd-tag-toggle').focus({preventScroll:true})
 stash(p)
}
function lastText(x){
 if(!x)return ''
 if(x.type===3)return x.sound?.voice||x.idea||''
 const j=p.work.find(j=>j.asset===x.id&&j.request?.key===mainKey(x)&&!j.request.adjustment&&!j.request.look&&j.request?.text?.trim())
 return x.drawSource==='description'?x.description||'':x.personDesign?.saved||x.idea||j?.request.text||''
}
function session(){
 const x=owner(),type=p.tab,key=kinds[type].draft
 const existing=x?x.personDesign:p[key]
 if(existing){
  existing.type=type
  if(x&&!existing.messages.length)existing.initialPicks??=structuredClone(existing.picks||{})
  if(existing.foldOpen){existing.tagsOpen=true;delete existing.foldOpen}
  // 旧版空白讨论可能在下方输入框留有草稿，合到现在唯一的开场输入框里。
  if(needsSetup(existing,x)&&existing.input){
   if(existing.input.trim()!==existing.brain.trim())
    existing.brain=[existing.brain,existing.input].filter(Boolean).join('\n')
   existing.input=''
  }
  return existing
 }
 const t=talk(),start=lastText(x)
 const initial=x?x.talk:!t.personMode?t:null
 const d={id:uid(),type,name:x?.name||'',brain:x?x.description||'':initial?.text||'',input:'',messages:[],picks:picksFor(type,initial?.picks),prompt:start,saved:start,source:start?'已有提示词':'',panel:!!x}
 if(x)d.initialPicks=structuredClone(d.picks)
 if(type===3)d.line=d.savedLine=x?.sound?.line||x?.voice||''
 if(x)x.personDesign=d
 else p[key]=d
 return d
}
function openDesign(x=null){
 const v=talk()
 // 快速流程有自己的结果和在途任务，切换讨论时不改动它们。
 v.open=true;v.classic=false;v.personMode=true;v.personId=x?.id||''
 const d=session()
 if(x){
  d.name=x.name;d.panel=true
  if(d.saved&&(d.prompt.trim()!==d.saved||d.line!==d.savedLine)){
   d.pendingEdit=snapshot(d)
   Object.assign(d,finalDraft(d))
  }
  // 试音页也允许修改。只同步未在讨论中另行编辑的内容。
  if(x.type===3&&x.sound){
   if(d.prompt===d.saved)d.prompt=d.saved=x.sound.voice||''
   if(d.line===d.savedLine)d.line=d.savedLine=x.sound.line||x.voice||''
  }
 }
 $('#stage')._person=''
 hidePop();dismissRails();render();save()
 node('input')?.focus({preventScroll:true})
}
function newDiscussion(resume){
 const key=kinds[p.tab].draft,old=p[key]
 if(old&&(old.job||old.messages.length||old.pendingPhotos?.length||pickSummary(old)||[old.name,old.input,old.brain,old.prompt,old.line].some(clean))){
  old.type=p.tab
  ;(p.designDrafts??=[]).unshift(old)
 }
 if(resume)p.designDrafts=p.designDrafts.filter(d=>d!==resume)
 p[key]=resume||null
 openDesign()
}
function closeDesign(){
 const t=talk();t.open=false;t.personId='';t.personMode=false
 render();save()
}
function welcome(d){
 const k=kinds[d.type]
 return '<div class="pd-welcome">'+vacant(symbols[d.type],k.intro,'选标签或写下想法，点「开始讨论」。')+
  tagMatrix(d,true)+'</div>'
}
// 旧版网页组件不支持 field-sizing 时，按真实换行高度测量。
const nativeInputSize=CSS.supports('field-sizing','content')
function fitDraft(input){
 if(nativeInputSize||!input.clientWidth)return
 const box=input.parentElement,top=input.scrollTop
 // 临时固定外框，测量时不让聊天记录跟着上下跳。
 box.style.height=box.offsetHeight+'px'
 input.style.height='auto'
 input.style.height=input.scrollHeight+'px'
 box.style.height=''
 input.scrollTop=input.matches(':focus')&&input.selectionEnd===input.value.length?input.scrollHeight:top
}
function watchComposer(list){
 const input=node('input'),box=input.parentElement
 fitDraft(input)
 let width=box.clientWidth,height=box.offsetHeight
 const resize=new ResizeObserver(()=>{
  if(!box.isConnected){resize.disconnect();return}
  if(box.clientWidth!==width){width=box.clientWidth;fitDraft(input)}
  const growth=box.offsetHeight-height
  height=box.offsetHeight
  // 仅在原本已读到底部时跟随输入框上移，保留回看中的阅读位置。
  if(growth>0&&list.scrollHeight-list.clientHeight-list.scrollTop<=growth+2)
   list.scrollTop=list.scrollHeight
 })
 resize.observe(box)
}
// 只格式化回复的显示，存档、再次送给模型的内容和可复制的提示词仍用原文。
const replyCache=new WeakMap()
function replyHTML(m){
 const text=m.text||'',cached=replyCache.get(m)
 if(cached?.text===text)return cached.html
 if(!text||!window.toastui?.Editor||!window.DOMPurify)return esc(text)
 const host=document.createElement('div')
 let viewer
 try{
  // 与剧本讨论一致，兼容「**一句话。**下一句」这类中文标点紧贴加粗边界的写法。
  const source=text.replace(/(\*\*|~~)(?=\S)((?:(?!\1)[^\n])+?)(?<=\S)\1/g,'$1\u200b$2\u200b$1')
  viewer=toastui.Editor.factory({
   el:host,viewer:true,initialValue:source,usageStatistics:false,
   customHTMLSanitizer:html=>DOMPurify.sanitize(html,{
    ALLOWED_TAGS:['p','br','strong','b','em','i','s','del','u','mark','hr','h1','h2','h3','h4','h5','h6',
     'blockquote','ul','ol','li','pre','code','table','thead','tbody','tr','th','td'],
    ALLOWED_ATTR:['start','colspan','rowspan'],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false
   })
  })
  const body=host.firstElementChild?.innerHTML.replaceAll('\u200b','')
  if(!body)return esc(text)
  const html='<div class="pd-markdown">'+body+'</div>'
  replyCache.set(m,{text,html})
  return html
 }catch(err){
  console.warn('讨论回复排版失败',err)
  return esc(text)
 }finally{
  viewer?.destroy()
 }
}
function card(m,i,d){
 const offer=m.offer
 const using=offer&&d.selected===m.id
 const info=offer?.profile||{}
 const summary=[info.bio,info.experience,info.personality,offer?.description,offer?.line&&'试音台词\n'+offer.line].filter(Boolean).join('\n')
 const traits=[info.face,info.features,info.hair,info.skin,info.expression,info.temperament,info.body,offer?.wardrobe?.outfit].filter(Boolean).join('\n')
 return '<article class="pd-msg '+(m.me?'mine':'answer')+'">'+(m.tagNote?'<div class="pd-tag-note">'+esc(m.tagNote)+'</div>':'')+messagePhotos(d,m)+'<div class="pd-prose">'+(m.me?esc(m.text):replyHTML(m))+'</div>'+
 (!offer?'':'<div class="pd-offer"><b>'+esc(offer.name||categories[d.type])+' · '+kinds[d.type].output+'提示词</b>'+
 (summary||traits?'<details><summary>'+['人物小传与外形设定','场景设定','道具设定','音色设定与试音台词'][d.type]+'</summary><div class="pd-prose">'+esc([summary,traits].filter(Boolean).join('\n\n'))+'</div></details>':'')+
 '<div class="pd-prose pd-words">'+esc(offer.prompt)+'</div><footer>'+
 button('copy:'+i,'复制','copy','tiny soft')+
 (using&&d.prompt===offer.prompt?button('edit','查看并编辑','pen','tiny solid'):button('use:'+i,'采用这版','check','tiny solid'))+'</footer></div>')+'</article>'
}
function thread(d){
 const j=d.job
 return d.messages.map((m,i)=>card(m,i,d)).join('')+
 (j?'<div class="pd-progress" role="status"><i class="easySpin"></i><span id="pd-note">'+esc(j.note)+'</span>'+button('stop','停止','stop','soft tiny')+'</div>':'')+
 (d.error?'<div class="pd-fail" role="alert"><span>'+esc(d.error)+'</span>'+button('retry','重试','redraw','soft tiny')+'</div>':'')
}
// 以每次提问为锚点。中止后继续发问时，下一轮的回复不会配到上一轮。
function turnIndex(list,d){
 const turns=[]
 d.messages.forEach((m,i)=>{if(m.me)turns.push(i)})
 if(turns.length<3)return
 const anchors=[...list.querySelectorAll('.pd-msg.mine')]
 const box=document.createElement('div')
 box.className='pd-review'
 box.hidden=true
 box.innerHTML='<nav aria-label="对话回溯"></nav><div class="pd-preview" aria-hidden="true" hidden><header><b></b><small></small></header><p></p></div>'
 const rail=box.firstElementChild,tip=box.lastElementChild
 const excerpt=(s,n)=>clean(s).replace(/\s+/g,' ').slice(0,n)
 const marks=turns.map((i,k)=>{
  const b=document.createElement('button')
  b.type='button';b.className='pd-mark';b.tabIndex=-1
  b.dataset.turn=k
  b.setAttribute('aria-label','第'+(k+1)+'轮，'+excerpt([d.messages[i].tagNote,d.messages[i].text].filter(Boolean).join('，'),72))
  b.setAttribute('aria-controls','pd-thread')
  rail.append(b)
  return b
 })
 list.before(box)
 let active=-1,preview=-1,landed=null
 function reveal(b){
  const y=b.offsetTop-rail.scrollTop
  if(y<0)rail.scrollTop=b.offsetTop
  else if(y+b.offsetHeight>rail.clientHeight)rail.scrollTop=b.offsetTop+b.offsetHeight-rail.clientHeight
 }
 function select(k){
  if(active===k)return
  if(active>=0){marks[active].removeAttribute('aria-current');marks[active].tabIndex=-1}
  active=k
  marks[k].setAttribute('aria-current','location')
  marks[k].tabIndex=0
  if(!rail.matches(':hover,:focus-within'))reveal(marks[k])
 }
 function track(){
  if(box.hidden)return
  // 最后几轮可能共用同一滚动终点，点击时仍然标出用户选的那一轮。
  if(landed&&Math.abs(list.scrollTop-landed.y)<1)return select(landed.k)
  landed=null
  if(list.scrollHeight-list.clientHeight-list.scrollTop<=1)return select(marks.length-1)
  const line=list.getBoundingClientRect().top+Math.min(84,list.clientHeight*.18)
  let lo=0,hi=anchors.length
  while(lo+1<hi){
   const mid=(lo+hi)>>1
   if(anchors[mid].getBoundingClientRect().top<=line)lo=mid
   else hi=mid
  }
  select(lo)
 }
 function dismiss(){
  if(preview>=0)marks[preview].classList.remove('peeking')
  preview=-1;tip.hidden=true
 }
 function peek(b){
  if(!b||box.hidden)return dismiss()
  const k=+b.dataset.turn,i=turns[k],next=d.messages[i+1]
  dismiss()
  preview=k;b.classList.add('peeking')
  tip.querySelector('b').textContent=excerpt([d.messages[i].tagNote,d.messages[i].text].filter(Boolean).join('，'),100)
  tip.querySelector('small').textContent='第'+(k+1)+'轮'
  tip.querySelector('p').textContent=next&&!next.me?excerpt(anchors[k].nextElementSibling?.querySelector('.pd-prose')?.innerText||next.offer?.prompt,180):
   (!next&&(d.job?.note||d.error))||'这一轮没有回复'
  tip.hidden=false
  const y=b.getBoundingClientRect().top-box.getBoundingClientRect().top+(b.offsetHeight-tip.offsetHeight)/2
  tip.style.top=Math.max(0,Math.min(y,box.clientHeight-tip.offsetHeight))+'px'
 }
 function jump(k){
  dismiss()
  const target=anchors[k]
  list.scrollTop+=target.getBoundingClientRect().top-list.getBoundingClientRect().top-18
  landed={k,y:list.scrollTop}
  select(k)
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
   target.animate([{boxShadow:'0 0 0 3px color-mix(in srgb,var(--fg) 25%,transparent)'},{boxShadow:'0 0 0 7px transparent'}],{duration:850})
 }
 rail.onpointerover=e=>peek(e.target.closest('.pd-mark'))
 rail.onpointerleave=()=>{
  dismiss()
  if(active>=0&&!rail.matches(':focus-within'))reveal(marks[active])
 }
 rail.onfocusin=e=>{if(e.target.matches(':focus-visible'))peek(e.target)}
 rail.onfocusout=dismiss
 rail.onscroll=()=>{if(preview>=0)peek(rail.querySelector('.pd-mark:hover')||rail.querySelector(':focus-visible'))}
 rail.onclick=e=>{
  const b=e.target.closest('.pd-mark')
  if(b)jump(+b.dataset.turn)
 }
 rail.onkeydown=e=>{
  const k=+e.target.dataset.turn
  const dest={ArrowUp:k-1,ArrowDown:k+1,Home:0,End:marks.length-1}[e.key]
  if(dest==null)return
  e.preventDefault()
  const b=marks[Math.max(0,Math.min(marks.length-1,dest))]
  reveal(b);b.focus({preventScroll:true})
 }
 function layout(){
  if(!list.isConnected){resize.disconnect();return}
  box.hidden=!list.clientHeight||list.scrollHeight<=list.clientHeight+1
  dismiss();landed=null
  if(box.hidden)return
  rail.style.setProperty('--step',Math.max(13,Math.min(20,Math.floor(box.clientHeight/marks.length)))+'px')
  track()
  if(!rail.matches(':hover,:focus-within'))reveal(marks[active])
 }
 const resize=new ResizeObserver(layout)
 resize.observe(list)
 list.addEventListener('toggle',layout,true)
 list.addEventListener('scroll',track,{passive:true})
 layout()
}
function panel(d,x){
 const label=categories[d.type],voice=d.type===3,k=kinds[d.type]
 const refs=voice?[]:x?.items.filter(m=>inUse(x,m))||[]
 return '<aside class="pd-panel" aria-label="'+label+'提示词"><header><b id="pd-status"></b>'+button('copy','复制','copy','soft tiny')+iconButton('hide','收起提示词，继续讨论','close')+'</header>'+
 '<label class="pd-name"><span>'+label+'名称</span><input id="pd-name" maxlength="64" placeholder="可选，如'+k.example+'" '+(x?'readonly title="可在资产列表中改名"':'')+' value="'+esc(d.name)+'"></label>'+
 '<textarea id="pd-prompt" spellcheck="false" aria-label="'+label+'提示词正文" placeholder="直接粘贴已有的提示词，或在讨论中点「整理提示词」。&#10;&#10;'+(voice?'在这里写声音描述，试音台词单独填写。':'可以随时修改、复制，保存后用于找图或生成'+k.output+'。')+'">'+esc(d.prompt)+'</textarea>'+
 (voice?'<label class="pd-line">试音台词<textarea id="pd-line" rows="3" placeholder="要念的台词，可在生成前补充">'+esc(d.line)+'</textarea></label>':'')+
 '<div class="pd-meta"><span id="pd-count"></span>'+(d.saved?button('saved','查看定稿','doc','tiny'):'')+
 (d.pendingEdit?button('pending','继续编辑草稿','pen','tiny'):d.previous?button('restore','恢复上一稿','undo','tiny'):'')+'</div>'+
 (refs.length?'<div class="pd-refs">'+refs.slice(0,5).map(m=>'<img alt="" src="'+source(m,96)+'">').join('')+'<span>已选'+refs.length+'张参考图</span></div>':'')+
 '<div class="pd-actions">'+(voice?'':button('find','网上找图','search')+button('file','导入参考图','import'))+button('save',x?'保存提示词':'存为'+label+'资产','check')+button('draw',voice?'生成声音':'生成'+k.output,'spark','solid')+'</div></aside>'
}
function discussion(d){
 const pending=d.job?'disabled':''
 return tagMatrix(d)+
  '<div class="pd-stream"><div id="pd-thread" role="log" aria-live="polite" tabindex="0">'+thread(d)+'</div></div>'+
  '<div class="pd-compose">'+photoTray(d)+'<textarea id="pd-input" rows="2" maxlength="24000" aria-label="与AI讨论'+categories[d.type]+'">'+esc(d.input)+'</textarea><footer>'+
  attachButton(d)+button('compose','整理提示词','spark','soft pd-write',pending)+wayButton(d)+'<small>⇧ Enter 换行</small>'+button('send','发送','','solid',pending)+'</footer></div>'
}
function paint(d,focus='',bottom=false){
 if(!visible(d))return
 const stageEl=$('#stage'),x=owner(),label=categories[d.type]
 const drafts=!x&&p.designDrafts?.some(item=>item.type===d.type)
 const fast=talk().job?.state==='run'?'查看进度':talk().result?'查看快速方案':''
 const active=document.activeElement, keep=stageEl.contains(active)&&active.id?.startsWith('pd-')?active:null
 const pos=keep&&[keep.selectionStart,keep.selectionEnd,keep.scrollTop]
 const prev=node('thread'), scroll=prev?.scrollTop||0
 const near=!prev||prev.scrollHeight-prev.scrollTop-prev.clientHeight<70
 const oldSession=stageEl._person===d.id
 const setup=needsSetup(d,x)
 const entering=!setup&&oldSession&&stageEl.querySelector('.pd.setup')
 // 收放提示词栏会改变换行和消息高度，按正在看的消息恢复阅读位置。
 const stay=oldSession&&!near&&!bottom
 const anchor=stay?[...prev.children].findIndex(el=>el.offsetTop+el.offsetHeight>scroll):-1
 const offset=anchor>=0?scroll-prev.children[anchor].offsetTop:0
 stageEl._person=d.id;stageEl._solo='';stageEl.className='casting soloStage'
 const inspect=d.panel&&(focus==='prompt'||!focus&&oldSession&&stageEl.querySelector('.pd.inspect'))
 stageEl.innerHTML='<section class="pd'+(setup?' setup':entering?' entering':'')+(d.panel?' editing':'')+(inspect?' inspect':'')+'">'+
 '<header class="pd-title">'+(a?iconButton('back','返回资产','left'):'')+'<h2>'+label+'讨论</h2>'+(x?'<span class="truncate">'+esc(x.name)+'</span>':'')+
 '<div class="pd-entry">'+(drafts?button('drafts','草稿','doc','soft pd-drafts'):'')+
 (!x&&fast?button('quick',fast,'','pd-link'):'')+
 (!x&&!fast&&kinds[d.type].quick?iconButton('methods','更多创作方式','more'):'')+
 (d.type===3?button('file','导入声音','voice','soft pd-import'):button('image','直接导入资产','import','soft pd-import','title="跳过讨论，直接将图片导入资产的参考图区"'))+
 button('edit',d.prompt?'查看提示词':'填写提示词','pen','solid pd-edit','aria-controls="pd-prompt"')+'</div></header>'+
 '<div class="pd-columns"><section class="pd-talk" aria-label="'+label+'设计对话">'+
 (setup?'<div class="pd-stream"><div id="pd-thread">'+welcome(d)+'</div></div>':discussion(d))+'</section>'+
 (d.panel?panel(d,x):'')+'</div></section>'
 syncTags(d)
 const list=node('thread')
 if(!setup){
  watchComposer(list)
  turnIndex(list,d)
 }
 const same=list.children[anchor]
 list.scrollTop=setup?(oldSession?scroll:0):!stay?list.scrollHeight:
  same?same.offsetTop+Math.min(offset,same.offsetHeight-1):scroll
 updateCount(d)
 if(focus)node(focus)?.focus({preventScroll:true})
 else if(keep){
  const next=document.getElementById(keep.id)
  if(next&&next.offsetWidth){next.focus({preventScroll:true});if(pos[0]!=null)next.setSelectionRange(pos[0],pos[1]);next.scrollTop=pos[2]}
 }
}
function updateCount(d){
 const pane=$('.pd-panel');if(!pane)return
 const saved=d.saved&&d.saved===d.prompt.trim()&&(d.type!==3||d.line===d.savedLine)
 node('status').textContent=saved?'定稿提示词':d.prompt.trim()?'提示词草稿':categories[d.type]+'提示词'
 node('count').textContent=(saved?'已保存':d.source||'可直接粘贴')+' · '+d.prompt.trim().length+'字'
 for(const b of pane.querySelectorAll('button[data-person]')){
  const k=b.dataset.person
  if(k==='saved')b.hidden=!!saved
  if(['draw','find','save','copy'].includes(k))b.disabled=!d.prompt.trim()||(k!=='copy'&&!!d.job)
 }
}
const pendingSave=new Map()
function stash(pr){
 clearTimeout(pendingSave.get(pr))
 pendingSave.set(pr,setTimeout(()=>flush(pr),300))
}
function flush(pr){
 clearTimeout(pendingSave.get(pr));pendingSave.delete(pr)
 if(ready&&db.projects.includes(pr))save(pr)
}
const flushAll=()=>{for(const pr of [...pendingSave.keys()])flush(pr)}
addEventListener('pagehide',flushAll)
addEventListener('blur',flushAll)
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushAll()})
document.addEventListener('input',e=>{
 if(!current()||!e.target.closest('.pd'))return
 const key={'pd-input':'input','pd-background':'brain','pd-name':'name','pd-prompt':'prompt','pd-line':'line'}[e.target.id]
 if(!key)return
 const d=session()
 if(key==='brain'&&!d.brainDirty)d.brainBeforeEdit??=d.brain.trim()
 d[key]=e.target.value
 if(key==='brain'){
  if(!changedBio(d))delete d.brainBeforeEdit
  syncTagStatus(d)
 }
 if(key==='input')fitDraft(e.target)
 if(key==='prompt'||key==='line'){d.source='手动编辑';updateCount(d)}
 stash(p)
})
document.addEventListener('keydown',e=>{
 if(!current()||!e.target.closest('.pd')||e.isComposing||e.keyCode===229||$('dialog[open]'))return
 if(e.key==='Escape'&&e.target.closest('.pd-review')){
  e.preventDefault();e.stopImmediatePropagation();node('thread')?.focus({preventScroll:true});return
 }
 if(e.key==='Escape'&&e.target.closest('#pd-tags')&&!node('options').hidden){
  e.preventDefault();e.stopImmediatePropagation();changeTags(session(),'tags')
  $('.pd-tag-toggle').focus({preventScroll:true});return
 }
 // 开着小窗时，Esc 先关小窗，不动后面的草稿
 if(e.key==='Escape'&&session().panel&&!document.querySelector('dialog[open],.modal')){e.preventDefault();e.stopImmediatePropagation();act('hide');return}
 if(e.key!=='Enter'||e.repeat)return
 if(e.target.id==='pd-input'&&!e.shiftKey||e.target.id==='pd-background'&&(e.metaKey||e.ctrlKey)){
  e.preventDefault();e.stopImmediatePropagation()
  if(e.target.id==='pd-input')act('send')
  else node('tags').querySelector('.pd-confirm,.pd-send-settings')?.click()
 }
},true)


// 图号固定在本次讨论。尚未发送的图片只留在草稿里，不随「发送设定」交给模型。
const readingPhotos=new WeakSet()
const photoHint=d=>['想借鉴哪部分？例如，只参考眼睛和鼻子。','想借鉴哪部分？例如，只参考窗边的光线。','想借鉴哪部分？例如，只参考金属材质和磨损。'][d.type]
function attachButton(d){
 if(d.type===3)return ''
 return button('attach','<span>附参考图</span>','picture','soft pd-attach','aria-label="附参考图" title="添加本轮讨论的图片，也可拖入或粘贴"'+(d.job?' disabled':''))
}
function photosForTurn(d,withPending=true){
 const sent=d.photos||[],queued=withPending?d.pendingPhotos||[]:[]
 const files=new Set(queued.map(pic=>pic.file))
 const prior=sent.filter(pic=>!pic.off&&!files.has(pic.file))
 let no=sent.length
 const current=queued.map(pic=>{
  const known=sent.find(old=>old.file===pic.file)
  return {...(known||{...pic,no:++no}),current:true}
 })
 return [...prior,...current]
}
function photoThumb(pic){
 const title='图'+pic.no+(pic.current?' · 本轮':pic.scope?' · '+pic.scope:'')
 return button('photo:'+pic.no,'<img draggable="false" alt="图'+pic.no+'" src="'+source(pic,192)+'"><span>'+esc(title)+'</span>','','pd-thumb','title="'+esc(title)+'"')
}
function messagePhotos(d,m){
 if(!m.photos?.length)return ''
 const pics=m.photos.map(no=>d.photos?.find(pic=>pic.no===no)).filter(Boolean)
 return '<div class="pd-sent-photos">'+pics.map(photoThumb).join('')+'</div>'
}
function photoTray(d){
 if(d.type===3)return ''
 const refs=photosForTurn(d)
 if(!refs.length)return ''
 const pending=refs.some(pic=>pic.current)
 const chips=refs.map(pic=>{
  const label=pic.current?'撤下本次附图':'后续讨论不再参考'
  return '<div class="pd-picture'+(pic.current?' queued':'')+'">'+photoThumb(pic)+
   button('detach:'+pic.no,'','close','icon','title="'+label+' · 图'+pic.no+'" aria-label="'+label+' · 图'+pic.no+'"'+(d.job?' disabled':''))+'</div>'
 }).join('')
 return '<div class="pd-photo-tray'+(pending?'':' continuing')+'"><div class="pd-photo-row">'+chips+'</div><div class="pd-photo-caption">'+
  (pending?'发送时一并交给AI，'+(owner()?'同步到资产参考图':'存为资产后同步到参考图'):'讨论和整理提示词时参考这'+refs.length+'张图')+'</div></div>'
}
function previewPhoto(d,no){
 const pic=photosForTurn(d).find(o=>o.no===no)||d.photos?.find(o=>o.no===no)
 if(!pic)return
 const resume=pic.off&&!pic.current
 const caption=[pic.scope,pic.features].filter(Boolean).join(' · ')
 modal('讨论图'+pic.no,'<img class="pd-preview-photo" alt="图'+pic.no+'" src="'+source(pic,1600)+'">'+
  (caption?'<p class="pd-preview-note">'+esc(caption)+'</p>':''),
  resume?button('reuse:'+no,'重新附上','plus','solid',d.job?'disabled':''):'',true)
}
function refreshPhotos(d){
 flush(p)
 const setup=needsSetup(d,owner())
 paint(d,setup?'background':'input')
 const strip=$('.pd-photo-row')
 if(strip)strip.scrollLeft=strip.scrollWidth
 if(setup)node('tags')?.querySelector('.pd-start')?.scrollIntoView({block:'nearest'})
}
async function attachPhotos(d,read){
 if(d.job||readingPhotos.has(d))return toast('请等这次处理完成再附图')
 const pr=p
 readingPhotos.add(d)
 try{
  const entries=await read()
  if(!entries?.length||!valid(pr,d))return
  const queue=d.pendingPhotos??=[]
  const before=queue.length
  for(const f of entries){
   if(!f.value||queue.some(pic=>pic.file===f.value))continue
   queue.push({file:f.value,name:f.name||'讨论参考图'})
  }
  if(!visible(d))return flush(pr)
  if(before===queue.length)return toast('这张图已附在本轮')
  refreshPhotos(d)
 }finally{readingPhotos.delete(d)}
}
// 已有资产发送时同步；未建资产时等保存再挂接。沿用入库文件，不更改手动勾选的生图参考。
function syncDiscussionPhotos(x,pictures){
 if(!x||x.type===3)return
 for(const pic of pictures||[]){
  if(x.items.some(m=>m.kind==='参考'&&m.file===pic.file))continue
  const m={id:uid(),file:pic.file,name:pic.name,kind:'参考',output:'',roles:[roles[x.type][0]],enabled:false,short:false,
   feature:'讨论图'+pic.no+(pic.scope?' · '+pic.scope:'')}
  pic.galleryId=m.id
  x.items.push(m)
 }
}
function commitPhotos(d,x,refs,message){
 const added=refs.filter(pic=>pic.current)
 if(!added.length)return
 const photos=d.photos??=[]
 message.photos=added.map(pic=>pic.no)
 for(const pic of added){
  const existing=photos.find(o=>o.no===pic.no)
  if(existing)delete existing.off
  else photos.push({no:pic.no,file:pic.file,name:pic.name})
 }
 syncDiscussionPhotos(x,photos.filter(pic=>message.photos.includes(pic.no)))
 delete d.pendingPhotos
}
function rememberPhotos(pr,d,sent,notes){
 if(!sent.讨论附图?.length||!Array.isArray(notes))return
 const x=pr.assets.find(asset=>asset.personDesign===d)
 for(const ref of sent.讨论附图){
  const pic=d.photos?.find(o=>o.no===ref.no&&o.file===ref.file)
  const note=notes.find(o=>o?.number===ref.no)
  if(!pic||!note)continue
  pic.scope=clean(note.scope).slice(0,100)
  pic.features=pic.scope?clean(note.features).slice(0,600):''
  const m=x?.items.find(o=>o.id===pic.galleryId&&o.file===pic.file&&o.kind==='参考')
  if(m)m.feature='讨论图'+pic.no+(pic.scope?' · '+pic.scope:'')
 }
}

// 对话与出稿只读取当前资产。后台任务用草稿上的类别，不跟着前台切换。
function snapshot(d){
 return {prompt:d.prompt,line:d.line,source:d.source,selected:d.selected||''}
}
function finalDraft(d){
 return {prompt:d.saved,line:d.savedLine,selected:d.savedSelection||d.applied||'',source:'定稿'}
}
function choose(d,m){
 const o=m.offer
 if((d.prompt.trim()||d.line)&&(d.prompt!==o.prompt||d.line!==o.line))d.previous=snapshot(d)
 d.prompt=o.prompt;d.source='讨论出稿';d.selected=m.id;d.panel=true
 if(d.type===3&&clean(o.line))d.line=clean(o.line)
 if(!d.name.trim())d.name=clean(o.name).slice(0,64)
}
function context(d,x,action,line,settingsOnly,refs){
 const history=[]
 let budget=60000
 for(let i=d.messages.length-1;i>=0&&budget>0;i--){
  const m=d.messages[i]
  // 开场内容已随本轮设定提交，避免长篇小传重复进入历史或带回已撤销的设定。
  const words=m.opening?'根据基础设定开始讨论。':(m.text+(m.offer&&d.selected!==m.id?'\n草稿：'+m.offer.prompt+(m.offer.line?'\n试音台词：'+m.offer.line:''):'')).slice(0,budget)
  history.unshift({身份:m.me?'用户':categories[d.type]+'设计助手',内容:words,本轮附图号:m.photos});budget-=words.length
 }
 const picks=d.picks||{},changes=changedGroups(d)
 const info={名称:d.name,描述:x?.description,特征:x?.fields,锁定项:x?.locked,画风:picks.画风||x?.artStyle}
 if(d.type===0)Object.assign(info,{人物设定:x?.profile,穿搭:x?.wardrobe})
 if(d.type===3){
  info.试音台词=d.line
  if(x)info.角色资料=voiceMaterial(x)
 }
 if(d.type===1||d.type===2)info.画面=propView(picks)||(x?.layout&&x.layout!=='仅文字'?x.layout:layouts[d.type][0])
 const pictures=refs.map(({no,file,scope,features,current})=>({no,file,scope,features,current}))
 const inactive=d.photos?.filter(pic=>pic.off&&!refs.some(ref=>ref.no===pic.no)).map(pic=>pic.no)
 return JSON.stringify({action,type:d.type,[d.type?'现有资产':'现有人物']:info,
  讨论附图:pictures.length?pictures:undefined,已停用图号:inactive?.length?inactive:undefined,
  基础标签:picks,本轮调整的标签:changes,按设定更新:settingsOnly||undefined,补充说明已调整:changedBio(d)||undefined,
  小传与想法:d.brain.trim(),当前提示词:d.prompt.trim(),此前讨论:history,用户本次发言:line})
}
function begin(d,action,settingsOnly=false){
 if(d.job||(settingsOnly&&!changedPicks(d)))return
 if(readingPhotos.has(d))return toast('正在添加参考图，请稍后发送')
 const refs=photosForTurn(d,!settingsOnly)
 const attaching=refs.some(pic=>pic.current)
 // 顶部操作只提交基础设定，不把尚未发出的聊天草稿拼进去。
 const x=owner(),opening=needsSetup(d,x),label=categories[d.type]
 const raw=settingsOnly||opening?'':d.input.trim()
 const summary=pickSummary(d),bio=d.brain.trim(),changed=changedPicks(d),bioChanged=changedBio(d)
 if(opening&&(action!=='chat'||(!summary&&!bio&&!attaching)))return
 if(!attaching&&!settingsOnly&&!raw&&!summary&&!d.brain.trim()&&!d.prompt.trim()&&!clean(d.line)&&!d.messages.length&&!x?.description&&!x?.profile&&!Object.values(x?.fields||{}).some(clean)){
  node('input')?.focus();return toast('先选几个标签，或说说你对'+label+'的想法')
 }
 if(!attaching&&!raw&&action==='chat'&&d.messages.length&&!bioChanged&&!changed){node('input')?.focus();return toast('写下这次想聊的内容，或调整基础设定')}
 const start=opening?'根据这些基础设定开始'+label+'讨论，先给我具体的设计方向。':
  bioChanged?'根据更新后的基础设定，和我一起梳理'+label+'的设计方向。':changed?(summary?'按这些标签，帮我想想'+label+'的设计方向。':'先放开之前的标签限制，继续讨论。'):'根据已有资料，和我一起梳理'+label+'设定。'
 const output=(propView(d.picks)||kinds[d.type].output)+'提示词'
 const update=d.prompt.trim()?'按最新基础设定更新'+output+'，其余细节保持不变。':'按基础设定整理一版'+output+'。'
 const line=settingsOnly?update:raw||(action==='compose'?'把目前确定的'+label+'设计整理成一版可直接使用的'+output+'。':
  attaching?(opening&&bio?bio:'请结合本轮附图和设定，帮我梳理可以借鉴的'+label+'特征。'):start)
 const words=context(d,x,action,line,settingsOnly,refs)
 const message={id:uid(),me:true,picks:structuredClone(d.picks||{})}
 if(opening){
  message.opening=true
  message.text=bio||summary||line
  message.tagNote=bio?summary:''
 }else{
  message.text=raw&&action==='compose'?raw+'\n请按以上要求整理提示词。':line
  message.tagNote=[changed?summary||'已清空标签':'',bioChanged?kinds[d.type].bio+(bio?'已更新':'已清空'):''].filter(Boolean).join(' · ')
 }
 commitPhotos(d,x,refs,message)
 d.messages.push(message)
 if(!settingsOnly)d.input=''
 delete d.brainBeforeEdit;delete d.brainDirty;delete d.initialPicks
 if(!settingsOnly||d.messages.length===1)d.tagsOpen=false
 send(d,action,words)
}
function send(d,action,words){
 if(d.job)return
 delete d.error;delete d.retry
 d.job={id:uid(),action,words,note:action==='compose'?'正在整理'+categories[d.type]+'提示词':'正在构思'+categories[d.type]+'设定'}
 flush(p);paint(d,'input',true);follow(p,d)
}
const waiting=new Set()
async function follow(pr,d){
 const j=d.job;if(!j||waiting.has(j.id))return
 waiting.add(j.id)
 try{
  const r=await desk.call('asset','codexTask',{id:j.id,project:pr.id,step:'personDesign',value:j.words,title:categories[d.type]+(j.action==='compose'?' · 整理提示词':'讨论')},note=>{
   if(d.job!==j)return
   j.note=String(note)
   if(visible(d)&&node('note'))node('note').textContent=j.note
  })
  if(d.job!==j||!valid(pr,d))return
  const offer=r?.proposals?.find(o=>clean(o?.prompt))
  if((!offer&&!clean(r?.say))||(!offer&&j.action==='compose'))throw Error('没有收到完整的回复，你写的内容已保留。')
  const row={id:uid(),text:clean(r.say)||categories[d.type]+'提示词整理好了。'}
  const sent=JSON.parse(j.words)
  rememberPhotos(pr,d,sent,r.pictureNotes)
  if(offer){
   row.offer={...offer,prompt:clean(offer.prompt),picks:lastPicks(d)}
   // 更新请求只替换发出时的那份草稿。等待期间的手改、标签和试音台词都优先保留。
   const unchanged=d.prompt.trim()===sent.当前提示词&&d.brain.trim()===sent.小传与想法&&
    !changedPicks(d)&&(d.type!==3||d.line===sent.现有资产?.试音台词)
   if(sent.按设定更新?unchanged:!d.prompt.trim()&&!d.saved){
    const line=d.line
    choose(d,row)
    if(d.type===3&&clean(line)&&(!sent.按设定更新||!sent.补充说明已调整))d.line=line
   }
   else {
    row.text+=sent.按设定更新?'\n你又修改了内容，已保留最新编辑。需要这份草稿时，点「采用这版」。':'\n已保留当前提示词，点「采用这版」即可换稿。'
    d.panel=true
   }
  }
  d.messages.push(row)
 }catch(e){
  if(d.job!==j||!valid(pr,d))return
  d.error=e.message||String(e);d.retry={action:j.action,words:j.words}
 }finally{
  waiting.delete(j.id)
  if(d.job===j&&valid(pr,d)){
   delete d.job;flush(pr)
   if(visible(d))paint(d)
   else if(p===pr)toast((d.name||categories[d.type]+'讨论')+(d.error?' · 回复未完成':' · 有新回复'))
  }
 }
}
async function stop(d){
 const j=d.job;if(!j)return
 delete d.job;d.error='已停止，之前的对话还在。';d.retry={action:j.action,words:j.words}
 flush(p);paint(d);await desk.call('asset','stopWork',{value:j.id}).catch(()=>{})
}
const restoreJobs=setInterval(()=>{
 if(!ready)return
 clearInterval(restoreJobs)
 for(const pr of db.projects){
  for(const d of [...kinds.map(k=>pr[k.draft]),...pr.designDrafts||[],...pr.assets.map(x=>x.personDesign)]){
   if(d?.job){d.type??=0;follow(pr,d)}
   if(d?.wayJob){d.type??=0;followWays(pr,d)}
  }
 }
},300)

// ---- 探索：人物、场景、道具讨论里的小窗。照现在的设定多想几个不同版本，挑中的作为新一稿放进讨论，原来那稿可以恢复 ----
const wayKind=d=>d.type?'设计':'长相'
const wayLabel=d=>'探索'+wayKind(d)
const wayLeans=[['更柔和','更硬朗','更年轻','更成熟','更有个性','更普通耐看'],['更明亮','更昏暗','更简洁','更拥挤','更破旧','更讲究'],['更简单','更精致','更旧一点','换个形状','换个材质','换个颜色']]
const wayEntry=(it,o)=>({id:uid(),title:clean(o.title),look:clean(o.look),prompt:clean(o.prompt),face:o.face,features:o.features,temperament:o.temperament,hair:o.hair,
 made:{profile:it.profile,wardrobe:it.wardrobe,description:it.description,fields:it.fields}})
function waysOf(d){ // 以前想好的那几个版本接着用，不用重新花额度
 if(!d.ways){
  const it=owner()?.talk?.result?.items?.[0]
  d.ways=(it?.ways||[]).filter(o=>clean(o.prompt)).map(o=>wayEntry(it,o))
 }
 return d.ways
}
function wayButton(d){
 if(d.type===3)return ''
 return button('ways','<span>'+wayLabel(d)+'</span>','fan','soft pd-ways','title="照现在的设定，多想几个不同的'+wayKind(d)+'给你挑" aria-label="'+wayLabel(d)+'"'+(d.job?' disabled':''))
}
function wayBody(d){
 const list=waysOf(d),j=d.wayJob,running=j?.state==='run',wish=d.wayWish??={lean:[],text:''}
 const cards=list.map(o=>{
  const mine=o.prompt===d.prompt.trim(),on=d.wayPick===o.id
  const more=d.type===0?[['脸型',o.face],['五官',o.features],['发型',o.hair]].filter(([,v])=>clean(v)).map(([n,v])=>'<li><i>'+n+'</i><span>'+esc(v)+'</span></li>').join(''):''
  return '<button type="button" role="radio" data-person="wayPick:'+o.id+'" aria-checked="'+on+'"><b><span>'+esc(o.title)+'</span>'+(mine?'<small>正在用</small>':'')+ico('check')+'</b><span>'+esc(o.look)+'</span>'+(more?'<ul>'+more+'</ul>':'')+'</button>'
 }).join('')
 return (running?'<div class="pd-way-wait" role="status"><i class="easySpin"></i><span id="pd-way-note">'+esc(j.note)+'</span>'+button('wayStop','停止','stop','soft tiny')+'</div>':'')+
  (cards?'<div class="pd-way-list" role="radiogroup" aria-label="不同的'+wayKind(d)+'">'+cards+'</div>':running?'':'<p class="pd-way-none">让 AI 照现在的设定，想 3 个不同的'+wayKind(d)+'，你挑一个。</p>')+
  (j?.state==='bad'?'<p class="pd-way-bad" role="alert">'+esc(j.note)+'</p>':'')+
  (running?'':'<section class="pd-way-ask"><strong>'+(cards?'都不合适？想往哪边探索':'想往哪边探索')+'<small>可不选</small></strong><div class="pd-way-leans">'+
   wayLeans[d.type].map((v,i)=>'<button type="button" data-person="wayLean:'+i+'" aria-pressed="'+wish.lean.includes(v)+'">'+v+'</button>').join('')+'</div>'+
   '<div class="pd-way-more"><input id="pd-way-text" maxlength="300" aria-label="补充一句" placeholder="也可以补一句，例如，'+['眼睛再细长一点','窗户再大一点','边角有磕碰'][d.type]+'" value="'+esc(wish.text)+'">'+button('wayThink',(cards?'再探索':'探索')+' 3 个','spark',cards?'soft':'solid')+'</div><p class="pd-way-note">用一次文字额度，不画图，约 1 分钟。</p></section>')
}
function fillWays(d){
 const box=node('ways');if(!box||box.dataset.talk!==d.id)return false
 const focus=document.activeElement?.closest?.('#pd-ways')&&document.activeElement.dataset.person
 box.innerHTML=wayBody(d)
 const use=$('[data-person="wayUse"]'),o=waysOf(d).find(o=>o.id===d.wayPick)
 if(use)use.disabled=!o||o.prompt===d.prompt.trim()
 if(focus)box.querySelector('[data-person="'+focus+'"]')?.focus({preventScroll:true})
 return true
}
function openWays(d){
 const list=waysOf(d)
 d.wayPick=list.find(o=>o.prompt===d.prompt.trim())?.id||''
 modal(wayLabel(d)+(d.name?' · '+d.name:''),'<div id="pd-ways" data-talk="'+d.id+'"></div>',btn('close','取消','soft')+button('wayUse','用这个','check','solid','disabled'),true)
 fillWays(d)
}
function wayWords(d){
 const x=owner(),k=ASKS[d.type],wish=d.wayWish||{lean:[],text:''},picks=Object.fromEntries(Object.entries(d.picks||{}).filter(([n,v])=>n!=='画风'&&v?.length))
 if(d.type===2&&!picks.画面&&x?.layout==='单体特写')picks.画面='单体特写'
 const facts=Object.entries(x?.fields||{}).filter(([,v])=>clean(v)).map(([n,v])=>n+'：'+clean(v)+(x.locked?.includes(n)?'（锁定，不能改）':''))
 const want=[...wish.lean,clean(wish.text)].filter(Boolean).join('；')
 return JSON.stringify({类别:k.what,用户的话:[
  d.name&&'名称：'+d.name+'（不要改名）',
  (d.brain.trim()||clean(x?.description))&&'描述：'+(d.brain.trim()||clean(x?.description)),
  facts.length&&'已有设定：\n'+facts.join('\n'),
  clean(x?.profile?.body)&&'体态：'+clean(x.profile.body),
  d.prompt.trim()&&'现在用的提示词：\n'+d.prompt.trim(),
  waysOf(d).length&&'已经有这几个版本，不要重复：'+waysOf(d).map(o=>o.title+'（'+o.look+'）').join('、'),
  want&&'这次想往这边探索：'+want,
  '只写这一项，给 3 个和现在明显不同的'+k.way+'。'+(d.type===0?'换的是长相，年龄、性别、身份和穿搭不变。':'是什么东西、派什么用场不变。')
 ].filter(Boolean).join('\n\n'),已选:picks,画风:d.picks?.画风||x?.artStyle||'写实'})
}
async function followWays(pr,d){
 const j=d.wayJob;if(j?.state!=='run'||waiting.has(j.id))return
 waiting.add(j.id)
 try{
  const r=await desk.call('asset','codexTask',{id:j.id,project:pr.id,step:'compose',value:j.words,title:(d.name||ASKS[d.type].what)+' · '+wayLabel(d)},note=>{
   if(d.wayJob!==j)return
   j.note=String(note)
   if(visible(d)&&node('way-note'))node('way-note').textContent=j.note
  })
  if(d.wayJob!==j||!valid(pr,d))return
  const it=r?.items?.find(x=>x.ways?.some(o=>clean(o.prompt)));if(!it)throw Error('这次没有写完整，请再点一次。')
  const fresh=it.ways.filter(o=>clean(o.prompt)).map(o=>wayEntry(it,o))
  d.ways=[...fresh,...(d.ways||[])].slice(0,9);d.wayPick='';d.wayWish={lean:[],text:''};delete d.wayJob
 }catch(e){if(d.wayJob===j)d.wayJob={state:'bad',note:e.message||String(e)}}
 finally{
  waiting.delete(j.id)
  if(valid(pr,d)){flush(pr);if(!(visible(d)&&fillWays(d))&&p===pr&&d.wayJob?.note!==j.note)toast((d.name||ASKS[d.type].what)+(d.wayJob?'的'+wayKind(d)+'这次没有想完':'的'+wayKind(d)+'探索好了，在讨论里点「'+wayLabel(d)+'」去挑'))}
 }
}
function actWays(d,k,i){
 if(k==='ways')return d.job?undefined:openWays(d)
 if(k==='wayPick')d.wayPick=i
 if(k==='wayLean'){const v=wayLeans[d.type][+i],l=d.wayWish.lean;d.wayWish.lean=l.includes(v)?l.filter(o=>o!==v):[...l,v]}
 if(k==='wayThink'&&d.wayJob?.state!=='run'){
  d.wayJob={id:uid(),state:'run',note:'正在看现在的设定',words:wayWords(d)};followWays(p,d)
 }
 if(k==='wayStop'&&d.wayJob?.state==='run'){
  const id=d.wayJob.id;delete d.wayJob;desk.call('asset','stopWork',{value:id}).catch(()=>{})
 }
 if(k==='wayUse'){
  const o=waysOf(d).find(o=>o.id===d.wayPick);if(!o||d.job)return
  const m=o.made||{},picks=structuredClone(lastPicks(d))
  const looks=Object.fromEntries(['face','features','temperament','hair'].filter(n=>clean(o[n])).map(n=>[n,o[n]]))
  const row={id:uid(),text:'已换成「'+o.title+'」，'+o.look.replace(/[。；，]$/,'')+'。新提示词放好了，满意就直接生成；想换回来，点「恢复上一稿」。',offer:{name:d.name,prompt:o.prompt,picks,way:o.title,
   description:m.description,fields:Object.fromEntries((m.fields||[]).map(f=>[f.key,f.value])),...(d.type===0?{profile:{...m.profile,...looks},wardrobe:m.wardrobe}:{})}}
  d.messages.push({id:uid(),me:true,text:wayKind(d)+'用「'+o.title+'」这一版。',picks},row)
  close();choose(d,row);flush(p);paint(d,'',true);return
 }
 fillWays(d);stash(p)
}
document.addEventListener('input',e=>{if(e.target.id==='pd-way-text'&&current()){session().wayWish.text=e.target.value;stash(p)}})
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&e.target.id==='pd-way-text'){e.preventDefault();act('wayThink')}})
// 只有用户明确保存、导图、找图或去生成才创建资产。输入草稿不改变已有生图任务。
function storeDesign(d){
 const bound=owner(),type=d.type,key=kinds[type].draft
 const proposal=d.messages.find(m=>m.id===d.selected)?.offer
 // 保存的是采用那一稿时的选择，之后试点的标签只在下轮讨论生效。
 const picks=proposal?.picks||(!bound&&!d.messages.length?d.picks:null)||{}
 const value=d.prompt.trim()
 const name=d.name.trim()||clean(proposal?.name)||'新'+categories[type]
 const description=d.brain.trim()||clean(proposal?.profile?.bio)||clean(proposal?.description)||d.input.trim()||value||said({picks}).join('；')
 const x=bound||bear(name,description)
 if(!bound){
  d.name=x.name
  syncDiscussionPhotos(x,d.photos)
  if(p[key]===d)delete p[key]
  if(type<3)x.artStyle='写实'
 }
 if(!bound||proposal&&d.selected!==d.applied){
  if(type<3&&picks.画风)x.artStyle=picks.画风
  if(type===2&&propView(picks))x.layout=propView(picks)
  else if(type===2&&!bound&&/单体特写|单物|仅一件|单一视角|只画正面|仅正面|单张正面/.test(value)&&!/(?:四视图|多角度)/.test(value))x.layout='单体特写'
  const ageKey=type===0?'年龄':type===3?'年龄感':''
  if(ageKey&&ageNumber(picks.年龄)!==null&&!x.locked.includes(ageKey)){
   const before=d.messages.find(m=>m.id===d.applied)?.offer?.picks?.年龄
   if(!x.fields[ageKey]||x.fields[ageKey]===before)x.fields[ageKey]=picks.年龄
  }
 }
 x.personDesign=d;delete x.blank
 if(!x.description)x.description=description
 if(proposal&&d.selected!==d.applied){
  // 已经修改、锁定的设定不被聊天中的建议覆盖。
  if(!type&&!x.profile&&!x.profileDraft&&proposal.profile)x.profile={...proposal.profile}
  if(!type&&!x.wardrobe&&!x.wardrobeDraft&&proposal.wardrobe)x.wardrobe={...proposal.wardrobe}
  // 挑了另一版长相，人物设定里的长相也跟着换，后面的换装、四宫格才不会用回旧脸。
  if(!type&&proposal.way&&x.profile){
   const {face,features,temperament,hair}=proposal.profile||{}
   for(const [key,v] of Object.entries({face,features,temperament,hair}))if(clean(v))x.profile[key]=v
   for(const [field,v] of [['发型',hair],['气质',temperament]])if(clean(v)&&!x.locked.includes(field))x.fields[field]=clean(v)
  }
  const values=type?proposal.fields||{}:{年龄:proposal.age,发型:x.profile?.hair,气质:x.profile?.temperament,体态:x.profile?.body,服装:x.wardrobe?.outfit}
  for(const field of fields[type]){
   if(!x.fields[field]&&!x.locked.includes(field)&&clean(values[field]))x.fields[field]=clean(values[field])
  }
  d.applied=d.selected
 }
 if(value){
  if(d.saved&&d.saved!==value&&!d.previous)d.previous={prompt:d.saved,line:d.savedLine,source:'上次保存',selected:d.savedSelection||''}
  if(type<3&&(!d.saved||d.saved!==value||d.prompt!==d.saved))x.drawSource='discussion'
  d.prompt=d.saved=value;d.savedSelection=d.selected||''
  if(type===3){
   d.savedLine=d.line
   x.sound={voice:value,line:d.line||''}
  }else{
   x.idea=value;x.ideaKey=ideaKey(x);x.edited=true
  }
  if(d.pendingEdit?.prompt.trim()===value&&d.pendingEdit.line===d.line)delete d.pendingEdit
  if(!x.profile&&!x.description)x.description=value
 }
 const t=talk();t.open=false;t.personId='';t.personMode=false;t.classic=false
 if(!bound&&!t.result&&!t.job){t.text='';t.picks={};t.way='text'}
 selectAsset(x.id);flush(p)
 return x
}
const stored=x=>x?.type<3&&(designDraft(x)||x.drawSource==='description'&&x.idea)?draftNow(x):''
function designRequest(x){
 const layout=!x.type?layouts[0][0]:x.layout
 const target=x.type?{...x,layout}:{...x,layout,extensionFrom:undefined,extensionFace:undefined,sheetRefs:undefined,mode:'自动匹配',notes:''}
 const req=collectRequest(target)
 // 只有纯文字才直接使用原稿。有图时由写稿任务看图后填入最终提示词。
 if(!req.refs.length)req.text=stored(x)
 req.anyFrame=true;req.requirements=req.refs.length||x.type?x.notes||'':''
 return req
}
async function fromPrompt(x){
 if(!x||!stored(x))return toast('请先填写提示词')
 if(x.auto||busy(lastWork(p,x.id)))return toast('这个资产还有任务在进行中')
 if(x.type&&x.layout==='仅文字'){x.layout=layouts[x.type][0];render();save()}
 return submitImageRequest(p,x,designRequest(x),false)
}
async function upload(d){
 const pr=p,voice=d.type===3,files=await bridge('pick',voice?'audio':'image')
 if(!files?.length||p!==pr||!visible(d))return
 const x=storeDesign(d);addMedia(files,voice?'candidate':'add',x,pr)
}
// 旧的文档级粘贴逻辑会直接建资产。先在窗口捕获图片，纯文本和其他页面沿用原行为。
function receiveDiscussionPhotos(e){
 if(!current()||p.tab===3||!$('.pd-talk')||$('#overlay').children.length||$('dialog[open]'))return
 const transfer=e.dataTransfer||e.clipboardData
 if(!transfer)return
 const files=[...transfer.files]
 const editing=e.target.closest?.('textarea,input,[contenteditable]')
 const url=!files.length&&(!editing||e.type==='drop')?linkIn(transfer):''
 if(!files.length&&!url)return
 const image=/\.(png|jpe?g|webp|heic|heif|tiff?|gif|bmp|avif)$/i
 const isPhoto=f=>image.test(f.name)||f.type.startsWith('image/')
 if(files.length&&!files.some(isPhoto))return
 e.preventDefault();e.stopImmediatePropagation()
 $('#drop').classList.remove('show')
 if(files.some(f=>!isPhoto(f)))return toast('请把图片和其他文件分开添加')
 const raw=files.map(f=>{
  if(image.test(f.name))return f
  const ext=f.type.slice(6).toLowerCase()
  if(!image.test('.'+ext))return null
  return new File([f],'粘贴图片.'+ext,{type:f.type})
 })
 if(raw.includes(null))return toast('这种图片格式暂不支持，请换成PNG或JPEG')
 const origin=e.type
 attachPhotos(session(),()=>url?bridge('grab',url):bridge('importImages',origin,{raw})).catch(err=>toast(err.message||String(err)))
}
for(const kind of ['paste','drop'])window.addEventListener(kind,receiveDiscussionPhotos,true)
async function act(value){
 const [k,i,c]=value.split(':')
 if(k==='new'){
  const t=talk(),draft=p[kinds[p.tab].draft]
  if(draft&&t.discussionId===draft.id){
   draft.picks=picksFor(p.tab,t.picks)
   if(t.text!==t.discussionText){
    if(draft.messages.length)draft.input=t.text||''
    else draft.brain=t.text||''
   }
  }
  if(!draft&&!t.asset){
   const fresh=session()
   fresh.picks=picksFor(p.tab,t.picks)
   fresh.brain=t.text||''
  }
  delete t.discussionId;delete t.discussionText
  openDesign();return
 }
 if(!current())return
 const d=session()
 if(k==='attach')return attachPhotos(d,()=>bridge('pick','image'))
 if(k==='photo')return previewPhoto(d,+i)
 if(k==='reuse'){
  const pic=d.photos?.find(pic=>pic.no===+i)
  if(!pic)return
  close()
  return attachPhotos(d,()=>[{value:pic.file,name:pic.name}])
 }
 if(k==='detach'&&!d.job){
  const pic=photosForTurn(d).find(o=>o.no===+i)
  if(!pic)return
  if(pic.current)d.pendingPhotos=d.pendingPhotos.filter(o=>o.file!==pic.file)
  else{
   pic.off=true
   toast('后续讨论不再参考图'+i+'，原图和已有提示词保留')
  }
  return refreshPhotos(d)
 }
 if(['tags','tag','resetTags'].includes(k))return changeTags(d,k,i,c)
 if(k.startsWith('way'))return actWays(d,k,i)
 if(k==='confirmSettings'&&needsSetup(d,owner()))return begin(d,'chat')
 if(k==='sendSettings')return begin(d,'compose',true)
 if(k==='methods'&&kinds[d.type].quick)return pop($('[data-person="methods"]'),button('quick',kinds[d.type].quick,'spark',''))
 if(k==='back'){closeDesign();return}
 if(k==='drafts'){
  const drafts=p.designDrafts?.filter(item=>item.type===p.tab)||[]
  return pop($('.pd-drafts'),drafts.map(item=>{
   const title=item.name||item.input||item.messages[0]?.tagNote||item.messages[0]?.text||item.brain||item.prompt||item.line||pickSummary(item)||item.pendingPhotos?.[0]?.name||'未命名讨论'
   return btn('resumeDesign:'+item.id,'<span class="truncate">'+esc(title.slice(0,48))+'</span>','pd-draft-row',title.slice(0,96))
  }).join(''))
 }
 if(k==='edit'||k==='hide'){
  d.panel=k==='edit';paint(d,d.panel?'prompt':'input');stash(p);return
 }
 if(k==='quick'){
  hidePop()
  const t=talk();t.classic=true;t.personMode=false;t.way='text'
  if(!t.result&&t.job?.state!=='run'){
   t.picks=structuredClone(d.picks||{})
   t.discussionId=d.id;t.discussionText=t.text=d.input||d.brain
  }
  render();save();return
 }
 if(k==='send'||k==='compose')return begin(d,k==='send'?'chat':'compose')
 if(k==='retry'&&d.retry){
  const request=JSON.parse(d.retry.words)
  if(request.讨论附图){
   const off=d.photos?.filter(pic=>pic.off).map(pic=>pic.no)||[]
   request.讨论附图=request.讨论附图.filter(pic=>!off.includes(pic.no))
   request.已停用图号=off
  }
  return send(d,d.retry.action,JSON.stringify(request))
 }
 if(k==='stop')return stop(d)
 if(k==='copy'){
  const text=i===undefined?d.prompt:d.messages[+i]?.offer?.prompt
  if(text?.trim()){await bridge('copy',text);toast('已复制提示词')}
  return
 }
 if(k==='use'){
  const m=d.messages[+i];if(!m?.offer)return
  choose(d,m);paint(d,'prompt');flush(p);return
 }
 if((k==='saved'&&d.saved)||(k==='restore'&&d.previous)||(k==='pending'&&d.pendingEdit)){
  const old=k==='saved'?finalDraft(d):k==='pending'?d.pendingEdit:d.previous
  if(k==='pending')delete d.pendingEdit
  d.previous=snapshot(d)
  Object.assign(d,old);paint(d,'prompt');flush(p);return
 }
 if(['image','file','save','find','draw'].includes(k)&&readingPhotos.has(d))return toast('请等参考图添加完成')
 if(k==='image'||k==='file')return upload(d)
 if(!['save','find','draw'].includes(k)||d.job)return
 if(!d.prompt.trim()){node('prompt')?.focus();return toast('先填入提示词')}
 const x=storeDesign(d)
 if(k==='find')return run('findPics')
 if(k==='draw'&&x.type===3)return run('voiceMake')
 if(k==='draw')return fromPrompt(x)
 toast('已保存到「'+x.name+'」')
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-person]')
 if(!b||!ready||b.disabled)return
 act(b.dataset.person).catch(err=>toast(err.message||String(err)))
})


// 新建始终打开空白讨论，旧版快速方案仍可从更多菜单进入。
const originalLibrary=library
library=function(){
 originalLibrary()
 const b=$('#library .soloNew')
 if(b&&kinds[p.tab])b.innerHTML=ico('plus')+'新建'+categories[p.tab]
}
const drawOriginal=drawDesk
drawDesk=function(){
 if(!current()){
  drawOriginal()
  const rows=$('.soloCard .pd-quick-tags'),text=$('#soloText')
  if(rows&&p.tab===0)syncTraits(rows,talk())
  if(rows&&text&&text.nextElementSibling===rows)rows.after(text)
  if(kinds[p.tab]&&$('.soloDesk')&&!$('#pd-switch')){
   $('.soloDesk').insertAdjacentHTML('afterbegin','<div id="pd-switch">'+button('new','回到'+categories[p.tab]+'讨论','chat','soft tiny')+'</div>')
  }
  return
 }
 const d=session(),host=$('#stage')
 if(host._person===d.id&&host.querySelector('.pd'))return
 paint(d)
}
const oldActions=easyButtons
const oldStatus=statusOf
statusOf=function(x){
 const status=oldStatus(x)
 return stored(x)&&status==='待写人物设定'?'提示词已就绪':status
}
easyButtons=function(){
 if(!ready||!a||!kinds[a.type]||deskOn())return oldActions()
 const label=categories[a.type]+'讨论'
 const settings=a.type===0&&hasDesign(a)?'':btn('designSettings',ico('doc')+categories[a.type]+'设定','soft tiny')
 return settings+oldActions()+btn('personDiscuss',ico('chat')+label,'solid tiny pd-action',label+'，查看对话和定稿提示词')
}
const oldCasting=castingInput
castingInput=function(pr,x){
 const input=oldCasting(pr,x)
 const base=drawBase(x)
 if(!base||x.type>2)return input
 const data=JSON.parse(input)
 data.当前出图提示词=base
 data.取词要求='以当前出图提示词为主，提取'+['脸型、五官、发型和气质','空间布局、建筑、光线和氛围','形状、年代、材质和配色'][x.type]+'的关键词。'
 return JSON.stringify(data)
}
const oldEmpty=emptyPictureDesk
emptyPictureDesk=function(...args){
 const html=oldEmpty(...args)
 if(!stored(a)||!html.includes('twoWays'))return html
 return html.replace('右边的设定可以直接改。画之前都会请你确认。','在「'+categories[a.type]+'讨论」里修改提示词，生成前会再确认。')
}
const oldRun=run
run=async function(action,anchor){
 const key=action.split(':')[0]
 if(ready&&kinds[p?.tab]){
  if(key==='desk'||key==='create')return newDiscussion()
  if(key==='resumeDesign'){
   const resume=p.designDrafts?.find(d=>d.type===p.tab&&d.id===action.slice(key.length+1))
   if(resume)return newDiscussion(resume)
   return hidePop()
  }
  if(a&&(key==='personDiscuss'||key==='personEdit'))return openDesign(a)
  if(a&&key==='designSettings'){
   toggleRail('R',true)
   const field=$('#inspector .desc')
   field?.focus();field?.scrollIntoView({block:'nearest'});return
  }
  if(key==='asset'||key==='goto'||key==='deskClose'){talk().personId='';flushAll()}
  if(p.tab===0&&stored(a)&&!a.buildOn&&!a.notes?.trim()&&key==='easyOne'&&(!portraitsOf(a).length||a.redo==='face')){
   return fromPrompt(a)
  }
 }
 return oldRun(action,anchor)
}
// 原生拖放和粘贴先确定当前资产，再交给既有导入逻辑处理文件。
// 有文字的普通粘贴继续走文本框，避免把外部提示词当作网页图片。
const originalPictures=bearFromPictures
bearFromPictures=function(){
 if(!current())return originalPictures()
 return storeDesign(session())
}
const originalVoice=bearVoice
bearVoice=function(...args){
 if(!current())return originalVoice(...args)
 return storeDesign(session())
}
})()
// 这三个入口共用同一份逐图选择。仅在独立资产台加载。
;(()=>{
const wholeRole='整体参考'
const visual=x=>x&&[0,1,2].includes(x.type)&&x.layout!=='仅文字'
const picked=(x,m)=>inUse(x,m)?m.roles?.findLast(r=>roles[x.type].includes(r))||'':''
// 单张图只提供一个用途。被替换的图保持在图库和当前设置窗口里，退出本次参考。
function disableScope(x,m){
 useRef(x,m,false)
 m.short=false
 m.explicitScope=false
 m.roles=[wholeRole]
}
function assign(x,m,role){
 if(role&&directPortrait(x)){
  for(const item of x.items)item.enabled=item.short=false
  x.faceRoute='pinterest'
 }
 if(role&&x.sceneRoute==='text')for(const item of x.items)item.short=false
 if(!role)disableScope(x,m)
 else{
  if(role!==wholeRole)for(const other of x.items){
   if(other!==m&&picked(x,other)===role)disableScope(x,other)
  }
  useRef(x,m,true)
  m.short=true
  m.roles=[role]
  m.explicitScope=true
 }
 x.edited=true
 if(x.type===0)x.refUse=chosenRefs(x).some(o=>!o.roles.includes(wholeRole))?'part':'whole'
}
function toggleScope(x,m,role){
 assign(x,m,picked(x,m)===role?'':role)
}
// 旧版多选按最后一项显示。只处理当前参考图，不改历史出图任务、定稿和服装模板。
function normalizeScopes(x){
 if(!visual(x))return
 const used=new Set()
 for(let i=x.items.length-1;i>=0;i--){
  const m=x.items[i]
  if(!inUse(x,m)||m.kin||m.kind!=='参考')continue
  const role=picked(x,m)
  if(!role||used.has(role)){disableScope(x,m);continue}
  if(m.roles.length>1)m.roles=[role]
  if(role!==wholeRole)used.add(role)
 }
}
const stageOriginal=stage
stage=function(...args){
 if(ready&&a&&!deskOn())normalizeScopes(a)
 return stageOriginal(...args)
}
function menuRows(m){
 const chosen=picked(a,m)
 return '<div class="sub" style="padding:8px 12px">每张图限选一项，改选会替换原选项</div>'+roles[a.type].map((r,i)=>btn('setrole:'+m.id+','+i,
  '<span class="grow" style="text-align:left">'+r+'</span>'+(chosen===r?ico('check'):''),
  chosen===r?'accent':'')).join('')+'<hr>'+btn('roleDone','完成','bold')
}
function switchRole(value,anchor){
 const [id,n]=value.split(','),m=a.items.find(o=>o.id===id),r=roles[a.type][+n]
 if(!m||m.archived||!r)return
 toggleScope(a,m,r)
 const popup=anchor?.closest('#pop')
 if(popup){
  // 菜单保持在原处，原图和接替它的图卡一起刷新。
  const top=popup.scrollTop
  keepPosition()
  popAnchor=[...document.querySelectorAll('[data-a^="role:"]')].find(b=>b.dataset.a==='role:'+id)||popAnchor
  popup.innerHTML=menuRows(m);popup.scrollTop=top
 }else{
  if(mode===2){save();board()}else keepPosition()
 }
 syncGuideAndRefs()
}

// 设置窗口只记录展示哪些卡片。选择结果直接读写参考图，和卡片的小菜单共用。
const scopeLab=()=>lab?.id===a?.id&&lab?.scopeMode
const priorOpen=openLab,priorDraw=drawLab,priorBring=bringFaces,priorShare=shareParts
const scopeItems=x=>taskMedia(x.type===0?forPortrait(x):x)
openLab=function(){
 if(!visual(a))return priorOpen()
 const list=scopeItems(a)
 if(!list.length){openFiltered('参考');return toast('先选择参考图或点图下方的设置，指定参考范围')}
 lab={id:a.id,ids:list.map(m=>m.id),parts:{},scopeMode:true}
 drawLab()
}
function labItems(){
 return lab.ids.map(id=>a.items.find(m=>m.id===id&&!m.archived)).filter(Boolean)
}
function syncScopes(){
 const cards=labItems()
 let used=0,allWhole=true
 for(const [i,m] of cards.entries()){
  const role=picked(a,m),card=$('#overlay .pd-scopes [data-scope-index="'+i+'"]')
  if(role)used++
  if(role!==wholeRole)allWhole=false
  if(!card)continue
  card.classList.toggle('on',!!role)
  for(const button of card.querySelectorAll('button[data-role]')){
   button.setAttribute('aria-pressed',String(button.dataset.role===role))
  }
 }
 const count=$('#overlay .pd-scope-count')
 if(count)count.textContent=used?'已选'+used+'张参考图':'未选参考图，将沿用文字设定'
 const whole=$('#overlay [data-a=scopeWhole]')
 if(whole)whole.disabled=allWhole
}
drawLab=function(){
 if(!scopeLab())return priorDraw()
 const list=labItems(),face=a.type===0,top=$('#overlay .modal.lab .scroll')?.scrollTop||0
 if(!list.length)return close()
 const card=(m,index)=>{
  const options=roles[a.type].map((r,i)=>'<button type="button" data-role="'+esc(r)+'" data-a="scopePart:'+esc(m.id)+','+i+'">'+esc(r)+'</button>').join('')
  return '<article data-scope-index="'+index+'"><img alt="'+esc(m.name)+'" src="'+source(m,512)+'"><div role="group" aria-label="图'+(index+1)+'的参考范围">'+options+'</div>'+
   icon('labCut:'+m.id,'grid','这是一张拼图，切开用','mini labCut')+
   (list.length>1?icon('labDrop:'+m.id,'close','不用作参考，图还留着','mini labDrop'):'')+'</article>'
 }
 const like=face?'<div class="labLike"><strong>像多少</strong><div class="zSeg" role="radiogroup" aria-label="像多少">'+
  LIKES.map(([k,v])=>'<button type="button" role="radio" data-like="'+k+'" aria-checked="'+((a.faceLike||'重')===k)+'">'+v+'</button>').join('')+
  '</div><span class="sub">只影响选中的范围，其他特征沿用原稿</span></div>':''
 modal('设置参考 · '+a.name,
  '<div class="pd-scope-head easyLead"><span class="sub">每张图可选整体或一个局部。同一局部以最后选中的图为准。</span>'+
  (list.length>1?btn('scopeWhole','全部设为整体','dim tiny'):'')+'</div>'+
  '<div class="labGrid pd-scopes'+(face?'':' wide')+'">'+list.map(card).join('')+'</div>'+like,
  '<span class="sub grow pd-scope-count" aria-live="polite"></span>'+
  (list.length>1?btn('labMix','随机搭配','soft','为每张图分配不同的局部'):'')+
  btn('close','完成','solid','保存选择并返回资产页'),true)
 $('#overlay .scroll').after(...$$('#overlay .labLike'))
 $('#overlay .modal').classList.add('lab')
 $('#overlay .scroll').scrollTop=top
 syncScopes()
}
bringFaces=function(files){
 if(!scopeLab())return priorBring(files)
 for(const m of addFaces(a,files))if(!lab.ids.includes(m.id)){
  lab.ids.push(m.id)
 }
 save();render();drawLab()
}
// 切开的图也留给用户自己选。
shareParts=function(list,one){
 if(!scopeLab())return priorShare(list,one)
 lab.ids=[...new Set(lab.ids)]
 for(const m of list)if(inUse(a,m))disableScope(a,m)
}
function shuffled(values){
 const copy=values.slice()
 for(let i=copy.length-1;i>0;i--){
  const index=Math.floor(Math.random()*(i+1))
  const old=copy[i];copy[i]=copy[index];copy[index]=old
 }
 return copy
}
function editScopes(key,value){
 const cards=labItems()
 if(key==='scopePart'){
  const [id,index]=value.split(','),role=roles[a.type][+index]
  const m=cards.find(o=>o.id===id)
  if(!role||!m)return
  toggleScope(a,m,role)
 }else if(key==='labDrop'){
  const removed=cards.find(m=>m.id===value)
  if(removed)assign(a,removed,'')
  lab.ids=lab.ids.filter(id=>id!==value)
 }else if(key==='scopeWhole'){
  for(const m of cards)assign(a,m,wholeRole)
 }else if(key==='labMix'){
  const parts=shuffled(partsOf())
  shuffled(cards).forEach((m,i)=>assign(a,m,parts[i]||''))
 }
 keepPosition()
 if(key==='labDrop')drawLab()
 else syncScopes()
}

// 新任务保存当时的底稿。每次换参考都从讨论稿开始，不把上轮改写后的细节带回来。
function sourcePrompt(x){
 return draftNow(x)
}
const forPortrait=x=>({...x,layout:'正面肖像',extensionFrom:undefined,extensionFace:undefined,sheetRefs:undefined,mode:'自动匹配'})
const collectOriginal=collectRequest
collectRequest=function(x,...args){
 if(!x.extensionFrom)normalizeScopes(x)
 const t=collectOriginal(x,...args)
 if(!visual(x)||x.type===0&&t.key!=='正面肖像'||t.extensionFrom||t.look)return t
 const edited=draftEdited(x)?[draftNow(x),x.notes?.trim()].filter(Boolean).join('\n'):'' // 手动改过，就按改过的画
 if(!t.refs.length){
  if(edited){t.text=edited;return t}
  if(x.drawSource&&(designDraft(x)||x.idea)&&drawBase(x)&&!x.buildOn&&!x.notes?.trim())t.text=drawBase(x)
  return t
 }
 const src=p.assets.find(o=>o.id===x.id)||x
 const selected=t.refs.map(r=>x.items.find(m=>m.id===r.id))
 if(!selected.some(m=>m&&!m.kin&&inUse(x,m))){if(edited)t.text=edited;return t}
 t.refPlan={base:sourcePrompt(src),style:src.artStyle||''}
 t.text=''
 return t
}
// 复用工作台的任务队列和确认。改词期间如果换了参考、用途或原稿，停止这次出图。
const matchesOriginal=visualRequestMatches
visualRequestMatches=function(x,t,pr=p){
 if(!matchesOriginal(x,t,pr))return false
 if(!t.refPlan||t.adjustment||t.styleTransfer||t.look||t.fromSceneDialog)return true
 if(t.refPlan.base!==sourcePrompt(x)||t.refPlan.style!==(x.artStyle||''))return false
 if(x.type!==0)return true
 const items=taskMedia(forPortrait(x))
 return t.like===x.faceLike&&items.length===t.refs.length&&items.every((m,i)=>{
  const r=t.refs[i]
  return m.id===r.id&&sameFile(m,r.file)&&JSON.stringify(m.roles)===JSON.stringify(r.roles)
 })
}
// 只比较实际写词的条件。生成的候选图、任务编号、时间、模型和自动补齐的穿搭都不是用户修改。
function promptSpec(x,t){
 const refs=t.refs.map(r=>{
  const m=x.items.find(o=>o.id===r.id)
  const file=m&&sameFile(m,r.file)?m.raw||m.file:r.file
  return [r.id,file,r.roles,r.layoutKey,r.version]
 })
 return JSON.stringify([t.name,t.category,t.key,t.layout,t.preset,t.frame||usualFrame(t.key),t.links,refs,
  t.refPlan?.base,t.refPlan?.style,t.like,t.visualBasis,t.sceneRoute,t.requirements||'',t.roomBrief||'',
  t.extensionFrom,t.clothingAtStart,t.shapeConfirmation,t.shapePreference,t.outfitNote||''])
}
async function promptContext(pr,x){
 // 任务已保存原稿和参考图。其余设定只记一个摘要，不再复制整份剧本。
 const data=JSON.stringify([pr.id,x.id,x.type,sourcePrompt(x),x.artStyle,x.personDesign?.brain||'',
  x.description,x.reason,x.fields,x.locked,x.profile,x.wardrobe,x.voice,x.shapePreference,scriptOf(pr)],
  (_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
 if(!globalThis.crypto?.subtle)return
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}
const ordinaryImage=t=>t&&Array.isArray(t.refs)&&!t.adjustment&&!t.styleTransfer&&!t.look&&!t.fromSceneDialog&&
 t.key!=='仅文字'&&(t.key!=='人物四宫格'||!!t.shapeConfirmation)
// 画幅确认后再决定复用。这里只取文字和对应穿搭，图片、模型、任务编号仍用本次的。
runImage.preparePrompt=async function(pr,x,j){
 const t=j.request
 if(!ordinaryImage(t))return
 if(t.refPlan&&t.refPlan.base!==sourcePrompt(x))throw Error('底稿已改动，请重新确认后生成')
 const context=await promptContext(pr,x)
 if(!busy(j))return
 if(context)j.promptContext=context
 if(t.text?.trim())return
 const prior=pr.work.find(o=>o!==j&&o.asset===x.id&&o.request?.key===t.key&&
  (o.state==='done'||o.state==='resolved'&&o.notStarted&&!o.result)&&
  ['generate','prompt'].includes(o.kind)&&o.request.text?.trim())
 if(!prior||prior.kind!=='generate'||!ordinaryImage(prior.request))return
 const old=prior.request
 if(t.buildOn&&t.buildOn!==prior.id&&t.buildOn!==old.buildOn)return
 if(promptSpec(x,t)!==promptSpec(x,old)||!visualRequestMatches(x,old,pr))return
 if(prior.promptContext){
  if(context!==prior.promptContext)return
 }else{
  // 升级前的任务只有当时保存的请求、底稿和资产设定可供比对。
  if(x.ideaKey&&x.ideaKey!==ideaKey(x))return
  if(x.type===0&&!old.refPlan&&!x.ideaKey&&!old.shapeConfirmation&&x.edited)return
 }
 t.text=old.text
 if(old.wardrobe)t.wardrobe=structuredClone(old.wardrobe)
 j.reusedPromptFrom=prior.id
}
const confirmOriginal=confirmDraw
confirmDraw=function(opts){
 const refs=opts.refs||[]
 if(refs.length&&[drawSay.firstRef,drawSay.face,drawSay.mix,drawSay.again,drawSay.addOn].includes(opts.lead)&&refs.every(r=>r.roles?.length&&!r.template&&!r.kin)){
  const scopes=refs.map((r,i)=>'图'+(i+1)+' · '+r.roles.join('、')).join('　')
  opts={...opts,before:[opts.before,scopes].filter(Boolean).join('　'),
   lead:p.work.some(j=>j.asset===a?.id&&j.kind==='generate'&&j.state==='done'&&j.request?.text?.trim())?
    '设定、参考图和画幅不变时，沿用上次的出图提示词。':
    sourcePrompt(a)?'先按下方范围看图改写提示词，再用新稿和原图生成。讨论原稿会保留。':'先按已有设定和勾选的特征整理提示词，再带上所选图片生成。'}
 }
 const x=a,t=opts.request
 const ordinary=x&&x.type<3&&x.name===opts.name&&!t?.adjustment&&!t?.look&&!t?.styleTransfer&&!t?.extensionFrom&&!t?.fromSceneDialog&&
  !/四宫格|换装|换服|调色/.test(opts.kind)&&opts.lead!==drawSay.resend
 if(!ordinary)return confirmOriginal(opts)
 const left=x.description?.trim()||'',right=designDraft(x)||x.idea?.trim()||''
 // 重试时，上次已经写好的出图文字直接拿来用，不再改写
 const own=!!t?.text?.trim()&&!(!t.refPlan&&!refs.length&&t.text===sourcePrompt(x))
 const canChoose=!own&&(!t||!!t.refPlan||!refs.length) // 用哪份文字在这一个窗里定好，后面不再弹第二次
 const showBoth=canChoose&&left&&right&&left!==right
 const base=own?t.text:sourcePrompt(x)
 if(!base&&!showBoth){
  if(canChoose&&x.drawSource==='description'&&!left&&right){toast('当前设定已清空，请补充设定或重新保存讨论稿');return Promise.resolve(null)}
  return confirmOriginal(opts)
 }
 let choice=x.drawSource==='description'?'description':'discussion'
 const unresolved=showBoth&&!x.drawSource
 const kinds=showBoth?['description','discussion']:[choice]
 const shown={},origin={},said={} // 打开时的文字、原稿、现在框里的文字
 for(const k of kinds){
  shown[k]=said[k]=own?t.text:showBoth?draftNow(x,k):base
  origin[k]=own?t.text:showBoth?drawBase(x,k):drawBase(x)
 }
 const title=k=>showBoth?(k==='description'?'描述':'提示词'):own&&t.refPlan?'上次写好的提示词，直接用':refs.length&&!own?'会按所选参考部位改写':'本次使用'
 const card=k=>'<div class="pickDraft'+(showBoth?'':' only')+'" data-draft="'+k+'">'+(showBoth?'<input type="radio" name="drawSource" value="'+k+'" aria-label="'+title(k)+'" '+(!unresolved&&choice===k?'checked':'')+'>':'')+
  '<div class="draftTop"><b>'+title(k)+'</b><small>可直接修改</small><button type="button" data-restore="'+k+'" hidden>恢复原稿</button></div>'+
  '<textarea aria-label="'+title(k)+'" spellcheck="false">'+esc(said[k])+'</textarea></div>'
 const preview={html:askRow(refs.length?'本次底稿':'出图文字',(showBoth?'<small>两份文字不一样，这次按哪份画？另一份会留着。</small>':'')+kinds.map(card).join('')),wire(d){
  if(unresolved)choice=''
  const pick=k=>{if(!showBoth)return;choice=k;for(const r of d.querySelectorAll('input[name="drawSource"]'))r.checked=r.value===k}
  for(const el of d.querySelectorAll('.pickDraft')){
   const k=el.dataset.draft,field=el.querySelector('textarea'),back=el.querySelector('[data-restore]'),hint=el.querySelector('small')
   const fit=()=>{field.style.height='0';field.style.height=Math.max(42,Math.min(132,field.scrollHeight))+'px'} // 框跟着字数长高，最多六行
   const mark=()=>{said[k]=field.value;if(field.isConnected&&d.open)fit();back.hidden=field.value.trim()===origin[k].trim();hint.hidden=!back.hidden}
   field.oninput=mark;field.onfocus=()=>pick(k);mark();requestAnimationFrame(fit)
   el.addEventListener('click',e=>{
    if(e.target.closest('[data-restore]')){field.value=origin[k];mark();field.focus()}
    else if(e.target!==field)pick(k)
   })
   const r=el.querySelector('input');if(r)r.onchange=()=>{if(r.checked)choice=k}
  }
  d.addEventListener('click',e=>{
   if(!e.target.closest('[data-yes]')||choice&&said[choice].trim())return
   e.stopImmediatePropagation()
   if(!choice){d.querySelector('input[name="drawSource"]')?.focus();return toast('先选一份文字')}
   d.querySelector('[data-draft="'+choice+'"] textarea').focus();toast('文字是空的，写一点再生成')
  },true)
 }}
 return confirmOriginal({...opts,preview}).then(c=>{
  if(!c)return c
  if(showBoth&&!choice){toast('尚未选择底稿，未提交生成');return null}
  if(a!==x||left!==(x.description?.trim()||'')||right!==(designDraft(x)||x.idea?.trim()||'')){
   if(showBoth||said[choice].trim()!==shown[choice].trim()){toast('设定已变化，请重新确认');return null}
   return c
  }
  const text=said[choice].trim(),changed=text!==shown[choice].trim()
  if(own){if(changed)t.text=text;return c}
  if(showBoth)x.drawSource=choice
  if(changed){
   const from=drawBase(x)
   if(text===from.trim())delete x.draftEdit
   else x.draftEdit={from,text}
   delete x.buildOn // 改过的底稿就是这次的全部，不再接着上一版写
  }
  if(!showBoth&&!changed)return c
  if(t?.refPlan)t.refPlan.base=sourcePrompt(x)
  else if(t)t.text=sourcePrompt(x)
  save()
  return c
 })
}
const writingOriginal=writingButton
writingButton=function(x){
 if(x.type===1||x.type===2){
  const j=latestWriting(x)
  if(!j)return ''
  const detail=visualRequestMatches(x,j.request)?'查看本次出图的完整提示词':'查看上次的出图提示词，当前设定已有变化'
  return btn('readWriting:'+j.id,ico('doc')+'出图提示词','soft tiny writingLink',detail)
 }
 if(x.type!==0)return writingOriginal(x)
 const j=p.work.find(o=>o.asset===x.id&&o.kind==='generate'&&o.request?.refPlan&&o.request.text?.trim()&&!o.request.adjustment&&!o.request.look)
 return j?btn('readWriting:'+j.id,ico('doc')+'出图提示词','soft tiny writingLink','查看上次按参考图改写的提示词'):''
}
async function generateSelected(x){
 if(x.auto||busy(lastWork(p,x.id)))return toast('这个资产还有任务在进行中')
 const t=collectRequest(x.type===0?forPortrait(x):x)
 if(!t.refs.length)return toast('请先选定参考图和要参考的部分')
 return submitImageRequest(p,x,t,false)
}
// 生成前后使用同一条底栏。设置只调整范围，只有主按钮才进入生图确认。
const stepOriginal=nextStep
nextStep=function(x){
 if(!visual(x)||x.profileDraft||x.wardrobeDraft)return stepOriginal(x)
 if(x.auto||busy(lastWork(p,x.id)))return ''
 if(!['全部','参考','候选'].includes(filter))return ''
 if(x.type===0&&portraitFinal(x)&&filter!=='参考')return ''
 const selected=scopeItems(x)
 if(!selected.length||!selected.some(m=>m.kind==='参考'&&!m.kin))return stepOriginal(x)
 const local=selected.filter(m=>picked(x,m)!==wholeRole)
 const summary=!local.length?'整体参考':local.length===selected.length?'局部参考':'整体与局部参考'
 const detail=selected.map((m,i)=>'图'+(i+1)+' · '+picked(x,m)).join('　')
 return '<div class="nextBar pd-reference-bar"><span title="'+esc(detail)+'">已选'+selected.length+'张参考图 · '+summary+'</span><div class="line">'+
  btn('faceLab',ico('sliders')+'设置参考','soft','设置每张图的参考范围')+
  btn('scopeGo',ico('spark')+'生成图片','solid','确认画幅和模型后生成图片')+'</div></div>'
}
// 未发出的任务另走手动重试。待取回、改图、四宫格保留原来的确认流程。
function savedRequestForRetry(x,key){
 if(!key||key==='人物四宫格'||x.auto||x.buildOn||busy(lastWork(p,x.id)))return
 const jobs=p.work.filter(j=>j.asset===x.id&&aimOf(x,j)===key)
 const failed=j=>broken(j)&&j.kind==='generate'&&j.notStarted&&!j.result&&j.request?.refPlan&&
  !j.request.adjustment&&!j.request.look&&!j.request.styleTransfer&&!j.request.fromSceneDialog&&
  !j.request.buildOn&&!j.request.roomBrief&&!j.request.extensionFrom
 const current=jobs[0]
 if(!failed(current))return
 // 上一轮重写中被手动叫停时，向前找紧邻且同一组输入的上一份成稿，不跨过成功记录。
 const saved=current.pauseRequested&&!current.request.text?.trim()?jobs[1]:current
 if(!failed(saved)||!saved.request.text?.trim())return
 const unchanged=t=>t.name===x.name&&t.key===key&&t.requirements===(x.notes||'')&&
  JSON.stringify(t.links)===JSON.stringify(x.links)&&
  (x.type!==0||t.clothingAtStart===(x.fields.服装||''))&&visualRequestMatches(x,t,p)
 if(!unchanged(current.request)||!unchanged(saved.request))return
 return saved
}
const runOriginal=run
run=async function(action,anchor){
 if(action==='googleVerify')return parent.zimuShell?.verifyGoogle?.()
 if(ready&&visual(a)){
  const [key,value]=action.split(':')
  if(key==='slotRetry'){
   const pr=p,x=a,saved=savedRequestForRetry(x,action.slice('slotRetry:'.length))
   if(saved){
    const unchanged=!saved.promptContext||saved.promptContext===await promptContext(pr,x)
    if(p!==pr||a!==x||busy(lastWork(pr,x.id)))return
    if(unchanged)return submitImageRequest(pr,x,{...structuredClone(saved.request),id:uid(),date:Date.now(),anyFrame:false},false)
   }
  }
  if(key==='role'||key==='refPick'){
   const m=a.items.find(o=>o.id===value&&!o.archived)
   if(m&&m.kind==='参考'){
    hidePop()
    if(key==='role')return pop(anchor,menuRows(m))
    assign(a,m,inUse(a,m)?'':wholeRole)
    keepPosition()
    if(viewer)drawViewer()
    else if($('#overlay .compare'))compareView()
    return
   }
  }
  if(key==='setrole')return switchRole(value,anchor)
  if(scopeLab()&&labOpen()&&['scopePart','scopeWhole','labMix','labDrop'].includes(key))return editScopes(key,value)
  if(key==='scopeGo')return generateSelected(a)
  if(key==='soloWhole')return openLab()
 }
 return runOriginal(action,anchor)
}
})()
// ZIMU-PERSON-panel end
})()
