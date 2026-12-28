// These are artistic presets. Height changes the suggestion, never a confirmed ratio.
const figureGroups={
 child:[[4,'婴儿 · 头大四肢短'],[5,'幼儿 · 身形圆润'],[5.5,'学龄前 · 肩窄腿短'],[6,'儿童 · 四肢舒展'],[6.5,'大童 · 略显稚气'],[7,'少年 · 身形抽长']],
 adult:[[6,'头大身形紧凑'],[6.5,'头部占比稍大'],[7,'自然匀称'],[7.5,'略显修长'],[8,'修长挺拔']]
}
// 「八岁」「六十八岁」「12岁」都要认得；认不出返回 NaN。
function yearsIn(text){
 const m=String(text||'').match(/(\d{1,3}|[零〇一二两三四五六七八九十百]{1,5})\s*多?\s*周?岁/)
 if(!m)return NaN
 if(/\d/.test(m[1]))return +m[1]
 const n=c=>'零一二三四五六七八九'.indexOf(c.replace('〇','零').replace('两','二'))
 let sum=0,last=0
 for(const c of m[1])if(c==='十'){sum+=(last||1)*10;last=0}else if(c==='百'){sum+=(last||1)*100;last=0}else last=n(c)
 return sum+last
}
function figureGroup(x,height){
 const age=String(x.fields.年龄||'').trim()
 const years=[yearsIn(/^\d{1,3}$/.test(age)?age+'岁':age),yearsIn(x.name)].find(n=>n>=0)
 if(/个月|月龄|新生儿/.test(age))return 'child'
 if(years>=0)return years<18?'child':'adult'
 if(/儿童|幼儿|婴儿|少年|小学生|中学生|男孩|女孩/.test(age))return 'child'
 if(/成年|成人|青年|中年|老年|老人/.test(age))return 'adult'
 return height>0&&height<150?'child':'adult'
}
function suggestedHeads(group,height){
 if(!(height>0))return null
 if(group==='child'){
  if(height<75)return 4
  if(height<100)return 5
  if(height<115)return 5.5
  if(height<130)return 6
  return height<152?6.5:7
 }
 if(height<155)return 6.5
 if(height<170)return 7
 return height<185?7.5:8
}
function figureTemplate(group,ratio){
 const choices=figureGroups[group]
 const [size]=choices.reduce((best,item)=>Math.abs(item[0]-ratio)<Math.abs(best[0]-ratio)?item:best)
 const key=group+'-'+size
 const label=(group==='child'?'少儿':'成人')+' · '+size+'头身'
 return {template:true,layoutKey:key,version:'白模-v1-'+key,name:label+'白模',roles:['版式与身材比例参考']}
}
function templatePath(ref){
 if(ref?.layoutKey?.startsWith('mood-'))return 'moods/'+encodeURIComponent(ref.layoutKey.slice(5))+'.jpg'
 return ref?.layoutKey?'layouts/'+encodeURIComponent(ref.layoutKey)+'.jpg':'layout.jpg'
}
function retiredTemplate(ref){
 return ref.template&&['adult-8.5','adult-9'].includes(ref.layoutKey)
}
function profileHeight(value){
 const match=String(value||'').trim().match(/^(\d+(?:\.\d+)?)\s*(厘米|公分|cm|米|m)?$/i)
 if(!match)return NaN
 return Number(match[1])*(/^(米|m)$/i.test(match[2])?100:1)
}
function currentTemplate(x){
 const height=profileHeight(x.fields.身高)
 const group=x.figureGroupOverride||figureGroup(x,height)
 const saved=parseFloat(x.fields.头身比)
 const ratio=saved>0&&saved<=8?saved:suggestedHeads(group,height)
 return ratio?figureTemplate(group,ratio):null
}
function suggestProfileRatio(x,heightChanged=false){
 const field=document.querySelector('#inspector [data-field="头身比"]')
 if(!field||field.readOnly)return
 const height=profileHeight(x.fields.身高)
 const group=x.figureGroupOverride||figureGroup(x,height)
 const suggested=suggestedHeads(group,height)
 field.placeholder=suggested?'建议'+suggested+'头身':'待补充'
 if(heightChanged&&suggested){
  field.value=suggested+'头身'
  x.fields.头身比=field.value
 }
 field.title=field.value||field.placeholder
}
function wireProportions(box,x){
 const height=box.querySelector('#shapeHeight'),ratio=box.querySelector('#shapeRatio')
 const choices=box.querySelector('#figureChoices'),preview=box.querySelector('#figurePreview')
 const picker=box.querySelector('#figureGroup')
 let manual=false
 let selectedGroup=x.figureGroupOverride||''
 function refresh(suggest){
  const cm=height.valueAsNumber
  const group=selectedGroup||figureGroup(x,cm)
  const recommendation=suggestedHeads(group,cm)
  picker.value=group
  if(suggest&&!manual)ratio.value=recommendation??''
  const chosen=ratio.valueAsNumber
  const tags=figureGroups[group].map(([n,description])=>{
   const recommended=n===recommendation?'推荐 · ':''
   return '<button type="button" class="soft" data-heads="'+n+'" aria-pressed="'+(n===chosen)+'">'+recommended+n+'头身 · '+description+'</button>'
  }).join('')
  choices.innerHTML='<div class="chips shapeChoices">'+tags+'</div>'
  if(!preview)return
  if(chosen>8){preview.textContent='四宫格白模最高支持8头身，请调整比例。';return}
  if(!(chosen>0)){preview.replaceChildren();return}
  const ref=figureTemplate(group,chosen)
  const approx=ref.layoutKey!==group+'-'+chosen?'，按'+chosen+'头身生成':''
  preview.innerHTML='<img alt="" src="'+templatePath(ref)+'"><span>本次参考　'+ref.name+approx+'</span>'
 }
 height.addEventListener('input',()=>refresh(true))
 ratio.addEventListener('input',()=>{manual=!!ratio.value;refresh(false)})
 picker.addEventListener('change',()=>{
  selectedGroup=picker.value
  box.dataset.overrideGroup=selectedGroup
  manual=false
  refresh(true)
 })
 choices.addEventListener('click',event=>{
  const button=event.target.closest('[data-heads]')
  if(!button)return
  manual=true
  ratio.value=button.dataset.heads
  refresh(false)
  choices.querySelector('[data-heads="'+ratio.value+'"]')?.focus({preventScroll:true})
 })
 refresh(!ratio.value||ratio.valueAsNumber>8)
}

