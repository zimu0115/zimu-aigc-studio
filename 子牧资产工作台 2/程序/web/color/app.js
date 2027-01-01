'use strict'
// 调色页：左边选图片，中间调颜色（参考图调色、现成颜色、光线氛围，最下面一个开始按钮），右边看效果。一张图是一个 asset，它的每一版是一个 version（第一版是原图）。
const $=s=>document.querySelector(s),LOOKS=[['film','暖调胶片'],['night','冷蓝夜色'],['teal','电影青橙'],['fresh','清新日光'],['faded','复古褪色'],['grey','高级灰']]
const FIT=1,FORCE=[['轻微',.3],['适中',.5],['明显',.8],['贴合',FIT]] // 贴合：照参考图调时，先给底图去色
const esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))
const id=()=>crypto.randomUUID(),call=(op,arg={})=>window.desk.postMessage({op,...arg})
let db,sys,view='slide',cut=0,batch=[],looksOpen=false,mood={group:'光线',all:false,tags:[],note:''},notes={},faults={},picked=[],duel=false,naming=null,toastTimer

// ---- 数据 ----
const project=()=>db.projects.find(p=>p.id===db.project),img=k=>db.images.find(i=>i.id===k)
const live=a=>a.versions.filter(v=>!v.removed)
const jobs=(a=null)=>(db.jobs||[]).filter(j=>!a||j.asset===a.id)
const usedRefs=()=>(project().refs||=[]).filter(img)      // 用过的参考图都记着，免得被当成要调的图
const refs=()=>project().noRef?[]:usedRefs().slice(0,1)                       // 调色只认最上面这一张
const SLOW={mood:'加氛围',ref:'照参考图调色',up:'高清超分'} // 要等的几种，同一张图一次只做一件
// 以前当参考图放上来的、早先自动带来的人物图，不算要调的图
const scenes=()=>db.assets.filter(a=>a.project===db.project&&live(a).length&&(a.own||!(a.versions.length===1&&(a.versions[0].label==='参考图'||usedRefs().includes(a.versions[0].image))))).sort((x,y)=>x.versions[0].time-y.versions[0].time)
const scene=()=>scenes().find(a=>a.id===db.current)||scenes().find(a=>!isPerson(a))||scenes()[0]||null
const shown=a=>live(a).find(v=>v.id===a.active)||live(a).at(-1)
const original=a=>a.versions[0],final=a=>live(a).find(v=>v.star)||null
const title=a=>a.relay?.name||a.name
const moodOn=()=>!!project().moodOn // 总开关，默认关，每个项目记住自己的
const force=()=>project().force??.8,fade=()=>project().fade??80,fadeName=n=>n?n+'%':'原色'
// 这一版是用什么颜色调出来的；放大、加氛围之后，仍算原来那个颜色
function colorOf(a,v){for(let i=0;v&&i<9;i++){const j=v.job;if(!j)return null;if(j.kind==='look')return {kind:'look',look:j.look,force:j.force??.8};if(j.ref)return {kind:'ref',ref:j.ref.id,force:j.force??null,fade:j.fade,mood:j.mood};v=a.versions.find(x=>x.id===j.parent)}return null}
const same=(x,y)=>!!x&&!!y&&x.kind===y.kind&&(x.look||x.ref)===(y.look||y.ref)
const pure=v=>v.job&&(v.job.kind==='look'||v.job.kind==='ref')
const nameOf=v=>v===undefined?'':v.hd?(v.label==='原图'?'高清':v.label)+' ×'+v.hd:v.job?.kind==='up'?v.label.replace(/^(\d)×高清$/,'高清 ×$1').replace(/高清 (\d) 倍/,'高清 ×$1'):v.label
// 定稿后自动在后台放大到 ×2，做好直接顶替，定稿不变；放大前的那张记在 before 里，由成果文件夹收进「超分前原图」
// 资产页带来的原图可能已经放大过；用现成颜色调出来的，尺寸跟着原图，也算放大过
const hdOf=(a,v)=>{if(!v)return 0;if(v.hd)return v.hd;const j=v.job,o=original(a);if(j?.kind==='up')return j.scale;if(v===o)return a.relay?.up||0;return j?.kind==='look'&&img(v.image).w>=img(o.image).w?hdOf(a,o):0}
const restCut=()=>{cut=0}
// 平时跟原图比。想让任意两张互相比：按住 ⌘ 点第二张，再点「下载」左边的「对比」
const base=a=>shown(a)===original(a)?null:original(a)
const find=k=>{for(const a of scenes()){const v=live(a).find(v=>v.id===k);if(v)return {a,v}}return null}
const pair=()=>duel&&picked.length===2?picked.map(find):null
const ratio=v=>img(v.image).w/img(v.image).h
// 选中只有蓝框一种样子。按住 ⌘ 或 Shift 再点别的图就是多选；picked 要么空，要么两张以上。正好两张时能对比
function pick(k){
 const now=shown(scene()).id
 if(picked.includes(k)){
  picked=picked.filter(x=>x!==k);duel=false
  if(k===now||picked.length<2){const {a,v}=find(picked.at(-1));db.current=a.id;a.active=v.id;save()}
  if(picked.length<2){picked=[];restCut()}
 }else if(duel){picked=[picked[0],k];say('一次对比两张，已换成刚点的这张')}
 else if(picked.length)picked.push(k)
 else if(k!==now)picked=[now,k]
 draw()
}
const HINT='按住 ⌘ 再点别的图可以多选，选两张能对比'
// 两版名字一样时（比如都照参考图调），带上浓淡和序号才分得清
const fullName=(a,v)=>{const n=x=>{const f=pure(x)&&FORCE.find(y=>y[1]===colorOf(a,x).force);return nameOf(x)+(f?' · '+f[0]:'')},twins=live(a).filter(x=>n(x)===n(v));return n(v)+(twins.length>1?'（'+(twins.indexOf(v)+1)+'）':'')}
const fileName=x=>title(x.a)+'_'+fullName(x.a,x.v).replaceAll(' · ','_')
function include(i){const old=db.images.find(x=>x.path===i.path&&x.size===i.size&&x.mtime===i.mtime);if(old)return old.id;db.images.push(i);return i.id}
const save=()=>{window.zimuUndo?.save();return call('save',{db})}
const error=e=>say(e?.message||String(e))
function say(text,undo){clearTimeout(toastTimer);const t=$('#toast');t.textContent=text;t.style.pointerEvents=undo?'auto':'';if(undo){const b=document.createElement('button');b.textContent='撤销';b.onclick=()=>{undo();t.classList.remove('show')};t.append(b)}t.classList.add('show');toastTimer=setTimeout(()=>t.classList.remove('show'),undo?6500:3600)}
const toast=say
addEventListener('unhandledrejection',e=>error(e.reason))

// ---- 做图 ----
async function make(a,part,follow=true){
 const parent=part.parent||original(a),j={id:id(),asset:a.id,project:a.project,projectName:project().name,source:img(parent.image),...part,parent:parent.id}
 ;(db.jobs||=[]).push(j);delete faults[a.id];draw();if(SLOW[j.kind])try{await save()}catch(e){db.jobs=jobs().filter(x=>x!==j);draw();throw e} // 慢的要先记下来，关掉再开还能接着收
 return collect(j,call('run',{job:j}),follow)
}
async function collect(j,work,follow=true){
 const a=db.assets.find(x=>x.id===j.asset)
 try{
  const r=await work;if(r.error)throw Error(r.error);if(!a)return
  if(j.kind==='up'){ // 放大好了直接换上。这中间图被换掉、删掉，或取消了定稿，就不动它
   const p=live(a).find(x=>x.id===j.parent);if(!p||j.source.id!==(p.before||p.image)||j.auto&&!p.star)return
   p.before||=p.image;p.hdFrom||=j.from||1;p.image=include(r.image);p.hd=j.total||j.scale;delete p.wantHd;if(!j.auto)say(title(a)+'　已超分到 ×'+p.hd)
   parent.zimuShell?.refresh?.();return p
  }
  const c=j.kind==='look',v={id:id(),image:include(r.image),time:Date.now(),label:j.label,job:j,star:false}
  if(c)for(const o of live(a))if(pure(o)&&!o.star&&same(colorOf(a,o),colorOf(a,v)))o.removed=true // 同一个颜色只留最新的浓淡
  a.versions.push(v)
  if(follow&&(c||a.active===(j.from||j.parent))){a.active=v.id;if(!c)say(title(a)+'　'+nameOf(v)+' 做好了')}
  else if(!follow)a.active=v.id
  return v
 }catch(e){if(j.auto){const p=a?.versions.find(x=>x.id===j.parent);if(p?.wantHd&&/显卡用不了/.test(e.message))delete p.wantHd;else if(p?.wantHd&&(p.wantHd=+p.wantHd+1)>3){delete p.wantHd;say(title(a)+'　没有超分成功，照常使用现在这张')}}else faults[j.asset]=e.message||String(e)}
 finally{db.jobs=jobs().filter(x=>x!==j);delete notes[j.id];draw();save().catch(error)}
}
const labelOf=c=>c.kind==='look'?LOOKS.find(l=>l[0]===c.look)[1]:'参考调色'
// 每次都从原图调，不会越调越脏；做过的直接翻出来
function paint(a,c,follow=true){
 if(c.kind==='ref')return make(a,{kind:'ref',force:c.force,fade:c.force===FIT?c.fade??fade():0,mood:c.mood||null,label:labelOf(c)+(c.mood?' · '+(c.mood.tags[0]||'氛围'):''),ref:img(c.ref),from:a.active},follow) // 参考图由 AI 来调，每次都是新的一版
 const old=a.versions.find(v=>pure(v)&&same(colorOf(a,v),c)&&colorOf(a,v).force===c.force)
 if(old){old.removed=false;for(const o of live(a))if(o!==old&&pure(o)&&!o.star&&same(colorOf(a,o),c))o.removed=true;a.active=old.id;draw();save();return old}
 return make(a,{kind:c.kind,force:c.force,label:labelOf(c),look:c.look},follow)
}
const working=a=>jobs(a).some(j=>SLOW[j.kind]&&j.kind!=='up') // 放大在后台做，不挡着调色

