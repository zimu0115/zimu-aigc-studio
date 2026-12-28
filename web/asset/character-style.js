'use strict'
// Keep legacy job owners intact. Only index their media in the original character;
// no file moves, no name matching and no rewriting historical job IDs.
function indexCharacterStyles(pr){
 const people=new Map(pr.assets.filter(x=>x.type===0).map(x=>[x.id,x]))
 for(const child of people.values()){
  if(!child.styleVariant)continue
  let root=child
  const seen=new Set()
  while(root?.styleVariant&&!seen.has(root.id)){
   seen.add(root.id)
   root=people.get(root.styleVariant.owner)
  }
  if(!root||root.styleVariant){delete child.styleParent;continue}
  if(child.styleParent!==root.id){
   // Do not fold an unresolved generation into a different task queue.
   if(pr.work.some(j=>j.asset===child.id&&(busy(j)||j.state==='unknown')))continue
   const label=child.name.split(' · ').at(-1)||'新风格'
   for(const m of child.items){
    if(root.items.some(r=>r.id===m.id))continue
    root.items.push({...m,styleOrigin:child.id,styleLabel:label,enabled:false,short:false,offBoard:{connected:false}})
   }
   const linked=id=>id&&root.items.some(m=>m.id===id&&m.styleOrigin===child.id&&!m.archived)
   if(!root.final&&linked(child.final))root.final=child.final
   if(!root.portraitFinal&&linked(child.portraitFinal)&&!portraitFinal(root))root.portraitFinal=child.portraitFinal
   child.styleParent=root.id
  }
  if(pr.choice?.[0]===child.id)pr.choice[0]=root.id
 }
 // Older versions stored the art reference on a separate version of the character.
 // Backfill once per submission, so a later manual removal survives reopening.
 for(let i=pr.work.length-1;i>=0;i--){
  const job=pr.work[i]
  if(!job.request?.styleTransfer||job.styleReferenceIndexed)continue
  const asset=people.get(job.asset)
  if(!asset)continue
  const owner=people.get(asset.styleParent||asset.styleVariant?.owner)||asset
  indexStyleReference(owner,job,asset.styleVariant)
 }
}
function indexStyleReference(owner,job,legacy){
 const t=job.request
 if(owner.type>1||job.kind!=='generate'||!t?.styleTransfer||t.adjustment||job.styleReferenceIndexed)return
 const variant=t.styleVariant||legacy
 const art=variant?.reference
 // Only the explicit style attachment belongs here. The identity image is private
 // to the character workflow, and a second attachment may be a proportion template.
 if(!art?.file||art.template||art.file===variant.file||t.refs?.[0]?.file!==art.file)return
 const existing=owner.items.find(m=>m.kind==='参考'&&m.file===art.file)
 if(!existing){
  owner.items.push({id:uid(),file:art.file,name:art.name||'画风参考图',kind:'参考',
   roles:['仅参考画风'],enabled:false,short:false})
 }
 job.styleReferenceIndexed=true
}
function styleForImage(pr,x,m){
 if(!m)return null
 const version=m.styleOrigin&&pr.assets.find(y=>y.id===m.styleOrigin&&y.styleParent===x.id)
 return pr.work.find(j=>j.id===m.job&&j.result===m.id)?.request?.styleVariant||version?.styleVariant||x.styleVariant
}
function visibleAssets(pr){
 return pr.assets.filter(x=>!x.styleParent)
}
function isStyleSource(x,m){
 return x?.type<2&&!!m?.id&&!!m.file&&!m.archived&&!m.template&&x.items.includes(m)
}
function styleSourceKind(x,m){
 if(isDone(x,m))return '定稿图'
 return m.kind==='参考'?'参考图':'成图'
}
function styleEntry(x,m){
 if(!isStyleSource(x,m))return ''
 const variant=styleForImage(p,x,m)
 const repeat=variant&&x.items.some(r=>r.id===variant.item&&sameFile(r,variant.file)&&!r.archived)
 return btn('characterStyle:'+m.id,'一键切换风格')+(repeat?btn('repeatStyle:'+m.id,'再换一种风格'):'')
}
function styleOriginLine(x){
 const v=x.styleVariant
 if(!v)return ''
 const parent=p.assets.find(y=>y.id===v.owner),original=parent?.items.find(m=>m.id===v.item&&sameFile(m,v.file))
 return '<div class="styleOrigin">'+
  '<img src="'+source(v.reference,128)+'" alt="风格参考"><span class="grow truncate">来自 '+esc(parent?.name||v.name)+'</span>'+
  (parent?btn('goto:'+parent.id,'原人物','tiny soft'):'')+
  (isStyleSource(parent,original)?btn('repeatStyle','再换一种风格','tiny tint'):'')+'</div>'
}
function styleClothing(x){
 return String(x?.fields?.服装||'').trim()||String(x?.wardrobe?.outfit||'').trim()
}
function projectWardrobes(pr){
 return visibleAssets(pr).filter(x=>x.type===0&&styleClothing(x))
}
function wardrobeOptions(list){
 return list.map(y=>'<option value="'+esc(y.id)+'">用「'+esc(y.name)+'」的穿搭</option>').join('')
}
function openCharacterStyle(owner,original,prior=null){
 if(!isStyleSource(owner,original))return toast('请先选择一张可用的图片')
 const project=p,entry=a,sourceFile=original.file,sourceID=original.id
 const sourceKind=styleSourceKind(owner,original),sourceLabel=original.name||owner.name
 const place=owner.type===1 // 场景：只记有什么、摆在哪，不记款式；人物：记五官和记忆点
 const outfits=place?[]:projectWardrobes(project)
 const carry=prior?.item===original.id?prior.traits:''
 modal('一键切换风格',`<section id="styleForm">
  <div class="stylePair">
   <div class="styleCard"><img src="${source(original)}" alt="${place?'本次场景来源':'本次人物来源'}"><span title="${esc(sourceLabel)}">${sourceKind} · ${esc(sourceLabel)}</span></div>
   ${ico('right')}
   <button type="button" class="styleCard stylePick" id="stylePick"><span>${ico('plus')}<b>添加风格参考图</b><small>点击、拖入或粘贴1张图</small></span></button>
  </div>
  <div class="styleFrom"><button type="button" class="soft tiny" id="styleEagle">${ico('layers')}从 Eagle 选图</button></div>
  <div class="sub">${place?'有什么、有几个、摆在哪照左边这张；款式、材质、颜色和光线都按你给的风格重新设计。':'先看新风格的正面肖像。满意就定稿，再点它下面的「生成四宫格」。'}</div>
  <div class="styleWear" ${place?'hidden':''}><label for="styleLook">服装</label>
  <select id="styleLook"><option value="">保留所选图的服装</option>${wardrobeOptions(outfits)}<option value="custom">自己写换装要求</option></select>
  <textarea rows="2" id="styleClothes" hidden placeholder="描述本次要换的衣服、鞋和配饰"></textarea></div>
  <details class="styleExtra"><summary>${place?'一定要留下的东西':'指定记忆点'}和版本名（选填）</summary>
    <label>${place?'一定要留下的东西':'人物记忆点'}<input maxlength="360" id="styleTraits" placeholder="${place?'自动记下主要陈设，也可以写：门口的木牌、靠窗的两张桌子':'自动提取，也可以写「闭眼、棕眉、眼下太阳纹」'}" value="${esc(carry||'')}"></label>
    <label>版本名<input maxlength="36" id="styleName" placeholder="${place?'例如：水墨版':'如「粗线条武侠」'}，留空自动编号"></label>
  </details>
  <div class="sub stylePolicy" id="stylePolicy"></div>
 </section>`,btn('close','取消','soft')+'<button type="button" id="styleGenerate" class="solid" disabled>'+'生成图片'+'</button>')
 const form=$('#styleForm'),picker=$('#stylePick'),go=$('#styleGenerate'),clothes=$('#styleClothes'),look=$('#styleLook')
 let ref=null,loading=false,started=false
 const current=()=>form.isConnected&&project===p&&entry===a&&project.assets.includes(owner)&&isStyleSource(owner,original)&&original.id===sourceID&&original.file===sourceFile
 function sync(){
  $('#stylePolicy').textContent=place?'AI 看左边的图，只记下主要陈设和摆位，不记具体样式。只向图片模型上传风格图，生成1张。风格图同步到「参考图」，原图和定稿都不变。':'AI 只从左侧图片提取人物特征，原图和定稿不变。只向图片模型上传风格图，生成1张。风格图同步到「参考图」，新图放入「正面肖像」，保留原定稿。'
  go.disabled=started||loading||!ref
  picker.disabled=$('#styleEagle').disabled=started||loading
 }
 function syncClothing(){
  const target=outfits.find(y=>y.id===look.value)
  clothes.hidden=!look.value
  clothes.value=styleClothing(target)
  if(look.value==='custom')clothes.focus()
 }
 look.onchange=syncClothing
 if(outfits.includes(entry))look.value=entry.id
 syncClothing()
 async function attach(get){
  if(loading||started)return
  loading=true;sync()
  try{
   const files=await get()
   if(!current()||!files?.length)return
   if(files.length!==1)return toast('一次只选一张风格图')
   const f=files[0]
   if(!f.value||original.file===f.value)return toast('请选择另一张图片作为风格参考')
   ref={id:uid(),file:f.value,name:f.name,roles:['仅参考画风']}
   picker.innerHTML='<img src="'+source(ref)+'" alt="风格图"><span>风格 · 点击更换</span>'
   picker.classList.add('filled')
  }catch(err){toast(err.message||String(err))}
  finally{loading=false;if(form.isConnected)sync()}
 }
 picker.onclick=()=>attach(()=>bridge('pick','styleImage'))
 $('#styleEagle').onclick=()=>attach(()=>eaglePick({kind:'style',one:true,title:'从 Eagle 选风格参考图'}))
 const accept=(files,origin)=>{
  if(files.length!==1||!/^image\//.test(files[0].type)&&!/[.](png|jpe?g|webp|heic|avif|gif|bmp|tiff?)$/i.test(files[0].name))return toast('请添加一张图片')
  attach(()=>dropFiles(files,origin,true))
 }
 form.ondragover=e=>{e.preventDefault();picker.classList.add('over')}
 form.ondragleave=e=>{if(!form.contains(e.relatedTarget))picker.classList.remove('over')}
 form.ondrop=e=>{e.preventDefault();e.stopPropagation();picker.classList.remove('over');accept([...e.dataTransfer.files],e.isTrusted?'drop':'')}
 const paste=e=>{
  if(!form.isConnected||!e.clipboardData?.files.length)return
  e.preventDefault();e.stopPropagation();accept([...e.clipboardData.files],e.isTrusted?'paste':'')
 }
 // The paste target may be the document body before a field receives focus.
 const lifetime=new AbortController()
 document.addEventListener('paste',paste,{capture:true,signal:lifetime.signal})
 const observer=new MutationObserver(()=>{if(!form.isConnected){lifetime.abort();observer.disconnect()}})
 observer.observe($('#overlay'),{childList:true})
 go.onclick=async()=>{
  if(started||loading||!ref)return
  if(!current())return toast('所选图片已变化，请重新选择')
  if(form.querySelector('img.missingFile'))return toast('原图或风格参考缺失，请先找回或更换')
  const outfit=look.value?clothes.value.trim():''
  if(look.value&&!outfit){clothes.focus();return toast('请填写服装，或选择保留原服装')}
  const traits=$('#styleTraits').value.trim(),suffix=$('#styleName').value.trim()||'新风格'
  const previous=project.work.find(j=>{
   if(j.state!=='unknown'||!j.request?.styleTransfer)return false
   const v=j.request.styleVariant||project.assets.find(y=>y.id===j.asset)?.styleVariant
   return j.request.refs?.[0]?.file===ref.file&&v?.owner===owner.id&&v.item===sourceID&&v.file===sourceFile
  })
  if(previous)return imageStatus(previous.id)
  let label=suffix,i=2
  while(owner.items.some(m=>m.styleLabel===label))label=suffix+' '+i++
  // A style choice belongs to this request. Never change the character's layout,
  // default provider, clothing, final pick or the references selected on the canvas.
  const layout=place?original.output||(owner.layout==='仅文字'?layouts[1][0]:owner.layout):'正面肖像'
  const v={owner:owner.id,item:sourceID,file:sourceFile,name:owner.name,sourceKind,sourceLabel,reference:ref,traits,outfit,label}
  const t=collectRequest({...owner,layout,items:[],extensionFrom:undefined,notes:''})
  Object.assign(t,{styleTransfer:true,styleVariant:v,refs:[structuredClone(ref)],
   clothingAtStart:outfit||(sourceKind==='定稿图'?styleClothing(owner):'')})
  t.requirements=[traits?'保留特征：'+traits:'从所选人物图提取主要记忆点',outfit?'换装：'+outfit:'保留所选图的服装'].join('\n')
  if(place){delete t.sceneRoute;delete t.visualBasis;delete t.clothingAtStart;t.requirements='只留主要陈设和摆位，款式按新风格重新设计'+(traits?'\n一定要留下：'+traits:'')}
  const issue=referenceIssue(t)
  if(issue)return toast(issue)
  started=true;sync()
  try{await submitImageRequest(project,owner,t,true)}
  finally{started=false;if(current())sync()}
 }
 sync()
}

// Records saved before the mode switch were always edits.
function adjustmentLabel(change){
 return change.mode==='rebuild'?'按要求重新生成':'改图'
}
// 改某一张图：左边是这张图，右边写一句话。原图始终保留，新的一张另外放。
const editIdeas=[['表情再自然一点','头发短一点','光线更柔和','皮肤更真实，别磨皮'],['光线再亮一点','去掉画面里的人','东西少一点，更干净','换成傍晚'],['更旧一点，有使用痕迹','换个颜色','背景更干净','去掉上面的文字']]
// 自己导入的图没有生成记录，也能改：只拿这张图当底图。
function importedRequest(x,m){
 const key=m.output||(x.layout==='仅文字'?layouts[x.type][0]:x.layout)
 return {...collectRequest({...x,layout:key,notes:'',items:[],extensionFrom:undefined,sheetRefs:undefined},key==='人物四宫格'?autoShape(x):null),refs:[]}
}
function openAdjustment(x,m){
 if(!x||!m||x.type===3)return
 const pr=p,parent=pr.work.find(j=>j.id===m.job&&j.kind==='generate'&&j.result===m.id&&j.request?.key===m.output),old=parent?.request?.text?.trim()?parent.request:importedRequest(x,m)
 const sheet=old.key==='人物四宫格',owner=sheet&&faceFor(x,lookOf(x,m)),shape=sheet?autoShape(x):old.shapeConfirmation
 const inherited=structuredClone(old.refs.filter(r=>!r.adjustmentBase))
 const base={id:m.id,name:m.name,file:m.file,roles:['本轮调整底图'],adjustmentBase:true}
 const sourceFile=m.file,extra=[]
 let choice='edit',refs=[],limit=0
 modal('修改 · '+x.name,`<section id="adjustForm">
  <div class="adjustBig ${x.type===1?'wideShot':''}"><img src="${source(m,1024)}" alt="要改的这张图"></div>
  <div class="adjustSide">
  <label for="adjustNote">想改哪里？</label>
  <textarea id="adjustNote" rows="4"></textarea>
  <div class="chips adjustIdeas">${(sheet?['四格的衣服保持一致','换一身衣服，更日常','鞋子换成旧球鞋']:editIdeas[x.type]).map(t=>'<button type="button" class="soft" data-idea="'+esc(t)+'">'+esc(t)+'</button>').join('')}</div>
  <div class="row adjustHeading"><strong class="grow">参考图（选填）</strong>
   <button type="button" class="soft tiny" id="adjustEagle">${ico('layers')}从 Eagle 选</button><button type="button" class="soft tiny" id="adjustPick">${ico('plus')}添加图片</button></div>
  <div id="adjustImages"></div>
  ${old.text?.trim()&&(!sheet||owner)?`<div class="row adjustHeading"><strong>改多少</strong></div>
  <div class="styleModes" role="group" aria-label="改多少">
   <button type="button" data-adjust-mode="edit" aria-pressed="true">只改这一处</button>
   <button type="button" data-adjust-mode="rebuild" aria-pressed="false">整张重新生成</button>
  </div>`:''}
  <p id="adjustHint" class="sub" aria-live="polite"></p>
  ${old.text?.trim()?`<details class="styleExtra"><summary>原来的提示词和参考图</summary>
   <div class="adjustInherited"></div><div class="copyable sendText">${esc(old.text)}</div>
  </details>`:''}
  </div>
 </section>`,'<span class="sub grow">'+(tones[m.id]&&isDone(x,m)?'改的是调色前的原图。新图定稿后，要再去调一次色':'会多出一张新的，这张还在')+'</span>'+btn('close','取消','soft')+'<button type="button" class="solid" id="adjustGo" title="⌘回车" disabled>'+ico('spark')+'生成图片</button>',true)
 $('#overlay .modal').classList.add('adjust')
 const form=$('#adjustForm'),note=$('#adjustNote'),grid=$('#adjustImages'),pick=$('#adjustPick'),go=$('#adjustGo')
 let loading=false,submitting=false
 const current=()=>form.isConnected&&p===pr&&a===x&&x.items.includes(m)&&m.file===sourceFile
 const modes=form.querySelectorAll('[data-adjust-mode]')
 function setMode(next){
  if(loading||submitting)return
  choice=next
  const edit=choice==='edit'
  refs=inherited.map(r=>edit||!sheet?r:r.template?figureTemplate(shape.figureGroup,parseFloat(shape.ratio)):r.roles?.includes('唯一人物依据')?{...r,id:owner.id,name:owner.name,file:owner.file}:r) // 从头生成时按现在的身高比例、现在定稿的脸
  if(edit)refs.push(base) // 放最后，原提示词里的图号不用变
  limit=10-refs.filter(r=>!r.template).length
  for(const b of modes)b.setAttribute('aria-pressed',String(b.dataset.adjustMode===choice))
  $('#adjustHint').textContent=edit?'照着这张图改，没提到的地方尽量不动。':'沿用原来的提示词和参考图，加上你的要求，从头生成一张。变化会比较大。'
  note.placeholder=['例如，只把眉毛改成黄棕色，表情和光线不变','例如，把左边的招牌换成旧木牌，其他不变','例如，手柄换成深棕色，其他不变'][x.type]
  draw()
 }
 for(const b of modes)b.onclick=()=>setMode(b.dataset.adjustMode)
 function sync(){
  for(const b of modes)b.disabled=loading||submitting
  pick.disabled=$('#adjustEagle').disabled=loading||submitting||extra.length>=limit
  go.disabled=loading||submitting||extra.length>limit||(!note.value.trim()&&!extra.length)
 }
 function draw(){
  const sent=[...refs,...extra]
  const used=form.querySelector('.adjustInherited');if(used)used.innerHTML=sent.map((r,i)=>`<div><img src="${source(r,160)}" alt=""><span>图${i+1} · ${esc(r.roles.join('、'))}</span></div>`).join('')
  grid.innerHTML=extra.length?extra.map((r,i)=>`<div class="adjustThumb"><img alt="新增参考图" src="${source(r,200)}">
   <small>图${refs.length+i+1}</small><button type="button" class="icon mini" data-remove-ref="${i}" aria-label="移除图${refs.length+i+1}">${ico('close')}</button></div>`).join(''):
   `<div class="sub">${limit>0?'比如想换成的发型、衣服、道具。可以拖进来。':'参考图已经到上限，只写文字就行。'}</div>`
  sync()
 }
 async function add(files,origin,get){
  if(loading||submitting)return
  if(extra.length>=limit)return toast('已达到参考图上限')
  loading=true;sync()
  try{
   const picked=get?await get():files?await dropFiles(files,origin,true):await bridge('pick','image')
   if(!current()||!picked?.length)return
   const seen=new Set([sourceFile,base.file,...refs.map(r=>r.file),...extra.map(r=>r.file)])
   if(old.styleTransfer)seen.add(styleForImage(pr,x,m)?.file)
   const fresh=[]
   for(const f of picked){
    if(!f.value||seen.has(f.value))continue
    seen.add(f.value)
    fresh.push({id:uid(),file:f.value,name:f.name,roles:['改图参考'],adjustmentRef:true})
   }
   if(fresh.length+extra.length>limit)return toast('本次还可增加'+(limit-extra.length)+'张参考图，请重新选择')
   extra.push(...fresh)
   if(fresh.length<picked.length)toast('这次已经在用的图，已跳过')
  }catch(err){toast(err.message||String(err))}
  finally{loading=false;if(current())draw()}
 }
 grid.onclick=e=>{
  const b=e.target.closest('[data-remove-ref]')
  if(!b||loading||submitting)return
  extra.splice(Number(b.dataset.removeRef),1);draw()
 }
 note.oninput=sync
 note.onkeydown=e=>{if(e.key==='Enter'&&e.metaKey&&!e.isComposing){e.preventDefault();e.stopPropagation();go.click()}}
 form.querySelector('.adjustIdeas').onclick=e=>{const b=e.target.closest('[data-idea]');if(!b)return;note.value=[note.value.trim(),b.dataset.idea].filter(Boolean).join('，');sync();note.focus()}
 pick.onclick=()=>add()
 $('#adjustEagle').onclick=()=>add(null,'',()=>eaglePick({kind:x.type===0&&!sheet?'person':x.type?eagleKind(x):'style',text:eagleText(x),title:'从 Eagle 选参考图 · '+x.name}))
 form.ondragover=e=>{e.preventDefault();grid.classList.add('over')}
 form.ondragleave=e=>{if(!form.contains(e.relatedTarget))grid.classList.remove('over')}
 form.ondrop=e=>{
  e.preventDefault();e.stopPropagation();grid.classList.remove('over')
  if(e.dataTransfer.files.length)add([...e.dataTransfer.files],e.isTrusted?'drop':'')
 }
 form.onpaste=e=>{
  if(!e.clipboardData?.files.length)return
  e.preventDefault();e.stopPropagation();add([...e.clipboardData.files],e.isTrusted?'paste':'')
 }
 go.onclick=async()=>{
  if(go.disabled||submitting||loading)return
  if(!current())return toast('这张图刚刚变了，请重新打开')
  if(form.querySelector('.adjustInherited img.missingFile,#adjustImages img.missingFile'))return toast('有图片不可用，请先找回或更换')
  const text=note.value.trim()
  if(!text&&!extra.length)return
  const look=lookOf(x,m),t={...structuredClone(old),id:uid(),date:Date.now(),name:x.name,asset:x.id,text:'',look:look?{id:look.id,name:look.name,kind:look.kind,state:look.state,outfit:look.outfit}:undefined,extensionFrom:choice==='rebuild'&&sheet?owner.id:old.extensionFrom,
   styleVariant:old.styleTransfer?structuredClone(styleForImage(pr,x,m)):undefined,
   refs:[...refs,...extra],shapeConfirmation:shape,adjustment:{mode:choice,job:parent?.id,source:m.id,note:text}}
  submitting=true;sync()
  try{await submitImageRequest(pr,x,t,true)}
  finally{submitting=false;if(form.isConnected)sync()}
 }
 setMode('edit');note.focus()
}
