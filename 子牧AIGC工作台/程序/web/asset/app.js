'use strict'
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)], root=document.documentElement
root.classList.toggle('dark',!!window.initialDark)
const bridge=(op,value='',more={})=>window.desk.postMessage({op,value,...more})
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const btn=(action,label,style='',title='')=>`<button type="button" class="${style}" data-a="${esc(action)}" ${title?'title="'+esc(title)+'" aria-label="'+esc(title)+'"':''}>${label}</button>`
const icon=(action,i,title,c='')=>btn(action,ico(i),'icon '+c,title), symbols=['person','scene','box','voice']
const source=(m,size=512)=>m.template?templatePath(m):'media/'+encodeURIComponent(m.file)+(size?'?size='+size:'')
document.addEventListener('error',e=>{
 const image=e.target
 if(!(image instanceof HTMLImageElement)||!image.src.includes('/asset/media/'))return
 image.alt=image.title='原图不可用，请点「…」找回原图'
 image.classList.add('missingFile')
},true)
const shot=n=>p.shots.find(s=>s.n===n), cat=()=>visibleAssets(p).filter(x=>x.type===p.tab), final=a=>a?.items.find(m=>m.id===a.final)
let returnedId=null,castOpen=false;let db,p,a,mode=0,part=0,filter='全部',compare=[],collapsed={},zoom={x:0,y:0,z:1},viewer=null,query='',msgTimer,drag=null,dropTime=0,task=null,editLinks=[],popAnchor=null,ready=false
const returnedPic=()=>a?.items.find(m=>m.id===returnedId&&!m.archived)
const activePic=()=>returnedPic()||final(a)||a?.items.find(m=>m.id===a.preview)||a?.items.find(m=>!m.archived)
function toast(text){clearTimeout(msgTimer);$('#toast').textContent=text;$('#toast').classList.remove('undo');$('#toast').classList.add('show');msgTimer=setTimeout(()=>$('#toast').classList.remove('show'),2400)}
window.addEventListener('unhandledrejection',e=>toast(e.reason?.message||String(e.reason)))
window.addEventListener('error',e=>toast('操作未完成 · '+e.message))
function save(project=p){if(!ready)return;project.updated=Date.now();bridge('save',JSON.stringify(db)).catch(e=>toast('未保存 · '+e.message))}
function selectProject(pr,importing=false){
 if(pr!==p)for(const d of $$('dialog[open]'))d.close() // 换项目：没点完的确认窗、选图窗等于取消
 pr.work??=[];if(!importing)syncRoomFiles(pr);p=pr;db.active=p.id;query='';collapsed={};bridge('tab',String(p.tab));selectAsset(p.choice[p.tab])}