// ---- 放图片进来 ----
async function read(request){
 if(!request)return []
 let r=await call('readImport',{token:request.token,recursive:false})
 if(!r.images.length&&request.folders.length)r=await call('readImport',{token:request.token,recursive:true})
 if(!r.images.length)throw Error('没有找到能用的图片，支持 JPG、PNG、WebP')
 return r.images
}
function add(images){
 let last
 for(const i of images){
  const key=include(i),old=db.assets.find(a=>a.project===db.project&&[original(a).image,original(a).before].includes(key))
  if(old){original(old).removed=false;if(!old.relay)old.own=true;last=old;continue}
  const v={id:id(),image:key,label:'原图',time:Date.now()+db.assets.length,star:false}
  last={id:id(),project:db.project,name:i.name.replace(/\.[^.]+$/,''),versions:[v],active:v.id,own:true};db.assets.push(last)
 }
 if(last)db.current=last.id
 draw();save();say('已添加 '+images.length+' 张，放一张参考图试试')
}
function useRef(i){
 const a=scene(),key=include(i);if(!a)throw Error('先上传要调色的图片')
 if([original(a).image,original(a).before].includes(key))throw Error('参考图和要调的图是同一张，换一张别的')
 project().refs=[key,...usedRefs().filter(k=>k!==key)];project().noRef=false;draw();save();say(working(a)?'参考图放好了。这张图还在处理，做完再点「开始调色」':'参考图放好了，点最下面的「开始调色」才会开始') // 只放好，不自动开始，免得白用额度
}
// 点了按钮才开始调，不用等它做完
// 有参考图：从原图照着调；光线氛围开着就一起加上，关着就只调色。没有参考图：只在当前这一版上加氛围。
function moodNow(){
 if(!moodOn()||!mood.tags.length&&!mood.note.trim())return null
 const groups=Object.entries(TAGS).map(([g,all])=>[g,all.filter(t=>mood.tags.includes(t))]).filter(x=>x[1].length)
 return {tags:[...mood.tags],text:[groups.length&&'氛围强度适中。请结合画面一次完成以下效果。\n'+groups.map(([g,t])=>'【'+g+'】'+t.join('、')).join('\n')+(mood.tags.some(isCam)?'\n摄像机镜头只换成像质感和色调倾向。图1里没有的窗影、百叶窗光条、光斑、烟雾、灯具一律不加，纯色背景仍是干净的纯色背景；图1里原有的污渍、划痕、皮肤和墙面纹理都保留，不磨平。':''),mood.note.trim()&&'补充要求\n'+mood.note.trim()].filter(Boolean).join('\n\n')}
}
function start(){
 const a=scene(),key=refs()[0],m=moodNow();if(!a)return
 if(working(a))return say('这张图还在处理，做完再点')
 if(key){paint(a,{kind:'ref',ref:key,force:force(),mood:m});return say('AI 正在照参考图调色'+(m?'，氛围一起加上':'')+'，要 1 到 2 分钟，可以先去看别的图')}
 if(!m)return say('先放一张参考图，或者打开「光线氛围」点几个词')
 const v=shown(a),prompt=['图1是唯一底图。保留原有画幅、构图、人物和物体，输出一张完整图片。','仅加氛围，以底图本来的色调为基础。',m.text].join('\n\n')
 make(a,{kind:'mood',label:v===original(a)?m.tags[0]||'氛围':nameOf(v).includes(m.tags[0]||'氛围')?nameOf(v):nameOf(v)+' · '+(m.tags[0]||'氛围'),settings:{atmo:true,tags:m.tags},prompt,parent:v}).catch(error);say('开始加氛围，约 1 分钟，可以先去看别的图')
}
// ---- 网上找参考图：写想要的颜色 → AI 想片子、去 film-grab.com 取截图、挑出几张 → 用户选一张。选好只是放上去，点「开始调色」才调 ----
const hunts={};let huntPick='',huntNew=false,huntFilms=[]                                        // 正在找的：项目 → 进度
const huntOf=()=>project().hunt||{list:[]},huntList=()=>huntOf().list.filter(x=>img(x.image))
function huntButton(off){
 const now=hunts[db.project],n=huntList().length
 return `<button type="button" class="soft wideButton" data-act="hunt" ${off}>${now!==undefined?'<i class="spin"></i><span class="truncate">'+esc(now||'正在找图')+'</span>':ico('search')+(n?'网上找到的 '+n+' 张':'网上找参考图')}</button>`
}
function drawHunt(){
 const d=$('#hunt');if(!d.open)return
 const h=huntOf(),list=huntList(),now=hunts[db.project],busy=now!==undefined,form=!list.length||huntNew,a=scene(),typed=$('#huntWish')?.value??h.say??(h.films?'':h.wish)??'',top=d.querySelector('.huntGrid')?.scrollTop||0
 if(!list.some(x=>x.image===huntPick))huntPick=list[0]?.image||''
 const key=[db.project,form,busy,list.map(x=>x.image)].join();if(d.key===key&&d.firstChild){ // 只是进度或选中变了，不重画
  const n=d.querySelector('.huntNote span');if(n)n.textContent=now||'正在找图';for(const b of d.querySelectorAll('[data-hunt]'))b.setAttribute('aria-checked',b.dataset.hunt===huntPick);return}
 d.key=key
 d.innerHTML=`<div class="row"><h2>网上找参考图</h2><button type="button" class="icon soft" data-act="huntShut" aria-label="关闭">${ico('close')}</button></div>
 ${form&&!busy?`<span class="zLabel">选一种电影风格</span><div class="filmTags">${FILMS.map(([n,c,say],i)=>`<button type="button" data-film="${n}" aria-pressed="${huntFilms.includes(n)}" title="${esc(say)}"><img alt="" src="films/${String(i).padStart(2,'0')}.jpg"><span class="strip">${c.split(' ').map(x=>`<i style="background:${x}"></i>`).join('')}</span><b>${n}</b></button>`).join('')}</div><label class="zLabel" for="huntWish">没有想要的，或者还想补充（选填）</label><textarea id="huntWish" rows="2" maxlength="1000" placeholder="例如：店里透出暖黄的灯，暗部要浓一点">${esc(typed)}</textarea><p class="sub">最多选两种，会合在一起找。AI 会先想出颜色接近的电影，到电影截图网站 film-grab.com 找画面，再挑出最合适的几张给你选${a?'。会参考「'+esc(title(a))+'」的光线条件':''}。用 2 次文字额度，要一两分钟。</p>`:''}
 ${busy?`<div class="huntNote" role="status"><i class="spin"></i><span>${esc(now||'正在找图')}</span></div>`:''}
 ${list.length&&!(form&&!busy)?`${h.look&&!busy?`<p class="sub look">${esc(h.look)}</p>`:''}<div class="scroll huntGrid" role="radiogroup" aria-label="选一张当参考图">${list.map((x,i)=>`<button type="button" role="radio" data-hunt="${x.image}" aria-checked="${x.image===huntPick}" title="${esc(x.why)}"><span class="shot"><img alt="" src="img/full/${x.image}">${i?'':'<em>最推荐</em>'}</span><b class="truncate">${esc(x.film)}${x.year?'　'+x.year:''}</b><small>${esc(x.why)}</small></button>`).join('')}</div>`:''}
 <div class="bottomrow">${form&&!busy?`${list.length?'<button type="button" class="soft" data-act="huntBack">返回</button>':'<button type="button" class="soft" data-act="huntShut">取消</button>'}<button type="button" class="solid" data-act="huntGo" ${huntFilms.length||typed.trim()?'':'disabled'}>${ico('search')}开始找图</button>`
 :busy?'<span class="sub grow">可以关掉这个窗口去做别的，找好会告诉你</span>'+(list.length?'<button type="button" class="soft" data-act="huntUse">用作参考图</button>':'')
 :`<button type="button" class="soft" data-act="huntMore">${ico('search')}再找一批</button><button type="button" class="solid" data-act="huntUse">用作参考图</button>`}</div>`
 const g=d.querySelector('.huntGrid');if(g)g.scrollTop=top
}
const huntReady=()=>{const b=$('#hunt [data-act=huntGo]');if(b)b.disabled=!huntFilms.length&&!$('#huntWish').value.trim()}
function openHunt(){const d=$('#hunt');huntNew=false;huntFilms=[...(huntOf().films||[])];d.key='';d.innerHTML='';if(!d.open)d.showModal();drawHunt();const p=project();if(p.hunting&&hunts[p.id]===undefined)hunt(p.hunting)} // 上次没找完就退出了：接着找，不多花额度
async function hunt(o){
 const p=project();if(hunts[p.id]!==undefined)return
 p.hunting=o;p.hunt={...huntOf(),wish:o.wish,films:o.films,say:o.say};hunts[p.id]='';huntNew=false;save();draw();drawHunt()
 try{
  const r=await window.desk.call('color','grab',{...o,project:p.id,projectName:p.name},t=>{hunts[p.id]=t;if(db.project===p.id){drawColors(scene());drawHunt()}})
  const list=r.list.map(({image,...x})=>({...x,image:include(image)})),old=(p.hunt.list||[]).filter(x=>!list.some(y=>y.image===x.image))
  p.hunt={wish:o.wish,films:o.films,say:o.say,look:r.look,seen:[...new Set([...(p.hunt.seen||[]),...r.films])].slice(-60),list:[...list,...old].slice(0,32)};huntPick=list[0].image
  if(!(db.project===p.id&&$('#hunt').open))say('参考图找好了，点「网上找到的 '+p.hunt.list.length+' 张」来选')
 }catch(e){if(db.project===p.id&&$('#hunt').open&&!p.hunt.list?.length)huntNew=true;error(e)}
 finally{delete p.hunting;delete hunts[p.id];save();if(db.project===p.id){draw();drawHunt()}}
}
const pickImages=async()=>{const q=await call("pick",{multiple:true});if(q)add(await read(q))}
const pickRef=async()=>{const q=await call("pick",{multiple:false});if(q)await useRef((await read(q))[0])}
const overRef=e=>!!e.target.closest?.('#refs')&&!!scene()
addEventListener('dragover',e=>{e.preventDefault();const r=overRef(e);$('#refs')?.classList.toggle('over',r);$('#drop').textContent='松开，添加到要调的图片';$('#drop').classList.toggle('show',!r)})
const calm=()=>{$('#refs')?.classList.remove('over');$('#drop').classList.remove('show')}
addEventListener('dragleave',e=>{if(!e.relatedTarget)calm()})
addEventListener('drop',async e=>{
 e.preventDefault();const r=overRef(e);calm()
 const list=await read(await call('drop',{raw:await window.desk.files(e.dataTransfer)}))
 r?await useRef(list[0]):add(list)
})
// 粘贴：剪贴板里的图直接放到最上面当参考图，并照着它调。还没有要调的图时，先当成要调的图。
let pasting=0
window.pasteRef=async()=>{
 if(!db||Date.now()-pasting<700)return;pasting=Date.now() // 按一次键可能来两个事件，只算一次
 const list=await call('imagePaste',{project:db.project});if(!scene())return add(list)
 picked=[];duel=false;cut=0;await useRef(list[0])
}
// 复制：正在看的这张（或刚点选的那张）放进剪贴板
let copying=0
window.copyShown=async()=>{
 if(!scene()||Date.now()-copying<700)return;copying=Date.now()
 const x=picked.length?find(picked.at(-1)):{a:scene(),v:shown(scene())}
 await window.rightMenu.picture('/color/img/full/'+x.v.image,'copy');say('已复制「'+title(x.a)+' · '+nameOf(x.v)+'」，可以直接粘贴')
}
const wordsPicked=()=>!!String(getSelection()).trim()
addEventListener('copy',e=>{if(typing(e)||wordsPicked()||!db)return;e.preventDefault();window.copyShown().catch(error)})
addEventListener('keydown',e=>{if(e.code==='KeyC'&&(e.metaKey||e.ctrlKey)&&!e.shiftKey&&!e.altKey&&!typing(e)&&!wordsPicked()&&db){e.preventDefault();if(!e.repeat)window.copyShown().catch(error)}})
const typing=e=>!!e.target.matches?.('input,textarea')
addEventListener('paste',e=>{const d=e.clipboardData;if(typing(e)&&(!d?.files.length||d.getData('text/plain')))return;e.preventDefault();window.pasteRef().catch(error)})
addEventListener('keydown',e=>{if(e.code==='KeyV'&&(e.metaKey||e.ctrlKey)&&!e.shiftKey&&!e.altKey&&!typing(e)){e.preventDefault();if(!e.repeat)window.pasteRef().catch(error)}})

