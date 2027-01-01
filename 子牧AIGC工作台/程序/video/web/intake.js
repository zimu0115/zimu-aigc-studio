'use strict'
const studio={ai:null,next:'',loading:true,importing:false,analysis:new Map(),projectBusy:false}
const solo=(op,body={},pid=state.project)=>api('/api/intake/'+op,{...body,project:pid})
// The integrated app has a different native host. Import only files the user explicitly picked.
async function nativeStudioCall(op,opts={}){
 if(op==='copy'){
  try{await navigator.clipboard.writeText(opts.text);return}catch{}
  const field=document.createElement('textarea')
  field.value=opts.text
  const host=document.querySelector('dialog[open]')||document.body
  host.append(field);field.select()
  const ok=document.execCommand('copy');field.remove()
  if(!ok)throw Error('系统未允许复制，请选中文字复制。')
  return
 }
 if(op==='droppedPDF')return solo('script',{name:'剧本.pdf',data:opts.data})
 if(!['images','scripts','folder','audio'].includes(op))throw Error('请通过项目素材入口选择文件。')
 return new Promise((resolve,reject)=>{
  const picker=document.createElement('input')
  picker.type='file';picker.multiple=true
  if(op==='folder')picker.setAttribute('webkitdirectory','')
  else picker.accept=op==='scripts'?'.txt,.md,.doc,.docx,.rtf,.json,.fountain,.csv,.pdf,.srt':opts.group==='audio'?'.mp3,.wav':opts.imagesOnly?'image/*':'image/*,.mp3,.wav'
  picker.hidden=true
  const host=document.querySelector('dialog[open]')||document.body
  host.appendChild(picker)
  const done=files=>{picker.remove();resolve(files)}
  picker.addEventListener('change',()=>done([...picker.files]),{once:true})
  picker.addEventListener('cancel',()=>done([]),{once:true})
  try{picker.click()}catch(e){picker.remove();reject(e)}
 })
}
const intakePaths=new WeakMap()
async function readFolders(entries){
 const list=[]
 async function visit(e){
  if(e.name.startsWith('.')||/\.(app|bundle|framework|photoslibrary)$/i.test(e.name))return
  if(e.isFile){
   if(!assetSuffix.test(e.name))return
   const f=await new Promise((ok,no)=>e.file(ok,no))
   intakePaths.set(f,e.fullPath);list.push(f)
   if(list.length>4900)throw Error('文件过多，请按分集文件夹导入。')
   return
  }
  const reader=e.createReader()
  for(;;){const chunk=await new Promise((ok,no)=>reader.readEntries(ok,no));if(!chunk.length)break;for(const child of chunk)await visit(child)}
 }
 for(const e of entries)await visit(e)
 return list
}
const fileRoute=f=>intakePaths.get(f)||f.webkitRelativePath||f.name
// Folder review is local. File data is read only after selection.
const localCategory=new WeakMap()
function reviewDirectory(files,group,stamp){
 if(document.querySelector('#sheetQuestion:not(.zBye)'))return Promise.resolve([])
 const images=['person','scene','prop'],types=[...images,'audio']
 const list=files.filter(f=>!fileRoute(f).split('/').some(n=>n.startsWith('.')||/\.(app|bundle|framework|photoslibrary)$/i.test(n))&&assetSuffix.test(f.name)&&(!group||(/\.(mp3|wav)$/i.test(f.name)===(group==='audio'))))
 if(!list.length)return Promise.resolve([])
 if(list.length>4900)throw Error('文件过多，请按分集文件夹导入。')
 const normalized=s=>s.normalize('NFC').toLowerCase().replace(/\.[^.]+$/,'')
 const names=new Map()
 const sheets=new Set(list.filter(f=>/_人物四宫格\.[^.]+$/i.test(f.name)).map(f=>normalized(fileRoute(f)).replace(/_人物四宫格$/,'')))
 for(const f of list){const k=normalized(f.name);names.set(k,1+(names.get(k)||0))}
 const guess=f=>group||(/\.(mp3|wav)$/i.test(f.name)?'audio':/道具|物件|物品|产品|prop|product/i.test(fileRoute(f))?'prop':/场景|环境|房间|背景|布景|空镜|内景|外景|卧室|客厅|公园|酒店|scene|location|background/i.test(fileRoute(f))?'scene':'person')
 const known=new Set(state.assets.filter(a=>a.relay).map(a=>normalized(plain(a))))
 const rows=list.map((f,i)=>{
  const path=fileRoute(f),big=f.size>60*1024*1024||!f.size
  const head=/_正面肖像\.[^.]+$/i.test(f.name)&&sheets.has(normalized(path).replace(/_正面肖像$/,''))
  const draft=/试音|试听|未定稿|未确认|候选|草稿|工作稿|备选|调色前|(?:^|[\/_\- ])(?:draft|preview|temp)(?:[\/_\- .]|$)/i.test(path)
  const collision=names.get(normalized(f.name))>1||known.has(normalized(f.name))
  const warning=[big?'为空或超过60MB':'',draft?'像是试听稿或草稿':'',head?'同目录有四宫格':'',collision?'同名，请核对':''].filter(Boolean).join(' · ')
  return {i,f,path,big,warning,group:guess(f),on:!warning}
 })
 const parent=$('box'),owner=parent.open,q=document.createElement('dialog')
 q.id='sheetQuestion';q.className='directoryReview'
 q.setAttribute('aria-labelledby','dirTitle')
 q.innerHTML='<h2 id="dirTitle">选择要导入的参考资产</h2><p>只加入当前项目的视频工作稿。重名、疑似草稿和有对应四宫格的头肩图默认不选，内容相同的文件只存一份。'+(files.length>list.length?'已略过'+(files.length-list.length)+'个不适用文件。':'')+'</p><div class="dirCounts"></div><div class="dirs"></div><footer class="row"><button type="button" class="soft" id="dirNone">清空勾选</button><span class="grow"></span><button type="button" class="soft" id="dirCancel" autofocus>取消</button><button type="button" class="solid" id="dirYes">导入</button></footer>'
 const main=q.querySelector('.dirs'),ok=q.querySelector('#dirYes'),urls=new Map()
 function count(){
  const n=rows.filter(r=>r.on).length
  ok.disabled=!n;ok.textContent='导入所选'+n+'项'
  q.querySelector('.dirCounts').textContent=types.map(k=>typeName(k)+' '+rows.filter(r=>r.group===k&&r.on).length).join('　·　')
 }
 const thumb=el=>{
  const r=rows[+el.dataset.thumb]
  if(r.big)return
  if(!urls.has(r.i))urls.set(r.i,URL.createObjectURL(r.f))
  el.src=urls.get(r.i)
 }
 const observer=new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){observer.unobserve(e.target);thumb(e.target)}},{root:main,rootMargin:'100px'})
 function paintRows(){
  const top=main.scrollTop
  observer.disconnect()
  main.innerHTML=types.map(k=>{
   const all=rows.filter(r=>r.group===k)
   if(!all.length)return ''
   return '<details open><summary>'+typeName(k)+' · '+all.length+'</summary>'+all.map(r=>{
    const disabled=r.big?'disabled':''
    const opts=group||k==='audio'?typeName(k):'<select aria-label="资产类型" data-row="'+r.i+'">'+images.map(v=>'<option value="'+v+'" '+(v===k?'selected':'')+'>'+typeName(v)+'</option>').join('')+'</select>'
    return '<div class="dirLine"><label><input type="checkbox" data-row="'+r.i+'" '+disabled+(r.on?' checked':'')+'>'+(k==='audio'?ico('voice'):'<img alt="" data-thumb="'+r.i+'">')+'<span><b>'+esc(r.f.name)+'</b><small>'+esc(r.path)+'</small>'+(r.warning?'<strong>'+esc(r.warning)+'</strong>':'')+'</span></label>'+opts+'</div>'
   }).join('')+'</details>'
  }).join('')
  main.scrollTop=top
  for(const el of main.querySelectorAll('img'))observer.observe(el)
  count()
 }
 main.onchange=e=>{
  const r=rows[+e.target.dataset.row];if(!r||r.big)return
  if(e.target.type==='checkbox'){r.on=e.target.checked;count()}
  else if(e.target.tagName==='SELECT'&&images.includes(e.target.value)){r.group=e.target.value;paintRows()}
 }
 return new Promise(resolve=>{
  const cancel=()=>q.close('cancel')
  if(owner)parent.addEventListener('close',cancel,{once:true})
  q.addEventListener('close',()=>{
   parent.removeEventListener('close',cancel);observer.disconnect()
   for(const url of urls.values())URL.revokeObjectURL(url)
   q.remove()
   const use=q.returnValue==='ok'&&inHere(stamp)&&(!owner||parent.open)
   resolve(use?rows.filter(r=>r.on&&!r.big).map(r=>{localCategory.set(r.f,r.group);return r.f}):[])
  },{once:true})
  q.querySelector('#dirNone').onclick=()=>{rows.forEach(r=>r.on=false);paintRows()}
  q.querySelector('#dirCancel').onclick=cancel
  ok.onclick=()=>q.close('ok')
  document.body.append(q);q.showModal();paintRows()
 })
}


const stash=(name,id=state.project)=>'clip:'+id+':'+name
const getTemp=(name,def='',id=state.project)=>localStorage.getItem(stash(name,id))??def
const putTemp=(name,value,id=state.project)=>value==null?localStorage.removeItem(stash(name,id)):localStorage.setItem(stash(name,id),value)
window.flushStudio=async()=>{
 persist()
 if(await localStorage.flush?.()===false)throw Error('保存未成功，请检查磁盘空间。')
}

