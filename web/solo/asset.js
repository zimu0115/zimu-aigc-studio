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
 const t=talk(),pk=t.picks,x=bear(p.tab===0?[pk.年龄,pk.性别&&pk.性别+'性'].filter(Boolean).join('')||'新人物':'新'+ASKS[p.tab].what,wordsOf(t))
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
castInfo=()=>'';easyButtons=()=>!ready||!a||a.type>2||deskOn()||!a.talk?'':btn('ideas',ico('spark')+'换个'+ASKS[a.type].way,'soft tiny','回到刚才那几个方向，换一个再画')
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
  if(k==='ideas'){p.compose[p.tab]={...structuredClone(a.talk),asset:a.id,open:true};render();save();return}
  if(k==='soloWhole')return wholeRef()
  if(k==='asset'||k==='goto'){const id=action.slice(k.length+1),n=p.assets.find(x=>x.id===id)?.type??p.tab,t=talk(p,n);if(t.asset)p.compose[n]={way:'text',text:'',picks:{}};else t.open=false}
  const was=p;await old(action,anchor)
  if(p===was&&(k==='asset'||k==='goto')){const n=p.assets.length;tidy();if(p.assets.length!==n){library();save()}}
 }
}
{const old=window.command;window.command=(name,value)=>{old(name,value);if(ready&&name==='tab'){const n=p.assets.length;tidy();if(p.assets.length!==n){library();save()}}}}
Object.assign(window.zimu,{count:()=>{const list=ready?visibleAssets(p):[];return {all:list.length,done:list.filter(settled).length}}})
})()
