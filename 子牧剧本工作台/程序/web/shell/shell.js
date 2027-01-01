'use strict'
const $=s=>document.querySelector(s),root=document.documentElement
const STAGES=['script'],SIGHTS=['talk','picked','table','track'] // 只有剧本这一步；顶上四个选项是剧本页里的四个部分
let sight=0
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt()+';'),sleep=ms=>new Promise(r=>setTimeout(r,ms))
const views={},loads={}
let db={current:null,items:[]},stage=STAGES[0],busy=0,gating=true,jobs=[],seen=new Set(),first=true

async function ask(path,body={}){
 const r=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Zimu':'1'},body:JSON.stringify(body)}).catch(()=>{throw Error('本机后台没有响应。')})
 const d=await r.json();if(d.error)throw Error(d.error);return d.value
}
let toastTimer
function toast(text){const t=$('#toast');t.hidden=true;void t.offsetWidth;t.textContent=text;t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,4200)}
const fail=e=>toast(e?.message||String(e))
const now=()=>db.items.find(p=>p.id===db.current)||null
const page=s=>views[s]?.contentWindow?.zimu

// ---- 剧本页常驻，不会重新载入 ----
async function load(name){
 return loads[name]??=(async()=>{
  const f=document.createElement('iframe');f.title='剧本';f.allow='clipboard-read; clipboard-write';f.dataset.view=name;$('#views').append(f);views[name]=f;f.src='/script/index.html';paint()
  for(let n=0;n<300;n++){await sleep(60);try{if(page(name)?.ready())break}catch{}}
  if(!page(name))throw Error('剧本工作台没有打开成功。')
  theme();zimuQuota.watch(f.contentDocument,f);zimuRank.hear(f.contentDocument);spread(brain?{show:brain,talk:talkBrain}:null);spreadPlace();zimuQuota.fill()
 })().catch(e=>{views[name]?.remove();delete loads[name];throw e})
}
// 哪一页开着居中弹窗，顶栏就跟着变暗；切到别的页就恢复
const shades=new Set()
function drawShade(){root.classList.toggle('shaded',shades.has(views[stage]?.contentWindow))}
window.zimuShade=(on,from)=>{on?shades.add(from):shades.delete(from);drawShade()}
function paint(){
 drawShade()
 for(const el of $('#views').children)el.classList.toggle('on',el.dataset.view===stage)
 $('#stages').style.setProperty('--at',sight);for(const b of document.querySelectorAll('[data-sight]'))b.setAttribute('aria-pressed',String(+b.dataset.sight===sight))
 const p=now()
 $('#projectName').textContent=p?.name||'还没有项目';$('#projectHint').textContent=p?hint():'先新建一个项目'
}
// 项目名下面那行小字：现在有什么
function hint(){let c;try{c=page('script')?.count?.()}catch{};return !c?'正在打开':c.shots?c.shots+' 个镜头 · '+c.time:c.scenes?'已入选 '+c.scenes+' 场':'还没有分镜'}
setInterval(()=>{const p=now(),h=p&&hint();if(h&&$('#projectHint').textContent!==h)$('#projectHint').textContent=h},1000)
// 顶上点哪个，剧本页就看哪个；页面自己换了（比如「去剧本讨论」），顶上跟着变
function pickSight(n){if(!(n>=0&&n<SIGHTS.length)||gating)return;closePanels();if(!$('#stagePreview').hidden)zimuPreview.close();page('script')?.see(SIGHTS[n]);if(!document.activeElement?.matches('input,textarea'))views.script?.contentWindow?.focus()}
// 剧本页里的导入、导出、预演三个按钮搬到了顶栏：样子和能不能点都听剧本页的，点了也是替它点
const inPage=id=>views.script?.contentDocument?.getElementById(id)
let acts=''
function showActs(){
 const d=inPage('drawBoards');if(!d)return
 const key=[d.innerHTML,d.disabled,inPage('exportBtn')?.disabled].join('|');if(key===acts)return;acts=key
 const b=$('#rough');b.hidden=false;b.innerHTML=d.innerHTML;b.disabled=d.disabled;b.title=d.disabled?'有了分镜才能生成预演':d.textContent
 const g=$('#give');g.disabled=!!inPage('exportBtn')?.disabled;g.title=g.disabled?'有了分镜才能导出':'导出剧本：完整项目、图文包或文字'
}
$('#bring').innerHTML=ico('import')+'<span>导入</span>';$('#give').innerHTML=ico('export')+'<span>导出</span>'
$('#rough').onclick=()=>{closePanels();inPage('drawBoards')?.click()}
$('#bring').onclick=()=>{if(gating)return;closePanels();inPage('importFile')?.click()}
$('#give').onclick=()=>{if(gating)return;closePanels();inPage('exportBtn')?.click()}
async function refresh(){const p=now();if(where.project!==p?.id)spreadPlace();paint()}
// ---- 切到一个项目，就打开它的那份剧本 ----
async function bind(p,name,key){if(key&&p[name]!==key){Object.assign(p,await ask('projects/bind',{id:p.id,stage:name,key}))}}
async function ensure(name){
 await load(name);const p=now();if(!p)return
 if(p.script&&await page(name).open(p.script))return
 return page(name).blank(p.name) // 还没有分镜：从剧本讨论开始
}
async function go(name){
 if(!STAGES.includes(name)||gating)return
 closePanels();stage=name;paint();busy++
 try{await ensure(name)}finally{busy--;paint();await refresh()}
 if(!document.activeElement?.matches('input,textarea'))views[name]?.contentWindow?.focus() // 键盘跟着进到这一页：Esc、⌘F、⌘V 才有反应
}
async function openProject(id){
 if(id!==db.current){await ask('projects/open',{id});db.current=id}
 await go(stage)
}
// 新项目从剧本讨论开始
async function begin(name){busy++;try{await load('script');await views.script.contentWindow.flushWorkbenchDraft();const p=await addProject({name});await go('script');page('script').talk();return p.id}finally{busy--}}
async function addProject(fields){const p=await ask('projects/add',fields);db=await ask('projects/list');paint();return now()||p}
// 在某个工作台里直接换了项目或导入了新剧本，外壳跟着走。
async function follow(){
 const at=stage;if(busy||gating||!loads[at])return
 let key=null,title=''
 try{key=page(stage)?.key();title=page(stage)?.title()}catch{return}
 const p=now()
 if(!key||key==='demo'||p?.[at]===key||db.gone?.some(x=>x[at]===key))return // 删掉的项目不会自己又冒出来
 busy++
 try{
  const other=db.items.find(x=>x[at]===key)
  if(other){await ask('projects/open',{id:other.id});db.current=other.id}
  else if(p&&!p[at])await bind(p,at,key)
  else{const was=p?.name,made=await addProject({name:title,[at]:key});if(was)setTimeout(()=>toast('这份剧本放进了新项目「'+(now()?.name||made?.name||title)+'」，「'+was+'」没有动。'),2600)}
 }finally{busy--;paint();refresh()}
}
setInterval(()=>follow().catch(fail),700)