function selectAsset(id){id=p.assets.find(x=>x.id===id)?.styleParent||id;returnedId=null;castOpen=false;a=cat().find(x=>x.id===id)||cat()[0];p.choice[p.tab]=a?.id||'';part=0;mode=a?.type===3&&a.layout!=='仅文字'?1:0;compare=[];zoom={x:0,y:0,z:1};filter='全部';render();save()}
// 只改有变化的地方。图片一直是页面上原来那个，不会拆掉重来，所以不会闪
const nodeKey=n=>n.nodeType===1?n.dataset.picture||n.dataset.output||n.dataset.slot||'':''
function patch(old,now){
 const want=new Set([...now.childNodes].map(nodeKey)),kept=new Map()
 for(const n of [...old.childNodes]){const k=nodeKey(n);if(!k)continue;if(want.has(k)&&!kept.has(k))kept.set(k,n);else n.remove()}
 let at=old.firstChild
 for(const n of [...now.childNodes]){
  const k=nodeKey(n);let o=k?kept.get(k):at
  if(!o||!k&&nodeKey(o)||o.nodeName!==n.nodeName){old.insertBefore(n,at);continue}
  if(o===at)at=at.nextSibling;else old.insertBefore(o,at)
  if(o.nodeType!==1){if(o.data!==n.data)o.data=n.data;continue}
  const same=o.nodeName==='IMG'&&o.getAttribute('src')===n.getAttribute('src')
  for(const {name} of [...o.attributes])if(!n.hasAttribute(name)&&!(same&&['class','title'].includes(name)))o.removeAttribute(name)
  for(const {name,value} of n.attributes)if(o.getAttribute(name)!==value&&!(same&&name==='class'))o.setAttribute(name,value)
  patch(o,n)
 }
 while(at){const next=at.nextSibling;at.remove();at=next}
}
function repaint(el,html){const t=document.createElement('template');t.innerHTML=html;patch(el,t.content)}
function render(){library();heading();stage();inspect();syncAssetProgress()}
function library(){
 const pos=$('.tree')?.scrollTop||0
 $('#library').innerHTML=`<div class="inside">${btn('projects',`<img class="app-logo" src="AssetDesk.png" alt="" draggable="false"><div class="grow"><strong class="truncate">${esc(p.name)}</strong><div class="sub truncate">${p.version||'本地项目'} · ${p.shots.length}个镜头</div></div>${ico('down')}`,'proj','切换项目')}<div class="search">${ico('search')}<input id="search" placeholder="搜索${categories[p.tab]}" value="${esc(query)}"><span>⌘F</span></div><div class="scroll tree"></div><div class="foot">${footActions()}</div></div>`
 tree();$('.tree').scrollTop=pos
}
function tree(){
 let items=cat().filter(x=>(x.name+' '+x.description).toLowerCase().includes(query.trim().toLowerCase()))
 let html=`<div class="row treehead">${categories[p.tab]}资产 · ${items.length}${icon('create','plus','新建'+categories[p.tab],'mini')}</div>`
 const el=$('.tree'),put=h=>{if(el._html!==h){el._html=h;el.innerHTML=h}} // 内容没变就不重画
 if(!p.tab&&items.length)return put(html+faceTree(items))
 let groups=new Set()
 for(let x of items){
 if(x.group&&!groups.has(x.group)){groups.add(x.group);html+=btn('group:'+x.group,ico(symbols[x.type])+'<span class="grow" style="text-align:left">'+esc(x.group)+'</span><span class="end">'+ico(collapsed[x.group]?'right':'down')+'</span>','branch')}
 if(x.group&&collapsed[x.group]&&!query)continue
 let pic=final(x)
 html+=btn('asset:'+x.id,(x.group?'':pic&&x.type!==3?`<img class="avatar" src="${view(pic,128,x)}">`:ico(symbols[x.type]))+`<span class="grow truncate">${esc(x.group?x.name.replace(x.group+' · ',''):x.name)}</span><i title="${pic?'已定稿':x.items.length?'已导入':'待生成'}" class="dot ${pic?'done':x.items.length?'filled':''}"></i>`,'entity '+(x===a?'current ':'')+(x.group?'child':''),x.name)
 }
 put(html+(!items.length?vacant(query?'search':symbols[p.tab],query?'没有匹配的资产':'点击＋添加第一项','','','tiny'):''))
}
// 标题栏的按钮只跟着「选中的是谁」变，不跟着标签变；内容没变就不重画，不会闪。
function heading(){
 const host=$('#heading'),count=a?inOrder(a).length:0
 const facts=a?[a.layout==='仅文字'?'文字设定':p.tab<=2?statusOf(a):a.final?'已定稿':count?'':'待生成',count?count+(p.tab===3?'段声音':'张图'):'',a.links.length+'个关联镜头'].filter(Boolean).join('　·　'):'当前项目'
 const html=`<div class="titleBlock"><h1 class="truncate">${esc(a?.name||categories[p.tab]+'资产')}</h1><div class="sub truncate">${facts}</div></div>`+(a?writingButton(a)+(p.tab===0&&hasDesign(a)?btn('design:profile',ico('doc')+'人物设定','soft tiny'):'')+easyButtons()+icon('more','more','资产操作'):'')
 if(host._html!==html){host._html=html;host.innerHTML=html}
}
const parts=['完整四宫格','正面肖像','侧面肖像','正面服装','完整背面']
function crop(i,thumb=false){
 const width=1530,height=2720,splitY=907
 const w=i?width/2:width,h=i===0?height:i<3?splitY:height-splitY,x=i===2||i===4?width/2:0,y=i>2?splitY:0
 const img=`<img draggable="false" src="${templatePath(currentTemplate(a))}" alt="${parts[i]}" style="width:${width/w*100}%;height:${height/h*100}%;left:${-x/w*100}%;top:${-y/h*100}%">`
 return thumb?`<span style="display:block;position:absolute;width:100%;aspect-ratio:${w}/${h};top:50%;transform:translateY(-50%)">${img}</span>`:`<div class="sheet" style="--ratio:${w}/${h}" data-ratio="${w/h}">${img}</div>`
}
const tools=()=>`<div class="tools glass">${icon('minus','minus','缩小')}${btn('reset','100%','scale','适应窗口')}${icon('plus','plus','放大')}</div>`
function viewport(m,idx){return `<div class="viewport"><div class="art">${m?`<img class="normal" src="${view(m,0)}">`:crop(idx)}</div></div>${tools()}`}
function empty(i,title,hint,buttons){return vacant(i,esc(title),esc(hint),buttons)}
function stage(){
 syncGuideAndRefs()
 const el=$('#stage')
 el.className=a&&mode===1?'casting':'dotted'
 if(!a){
  const planning=busy(lastWork(p)),script=!!scriptOf(p)
  const title=planning?'正在整理资产清单':!script&&!p.assets.length?'从剧本开始':'添加'+categories[p.tab]+'资产'
  const hint=planning?'整理好后，人物、场景和道具会出现在左侧。':script?'从剧本里自动找出人物、场景和道具，也可以自己新建一项。':'导入剧本，整理人物、场景、道具和音色。也可直接新建一项。'
  el.innerHTML=empty(symbols[p.tab],title,hint,
   (planning?btn('queue','查看进度','solid')+pauseJobButton(lastWork(p),'soft'):script?btn('aiPlan','整理资产清单','solid'):btn('load',ico('import')+'导入剧本','solid'))+
   btn('create','新建'+categories[p.tab],'soft')+btn('workflowHelp','操作指南','dim tiny'));return
 }
 if(p.tab===3||mode===1){gallery();return}
 if(a.layout==='仅文字'){el.className='casting';el.innerHTML=descriptionDesk();if(!p.tab)el.querySelector('.castBody')?.insertAdjacentHTML('afterbegin',designLead());return}
 gallery()
}
function fit(){
 $$('.sheet').forEach(el=>{const host=el.closest('.viewport'),w=host.clientWidth,h=host.clientHeight;el.style.width=Math.max(32,Math.min(w-(viewer?64:w<440?104:154),(h-(viewer?104:48))*Number(el.dataset.ratio)))+'px';el.style.height='auto'})
 transform()
}
function transform(){
 const box=viewer?$('.viewer'):$('#stage'),v=viewer?viewer.zoom:zoom
 if(!box||!v)return
 const obj=box.querySelector('.art')
 if(obj)obj.style.transform=`translate(${v.x}px,${v.y}px) scale(${v.z})`
 let label=box.querySelector('.scale');if(label)label.textContent=Math.round(v.z*100)+'%'
}
function scale(k,cx,cy){
 if(!a||(!viewer&&mode===1))return
 const target=viewer?viewer.zoom:zoom, old=target.z,z=Math.min(5,Math.max(.2,old*k))
 cx??=0;cy??=0
 target.x=cx-(cx-target.x)*z/old;target.y=cy-(cy-target.y)*z/old;target.z=z
 if(!k)Object.assign(target,{x:0,y:0,z:1})
 transform()
}
function presetMenu(anchor,more=false){
 const group=assetPresets[p.tab],keys=layouts[p.tab],common=primaryByType[p.tab]
 const extra=p.tab===0?[]:keys.filter(key=>!common.includes(key))
 const entries=more?extra:common
 const row=key=>{
  const item=group[key],active=key===a.layout
  return btn('layoutOpt:'+keys.indexOf(key),ico(item.icon)+
   `<span class="grow"><strong>${item.label}</strong><span class="sub">${item.hint}</span></span>`+
   (active?ico('check'):''),'presetRow'+(active?' active':''))
 }
 const head=more?btn('presetsBack',ico('left')+'常用预设','dim presetBack')+'<hr>':''
 const foot=more||!extra.length?'':'<hr>'+btn('presetsMore',ico('more')+'<span class="grow">常用预设</span>'+ico('right'),'dim')
 pop(anchor,'<div class="presetMenu">'+head+entries.map(row).join('')+foot+'</div>')
 $('#pop').scrollTop=0
}
function chooseLayout(key,portrait=portraitFinal(a)){
 returnedId=null
 if(!layouts[p.tab].includes(key))return
 if(p.tab===0&&expansionPresets().includes(key)&&portrait&&portraitFinal(a)?.id===portrait.id){
  a.extensionFrom=portrait.id
  if(key==='人物四宫格')a.sheetRefs=[portrait.id]
 }else delete a.extensionFrom
 const wasText=a.layout==='仅文字'
 a.layout=key;a.edited=true;a.manualPreset=true
 a.mode=key==='仅文字'?'纯文字':'自动匹配'
 if(key==='仅文字')mode=0
 else if(p.tab===3)mode=1
 if(!p.tab&&mode===0){castOpen=true}
 if(p.tab!==3){mode=0;filter='全部';compare=[]}
 if(p.tab===3&&key!=='仅文字'&&!wasText){syncGuideAndRefs();save();return}
 keepPosition()
}
const presetRatio=key=>({正面肖像:'3∶4',侧面肖像:'3∶4',半身参考:'3∶4',人物四宫格:'9∶16',人物三视图:'16∶9',正面全身照:'9∶16',特写三视图:'16∶9',场景空镜:'16∶9',反向视角:'16∶9'})[key]
function inspect(keep=false){
 const scroll=keep?$('.stack')?.scrollTop||0:0
 const rail=$('#inspector')
 if(!a){rail.innerHTML='<div class="inside"><div class="railhead"><h2>资产设定</h2></div>'+vacant('sliders','选择一项资产查看设定','','','tiny')+'</div>';return}
 const sample=shot(a.links[0])
 rail.innerHTML=`<div class="inside"><div class="row railhead"><h2>${categories[p.tab]}设定</h2>${icon('rename','pen','修改名称','mini dim')}</div><div class="scroll stack">
 ${!p.tab?'<section id="flowInfo" class="block">'+castInfo()+'</section>':''}
 <section class="block"><h3>${p.tab===3?'剧本里的台词':'剧本描述'}</h3><textarea rows="3" class="desc" data-prop="${p.tab===3?'voice':'description'}" placeholder="输入${p.tab===3?'对白':'剧本中的描述'}…">${esc(p.tab===3?a.voice:a.description)}</textarea>
 ${p.tab===3?`<textarea class="desc" style="margin-top:8px" data-prop="description" placeholder="这个人的声音是什么样的，例如低沉、语速慢">${esc(a.description)}</textarea>`:''}</section>
 ${a.designNote?'<section class="block designSuggestion"><h3>AI设计建议</h3><p class="copyable">'+esc(a.designNote)+'</p>'+btn('personDiscuss',ico('chat')+'带着建议深入讨论','soft tiny')+'</section>':''}
 <section class="block"><div class="row"><strong>${['外形与造型','环境与空间','外观与状态','声音特征'][p.tab]}</strong>${btn('lockall',a.locked.length && fields[p.tab].filter(k=>a.fields[k]).every(k=>a.locked.includes(k))?'全部解锁':'全部锁定','mini tiny dim','锁定后写入提示词')}</div>
 ${fields[p.tab].map((k,i)=>{const lock=a.locked.includes(k);return `<div class="param"><span>${k}</span><input data-field="${k}" value="${esc(a.fields[k])}" title="${esc(a.fields[k]||k)}" placeholder="待补充" ${lock?'readonly':''}>${icon('lock:'+i,lock?'lock':'unlock',lock?'解锁'+k:'锁定'+k,'mini '+(lock?'accent':''))}</div>`}).join('')}</section>
 <section class="block"><div class="row" style="margin-bottom:9px"><strong>关联镜头</strong>${icon('link','link','关联镜头','mini dim')}</div><div class="chips">${a.links.slice(0,8).map(n=>btn('shot:'+n,'镜'+esc(n),'soft')).join('')}${a.links.length>8?btn('link','+'+(a.links.length-8),'soft'):''}${!a.links.length?btn('link','关联镜头','soft'):''}</div>${sample?`<div class="excerpt copyable">${esc(sample.body.replace(/机位与取景.*?\n\n/,'').replace('人物与动作','').trim())}</div>`:''}</section>
 </div>${a.layout==='仅文字'||p.tab===3?'':`<div class="bottom"><span id="railFind">${railFind(a)}</span></div>`}</div>`
 if(!p.tab)suggestProfileRatio(a)
 if(visualImage(a))syncGuideAndRefs()
 $('.stack').scrollTop=scroll
}
function gallery(){
 if(filter==='已定稿'&&p.tab!==3&&!a.items.some(m=>isDone(a,m)))filter='全部' // 最后一张定稿也撤掉了，回到全部
 if(p.tab!==3){
  const groups=pictureGroups()
  $('#stage').className='casting' // 有图没图都是同一个框，切标签不会跳
  repaint($('#stage'),pictureDesk(groups))
  const sc=$('.castScroll');if(sc)sc.scrollTop=0 // 换了资产或标签从头看；要留在原处的，由 keepPosition 放回去
  return
 }
 voiceDesk()
}
// offBoard：没有被选用的图（网上找来的备选、收起的图）
function restoreNode(m){
 if(!m.offBoard)return
 m.enabled=!!m.offBoard.connected
 delete m.offBoard
}
function hidePop(){$('#pop').innerHTML='';popAnchor=null}
function pop(anchor,html){
 if(!anchor)return
 const r=anchor.getBoundingClientRect(),el=$('#pop')
 popAnchor=anchor;el.innerHTML=html;el.style.left='0';el.style.top='0';el.style.bottom=''
 const w=el.offsetWidth,h=el.offsetHeight
 el.style.left=Math.max(10,Math.min(innerWidth-w-10,r.left+r.width/2-w/2))+'px'
 el.style.top=Math.max(10,Math.min(innerHeight-h-10,r.bottom+6+h>innerHeight-10?r.top-h-6:r.bottom+6))+'px'
}
function modal(title,content,foot='',wide=false){
 hidePop();viewer=null
 showOverlay(`<div class="modal ${wide?'wide':''}" role="dialog" aria-modal="true"><div class="row"><h2 class="truncate">${esc(title)}</h2>${icon('close','close','关闭','soft')}</div><div class="scroll">${content}</div>${foot?`<div class="bottomrow">${foot}</div>`:''}</div>`)
}
function showOverlay(content){
 const overlay=$('#overlay')
 overlay.innerHTML=content
 overlay.hidden=false
}
function close(){
 const overlay=$('#overlay')
 overlay.hidden=true
 overlay.replaceChildren()
 hidePop();viewer=null;transform()
}
function projects(){
 modal('项目列表',`<div class="cardlist">${[...db.projects].sort((x,y)=>y.updated-x.updated).map(pr=>btn('project:'+pr.id,`<span class="logo">${ico('layers')}</span><span class="grow truncate"><b class="truncate">${esc(pr.name)}</b><span class="sub">${pr.shots.length}镜 · ${pr.assets.length}项资产 · ${new Date(pr.updated).toLocaleDateString('zh-CN')}</span></span>${pr===p?ico('check'):ico('right')}`,'listrow '+(pr===p?'current':''))).join('')}</div>`,btn('projectName','修改项目名称','soft')+btn('new','新建空项目','soft')+btn('load','导入剧本','solid'))
}
function nameDialog(type){
 const titles={create:'新建'+categories[p.tab],rename:'修改名称',new:'新建项目',projectName:'修改项目名称'}
 modal(titles[type],`<label>名称</label><input id="name" maxlength="76" autocomplete="off" value="${esc(type==='rename'?a.name:type==='projectName'?p.name:'')}">`+(type==='new'?'<label>粘贴剧本（选填）</label><textarea id="plain" rows="7" placeholder="也可以从文件导入Markdown、Word、PDF或曲镜JSON"></textarea>':''),btn('close','取消','soft')+btn('nameSave:'+type,'确定','solid'))
 $('#name').focus();$('#name').select()
}
function book(n){
 if(!p.shots.length){modal(p.name,`<div class="copyable" style="white-space:pre-wrap">${esc(p.text||'这个项目还没有剧本。先回「剧本」这一步写好或导入。')}</div>`,btn('load','导入剧本','solid'),true);return}
 const find=Math.max(0,p.shots.findIndex(s=>s.n===n))
 modal(p.name+' · '+p.shots.length+'镜',`<div class="book"><nav>${p.shots.map((s,i)=>btn('jump:'+i,`<span class="truncate">${esc(s.n+'　'+s.name)}</span>`,find===i?'tint':'')).join('')}</nav><div class="pages">${p.shots.map((s,i)=>`<article id="s${i}" class="${i===find?'hit':''}"><span class="sub">${esc(s.group)}</span><h3>镜${esc(s.n)}　${esc(s.name)}</h3>${esc(s.body)}<div class="chips" style="margin-top:12px">${visibleAssets(p).filter(x=>x.links.includes(s.n)).map(x=>btn('goto:'+x.id,ico(symbols[x.type])+esc(x.name),'soft')).join('')}</div></article>`).join('')}</div></div>`,'',true)
 jump(find)
}
function jump(i){
 const el=$('#s'+i);if(!el)return
 $$('.pages article').forEach(e=>e.classList.toggle('hit',e===el));$$('.book nav button').forEach((b,j)=>b.classList.toggle('tint',Number(i)===j))
 el.scrollIntoView({block:'start'});$('.book nav .tint')?.scrollIntoView({block:'nearest'})
}
function linkDialog(){
 editLinks=a.links.slice()
 if(!p.shots.length){modal('关联镜头',vacant('board','当前剧本没有可识别的镜号','可导入带有「镜01」标题的分镜稿。','','small'));return}
 modal('关联镜头 · '+a.name,`<div class="shotList">${p.shots.map((s,i)=>btn('toggleLink:'+i,`<span class="truncate">${esc(s.n+' '+s.name)}</span>`,editLinks.includes(s.n)?'tint':'soft')).join('')}</div>`,btn('close','取消','soft')+btn('saveLinks','完成','solid'),true)
}
function showViewer(id){
 let m=a.items.find(x=>x.id===id);if(!m)return
 const ids=m?(pictureGroups().find(([,items])=>items.includes(m))?.[1]||a.items.filter(x=>groupOf(x)===groupOf(m)).reverse()).map(x=>x.id):[]
 viewer={id:m?.id,ids,idx:part,zoom:{x:0,y:0,z:1}}
 drawViewer()
}
function drawViewer(){
 const m=a.items.find(x=>x.id===viewer.id),ids=viewer.ids
 const label=m?(m.styleLabel?m.styleLabel+' · ':'')+(groupOf(m)==='参考'?'参考图':groupName(a,groupOf(m)))+'　'+(ids.indexOf(m.id)+1)+' / '+ids.length:parts[viewer.idx]
 showOverlay(`<div class="viewer">${viewport(m,viewer.idx)}${icon('close','close','关闭 · Esc','close')}${(!m||ids.length>1)?icon('prev','left','上一张','prev')+icon('next','right','下一张','next'):''}<div class="viewerChoice"><span class="truncate">${esc(label)}</span>${m?pickAction(m)+(isStyleSource(a,m)?icon('item:'+m.id,'more','更多操作','mini dim'):''):''}</div></div>`)
 fit()
}
function cycle(d){
 if(!viewer)return
 if(viewer.id){const ids=viewer.ids;viewer.id=ids[(ids.indexOf(viewer.id)+d+ids.length)%ids.length]}
 else viewer.idx=(viewer.idx+d+5)%5
 viewer.zoom={x:0,y:0,z:1};drawViewer()
}
function roleMenu(m,anchor){
 pop(anchor,roles[a.type].map((r,i)=>btn('setrole:'+m.id+','+i,`<span class="grow" style="text-align:left">${r}</span>${m.roles.includes(r)?ico('check'):''}`,m.roles.includes(r)?'accent':'')).join('')+'<hr>'+btn('roleDone','完成','bold'))
}
function itemMenu(m,anchor){
 anchor.removeAttribute('title')
 if(m.archived)return pop(anchor,btn('archive:'+m.id,'恢复图片'))
 pop(anchor,(jobOf(a,m)?.request?.text?btn('seePrompt:'+m.id,'查看提示词'):'')+(m.id===portraitFinal(a)?.id?btn('adjustImage:'+m.id,'修改'):'')+(m.origin?btn('sourceInfo:'+m.id,'查看图片来源'):'')+btn('refPick:'+m.id,inUse(a,m)?'不用作参考':'用作参考')+((p.tab===1?!isDone(a,m):!p.tab&&m.id!==portraitFinal(a)?.id)?styleEntry(a,m):'')+(m.kind==='参考'&&!isDone(a,m)?btn('final:'+m.id,'定稿'):'')+(m.kind==='候选'&&!isDone(a,m)&&rivals(a,m).length?btn('swapFinal:'+m.id,'替换原来的定稿'):'')+btn('toggleKind:'+m.id,(m.kind==='参考'?'移到「成图」':'移到「参考图」'))+(tones[m.id]&&isDone(a,m)?btn('toneSwap:'+m.id,bare.has(m.id)?'看调色后':'看调色前'):'')+(m.raw&&!toneOf(m)?btn('hdBack:'+m.id,'换回超分前的原图'):'')+btn('reveal:'+m.id,'在访达中显示')+(a.type===3?'':btn('relinkImage:'+m.id,'找回原图'))+btn('archive:'+m.id,'收起图片')+'<hr>'+btn('remove:'+m.id,'移出此资产','warn'))
}
function compareView(){
 const cards=compare.map(id=>a.items.find(m=>m.id===id)).filter(Boolean)
 if(cards.length!==2)return toast('请选择两张图对比')
 modal('并排对比',`<div class="compare">${cards.map(m=>`<div><img src="${view(m,0)}"><div class="row"><span class="truncate">${esc(m.name)}</span>${pickAction(m)}</div></div>`).join('')}</div>`,'',true)
}
function descriptionDesk(){
 return `<div class="castScroll scroll"><div class="castBody">
  <div class="row castLead"><div class="grow"><h2>纯文字描述</h2>
  <p class="sub">跟随${categories[a.type]}设定更新，不附参考图</p></div>${btn('slotSet:仅文字','加要求生成','soft tiny')}
  </div>
  <div class="copyable" id="assetText">${esc(assetDescription(a))}</div>
 </div></div>`
}
function assetDescription(x){
 const details=Object.entries(x.fields).filter(([,v])=>String(v??'').trim()).map(([k,v])=>k+'　'+String(v).trim())
 return [x.name,x.description?.trim(),x.type===0&&x.profile?Object.entries(x.profile).filter(([key,v])=>v&&key!=='search').map(([key,v])=>profileLabels[key]+'　'+v).join('\n'):'',details.join('\n'),x.type===3&&x.voice?.trim()?'台词　'+x.voice.trim():'',x.notes?.trim()].filter(Boolean).join('\n\n')
}
// Package only the selected settings, user text and attachment identities.
function collectRequest(x,shapeConfirmation=null,roomBrief=''){
 const sheet=x.layout==='人物四宫格'
 const outfit=sheet&&shapeConfirmation?x.sheetOutfit:null
 const refs=taskMedia(x).map(m=>({id:m.id,name:m.name,file:m.file,roles:sheet?['唯一人物依据']:m.roles.slice()}))
 if(sheet&&shapeConfirmation){
  const group=shapeConfirmation.figureGroup||figureGroup(x,parseFloat(shapeConfirmation.height))
  refs.push(figureTemplate(group,parseFloat(shapeConfirmation.ratio)))
  if(outfit&&outfit.portrait===refs[0]?.id)refs.push(...structuredClone(outfit.images))
 }
 return {id:uid(),asset:x.id,name:x.name,provider:canBanana(x)?modelKey(x):undefined,frame:frameOf(x)||undefined,category:categories[x.type],key:x.layout,layout:presetName(x.layout,x.type),
  links:x.links.slice(),refs,visualBasis:visualImage(x)&&(refs.length||x.type===1)?visualBasis(p,x):undefined,sceneRoute:sceneRoute(x)||undefined,extensionFrom:x.extensionFrom,roomBrief,shapeConfirmation,outfitNote:outfit&&outfit.portrait===refs[0]?.id?outfit.note:undefined,shapePreference:sheet?x.shapePreference:undefined,clothingAtStart:x.type===0?x.fields.服装||'':undefined,shape:shapeConfirmation?[shapeConfirmation.height,shapeConfirmation.ratio].join('，'):'',
  text:'',date:Date.now(),requirements:x.notes||'',like:x.type===0&&x.layout==='正面肖像'?x.faceLike:undefined,preset:assetPresets[x.type][x.layout]?.brief||assetPresets[x.type][x.layout]?.hint}
}
function requestText(pr,x,t){
 if(t.adjustment){
  return JSON.stringify({资产:t.name,步骤:'改这张图 · '+adjustmentLabel(t.adjustment),希望得到:t.layout,画幅:(t.frame||presetRatio(t.key))||t.shapeConfirmation?.frame,
   原规格:t.preset,本次身高与比例:t.adjustment.mode==='edit'?undefined:t.shapeConfirmation,身材补充:t.shapePreference,服装:t.outfitNote||t.wardrobe||t.clothingAtStart,
   原要求:[t.requirements,t.roomBrief].filter(Boolean),本轮调整:t.adjustment.note||'按新增参考图调整对应细节',
   本次参考:t.refs.map((r,i)=>'图'+(i+1)+' · '+r.roles.join('、'))})
 }
 if(t.styleTransfer){
  const v=t.styleVariant||x.styleVariant
  if(x.type===1)return JSON.stringify({资产:t.name,步骤:'一键切换风格',希望得到:t.layout,画幅:(t.frame||presetRatio(t.key)),
   要记下来的:'只看本次所选场景图里的主要内容、主要陈设、主要元素和摆位，不记具体样式',一定要留下的:v.traits||undefined,时间:x.fields.时间||undefined,天气:x.fields.天气||undefined,
   本次参考:t.refs.map((r,i)=>'图'+(i+1)+'仅参考'+r.roles.join('、'))})
  return JSON.stringify({资产:t.name,步骤:'一键切换风格',希望得到:t.layout,画幅:(t.frame||presetRatio(t.key)),
   人物来源:v.sourceKind||'定稿图',年龄:v.sourceKind==='定稿图'?x.fields.年龄:undefined,记忆点:v.traits||'只看本次所选人物图提取3至6个关键特征',服装:v.outfit||'保留所选图中可见的穿搭，未露出的部分按同一造型补齐',
   原服装补充:v.outfit?undefined:t.clothingAtStart,本次身高与比例:t.shapeConfirmation,
   本次参考:t.refs.map((r,i)=>'图'+(i+1)+'仅参考'+r.roles.join('、'))})
 }
 if(x.type===1&&t.fromSceneDialog){
  const issue=imageInputIssue(x,t,pr)
  if(issue)throw Error(issue)
  return JSON.stringify({场景:t.name,画面:t.layout,本次确认的提示词:t.text,本次参考:t.refs.map((m,i)=>'图'+(i+1)+'只参考'+m.roles.join('、'))})
 }
 if([1,2].includes(x.type)){
  if(!visualRequestMatches(x,t,pr))throw Error('参考图、用途或设定已变化，请重新生成提示词。')
  const data={资产:t.name,类别:t.category,希望得到:t.layout,所选规格:t.preset,画幅:(t.frame||presetRatio(t.key)),
   剧本:scriptOf(pr),关联镜号:t.links,关联镜头正文:linkedText(pr,t),剧情作用:x.reason,描述:x.description,设定:x.fields,锁定:x.locked,
   本次参考:t.refs.map((m,i)=>'图'+(i+1)+'只参考'+m.roles.join('、')),用户要求:[t.requirements,t.roomBrief].filter(Boolean),本次确认的提示词:t.text||undefined}
  // The full script already contains the shots. Avoid exceeding the input limit by duplicating them.
  const input=JSON.stringify(data)
  if(new TextEncoder().encode(input).length<=640000)return input
  delete data.关联镜头正文
  return JSON.stringify(data)
 }
 return JSON.stringify({资产:t.name,类别:t.category,希望得到:t.layout,所选规格:t.preset,画幅:(t.frame||presetRatio(t.key))||t.shapeConfirmation?.frame,剧本:scriptOf(pr),关联镜头:t.links,
  描述:x.description,已采用的人物小传:x.profile,本次造型:t.look?{名字:t.look.name,状态或表情:t.look.state,服装:t.look.outfit}:undefined,服装:t.look?.outfit?undefined:t.wardrobe||x.wardrobe,上次补齐的穿搭建议:x.type===0&&!t.wardrobe&&!t.look?x.autoWardrobe:undefined,设定:t.look?.outfit?{...x.fields,服装:t.look.outfit}:x.fields,锁定:x.locked,原台词:x.voice,
  扩展依据:t.extensionFrom?(t.key==='人物四宫格'&&(t.outfitNote||t.refs.length>2)?'图1只确定人物长相、肤色和发型。穿搭按本次人物服装要求及逐图所选部位，其他部分延续原造型。':'以图1已定稿的正面肖像为唯一人物依据，延续同一人物的五官、肤色、发型和已定穿搭，按所选预设构图。'):undefined,参考用途:t.refs.map(m=>m.roles),本次人物服装:t.outfitNote||undefined,本次身高与比例:t.shapeConfirmation,身材补充:t.shapePreference??x.shapePreference,
  用户要求:[t.requirements,t.roomBrief].filter(Boolean),本次确认的提示词:t.text||undefined})
}
// A completed draft remains available even when its image job fails or is still running.
function latestWriting(x){
 if(!visualImage(x))return null
 let latest=null
 for(const j of p.work){
  if(j.asset!==x.id||!['prompt','generate'].includes(j.kind)||j.request?.adjustment||j.request?.key!==x.layout||!j.request.text?.trim()||!Array.isArray(j.request.refs))continue
  latest??=j
  if(visualRequestMatches(x,j.request))return j
 }
 return latest
}
function writingButton(x){
 const j=latestWriting(x)
 if(!j)return ''
 const label=visualRequestMatches(x,j.request)?'查看提示词':'上次提示词'
 return btn('readWriting:'+j.id,ico('doc')+'<span>'+label+'</span>','soft tiny writingLink',label+' · '+j.request.refs.length+'张参考图')
}
let waitingWriting=null
function offerWriting(pr,x,j){
 if(pr!==p||x!==a||x.layout!==j.request.key||!visualRequestMatches(x,j.request,pr))return
 if($('[data-progress-job]')?.dataset.progressJob===j.id||$('[data-image-job]')?.dataset.imageJob===j.id)close()
 if(!editingResultBlocked())return openWriting(j)
 if(visualImage(x)){
  waitingWriting={pr,x,j}
  toast('提示词已保存，可从顶部查看')
 }
}
function resumeWriting(){
 if(!waitingWriting)return
 requestAnimationFrame(()=>{
  if(!waitingWriting||editingResultBlocked())return
  const {pr,x,j}=waitingWriting
  waitingWriting=null
  if(pr===p&&x===a&&!j.result&&!j.reviewed&&lastWork(p,x.id)===j&&visualRequestMatches(x,j.request,pr))openWriting(j)
 })
}
for(const event of ['focusout','pointerup','keyup','click'])document.addEventListener(event,resumeWriting,true)
function openWriting(j){
 const x=p.assets.find(item=>item.id===j.asset)
 if(!x||!j.request?.text)return toast('没有可查看的提示词')
 if(x!==a){p.tab=x.type;bridge('tab',String(x.type));selectAsset(x.id)}
 if(waitingWriting?.j===j)waitingWriting=null
 if([1,2].includes(x.type)&&j.request.key!=='仅文字'){
  task=structuredClone(j.request)
  j.reviewed=true
  save();syncGuideAndRefs();showTaskDialog(j)
  return
 }
 if(x.layout!==j.request.key||x.extensionFrom!==j.request.extensionFrom||j.request.key==='人物四宫格'&&(j.reviewed||lastWork(p,x.id)!==j))return showJob(j.request)
 task=structuredClone(j.request);j.reviewed=true;save();syncGuideAndRefs();showTaskDialog()
}
const shapeTagGroups={
 torso:['上下身比例均衡','上身略短、腿略长','上身略长、腿略短'],
 build:['身形清瘦','身材匀称','肩宽结实','身形圆润'],
 frame:[['','随构图安排'],['9∶16','9:16竖图'],['16∶9','16:9横图'],['1∶1','1:1方图']]
}
function shapeChoices(group,label){
 const options=shapeTagGroups[group].map(entry=>{
  const [value,title]=Array.isArray(entry)?entry:[entry,entry]
  return `<button type="button" class="soft" data-shape-group="${group}" data-value="${esc(value)}" aria-pressed="false">${esc(title)}</button>`
 })
 return `<div class="chips shapeChoices" role="group" aria-label="${label}">${options.join('')}</div>`
}
function wireShapeChoices(box){
 const pref=box.querySelector('#shapePref')
 const words=()=>pref.value.split(/[；;\n]/).map(word=>word.trim()).filter(Boolean)
 function highlight(){
  for(const button of box.querySelectorAll('[data-shape-group]')){
   const {shapeGroup:group,value}=button.dataset
   const selected=group==='frame'?value===(box.dataset.frame||''):words().includes(value)
   button.setAttribute('aria-pressed',String(selected))
  }
 }
 box.addEventListener('click',e=>{
  const button=e.target.closest('[data-shape-group]')
  if(!button)return
  const {shapeGroup:group,value}=button.dataset
  if(group==='frame')box.dataset.frame=value
  else{
   const selected=words(),next=selected.filter(word=>!shapeTagGroups[group].includes(word))
   if(!selected.includes(value))next.push(value)
   pref.value=next.join('；')
  }
  highlight()
 })
 box.addEventListener('input',highlight);highlight()
}
function showShapeDialog(key,{portrait=null,roomBrief='',look=null}={}){ // look：换服装，另出一张四宫格
 const usual=autoShape(a),num=k=>esc((k==='身高'?profileHeight(a.fields[k]):parseFloat(a.fields[k]))||parseFloat(k==='身高'?usual.height:usual.ratio)||'')
 const target=presetName(key,0),sheet=key==='人物四宫格'
 const ofState=isState(look),info=ofState?'照「'+look.name+'」这张定稿的状态图，画正面、侧面、正身和背身。衣服和身形和平时那张四宫格一样。':look?'还是定稿的这张脸，换上新衣服，另出一张四宫格。原来的都留着。':portrait?'照定稿的这张脸，画正面、侧面、正身和背身。身高和比例已经按设定填好。':'确认身高和比例，可补充服装要求，再预览四宫格提示词。'
 modal((look&&!ofState?'换服装 · ':portrait?'生成四宫格 · ':'加要求生成 · ')+(portrait?a.name+(ofState?'（'+look.name+'）':''):target),`<div id="shapeContext" data-owner="${esc(a.id)}" data-project="${esc(p.id)}" data-layout="${esc(key)}" data-portrait="${esc(portrait?.id||'')}" ${look?`data-look="${esc(look.id||'')}"`:''}>
 ${sheet?'<div class="shapeBody">':''}<p class="sub">${info}</p>
 <div class="shapeFrame">画面比例　${presetRatio(key)?esc(presetRatio(key))+(presetRatio(key)==='9∶16'?' 竖图':' 横图'):shapeChoices('frame','画面比例')}</div>
 <label for="shapeHeight">赤脚身高（厘米）</label><input id="shapeHeight" inputmode="decimal" type="number" min="1" step="any" value="${num('身高')}">
 <div class="figureHeading"><label for="shapeRatio">人物比例（几头身）</label><select id="figureGroup" aria-label="白模年龄组"><option value="child">少儿</option><option value="adult">成人</option></select></div><input id="shapeRatio" inputmode="decimal" type="number" min="0.1" step="any" value="${num('头身比')}">
 <div id="figureChoices" role="group" aria-label="头身比建议"></div>
 ${key==='人物四宫格'?'<div id="figurePreview" aria-live="polite"></div>':''}
 <label for="shapePref">身材与腿长（选填）</label><input id="shapePref" placeholder="点选下方标签，也可自己描述" value="${esc(a.shapePreference||'')}">
 ${shapeChoices('torso','上下身比例')}${shapeChoices('build','体型')}${sheet?'</div><div class="outfitSide">'+outfitPanel()+(look&&!ofState?lookFields(look):'')+'</div>':''}</div>`,
 btn('close','取消','soft')+btn('confirmShape',portrait?ico('spark')+'生成四宫格':'生成提示词','solid'),sheet)
 $('#shapeContext').dataset.roomBrief=roomBrief
 wireShapeChoices($('#shapeContext'))
 wireProportions($('#shapeContext'),a)
 if(sheet)wireOutfit($('#shapeContext'),a,portrait||taskMedia(a)[0],look)
 if(look&&!ofState)$('#outfitNote').focus();else $('#shapeHeight').focus()
}
function promptDialog(shapeConfirmation=null,roomBrief=''){
 if(a.extensionFrom&&!taskMedia(a).length)return toast('请重新选择已定稿的正面肖像')
 if(secondaryFace(a)&&!a.faceRoute)return chooseFaceRoute()
 if(secondaryFace(a)&&a.faceRoute==='pinterest'&&!taskMedia(a).length){
  if(!inOrder(a).some(m=>m.kind==='参考'))return searchDialog()
  close();openFiltered('参考');return toast('请先点「用作参考」，选出参考脸')
 }
 if(!shapeConfirmation&&!p.tab&&a.layout==='人物四宫格'){
  if(!sheetReady(a))return openGen('人物四宫格')
  showShapeDialog(a.layout,{roomBrief});return
 }
 const last=lastWork(p,a.id)
 if(busy(last)&&!canQueueWriting(a,last))return taskCenter()
 if(!visualImage(a)&&blockingImage(a))return taskCenter()
 const request=collectRequest(a,shapeConfirmation,roomBrief)
 if($('#genPanel'))addOn(a,request,baseOf(a)?.id)
 const issue=referenceIssue(request)
 if(issue)return toast(issue)
 if(document.activeElement?.id==='notes')document.activeElement.blur()
 const j=enqueue(p,a)
 Object.assign(j,{kind:'prompt',request,name:a.name+' · '+(a.layout==='仅文字'?'生成描述':'生成提示词'),channel:assetChannel(a)})
 close();refreshFlow(p,false,a);pump();toast(j.state==='queued'?'已排队，轮到就开始写提示词':'已交给 AI，写好后会显示在工作台')

}
function queue(){
 modal('提示词草稿',`<p class="sub" style="margin-bottom:12px">保存在本机，可复制提示词或导出任务。要生成图片，请回到资产页。</p><div class="cardlist">${p.jobs.map(j=>btn('job:'+j.id,ico('doc')+`<span class="grow truncate"><b class="truncate">${esc(j.name)} · ${esc(j.layout)}</b><span class="sub">${j.refs.length}份参考 · ${new Date(j.date).toLocaleString('zh-CN')}</span></span>`+ico('right'),'listrow')).join('')||vacant('script','暂无提示词草稿','生成提示词后，点「保存草稿」就会出现在这里。','','small')}</div>`)
}
function showJob(j){
 task=j;modal(j.name+' · '+j.layout,`${referenceStrip(j.refs,true,j.category==='音色')}<textarea id="prompt" rows="12" readonly>${esc(j.text)}</textarea>`,btn('drafts','返回','soft')+btn('goto:'+j.asset,'查看资产','soft')+btn('exportJob','导出任务','soft')+btn('copy',j.layout==='纯文字描述'?'复制描述':'复制提示词','solid'))
}
async function exportText(name,text){if(await bridge('export',text,{name}))toast('已保存到「下载」文件夹')}
function exportDialog(){
 modal('导出资产清单','<p class="dim">清单包含资产设定、关联镜号、参考用途和定稿文件名。JSON另含提示词草稿和本机素材索引。两种格式均不内嵌图片或音频。</p>',btn('md','Markdown','soft')+btn('json','导出JSON','solid'))
}
function summary(){
 return ['# '+p.name+' · 资产清单',...categories.flatMap((c,t)=>['## '+c,...visibleAssets(p).filter(x=>x.type===t).map(x=>['### '+x.name,[assetTier(p,x)+'资产',x.appearances>=0?'出场'+x.appearances+'次':'',x.reason].filter(Boolean).join(' · '),x.description,x.voice,x.profile&&Object.entries(x.profile).filter(([k,v])=>v).map(([k,v])=>profileLabels[k]+'　'+v).join('\n'),...Object.entries(x.fields).filter(([k,v])=>v).map(([k,v])=>'- '+k+'　'+v+(x.locked.includes(k)?'（锁定）':'')),'关联镜头　'+x.links.join('、'),...x.items.map(m=>'- '+m.name+'（'+(isDone(x,m)?'已定稿':m.archived?'已收起':m.short?'用作参考':m.kind)+'）　'+m.roles.join('、')+(m.origin?'　'+m.origin:'')),x.notes].filter(Boolean).join('\n\n'))])].join('\n\n')
}
async function pick(kind,output=''){
 const x=a,pr=p,files=await bridge('pick',kind==='script'?'script':x.type===3?'audio':'image')
 if(!files.length)return
 if(x.type===3)kind='candidate'
 if(kind==='script')return loadProject(files[0])
 if(output&&x===a&&pr===p&&$('#copyHelp'))close()
 addMedia(files,kind,x,pr,output)
}
function loadProject(f){
 const next=imported(f.name,f.value)
 close();importFlow(next)
}
function addMedia(files,kind,x,pr,output=''){
 if(!db.projects.includes(pr)||!pr.assets.includes(x))return toast('原资产已移除，未添加素材')
 if(kind!=='candidate'&&!output&&sceneImage(x)&&x.sceneRoute==='text')x.sceneRoute='reference' // 特意拖进来的图，当然是要参考它
 const textScene=x.sceneRoute==='text'
 let count=0
 for(let f of files){
  const existing=x.items.find(m=>m.file===f.value)
  if(existing){
   if(existing.archived){archive(existing,x);if(!existing.archived)count++}
   if(existing.offBoard){restoreNode(existing);count++}
   if(output){existing.output=output;existing.kind='候选';count++}
   else if(kind!=='candidate'&&!textScene&&!inUse(x,existing)){useRef(x,existing,true);count++}
   continue
  }
  x.items.push({id:uid(),name:f.name,file:f.value,output,roles:[roles[x.type][0]],kind:kind==='candidate'?'候选':'参考',enabled:kind!=='candidate'&&x.sceneRoute!=='text'})
  if(kind!=='candidate'&&!x.type)useRef(x,x.items.at(-1),true)
  count++
 }
 if(output&&count)delete x.handoff
 if(count&&x.layout!=='仅文字'&&kind!=='candidate'){
  x.mode='自动匹配'
  if(sceneImage(x)&&x.sceneRoute!=='text')x.sceneRoute='reference'
 }
 if(p===pr&&x===a){returnedId=null;if(output){mode=x.type===0?0:1;castOpen=x.type===0}else{
  if(!x.type&&kind==='add'&&mode===0&&x.layout!=='仅文字'){castOpen=true}else mode=1
 }
 filter='全部';compare=[];if(x.type!==3&&x.layout!=='仅文字')mode=0;render()
 if(x.type!==3)$$('[data-output]').find(el=>el.dataset.output===(output||'参考'))?.scrollIntoView({block:'nearest'})}
 save(pr)
 const target=x===a&&pr===p?'':pr.name+' · '+x.name+'　'
 toast(target+(count?(output?'已导入到「成图」，满意就点「定稿」':textScene&&kind==='add'?'图片已添加，但现在是「只用文字生成」，不会用到它':x.type===3?'已导入 '+count+' 段声音，满意就点「定稿」':'已添加 '+count+'份素材'):'这些素材已在该资产中'))
}
// 从浏览器拖来的常常只是图片链接，由本机把图取回来。
function linkIn(t){
 const html=t.getData('text/html'),src=html&&new DOMParser().parseFromString(html,'text/html').querySelector('img')?.src
 const url=/^https:/.test(src||'')?src:(t.getData('text/uri-list')||t.getData('text/plain')).split('\n').map(x=>x.trim()).find(x=>/^https:\/\/\S+$/.test(x))||''
 return url.replace(/^(https:\/\/i\.pinimg\.com\/)\d+x\d*\//,'$1736x/')
}
async function grabLink(t){
 const url=linkIn(t),x=a,pr=p;if(!url)return
 if(!x||x.type===3)return toast('先点开一个人物、场景或道具，再把图拖进来')
 toast('正在取回这张图')
 addMedia(await bridge('grab',url),'add',x,pr)
}
async function dropFiles(files,origin,outfitOnly=false){
 const x=a,pr=p,out=[]
 if(outfitOnly&&(!x||x.type!==0||!files.every(f=>/\.(?:jpe?g|png|webp|heic|avif|gif|bmp|tiff?)$/i.test(f.name))))throw Error('服装参考只支持图片文件')
 if(origin&&x&&x.type!==3&&files.length&&files.every(f=>/\.(?:jpe?g|png|webp|heic|avif|gif|bmp|tiff?)$/i.test(f.name))){
  const refs=await bridge('importImages',origin,{raw:files})
  if(refs.length===files.length)return outfitOnly?refs:addMedia(refs,'add',x,pr)
 }
 for(const file of files){
 const ext=(file.name.split('.').pop()||'').toLowerCase(),doc=['md','txt','markdown','docx','doc','pdf','json'].includes(ext)
 if(!doc&&(!x||((x.type===3)!==(/^(mp3|wav|aac|m4a|caf|flac|aiff|ogg)$/.test(ext)))))return toast('请先选中对应类型的资产')
 if(doc&&files.length!==1)return toast('每次请导入一份剧本')
 const b64=await new Promise((resolve,reject)=>{let reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('文件读取失败'));reader.readAsDataURL(file)})
 const value=await bridge('file',b64,{ext,document:doc})
 if(doc)return loadProject({name:file.name,value})
 out.push({value,name:file.name})
 }
 if(outfitOnly)return out
 if(out.length)addMedia(out,x.type===3?'candidate':'add',x,pr)
}
function switchMode(i){
 returnedId=null
 mode=i;zoom={x:0,y:0,z:1};stage()
}
function sizing(){
 const desk=$('#desk'),cls=desk.classList
 const right=innerWidth<650,left=innerWidth<820
 for(const [side,compact,id] of [['L',left,'library'],['R',right,'inspector']]){
  const rail=document.getElementById(id)
  if(compact&&!cls.contains('float'+side)&&rail.contains(document.activeElement)&&!cls.contains('no'+side))cls.add('peek'+side)
  cls.toggle('float'+side,compact)
  if(!compact)cls.remove('peek'+side)
  rail.inert=compact?!cls.contains('peek'+side):cls.contains('no'+side)
 }
 let L=left?Math.min(300,Math.max(226,db?.left||226)):Math.max(178,Math.min(innerWidth*.28,db?.left||226))
 let R=right?Math.min(340,Math.max(302,db?.right||302)):Math.max(240,Math.min(innerWidth*.35,db?.right||302))
 if(!left&&!cls.contains('noL')&&!cls.contains('noR')&&innerWidth-L-R<392){L=Math.max(178,Math.min(L,innerWidth-392-260));R=Math.min(R,innerWidth-L-392)}
 root.style.setProperty('--L',L+'px');root.style.setProperty('--R',R+'px')
 const fold=$('#foldR'),shut=$('#inspector').inert,say=shut?'展开设定栏':'收起设定栏'
 if(!fold.firstChild)fold.innerHTML=ico('right')
 fold.setAttribute('aria-expanded',String(!shut));fold.setAttribute('aria-label',say);fold.title=say
}
function toggleRail(side,open=false){
 const cls=$('#desk').classList
 if(cls.contains('float'+side)){
  const show=open||!cls.contains('peek'+side)
  cls.remove('peekL','peekR')
  if(show)cls.add('peek'+side)
 }else cls.toggle('no'+side,open?false:!cls.contains('no'+side))
 sizing()
}
function dismissRails(){
 if(!$('#desk.peekL,#desk.peekR'))return
 $('#desk').classList.remove('peekL','peekR');sizing()
}
document.addEventListener('pointerdown',event=>{
 if(event.target.closest('#desk')&&!event.target.closest('.peekL #library,.peekR #inspector'))dismissRails()
},true)
async function run(action,anchor){
 if(!ready)return
 const k=action.split(':')[0],v=action.slice(k.length+1),m=a?.items.find(x=>x.id===v)
 if(directPortrait(a)&&['role','refPick'].includes(k))return chooseFaceRoute()
 if(!['setrole','presetsMore','presetsBack'].includes(k))hidePop()
 if(a&&['lock','lockall','layoutOpt','saveLinks','saveDraft','setrole','final'].includes(k))a.edited=true
 switch(k){
 case 'viewResult':{
  const j=p.work.find(r=>r.id===v&&r.kind==='generate'),x=p.assets.find(o=>o.id===j?.asset)
  if(x&&j.result){close();presentResult(p,x,j,true)}
  break
 }
 case 'projects':projects();break
 case 'project':close();selectProject(db.projects.find(x=>x.id===v));break
 case 'load':await pick('script');break
 case 'new':case 'projectName':case 'create':case 'rename':nameDialog(k);break
 case 'nameSave':{
 let name=$('#name').value.trim();if(!name)return toast('请输入名称')
 if(v==='new'){const raw=$('#plain').value.trim(),next=raw?imported(name,raw):newProject(name);next.name=name;if(raw){close();importFlow(next);return}db.projects.push(next);selectProject(next)}
 else if(v==='create'){
  const tier=$('#name').dataset.tier,x=make(p.tab,name)
  if(tier&&tier!=='待分级'){x.tier=tier;x.manualTier=true;if(!p.tab)x.layout='正面肖像'}
  // End the modal before changing focus or rebuilding any of the workbench panes.
  close()
  collapsed['tier/'+assetTier(p,x)]=false
  p.assets.push(x);query=''
  selectAsset(x.id)
  $('.tree .entity.current')?.scrollIntoView({block:'nearest'})
  return
 }
 else {if(v==='rename'){a.name=name;a.group='';a.edited=true}else p.name=name;render();save()}
 close();break}
 case 'asset':selectAsset(v);dismissRails();break
 case 'goto':{const x=p.assets.find(x=>x.id===v);if(!x)return;close();p.tab=x.type;bridge('tab',String(p.tab));query='';collapsed['tier/'+assetTier(p,x)]=false;selectAsset(v);break}
 case 'group':collapsed[v]=!collapsed[v];tree();break
 case 'more':pop(anchor,btn('rename',ico('pen')+'修改名称')+btn('variant',ico('copy')+'复制成新资产')+btn('link',ico('link')+'关联镜头')+btn('candidate',ico('import')+'导入成图')+btn('workflowHelp',ico('doc')+'操作指南')+'<hr>'+btn('dropAsset:'+a.id,'删除','warn'));break
 case 'variant':{
 const x=structuredClone(a);x.id=uid();delete x.sheetRefs;delete x.extensionFrom;delete x.styleVariant;delete x.looks;delete x.more;delete x.findSig;delete x.after;x.items.forEach(m=>delete m.look);delete x.portraitFinal;delete x.handoff;delete x.profileDraft;delete x.wardrobeDraft;x.items=x.items.filter(m=>!spare(m));x.name=a.name+' · 新版本';x.final='';x.notes='';x.items=x.items.filter(m=>m.id===a.final||m.kind==='参考'&&!m.archived&&(!m.origin||m.short||m.enabled))
 x.items.forEach(m=>{delete m.styleOrigin;delete m.styleLabel;delete m.offBoard;m.kind='参考';m.enabled=true;m.id=uid()});p.assets.splice(p.assets.indexOf(a)+1,0,x);query='';selectAsset(x.id);nameDialog('rename');break}
 case 'script':book();break
 case 'shot':book(v);break
 case 'jump':jump(v);break
 case 'link':linkDialog();break
 case 'toggleLink':{let n=p.shots[+v].n;editLinks=editLinks.includes(n)?editLinks.filter(x=>x!==n):[...editLinks,n];anchor.className=editLinks.includes(n)?'tint':'soft';break}
 case 'saveLinks':a.links=p.shots.map(s=>s.n).filter(n=>editLinks.includes(n));close();heading();inspect(true);save();break
 case 'mode':castOpen=false;switchMode(+v);break
 case 'part':part=+v;scale(0);stage();break
 case 'plus':case 'minus':case 'reset':scale(k==='plus'?1.18:k==='minus'?1/1.18:0);save();break
 case 'expand':showViewer(activePic()?.id);break
 case 'pic':showViewer(v);break
 case 'next':case 'prev':cycle(k==='next'?1:-1);break
 case 'left':case 'right':toggleRail(k==='left'?'L':'R');break
 case 'find':toggleRail('L',true);$('#search').focus();$('#search').select();break
 case 'lock':{let field=fields[p.tab][+v];if(!a.fields[field]&&!a.locked.includes(field))return toast('填写后再锁定'+field);a.locked=a.locked.includes(field)?a.locked.filter(f=>f!==field):[...a.locked,field];inspect(true);save();break}
 case 'lockall':{let keys=fields[p.tab].filter(f=>a.fields[f]);if(!keys.length)return toast('请先填写设定');a.locked=keys.every(f=>a.locked.includes(f))?[]:keys;inspect(true);save();break}
 case 'presetsMore':case 'presetsBack':presetMenu(popAnchor,k==='presetsMore');break
 case 'draw':drawPanel(anchor);break
 case 'pickFrame':pickFrame(v);break
 case 'layout':presetMenu(anchor);break
 case 'layoutOpt':chooseLayout(layouts[p.tab][+v]);break
 case 'add':case 'candidate':if(a)await pick(k);else nameDialog('create');break
 case 'filter':filter=v;compare=[];syncGuideAndRefs();heading();gallery();break
 case 'downloadPicked':{
  if(!a||a.type===3||anchor.disabled)return
  const items=compare.map(id=>a.items.find(m=>m.id===id&&!m.archived)).filter(Boolean)
  if(!items.length)return
  anchor.disabled=true
  try{
   const what=m=>a.name+' · '+(m.kind==='参考'?'参考图':presetName(m.output||'成图',a.type)),colored=items.filter(m=>toneOf(m)),files=items.filter(m=>!toneOf(m)).map(m=>({file:m.file,label:a.name+' · '+(m.kind==='参考'?'参考图':presetName(m.output||'成图',a.type))}))
   let {saved,existing}=files.length?await bridge('downloadImages','',{files}):{saved:0,existing:0}
   for(const m of colored){const r=await desk.call('shell','picture',{url:view(m,0),act:'save',name:what(m)}).catch(()=>'');if(/已存/.test(r))saved++;else if(r)existing++}
   const failed=items.length-saved-existing
   toast([saved&&'已保存'+saved+'张到「下载」',existing&&existing+'张已在「下载」，未重复保存',failed&&failed+'张未能保存'].filter(Boolean).join(' · '))
  }finally{anchor.disabled=false}
  break
 }
 case 'clearCompare':compare=[];keepPosition();break
 case 'refPick':{if(!m||m.archived)return;useRef(a,m,!inUse(a,m));if(m.kind!=='参考')toast(inUse(a,m)?'已用作参考，下次生成会照着它画':'不再用作参考');keepPosition();if(viewer)drawViewer();else if($('#overlay .compare'))compareView();break}
 case 'addPicture':addPictureMenu(anchor);break
 case 'pickGroup':await pick('candidate',v==='其他成图'?'':v);break
 case 'role':roleMenu(m,anchor);break
 case 'setrole':{
 const [id,index]=v.split(','),o=a.items.find(x=>x.id===id),r=roles[p.tab][+index]
 if(o.roles.includes(r)){if(o.roles.length===1)return toast('至少保留一种用途');o.roles=o.roles.filter(t=>t!==r)}
 else{
  const exclusive=[roles[p.tab][0],'仅参考版式','仅参考画风']
  o.roles=exclusive.includes(r)?[r]:[...o.roles.filter(t=>!exclusive.includes(t)),r]
 }
 if(!o.offBoard&&a.sceneRoute!=='text')useRef(a,o,true);save();if(!anchor.closest('#liveRefs'))for(const b of anchor.parentElement.querySelectorAll('[data-a^="setrole:"]')){const n=roles[p.tab][+b.dataset.a.split(',')[1]],on=o.roles.includes(n);b.classList.toggle('accent',on);b.innerHTML='<span class="grow" style="text-align:left">'+n+'</span>'+(on?ico('check'):'')}if(popAnchor){const label=popAnchor.querySelector('span');if(label)label.textContent=o.roles.join('、')}syncGuideAndRefs();break}
 case 'roleDone':keepPosition();break
 case 'item':itemMenu(m,anchor);break
 case 'reveal':if(toneOf(m))await desk.call('shell','picture',{url:view(m,0),act:'reveal'});else await bridge('reveal',m.file);break
 case 'relinkImage':if(m&&await bridge('relinkImage',m.file)){render();toast('已找回原图')}break
 case 'toggleKind':m.kind=m.kind==='参考'?'候选':'参考';useRef(a,m,!m.offBoard&&m.kind==='参考');keepPosition();break
 case 'choose':if(compare.includes(v))compare=compare.filter(id=>id!==v);else if(m&&!m.archived)compare.push(v);keepPosition();break
 case 'compare':compareView();break
 case 'adjustImage':return openAdjustment(a,m)
 case 'characterStyle':return openCharacterStyle(a,m)
 case 'repeatStyle':{
  const previous=m?styleForImage(p,a,m):a.styleVariant
  const owner=m?a:p.assets.find(x=>x.id===previous?.owner)
  return openCharacterStyle(owner,owner?.items.find(o=>o.id===previous?.item&&sameFile(o,previous?.file)),previous)
 }
 case 'expandPortrait':expansionMenu(m,anchor);break
 case 'expandTo':{
  const [id,key]=v.split(',');const portrait=portraitFinal(a)
  if(!portrait||portrait.id!==id||!expansionPresets().includes(key))return
  showShapeDialog(key,{portrait});break}
 case 'final':if(m.archived)return toast('请先点「恢复图片」');if(a.final===v){return run('unfinal')}if(portraitFinal(a))a.portraitFinal=portraitFinal(a).id;if(a.type===0&&m.kind==='候选'&&m.output==='正面肖像'){a.portraitFinal=v;if(a.extensionFrom){a.extensionFrom=v;if(a.layout==='人物四宫格')a.sheetRefs=[v]}}returnedId=null;a.final=v;castOpen=false;close();compare=[];save();render();toast('已定稿，视频会自动用这张');break
 case 'unfinal':if(a.portraitFinal===a.final){delete a.portraitFinal;if(a.extensionFrom){delete a.extensionFrom;delete a.sheetRefs;a.layout='正面肖像'}}a.final='';close();save();render();break
 case 'remove':modal('移出「'+m.name+'」？','只从这里移走，原文件和其他资产不受影响。',btn('close','取消','soft')+btn('unlink:'+v,'确认移出','solid'));break
 case 'unlink':{const owner=a,at=a.items.findIndex(x=>x.id===v),item=a.items[at],was=a.final;if(!item)return close();a.items.splice(at,1);compare=compare.filter(id=>id!==v);if(was===v)a.final='';const many=(a.more||[]).includes(v)||was===v&&!!a.more?.length;settleFinals(a);close();render();save();undoToast('已移出「'+item.name+'」',()=>{if(owner.items.includes(item))return;owner.items.splice(at,0,item);if(was===v&&!owner.final)owner.final=v;else if(many)owner.more=[...(owner.more||[]),v];render();save();toast('已放回')});break}
 case 'undoLast':{const f=undoLast;undoLast=null;f?.();break}
 case 'workflowHelp':showWorkflowHelp();break
 case 'taskRules':await showTaskRules();break
 case 'step':visitStep(v,anchor);break
 case 'loadGuide':close();await pick('script');break
 case 'disconnect':{
  if(!m)break
  useRef(a,m,false)
  keepPosition();toast('已取消引用，原文件仍保留');break}
 case 'showFile':if(task.refs[+v].template){await bridge('revealLayout',task.refs[+v].layoutKey||'');break}await bridge('reveal',task.refs[+v].file);break
 case 'revealTask':{
  const layout=task.refs.find(r=>r.template&&!retiredTemplate(r))
  await bridge('revealReferences',layout?.layoutKey||'',{files:task.refs.filter(r=>!r.template).map(r=>r.file),layout:!!layout})
  break
 }
 case 'importReady':case 'importResult':await pick('candidate',a.layout==='仅文字'?'':a.layout);break
 case 'prompt':promptDialog();break
 case 'readWriting':{const j=p.work.find(o=>o.id===v);if(j)openWriting(j);break}
 case 'saveDraft':{
  const text=$('#prompt').value.trim()
  if(!text)return toast('请填写提示词')
  p.jobs.unshift({...structuredClone(task),text,id:uid(),date:Date.now()})
  save();close();library();toast('已保存到「本项目任务」的「提示词草稿」');break
 }
 case 'queue':taskCenter();break
 case 'job':{
  const draft=p.jobs.find(j=>j.id===v)
  if(!draft)return
  const owner=p.assets.find(o=>o.id===draft.asset)
  if(owner&&[1,2].includes(owner.type)&&draft.key!=='仅文字'){
   if(owner!==a){p.tab=owner.type;bridge('tab',String(owner.type));selectAsset(owner.id)}
   task=structuredClone(draft);showTaskDialog()
  }else showJob(draft)
  break
 }
 case 'copy':await copyCurrent();break
 case 'exportJob':await exportText(task.name+'·任务.json',JSON.stringify(task,null,2));break
 case 'export':exportDialog();break
 case 'json':case 'md':await exportText(p.name+'·资产清单.'+k,k==='json'?JSON.stringify({name:p.name,assets:visibleAssets(p),jobs:p.jobs,mediaDirectory:'~/Library/Application Support/子牧AIGC工作台/素材'},null,2):summary());close();break
 case 'close':close();break
 default:await flowAction(k,v,anchor,m)
 }
}