// ---- 定稿 ----
const waitingScenes=()=>scenes().filter(a=>a.relay?.type===1&&!final(a))
function settle(a,v){for(const o of a.versions)o.star=false;v.star=true;a.active=v.id;if(sys.up&&!hdOf(a,v))v.wantHd=1}
// ---- 外面拖进来的图，定稿后归到哪一类资产。点一下就归好；归好以后和资产页定稿的图一样，资产页显示调好色的这张 ----
const loose=a=>!a.relay&&!a.other,SORTS=[[0,'person','人物'],[1,'scene','场景'],[2,'box','道具']] // other：选过「其他」，只留在调色页
let sorting=null,sortHad=[],sortAt=0
async function askSort(a){
 const d=$('#sort'),v=final(a);if(!v)return
 const had=(await parent.zimuShell?.assets?.().catch(()=>null)||[]).filter(x=>x.id!==a.relay?.assetId);if(final(a)!==v||d.open)return // 等名单的时候改了主意
 const kinds=SORTS.filter(([n])=>had.some(x=>x.type===n));sorting=a.id;sortHad=had;sortAt=kinds.some(k=>k[0]===a.relay?.type)?a.relay.type:kinds[0]?.[0]
 const card=(k,art,t,s)=>`<button type="button" data-sort="${k}" ${a.relay?.type===k||k==='other'&&a.other?'aria-current="true"':''}>${artIcon(art)}<b>${t}</b><small>${s}</small></button>`
 d.innerHTML=`<div class="sortPic"><img class="haze" alt="" src="img/thumb/${v.image}"><div><img alt="${esc(title(a))}" src="img/full/${v.image}"></div><label title="点一下可以改名">${ico('pen')}<input id="sortName" aria-label="名字" maxlength="40" value="${esc(title(a))}" spellcheck="false"></label></div>
 <div class="sortSide"><header><div><h2>归到哪一类？</h2><p>点一下就新建好，随时能换</p></div><button type="button" class="icon soft" data-act="sortShut" aria-label="先不归类" title="先不归类">${ico('close')}</button></header>
 <div class="sorts">${card(0,'person','人物','新建一个人物')}${card(1,'scene','场景','新建一个场景')}${card(2,'box','道具','新建一个道具')}${card('other','library','其他','只留在调色页')}</div>
 ${had.length?`<section class="sortOld"><div class="sortBar"><h3>已经有这个了？点它，图就放到它名下</h3>${kinds.length>1?`<div class="zSeg" role="radiogroup" aria-label="看哪一类">${kinds.map(([n,,t])=>`<button type="button" role="radio" data-shelf="${n}">${t}</button>`).join('')}</div>`:''}</div><div class="shelf"></div></section>`:''}</div>`
 drawShelf();d.showModal();d.tabIndex=-1;d.focus({preventScroll:true})
}
function drawShelf(){
 const s=$('#sort .shelf');if(!s)return
 for(const b of $('#sort').querySelectorAll('[data-shelf]'))b.setAttribute('aria-checked',+b.dataset.shelf===sortAt)
 s.innerHTML=sortHad.filter(x=>x.type===sortAt).map(x=>`<button type="button" data-into="${esc(x.id)}" title="放进「${esc(x.name)}」${x.done?'，和原来的定稿并列':'，当它的定稿'}"><span class="${x.pic?'':'bare'}">${x.pic?`<img alt="" src="${esc(x.pic)}">`:artIcon(SORTS[x.type][1])}${x.done?'<i>已有定稿</i>':''}</span><b class="truncate">${esc(x.name)}</b></button>`).join('');s.scrollTop=0
 const most=Math.max(...SORTS.map(([n])=>sortHad.filter(x=>x.type===n).length));s.classList.toggle('two',most>5);s.classList.toggle('long',sortHad.filter(x=>x.type===sortAt).length>10)
}
async function sortInto(to,into){
 const a=db.assets.find(x=>x.id===sorting),v=a&&final(a),name=$('#sortName')?.value.trim()||a&&title(a),old=a?.relay;$('#sort').close();if(!v)return
 if(old&&old.type===to&&!into)return say('本来就在「'+SORTS[to][2]+'」里')
 if(old)await parent.zimuShell.disown(old) // 换归类：先从原来那一类拿出来
 delete a.relay;delete a.other;a.name=name
 if(to==='other'){a.other=true;draw();await save();parent.zimuShell?.refresh?.();return say('已放进「其他」，只留在调色页')}
 const o=original(a),i=img(o.before||o.image),got=await parent.zimuShell.adopt({image:i.id,name,type:to,into,tall:i.w/i.h<.65})
 a.relay=got;a.own=true;draw();await save();parent.zimuShell?.refresh?.()
 say('已归到「'+SORTS[got.type][2]+'」· '+got.name,()=>unsort(a).catch(error))
}
async function unsort(a){if(!a.relay)return;await parent.zimuShell.disown(a.relay);delete a.relay;draw();await save();parent.zimuShell?.refresh?.()}
const sortRow=a=>(a.own||loose(a))&&!!final(a)&&{text:a.relay||a.other?'换个归类':'归到资产',run:()=>askSort(a)}
function choosePick(a=scene(),v=shown(a)){
 const was=v.star;if(was){v.star=false;delete v.wantHd}else settle(a,v)
 draw();save().then(()=>parent.zimuShell?.refresh?.());const left=waitingScenes().length
 say(was?'已取消定稿，视频暂时不会用这张':'已定稿，视频会用这一版'+(left?'。还有 '+left+' 张没定稿':''))
 if(!was&&loose(a))askSort(a).catch(error)
}
function finalAll(){const list=waitingScenes();for(const a of list)settle(a,shown(a));draw();save().then(()=>parent.zimuShell?.refresh?.());say(list.length+' 张都已定稿，可以去写提示词了')}
function remove(a,v){
 const whole=v===original(a),kept=a.active,star=v.star,gone=whole?live(a):[v]
 for(const o of gone)o.removed=true
 v.star=false;if(!whole)a.active=(live(a).at(-1)).id;restCut()
 draw();save();parent.zimuShell?.refresh?.()
 say(whole?'已删除「'+title(a)+'」':'已删除这一版',()=>{for(const o of gone)o.removed=false;v.star=star;a.active=kept;db.current=a.id;draw();save();parent.zimuShell?.refresh?.()})
}
// 永远从放大前的那张放大，不会越放越糊。from：那张本身已经是几倍（资产页放大过的是 2）
const enlarge=(a,v,n,auto)=>{const from=v.before?v.hdFrom||1:hdOf(a,v)||1;return make(a,{kind:'up',scale:n/from,total:n,from,auto,source:img(v.before||v.image),model:'high-fidelity-4x',label:'高清 ×'+n,parent:v},false).then(()=>{})}
function upscale(n,a=scene(),v=shown(a)){
 const from=v.before?v.hdFrom||1:hdOf(a,v)||1
 if(hdOf(a,v)===n)return say('现在就是 '+n+' 倍')
 if(n===from&&v.before)return undoHD(a,v)
 if(n<from)return say('资产页已经放大到 '+from+' 倍了')
 if(jobs(a).some(j=>j.kind==='up'))throw Error('这张图正在超分，稍等再试')
 say('正在本机放大到 '+n+' 倍，不花额度。做好自动换上');enlarge(a,v,n)
}
// 定稿的一张一张排队放大；够 3000 像素的不放，再放会超过视频平台单边 6000 的上限。关掉再打开也会接着做
function hdNext(){
 if(!db||!sys.up||(db.jobs||[]).some(j=>j.kind==='up'))return
 for(const a of scenes()){
  const v=final(a);if(!v?.wantHd)continue
  if(hdOf(a,v)||Math.max(img(v.image).w,img(v.image).h)>=3000){delete v.wantHd;save();continue}
  return enlarge(a,v,2,true).catch(error) // 做好了下一轮会收掉标记；被打断的下一轮接着做，三次都不成才放弃
 }
}
setInterval(hdNext,1500)
function undoHD(a,p){if(!p.before)return;p.image=p.before;delete p.before;delete p.hd;delete p.hdFrom;a.active=p.id;draw();save().then(()=>parent.zimuShell?.refresh?.());say('已换回超分前的图')}
// 下载：一张直接存，多张先弹窗确认
const exportOne=x=>call('export',{img:img(x.v.image),name:fileName(x)}).then(()=>say('已存到「下载」文件夹'))
function askBatch(list){
 batch=list;const d=$('#batch'),n=list.length,folder=project().name+' 调色'
 d.innerHTML=`<div class="row"><h2 class="truncate">批量下载 ${n} 张图片</h2><button type="button" class="icon soft" data-act="shut" aria-label="关闭">${ico('close')}</button></div><p class="sub">所选的图片会一起放进「下载」里的「${esc(folder)}」文件夹。</p><div class="scroll batchGrid">${list.map(x=>`<figure><img alt="" src="img/thumb/${x.v.image}"><figcaption class="truncate">${esc(title(x.a)+' · '+fullName(x.a,x.v))}</figcaption></figure>`).join('')}</div><div class="bottomrow"><button type="button" class="soft" data-act="shut">取消</button><button type="button" class="solid" data-act="batch">${ico('import')}下载 ${n} 张</button></div>`
 d.showModal()
}