let skillRequest=0
async function skillMenu(model='',from=null){
 const selected=profile?.choices?.length&&(profile.choices.find(c=>c.model===model)||lastPick())
 if(!selected)return toast('请先选择视频模型。')
 const stamp=ownerStamp(),ticket=++skillRequest
 const d=await api('/api/writer/open',{project:stamp.project,provider:'libtv',libtvModel:selected.model})
 if(!inHere(stamp)||ticket!==skillRequest||from&&from!==$('targetPick'))return
 const current=d.profile,skills=current.skills.filter(x=>/video|prompt|kling|wan|seedance|motion|vidu|magi/i.test(x)||x===current.skill)
 modal('视频模型与Skill',`<section class="pad setupCard">
 <label for="targetPick">视频模型<select id="targetPick">${profile.choices.map(x=>`<option value="${esc(x.model)}" ${x.model===selected.model?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label>
 <label for="chooseSkill">写提示词的规则<select id="chooseSkill" ${skills.length?'':'disabled'}>${skills.map(x=>`<option value="${esc(x)}" ${x===current.skill?'selected':''}>${esc(x)}</option>`).join('')||'<option value="">没有可用的规则</option>'}</select></label>
 </section><p class="sCaption">默认随视频模型自动匹配。手动选择后，本工作台里的同款模型都会沿用这套规则。写提示词时，规则正文和说明会一起发给写提示词的 AI。</p>`,
 btn('autoSkill','恢复自动匹配','dim')+'<span class="grow"></span>'+btn('close','取消','soft')+btn('saveSkill','应用规则','solid','',!skills.length),'skillDialog')
 const pick=$('targetPick')
 pick.onchange=()=>act(null,async()=>{
  const previous=selected.model
  for(const el of [pick,$('chooseSkill'),...$('box').querySelectorAll('[data-act="autoSkill"],[data-act="saveSkill"]')])el.disabled=true
  try{await skillMenu(pick.value,pick)}finally{
   if(pick===$('targetPick')){
    pick.value=previous;pick.disabled=false;$('chooseSkill').disabled=!skills.length
    $('box').querySelector('[data-act="autoSkill"]').disabled=false
    $('box').querySelector('[data-act="saveSkill"]').disabled=!skills.length
   }else $('targetPick')?.focus({preventScroll:true})
  }
 })
}
async function bindSkill(reset){
 const pick=$('targetPick'),target=profile.choices.find(c=>c.model===pick.value),stamp=ownerStamp()
 if(!target||pick.disabled)return
 const skill=$('chooseSkill').value;if(!reset&&!skill)return
 pick.disabled=true;$('chooseSkill').disabled=true
 try{
  await api('/api/writer/'+(reset?'unbind':'bind'),{project:stamp.project,provider:'libtv',libtvModel:target.model,key:target.key,skill})
  if(!inHere(stamp))return
  aimSet(target.model)
  if(pick===$('targetPick'))close()
  await openProfile();paint();toast(reset?'已恢复模型自动匹配':'规则换好了')
 }finally{if(pick===$('targetPick')){pick.disabled=false;$('chooseSkill').disabled=!skill}}
}
let readsAI=0
async function readSelectedAI(){
 const n=++readsAI,ai=await solo('ai')
 if(n===readsAI)studio.ai=ai
 return ai
}
const startupOption=()=>toast('请先从左上角打开项目。')
function paintIntake(){
 const host=$('insertTools')
 host.hidden=desk!=='prompt'||!state.project||!ctx
 if(host.hidden)return
 const busy=studio.analysis.has(state.project)
 const status=busy?btn('waitMatch','<i class="spin"></i>正在自动分段'):getTemp('review')?btn('reviewResume',ico('view')+'查看分段预览'):''
 // 已采用的剧本直接进入整稿切分，预览和后台任务仍有各自的续办入口。
 const entry=plan.parts.length
  ?btn('cut',ico('scissors')+'调整全剧分段','','打开整份剧本，手动拆分、合并或重新分段')+status
  :status||btn('go:script',ico('doc')+'从剧本页开始')+btn('source',ico('plus')+'添加剧本')
 put(host,entry+btn('assets',ico('folder')+'参考资产','','管理本机已导入的素材'))
}
async function importBoards(){
 const p=part(),origin=ownerStamp()
 if(!p||p.done||held(p))return toast('请先打开可以编辑的段落。')
 const list=await nativeStudioCall('images',{imagesOnly:true})
 if(!list?.length||!inHere(origin)||part()!==p)return
 const got={items:[],failed:0}
 for(const [index,f] of list.entries()){
  if(!inHere(origin)||p!==part())return
  if(f.size>60*1024*1024){got.failed++;continue}
  const result=await solo('boards',{name:f.name,index:index+1,data:await fileBase64(f)},origin.project)
  got.items.push(...result.items)
 }
 if(!inHere(origin)||part()!==p)return
 p.shotBoards=[...new Map([...(p.shotBoards||[]),...got.items].map(t=>[t.key,t])).values()]
 touch(p)
 if(got.failed)toast(got.failed+'份文件不能作为预演图，请选择图片。')
}

// 每次导入都绑定到项目编号。草稿与当前方案分开，预览确定前不改已写内容。
let intake=null,selectionBox=null,review=null
const inHere=o=>o&&o.project===state.project&&o.epoch===state.epoch
const ownerStamp=()=>({project:state.project,epoch:state.epoch})
const hasScene=p=>p.items.some(t=>t.group==='scene'&&usable(t))

// 未手动选择时跟随本段可用场景图。人物、道具和音色不影响文字描述。
const sceneTextOn=p=>p.sceneTextEnabled??!hasScene(p)
function sceneCard(p,lock){
 const enabled=sceneTextOn(p),photo=hasScene(p)
 return `<div class="sceneControl"><label for="sceneToggle">文字描述</label>
 <span class="grow"></span><input type="checkbox" id="sceneToggle" role="switch" ${enabled?'checked':''} ${lock?'disabled':''}></div>
 <p class="sceneHelp">${enabled?(photo?'场景图和文字一起用于提示词':'用文字描述本段场景'):(photo?'仅使用场景图，已保留文字':'文字已保留，不参与本段提示词')}</p>
 ${enabled?`<div class="sceneEditor">
 <input id="sceneName" maxlength="100" placeholder="场景名称" aria-label="场景名称" ${lock?'readonly':''}>
 <textarea id="sceneWords" rows="4" maxlength="2000" placeholder="填写空间、光线和环境细节，留空时由AI根据剧本补充。" aria-label="场景文字描述" ${lock?'readonly':''}></textarea>
 <div class="sceneTools">${btn('sceneFile:sceneWords',ico('import')+'导入描述','tiny soft','追加文件里的文字',lock)}${btn('syncScene','同步到同名场景','tiny soft','同步到可编辑的同名段落，保留各段开关',lock)}</div></div>`:''}
 ${p.savedScenes?.some(t=>t.group==='scene'&&usable(t))&&!photo?btn('usePhoto','恢复场景图','tiny soft','',lock):''}`
}
function updateScenePane(p,lock){
 const host=$('locationPane')
 if(host._part!==p){host._part=p;host._html=null}
 put(host,sceneCard(p,lock))
 const toggle=$('sceneToggle')
 toggle.onchange=()=>{
  if(p!==part()||p.done||pending(p))return
  p.sceneTextEnabled=toggle.checked
  if(written(p))p.stale=true
  touch(p)
 }
 const name=$('sceneName'),words=$('sceneWords')
 if(!words)return
 // 定时刷新进度不能重建正在输入的文本框。
 if(document.activeElement!==name&&name.value!==(p.placeTitle||''))name.value=p.placeTitle||''
 if(document.activeElement!==words&&words.value!==(p.location||''))words.value=p.location||''
 name.oninput=words.oninput=()=>{
  if(p!==part()||p.done||pending(p))return
  p.placeTitle=name.value
  p.location=words.value;p.sceneHand=true
  if(written(p))p.stale=true
  touch(p)
 }
}
async function syncScene(){
 const p=part(),name=p?.placeTitle?.trim()
 if(!p||pending(p)||p.done)return
 if(!name||!p.location?.trim())return toast('请先填写场景名称和描述。')
 const targets=plan.parts.filter(x=>x!==p&&!held(x)&&!x.done&&!x.sceneHand&&x.placeTitle?.trim()===name&&x.location!==p.location)
 if(!targets.length)return toast('没有需要同步的同名场景。')
 const source=p.location,stamp=ownerStamp(),before=targets.map(t=>t.location)
 if(!await confirmSheet('同步同名场景说明？','仅更新第'+targets.map(x=>plan.parts.indexOf(x)+1).join('、')+'段，跳过手改、定稿和正在生成的段落。','同步'))return
 if(!inHere(stamp)||p!==part()||p.location!==source||targets.some((t,i)=>!plan.parts.includes(t)||t.location!==before[i]||t.sceneHand||t.done||held(t)))return toast('段落有变化，请重新确认。')
 for(const x of targets){
  x.location=p.location
  if(sceneTextOn(x)&&written(x))x.stale=true
  x.revision++
 }
 persist();paint();toast('已同步到另外'+targets.length+'段，各段开关保持不变。')
}
function onlyWords(people=false){
 const p=part();if(!p||p.done||pending(p))return
 const keep=t=>people?t.group==='person':t.group!=='scene'
 const old=p.items.filter(t=>!keep(t))
 if(old.length)p.savedScenes=[...new Map([...(p.savedScenes||[]),...old].map(t=>[t.id,t])).values()]
 if(people){p.peopleOnly=true;p.sceneTextEnabled=true}
 p.textScene=true;changeItems(p,p.items.filter(keep))
 if(people)toast('本段只采用人物参考，场景按文字描述。其他资产仍在项目中。')
}
function usePhoto(){
 const p=part();if(!p||p.done||pending(p))return
 const hidden=(p.savedScenes||[]).filter(t=>t.group==='scene'&&usable(t))
 if(!hasScene(p)&&hidden.length){changeItems(p,[...p.items,...hidden]);return}
 openInlineAssets('scene')
}

// 新剧本只有一个草稿。旧版同时留有两份时，先续写其中一份，另一份不覆盖。
// 删除范围按正在操作的剧本确定。预览与原稿一起移除，避免下次导入续写旧文。
let scriptUndo=null
const meaningfulDraft=d=>!!(d&&(d.text?.trim()||d.scene?.trim()||d.ids?.size||d.ids?.length))
window.scriptFooterActions=cls=>cls==='matchDialog'?btn('reviewReturn',ico('undo')+'返回导入','reviewBack'):''
const localKey=o=>o.item?(o.mode==='edit'?'partDraft':'manualDraft')+o.item:o.legacy?'manualDraft':'sourceDraft'
function readIntakeDraft(key){
 try{
  const d=JSON.parse(getTemp(key,'null'))
  if(d&&typeof d.text==='string'&&Array.isArray(d.ids))return d
 }catch{}
 return null
}
function rememberIntake(){
 if(!inHere(intake))return
 if($('scriptInput'))intake.text=$('scriptInput').value
 if($('onlyPeople'))intake.people=$('onlyPeople').checked
 if($('vision'))intake.vision=$('vision').checked
 // 分段选择只在本次导入期间保留，重开草稿统一从AI自动分段开始。
 const {mode,item,original,text,scene,placeTitle,people,vision,ids}=intake
 putTemp(localKey(intake),JSON.stringify({mode,item,original,text,scene,placeTitle,people,vision,ids:[...ids]}))
}
function showPromptDesk(){
 if(desk==='prompt')return
 desk='prompt';tell({editingProject:state.project})
}
function reviewImport(mode,resumeLegacy){
 if(!state.project)return startupOption()
 if(!ctx)return toast('请等项目打开。')
 if(studio.analysis.has(state.project))return toast('本项目正在分析，可以先查看其他段落。')
 if(mode==='current'||mode==='edit'){
  if(!part()||removalBusy(part()))return toast('这段正在写提示词或生成视频，请等任务结束。')
  if(mode==='current'&&part().done)return toast('请先解除本段定稿。')
 }
 const p=['current','edit'].includes(mode)?part():null
 const waiting=JSON.parse(getTemp('review','null'))
 if(waiting&&mode==='current')return resumeReview()
 if(waiting&&p&&waiting.replace===p.id)return toast('这段有未处理的预览，请先点左下角「查看分段预览」。')
 const selected=p?[...p.items,...(p.peopleOnly?(p.savedScenes||[]).filter(usable):[])]:[]
 const ids=selected.map(t=>t.id)
 // 尚未采用的预览占用自己的草稿，仍允许另加一段。
 const pendingKey=waiting&&!waiting.replace?(waiting.legacy?'manualDraft':'sourceDraft'):''
 const old=!p&&readIntakeDraft('manualDraft'),whole=!p&&readIntakeDraft('sourceDraft')
 const meaningful=meaningfulDraft
 const legacy=!p&&(resumeLegacy??(pendingKey?pendingKey==='sourceDraft':!meaningful(whole)&&meaningful(old)))
 const last=p?(mode==='edit'&&readIntakeDraft(localKey({mode,item:p.id})))||readIntakeDraft('manualDraft'+p.id):legacy?old:whole
 const canResume=last&&(!p||last.original===p.text&&last.mode===mode)
 intake={...ownerStamp(),mode,item:p?.id||'',original:p?.text||'',legacy,
  ids:new Set(ids),text:p?.text||'',scene:p?.location||'',placeTitle:p?.placeTitle||'',people:!!p?.peopleOnly,vision:true,method:'ai'}
 if(canResume){
  intake.text=last.text;intake.scene=last.scene||'';intake.people=!!last.people;intake.vision=last.vision!==false
  intake.ids=new Set(last.ids.filter(id=>asset(id)))
 }
 if(mode==='edit')return writeScript()
 showIntake()
}

function assetOption(id,title,help,on){
 return `<label class="sheetOption" for="${id}" title="${esc(help)}"><span>${esc(title)}</span><input id="${id}" type="checkbox" role="switch" aria-label="${esc(help)}" ${on?'checked':''}></label>`
}
function intakeSummary(){
 const lookup=new Map(state.assets.map(a=>[a.id,a]))
 const list=[...intake.ids].map(id=>lookup.get(id)).filter(Boolean),n=list.length
 const add=btn('intakePics',ico('picture')+'导入图片','chic','导入参考图片')+btn('intakeFolder',ico('folder')+'导入文件夹','chic')
 const top=`<div class="padTitle"><h3>${ico('layers')}参考资产<small>${n?n+'份':'选填'}</small></h3>
  <div class="assetOptions">
   ${assetOption('vision','AI看图','让AI看图匹配，关闭后只按名称和分类匹配',intake.vision)}
   ${assetOption('onlyPeople','仅人物','只保留人物参考，场景用文字描述',intake.people)}
  </div></div>`
 if(!n)return top+`<div id="dropLine" class="assetDrop">
   <div class="dropHero"><span class="vArt">${artIcon('library')}</span><div><b>拖入或粘贴参考图</b><small>没有图片也可以只用剧本</small></div></div>
   <div class="dropActions">${add}</div>
   <small class="dropPaste">也可以拖入图片或按⌘V粘贴</small>
  </div><div class="scriptBase refBase">没有场景图时，可以用文字描述场景</div>`
 const cells=list.slice(0,intake.visibleRefs||48).map(a=>btn('deselect:'+a.id,picture(a)+'<span>'+ico('close')+'</span>','preview dropCell','移出本次选择 · '+plain(a))).join('')
 return top+`<div id="dropLine" class="assetDrop hasRefs"><div class="refStrip scroll">${cells}${n>(intake.visibleRefs||48)?btn('moreRefs','+'+(n-(intake.visibleRefs||48)),'moreReferences','在这里展开其余参考资产'):''}</div><div class="dropActions">${add}</div></div>`
}
function redrawIntakeAssets(){
 const zone=$('intakeSummary')
 if(!zone)return
 zone.innerHTML=intakeSummary()
 updateIntakeOptions()
}
let savedLabelTimer=0,saveTicket=0
function updateIntakeState(changed=true){
 if(!inHere(intake)||!$('draftLabel'))return
 if(changed)rememberIntake()
 const n=intake.text.trim().length,over=n>300000
 $('textCount').textContent=n.toLocaleString('zh-CN')+'字'
 $('textCount').classList.toggle('exceeded',over)
 $('scriptInput')?.setAttribute('aria-invalid',String(over))
 for(const b of $('box').querySelectorAll('[data-act="manualSave"],[data-act="matchAsk"],[data-act="localSplit"]'))b.disabled=!n||over||studio.importing
 const message=$('draftLabel')
 if(changed){
  clearTimeout(savedLabelTimer)
  const mine=++saveTicket
  message.textContent='正在暂存…'
  savedLabelTimer=setTimeout(async()=>{
   const ok=await localStorage.flush?.()
   if(mine===saveTicket&&message.isConnected)message.textContent=ok===false?'暂存失败，请保留原文':'草稿已暂存'
  },520)
 }
 if(over){clearTimeout(savedLabelTimer);message.textContent='超过30万字，请按集导入'}
}
async function keepIntake(){
 const form=$('draftLabel')
 rememberIntake()
 if(await localStorage.flush?.()===false)throw Error('暂存失败，请先复制文案。')
 if(form?.isConnected){close();toast('已暂存，再次打开可继续编辑。')}
}
const draftStatus=()=>`<span class="formStatus grow truncate" id="draftLabel" role="status"></span>`

// 只有书写页有可输入的剧本框。返回时保留原文、参考图和处理方式。
function writeScript(){
 const o=intake
 if(!inHere(o))return
 const edit=o.mode==='edit'
 if(!edit){
  if(!$('intakeSummary'))return
  rememberIntake()
 }
 const title=edit?'编辑本段 · 第'+(active+1)+'段':o.text.trim()?'编辑剧本':'手动写剧本'
 const hint=edit?(part().done?'修改后需重新定稿本段提示词，已有视频保留。':'只修改本段文字，其他段落和分段位置不变。'):'⌘↩︎ 完成编辑'
 const submit=edit?btn('finishScript','保存本段','solid','只应用到当前段落（⌘↩︎）'):btn('finishScript','完成编辑','solid','返回剧本与参考资产（⌘↩︎）')
 modal(title,`<section class="pad writingPage">
  <textarea id="scriptInput" class="plainEditor" aria-label="剧本正文" aria-describedby="textCount" spellcheck="false" placeholder="在这里写下剧本，或粘贴已有的文字…"></textarea>
  <div class="scriptBase"><span>${hint}</span><span id="textCount"></span></div>
 </section>`,btn('keepIntake','暂存并关闭','soft')+draftStatus()+submit,'writingDialog',edit?null:finishScript)
 const input=$('scriptInput')
 input.value=o.text
 input.oninput=()=>updateIntakeState()
 updateIntakeState(false)
 input.focus({preventScroll:true})
 if(edit&&o.text!==o.original)$('draftLabel').textContent='已载入本段草稿'
 const end=edit?0:o.text.length
 input.setSelectionRange(end,end)
 input.scrollTop=edit?0:input.scrollHeight
}
async function savePartText(o){
 const p=part(),text=o.text.trim()
 if(!text||text.length>300000)return toast('请输入1到30万字的本段剧本。')
 const valid=()=>inHere(o)&&intake===o&&$('scriptInput')&&p===part()&&p?.id===o.item&&p.text===o.original&&!removalBusy(p)
 if(!valid())return toast('段落状态已变化，请重新打开编辑。')
 if(text===p.text.trim()){putTemp(localKey(o),null);close();return}
 if(p.done&&!await confirmSheet('保存本段修改？','只取消本段提示词的定稿。原提示词、参考资产和已生成的视频都会保留。','保存并取消本段定稿'))return
 if(!valid())return toast('段落状态已变化，请重新打开编辑。')
 p.text=text
 p.revision++
 p.done=false
 if(written(p))p.stale=true
 putTemp(localKey(o),null)
 intake=null
 close()
 return savePartList(written(p)?'本段已更新，请核对或重写本段提示词。':'本段剧本已更新。')
}
function finishScript(){
 if(!inHere(intake)||!$('scriptInput'))return
 rememberIntake()
 if(intake.mode==='edit')return savePartText(intake)
 showIntake()
 updateIntakeState()
 $('box').querySelector('[data-act="writeScript"]')?.focus({preventScroll:true})
}
function updateIntakeOptions(){
 const o=intake
 if(!$('intakeSummary')||!inHere(o))return
 const single=o.method==='single',ai=o.method==='ai'
 const hasImage=[...o.ids].some(id=>asset(id)?.mediaType==='image'&&(!o.people||P.group(asset(id))==='person'))
 const note=$('splitNote')
 const waiting=!single&&!!getTemp('review')
 note.textContent=waiting?'请先处理暂存的分段预览，再开始新的分段。':
  single&&o.item?'只更新当前段落，保留原有分段。':
  single?'整份剧本作为一段添加，可在主页面写提示词。':
  ai?'AI按剧情和模型时长分段，确认后开始。':
  '在本机按镜头标记或自然段切分，不调用AI。'
 for(const id of ['onlyPeople','vision'])$(id).oninput=()=>{updateIntakeState();updateIntakeOptions()}
 $('onlyPeople').closest('label').hidden=!o.ids.size||!o.text.trim()
 $('vision').closest('label').hidden=!ai||!hasImage||!o.text.trim()
 const action=waiting?btn('reviewResume',ico('view')+'查看分段预览','solid'):
  single?btn('manualSave',o.item?'应用修改':'添加这一段','solid','⌘↩︎'):
  ai?btn('matchAsk',ico('spark')+'AI自动分段','solid','确认使用的AI和发送范围后开始分段'):btn('localSplit','预览分段','solid')
 put($('intakeSubmit'),action)
 updateIntakeState(false)
}
function showIntake(){
 const o=intake
 if(!inHere(o))return
 const current=o.mode==='current',ready=!!o.text.trim()
 if(!['single','local','ai'].includes(o.method)||(current&&o.method==='single'))o.method='ai'
 const choice=(value,label)=>`<label class="splitChoice ${value==='single'?'singleChoice':''}"><input type="radio" name="splitMethod" value="${value}" ${o.method===value?'checked':''}><span>${label}</span></label>`
 const picker=`<div class="modeRow" role="radiogroup" aria-label="分段模式" aria-describedby="splitNote">
    <div class="splitPair">${choice('ai','AI自动分段')}${choice('local','本地分段')}</div>
    ${current?'':choice('single','不分段')}
   </div>`
 const title=current?'重新匹配这一段':'添加剧本'
 const write=btn('writeScript',ico('pen')+(ready?'编辑':'手动写剧本'),'chic','打开整页编辑器')
 const pick=btn('readFile',ico('import')+(ready?'追加文件':'导入剧本'),ready?'chic':'chic primaryFile','可选择多份文件，按顺序追加')
 const settings=`${picker}
  <p id="splitNote" class="sCaption" aria-live="polite"></p>`
 modal(title,`<div class="intakeForm${ready?'':' isEmpty'}">
   <section class="pad scriptPad">
    <div class="padTitle"><h3>${ico('doc')}剧本</h3>${ready?`<div class="line">${write}${pick}</div>`:''}</div>
    ${ready?`<div class="scriptRead scroll copyable" tabindex="0" aria-label="剧本预览" id="scriptPreview"></div>`:
     `<div class="scriptVacant"><span class="vArt">${artIcon('script')}</span>
      <div class="scriptActions">${write}${pick}</div>
      <small>也可以按⌘V直接粘贴文字</small>
     </div>`}
    <div class="scriptBase"><span>${ready?'可继续追加多份文件':'支持TXT、Word、PDF、MD、JSON等'}</span><span id="textCount" ${ready?'':'hidden'}></span></div>
   </section>
   <div class="intakeSide"><section class="pad assetsPad" id="intakeSummary">${intakeSummary()}</section>
    <section class="pad settingPad">${settings}</section>
   </div>
  </div>`,
  btn('keepIntake','暂存并关闭','soft')+draftStatus()+`<span id="intakeSubmit" ${ready?'':'hidden'}></span>`,'sourceDialog')
 if(ready){
  $('scriptPreview').textContent=o.text
  if(o.text!==o.original)$('draftLabel').textContent='已载入草稿'
 }
 for(const mode of $('box').querySelectorAll('input[name="splitMethod"]')){
  mode.onchange=()=>{
   if(!mode.checked||intake!==o)return
   o.method=mode.value
   updateIntakeState()
   updateIntakeOptions()
  }
 }
 updateIntakeOptions()
}
$('box').addEventListener('keydown',e=>{
 if($('sheetQuestion')||!e.metaKey||e.key!=='Enter'||e.repeat||e.isComposing)return
 const save=$('box').querySelector('[data-act="finishScript"],#intakeSubmit:not([hidden]) [data-act="manualSave"]')
 if(save&&!save.disabled){e.preventDefault();save.click()}
})

// 读文件期间允许退出和切换项目，回执只写入当时的窗口。
async function readDocuments(origin,dropped){
 const stamp=ownerStamp(),inline=origin.id==='sceneWords',activePart=part()
 const alive=()=>inHere(stamp)&&origin.isConnected&&(inline?activePart===part()&&!pending(activePart)&&!activePart.done:$('box').open)
 const list=dropped||await nativeStudioCall('scripts')
 if(!list?.length)return
 const blocks=[]
 for(const x of list){
  if(!alive())return
  let d
  if(dropped||x instanceof File){
   if(x.size>60*1024*1024)throw Error('文件过大，建议分集导入。')
   const data=await fileBase64(x)
   if(!alive())return
   d=/\.pdf$/i.test(x.name)?await nativeStudioCall('droppedPDF',{data}):await solo('script',{name:x.name,data},stamp.project)
  }else d=x.text?x:await solo('script',{path:x.path},stamp.project)
  blocks.push(P.normalize(d.text,x.name||d.name))
 }
 if(alive())return blocks
}
async function readScriptFiles(dropped=null){
 const origin=$('intakeSummary')
 if(!origin||!inHere(intake))return
 const blocks=await readDocuments(origin,dropped)
 if(blocks&&origin===$('intakeSummary'))appendScript(blocks.join('\n\n'))
}
function appendScript(text){
 if(!inHere(intake)||!$('intakeSummary')||!text.trim())return
 const previous=intake.text
 const next=[previous.trim()?previous:'',text].filter(Boolean).join('\n\n')
 if(next.trim().length>300000)throw Error('超过30万字，请按集添加。原文已保留。')
 rememberIntake()
 intake.text=next
 showIntake()
 updateIntakeState()
 const preview=$('scriptPreview')
 if(previous.trim())preview.scrollTop=preview.scrollHeight
}
async function appendDocuments(id){
 const input=$(id)
 if(!input||input.readOnly||!['sceneWords','writeWish','reviewText'].includes(id))return
 const text=await readDocuments(input)
 if(!text||input!==$(id))return
 const value=[input.value,...text].filter(Boolean).join('\n\n')
 if(input.maxLength>0&&value.length>input.maxLength)throw Error('追加后超过'+input.maxLength+'字，请选一段较短的描述。原文已保留。')
 input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}))
 input.focus({preventScroll:true});input.scrollTop=input.scrollHeight
 toast('已追加'+text.length+'份文稿。')
}
function makeManual(){
 if(studio.importing)throw Error('请等资产导入完成再保存。')
 rememberIntake()
 const o=intake;if(!inHere(o))return
 if(o.text.trim().length>300000)throw Error('文案超过30万字，请分段导入。')
 const text=o.text.trim();if(!text)throw Error('请先填写剧本。')
 const p=o.item?plan.parts.find(p=>p.id===o.item):newPart(text)
 if(!p||pending(p)||busy(p)||p.done)throw Error('这段正在工作或已经定稿，请稍后再改。')
 const list=[...o.ids].map(asset).filter(Boolean).map(a=>P.ref(a,p.items.find(t=>t.id===a.id)?.group||P.group(a)))
 if(o.people)p.savedScenes=list.filter(t=>t.group!=='person')
 else if(p.peopleOnly)p.savedScenes=[]
 p.peopleOnly=!!o.people
 p.text=text;p.location=o.scene;p.intake='manual';p.manual=true;p.textScene=o.people||!list.some(t=>t.group==='scene')
 if(!o.item){
  if(plan.parts.length&&same(fullText())===same(text))throw Error('当前剧本已在项目里，请用「调整分段」。')
  plan.parts.push(p)
 }
 active=plan.parts.indexOf(p);plan.hand=true;plan.script=fullText()
 if(written(p)){p.stale=true;p.done=false}
 putTemp(localKey(o),null)
 showPromptDesk();close();changeItems(p,o.people?list.filter(t=>t.group==='person'):list);resetDesk();paint()
}
function assetTypeSelect(a,group){
 if(!a.importedHere)return '<small>项目定稿 · '+esc(typeName(group))+'</small>'
 if(group==='audio')return '<small>音色</small>'
 return `<select aria-label="资产类别" class="assetClass" aria-label="资产类别" data-editid="${a.id}">${TYPES.slice(0,3).map(([k,n])=>`<option value="${k}" ${k===group?'selected':''}>${n}</option>`).join('')}</select>`
}
function showAssets(back='shelf',filter=''){
 if(!state.project)return startupOption('shelf')
 if(studio.importing)return toast('请等本次导入完成。')
 const target=back==='part'?part():null
 selectionBox={...ownerStamp(),back,filter,q:'',target,changes:{},ids:new Set(target?target.items.map(x=>x.id):[])}
 renderAssets()
}

const assetImports=()=>{
 const k=selectionBox.filter,name=typeName(k)
 return btn('addFiles',ico(k==='audio'?'voice':'picture')+'导入'+(name||'资产'),'soft',name?'导入到'+name+'分类':'图片或音频')+btn('addDir',ico('folder')+'导入文件夹','soft',name?'将文件夹中的素材导入'+name+'分类':'按文件名称和目录自动分类')
}
function renderAssets(){
 const sel=selectionBox
 if(!inHere(sel))return
 const edit=sel.back!=='shelf'
 modal(edit?'选择参考资产':'参考资产',`<div class="libraryLayout">
  <aside class="assetNav"><div class="railCaption">资产分类</div><nav id="assetFilter" aria-label="按类别筛选"></nav></aside>
  <section class="libraryBody pad">
   <div class="pickerToolbar"><label class="filterField">${ico('search')}<input type="search" id="assetSearch" aria-label="搜索资产" placeholder="按名称或文件夹搜索" value="${esc(sel.q)}"></label>
    <div id="pickerActions" class="line">${assetImports()}</div></div>
   <div id="gridAssets" class="assetGrid scroll"></div>
  </section>
 </div>`,btn('cancelAssets',edit?'返回':'取消','dim')+`<span id="numSelected" class="sub grow" role="status"></span>`+
   (edit?btn('togglePageSelection','全选当前结果','soft'):'')+btn('useAssets',edit?'使用所选资产':'保存修改','solid'),'libraryDialog',cancelAssets)
 $('assetSearch').oninput=e=>{sel.q=e.target.value;paintGrid(true)}
 paintGrid()
}
function renderAssetNav(){
 const sel=selectionBox,all=finals()
 const categories=[['','全部资产','grid'],...TYPES]
 const buttons=categories.map(([k,n,g])=>{
  const count=k?all.filter(a=>infoFor(a).group===k).length:all.length
  return `<button type="button" data-act="filterAssets:${k}" aria-pressed="${k===sel.filter}">${ico(g)}<span class="grow">${n}</span><small>${count}</small></button>`
 }).join('')
 put($('assetFilter'),buttons)
}
function infoFor(a){
 const sel=selectionBox
 return sel.changes[a.id]||{id:a.id,group:sel.target?.items.find(t=>t.id===a.id)?.group||P.group(a),label:plain(a)}
}
function shownAssets(){
 const sel=selectionBox
 return stills().filter(a=>(!sel.filter||infoFor(a).group===sel.filter)&&[a.folder,infoFor(a).label].join(' ').toLowerCase().includes(sel.q.toLowerCase()))
}

function updateAssetActions(list=shownAssets()){
 const sel=selectionBox,edit=sel.back!=='shelf',n=sel.ids.size,dirty=Object.keys(sel.changes).length
 const visible=$('box').querySelector('[data-act="togglePageSelection"]')
 if(visible){
  visible.hidden=!list.length
  visible.textContent=list.length&&list.every(a=>sel.ids.has(a.id))?'取消全选':'全选当前结果'
 }
 $('numSelected').textContent=(edit?'已选'+n+'份':'共'+list.length+'份')+(dirty?' · '+dirty+'项修改会同步到项目':'')
 const use=$('box').querySelector('[data-act="useAssets"]')
 use.disabled=studio.importing||(!edit&&!dirty)||(edit&&!finals().length&&!n)
}
function paintGrid(reset=false){
 const sel=selectionBox,list=shownAssets(),all=sel.back==='shelf',grid=$('gridAssets'),empty=!finals().length
 renderAssetNav()
 const filtered=!!sel.q.trim(),noResults=filtered&&!list.length
 $('pickerActions').hidden=!list.length&&!filtered
 if(!$('pickerActions').hidden)$('pickerActions').innerHTML=assetImports()
 $('assetSearch').disabled=empty
 grid.classList.toggle('isEmpty',!list.length)
 grid.innerHTML=list.map(a=>{
  const info=infoFor(a),name=esc(info.label)
  return `<div class="assetChoice"><button type="button" class="preview" ${all?'':`aria-pressed="${sel.ids.has(a.id)}"`} title="${esc(a.folder||plain(a))}" aria-label="${all?'查看':'选择'}${name}" data-act="${all?'peekAsset':'selectAsset'}:${a.id}">${picture(a)}${all?'':`<b>${ico('check')}</b>`}</button><input aria-label="资产名称" class="assetTitle" value="${name}" data-editid="${a.id}" maxlength="85" ${a.importedHere?'':'readonly'}>${assetTypeSelect(a,info.group)}</div>`
 }).join('')||vacant(
  noResults?'search':sel.filter?signOf(sel.filter):'library',
  noResults?'没有匹配的资产':sel.filter?'还没有'+typeName(sel.filter)+'资产':'还没有参考资产',
  noResults?'试试其他名称，或清除筛选。':sel.filter==='audio'?'选择音频文件，或拖入已有的音色素材。':'拖入文件或粘贴图片，也可以一次导入整个文件夹。',
  noResults?btn('resetAssets','清除筛选','soft'):assetImports(),'small')
 if(reset)grid.scrollTop=0
 updateAssetActions(list)
}
function filterAssets(k){
 selectionBox.filter=k
 paintGrid(true)
}
function togglePageSelection(){
 const ids=selectionBox.ids,list=shownAssets(),clear=list.every(a=>ids.has(a.id))
 for(const a of list)clear?ids.delete(a.id):ids.add(a.id)
 paintGrid()
}
function selectAsset(id,b){
 const ids=selectionBox.ids
 ids.has(id)?ids.delete(id):ids.add(id)
 b.setAttribute('aria-pressed',ids.has(id));updateAssetActions()
}
async function cancelAssets(){
 const sel=selectionBox
 if(!inHere(sel))return close()
 if(studio.importing)return toast('正在导入参考资产，请稍候。')
 if(Object.keys(sel.changes).length){
  if(!await confirmSheet('放弃资产修改？','本次修改的名称和分类不会保存。已经导入的原文件会保留在参考资产中。','放弃修改',true)||sel!==selectionBox)return
 }
 close()
}
async function useAssets(){
 const sel=selectionBox;if(!inHere(sel))return
 if(studio.importing)throw Error('正在导入资产，请稍候。')
 const items=Object.values(sel.changes)
 if(items.length){
  await solo('tag',{items},sel.project);await library(true)
  if(!inHere(sel)||sel!==selectionBox||!$('gridAssets'))return
  for(const p of plan.parts)if(!p.done&&!pending(p)){
   for(const t of p.items){const x=sel.changes[t.id];if(x){if(x.group!==t.group&&written(p))p.stale=true;t.group=x.group;t.name=x.label}}
  }
  persist()
 }
 const next=[...sel.ids].map(asset).filter(Boolean).map(a=>P.ref(a,infoFor(a).group))
 if(sel.back==='part'){
  if(sel.target!==part()||pending(part())||part().done)throw Error('段落已变化，请重新选择。')
  changeItems(part(),next)
 }
 close();paint()
}
document.addEventListener('input',e=>{
 const b=e.target,id=b.dataset?.editid
 if(!id||!inHere(selectionBox)||!asset(id))return
 if(!asset(id)?.importedHere)return;const info=infoFor(asset(id));info[b.tagName==='INPUT'?'label':'group']=b.value
 selectionBox.changes[id]=info
 if(b.tagName==='SELECT'){renderAssetNav();if(selectionBox.filter)paintGrid()}
 updateAssetActions()
})
const fileBase64=file=>new Promise((resolve,reject)=>{const f=new FileReader();f.onload=()=>resolve(String(f.result).split(',')[1]);f.onerror=reject;f.readAsDataURL(file)})
async function receiveAssets(kind,files=null,category=''){
 if(studio.importing)return toast('上一批资产还在导入。')
 if(!state.project)return toast('请先新建一个项目。')
 const stamp=ownerStamp(),source=$('intakeSummary')||$('scriptInput')?intake:null,sel=$('gridAssets')?selectionBox:null
 if(source?.mode==='edit')return toast('请在主页面的「本段资产」中添加参考图。')
 if(source)rememberIntake()
 const pick=$('partPicker'),group=pick?.dataset.group||sel?.filter||category,at=pick&&part(),fix=pick&&fixing
 const direct=!source&&!sel&&part()&&desk==='prompt'&&!$('box').open?part():null
 if(direct&&category==='scene'&&files&&files.some(f=>/^audio\//.test(f.type)))return toast('请拖入场景图片。')
 if($('reviewText'))return toast('请先采用分段，再在主页面添加资产。')
 if(!pick&&!source&&!sel&&$('box').open)throw Error('请在剧本或段落的参考资产区导入。')
 if(direct&&(pending(direct)||direct.done))throw Error('先等提示词写完。已经定稿的，点「手动修改」解开再来。')
 let incoming=files||await nativeStudioCall(kind,{group,imagesOnly:!!(source||direct&&!files&&category!=='audio')})
 if(!incoming?.length||!inHere(stamp)||direct&&(direct!==part()||pending(direct)||direct.done))return
 if(source&&(source!==intake||!$('box').open||!$('draftLabel')))return
 if(kind==='folder'){
  const selected=await reviewDirectory(incoming,group,stamp)
  if(!selected.length||!inHere(stamp)||direct&&(direct!==part()||pending(direct)||direct.done)||studio.importing||source&&source!==intake||sel&&sel!==selectionBox)return
  incoming=selected
 }
 studio.importing=true;updateIntakeState(false);if(sel)updateAssetActions();const result=[],errors=[]
 try{
  toast('正在导入参考资产…')
  for(const file of incoming){
   try{
    {
      if(!inHere(stamp))break
      if(file.size>60*1024*1024)throw Error('文件超过60MB')
      const entry={name:file.name||'粘贴图片.png',folder:fileRoute(file).split('/').slice(0,-1).join('/'),data:await fileBase64(file)}
      if(group&&(group==='audio')!==/\.(mp3|wav)$/i.test(file.path||file.name||''))throw Error(group==='audio'?'请选择MP3或WAV音频。':'请选择图片文件。')
      result.push(await solo('add',{...entry,group:localCategory.get(file)||group},stamp.project))
    }
   }catch(e){errors.push(e.message)}
  }
  await library(true)
  if(!inHere(stamp))return
  const ids=[...new Set(result.map(x=>x.id))]
  if(pick&&pick===$('partPicker')&&part()===at){
   if(ids.length)picker(group,fix,picked)
  }
  else if(source&&source===intake){ids.forEach(id=>source.ids.add(id));if($('intakeSummary'))redrawIntakeAssets();if($('draftLabel'))updateIntakeState();else rememberIntake()}
  else if(sel&&sel===selectionBox&&$('gridAssets')){
   if(sel.back!=='shelf')ids.forEach(id=>sel.ids.add(id))
   sel.q='';if(!ids.some(id=>asset(id)&&infoFor(asset(id)).group===sel.filter))sel.filter=''
   renderAssets()
  }
  else if(direct&&direct===part()&&!pending(direct)&&!direct.done){
   const add=ids.filter(id=>!direct.items.some(t=>t.id===id)).map(asset).filter(Boolean).map(a=>P.ref(a,category||P.group(a)))
   const existing=direct.items.map(t=>category&&ids.includes(t.id)&&t.group!==category?{...t,group:category}:t)
   if(add.length||existing.some((t,i)=>t!==direct.items[i])){
    if(written(direct))direct.stale=true
    changeItems(direct,[...existing,...add])
   }
  }
  if(pick&&ids.length&&!finals(group).some(a=>ids.includes(a.id)))return toast('这些素材已在其他分类中，可在「参考资产」中调整。')
  const n=result.filter(x=>!x.existing).length
  toast('新增'+n+'份'+(result.length>n?'，复用'+(result.length-n)+'份':'')+(errors.length?'。'+errors.length+'份未导入，'+errors[0]:''),!!errors.length)
 }finally{studio.importing=false;updateIntakeState(false);if($('gridAssets'))updateAssetActions();paint()}
}
// 只在提示词页的分区内按落点分类，弹窗保留自己的导入目标。
const partGroupAt=target=>!$('box').open&&desk==='prompt'?target.closest?.('[data-asset-group]')?.dataset.assetGroup||'':''
document.addEventListener('paste',e=>{
 if(!state.project)return
 const list=[...(e.clipboardData?.files||[])].filter(f=>f.type.startsWith('image/'))
 if(document.querySelector('#sheetQuestion:not(.zBye)'))return
 if(list.length){
  const group=partGroupAt(e.target)
  e.preventDefault();act(null,()=>receiveAssets('images',list,group));return
 }
 if(e.target.closest('input,textarea,[contenteditable]')||$('sheetQuestion'))return
 const inside=$('box').open
 if(inside?!$('intakeSummary'):desk!=='prompt'||!ctx)return
 const text=e.clipboardData?.getData('text/plain')||''
 if(!text.trim())return
 e.preventDefault()
 act(null,()=>{
  if(!inside)reviewImport('whole')
  if($('box').open&&$('intakeSummary'))appendScript(text)
 })
})
// 拖动时只显示目标。松手后按真实文件重新判断，不以鼠标所在的卡片决定类型。
const scriptSuffix=/\.(md|markdown|txt|rtf|docx?|pdf|json|srt|csv|fountain)$/i
const assetSuffix=/\.(jpe?g|png|gif|webp|avif|heic|heif|tiff?|bmp|mp3|wav)$/i
function incomingKind(file){
 if(file.name&&scriptSuffix.test(file.name))return 'script'
 if(file.name&&assetSuffix.test(file.name))return 'asset'
 if(/^(image|audio)\//i.test(file.type))return 'asset'
 if(!file.name&&/^(text\/|application\/(pdf|json|rtf|msword|vnd.openxmlformats-officedocument.wordprocessingml.document)$)/i.test(file.type))return 'script'
 return 'unknown'
}
function batchKind(kinds){
 return kinds.length&&kinds.every(k=>k===kinds[0])?kinds[0]:'mixed'
}
let fileHover=null,leaveTimer,dropTarget=null
function showFileTarget(kind){
 const selector=kind==='script'?'.scriptPad':kind==='asset'||kind==='folder'?'.assetsPad,.libraryBody,#partPicker':''
 const target=selector&&$('box').open&&!$('sheetQuestion')?$('box').querySelector(selector):null
 if(target===dropTarget)return
 dropTarget?.classList.remove('fileTarget')
 dropTarget?.querySelector('.fileHint')?.remove()
 dropTarget=target
 if(!target)return
 target.classList.add('fileTarget')
 target.insertAdjacentHTML('beforeend','<div class="fileHint" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M24 5v24m-9-9 9 9 9-9"/><path d="M7 29v7a5 5 0 0 0 5 5h24a5 5 0 0 0 5-5v-7"/></svg><span>拖到这儿</span></div>')
}
let hoveredFloor=null
function highlightFloor(floor){
 if(hoveredFloor===floor)return
 hoveredFloor?.classList.remove('dragHere')
 hoveredFloor=floor
 floor?.classList.add('dragHere')
}
function endFileHover(){
 highlightFloor(null)
 clearTimeout(leaveTimer)
 fileHover=null
 showFileTarget('')
}
function hoverFiles(e){
 const dt=e.dataTransfer
 if(!dt?.types.includes('Files'))return
 e.preventDefault()
 clearTimeout(leaveTimer)
 const floor=e.target.closest?.('[data-asset-group]')
 highlightFloor(floor&&partGroupAt(floor)&&part()&&!pending(part())&&!part().done?floor:null)
 if(fileHover)return
 const items=[...dt.items].filter(i=>i.kind==='file')
 const session=fileHover={kind:batchKind(items.map(incomingKind))}
 // Finder 的文件名在 WebKit 拖动阶段可能被隐藏，只向本机询问类型。
 if(session.kind==='script')showFileTarget('script')
 const resolve=kinds=>{
  if(fileHover!==session)return
  if(kinds?.length)session.kind=batchKind(kinds)
  showFileTarget(session.kind)
 }
 resolve()
}
document.addEventListener('dragenter',hoverFiles)
document.addEventListener('dragover',hoverFiles)
document.addEventListener('dragleave',e=>{
 if(!fileHover||e.relatedTarget&&document.contains(e.relatedTarget))return
 clearTimeout(leaveTimer)
 leaveTimer=setTimeout(endFileHover,70)
})
document.addEventListener('dragend',endFileHover)
$('box').addEventListener('close',endFileHover)
window.addEventListener('pagehide',endFileHover)
document.addEventListener('drop',e=>{
 const dt=e.dataTransfer,hint=fileHover?.kind,group=partGroupAt(e.target)
 endFileHover()
 if(!dt?.types.includes('Files'))return
 e.preventDefault()
 if(document.querySelector('#sheetQuestion:not(.zBye)'))return
 const files=[...dt.files],items=[...dt.items].filter(i=>i.kind==='file')
 const entries=items.map(i=>i.webkitGetAsEntry?.())
 const folders=entries.filter(entry=>entry?.isDirectory)
 const kind=folders.length?(folders.length===items.length?'folder':'mixed'):
  hint==='folder'&&files.every(f=>!f.type&&!f.size)?'folder':batchKind(files.map(incomingKind))
 act(null,async()=>{
  if(kind==='folder'&&e.isTrusted){
   const origin=$('box').firstElementChild,stamp=ownerStamp()
   if(!folders.length)return toast('请点「导入文件夹」选择要导入的目录。')
   const dirs=await readFolders(folders)
   if(inHere(stamp)&&origin===$('box').firstElementChild)return receiveAssets('folder',dirs,group)
   return
  }
  if(kind==='script'){
   if(plan.parts.length&&!$('box').open)return toast('本项目已有剧本。请在剧本页更新主稿，或在本段点「编辑本段」。')
   if(!$('box').open&&desk==='prompt')reviewImport('whole')
   if(!$('intakeSummary'))return toast('请在「添加剧本」窗口拖入剧本。')
   return readScriptFiles(files)
  }
  if(kind==='asset'){
   return receiveAssets('images',files,group)
  }
  toast(kind==='mixed'&&files.length>1?'请将剧本、图片或音频、文件夹分开拖入。':'未识别此文件，请拖入剧本或参考素材。',true)
 })
})

// 批量预览。原项目保持只读，直到用户按「采用分段」。
function preparedIntake(){
 rememberIntake()
 if(studio.importing)throw Error('请等资产导入完成。')
 if(!inHere(intake)||!intake.text.trim())throw Error('请先添加剧本。')
 if(getTemp('review'))throw Error('请先处理暂存的分段预览。')
 if(intake.text.trim().length>300000)throw Error('剧本超过30万字，请按集导入。')
 return intake
}
function localSplit(){
 const o=preparedIntake()
 const source=o.text.trim()
 const heads=[...source.matchAll(/^[ \t　#*【\[]*第[ \t　]*[零〇一二三四五六七八九十百两\d０-９]+[ \t　]*段[^\r\n]*/gm)]
 const rows=heads.length?heads.map((m,i)=>({head:'',text:source.slice(i?m.index:0,heads[i+1]?.index).trim()})):P.units(source)
 const groups=rows.map(x=>P.compose([x])).filter(Boolean)
 const pool=[...o.ids].map(asset).filter(Boolean)
 const items=P.index(pool)
 const results=(groups.length?groups:[o.text]).map(text=>({text,seconds:scriptSeconds(text),refs:P.match(text,items,'').map(t=>({id:t.id,group:t.group})),place:o.placeTitle||'',description:o.scene||'',why:'本地切分 · 依据名称匹配'}))
 openReview(o,results,'本地切分')
}
async function matchAsk(){
 const origin=$('intakeSummary'),o=preparedIntake()
 await readSelectedAI()
 if(origin!==$('intakeSummary')||!inHere(o)||o!==intake||o.method!=='ai'||studio.importing||!$('box').open)return
 const ids=[...o.ids].filter(id=>!o.people||P.group(asset(id))==='person')
 const pictures=ids.filter(id=>asset(id)?.mediaType==='image').length,ai=studio.ai
 if(!ai?.all.some(x=>x.id===ai.now&&x.installed))throw Error('请先从左下角选择已安装的AI，或改用本地分段。')
 o.agent=ai;o.analysisIds=ids

 const mode=o.vision&&pictures?'最多发送'+pictures+'张图片预览，已分析过的同版本图片会复用描述。':ids.length?'只发送资产名称和分类，不发送图片。':'本次不发送参考图。'
 const row=(name,value)=>`<div><span>${name}</span><b>${esc(value)}</b></div>`
 modal('AI自动分段',`<section class="pad factCard">
  ${row('用哪个 AI',ai.label)}${row('目标视频模型',aimNow()[0])}
  ${row('发送内容',o.text.trim().length.toLocaleString('zh-CN')+'字文案 · '+ids.length+'份资产信息')}
  ${row('场景处理',o.people?'只保留人物，场景用文字描述':'有场景图时默认用图，缺图时用文字')}
 </section><p class="sCaption">${mode}分析会使用当前AI账号的额度，结果先供预览，暂不生成提示词或视频。</p>`,
 btn('intakeBack','返回修改','soft')+btn('runAnalysis',ico('spark')+'开始分段','solid'),'analysisDialog',showIntake)
}
async function runAnalysis(){
 const o=intake
 if(!inHere(o)||studio.analysis.has(o.project)||getTemp('review'))return
 const ai=o.agent,name=projectName()
 const task={id:crypto.randomUUID(),draft:o}
 studio.analysis.set(o.project,task)
 modal('AI自动分段','<div id="splitProgress" role="status"><i class="spin big"></i><b>正在按剧情和时长分段</b><span>完成后可以调整每一段的内容和时长。</span></div>',btn('close','后台继续','soft'),'analysisDialog')
 const progress=$('splitProgress')
 paint()
 try{
  const target=aimNow()[1],spec=usual(state.boot.libtvModels.find(x=>x.name===target))
  const d=await solo('match',{requestId:task.id,channel:ai.now,textModel:ai.model,script:o.text.trim(),target,max:spec.seconds?.length?Math.max(...spec.seconds):spec.max||15,peopleOnly:o.people,ids:o.analysisIds,vision:o.vision,confirmed:true},o.project)
  if(task.discard||studio.analysis.get(o.project)!==task)return
  const data={project:o.project,legacy:o.legacy,raw:d.parts,agent:d.channel,only:o.people,source:o.text,replace:o.item,keys:d.tags||[],narrowed:d.narrowed}
  putTemp('review',JSON.stringify(data),o.project)
  if(inHere(o)&&(progress.isConnected||!$('box').open)&&desk==='prompt')resumeReview()
  else toast('「'+name+'」分段完成，请在项目内查看预览。')
 }catch(e){
  if(task.discard||studio.analysis.get(o.project)!==task)return
  if(inHere(o)&&(progress.isConnected||!$('box').open)&&desk==='prompt')showIntake()
  toast('「'+name+'」'+e.message,true)
 }finally{if(studio.analysis.get(o.project)===task)studio.analysis.delete(o.project);paint()}
}
function openReview(o,raw,agent){
 const data={project:o.project,legacy:o.legacy,raw,agent,only:o.people,source:o.text,replace:o.item,keys:[]}
 putTemp('review',JSON.stringify(data),o.project);resumeReview()
}
function resumeReview(){
 const d=JSON.parse(getTemp('review','null'));if(!d||d.project!==state.project)return
 if(d.raw){
  d.rows=d.raw.map(row=>{
   const refs=row.refs.map(x=>asset(x.id)?P.ref(asset(x.id),x.group):null).filter(Boolean)
   return {id:crypto.randomUUID(),text:row.text,location:row.location||row.description||'',placeTitle:row.place||'',reason:row.why||'',gaps:row.missing||[],
    proposedSeconds:row.seconds||scriptSeconds(row.text),peopleOnly:!!d.only,items:refs.filter(t=>!d.only||t.group==='person'),savedScenes:refs.filter(t=>d.only&&t.group!=='person'),
    revision:0,manual:true,intake:d.agent==='本地切分'?'local':'ai',direction:'',draft:null,done:false}
  })
  delete d.raw
 }
 if(!d.rows?.length)throw Error('没有可以预览的段落。')
 if(!d.titlesAligned){P.repairTitles(d.rows);d.titlesAligned=true}
 review={...d,...ownerStamp(),index:Math.max(0,Math.min(d.index||0,d.rows.length-1))}
 saveReview();paintReview();paintIntake()
}
function saveReview(){
 if(inHere(review))putTemp('review',JSON.stringify(review))
}
function paintReview(){
 if(!inHere(review))return
 const r=review,rows=r.rows,p=rows[r.index],limit=longest()||15

 const head=(x,i)=>titleOf(x).replace(/^第 0 段$/, '第'+(i+1)+'段')
 const totalText=()=>{
  const known=rows.filter(x=>x.proposedSeconds),n=known.reduce((s,x)=>s+Number(x.proposedSeconds),0)
  return '共'+rows.length+'段'+(n?' · '+(known.length===rows.length?'共':'已知')+n+'秒':'')+(known.length===rows.length?'':' · '+(rows.length-known.length)+'段自动')
 }
 const details=x=>(x.proposedSeconds?x.proposedSeconds+'秒':'自动时长')+' · '+x.text.trim().length+'字'
 const list=rows.map((x,i)=>`<button type="button" data-act="reviewPart:${i}" class="reviewPart ${r.index===i?'selected':''}" aria-current="${r.index===i}"><b>${num(i+1)}</b><span><strong class="truncate">${esc(head(x,i))}</strong><small>${details(x)}</small></span></button>`).join('')
 const hasNext=r.index<rows.length-1
 modal(r.agent==='本地切分'?'分段预览':'AI自动分段',`<div class="reviewLayout">
 <aside class="previewNav"><div class="railCaption" id="reviewTotal">${totalText()}</div><nav class="reviewList scroll" aria-label="预览分段">${list}</nav></aside>
 <div class="reviewMain scroll">
 <section class="pad segmentText">
  <div class="padTitle"><h3><label for="reviewText">${ico('doc')}第${r.index+1}段</label></h3>
  <label class="reviewTime">时长<input id="reviewSeconds" aria-label="本段秒数" type="number" min="1" max="120" step="1" placeholder="自动" value="${Number(p.proposedSeconds)||''}">秒</label>
  <span class="grow"></span><span id="reviewImportText" ${p.text.trim()?'hidden':''}>${btn('sceneFile:reviewText',ico('import')+'导入文案','chic')}</span>${btn('reviewCut',ico('scissors')+'在光标处拆开','chic','先在下方文案里放置光标') }${btn('reviewJoin',ico('merge')+'合并下一段','chic','',!hasNext)}</div>
  <textarea id="reviewText" data-part="${p.id}" rows="3" aria-label="本段文案" class="plainEditor" placeholder="输入本段文案">${esc(p.text)}</textarea>
  <div id="overLimit" role="status" ${p.proposedSeconds>limit?'':'hidden'}>超过当前模型的${limit}秒上限，建议拆开。</div>
 </section>
 </div></div>`,`<span class="sub grow truncate">${esc(r.agent)}${r.narrowed?' · 已按名称筛选参考资产':''}</span>`+btn('reviewPart:'+(r.index-1),'上一段','soft','',!r.index)+btn('reviewPart:'+(r.index+1),'下一段','soft','',!hasNext)+btn('shelveReview','暂存','soft')+btn('applyReview',r.replace?'应用到本段':plan.parts.length?'追加到项目':'采用分段','solid'),'matchDialog')
 const refreshMeta=()=>{$('box').querySelector('.reviewPart.selected small').textContent=details(p);$('reviewTotal').textContent=totalText()}
 $('reviewSeconds').onchange=e=>{
  const n=e.target.value?Math.max(1,Math.min(120,Math.round(+e.target.value)||1)):0
  e.target.value=n||'';p.proposedSeconds=n;p.secondsEdited=!!n;refreshMeta();saveReview()
  $('overLimit').hidden=n<=limit
 }
 $('reviewText').oninput=e=>{
  const before=scriptSeconds(p.text)
  p.text=e.target.value
  if(!p.secondsEdited&&before!==scriptSeconds(p.text)){
   p.proposedSeconds=scriptSeconds(p.text);$('reviewSeconds').value=p.proposedSeconds||'';$('overLimit').hidden=p.proposedSeconds<=limit
  }
  $('reviewImportText').hidden=!!p.text.trim();refreshMeta()
  saveReview()
  $('box').querySelector('.reviewPart.selected strong').textContent=head(p,r.index)
 }
 $('box').querySelector('.reviewPart.selected')?.scrollIntoView({block:'nearest'})
}
function adjustReview(fn){
 if(!inHere(review))return
 const r=review,p=r.rows[r.index]
 fn(p,r);saveReview();paintReview()
}
function reviewCut(){
 const input=$('reviewText'),pos=input.selectionStart
 adjustReview((p,r)=>{
  const a=p.text.slice(0,pos),b=p.text.slice(pos)
  if(!a.trim()||!b.trim())throw Error('请先把光标放在文案中间要切开的位置。')
  p.text=a;p.secondsEdited=false;p.proposedSeconds=scriptSeconds(a)
  r.rows.splice(r.index+1,0,{...structuredClone(p),id:crypto.randomUUID(),text:b,proposedSeconds:scriptSeconds(b)})
 })
}
const mergeRefs=rows=>[...new Map(rows.map(t=>[t.id,t])).values()]
function reviewJoin(){
 adjustReview((p,r)=>{
  const next=r.rows[r.index+1];if(!next)return
  p.text=p.text+'\n'+next.text;p.location=[...new Set([p.location,next.location])].filter(Boolean).join('\n')
  p.items=mergeRefs([...p.items,...next.items]);p.proposedSeconds=p.proposedSeconds&&next.proposedSeconds?Number(p.proposedSeconds)+Number(next.proposedSeconds):0
  p.peopleOnly=!!p.peopleOnly&&!!next.peopleOnly
  p.gaps=[...p.gaps,...next.gaps]
  p.savedScenes=mergeRefs([...(p.savedScenes||[]),...(next.savedScenes||[])])
  p.placeTitle=[...new Set([p.placeTitle,next.placeTitle])].filter(Boolean).join('、')
  r.rows.splice(r.index+1,1)
 })
}
async function shelveReview(){
 const r=review;saveReview()
 if(await localStorage.flush?.()===false)throw Error('暂存失败，请稍后重试。')
 if(inHere(r)&&$('reviewText')&&r===review){close();paint();toast('已暂存，可从「查看分段预览」继续。')}
}
async function reviewReturn(){
 if(!inHere(review))return
 const r=review
 if(r.replace&&!plan.parts.some(p=>p.id===r.replace))throw Error('原段落已移除，预览仍保留。可以暂存后在「更多操作」中撤销删除。')
 if(studio.importing)throw Error('请等待资产导入完成。')
 if(!await confirmSheet('返回导入？','原文和参考资产都会保留，当前预览中的分段调整会丢失。','放弃预览并返回',true)||r!==review)return
 putTemp('review',null);paint()
 if(inHere(intake)&&intake.item===r.replace&&!!intake.legacy===!!r.legacy&&intake.text===r.source){
  intake.method='ai'
  return showIntake()
 }
 if(r.replace){
  const original=plan.parts.findIndex(p=>p.id===r.replace)
  if(original<0){close();return toast('原段落已移除，请先撤销删除，或用「添加剧本」重新导入。',true)}
  active=original;reviewImport('current')
 }
 else reviewImport('whole',!!r.legacy)
}
async function applyReview(){
 if(!inHere(review))return
 if(studio.importing)throw Error('请等待资产导入完成。')
 const r=review,rows=structuredClone(r.rows)
 const over=rows.filter(x=>x.proposedSeconds>longest()).length
 if(over&&!await confirmSheet('有'+over+'段超过时长上限','继续的话，会按模型能做的最长时间来写提示词。也可以取消，先把这几段拆开。','继续采用'))return
 for(const [i,x] of rows.entries()){
   if(!x.text.trim())throw Error('第'+(i+1)+'段没有文案，请填写后再采用。')
   if(x.items.some(t=>!usable(t))){
    if(!await confirmSheet('第'+(i+1)+'段有资产不可用','是否先采用剧本并跳过失效的引用？稍后可在主页面补图。','跳过失效引用'))return
    x.items=x.items.filter(usable)
   }
   if(x.items.some(t=>t.group!=='person'))x.peopleOnly=false
   x.textScene=!hasScene(x)
 }
 if(!inHere(r)||review!==r)return
 if(r.replace){
  const i=plan.parts.findIndex(x=>x.id===r.replace)
  if(i<0||held(plan.parts[i])||plan.parts[i].done)throw Error('原段落已变化，请先解除定稿。')
  const prior=plan.parts[i]
  if(prior.text.trim()!==r.source.trim()&&!await confirmSheet('替换原段落？','将采用预览里的文案和配图，原段落的内容会更新。','确认替换'))return
  if(typeof prior.sceneTextEnabled==='boolean')for(const x of rows)x.sceneTextEnabled=prior.sceneTextEnabled
  if(!inHere(r)||review!==r||plan.parts[i]!==prior||prior.done||held(prior))return
  Object.assign(rows[0],{shotBoards:prior.shotBoards,sceneHand:prior.sceneHand,id:prior.id,revision:prior.revision+1,past:[...(written(prior)?[prior.draft]:[]),...(prior.past||[])].slice(0,5),scene:prior.scene,shotBoards:prior.shotBoards,job:prior.job,last:prior.last})
  plan.parts.splice(i,1,...rows);active=i
 }else{
  if(plan.parts.length&&same(fullText())===same(r.source))throw Error('当前剧本已经存在，请用「调整分段」，避免重复。')
  if(plan.parts.length&&!await confirmSheet('作为补充段落加入？','只追加到视频工作稿末尾，不会替换剧本原文或现有段落。','追加段落'))return
  if(!inHere(r)||r!==review)return
  active=plan.parts.length;plan.parts.push(...rows)
 }
 plan.hand=true;plan.script=fullText()
 showPromptDesk()
 const history=window.zimuUndo,previous=history.top,preview=getTemp('review',null)
 history.force();history.save(true)
 if(history.top&&history.top!==previous)history.top.preview=preview
 putTemp('review',null);putTemp(localKey({item:r.replace,legacy:r.legacy}),null)
 review=null;intake=null
 close();resetDesk();persist();paint();await flushStudio()
 toast('已采用'+rows.length+'段。可直接写提示词，也可先补图或编辑场景。')
}
Object.assign(ACTS,{
 importBoards,matchHere:()=>reviewImport('current'),assets:()=>showAssets(),source:()=>reviewImport('whole'),
 skillMenu:()=>skillMenu(),autoSkill:()=>bindSkill(true),saveSkill:()=>bindSkill(false),
 writeScript,finishScript,editShot:()=>reviewImport('edit'),manualSave:makeManual,
 syncScene,usePhoto,peopleOnly:()=>onlyWords(true),
 shelf:()=>showAssets(),attach:()=>showAssets('part'),
 intakePics:()=>receiveAssets('images'),intakeFolder:()=>receiveAssets('folder'),addFiles:()=>receiveAssets('images'),addDir:()=>receiveAssets('folder'),folderAdd:()=>receiveAssets('folder'),
 keepIntake,moreRefs(){const top=$('dropLine').querySelector('.refStrip').scrollTop;intake.visibleRefs=intake.ids.size;redrawIntakeAssets();$('dropLine').querySelector('.refStrip').scrollTop=top},
 deselect(id){intake.ids.delete(id);redrawIntakeAssets();updateIntakeState()},

 selectAsset,filterAssets,togglePageSelection,resetAssets(){selectionBox.q='';$('assetSearch').value='';filterAssets('')},
cancelAssets,useAssets,
 peekAsset(id){const a=asset(id);if(!a)return;modal(plain(a),a.mediaType==='audio'?`<audio controls src="${esc(a.url)}"></audio>`:`<img class="big" src="${esc(a.url)}">`,btn('backToShelf','返回资产','soft'),'wide',renderAssets)},
 backToShelf:renderAssets,readFile:()=>readScriptFiles(),sceneFile:appendDocuments,localSplit,matchAsk,runAnalysis,intakeBack:showIntake,
 waitMatch(){toast('配图完成后，左侧会出现预览按钮。')},
 reviewResume:resumeReview,shelveReview,reviewReturn,reviewCut,reviewJoin,
 reviewPart(v){adjustReview((p,r)=>r.index=+v)},
 applyReview
})