window.command=(name,value)=>{
 if(!ready)return
 if(name==='taskProgress'){receiveTaskProgress(value);return}
 if(name==='interfaceZoom'){toast('界面缩放 · '+value+'%');return}
 if(name==='theme'){document.body.classList.add('changing');root.classList.toggle('dark',!!value);setTimeout(()=>document.body.classList.remove('changing'),520);return}
 if(name==='tab'){close();query='';p.tab=value;selectAsset(p.choice[value]);return}
 if($('#overlay').children.length&&!['plus','minus','reset'].includes(name))close()
 run(name)
}
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-a]')
 if(!e.target.closest('#pop')&&$('#pop').children.length){const was=popAnchor;hidePop();if(el===was)return}
 if(e.target.id==='overlay'){close();return}
 if(el)run(el.dataset.a,el)
})
document.addEventListener('change',e=>{
 if(a?.type!==0||e.target.dataset.field!=='身高')return
 suggestProfileRatio(a,true)
 if($('#assetText'))$('#assetText').textContent=assetDescription(a)
 save()
})
document.addEventListener('input',e=>{
 const t=e.target
 if(t.id==='search'){query=t.value;tree();return}
 if(t.dataset.addTo){editAddition(t);return}
 if(!a)return
 if(t.id==='prompt'){const tip=$('#copyHelp');if(tip&&tip.children.length){tip.replaceChildren();delete a.handoff;save()}return}
 if(t.dataset.field||t.dataset.prop||t.id==='notes'){a.edited=true;delete a.handoff}
 if(a.type<3){
  if(t.dataset.prop==='description')a.drawSource='description'
  if(t.dataset.field)(a.drawEdits??={})[t.dataset.field]=true
 }
 if(t.dataset.field){
  const key=t.dataset.field;a.fields[key]=t.value;t.title=t.value
  if(!a.type&&key==='年龄')delete a.figureGroupOverride
  if(!a.type&&(key==='年龄'||key==='身高'))suggestProfileRatio(a)
  if(!a.type&&a.profile){if(key==='发型')a.profile.hair=t.value;if(key==='体态')a.profile.body=t.value}
  if(!a.type&&key==='服装'){delete a.autoWardrobe;if(a.wardrobe)a.wardrobe={outfit:t.value}}
 }
 else if(t.dataset.prop)a[t.dataset.prop]=t.value
 else if(t.id==='notes'){a.notes=t.value}
 else return
 syncFind()
 const textPreview=$('#assetText')
 if(textPreview)textPreview.textContent=assetDescription(a)
 if(visualImage(a)&&latestWriting(a))syncGuideAndRefs()
 save()
})
// ⌘F 跳到搜索框；放大缩小（⌘+ ⌘−）归「显示」菜单管，这里不截
document.addEventListener('keydown',e=>{
 if((e.metaKey||e.ctrlKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='f'&&!$('#overlay').children.length&&$('#search')){e.preventDefault();$('#search').focus();$('#search').select()}
})
document.addEventListener('keydown',e=>{
 if(e.isComposing||$('dialog[open]'))return
 if(e.key==='Escape'&&!$('#pop').children.length&&!$('#overlay').children.length&&$('#desk.peekL,#desk.peekR')){dismissRails();return}
 if(e.key==='Escape'){if($('#pop').children.length)hidePop();else if($('#overlay').children.length)close();else if(e.target.id==='search'){query='';e.target.value='';tree();e.target.blur()}return}
 if(e.key==='Enter'&&e.target.id==='name'){e.preventDefault();if(!e.repeat)$('[data-a^="nameSave:"]')?.click();return}
 if(e.key==='Enter'&&e.metaKey&&e.target.dataset.addTo){e.preventDefault();addToJob(e.target.dataset.addTo);return}
 if(e.key==='Enter'&&e.metaKey&&e.target.id==='notes'){
  e.preventDefault()
  $('#genFoot .solid')?.click()
  return
 }
 if(e.target.matches('input,textarea,[contenteditable],audio'))return
 if(viewer){if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();cycle(e.key==='ArrowLeft'?-1:1)}if(e.code==='Space'){e.preventDefault();close()}return}
 if($('#overlay').children.length||!a)return
 if(e.code==='Space'&&p.tab!==3&&!e.target.closest('button,[role=separator]')){e.preventDefault();let id=$('.photo:hover,.still:hover')?.closest('[data-picture]')?.dataset.picture||$('.pickTile')?.dataset.picture||activePic()?.id;if(id)showViewer(id)}
})
document.addEventListener('pointerdown',e=>{
 const t=e.target;if(t.closest('button,input,textarea,audio,.tools,#pop'))return
 const sash=t.closest('.sash'),surf=t.closest('.viewport')
 if(!sash&&!surf)return
 const data=sash?null:viewer?viewer.zoom:zoom
 drag={sash,data,x:e.clientX,y:e.clientY,ox:data?.x,oy:data?.y}
 if(viewer&&e.button===0&&t.matches('.viewer .viewport'))drag.backdrop=t
 if(sash){sash.classList.add('active');document.body.classList.add('resizing')}
 t.setPointerCapture(e.pointerId);e.preventDefault()
})
document.addEventListener('pointermove',e=>{
 if(!drag)return;let {sash,data,x,y,ox,oy}=drag
 if(drag.backdrop){
  if(Math.hypot(e.clientX-x,e.clientY-y)<4)return
  drag.backdrop=null
 }
 if(sash){if(sash.id==='sashL')db.left=Math.min(350,Math.max(178,e.clientX));else db.right=Math.min(innerWidth*.35,Math.max(240,innerWidth-e.clientX));sizing();return}
 data.x=ox+e.clientX-x;data.y=oy+e.clientY-y;transform()
})
function endDrag(e){
 if(!drag)return
 const {backdrop,x,y,sash}=drag
 document.body.classList.remove('resizing');sash?.classList.remove('active');drag=null
 if(backdrop&&viewer&&e.type==='pointerup'&&e.button===0&&Math.hypot(e.clientX-x,e.clientY-y)<4&&document.elementFromPoint(e.clientX,e.clientY)===backdrop){
  close();return
 }
 save()
}
document.addEventListener('pointerup',endDrag);document.addEventListener('pointercancel',endDrag)
document.addEventListener('dblclick',e=>{
 if(e.target.closest('.viewport')){if(viewer)scale(0);else showViewer(activePic()?.id)}
 if(e.target.closest('.sash')){db.left=226;db.right=302;sizing();save()}
})
document.addEventListener('wheel',e=>{
 let surf=e.target.closest('.viewport');if(!surf)return
 e.preventDefault();const box=surf.getBoundingClientRect()
 scale(Math.exp(-Math.min(80,Math.max(-80,e.deltaY))*(e.ctrlKey ? .012 : .003)),e.clientX-box.left-box.width/2,e.clientY-box.top-box.height/2)
},{passive:false})
document.addEventListener('dragover',e=>{e.preventDefault();if($('#overlay').children.length)return;$('#drop').classList.add('show');clearTimeout(dropTime);dropTime=setTimeout(()=>$('#drop').classList.remove('show'),200)})
document.addEventListener('drop',e=>{e.preventDefault();$('#drop').classList.remove('show');if(!$('#overlay').children.length)(e.dataTransfer.files.length?dropFiles([...e.dataTransfer.files],e.isTrusted?'drop':''):grabLink(e.dataTransfer)).catch(err=>toast(err.message||String(err)))})
document.addEventListener('paste',e=>{if(!e.clipboardData.files.length&&!e.target.closest?.('input,textarea,[contenteditable]')&&!$('#overlay').children.length&&linkIn(e.clipboardData)){e.preventDefault();grabLink(e.clipboardData).catch(err=>toast(err.message||String(err)));return}if(e.clipboardData.files.length&&!$('#overlay').children.length){e.preventDefault();dropFiles([...e.clipboardData.files],e.isTrusted?'paste':'').catch(err=>toast(err.message||String(err)))}})
document.addEventListener('play',e=>{$$('audio').forEach(el=>{if(el!==e.target)el.pause()})},true)
window.addEventListener('resize',()=>{sizing();hidePop();fit()})
new ResizeObserver(fit).observe($('#stage'))
async function init(){
 const raw=await bridge('boot');db=raw?JSON.parse(raw):{projects:[demo()]}
 if(!db.projects?.length)throw Error('无法读取项目列表')
 db.projects.forEach(setupFlow)
 const recovered=await recoverImages()
 db.projects.forEach(indexCharacterStyles)
 sizing();ready=true;selectProject(db.projects.find(x=>x.id===db.active)||db.projects[0])
 if(recovered)presentResult(...recovered)
}
addEventListener('DOMContentLoaded',()=>init().catch(e=>{$('#stage').textContent='无法载入项目。'+e.message}))