// ---- 画面 ----
// 只改变了的地方：没变的小图留在原处，不拆掉重建，就不会闪。换图时等新图读好再换上去
const keyOf=n=>n.nodeType===1?n.nodeName+'|'+(n.id||n.dataset.fold||n.dataset.scene||n.dataset.version||n.dataset.look||n.dataset.tag||n.dataset.act||''):n.nodeName
const ready=(...urls)=>Promise.race([Promise.all(urls.map(u=>{const i=new Image();i.src=u;return i.decode().catch(()=>{}).then(()=>i)})),new Promise(ok=>setTimeout(ok,8000))])
function swapIn(o,i,u){if(!i){o.src=u;o.next='';return}for(const x of o.attributes)if(x.name!=='src'&&x.name!=='loading')i.setAttribute(x.name,x.value);i.decoding='sync';o.replaceWith(i)}
function patch(el,html){const t=document.createElement('template');t.innerHTML=html;merge(el,t.content)}
function merge(old,want){
 const rest=[...old.childNodes];let at=old.firstChild
 for(const n of [...want.childNodes]){
  const i=rest.findIndex(o=>keyOf(o)===keyOf(n)),o=i<0?null:rest.splice(i,1)[0]
  if(!o){old.insertBefore(n,at);continue}
  if(o===at)at=o.nextSibling;else old.insertBefore(o,at)
  if(o.nodeType!==1){if(o.data!==n.data)o.data=n.data;continue}
  for(const x of [...o.attributes])if(!n.hasAttribute(x.name))o.removeAttribute(x.name)
  for(const x of [...n.attributes]){
   if(o.getAttribute(x.name)===x.value)continue
   if(x.name==='src'&&o.nodeName==='IMG'){if(o.next!==x.value){const u=o.next=x.value;ready(u).then(g=>{if(o.next===u&&o.isConnected)swapIn(o,g?.[0],u)})}}
   else o.setAttribute(x.name,x.value)
  }
  if(o.nodeName==='IMG'&&n.getAttribute('src')===o.getAttribute('src'))o.next=''
  if(o.nodeName==='TEXTAREA'){if(o!==document.activeElement&&o.value!==n.value)o.value=n.value;continue}
  if(o.type==='checkbox'){o.checked=n.checked;continue}
  if(o.nodeName==='INPUT'){if(o!==document.activeElement&&o.value!==n.value)o.value=n.value;continue}
  merge(o,n)
 }
 for(const o of rest)o.remove()
}
function draw(){
 if(!db)return
 const a=scene();if(a)db.current=a.id
 picked=picked.filter(find);if(picked.length<2||!duel&&!picked.includes(shown(a).id)){picked=[];duel=false}
 const now=a?a.id+shown(a).id:'';if(now!==lastShown){lastShown=now;if(!duel)restCut()} // 换了一张图，对比线回到该在的位置
 const root=document.documentElement;root.classList.add('swift') // 更新时按钮直接变色，不走渐变
 drawScenes(a);drawColors(a);drawHeading(a);drawStage(a);magnify()
 void root.offsetWidth;for(const n of document.querySelectorAll('button'))getComputedStyle(n).backgroundColor;root.classList.remove('swift')
}
const state=a=>jobs(a).some(j=>j.kind!=='up')?['处理中','work']:jobs(a).length?['正在超分','work']:faults[a.id]?['没做成','warn']:final(a)?['已定稿','done']:isPerson(a)?['','']:['待定稿','']
// ---- 左边：按一场一场戏分组 ----
let outline=null,query='',lastNow=null,folded={},foldOwner=null
const isPerson=a=>a.relay?.type===0&&!a.own // 自己上传的，归了类也留在「自己上传的」里
const shotKey=n=>String(n).replace(/^镜头?\s*/,'').replace(/^0+(?=\d)/,'').toUpperCase()
const linksOf=a=>((outline?.project===db.project&&outline.links[a.relay?.assetId])||a.relay?.links||[]).map(shotKey)
// 连着的镜号缩写成「镜01–04」
function shotText(list){
 const out=[];for(const n of list){const last=out.at(-1);if(last&&/^\d+$/.test(n)&&+n===+last[1]+1)last[1]=n;else out.push([n,n])}
 const two=n=>/^\d$/.test(n)?'0'+n:n;return out.length?'镜'+out.map(([a,b])=>a===b?two(a):two(a)+(+b===+a+1?'、':'–')+two(b)).join('、'):''
}
// 每一场列出用到的场景。同一张图用在好几场时，大图只放在第一场，后面几场留一行，点了是同一张
function groupsOf(list){
 const rows=outline?.project===db.project?outline.rows:[],out=[],seen=new Map(),people=list.filter(isPerson),mine=list.filter(a=>!a.relay||a.own),rest=list.filter(a=>a.relay&&!a.own&&!isPerson(a)),left=rest.filter(a=>a.relay.type===2)
 for(const g of rows){
  const shots=g.shots.map(shotKey),items=rest.map(a=>({a,at:linksOf(a).filter(n=>shots.includes(n))})).filter(x=>x.at.length).sort((x,y)=>shots.indexOf(x.at[0])-shots.indexOf(y.at[0]))
  for(const x of items){x.first=seen.get(x.a);if(!x.first)seen.set(x.a,g.name)}
  if(items.length)out.push({key:'场:'+g.key,name:g.name,shots,items})
 }
 const plain=(key,name,l)=>{if(l.length)out.push({key,name,shots:[],items:l.map(a=>({a,at:linksOf(a)}))})}
 plain('其他',rows.length?'没对应到镜头的场景':'场景',rest.filter(a=>!seen.has(a)&&!left.includes(a)));plain('道具','道具',left.filter(a=>!seen.has(a)));plain('上传','自己上传的',mine);plain('人物','人物',people)
 return out
}
// 刚打开时：人物收着，全部定稿的那几场也收着；超过四组就只打开正在调的那一场，其余当目录看。自己点过的，按自己点的来
let many=false
const doneIn=g=>g.items.filter(x=>final(x.a)).length
function isFolded(g){return project().folds?.[g.key]??(folded[g.key]??=g.key==='人物'||many||doneIn(g)===g.items.length)}
function setFold(key,on){(project().folds||={})[key]=on}
function hit(g,x,q){
 const n=q.match(/^镜?头?\s*0*(\d+[a-z]?)$/i),shot=n&&shotKey(n[1]);if(/^镜/.test(q)&&shot)return linksOf(x.a).includes(shot)
 return !!shot&&linksOf(x.a).includes(shot)||[title(x.a),g.name,state(x.a)[0]].some(t=>t.toLowerCase().includes(q))
}
function drawScenes(now){
 if(foldOwner!==db.project){foldOwner=db.project;folded={};lastNow=null;query='';$('#search').value=''}
 const list=scenes(),main=list.filter(a=>!isPerson(a)),q=query.trim().toLowerCase();let groups=groupsOf(list);many=groups.filter(g=>g.key!=='人物').length>4
 $('#count').innerHTML=main.length?'<i>已定稿 </i>'+main.filter(final).length+'/'+main.length:'';$('#addTop').hidden=$('#searchBox').hidden=!list.length
 const moved=now&&now.id!==lastNow;if(moved){lastNow=now.id;const home=groups.filter(g=>g.items.some(x=>x.a===now));if(home.length&&home.every(isFolded)){const k=home[0].key;if(project().folds?.[k])setFold(k,false);folded[k]=false}} // 换到哪张，它那一组就打开
 if(q)groups=groups.map(g=>({...g,items:g.items.filter(x=>hit(g,x,q))})).filter(g=>g.items.length)
 const card=x=>{const {a}=x,[t,c]=state(a),on=picked.length?picked.some(k=>find(k).a===a):a===now,at=a.own?a.relay?'已归到'+SORTS[a.relay.type][2]:a.other?'其他':'':shotText(x.at),tag=`type="button" title="${esc(title(a))}${at?'　'+at:''}${x.first?'　和「'+esc(x.first)+'」里的是同一张':''}&#10;${HINT}" data-scene="${a.id}" data-v="${shown(a).id}" aria-pressed="${on}"`
  if(x.first&&!q)return `<button ${tag} class="sceneRow ${on?'on':''}"><img alt="" loading="lazy" src="img/thumb/${shown(a).image}"><span class="grow"><b class="truncate">${esc(title(a))}</b><small class="truncate">${at}　和前面同一张</small></span></button>`
  return `<button ${tag} class="sceneCard ${on?'on':''} ${isPerson(a)?'person':''}"><img alt="" loading="lazy" src="img/thumb/${shown(a).image}">${hdOf(a,shown(a))?`<i class="hdMark">超分 ×${hdOf(a,shown(a))}</i>`:''}<span class="line">${naming===a.id?`<input id="naming" value="${esc(title(a))}" maxlength="40">`:`<b class="grow truncate">${esc(title(a))}</b>`}<em class="st ${c}">${t}</em></span>${at?`<small class="at truncate">${at}</small>`:''}</button>`}
 const shownOnce=new Set()
 patch($('#scenes'),groups.map(g=>{
  const items=q?g.items.filter(x=>!shownOnce.has(x.a)&&shownOnce.add(x.a)):g.items;if(!items.length)return '' // 搜索时同一张只出现一次
  const shut=!q&&isFolded(g),n=doneIn(g),all=g.items.length,tail=g.key==='人物'?all:n===all?`<em class="st done">已定稿</em>`:n+'/'+all
  return `<section id="g-${esc(g.key)}"><button type="button" class="groupHead" data-fold="${esc(g.key)}" aria-expanded="${!shut}" title="${esc(g.name)}${g.shots.length?'　'+shotText(g.shots):''}">${ico('down')}<b class="grow truncate">${esc(g.name)}</b><small>${tail}</small></button><div class="groupBody" ${shut?'hidden':''}>${items.map(card).join('')}</div></section>`}).join('')+
  (!list.length?`<button type="button" class="addCard" data-act="add">${ico('plus')}上传图片</button>`:q&&!groups.length?vacant('search','没有匹配的图片','','','tiny'):''))
 if(moved){const box=$('#scenes').getBoundingClientRect(),on=[...document.querySelectorAll('#scenes .on')].filter(n=>n.offsetParent),seen=n=>{const r=n.getBoundingClientRect();return r.bottom>box.top+34&&r.top<box.bottom};if(!on.some(seen))on[0]?.scrollIntoView({block:'nearest'})} // 已经看得见就不动
}
// 摄像机镜头：看画面和名字选，一次只用一套；型号收在「详情」里
function camList(){
 return `<div class="cams" id="tagStore">${CAMS.map(([n,style,body,lens,feel,by],i)=>[n,i,`<div class="cam"><button type="button" class="camPick" data-tag="${n}" aria-pressed="${mood.tags.includes(n)}" title="${mood.tags.includes(n)?'再点一下就不用了':'用这套镜头的质感'}"><img alt="" src="cams/${String(i).padStart(2,'0')}.jpg"><span><b>${n}</b><small>${style}</small></span></button><button type="button" class="camMore" data-cam="${n}" aria-expanded="${mood.cam===n}" aria-label="${n}的机身和镜头型号">详情</button>
 ${mood.cam===n?`<dl><dt>机身</dt><dd>${body}</dd><dt>镜头</dt><dd>${lens}</dd><dt>特点</dt><dd>${feel}</dd><dt>出处</dt><dd>${by}</dd></dl>`:''}</div>`]).filter(([n,i])=>mood.all||i<6||mood.tags.includes(n)).map(r=>r[2]).join('')}<button type="button" class="moreTags" data-act="tags" aria-expanded="${!!mood.all}">${mood.all?'收起':'更多'}</button></div><p class="sub">只借这套镜头的清晰度、虚化、光晕和颗粒，不改构图，也不会出现片子里的人和景。</p>`
}
function drawColors(a){
 const box=$('#options'),top=box.scrollTop,v=a&&shown(a),c=a&&colorOf(a,v),base=a&&original(a).image,f=force(),busy=a&&working(a)
 const typed=document.activeElement?.id==='moodNote'?[document.activeElement.selectionStart]:null
 const main=refs()[0],off=a?'':'disabled',preset=LOOKS.find(l=>l[0]===c?.look)
 patch(box,`<div class="group" id="refs"><h3>参考图调色 <small>AI 来调，1 到 2 分钟</small></h3>
 ${main?`<div class="refCard big ${c?.ref===main?'on':''}" title="${esc(img(main).name)}"><button type="button" class="refOff" data-act="dropRef" aria-label="移走参考图" title="移走参考图">${ico('close')}</button><img alt="参考图" src="img/full/${main}">${c?.ref===main?'<span>这一版照它调的</span>':''}<button type="button" class="soft tiny" data-act="ref" title="也可以拖进来，或按 ⌘V 直接粘贴" ${off}>${ico('picture')}换一张</button></div>`
 :`<button type="button" class="refDrop" data-act="ref" ${off}><span class="vArt">${artIcon('add')}</span><b>上传参考图</b><small>也可以拖进来，或按 ⌘V 直接粘贴</small></button>`}
 ${huntButton(off)}
 <div class="strength"><b>程度</b><div class="pills" id="force">${FORCE.map(([n,x])=>`<button type="button" data-force="${x}" aria-pressed="${x===f}" ${off}>${n}</button>`).join('')}</div></div>
 ${f===FIT?`<div class="strength fade" title="先把要调的图去掉一部分颜色，再照参考图上色，会更贴近参考图。推荐 80%"><b>去色程度</b><input id="fade" type="range" min="0" max="100" step="5" value="${fade()}" aria-label="去色程度" ${off}><output>${fadeName(fade())}</output></div><p class="fadeNote">照着参考图调时才用到：先给底图去色，再照参考图上色，推荐 80%。</p>`:''}
 </div>
 <div class="group looks"><button type="button" class="fold" data-act="looks" aria-expanded="${looksOpen}"><span class="grow">现成颜色${preset?' · '+preset[1]:''}</span>${ico('down')}</button>
 ${looksOpen?`<div class="swatches">${LOOKS.map(([k,n])=>`<button type="button" class="swatch ${c?.look===k?'on':''}" data-look="${k}" aria-pressed="${c?.look===k}" ${off}><img alt="" src="${a?`try/${k}/${base}?force=${f}`:`looks/${k}.jpg`}"><span>${n}</span></button>`).join('')}</div>`:''}</div>
 <div class="group mood"><label class="moodHead" title="${moodOn()?'关掉后只照参考图调色':'打开后，开始调色时会把选的氛围一起加上'}"><h3>光线氛围</h3><input type="checkbox" class="switch" id="moodOn" aria-label="光线氛围" ${moodOn()?'checked':''}></label>
 ${moodOn()?`<div class="tags" id="chosen" aria-label="已选的氛围">${mood.tags.map(t=>`<button type="button" data-tag="${t}" aria-pressed="true" title="去掉「${t}」，放回标签库">${ico('close')}${t}</button>`).join('')||'<small>点下面的标签，选好的会放在这里</small>'}</div><div class="pills" id="tagGroups">${Object.keys(TAGS).map(g=>`<button type="button" data-group="${g}" aria-pressed="${g===mood.group}">${ico(({光线:'spark',空气:'drop',胶片质感:'board',材质:'layers',摄像机镜头:'view'})[g]||'tag')}${g}</button>`).join('')}</div>
 ${mood.group==='摄像机镜头'?camList():`<div class="tags" id="tagStore">${TAGS[mood.group].filter((t,i)=>(mood.all||i<8)&&!mood.tags.includes(t)).map(t=>`<button type="button" data-tag="${t}" aria-pressed="false">${t}</button>`).join('')}${TAGS[mood.group].length>8?`<button type="button" class="moreTags" data-act="tags" aria-expanded="${!!mood.all}">${mood.all?'收起':'更多'}</button>`:''}</div>`}
 ${mood.tags.length||mood.group==='摄像机镜头'?'':'<p class="sub">点几个词，或在下面写一句，开始调色时一起加上。</p>'}<textarea id="moodNote" rows="2" placeholder="也可以自己写，例如：窗外下小雨，地面有反光">${esc(mood.note)}</textarea>`:''}</div>`)
 box.scrollTop=top
 if(typed){const n=$('#moodNote');n?.focus();n?.setSelectionRange(typed[0],typed[0])}
 const rest=c?waitingScenes().concat(scenes().filter(x=>!x.relay&&!final(x))).filter(x=>x!==a&&!same(colorOf(x,shown(x)),c)):[]
 $('#spread').hidden=!rest.length;$('#spread').innerHTML=rest.length?`<button type="button" class="soft" data-act="spread" title="${c.kind==='ref'?'每张用 1 次 AI 额度，1 到 2 分钟':''}">其余 ${rest.length} 张也用这个颜色</button>`:''
 $('#spread').rest=rest
 patch($('#go'),`<button type="button" class="solid" data-act="start" title="${!a?'先在左边选一张图':busy?'正在处理，做完再点':!main&&!moodNow()?'先放一张参考图，或在「光线氛围」里点几个词':(main?'从原图调，':'在当前这一版上加，')+'用 1 次 AI 额度'}" ${!a||busy||!main&&!moodNow()?'disabled':''}>${busy?'正在处理…':ico('drop')+'开始调色'}</button>`)
}
function drawHeading(a){
 const left=waitingScenes(),still=left.some(x=>jobs(x).length),two=pair(),slides=two?Math.abs(ratio(two[0].v)/ratio(two[1].v)-1)<.02:a&&base(a)
 patch($('#heading'),`<div class="titleBlock"><h1 class="truncate"><i class="step">3</i>${two?'两张对比':a?'看效果 · '+esc(title(a)):'看效果'}</h1></div>${slides?`<div class="pills" id="views">${[['slide','拖动对比'],['side','并排看']].map(([k,n])=>`<button type="button" data-view="${k}" aria-pressed="${k===view}">${n}</button>`).join('')}</div>`:''}${a?`<div class="pills zoom" role="group" aria-label="缩放图片" title="滚轮或双指捏合也能放大，放大后按住图片拖动"><button type="button" data-act="zoomOut" aria-label="缩小">${ico('minus')}</button><button type="button" id="zoomText" data-act="zoomFit" title="回到适合窗口的大小">适合</button><button type="button" data-act="zoomIn" aria-label="放大">${ico('plus')}</button></div>`:''}
 ${left.length>1?`<button type="button" class="soft" data-act="finalAll" ${still?'disabled':''} title="按每张图现在显示的那一版定稿">${ico('check')}全部定稿（${left.length} 张）</button>`:''}`)
}
let stageKey='',lastShown='',zoomOf='',turn=0
function drawStage(a){
 const box=$('#stage')
 if(!a){stageKey='';turn++;box.innerHTML=`<button type="button" class="blank vacant" data-act="add"><span class="vArt">${artIcon('tone')}</span><b>上传图片，开始调色</b><p>点这里选，或直接拖进来。支持 JPG、PNG、WebP</p></button>`;return}
 const two=pair(),v=shown(a),o=original(a),list=live(a),c=colorOf(a,v),slow=jobs(a).find(j=>SLOW[j.kind]),r=c?.ref&&img(c.ref),left=two?two[0].v:base(a),right=two?two[1].v:v,far=two&&two[0].a!==two[1].a,mode=!left?'one':two&&Math.abs(ratio(left)/ratio(right)-1)>=.02?'side':view,call2=x=>(far?title(x.a)+' · ':'')+fullName(x.a,x.v),name=two?call2(two[1]):'调好的',leftName=two?call2(two[0]):'原图',hd=!two&&hdOf(a,v)
 const pic=(key,name,id)=>`<figure><div class="${id?'shot':'shot still'}" style="aspect-ratio:${img(key).w}/${img(key).h}"><img alt="${esc(name)}" src="img/full/${key}" ${id?`data-v="${id}"`:''} draggable="false"></div><figcaption class="truncate">${esc(name)}</figcaption></figure>`
 const key=[a.id,right.id,right.image,left?.id,left?.image,mode,leftName,name,hd].join()
 if(!$('#look')||!box.querySelector('#versions'))stageKey='',box.innerHTML='<div id="view"><div id="look"></div></div><div id="line"></div><div id="versions"></div>'
 if(key!==stageKey){ // 没换图就不重画，播放和拖动不会闪
  stageKey=key;const mine=++turn,whose=two?picked.join():a.id,want=document.createElement('template')
  const hdTag=hd?'<span class="mark hd">超分 ×'+hd+'</span>':''
  want.innerHTML=mode==='one'?`<div class="pair"><div class="shot"><img alt="${esc(nameOf(o))}" src="img/full/${o.image}" data-v="${o.id}" draggable="false">${hdTag}</div></div>`:
   mode==='side'?pic(left.image,leftName,left.id)+(r&&!two?pic(r.id,'参考图'):'')+pic(right.image,name,right.id):
   `<div class="pair" data-slide><div class="shot"><img alt="${esc(name)}" src="img/full/${right.image}" data-v="${right.id}" draggable="false"></div><div class="shot over"><img alt="${esc(leftName)}" src="img/full/${left.image}" data-v="${right.id}" draggable="false"></div><span class="mark">${esc(leftName)}</span><span class="mark right">${esc(name)}</span>${hdTag}<div class="bar"><b>${ico('swap')}</b></div></div>`
  // 新图全部读好才换上去，读的时候旧图还在，中间不会空一下
  const pics=[...want.content.querySelectorAll('img')],put=got=>{
   if(mine!==turn||!$('#look'))return
   pics.forEach((o,k)=>{const i=got?.[k];if(i)swapIn(o,i)})
   if(whose!==zoomOf){zoomOf=whose;zoom=1;panX=panY=0} // 同一张图换版本时，放大的位置不变，方便比细节
   $('#look').className=mode;$('#look').replaceChildren(want.content);fit();magnify()
  }
  ready(...pics.map(i=>i.getAttribute('src'))).then(put)
 }
 const i=img(v.image),f=c&&pure(v)&&FORCE.find(x=>x[1]===c.force)
 const keep=(x,side)=>`<button type="button" class="soft" data-act="${side}">${ico(x.v.star?'undo':'check')}${x.v.star?'取消定稿':side==='keepLeft'?'定稿左边这张':'定稿右边这张'}</button>`
 $('#line').className=two?'duel':''
 const size=x=>img(x.image).w+' × '+img(x.image).h,rest=moreRows(a)
 patch($('#line'),two?keep(two[0],'keepLeft')+'<button type="button" class="solid" data-act="leave">'+ico('close')+'退出对比</button>'+keep(two[1],'keepRight'):picked.length?`<div class="grow"><b>已选 ${picked.length} 张</b><small>按 ESC 取消多选</small></div>${picked.length===2?'<button type="button" class="soft" data-act="duel">'+ico('compare')+'对比</button>':''}<button type="button" class="solid" data-act="save">${ico('import')}下载 ${picked.length} 张</button>`:
 `<div class="grow"><b class="truncate">${esc(nameOf(v))}</b><small class="truncate">${v===o?(v.star?'已定稿 · ':'')+'在左边放一张参考图，调好的会放在这里':[v.star&&'已定稿',f&&f[0],f&&c.force===FIT&&c.fade!=null&&'去色 '+fadeName(c.fade),i.w+' × '+i.h].filter(Boolean).join(' · ')}</small></div>
 <button type="button" class="icon" data-act="reveal" aria-label="在访达中显示" title="在访达中显示">${ico('folder')}</button><button type="button" class="icon" data-act="remove" aria-label="${v===o?'删除这张图片':'删除这一版'}" title="${fixed(a,v)?'资产页带来的原图，在这里不能删':v===o?'删除这张图片':'删除这一版'}" ${fixed(a,v)?'disabled':''}>${ico('trash')}</button>${rest.length?`<button type="button" class="icon" data-act="more" aria-label="更多操作" title="更多操作">${ico('more')}</button>`:''}
 ${canHD(v)?`<div class="ups" role="group" aria-label="高清超分"><span>高清超分</span>${[2,4].map(n=>`<button type="button" data-up="${n}" aria-pressed="${hdOf(a,v)===n}" title="${hdOf(a,v)===n?'现在就是 '+n+' 倍':'在本机放大到 '+n+' 倍，不花额度，做好自动换上'}" ${jobs(a).some(j=>j.kind==='up')?'disabled':''}>×${n}</button>`).join('')}</div>`:''}<button type="button" class="soft" data-act="save">${ico('import')}下载</button><button type="button" class="${v.star?'soft':'solid'}" data-act="final" title="${v.star?'退回没定稿的状态，图片还在':'定稿后，视频才会用这一版'}">${ico(v.star?'undo':'check')}${v.star?'取消定稿':'定稿这张'}</button>`)
 patch($('#versions'),list.map(x=>{const on=picked.length?picked.includes(x.id):x===v;return `<button type="button" title="${HINT}" class="frame ${on?'on':''}" data-version="${x.id}" data-v="${x.id}" aria-pressed="${on}"><span class="pic"><img alt="" src="img/thumb/${x.image}">${x.star||hdOf(a,x)?'<em>'+[x.star&&'已定稿',hdOf(a,x)&&'超分 ×'+hdOf(a,x)].filter(Boolean).join(' · ')+'</em>':''}</span><span class="truncate">${esc(nameOf(x))}</span></button>`}).join('')+
  (slow?`<div class="frame"><span class="pic"><i class="spin"></i></span><span class="truncate">${SLOW[slow.kind]}</span></div>`:'')+
  (faults[a.id]?`<div class="fault"><b>刚才没做成</b><span>${esc(faults[a.id])}</span><button type="button" class="soft" data-act="clear">知道了</button></div>`:slow&&notes[slow.id]?`<div class="fault"><span>${esc(notes[slow.id])}</span></div>`:''))
 $('#versions .on')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
// 对比框严格贴着图片大小，拖动线才不会跑到黑边上
function fit(){
 if(!db)return;const p=$('#look .pair'),a=scene();if(!p||!a)return
 const i=img((pair()?.[1].v||shown(a)).image),b=$('#look'),k=Math.min(b.clientWidth/i.w,b.clientHeight/i.h)
 p.style.width=Math.floor(i.w*k)+'px';p.style.height=Math.floor(i.h*k)+'px';split(p)
}
new ResizeObserver(fit).observe($('#stage'))
// 对比线靠边时，被盖住的那张不写名字
function split(p){p.style.setProperty('--cut',cut*100+'%');p.classList.toggle('noLeft',cut<.06);p.classList.toggle('noRight',cut>.94)}
// 放大看细节：只动图片本身。滚轮或双指捏合放大，放大后按住拖动；对比的两张一起动
let zoom=1,panX=0,panY=0,panning=null
const shots=()=>[...document.querySelectorAll('#look .shot:not(.still)')]
function magnify(){
 const m=(zoom-1)/2;panX=Math.max(-m,Math.min(m,panX));panY=Math.max(-m,Math.min(m,panY))
 for(const s of shots())s.firstElementChild.style.transform=zoom===1?'':`translate(${panX*100}%,${panY*100}%) scale(${zoom})`
 $('#look')?.classList.toggle('zoomed',zoom>1)
 const b=$('#zoomText');if(b){b.textContent=zoom===1?'适合':Math.round(zoom*100)+'%';b.disabled=b.previousElementSibling.disabled=zoom===1;b.nextElementSibling.disabled=zoom>=8}
}
function zoomTo(z,e){
 z=Math.max(1,Math.min(8,z));if(z<1.02)z=1
 const s=e&&(e.target.closest?.('.shot:not(.still)')||shots()[0]),r=s?.getBoundingClientRect(),x=r?(e.clientX-r.left)/r.width-.5:0,y=r?(e.clientY-r.top)/r.height-.5:0
 panX=x-(x-panX)*z/zoom;panY=y-(y-panY)*z/zoom;zoom=z;magnify()
}
const onPicture=e=>e.target.closest?.('#look')&&shots().length
addEventListener('wheel',e=>{
 if(!onPicture(e)){if(e.ctrlKey)e.preventDefault();return}
 e.preventDefault()
 if(!e.ctrlKey&&zoom>1&&Math.abs(e.deltaX)>Math.abs(e.deltaY)){panX-=e.deltaX/shots()[0].clientWidth;return magnify()}
 zoomTo(zoom*Math.exp(-e.deltaY*(e.ctrlKey?.012:.003)),e)
},{passive:false})
let pinch=1
for(const t of ['gesturestart','gesturechange','gestureend'])addEventListener(t,e=>{e.preventDefault();if(t==='gesturestart')pinch=zoom;else if(t==='gesturechange'&&onPicture(e))zoomTo(pinch*e.scale,e)},{passive:false}) // Mac 触控板捏合
let cutWas=0,lastDown=0
$('#stage').addEventListener('dblclick',e=>{if(!onPicture(e)||e.target.closest('button'))return;const p=$('[data-slide]');if(p){cut=cutWas;split(p)}zoomTo(zoom>1?1:2.5,e)})
$('#stage').addEventListener('pointerdown',e=>{
 if(e.button||!onPicture(e)||e.target.closest('button'))return
 if(e.timeStamp-lastDown>450)cutWas=cut;lastDown=e.timeStamp;if(zoom===1)return
 const p=$('[data-slide]'),r=p?.getBoundingClientRect();if(r&&Math.abs(e.clientX-r.left-cut*r.width)<24)return // 按在对比线上，还是拉对比线
 e.preventDefault();e.stopImmediatePropagation();const s=shots()[0];panning={x:e.clientX,y:e.clientY,px:panX,py:panY,w:s.clientWidth,h:s.clientHeight};$('#look').setPointerCapture(e.pointerId);$('#look').classList.add('panning')
})
addEventListener('pointermove',e=>{if(!panning)return;panX=panning.px+(e.clientX-panning.x)/panning.w;panY=panning.py+(e.clientY-panning.y)/panning.h;magnify()})
for(const t of ['pointerup','pointercancel'])addEventListener(t,()=>{panning=null;$('#look')?.classList.remove('panning')})
let sliding=null
$('#stage').addEventListener('pointerdown',e=>{const p=e.target.closest('[data-slide]');if(!p||e.button||e.target.closest('button'))return;e.preventDefault();sliding=p;p.setPointerCapture(e.pointerId);slide(e)})
$('#stage').addEventListener('pointermove',e=>sliding&&slide(e))
for(const t of ['pointerup','pointercancel'])$('#stage').addEventListener(t,()=>sliding=null)
function slide(e){const r=sliding.getBoundingClientRect();cut=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width));split(sliding)}