// ---- 预演：盖在剧本页上面的一层，从剧本页的「生成预演分镜」进 ----
let scene=null
async function preview(draw=false){
 const p=now();if(!p?.script)return toast('先导入或写一份剧本，再看预演。')
 closePanels();await load('script');if(page('script').key()!==p.script)await page('script').open(p.script)
 const box=$('#stagePreview');box.hidden=false;zimuPreview.draw=draw
 if(scene)return scene.contentWindow.start?.()
 scene=document.createElement('iframe');scene.title='预演';scene.src='/preview/index.html';box.append(scene)
}
window.zimuPreview={id:()=>now()?.id,script:()=>page('script'),close(){$('#stagePreview').hidden=true}}
window.zimuShell={acts:showActs,saw(v){const n=SIGHTS.indexOf(v);if(n>=0&&n!==sight){sight=n;paint()}},refresh,ai:openAI,settings:p=>zimuSettings.open(p),flip:()=>setLook(dark()===system.matches?system.matches?'light':'dark':'auto'),brain:()=>short(brain),folder:openFolder,place:openPlace,where:()=>where,go:pickSight,toast,draw:(o={})=>preview(o).catch(fail),
 begin,script:id=>db.items.find(p=>p.id===id)?.script||null,async own(id,key){const p=db.items.find(p=>p.id===id);if(p&&!p.script){await bind(p,'script',key);paint()}},
 async flush(){try{await views.script.contentWindow.flushWorkbenchDraft()}catch{}},
 full(on){root.classList.toggle('full',on)}}

// ---- 深浅色 ----
let look='auto' // auto 跟随系统，light 浅色，dark 深色
const dark=()=>root.classList.contains('dark'),system=matchMedia('(prefers-color-scheme:dark)')
function theme(){try{page('script')?.theme(dark())}catch{}}
function wear(){root.classList.toggle('dark',look==='dark'||look==='auto'&&system.matches);native('theme',{dark:dark(),auto:look==='auto'});theme()}
function setLook(v){look=v;ask('projects/look',{look}).catch(fail);wear()}
system.addEventListener('change',()=>{if(look==='auto')wear()})
const native=(type,more={})=>{try{window.webkit?.messageHandlers?.zimuWindow?.postMessage({type,...more})}catch{}}

// 顶栏空白处可以拖动窗口：把按钮的位置告诉 Mac 外壳，其余都算空白。
let regionTimer
function regions(){
 if(!window.webkit?.messageHandlers?.zimuWindow)return
 clearTimeout(regionTimer);regionTimer=setTimeout(()=>native('regions',{band:$('#veil').hidden&&$('#settings').hidden?54:0,noDrag:[...document.querySelectorAll('#bar button')].map(b=>b.getBoundingClientRect()).filter(r=>r.width).map(r=>[r.left,r.top,r.width,r.height])}),60)
}
new ResizeObserver(regions).observe(document.body);new MutationObserver(regions).observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','class']})

