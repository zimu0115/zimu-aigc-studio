'use strict'
// Both the on-screen reference strip and task packaging use this exact selection.
function portraitFinal(x){
 if(x?.type!==0)return null
 const id=x.portraitFinal||x.final
 return x.items.find(m=>m.id===id&&!m.archived&&m.kind==='候选'&&m.output==='正面肖像')
}
// 状态下面那张定稿的头肩图。状态的四宫格照它画；没有就是空
function lookFace(x,l){
 const ok=id=>x?.items.find(m=>m.id===id&&!m.archived&&m.kind==='候选'&&m.output==='正面肖像')
 return l?.kind==='state'?ok(l.face)||ok(l.final)||null:null
}
// 这次四宫格照哪张脸：状态的照状态图，其他都照定稿的正面肖像
const faceFor=(x,l)=>l?.kind==='state'?lookFace(x,x.looks?.find(o=>o.id===l.id)):portraitFinal(x)
function expansionPresets(){
 return ['人物四宫格']
}
function expansionMenu(m,anchor){
 if(!m||portraitFinal(a)?.id!==m.id)return
 const rows=expansionPresets().map(key=>{
  const preset=personPresets[key]
  return btn('expandTo:'+m.id+','+key,ico(preset.icon)+esc(preset.label))
 })
 pop(anchor,rows.join(''))
}
function taskMedia(x){
 if(x?.extensionFrom){
  const portrait=x.extensionFace||portraitFinal(x)
  return portrait?.id===x.extensionFrom?[{...portrait,roles:['唯一人物依据']}]:[]
 }
 if(!x||x.layout==='仅文字'||x.mode==='纯文字'||directPortrait(x)||sceneRoute(x)==='text')return []
 return x.items.filter(m=>connected(x,m)&&!m.archived&&!m.offBoard)
}
function resultFor(x,key){
 const matches=m=>!m.archived&&!m.look&&m.output===key&&m.kind==='候选'
 return x.items.findLast(matches)
}
function currentResult(x){
 return resultFor(x,x.layout)||x.items.findLast(m=>!m.archived&&m.kind==='候选'&&!m.output)
}
function outfitSummary(t){
 return t?.key==='人物四宫格'&&t.outfitNote?`<p class="outfitSummary copyable"><strong>人物服装</strong>${esc(t.outfitNote)}</p>`:''
}
function referenceStrip(items,review=false,audio=false){
 if(!items.length)return ''
 const rows=items.map((m,i)=>{
  if(retiredTemplate(m))return `<span class="sub">${i+1} · ${esc(m.name)}（已停用）</span>`
  const title=m.roles.join('、')||'整体参考'
  const image=audio?ico('voice'):`<img draggable="false" alt="" src="${source(m,128)}">`
  const content=`${image}<span class="truncate">${i+1} · ${esc(title)}</span>`
  return review?btn('showFile:'+i,content,'sourceChip','在访达中显示「'+m.name+'」'):
    `<div class="refChip">${btn('refMenu:'+m.id,content,'sourceChip',m.name+' · 调整用途或查看原图')}${icon('disconnect:'+m.id,'close','不用作参考「'+m.name+'」，图还留着','mini')}</div>`
 }).join('')
 return `<div class="refTrack"><span class="refCount">本次参考 · ${items.length}</span><div class="refItems">${rows}</div></div>`
}
// 「加要求再生成」里的参考图：和捏脸窗口一个样子，上面是图，下面把能参考的都铺开，直接点
function referenceCards(items){
 if(!items.length)return ''
 return '<div class="labGrid refCards'+(a.type?' wide':'')+'">'+items.map(m=>'<article class="on" data-ref="'+m.id+'"><img alt="'+esc(m.name)+'" draggable="false" src="'+source(m,512)+'"><div>'+roles[a.type].map((r,i)=>'<button type="button" data-a="setrole:'+m.id+','+i+'" aria-pressed="'+m.roles.includes(r)+'">'+r+'</button>').join('')+'</div>'+icon('disconnect:'+m.id,'close','不用作参考，图还留着','mini labDrop')+'</article>').join('')+'</div>'
}
function syncGuideAndRefs(){
 const rail=$('#liveRefs')
 if(!rail||!a)return
 const items=taskMedia(a),key=JSON.stringify([a.id,a.layout,items.map(m=>[m.id,m.file,a.type===3&&m.roles])])
 if(rail.dataset.key!==key){
  const offset=rail.querySelector('.refItems')?.scrollLeft||0
  rail.innerHTML=a.type===3?referenceStrip(items,false,'audio'):referenceCards(items)
  rail.dataset.key=key
  const strip=rail.querySelector('.refItems');if(strip)strip.scrollLeft=offset
 }
 if(a.type<3)for(const m of items)for(const b of rail.querySelectorAll('[data-ref="'+m.id+'"] [data-a^="setrole:"]'))b.setAttribute('aria-pressed',m.roles.includes(roles[a.type][+b.dataset.a.split(',')[1]])) // 只改标签，图不重画
 syncGen()
}
async function showTaskRules(){
 const markdown=await bridge('taskRules')
 const sections=markdown.split('\n## ').slice(1).map(section=>{
  const [title,...lines]=section.split('\n')
  const rules=lines.filter(line=>line.startsWith('- '))
  return `<section><h3>${esc(title)}</h3><ul>${rules.map(line=>`<li>${esc(line.slice(2))}</li>`).join('')}</ul></section>`
 })
 const back=$('#roomPanel')?btn('room:'+$('#roomPanel').dataset.index,'返回剧本对话','soft'):btn('close','关闭','soft')
 modal('工作台任务规则','<div class="taskRules">'+sections.join('')+'</div>',back,true)
}
function showWorkflowHelp(){
 if(a?.type===0){
  const steps=[
   ['spark','人物设定','整理好资产清单，主要人物的设定会自动写好；次要人物过几分钟也会在后台写。点右上角「人物设定」可以看和改。'],
   ['search','参考图（可跳过）','想自己定长相，就在网上、Eagle 或电脑里找几张图，点「用作参考」。选好后会出现「捏脸」，指定每张脸用哪里。'],
   ['view','正面肖像','生成 3:4 正面肖像。不满意就调一调再来一张，满意就点「定稿」，会自动来到「已定稿」。'],
   ['grid','四宫格','在定稿的正面肖像下面点「生成四宫格」，确认身高比例和服装参考。满意就定稿，视频直接用它。'],
   ['plus','换服装、换状态（可跳过）','点定稿的正面肖像下面的「衍生」图标：「换服装」会另出一张四宫格，「换表情、状态」会另出一张 3:4 头肩图。脸都不变，定稿后选好用在哪几个镜头，视频会自动用它。']
  ]
  return modal('人物怎么做',`<div class="howTo">${steps.map(([i,title,t])=>`<section>${ico(i)}<div><strong>${title}</strong><p>${t}</p></div></section>`).join('')}</div>`,btn('close','知道了','soft')+btn('design:profile',a.profile?'查看人物设定':'生成人物设定','solid'))
 }
 const audio=a?.type===3,text=a?.layout==='仅文字'
 if(audio)return modal('声音怎么做',`<div class="howTo">${[['import','导入本地声音','已经有现成的声音，点「选择声音文件」，或直接把文件拖进来。'],['voice','按人物生成','AI 会按人物小传、性格、年龄和性别写好声音描述和台词，再到这个项目的在线画布里生成约 15 秒的声音（目前只支持 LibTV），做好自动收回来。描述和台词都可以改，改完再生成。'],['check','试听后定稿','每次生成都会多出一段，原来的还在。听着满意就点「定稿」。']].map(([i,title,t])=>`<section>${ico(i)}<div><strong>${title}</strong><p>${t}</p></div></section>`).join('')}</div>`,btn('close','知道了','solid'))
 const steps=[
  ['doc','整理资产清单','剧本会从上一步自动带过来。点「整理资产清单」，AI 会找出人物、场景和道具，再从左侧选一项开始。'],
  ['sliders','核对设定','右侧修改'+categories[p.tab]+'设定。写好的内容会自动保存，锁定的字段会标明要保持不变。']
 ]
 if(sceneImage(a))steps.push(['search','参考图（可跳过）','点「网上找图」，会找好一批图摆在这里，挑喜欢的点「用作参考」。选一张照着画，选两张以上再点「融合」。不选就只按剧本和设定来画。'])
 else if(a?.type===2&&!text)steps.push(['layers','选道具参考图','在网上、Eagle 或电脑里找图，点「用作参考」。选一张照着画，选两张以上再点「融合」，指定各参考形状、材质还是配色。'])
 else if(!text)steps.push(['layers','选择参考（可跳过）',!p.tab?'在网上找到图后点「用作参考」，或直接导入照片。「加要求再生成」里会列出这次真正用到的参考图，多张图可分别指定五官、发型或服装。':'拖入或粘贴图片，也可以只用文字。点图片下面的「用作参考」就会照着它画，旁边的小按钮可以指定参考哪里。'])
 if(text)steps.push(['pen','生成描述','点「加要求生成」写上额外信息，点「生成描述」，写好后可以编辑、复制或保存。'])
 else steps.push(['pen','生成图片','点图上的「生成图片」，会自动写提示词并画好。想先写要求、选参考图或看提示词，点旁边的「加要求生成」。有图以后，这两个按钮在右上角，叫「重新生成」和「加要求再生成」。'],['view','改到满意','点图片下面的「修改」，写一句想改哪里。会多出一张新的，原来那张还在。'])
 if(!text)steps.push(['import','定稿','满意就点那张图下面的「定稿」，后面会自动用它。'+(a?.type===0?'正面肖像定稿后，图下面会出现「生成四宫格」。':'')])
 modal('操作指南',`<div class="howTo">${steps.map(([iconName,name,info])=>`<section>${ico(iconName)}<div><strong>${name}</strong><p>${info}</p></div></section>`).join('')}</div>`,btn('close','知道了','solid'))
}
function visitStep(key,anchor){
 if(key==='extend'){
  const portrait=portraitFinal(a)
  if(portrait)return expansionMenu(portrait,anchor)
  visitStep('head')
  toast(headReady(a)?'先选一张正面肖像定稿，再生成四宫格':'先生成或导入一张正面肖像，再定稿')
  return
 }
 if(key==='casting'){
  if(a.layout!=='正面肖像')chooseLayout('正面肖像')
  if(secondaryFace(a)&&(!a.faceRoute||a.faceRoute==='text'))return chooseFaceRoute()
  return visitStep('reference')
 }
 if(key==='route')return chooseFaceRoute()
 if(key==='design'||key==='wardrobe')return designDialog(key==='design'?'profile':'wardrobe')
 if(key==='single')return promptDialog()
 if(key==='sheet'&&!sheetReady(a))return toast('先在满意的正面肖像上点「定稿」，再点「生成四宫格」')
 if(key==='settings'){
  toggleRail('R',true)
  const field=$('#inspector .desc');field?.focus();field?.scrollIntoView({block:'nearest'});return
 }
 if(key==='write'||key==='finishText')return openGen()
 if(key==='reference'){
  if(!p.tab&&!['背面参考','局部细节'].includes(a.layout)){
   if(a.layout==='人物四宫格')chooseLayout('正面肖像')
   if(!inOrder(a).some(m=>m.kind==='参考'))return searchDialog()
   openFiltered('参考')
  }else openFiltered('参考')
  return
 }
 if(key==='head'||key==='sheet'){
  mode=0;castOpen=true;filter='全部'
  const layout=key==='head'?'正面肖像':'人物四宫格'
  chooseLayout(layout)
  const card=$('[data-output="'+layout+'"]')
  card?.scrollIntoView({block:'nearest'});card?.querySelector('button')?.focus({preventScroll:true});return
 }
 if(key==='import')return pick('candidate',a.layout)
 if(key==='finish'){
  if(currentResult(a))return openFiltered('候选')
  if(approved(a))return openFiltered('已定稿')
  if(inOrder(a).length)return openFiltered('全部')
  return pick('candidate',a.layout)
 }
}
function separateSheet(x){
 return x.type===0&&x.layout==='人物四宫格'&&Array.isArray(x.sheetRefs)
}
function connected(x,m){
 if(x.extensionFrom)return x.extensionFrom===m.id
 if(directPortrait(x)||sceneRoute(x)==='text')return false
 return separateSheet(x)?x.sheetRefs.includes(m.id):m.enabled
}
// 这张图现在是不是在给 AI 当参考。人物的参考图只管正面肖像，和正在看哪一种图无关。
const inUse=(x,m)=>!!m.enabled&&!m.offBoard&&!m.archived&&!directPortrait(x)&&sceneRoute(x)!=='text'
function useRef(x,m,on){
 if(on)restoreNode(m)
 if(x.type!==0)return connectMedia(x,m,on)
 m.enabled=m.short=on
 delete x.handoff
 if(on&&x.layout!=='仅文字')x.mode='自动匹配'
}
function connectMedia(x,m,on){
 if(on&&sceneImage(x)){
  if(x.sceneRoute==='text'){
   for(const item of x.items)item.enabled=false
  }
  x.sceneRoute='reference'
 }
 if(x.extensionFrom){if(on!==(m.id===x.extensionFrom))toast('现在按已定稿的正面肖像生成。想换一张脸，先删除它的定稿');return}
 if(separateSheet(x)){
  x.sheetRefs=x.sheetRefs.filter(id=>id!==m.id)
  if(on)x.sheetRefs.push(m.id)
 }else m.enabled=on
 delete x.handoff
 if(on&&x.layout!=='仅文字')x.mode='自动匹配'
}
function showTaskDialog(job=null){
 const audio=a.type===3,text=task.key==='仅文字',visual=[1,2].includes(a.type)&&!text
 const stale=visual&&!visualRequestMatches(a,task)
 const pending=visual&&blockingImage(a)
 const sceneSend=a.type===1&&!text&&task.asset===a.id
 const canSend=canBanana(a)&&!stale&&!pending
 let info=canBanana(a)?'提示词可以直接改。点生成后，会先请你确认用哪个模型。':text?'这是 AI 写的描述，可编辑、复制或保存草稿。':'提示词可以直接改。'
 if(stale)info='这是上次的提示词，参考图、用途或设定已变化。可编辑另存，想用现在的选择，请回到资产页重新生成提示词。'
 else if(pending){
  if(job===pending&&busy(job)&&job.phase!=='取回中')info='正在用下方的提示词和参考图生成图片。现在修改只能另存为草稿，不影响这一张。'
  else info='上一张还没有结果。可以先改、复制或保存草稿，等上一张有结果后再生成。'
 }else if(visual&&job?.kind==='generate')info='这是该次任务的提示词。修改后可另存草稿，重新生成前会请你确认。'
 const refs=referenceStrip(task.refs,true,audio)
 const title=visual?(stale?'上次提示词':'提示词')+' · '+task.name+' · '+task.layout:task.layout+' · '+a.name
 modal(title,`<div class="reviewBox"><div class="row reviewModel"><span id="editorProgress">${pauseJobButton(p.work.find(j=>j.asset===a.id&&busy(j)))}</span></div><p class="dim" id="draftInfo">${info}</p>
 ${refs?`<div class="reviewSources">${refs}${btn('revealTask','在访达中显示','tiny dim')}</div>`:''}
 ${outfitSummary(task)}<label for="prompt">${text?'完整描述':'完整提示词'} · 可编辑</label><textarea rows="${visual?14:10}" id="prompt">${esc(task.text)}</textarea>
 <div id="copyHelp" role="status"></div></div>`,
 btn('saveDraft','保存草稿','soft')+btn('copy',ico('copy')+(text?'复制描述':'复制提示词'),sceneSend||canSend?'soft':'solid')+(sceneSend?btn('sendScenePrompt',ico('spark')+'生成图片','solid'):canSend?btn('bananaReview',ico('spark')+'生成','solid'):btn('close','关闭','soft')),visual)
 if(sceneSend)syncSceneSend()
 else if(visual&&pending)$('#draftInfo').dataset.waitingImage=pending.id
}
async function copyCurrent(){
 const field=$('#prompt'),value=field?.value.trim()
 if(!value)return toast('请先填写内容')
 const copied=task
 await bridge('copy',value)
 if(copied!==task||!field.isConnected)return
 const help=$('#copyHelp')
 if(!help||task.asset!==a?.id)return toast('已复制到剪贴板')
 if([1,2].includes(a.type)&&task.key!=='仅文字'){help.textContent='提示词已复制';return}
 const text=a.layout==='仅文字'
 a.handoff=a.layout;save()
 help.innerHTML=text?'描述已复制，可继续编辑或保存草稿。':
  `<span>已复制文字。${task.refs.length?'请另附参考文件。':''}完成后回来导入。</span>${btn('importReady',ico('import')+'导入成图','soft tiny')}`
 help.scrollIntoView({block:'nearest'})
}