// ---- 操作 ----
const ACTS={
 zoomIn:()=>zoomTo(zoom*1.5),zoomOut:()=>zoomTo(zoom/1.5),zoomFit:()=>zoomTo(1),
 add:pickImages,ref:pickRef,start,dropRef(){project().noRef=true;draw();save()},final:()=>choosePick(),finalAll,
 tags(){mood.all=!mood.all;draw()},
 looks(){looksOpen=!looksOpen;draw();if(looksOpen)$('.looks').scrollIntoView({block:'end',behavior:'smooth'})},
 async spread(){const a=scene(),c={...colorOf(a,shown(a))},list=$('#spread').rest;c.force??=force();if(c.kind==='ref'){const go=list.filter(x=>!working(x));for(const x of go)paint(x,c);return say('这 '+go.length+' 张开始调了，每张 1 到 2 分钟，做好一张出现一张')}
  for(const x of list)await paint(x,c,false);say('这 '+list.length+' 张也调好了，逐张看一眼再定稿')},
 async save(){picked.length>1?askBatch(picked.map(find)):await exportOne({a:scene(),v:shown(scene())})},
 async batch(){const list=batch;$('#batch').close();const r=await call('exportGroup',{images:list.map(x=>({...img(x.v.image),as:fileName(x)})),name:project().name+' 调色'});say(r.count+' 张已存到下载里的「'+r.folder+'」')},
 shut(){$('#batch').close()},sortShut(){$('#sort').close()},
 hunt:openHunt,huntShut(){$('#hunt').close()},huntBack(){huntNew=false;drawHunt()},huntMore(){huntNew=true;drawHunt()},
 huntGo(){const own=$('#huntWish').value.trim(),films=[...huntFilms],wish=[...films.map(n=>FILMS.find(f=>f[0]===n)[2]),own].filter(Boolean).join('。另外，');if(!wish)return say('先选一种风格，或写一句想要的颜色');const a=scene();return hunt({wish,films,say:own,ticket:id(),image:a?original(a).image:null,seen:huntOf().seen||[]})},
 huntUse(){const i=img(huntPick);if(!i)return;$('#hunt').close();useRef(i)},
 reveal:()=>reveal(shown(scene())),remove(){remove(scene(),shown(scene()))},
 
 more(b){const r=b.getBoundingClientRect(),rows=moreRows(scene());window.rightMenu.open(r.right-190,r.top-14-32*rows.length,'',rows)},
 duel(){duel=true;cut=.5;draw()},leave(){duel=false;picked=[];restCut();draw()},
 keepLeft(){const x=pair()[0];choosePick(x.a,x.v)},keepRight(){const x=pair()[1];choosePick(x.a,x.v)},
 clear(){delete faults[scene().id];draw()}
}
// 资产页带来的原图要留着，不能在这里删
const fixed=(a,v)=>!!a.relay&&!a.own&&v===original(a)
const canHD=v=>!!sys.up&&!!v.star&&v.job?.kind!=='up' // 高清超分只给已定稿的那一版，×2、×4 随时能换
const reveal=v=>call('reveal',{img:img(v.image)})
// 不常用的留在「更多操作」里，没有就不显示
function moreRows(a){
 const done=scenes().filter(final),v=shown(a)
 return [v.before&&{text:'换回超分前的图',run:()=>undoHD(a,v)},done.length>1&&{text:'下载全部定稿（'+done.length+' 张）',run:()=>askBatch(done.map(x=>({a:x,v:final(x)})))},sortRow(a),!a.relay&&{text:'改名',run:()=>startName(a)}].filter(Boolean)
}
function startName(a){naming=a.id;draw();$('#naming').select()}
function extra(a,v){
 return [...(canHD(v)?[2,4].filter(n=>n!==hdOf(a,v)).map(n=>({text:'高清超分 ×'+n,run:()=>upscale(n,a,v)})):[]),v.before&&{text:'换回超分前的图',run:()=>undoHD(a,v)},sortRow(a),!a.relay&&{text:'改名',run:()=>startName(a)},'-',
  !fixed(a,v)&&{text:v===original(a)?'删除这张图片':'删除这一版',warn:true,run:()=>remove(a,v)}]
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b||b.closest('.zmenu'))return
 if(b.dataset.film){const n=b.dataset.film;huntFilms=huntFilms.includes(n)?huntFilms.filter(x=>x!==n):[...huntFilms,n].slice(-2);for(const x of $('#hunt').querySelectorAll('[data-film]'))x.setAttribute('aria-pressed',huntFilms.includes(x.dataset.film));return huntReady()}
  if(b.dataset.sort)return sortInto(b.dataset.sort==='other'?'other':+b.dataset.sort).catch(error)
  if(b.dataset.shelf){sortAt=+b.dataset.shelf;return drawShelf()}
  if(b.dataset.into)return sortInto(null,b.dataset.into).catch(error)
  if(b.dataset.hunt){huntPick=b.dataset.hunt;return drawHunt()}
 const d=b.dataset,a=scene(),k=(d.scene&&shown(scenes().find(x=>x.id===d.scene)).id)||d.version
 if(k&&(e.metaKey||e.shiftKey))return pick(k)
 if(d.scene||d.look||d.force||d.version||['add','ref','start','spread'].includes(d.act)){if(duel||d.scene||d.version)cut=0;picked=[];duel=false} // 去做别的事，就回到平时的样子；换了图，对比线停在最左边，先看整张调好的
 if(d.fold){if(!query.trim()){const g=groupsOf(scenes()).find(g=>g.key===d.fold);setFold(d.fold,!isFolded(g));draw();save()}return}
 if(d.act)return ACTS[d.act](b)
 if(d.up)return upscale(+d.up)
 if(d.scene){if(e.target.id==='naming')return;db.current=d.scene;restCut();draw();return save()}
 if(d.look)return paint(a,{kind:'look',look:d.look,force:force()})
 if(d.force){project().force=+d.force;const c=colorOf(a,shown(a));draw();return c?.kind==='look'&&pure(shown(a))?paint(a,{...c,force:+d.force}):save()}
 if(d.group){mood.group=d.group;return draw()}
 if(d.cam){mood.cam=mood.cam===d.cam?'':d.cam;return draw()}
 if(d.tag){mood.tags=mood.tags.includes(d.tag)?mood.tags.filter(t=>t!==d.tag):[...mood.tags.filter(t=>!isCam(d.tag)||!isCam(t)),d.tag];return draw()}
 if(d.view){view=d.view;return draw()}
 if(d.version){a.active=d.version;restCut();draw();return save()}
})
document.addEventListener('input',e=>{if(e.target.id==='huntWish')return huntReady();if(e.target.id==='search'){query=e.target.value;$('#scenes').scrollTop=0;return drawScenes(scene())}if(e.target.id==='fade'){project().fade=+e.target.value;e.target.nextElementSibling.textContent=fadeName(fade())}if(e.target.id==='moodNote'){const had=!!mood.note.trim();mood.note=e.target.value;if(had!==!!mood.note.trim())draw()}})
document.addEventListener('change',e=>{if(e.target.id==='fade')save();if(e.target.id==='moodOn'){project().moodOn=e.target.checked;draw();save()}})
function rename(ok){const a=db.assets.find(x=>x.id===naming),t=$('#naming')?.value.trim();if(!a)return;naming=null;if(ok&&t)a.name=t;draw();save()}
document.addEventListener('focusout',e=>{if(e.target.id==='naming')rename(true)})
addEventListener('keydown',e=>{
 if(e.target.id==='naming'){if(e.isComposing)return;e.stopPropagation();if(e.key==='Enter')rename(true);if(e.key==='Escape')rename(false);return}
 if($('#batch').open||$('#hunt').open)return
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='f'&&!$('#searchBox').hidden){e.preventDefault();$('#search').focus();return $('#search').select()}
 if(e.target.id==='search'&&e.key==='Escape'&&!e.isComposing){query=e.target.value='';e.target.blur();return drawScenes(scene())}
 if(e.key==='Escape'&&!e.isComposing&&picked.length)return ACTS.leave()
 if((e.metaKey||e.ctrlKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'&&!e.target.matches('input,textarea')){const b=$('#toast.show button');if(b){e.preventDefault();b.click()}return}
 if(e.target.matches('input,textarea')||e.metaKey||e.ctrlKey||e.altKey||!db||!scene())return
 if(['ArrowLeft','ArrowRight'].includes(e.key)&&!pair()){const a=scene(),l=live(a),v=l[l.indexOf(shown(a))+(e.key==='ArrowLeft'?-1:1)];if(v){e.preventDefault();a.active=v.id;restCut();draw();save()}}
})
$('#addTop').innerHTML=ico('plus');$('#searchBox').insertAdjacentHTML('afterbegin',ico('search'));$('#folder').insertAdjacentHTML('afterbegin',ico('folder'));$('#placeSet').innerHTML=ico('sliders');$('#brain').insertAdjacentHTML('afterbegin',ico('spark'))
$('#folder').onclick=()=>parent.zimuShell?.folder().catch(e=>say(e.message));$('#placeSet').onclick=()=>parent.zimuShell?.place($('.placeRow').getBoundingClientRect());$('#brain').onclick=e=>parent.zimuShell?.ai(e.currentTarget.getBoundingClientRect())
window.receive=m=>{if(m.job&&m.note){notes[m.job]=m.note;draw()}}

// ---- 启动 ----
async function boot(){
 sys=await call('boot');db=sys.db
 if(!db?.projects){const p={id:id(),name:'默认项目'};db={projects:[p],project:p.id,assets:[],images:[],current:null,dark:false}} // 全新的电脑还没有记录，先补上空的再读
 for(const a of db.assets)for(const v of live(a)){const p=v.trial&&live(a).find(x=>x.id===v.trial);if(p){p.before||=p.image;p.image=v.image;p.hd=v.job.scale;v.removed=true;if(a.active===v.id)a.active=p.id}} // 以前停在「待确认」的，一律用超分后的
 // 旧版画布里用过的参考图，收进「参考图调色」
 for(const p of db.projects)p.refs??=[...new Set(db.assets.filter(a=>a.project===p.id).flatMap(a=>a.versions.map(v=>v.job?.ref?.id||v.settings?.ref)).filter(k=>k&&img(k)))]
 document.documentElement.classList.toggle('dark',!!db.dark);restCut();draw()
 for(const j of jobs())collect(j,sys.running.includes(j.id)?call('run',{job:j}):call('recover',{job:j}))
 window.finalReady=true
}
boot().catch(e=>{$('#stage').textContent='调色页没能打开。'+e.message})