// The portrait and the mannequin always occupy slots 1 and 2. Clothing
// belongs to the selected portrait, never to the general face picker.
const outfitParts=['上装','下装','外套','内搭','连体装','鞋袜','头饰','配饰','腰带','面料','纹样','配色']
const outfitLimit=9
function outfitPanel(){
 return `<section id="outfitPanel" aria-label="人物服装">
  <label for="outfitNote">人物服装<span>（选填）</span></label>
  <textarea id="outfitNote" rows="3" placeholder="例如，穿米白色棉麻长衫，袖口收紧，腰间系深棕色布带"></textarea>
  <div class="row outfitHeading"><strong class="grow">服装参考图</strong><button type="button" class="soft tiny" data-outfit-eagle>${ico('layers')}从 Eagle 选</button><button type="button" class="soft tiny" data-outfit-add>${ico('plus')}添加图片</button></div>
  <p class="sub" id="outfitHint"></p>
  <div id="outfitList"></div>
  <p id="outfitAlert" role="alert"></p>
 </section>`
}
const ownClothes=x=>styleClothing(x)||String(x?.autoWardrobe?.outfit||'').trim()
function wireOutfit(box,person,head,look=null){
 const panel=box.querySelector('#outfitPanel')
 if(!panel)return
 const owner=p,old=head&&person.sheetOutfit?.portrait===head.id?person.sheetOutfit:null
 const images=structuredClone(look?look.images||(look.image?[look.image]:[]):old?.images||[])
 const note=panel.querySelector('#outfitNote'),list=panel.querySelector('#outfitList')
 const add=panel.querySelector('[data-outfit-add]'),alert=panel.querySelector('#outfitAlert')
 const confirm=box.closest('.modal').querySelector('[data-a="confirmShape"]')
 let loading=false
 note.value=look?look.outfit||'':old?.note||styleForImage(owner,person,head)?.outfit||ownClothes(person)
 const costumes=projectWardrobes(owner)
 if(costumes.length){
  const chooser=document.createElement('select')
  chooser.className='projectOutfits'
  chooser.setAttribute('aria-label','从项目选服装')
  chooser.innerHTML='<option value="">自己写服装要求</option>'+wardrobeOptions(costumes)
  chooser.onchange=()=>{
   const y=costumes.find(x=>x.id===chooser.value)
   if(!y)return note.focus()
   note.value=styleClothing(y)
  }
  const match=()=>{chooser.value=[person,...costumes].find(y=>costumes.includes(y)&&styleClothing(y)===note.value.trim())?.id||''}
  match();note.addEventListener('input',match)
  note.before(chooser)
 }
 const current=()=>box.isConnected&&person===a&&owner===p
 function draw(){
  const multi=images.length>1
  add.disabled=panel.querySelector('[data-outfit-eagle]').disabled=loading||images.length>=outfitLimit
  confirm.disabled=loading
  panel.querySelector('#outfitHint').textContent=loading?'正在添加服装图…':
   multi?'已添加'+images.length+'张，逐张选择参考部位，可多选。只参考服装，不改变长相和比例。':
   images.length?'默认参考整套服装，也可以只选需要的部位。':'可以只写要求，也可添加图片。图1为人物，图2为白模。'
  list.innerHTML=images.length?images.map((m,i)=>{
   const parts=multi?outfitParts:['整套服装',...outfitParts]
   return `<div class="outfitRow" data-outfit-index="${i}">
    <div class="row"><b>图${i+3}</b><span class="grow truncate sub" title="${esc(m.name)}">${esc(m.name)}</span>
    <button type="button" class="icon mini" data-remove-outfit aria-label="移除图${i+3}" title="移除">${ico('close')}</button></div>
    <div class="outfitDetail"><button type="button" class="outfitPhoto" data-photo aria-expanded="false" title="放大或收起"><img alt="图${i+3}服装" src="${source(m)}"></button>
     <div class="chips shapeChoices" role="group" aria-label="图${i+3}参考部位">${parts.map(k=>`<button type="button" class="soft" data-outfit-part="${k}" aria-pressed="${m.roles.includes(k)}">${k}</button>`).join('')}</div>
    </div></div>`
  }).join(''):`<button type="button" class="outfitDrop" data-outfit-add ${loading?'disabled':''}>${ico('plus')}<span>选择或拖入服装图</span><small>支持多选，最多${outfitLimit}张</small></button>`
 }
 function normalize(){
  for(const m of images){
   if(images.length>1)m.roles=m.roles.filter(r=>r!=='整套服装')
   else if(!m.roles.length)m.roles=['整套服装']
  }
 }
 async function attach(files,origin,get){
  if(loading)return
  loading=true;alert.textContent='';draw()
  try{
   const picked=get?await get():files?await dropFiles(files,origin,true):await bridge('pick','image')
   if(!current()||!picked?.length)return
   const seen=new Set([head?.file,...images.map(m=>m.file)])
   const fresh=picked.filter(f=>{
    if(!f.value||seen.has(f.value))return false
    seen.add(f.value);return true
   })
   if(images.length+fresh.length>outfitLimit){alert.textContent='最多添加9张服装图，本次还可添加'+(outfitLimit-images.length)+'张。';return}
   for(const f of fresh)images.push({id:uid(),file:f.value,name:f.name,outfit:true,roles:[]})
   if(fresh.length!==picked.length)alert.textContent='已跳过重复图片或本次正面肖像。'
   normalize()
  }catch(e){alert.textContent=e.message||String(e)}
  finally{loading=false;if(current())draw()}
 }
 panel.addEventListener('click',e=>{
  const button=e.target.closest('button')
  if(!button||loading)return
  if(button.hasAttribute('data-outfit-add'))return void attach()
  if(button.hasAttribute('data-outfit-eagle'))return void attach(null,'',()=>eaglePick({kind:'style',text:note.value,title:'从 Eagle 选服装参考图'}))
  const row=button.closest('[data-outfit-index]')
  if(!row)return
  const i=Number(row.dataset.outfitIndex),m=images[i]
  if(button.hasAttribute('data-photo')){
   button.setAttribute('aria-expanded',String(row.classList.toggle('expanded')));return
  }
  alert.textContent=''
  if(button.hasAttribute('data-remove-outfit')){images.splice(i,1);normalize();draw();return}
  const part=button.dataset.outfitPart
  if(!part)return
  m.roles=part==='整套服装'?[part]:m.roles.includes(part)?m.roles.filter(k=>k!==part):[...m.roles.filter(k=>k!=='整套服装'),part]
  normalize()
  row.classList.remove('missing')
  for(const b of row.querySelectorAll('[data-outfit-part]'))b.setAttribute('aria-pressed',String(m.roles.includes(b.dataset.outfitPart)))
 })
 for(const type of ['dragover','dragleave','drop','paste'])panel.addEventListener(type,e=>{
  if(type==='dragleave'){if(!panel.contains(e.relatedTarget))panel.classList.remove('dragOver');return}
  const files=[...((e.dataTransfer||e.clipboardData)?.files||[])]
  if(type==='paste'&&!files.length)return
  e.preventDefault();e.stopPropagation()
  if(type==='dragover'){panel.classList.add('dragOver');return}
  panel.classList.remove('dragOver')
  if(files.length)void attach(files,e.isTrusted?type:'')
 })
 box.readOutfit=()=>{
  if(!current()||loading)return null
  if(!head||(!box.dataset.portrait&&taskMedia(person)[0]?.id!==head.id)){
   toast('正面肖像已变化，请重新确认');return null
  }
  const missing=images.findIndex(m=>!m.roles.length)
  if(missing>=0){
   const row=list.children[missing]
   row.classList.add('missing');row.scrollIntoView({block:'nearest'})
   row.querySelector('[data-outfit-part]').focus({preventScroll:true})
   alert.textContent='请为图'+(missing+3)+'选择参考部位。'
   toast(alert.textContent);return null
  }
  return {portrait:head.id,note:note.value.trim(),images:structuredClone(images)}
 }
 draw()
}