// ---- 面板 ----
function closePanels(){for(const [panel,button] of [['#projectPanel','#project'],['#taskPanel','#tasks'],['#aiPanel'],['#placePanel']]){$(panel).hidden=true;if(button)$(button).setAttribute('aria-expanded','false')}$('#veil').hidden=true;zimuQuota.hide()}
function openPanel(panel,button){const was=!$(panel).hidden;closePanels();if(was)return false;$(panel).hidden=false;$('#veil').hidden=false;if(button)$(button).setAttribute('aria-expanded','true');return true}
$('#veil').onclick=closePanels
const projectFold=new Set()
try{for(const k of JSON.parse(localStorage.getItem('studio.foldByCreation')||'[]'))projectFold.add(k)}catch{}
function byCreation(items,renderRow){
 const groups=new Map(),today=new Date(),yesterday=new Date()
 yesterday.setDate(today.getDate()-1)
 const key=d=>[d.getFullYear(),d.getMonth()+1,d.getDate()].join('-')
 for(const x of [...items].sort((a,b)=>(b.created||0)-(a.created||0))){
  const d=new Date(+x.created*1000)
  const k=x.created&&Number.isFinite(d.getTime())?key(d):'older'
  if(!groups.has(k))groups.set(k,[])
  groups.get(k).push(x)
 }
 return Array.from(groups,([k,rows])=>{
  const label=k===key(today)?'今天':k===key(yesterday)?'昨天':k==='older'?'更早的项目':k.replace('-', '年').replace('-', '月')+'日'
  return '<details class="createdGroup" data-date="'+k+'" '+(projectFold.has(k)?'':'open')+'><summary>'+label+'<small>'+rows.length+'个项目</small></summary>'+rows.map(renderRow).join('')+'</details>'
 }).join('')
}
$('#project').onclick=()=>{
 const el=$('#projectPanel');if(gating)return
 el.innerHTML='<div class="list">'+(byCreation(db.items,p=>'<div class="row" role="button" tabindex="0" data-open="'+p.id+'"><i class="dot" style="'+(p.id===db.current?'':'background:transparent')+'"></i><span><b>'+esc(p.name)+'</b><small>'+(p.script?'有剧本':'还没开始')+'</small></span><button class="go" title="修改项目名称" aria-label="修改项目名称" data-name="'+p.id+'">'+ico('pen')+'</button><button class="go" title="打开项目文件夹" aria-label="打开项目文件夹" data-folder="'+p.id+'">'+ico('folder')+'</button><button class="go" title="删除项目" aria-label="删除项目" data-drop="'+p.id+'">'+ico('trash')+'</button></div>')||vacant('script','还没有项目','导入剧本，或在下面起个名字新建一个。','','small'))+'</div><form><input maxlength="50" required placeholder="新项目名称" aria-label="新项目名称"><button class="ink">新建</button></form>'+(lost().length?'<button class="setEntry" data-lost>'+ico('undo')+'找回删掉的项目<em>'+lost().length+'</em></button>':'')+'<button class="setEntry" data-settings>'+ico('gear')+'全局设置</button>'
 for(const group of el.querySelectorAll('.createdGroup'))group.ontoggle=()=>{
  if(!group.isConnected||el.dataset.finding)return
  if(group.open)projectFold.delete(group.dataset.date);else projectFold.add(group.dataset.date)
  try{localStorage.setItem('studio.foldByCreation',JSON.stringify([...projectFold]))}catch{}
 }
 el.onclick=e=>{
  if(e.target.matches('.row input'))return
  if(e.target.closest('[data-settings]'))return zimuSettings.open()
  if(e.target.closest('[data-lost]'))return findLost().catch(fail)
  const gone=e.target.closest('[data-drop]');if(gone)return dropProject(db.items.find(p=>p.id===gone.dataset.drop)).catch(fail)
  const f=e.target.closest('[data-folder]'),o=e.target.closest('[data-open]'),n=e.target.closest('[data-name]')
  if(n)nameProject(n.closest('.row'),db.items.find(p=>p.id===n.dataset.name));else if(f)zimuShell.flush().then(()=>ask('projects/folder',{id:f.dataset.folder})).catch(fail);else if(o)openProject(o.dataset.open).catch(fail)
 }
 el.onkeydown=e=>{if(e.key==='Enter'&&e.target.dataset.open)e.target.click()}
 el.querySelector('form').onsubmit=async e=>{
  e.preventDefault();const box=e.target.querySelector('input'),name=box.value.trim();if(!name)return;box.value='' // 连按两下回车也只建一个
  closePanels();begin(name).catch(fail)
 }
 if(openPanel('#projectPanel','#project'))tidyProjects(el)
}
// 项目多了也好找：正开着的滚到眼前；超过 8 个，上面多一个查找
function tidyProjects(el){
 const rows=[...el.querySelectorAll('[data-open]')],groups=[...el.querySelectorAll('.createdGroup')],here=rows.find(r=>r.dataset.open===db.current)
 el.dataset.finding='1' // 这里替用户展开的，不记成他的习惯
 if(here){here.classList.add('now');const g=here.closest('details');if(g)g.open=true;here.scrollIntoView({block:'center'})}
 setTimeout(()=>{if(!el.querySelector('.findProject input')?.value)el.dataset.finding=''},60)
 if(rows.length<=8)return
 const box=document.createElement('label'),none=document.createElement('p'),was=new Map(groups.map(g=>[g,g.open]));none.className='noProject';none.hidden=true;none.textContent='没有这个名字的项目'
 box.className='findProject';box.innerHTML=ico('search')+'<input type="search" placeholder="找项目" aria-label="找项目">';el.prepend(box);el.querySelector('.list').append(none);const i=box.querySelector('input')
 i.oninput=()=>{
  const q=i.value.trim().toLowerCase();el.dataset.finding=q?'1':'';let n=0
  for(const r of rows){const hit=!q||r.querySelector('b,input').textContent.toLowerCase().includes(q);r.hidden=!hit;n+=hit}
  for(const g of groups){g.hidden=!g.querySelector('.row:not([hidden])');g.open=q?true:was.get(g)}
  none.hidden=n>0
 }
 i.onkeydown=e=>{if(e.isComposing)return;if(e.key==='Enter'){e.preventDefault();rows.find(r=>!r.hidden)?.click()}else if(e.key==='Escape'&&i.value){e.stopPropagation();i.value='';i.oninput()}}
}
// 删项目：可以只从软件里拿掉，也可以把文件一起放进废纸篓
const lost=()=>(db.gone||[]).filter(p=>!p.trashed)
const sizeOf=n=>n>=1e9?(n/1e9).toFixed(1)+' GB':n>=1e6?Math.round(n/1e6)+' MB':Math.ceil(n/1e3)+' KB'
async function dropProject(p){
 if(!p)return;closePanels();if(p.id===db.current)await zimuShell.flush()
 const w=await ask('projects/weigh',{id:p.id})
 const way=await choose({title:'删除「'+p.name+'」？',text:w.count?'项目文件夹里有 '+w.count+' 个文件，共 '+sizeOf(w.size)+'。':'',list:[['keep','只从软件里移除','文件都留着，以后还能在项目列表里找回'],['all','文件也移到废纸篓','这个项目不能再打开。清空废纸篓之前，文件还能拿回来']],now:'keep',ok:'删除',danger:true});if(!way)return
 busy++
 try{
  await ask('projects/drop',{id:p.id,files:way==='all'})
 }finally{busy--;const was=db.current;db=await ask('projects/list');if(db.current!==was||!db.items.length)await leave().catch(fail);paint();poll().catch(()=>{})}
 toast(way==='all'?'已删除「'+p.name+'」，文件在废纸篓里':'已移除「'+p.name+'」，'+(db.items.length?'点左上角的项目名可以找回':'点「找回删掉的项目」可以拿回来'))
}
// 正开着的被删了：换到别的项目；一个都不剩就回到「新建项目」，不会还停在删掉的内容上
async function leave(){if(db.items.length)await go(stage);else return void firstProject().catch(fail);await spreadPlace()}
// 一个项目都没有，就不能用工作台：弹窗关不掉，建好（或找回一个）才放行
async function firstProject(){gating=true;closePanels();paint();await spreadPlace();await zimuSettings.start()}
async function findLost(){
 closePanels();const id=await choose({title:'找回哪个项目？',list:lost().slice(0,30).map(p=>[p.id,p.name,'删除于 '+new Date(p.left*1000).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})]),now:lost()[0].id,ok:'找回'});if(!id)return
 const p=await ask('projects/back',{id});db=await ask('projects/list');gating=false;await openProject(p.id);await spreadPlace();toast('「'+p.name+'」已经找回来了')
}
// 改项目名：就在这一行里改。回车或点别处保存，Esc 不改
function nameProject(row,p){
 const b=row.querySelector('b'),i=document.createElement('input');let off=false
 i.maxLength=50;i.value=p.name;i.setAttribute('aria-label','修改项目名称');b.replaceWith(i);i.focus();i.select()
 const end=async save=>{
  if(off)return;off=true;const name=i.value.trim();i.replaceWith(b)
  if(!save||!name||name===p.name)return
  try{Object.assign(p,await ask('projects/rename',{id:p.id,name}));b.textContent=p.name;paint();if(p.id===db.current)spreadPlace()}catch(e){fail(e)}
 }
 i.onkeydown=e=>{e.stopPropagation();if(e.isComposing)return;if(e.key==='Enter'){e.preventDefault();end(true)}else if(e.key==='Escape'){e.preventDefault();end(false)}};i.onblur=()=>end(true)
}
const LIVE=['排队','生成中'],TONE={排队:'live',生成中:'live',完成:'ok',待核对:'warn',失败:'warn'}
function span(j){const s=Math.max(0,Math.round((j.end||Date.now()/1000)-(j.begin||j.time)));return s<60?s+' 秒':Math.floor(s/60)+' 分 '+s%60+' 秒'}
const STEP={personDesign:'深入讨论',film:'AI 剪辑',analyze:'整理资产清单',profile:'人物设定',face:'长相',wardrobe:'穿搭',prompt:'写提示词',search:'网上找图',discussion:'讨论',match:'匹配参考图',image:'生成图片',voice:'写声音描述',sound:'生成声音',video:'生成视频'}
function row(j){
 const more=j.state==='待核对'||j.state==='失败'||j.state==='未发送'
 return '<div class="job"><div class="pic">'+(j.image?'<img loading="lazy" src="/'+(j.kind?'clip':'job')+'/'+j.id+'" alt="">':ico(j.step==='video'?'film':j.step==='image'?'picture':'doc'))+'</div><div><b>'+esc((STEP[j.title]||j.title||STEP[j.step]||'任务')+(j.version>1?' · 第 '+j.version+' 版':''))+'</b><small>'+esc((j.kind?[span(j),j.spec,j.owner]:[j.desk,STEP[j.step],j.model,span(j)]).filter(Boolean).join(' · '))+'</small></div><span class="state '+(TONE[j.state]||'')+'">'+(j.state==='待核对'?'待取回':j.state)+'</span>'
 +(more&&j.why?'<p>'+esc(j.why)+'</p>':'')+(j.kind&&more?'<div class="acts"><button class="soft" data-goto="'+j.project+'" data-step="'+j.step+'">'+(j.state==='待核对'?'去取回':'查看')+'</button></div>':j.state==='待核对'?'<div class="acts"><button class="soft" data-look="'+j.id+'">取回结果</button><button class="soft" data-dir="'+j.id+'">打开记录文件夹</button></div>':'')+'</div>'
}
async function drawTasks(){
 const el=$('#taskPanel');if(el.hidden)return
 const live=jobs.filter(j=>LIVE.includes(j.state)),check=jobs.filter(j=>j.state==='待核对'),rest=jobs.filter(j=>!LIVE.includes(j.state)&&j.state!=='待核对').slice(0,20)
 const part=(t,list)=>list.length?'<h3>'+t+'</h3><div class="jobs">'+list.map(row).join('')+'</div>':''
 const html=part('正在进行',live)+part('结果还没收回来',check)+part('最近',rest)||vacant('tasks','还没有任务','转换分镜、画预演分镜的进度都会在这里。','','small')
 const body=el.querySelector('.body');if(body._html!==html){body._html=html;body.innerHTML=html}
}
// 左下角常驻的选模型入口：几页共用这一个面板，名字跟着环节走（剧本讨论、转换分镜、文字处理、智能调色、撰写模型）
let brain='',talkBrain='',aiStep=''
const aiTitle=()=>{if(aiStep)try{return views.script.contentDocument.getElementById('brainName').textContent}catch{return '转换分镜'};return '撰写模型'}
function paintBrain(){try{for(const el of views.script.contentDocument.querySelectorAll('[data-brain]'))el.textContent=el.title=talkBrain}catch{}}
const short=s=>String(s).split(' · ')[0] // 左边栏窄，只写型号，几档的写在提示里
async function spread(r){
 if(!r)try{r=await ask('shell/ai')}catch{return}
 brain=r.show;talkBrain=r.talk;paintBrain()
 if(r.rest)zimuQuota.use({talk:r.talker,rest:r.rest,...r.rough?{rough:r.rough}:{}})
}
// 左下角的「项目文件夹」：只管正开着的这个项目。点一下打开这一步的文件夹，旁边的按钮改位置。
// 「成果文件夹」是装着全部项目的总文件夹，只在设置里显示和更改
let where={name:'',show:'',path:'',rootShow:''}
async function spreadPlace(){
 const p=now();try{const got=await ask('projects/place',p?{id:p.id}:{});if(now()?.id!==p?.id)return;where={name:'',show:'',path:'',...got}}catch{return}
 try{for(const el of views.script.contentDocument.querySelectorAll('[data-place]')){el.textContent=where.name;el.closest('button').title=where.show?'打开 '+where.show:''}}catch{}
}
async function openFolder(){
 const p=now();await zimuShell.flush()   // 先存好正在改的，打开看到的就是最新的
 return p?ask('projects/folder',{id:p.id,step:stage}):ask('shell/openOut')
}
function openPlace(spot){
 const el=$('#placePanel');if(!el.hidden)return closePanels()
 dock(el,spot);drawPlace();openPanel('#placePanel');el.tabIndex=-1;el.focus({preventScroll:true});spreadPlace().then(drawPlace)
}
function drawPlace(){
 $('#placePanel').innerHTML='<h2 class="zHead">项目文件夹</h2><p class="path">'+esc(where.show)+'</p>'+(where.ok===false?'<p class="sub warn">现在找不到这个文件夹。如果在移动硬盘上，请先插上。</p>':where.outside?'<p class="sub warn">这个项目放在成果文件夹外面，换成果文件夹时不会跟着搬。</p>':'')
  +(where.outside?'':'<p class="zNote">只管「'+esc(where.title||'这个项目')+'」这一个项目，在成果文件夹里面挪动。</p>')+'<div class="foot"><button class="ink" data-change>更改位置…</button>'+(where.moved?'<button class="soft" data-back>放回默认位置</button>':'')+'</div>'
}
$('#placePanel').onclick=e=>{
 const b=e.target.closest('button');if(!b)return;closePanels()
 moveProject('back' in b.dataset?'':null).catch(fail)
}
const pickPlace=async at=>{const files=window.webkit?.messageHandlers?.zimuFiles;if(!files){toast('请在工作台软件里更改位置。');return}return (await files.postMessage({action:'pick',types:[],multiple:false,folders:true,place:true,at})).paths?.[0]}
// 只挪这一个项目的文件夹。选到成果文件夹外面，先警告，用户再点一次才搬
async function moveProject(to){
 const p=now();if(!p)return
 if(to===null&&!(to=await pickPlace(where.root)))return
 const spot=await ask('projects/checkNest',{id:p.id,to});if(spot.same)return toast('现在就放在这里。')
 if(spot.outside&&!await choose({title:'这个位置在成果文件夹外面',text:'项目文件夹应该放在成果文件夹里面。放到外面后，以后换成果文件夹时，这个项目不会跟着搬，容易找不到。\n\n要放到：'+spot.show,ok:'仍要放到外面',no:'取消',danger:true}))return
 await zimuShell.flush();const note=choose.busy('正在搬「'+p.name+'」','完成前请不要关掉软件')
 try{await waitFor('projects/nest',{id:p.id,to,sure:spot.outside},note)}finally{choose.close();db=await ask('projects/list').catch(()=>db);await spreadPlace()}
 toast('搬好了，现在放在「'+spot.show+'」')
}
// 换总位置：先选文件夹，再问旧文件要不要一起搬。to 是空字符串表示恢复默认
async function changePlace(to=null,bring=false){
 if(to===null){
  to=await pickPlace(where.root);if(!to)return
 }
 const spot=await ask('projects/checkPlace',{to});if(!bring&&spot===where.root)return toast('现在就放在这里。')
 const inside=db.items.filter(p=>!p.out).length;let way=bring||!inside?'yes':await choose({title:'以前的文件要一起搬过去吗？',text:'新位置：'+spot.replace(/^\/Users\/[^/]+\//,'')+'　共 '+inside+' 个项目',list:[['yes','迁移','全部项目搬到新位置，旧位置不再留。推荐'],['no','不迁移','旧文件留在原处，照常能用。从现在起，新做的都存到新位置']],now:'yes',ok:'确定'})
 if(!way)return
 await zimuShell.flush()
 const note=choose.busy(way==='yes'?'正在搬到新位置':'正在换到新位置','完成前请不要关掉软件')
 try{await waitFor('projects/settle',{to,bring:way==='yes'},note)}finally{choose.close();db=await ask('projects/list').catch(()=>db);await spreadPlace()}
 toast(!db.items.length?'以后都存在「'+where.rootName+'」':way==='yes'?'全部搬好了，以后都存在「'+where.rootName+'」':'换好了，新做的会存到「'+where.rootName+'」，旧文件没有动')
}
// ---- 居中的小弹窗：先问清楚再做。list 是单选，[[值,名字,说明]]；返回选中的值，取消返回 null ----
const askBox=document.createElement('dialog');askBox.className='askBox';document.body.append(askBox)
function choose({title,text='',list=[],now='',ok='确定',no='取消',danger=false}){
 choose.end?.(null)
 return new Promise(done=>{
  let pick=now||'ok'
  askBox.innerHTML='<h2>'+esc(title)+'</h2>'+(text?'<p>'+esc(text)+'</p>':'')+(list.length?'<div class="askList" role="radiogroup" aria-label="'+esc(title)+'">'+list.map(([k,n,s])=>'<button role="radio" data-pick="'+k+'" aria-checked="'+(k===pick)+'"><span><b>'+esc(n)+'</b><small>'+esc(s)+'</small></span>'+ico('check')+'</button>').join('')+'</div>':'')+'<div class="foot"><button class="soft" data-no>'+esc(no)+'</button><button class="ink'+(danger?' danger':'')+'" data-yes>'+esc(ok)+'</button></div>'
  const end=v=>{if(choose.end!==end)return;choose.end=null;if(askBox.open)askBox.close();done(v)};choose.end=end
  askBox.onclick=e=>{const b=e.target.closest('button');if(!b)return e.target===askBox?end(null):0;if(b.dataset.pick){pick=b.dataset.pick;for(const x of askBox.querySelectorAll('[data-pick]'))x.setAttribute('aria-checked',x===b)}else end('yes' in b.dataset?pick:null)}
  askBox.oncancel=e=>{e.preventDefault();end(null)}
  if(!askBox.open)askBox.showModal();askBox.tabIndex=-1;askBox.focus({preventScroll:true})
 })
}
choose.busy=(title,text)=>{choose.end?.(null);askBox.innerHTML='<div class="ring"></div><h2>'+esc(title)+'</h2><p>'+esc(text)+'</p>';askBox.onclick=null;askBox.oncancel=e=>e.preventDefault();if(!askBox.open)askBox.showModal();return t=>{const p=askBox.querySelector('p');if(p)p.textContent=t}}
choose.close=()=>{if(askBox.open)askBox.close()}
// 要等的事（安装、更新、搬文件）：后台给编号，这里问进度
async function waitFor(path,body,note=()=>{}){
 const send=(p,b)=>fetch('/api/'+p,{method:'POST',headers:{'Content-Type':'application/json','X-Zimu':'1'},body:JSON.stringify(b)}).then(r=>r.json()),r=await send(path,body);if(r.error)throw Error(r.error)
 for(let after=0;;){await sleep(400);const d=await send('wait',{id:r.wait,after}).catch(()=>null);if(!d)continue
  after+=d.notes.length;if(d.notes.length)note(d.notes.at(-1));if(d.done){if(d.error)throw Error(d.error);return d.value}}
}
function dock(el,spot){ // 面板贴着入口往上开
 const f=views[stage]?.getBoundingClientRect(),left=spot?.width?f.left+spot.left:14,top=spot?.width?f.top+spot.top:innerHeight-60
 el.style.left=Math.max(12,Math.min(left,innerWidth-332))+'px';el.style.bottom=innerHeight-top+8+'px';el.style.maxHeight=Math.max(260,top-70)+'px'
}
function openAI(spot){if(gating)return;
 const el=$('#aiPanel');if(!el.hidden)return closePanels()
 aiStep='talk'
 // 面板贴着入口往上开；从 Mac 菜单打开时没有点击位置，就找当前页的入口
 let r=spot
 if(!r)try{r=views[stage].contentDocument.querySelector('[data-brain]').closest('button').getBoundingClientRect()}catch{}
 dock(el,r)
 el.innerHTML='<div class="none">正在读取</div>';openPanel('#aiPanel');el.tabIndex=-1;el.focus({preventScroll:true});drawAI().then(()=>drawAccounts())
}
async function drawAI(pick){
 const el=$('#aiPanel');if(el.hidden)return
 try{
  const r=await ask('shell/ai',{step:aiStep,...pick?{pick}:{}});spread(r);if(pick)toast('已换成 '+(aiStep?r.talk:r.show)+'，正在写的不受影响'+(r.skills?.added.length?'。顺便装上了 '+r.skills.added.length+' 个 skill':''))
  el.innerHTML='<h2 class="zHead">'+aiTitle()+zimuRank.button(aiStep||'rest')+'</h2><div class="zSeg'+(r.all.filter(x=>x.here).length>4?' many three':'')+'" role="radiogroup" aria-label="用哪个 AI">'+r.all.filter(x=>x.here||x.key===r.now).map(x=>'<button role="radio" data-ai="'+x.key+'" aria-checked="'+(x.key===r.now)+'">'+esc(x.name)+'</button>').join('')+'</div>'+(r.all.every(x=>x.here)?'':'<button class="aiMore" data-more>连接更多 AI'+ico('right')+'</button>')+'<div class="aiLogin"></div><div class="aiQuota" data-k="'+r.now+'">'+zimuQuota.line(r.now)+'</div><div class="models zList" role="radiogroup" aria-label="用哪个模型"><div class="none">正在读取模型</div></div>'+(aiStep?'<h3 class="zLabel">画预演分镜</h3><div class="zSeg" role="radiogroup" aria-label="预演分镜用哪个画">'+r.roughs.map(x=>'<button role="radio" data-rough="'+x.key+'" aria-checked="'+(x.key===r.rough)+'">'+esc(x.name)+'</button>').join('')+'</div>':'')+'<p class="zNote">'+(aiStep?'「剧本讨论」和「转换分镜」共用这一个选择。':'「文字处理」「智能调色」「撰写模型」共用这一个选择，改一处，三处都变。「剧本」那一步单独选。参考图调色和氛围用 '+esc(r.draws)+' 画。')+'</p>'+(r.skills?.bad.length?'<p class="sub">有 '+r.skills.bad.length+' 个 skill 没装过去：'+esc(r.skills.bad.join('、'))+'</p>':'')
  drawModels()
 }catch(e){el.textContent=e.message}
}
// 每个 AI 各记各的模型
async function drawModels(){
 const box=$('#aiPanel .models');if(!box)return
 const r=await ask('shell/models',{step:aiStep}).catch(()=>null);if(!box.isConnected)return
 if(r)spread(r);if(!r){box.innerHTML='<div class="none">没有读到，关掉再打开试试</div>';return}
 box.innerHTML=r.all.map(m=>'<button role="radio" data-model="'+esc(m.key)+'" aria-checked="'+(m.key===r.now)+'"><span>'+esc(m.name)+'</span>'+ico('check')+'</button>').join('')
 box.querySelector('[aria-checked=true]')?.scrollIntoView({block:'nearest'})
}
$('#aiPanel').onclick=async e=>{
 const b=e.target.closest('button');if(!b||b.getAttribute('aria-checked')==='true')return
 try{
  if(b.dataset.login)return void await login(b.dataset.login)
  if('more' in b.dataset){closePanels();return void await zimuSettings.open('kit')}
  if(b.dataset.rough){await ask('shell/ai',{step:aiStep,rough:b.dataset.rough});for(const x of $('#aiPanel').querySelectorAll('[data-rough]'))x.setAttribute('aria-checked',x===b);return toast('预演分镜改用 '+b.textContent+' 画')}
  if(b.dataset.ai){await drawAI(b.dataset.ai);return void await drawAccounts()}
  const r=await ask('shell/ai',{step:aiStep,model:b.dataset.model});spread(r);toast('已换成 '+b.textContent+'，下一次写就用它')
  for(const x of $('#aiPanel').querySelectorAll('[data-model]'))x.setAttribute('aria-checked',x===b)
 }catch(x){fail(x)}
}
async function login(who){await ask('shell/login',{who});toast('已打开登录窗口，在浏览器里点同意就行，登录好这里会自动变绿。');watchLogin(who)}
const accountRow=a=>'<div class="account'+(a.ok?' ok':a.idle?' idle':'')+'"><span><b>'+esc(a.name)+'</b><small>'+esc(a.text)+'</small></span>'+(!a.ok&&a.login?'<button class="soft" data-login="'+a.login+'">去登录</button>':'')+'</div>'
// 点了「去登录」以后自己盯着，登录好就变绿，不用回来点检查
async function watchLogin(who){
 const turn=watchLogin.turn=(watchLogin.turn||0)+1
 for(let i=0;i<60&&turn===watchLogin.turn;i++){
  await sleep(4000);if($('#taskPanel').hidden&&$('#aiPanel').hidden)continue
  const rows=await drawAccounts(true);if(rows?.find(a=>a.login===who)?.ok){toast('登录好了，可以用了');return}
 }
}
async function drawAccounts(force){
 const el=$('#taskPanel .accounts')
 try{
  const rows=await ask('shell/accounts',{force}),now=$('#aiPanel [data-ai][aria-checked=true]')?.dataset.ai,need=rows.find(a=>a.login===now&&!a.ok),tip=$('#aiPanel .aiLogin')
  if(tip)tip.innerHTML=need?accountRow({...need,idle:false}):'';if(el)el.innerHTML=rows.map(accountRow).join('');return rows
 }catch(e){if(el)el.textContent=e.message}
}
$('#tasks').onclick=()=>{
 const el=$('#taskPanel');el.innerHTML='<h2>全部任务</h2><p class="sub">关掉窗口也会继续做，做好自动收回。</p><div class="body"></div><h3>账号</h3><div class="accounts"><small>正在查看登录状态</small></div><div class="foot"><button class="soft" data-out>打开项目文件夹</button><button class="soft" data-again>重新检查账号</button></div>'
 el.onclick=async e=>{
  const b=e.target.closest('button');if(!b)return
  try{
   if(b.dataset.look){const s=await ask('shell/look',{id:b.dataset.look});toast(s==='完成'?'找到了，会自动放回分镜':'还没有找到。可以过一会儿再看，或重新画一次。');await poll()}
   if(b.dataset.dir)await ask('shell/jobFolder',{id:b.dataset.dir})
   if(b.dataset.login)await login(b.dataset.login)
   if('out' in b.dataset)await openFolder()
   if('again' in b.dataset)await drawAccounts(true)
  }catch(x){fail(x)}
 }
 if(openPanel('#taskPanel','#tasks')){drawTasks();drawAccounts()}
}
async function poll(){
 jobs=await ask('shell/jobs');const n=jobs.filter(j=>LIVE.includes(j.state)||j.state==='待核对').length
 $('#taskCount').hidden=!n;$('#taskCount').textContent=n
 for(const j of jobs)if(!LIVE.includes(j.state)&&!seen.has(j.id)){
  seen.add(j.id);if(first)continue
  clearTimeout(poll.q);poll.q=setTimeout(()=>zimuQuota.read(),3000) // 刚用过，额度变了
 }
 first=false;drawTasks();if(jobs.length!==poll.n||n!==poll.live){poll.n=jobs.length;poll.live=n;refresh()}
}
;(async function loop(){for(;;){try{await poll()}catch{}await sleep(jobs.some(j=>LIVE.includes(j.state))?1200:3500)}})()

$('#stages').onclick=e=>{const b=e.target.closest('[data-sight]');if(b)pickSight(+b.dataset.sight)}
addEventListener('keydown',e=>{if(e.key==='Escape')closePanels();if(e.metaKey&&e.key>='1'&&e.key<='4'){e.preventDefault();pickSight(e.key-1)}})

;(async()=>{
 if(window.webkit?.messageHandlers?.zimuWindow)root.classList.add('native')
 if(document.readyState!=='complete')await new Promise(r=>addEventListener('load',r)) // 等设置、菜单这几个脚本都就位
 db=await ask('projects/list');gating=false;look=db.look||'auto';wear() // 项目列表读回来之前不许切换，否则会以为没有项目，又建出一个重复的
 const fresh=!db.items.length // 全新的电脑：先走完首次使用引导，再建第一个项目，然后才进工作台
 if(fresh){gating=true;paint();load('script').catch(()=>{});await zimuSettings.first();await firstProject()}
 else{paint();await go('script')}
 zimuQuota.read()
 zimuStart(fresh)
})().catch(fail)
// 抽屉刷新任务时只更新 .body。账号提示独立显示一次，避免每条旧记录都附带验证按钮。
;(()=>{
 const panel=$('#taskPanel'),tasksButton=$('#tasks')
 const showTasks=tasksButton.onclick,readAccounts=drawAccounts
 let pending=false,revision=0,checkedFailure=''
 function showStatus(status){
  const box=panel.querySelector('.googleCheck')
  if(!box||panel.hidden)return
  const {state,text}=status
  box.dataset.status=state
  box.hidden=false
  box.innerHTML='<span>'+esc(text)+'</span>'+
   (state==='verify'?'<button data-google="open">去验证</button>':'')+
   (state==='verify'||state==='unknown'?'<button class="soft" data-google="check">重新检查</button>':'')
 }
 tasksButton.onclick=function(e){
  showTasks.call(this,e)
  if(panel.hidden)return
  panel.scrollTop=0
  panel.querySelector('.sub')?.insertAdjacentHTML('afterend','<div class="googleCheck" role="status" hidden></div>')
  if(pending)showStatus({state:'checking',text:'正在检查Google账号…'})
 }
 drawAccounts=async function(force){
  const id=++revision,container=panel.querySelector('.accounts')
  const failure=jobs.find(j=>j.why==='当时Google账号需要验证')
  const rows=await readAccounts(force||!!(failure&&failure.id!==checkedFailure))
  if(id!==revision||pending||panel.hidden||!container?.isConnected)return rows
  if(rows&&failure)checkedFailure=failure.id
  const google=rows?.find(r=>r.google)
  if(google?.google==='verify'||google?.google==='unknown')showStatus({state:google.google,text:google.text})
  else if(google?.google==='ready'&&force)showStatus({state:'ready',text:'Google额度查询已通过，可以回到剧本重试'})
  else if(!rows)showStatus({state:'unknown',text:'未能检查Google账号'})
  else panel.querySelector('.googleCheck')?.setAttribute('hidden','')
  return rows
 }
 async function check(open){
  if(pending)return
  pending=true
  ++revision
  showStatus({state:'checking',text:'正在检查Google账号…'})
  try{
   const status=await ask('shell/verifyGoogle',{open})
   if(status.state==='ready'){
    status.text+='，可以回到剧本重试'
    const list=panel.querySelectorAll('.account')
    for(const row of list)if(row.querySelector('b')?.textContent.includes('Nano Banana')){
     row.classList.add('ok')
     row.querySelector('small').textContent='Google额度查询已通过'
     row.querySelector('[data-login]')?.remove()
    }
    ask('shell/quota',{force:true,only:'agy'}).then(()=>window.zimuQuota?.read()).catch(()=>{})
   }
   showStatus(status)
   if(panel.hidden)toast(status.text)
   return status
  }catch{
   const text='暂时无法检查Google账号，请稍后再试'
   showStatus({state:'unknown',text})
   if(panel.hidden)toast(text)
  }finally{pending=false}
 }
 panel.addEventListener('click',e=>{
  const button=e.target.closest('button[data-google]')
  if(button)check(button.dataset.google==='open')
 })
 window.zimuShell.verifyGoogle=()=>check(true)
})()
