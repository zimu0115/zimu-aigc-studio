'use strict'
// 状态和按钮跟着图走。每一种图（正面肖像、四宫格、场景图…）有自己的一格：
// 这一格只说自己现在怎么样、下一步能点什么，不看别的图。原来底部那条公用的输入栏由它和「加要求生成」代替。
// 一格是一种图：正面肖像、四宫格、「造型:编号」（同一张脸换了衣服或状态的四宫格）、场景图…
const madeOf=(x,key)=>x.items.filter(m=>!m.archived&&m.kind==='候选'&&(m.look?'造型:'+m.look:m.output)===key)
const lookOf=(x,m)=>m?.look?x.looks?.find(l=>l.id===m.look):undefined
const isDone=(x,m)=>!!m&&(m.id===x.final||m.id===portraitFinal(x)?.id||[lookOf(x,m)?.final,lookOf(x,m)?.face].includes(m.id)||!!(lookOf(x,m)||x).more?.includes(m.id)) // 同一项资产可以定稿好几张：第一张记在 final，其余在 more。 定稿了没有。状态可以有两张：头肩图和照它画的四宫格
// 这一格里已经有定稿了，再定稿就是多加一张。肖像和四宫格各算各的
const rivals=(x,m)=>m&&x.type<3?x.items.filter(o=>o!==m&&!o.archived&&(o.look||'')===(m.look||'')&&(x.type||(o.output==='人物四宫格')===(m.output==='人物四宫格'))&&isDone(x,o)):[]
// 撤掉、移走第一张以后，由下一张顶上；找不到的编号清掉
function settleFinals(x){
 const alive=id=>x.items.find(o=>o.id===id&&!o.archived)
 for(const h of [x,...(x.looks||[])]){
  if(!h.more)continue
  h.more=h.more.filter(id=>alive(id)&&id!==h.final&&id!==h.face&&!(h===x&&id===x.portraitFinal))
  const take=f=>{const i=h.more.findIndex(id=>f(alive(id)));return i<0?'':h.more.splice(i,1)[0]},face=m=>m.output==='正面肖像',sheet=m=>!face(m)
  if(h===x&&x.type){if(!alive(x.final))x.final=take(()=>true)||x.final}
  else if(h===x){
   if(!portraitFinal(x)){const id=take(face);if(id){x.portraitFinal=id;if(!alive(x.final))x.final=id}}
   if(!alive(x.final)||face(alive(x.final))){const id=take(sheet);if(id){const f=portraitFinal(x);if(f)x.portraitFinal=f.id;x.final=id}}
  }else if(isState(h)){
   if(!lookFace(x,h)){const id=take(face);if(id){h.face=id;if(!alive(h.final))h.final=id}}
   if(!alive(h.final)||face(alive(h.final)))h.final=take(sheet)||h.final
  }else if(!alive(h.final))h.final=take(()=>true)||h.final
  if(!h.more.length)delete h.more
 }
}
// 生成四宫格、换服装都照「主要的那张脸」：点的是另一张定稿肖像，就先让它当主要的，原来那张仍是定稿
function leadFace(x,id){
 const f=portraitFinal(x);if(!x.more?.includes(id)||!f||f.id===id)return
 if(x.final===f.id)x.final=id;x.more=x.more.map(i=>i===id?f.id:i);x.portraitFinal=id;save()
}
let swapping=false
// 这条任务是在做哪一格
const aimOf=(x,j)=>['generate','prompt'].includes(j?.kind)?j.request?.look?'造型:'+j.request.look.id:j.request?.key:x.type===0&&['profile','wardrobe'].includes(j?.kind)?'正面肖像':''
const stepKey=x=>x.type===0?(stepOf(x).n===2?'人物四宫格':'正面肖像'):x.layout
const broken=j=>j&&!j.withdrawn&&!j.dismissed&&(['failed','paused'].includes(j.state)||j.state==='resolved'&&j.notStarted)
function slotKeys(x){
 // 有图、正在做、或没做成要处理的，才有这一层；空的不摆出来。肖像永远在最上面，四宫格和造型都从它长出来。
 const keys=x.type===0?['正面肖像','人物四宫格',...(x.looks||[]).map(l=>'造型:'+l.id)]:x.layout==='仅文字'?[]:[x.layout]
 return keys.filter(k=>madeOf(x,k).length||['work','lost','bad','rest'].includes(slotState(x,k).state))
}
// 一张图都没有、也没在做：交给空白页的大按钮，不显示空格子。
const untouched=x=>!inOrder(x).length&&!x.auto&&!x.autoWhy&&!p.work.some(j=>j.asset===x.id&&(busy(j)||j.state==='unknown'&&!j.result||broken(j)&&!!aimOf(x,j)))
// 已经有图以后的两个按钮，固定放在顶上「添加图片」左边。人物的管正面肖像，场景和道具的管当前这种图。
const mainKey=x=>x.type?x.layout:'正面肖像'
const redoPair=x=>x.type>2||x.layout==='仅文字'||!madeOf(x,mainKey(x)).length?'':btn('slotGo:'+mainKey(x),ico('spark')+'重新生成','soft tiny',presetName(mainKey(x),x.type)+'：要求、参考图、画幅都不变，另出一张。原来的都留着')+btn('slotSet:'+mainKey(x),ico('sliders')+'加要求再生成','soft tiny',presetName(mainKey(x),x.type)+'：先补要求、参考图或画幅，再另出一张。写过的会记住')
function slotState(x,key){
 const last=lastWork(p,x.id),j=p.work.find(j=>j.asset===x.id&&aimOf(x,j)===key),many=madeOf(x,key).length
 const act=x.auto&&!busy(last)&&!(last?.pauseRequested&&last.id===x.autoJob)?stepOf(x).act:'',setting=many?'':btn('slotSet:'+key,'加要求生成','soft tiny','先写要求、选参考图、定画幅，再生成') // 有图以后，这个按钮在顶上
 if(j&&busy(j)||act&&stepKey(x)===key){
  const doing=j&&busy(j)?j:null,note=doing?.request?.adjustment?.note
  const title=noRoom(doing)?'谷歌暂时没有空位':!doing||doing.state==='queued'||doing.phase==='排队中'?'排队中':doing.kind==='profile'?'正在写人物设定':doing.kind==='wardrobe'?'正在写穿搭':doing.kind==='prompt'||doing.phase==='正在写提示词'?'正在写提示词':doing.phase==='取回中'?'正在取回图片':doing.request?.adjustment?'正在改图':'正在生成'
  return {state:'work',title,sub:noRoom(doing)?'正在等位，轮到就自动画。不想等，可以换 Codex。':note||(title==='排队中'?'轮到就自动开始':latestProgress(doing)?.text.replace(/ · 已发出$/,'')||'一般一分钟左右'),since:doing&&title!=='排队中'?doing.confirmedAt||doing.date:0,
   act:doing?(noRoom(doing)?btn('slotCodex:'+doing.id,'改用 Codex 画','solid tiny','谷歌那边还没开始画，没有用掉额度，换过去不会重复'):'')+btn((doing.kind==='generate'?'bananaStatus:':'jobProgress:')+doing.id,'查看进度','soft tiny')+pauseJobButton(doing,'dim tiny'):''}
 }
 if(j?.state==='unknown'&&!j.result)return {state:'lost',title:'还没收到图',sub:'可能已经做好了。先取回，不会重复生成。',act:btn('bananaFetch:'+j.id,'取回图片','solid tiny')+btn('bananaStatus:'+j.id,'生成记录','dim tiny')}
 const why=!x.auto&&x.autoWhy&&(last?.state!=='done'||/^没能/.test(x.autoWhy))&&(broken(last)&&aimOf(x,last)||stepKey(x))===key?x.autoWhy:broken(j)?jobDetail(j):''
 if(why){
  if(j?.state==='paused'||j?.pauseRequested)return {state:'rest',title:'已暂停',sub:'还没有提交，没有生成图片',close:key,act:btn('slotRetry:'+key,'继续生成','solid tiny')+setting}
  // ZIMU-PERSON-verify start
  if(why.includes('Google账号需要验证'))return {state:'bad',title:'Google账号需要验证',sub:'完成验证后再重试，任务已停止。',close:key,act:btn('googleVerify','去验证','solid tiny')+btn('slotRetry:'+key,'验证后重试','soft tiny')}
  // ZIMU-PERSON-verify end
  const refused=/安全规则/.test(why),sub=why.replace(/^没有重新生成成功，原来那张还在用。/,'').replace(/\s*这次没有提交，没有生成图片。$/,'')
  return {state:'bad',title:'没有生成成功',sub,close:key, // 被安全规则拦下的，原样再来还会被拦，先改要求
   act:refused?btn('slotSet:'+key,many?'加要求再生成':'加要求生成','solid tiny','改一下要求或参考图再生成')+btn('slotRetry:'+key,'重试','soft tiny'):btn('slotRetry:'+key,'重试','solid tiny')+setting}
 }
 if(x.type===0&&key!=='正面肖像')return {state:'lock',title:'',sub:'',act:key.startsWith('造型:')?btn('lookShots:'+key.slice(3),lookShots(x,key.slice(3)),'soft tiny','改名字，或改关联的镜头')+(busy(last)||!portraitFinal(x)?'':btn('newLookOf:'+key.slice(3),'加要求再生成','soft tiny','可以改要求，也可以原样再来一张')):''} // 四宫格只能从定稿的正面肖像上生成，这里不放生成按钮
 if(busy(last)||act)return {state:'lock',title:'还没生成',sub:'这一项还有一张正在做，做好就能点',act:many?'<span class="sub">正在做另一张，做好就能再生成</span>':''}
 const refs=x.layout===key?taskMedia(x).length:0,wish=x.notes?.trim()
 return {state:'idle',title:'还没生成',sub:wish?'会带上你的要求：'+wish:refs?'会参考你选的 '+refs+' 张图':'按剧本和设定自动写提示词',
  act:many?'':btn('slotGo:'+key,ico('spark')+'生成图片','solid')+setting}
}
const clockText=t=>{const s=Math.max(0,Math.round((Date.now()-t)/1000));return s<60?'已用 '+s+' 秒':'已用 '+Math.floor(s/60)+' 分 '+s%60+' 秒'}
function slotBox(x,key){
 const s=slotState(x,key)
 return `<div class="slotBox" data-state="${s.state}">${s.close?icon('slotHide:'+s.close,'close','收起这条提示','mini dim slotClose'):''}
 ${s.state==='work'?'<b class="easySpin"></b>':s.state==='bad'||s.state==='lost'?'<i class="slotDot"></i>':''}
 ${s.title?`<strong>${esc(s.title)}</strong>`:''}<p title="${esc(s.sub)}">${esc(s.sub)}</p>${s.since?`<small data-since="${s.since}">${clockText(s.since)}</small>`:''}
 ${s.act?`<div class="slotAct">${s.act}</div>`:''}</div>`
}
// 谷歌回了「没有空位」，还在等位、一张都没画
const noRoom=j=>{const t=latestProgress(j||{})?.text||'';return j?.kind==='generate'&&j.state==='running'&&!['codex','libtv','jimeng'].includes(j.request?.provider)&&/没有空位/.test(t)&&!/正在写 ·/.test(t)}
// 已经有图、又没在做：不占格子，「重新生成」在顶上。
const needTile=(x,key)=>['work','lost','bad','rest'].includes(slotState(x,key).state)||!madeOf(x,key).length
// 刚做好的排最前，然后是定稿的
const rankPic=m=>freshPic(m)?0:isDone(a,m)?1:2
const slotTile=key=>`<article class="tile slotTile" data-slot="${esc(key)}">${slotBox(a,key)}</article>`
// 只换有变化的那一格，别的图不动，正在点的按钮也不会被刷掉。
function syncSlots(){
 if(!a)return
 const want=['全部','候选'].includes(filter)&&!untouched(a)?slotKeys(a).join():null,now=$$('[data-head]').map(h=>h.dataset.head).join() // 刚开始做、刚做完：楼层跟着出现或收起
 if(!popAnchor&&!drag&&!viewer&&p.tab<3&&a.layout!=='仅文字'&&(want!==null&&want!==now||$$('[data-head]').some(h=>needTile(a,h.dataset.head)!==!!h.parentElement.querySelector('.slotTile')))){
  const top=$('.castScroll')?.scrollTop||0;stage();const sc=$('.castScroll');if(sc)sc.scrollTop=top;return
 }
 for(const el of $$('.slotTile')){
  const html=slotBox(a,el.dataset.slot),bare=html.replace(/<small[^]*?<\/small>/,'')
  if(el._bare!==bare){if(el._bare!==undefined)el.innerHTML=html;el._bare=bare}
 }
 for(const el of $$('[data-since]'))el.textContent=clockText(+el.dataset.since)
}
{const draw=easyBar;easyBar=function(){draw();syncSlots()}}

// ---- 每张成图上的按钮 ----
// 刚做好、还没决定换不换的那张
const freshPic=m=>(m.id===a.fresh||m.id===returnedId)&&!isDone(a,m)
function pickAction(m){
 if(m.archived)return btn('archive:'+m.id,'恢复图片','soft tiny')
 if(m.kind==='参考'){
  const chosen=inUse(a,m)
  return (isDone(a,m)?btn('dropFinal:'+m.id,'删除定稿','soft tiny','退回没定稿的状态，图片还在'):'')+btn('refPick:'+m.id,ico(chosen?'check':'plus')+'用作参考',chosen?'tint tiny':'soft tiny',chosen?'正在用作参考。再点一下就不用了，图还留着':'让 AI 照着这张画')
 }
 const done=isDone(a,m),edit=a.type===3?'':btn('adjustImage:'+m.id,ico('pen')+'修改','soft tiny','写一句话，在这张图的基础上改')
 if(done)return (a.type===0&&['正面肖像','人物四宫格'].includes(m.output)?faceAct(m)+hdButton(m)+(m.id===portraitFinal(a)?.id?'':edit):hdButton(m)+edit+(a.type===1?icon('characterStyle:'+m.id,'palette','一键切换风格：东西和摆位不变，换成你给的风格','soft'):''))+btn('dropFinal:'+m.id,'删除定稿','soft tiny','退回没定稿的状态，图片还在，可以重新选')
 const others=rivals(a,m).length
 return (a.type===2&&m.output==='道具四视图'?btn('propSingle:'+m.id,'标为单体','tiny soft','只有一个角度时，改为单体特写，不重新生图'):'')+btn('final:'+m.id,'定稿','tiny solid',others?'再多定稿一张，已经定稿的 '+others+' 张也留着，视频会一起用':(a.type===0&&m.output==='正面肖像'?'选定这张脸，下一步生成并定稿四宫格':a.type===1?'选为场景定稿，可继续调色':a.type===2?'选为道具定稿，供视频参考':'选为本项定稿'))+(others&&m.id===a.fresh?btn('swapFinal:'+m.id,'替换','tiny soft','用这张换掉原来定稿的那张，原图还在'):'')+edit+(m.id===a.fresh&&!done?btn('keepOld','不换','tiny dim','继续用原来定稿的那张'):'')
}
// 定稿的人物图，第一排是下一步：
// 正面肖像和状态的头肩图，生成四宫格最重要，放第一个，用得少的收成图标；四宫格已经齐了，下一步就是换服装、换表情
function faceAct(m){
 const from=m.output==='人物四宫格'&&!m.look&&jobOf(a,m)?.request?.extensionFrom,main=portraitFinal(a)
 if(from&&main&&![main.id,main.from].includes(from))return '' // 照另一张脸画的四宫格：换服装要从那张肖像上点
 if(m.output==='人物四宫格')return '<div class="mainRow">'+btn('newLook','换服装','soft','脸不变，换一身衣服，另出一张四宫格')+btn('newState','换表情、状态','soft','脸不变，换表情或状态，另出一张头肩图')+'</div>'
 const last=lastWork(p,a.id),plain=m.id===portraitFinal(a)?.id||!m.look&&!!a.more?.includes(m.id),doing=busy(last)&&last.kind==='generate'&&last.request?.key==='人物四宫格'&&(last.request.look?.id||'')===(plain?'':m.look||'')
 return '<div class="mainRow">'+(doing?'<button type="button" class="soft" disabled>正在生成四宫格…</button>':btn('toSheet:'+m.id,'生成四宫格','solid','照这张定稿的脸，画正面、侧面、正身、背身'))+(m.id===portraitFinal(a)?.id?icon('characterStyle:'+m.id,'palette','一键切换风格：同一个人，换成你给的风格','soft'):'')+icon('derive:'+m.id,'derive','衍生：换服装，换表情、状态','soft')+'</div>'
}
// 高清超分只出现在已定稿的图上：×2、×4 点哪个放大到哪个，和调色页一样。选中的是现在的倍数
const upOf=m=>m.up||(m.raw||m.hd?2:0)
function hdButton(m){
 if(a.type===3||toneOf(m))return '' // 调好色的在调色页已经超分过
 if(enlarging.has(m.id)||m.wantHd)return '' // 正在超分只在图左上角说一次
 return '<div class="ups" role="group" aria-label="高清超分"><span>超分</span>'+[2,4].map(n=>`<button type="button" class="tiny" data-a="enlarge:${n}:${m.id}" aria-pressed="${upOf(m)===n}" title="${upOf(m)===n?'现在就是 '+n+' 倍':'在本机超分到 '+n+' 倍，不花额度'}">×${n}</button>`).join('')+'</div>'
}
const enlarging=new Set()
// 从哪张放大：永远用放大前的原图，不会越放越糊
const upBase=(x,m)=>m.raw||m.hd&&x.items.find(o=>o.id===m.from)?.file||m.file
function enlargePic(m,n){
 hidePop()
 if(!m||m.wantHd||enlarging.has(m.id))return
 if(upOf(m)===n)return toast('现在就是 '+n+' 倍')
 if(viewer)close()
 m.upTo=n;m.wantHd=1;save();keepPosition();toast('正在本机超分到 '+n+' 倍，不花额度。做好自动换上，原图留着');hdTick()
}
// 排着队放大：刚定稿的人物图默认 2 倍，手动点的按点的倍数。关掉再打开也会接着做
let hdBusy=false,hdNone=false
async function hdTick(){
 if(hdBusy||!ready)return
 for(const pr of db.projects)for(const x of pr.assets||[])for(const m of x.items||[]){
  if(!m.wantHd)continue
  if(m.archived||!isDone(x,m)){delete m.wantHd;delete m.upTo;continue}
  hdBusy=true;enlarging.add(m.id)
  const show=()=>{if(p===pr&&a===x&&!viewer&&!$('#overlay').children.length)keepPosition()}
  show()
  const hand=m.upTo,n=hand||2,end=()=>{delete m.wantHd;delete m.upTo}
  try{
   const now=m.file,from=upBase(x,m),file=await desk.call('studio','enlarge',{file:from,scale:n,auto:!hand})
   if(m.wantHd&&m.file===now){if(file!==from){m.ups=[...new Set([...(m.ups||[]),now])].filter(f=>f!==from&&f!==file);m.raw=from;m.file=file;m.up=n}end();save(pr);if(hand)say(x.name+' 已超分到 '+n+' 倍')}
  }catch(e){if(/显卡用不了/.test(e.message)){end();if(hand)say(e.message);else if(!hdNone)say('这台电脑的显卡用不了高清放大，定稿照常用原来的大小');hdNone=true} // 只说一次
   else if((m.wantHd=(m.wantHd||1)+1)>3){end();say(x.name+' 没有超分成功，照常使用现在这张')}save(pr)}
  finally{hdBusy=false;enlarging.delete(m.id);show();parent.zimuShell?.refresh?.()}
  return
 }
}
setInterval(hdTick,1500)
// 调好色的定稿：在调色页点了「定稿」，这里的定稿就显示调好色的那张；调色页取消，自动变回原图。
// 只换显示、下载和成果文件夹里的那张，资产自己的图不动：生成四宫格、换服装、修改，用的都是调色前的原图。
let tones={}
const bare=new Set() // 正在看调色前的
const toneOf=(m,x=a)=>m&&tones[m.id]&&!bare.has(m.id)&&isDone(x,m)?tones[m.id]:null
const view=(m,size=512,x=a)=>{const t=toneOf(m,x);return t?'/color/img/'+(!size?'full':size<=480?'thumb':'preview')+'/'+t.image+'?at=asset':source(m,size)}
async function syncTones(){
 const pr=p;if(!ready||!pr||pr.sample)return
 let next;try{next=await desk.call('shell','tones',{id:pr.id})||{}}catch{return}
 if(pr!==p||JSON.stringify(next)===JSON.stringify(tones))return
 await Promise.all(Object.values(next).map(t=>{const i=new Image();i.src='/color/img/preview/'+t.image+'?at=asset';return Promise.race([i.decode().catch(()=>{}),new Promise(done=>setTimeout(done,3000))])})) // 先取好再换，不闪
 if(pr!==p)return
 tones=next;tree();if(!viewer&&!$('#overlay').children.length)keepPosition()
}
// 左上角标签下面的「i」：当时怎么调的
const FORCES=[[.3,'轻微'],[.5,'适中'],[.8,'明显'],[1,'贴合']],STEPS={look:'现成颜色',ref:'照参考图调色',mood:'光线氛围'}
async function showTone(m){
 const x=a,s=await desk.call('shell','toneStory',{id:p.id,item:m.id}).catch(e=>{toast(e.message||String(e))});if(!s||x!==a)return
 const row=(t,v)=>v?'<dt>'+t+'</dt><dd class="copyable">'+v+'</dd>':'',chips=l=>l.length?'<span class="toneChips">'+l.map(t=>'<i>'+esc(t)+'</i>').join('')+'</span>':''
 const step=(o,i)=>`<section class="toneStep"><strong>${s.steps.length>1?(i+1)+'　':''}${esc(STEPS[o.kind]||o.name||'调色')}</strong>${o.ref?o.ref.kept?btn('toneRef','<img alt="参考图 '+esc(o.ref.name)+'" src="/color/ref/'+esc(o.job)+'">','toneRef','放大或缩小参考图'):'<p class="sub">参考图「'+esc(o.ref.name)+'」的原文件已经挪走或删除，当时没有另存。</p>':''}<dl>
 ${row('颜色',o.kind==='look'?esc(o.name):'')}${row('程度',o.force==null?'':esc(FORCES.reduce((b,f)=>Math.abs(f[0]-o.force)<Math.abs(b[0]-o.force)?f:b)[1]))}${row('底图去色',o.fade?o.fade+'%':'')}${row('光线氛围',chips(o.tags))}${row('补充要求',esc(o.note))}${row('参考图',o.ref?.kept?esc(o.ref.name):'')}
 </dl>${o.kind==='look'||o.ref||o.tags.length||o.note?'':'<p class="sub">这一步调得比较早，当时没有存下参数。</p>'}</section>`
 modal('调色详情 · '+x.name,`<div class="tonePair"><figure><img alt="调色前" src="${source(m,1024)}"><figcaption>调色前</figcaption></figure><figure><img alt="调色后" src="${view(m,1024,x)}"><figcaption>调色后</figcaption></figure></div>${s.steps.map(step).join('')}<p class="sub">${new Date(s.time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})} 调的${s.hd?' · 之后超分 ×'+s.hd:''}</p>`)
}
function pickTile(m,index){
 const selected=compare.includes(m.id),ref=m.kind==='参考',done=isDone(a,m),tone=toneOf(m),kindred=ref?[]:madeOf(a,groupOf(m))
 const faceOnly=a.type===0&&m.output==='正面肖像'&&approved(a)?.output!=='人物四宫格'
 const label=enlarging.has(m.id)||done&&m.wantHd?'<b class="easySpin"></b>'+(faceOnly?'脸已选定 · ':'')+'超分中，暂缓导出 ×'+(m.upTo||2):done?(faceOnly?'脸已选定，待做四宫格':'已定稿')+(tone?.plain?' · 超分':tone?' · 已调色'+(tone.hd?' ×'+tone.hd:''):upOf(m)?' · 超分 ×'+upOf(m):''):ref?'':freshPic(m)&&kindred.length>1?'<i class="slotDot"></i>'+(m.hd?'高清版':'新的一张'):m.hd?'高清 ×2':m.styleLabel?esc(m.styleLabel):kindred.length>1?'版本 '+String(index).padStart(2,'0'):''
 return `<article class="tile pickTile ${done?'approvedTile':''}" data-picture="${m.id}">
 <div class="photo ${selected?'selected':ref&&inUse(a,m)?'chosen':''}">${btn('pic:'+m.id,`<img loading="lazy" draggable="false" alt="${esc(m.name)}" src="${view(m,1024)}">`,'openPicture','放大查看')}${label||!ref&&inUse(a,m)?`<span class="tag">${!ref&&inUse(a,m)?(label?label+' · ':'')+'用作参考':label}</span>`:''}${tone&&!tone.plain?icon('toneInfo:'+m.id,'info','查看调色参数和参考图','toneInfo'):''}${m.archived||ref?'':icon('choose:'+m.id,selected?'check':'circle',selected?'取消勾选':'勾选图片，可下载或对比')}</div>
 <div class="pickButtons">${pickAction(m)}${ref&&!m.archived?icon('role:'+m.id,'sliders','指定参考哪里','mini dim'):''}${icon('item:'+m.id,'more','更多操作','mini dim')}</div>
 ${m.styleLabel&&!ref&&(done||freshPic(m))?`<div class="sub truncate">${esc(m.styleLabel)}</div>`:''}
 ${ref&&!m.archived?`<div class="sub truncate" title="${esc(m.feature||m.name)}">${esc(inUse(a,m)||m.roles.includes('仅参考画风')?m.roles.join('、'):m.feature||'')}</div>`:''}</article>`
}

// ---- 加要求生成：原来底栏里的要求、参考图、种类、模型、提示词，都在这里，用的时候才打开 ----
const wishHint=['例如，嘴角自然放平，穿旧棉服','例如，院门在右侧，保留雪地反光','例如，边角掉漆，露出铁皮']
// 这次在哪一版提示词上追加：最近一次正常写的，改图和换风格的不算
const baseOf=x=>canBanana(x)?p.work.find(j=>j.asset===x.id&&['prompt','generate'].includes(j.kind)&&j.request?.key===x.layout&&!j.request.adjustment&&!j.request.styleTransfer&&!j.request.look&&j.request.text?.trim()):null
function addOn(x,t,id){const j=id&&p.work.find(j=>j.id===id&&j.asset===x.id&&j.request?.key===t.key);if(j)Object.assign(t,{buildOn:id,wishThen:j.request.requirements||''});return t}
// 窗口最前面：这次以什么为基础。写的都是真会交给 AI 的东西，平时收着，点开看全文
function baseHtml(x){
 const j=baseOf(x),refs=taskMedia(x),kin=refs.length?null:x.type===1?kinPlace(x):x.type===0?kinFace(x):null,kind=categories[x.type]
 const facts=Object.entries(x.fields).filter(([,v])=>String(v??'').trim()).map(([k,v])=>k+'：'+String(v).trim().replace(/[。；]+$/,'')).join('；'),shots=x.links?.length||0
 const names=[kind+'设定','剧本'+(shots?'（'+shots+' 个镜头）':''),j&&'上一版提示词',refs.length?refs.length+' 张参考图':kin&&'同'+(x.type?'一个地方':'一个人')+'的定稿图'].filter(Boolean)
 const row=(t,v)=>v?'<dt>'+t+'</dt><dd class="copyable">'+esc(v)+'</dd>':''
 return `<details class="genBase" ${$('.genBase')?.open?'open':''}><summary><strong>${j?'在这些基础上追加':'会根据这些来生成'}</strong><span>${esc(names.join(' + '))}</span></summary><dl>
 ${row(kind+'设定',facts+(x.type===0&&x.profile?(facts?'\n':'')+'还有人物小传、长相和穿搭，全文在页面右上角「人物设定」里':''))}
 ${row('剧本',[x.description?.trim(),shots?'用在镜 '+x.links.join('、'):''].filter(Boolean).join('\n'))}
 ${row('上一版提示词',j?j.request.text.trim():'还没有，这次会按这些信息新写一版')}
 ${row('参考图',refs.length?refs.map((m,i)=>'图'+(i+1)+'：'+m.roles.join('、')).join('\n'):kin?'没有选，会自动照着'+kin.name:'没有选，只按文字来')}
 </dl></details><p class="sub genNote">${j?'AI 保留上一版提示词，只加上你这次写的和选的，另出一张。':''}${madeOf(x,x.layout).length?'想直接改某张图，用它的「修改」。':''}</p>`
}
function openGen(key=a?.layout){
 if(!a)return
 if(key==='人物四宫格'){
  const face=portraitFinal(a)
  return face?showShapeDialog(key,{portrait:face}):toast('先定稿一张正面肖像，再生成四宫格')
 }
 if(a.type===0&&!layouts[0].includes(key))key='正面肖像'
 if(a.layout!==key)chooseLayout(key)
 const text=key==='仅文字'
 modal(text?'加要求生成 · '+a.name:(madeOf(a,key).length?'加要求再生成':'加要求生成')+' · '+presetName(key,a.type),`<section id="genPanel" data-owner="${esc(a.id)}">
 ${text?'':'<div id="genBase"></div>'}
 ${a.type===0&&!text?'':`<div class="row genRow"><strong>图片种类</strong>${btn('layout',ico(assetPresets[a.type][key]?.icon||symbols[a.type])+esc(presetName(key,a.type))+ico('down'),'soft tiny presetTrigger')}</div>`}
 <label for="notes">${text?'你的要求（选填）':baseOf(a)?'这次要追加的要求（选填，写过的会留在这里）':'你的要求（选填，每次生成都会带上）'}</label>
 <textarea id="notes" rows="3" placeholder="${text?'补充设定…':wishHint[a.type]}">${esc(a.notes)}</textarea>
 ${text?'':`<div class="row genRow"><strong>参考图</strong><span class="sub grow">选填</span>${btn('findPics',ico('search')+findName(a),'soft tiny')}${eagleButton('tiny')}${btn('add',ico('plus')+'添加图片','soft tiny')}</div>`}
 <div id="liveRefs"></div>
 ${canBanana(a)?`<div class="row genRow"><strong>画幅</strong>${frameButton(a,key)}</div>`:''}
 </section>`,'<div id="genFoot" class="line"></div>')
 delete $('#liveRefs').dataset.key;syncGuideAndRefs();$('#notes').focus()
}
// 面板里的参考图和底部按钮，随任务进度刷新。
function syncGen(){
 const foot=$('#genFoot');if(!foot||$('#genPanel')?.dataset.owner!==a?.id)return
 if($('#genBase'))repaint($('#genBase'),baseHtml(a))
 const wait=busy(lastWork(p,a.id)),image=canBanana(a),last=lastWork(p,a.id)
 const old=image?p.work.find(j=>j.asset===a.id&&['prompt','generate'].includes(j.kind)&&j.request?.key===a.layout&&!j.request.adjustment&&j.request.text?.trim()):last?.kind==='prompt'&&last.state==='done'&&last.request?.key===a.layout?last:null
 const same=old&&(!image||visualRequestMatches(a,old.request)&&(old.request.requirements||'')===(a.notes||''))
 const see=same?btn('readWriting:'+old.id,'查看提示词','soft','看看这次会用的提示词，也可以改了再生成'):''
 const html=wait?'<span class="sub">这一项还有一张正在做，做好就能点</span>'+btn('close','知道了','soft'):
  image?(see||btn('prompt','生成提示词','soft','只写提示词给你看，可以改，不会生成图片'))+btn('slotGo:'+a.layout,ico('spark')+'生成图片','solid'):
  see+btn('prompt','生成描述','solid')
 if(foot._html!==html)foot.innerHTML=foot._html=html
}
// 这张图当时用的提示词
function showPrompt(m){
 const j=jobOf(a,m);if(!j?.request?.text)return toast('这张图没有保存提示词')
 task=j.request
 modal('提示词 · '+a.name+' · '+j.request.layout,(j.request.refs.length?'<div class="reviewSources">'+referenceStrip(j.request.refs,true)+'</div>':'')+'<div class="copyable sendText">'+esc(j.request.text)+'</div>',btn('bananaStatus:'+j.id,'生成记录','soft')+btn('copyRequest:'+j.id,'复制提示词','solid'))
}
{
 let retrying=false
 const old=run
 run=async function(action,anchor){
  const k=action.split(':')[0],v=action.slice(k.length+1)
  if(!ready)return
  switch(k){
  case 'slotGo':{
   if(!a||busy(lastWork(p,a.id)))return toast('这一项还有一张正在做，做好就能点')
   const x=a,more=!!$('#genPanel')
   if(more)close()
   if(a.layout!==v&&a.type!==0)chooseLayout(v)
   if(!retrying)delete x.buildOn;if(more&&baseOf(x))x.buildOn=baseOf(x).id // 只有「加要求再生成」在上一版上追加
   const went=await askStart(a,'wait',madeOf(a,v).length||a.final?a.type!==0?'image':v==='人物四宫格'?'sheet':'face':undefined)
   if(went===false)delete x.buildOn
   return went
  }
  case 'derive':{ // 用定稿的这张脸，做出同一个人的别的样子
   leadFace(a,v)
   const sheet=madeOf(a,'人物四宫格').length,line=(id,i,t,s,off)=>`<button type="button" data-a="${id}" ${off?'disabled':''}>${ico(i)}<span><b>${t}</b><small>${s}</small></span></button>`
   return pop(anchor,'<div class="derive">'+line('newLook','layers','换服装',sheet?'脸不变，换一身衣服，另出一张四宫格':'先生成四宫格，才能换服装',!sheet)+line('newState','person','换表情、状态','脸不变，换表情或状态，另出一张头肩图')+'</div>')
  }
  case 'slotSet':return v.startsWith('造型:')?run('newLookOf:'+v.slice(3)):openGen(v)
  case 'toSheet':{
   const own=a.items.find(m=>m.id===v),look=lookOf(a,own)
   if(isState(look)&&lookFace(a,look)?.id===v){if(viewer||$('#overlay').children.length)close();return stateSheet(look)}
   leadFace(a,v);if(portraitFinal(a)?.id!==v)return toast('先把这张正面肖像定稿，才能生成四宫格')
   if(busy(lastWork(p,a.id)))return toast('这个人物还有一张正在做，做好就能点')
   if(viewer||$('#overlay').children.length)close()
   return showShapeDialog('人物四宫格',{portrait:portraitFinal(a)}) // 每次都先确认身高、比例和服装参考
  }
  case 'slotCodex':{ // 谷歌没有空位、一张都没画：撤回排队，原样交给 Codex
   const x=a,pr=p,j=pr.work.find(j=>j.id===v);if(!noRoom(j))return toast('谷歌那边已经开始画了，稍等就好')
   await pauseJob(v);if(busy(j)||j.state==='unknown')return toast('谷歌那边刚好开始画了，稍等就好')
   delete x.auto;delete x.autoWhy;j.dismissed=true;if(p!==pr||a!==x)return
   return submitImageRequest(pr,x,{...structuredClone(j.request),id:uid(),date:Date.now(),prefer:tidyDraw({way:'codex'})},false)
  }
  case 'layoutOpt':if($('#genPanel')){await old(action,anchor);return openGen(a.layout)}break
  case 'slotRetry':{
   const j=p.work.find(j=>j.asset===a.id&&aimOf(a,j)===v)
   if(broken(j)&&(j.request?.adjustment||j.request?.look))return submitImageRequest(p,a,{...structuredClone(j.request),id:uid(),date:Date.now()},false) // 改图没成功，就照原话再改一次
   if(broken(j)&&['prompt','profile','wardrobe'].includes(j.kind))return old('retryJob:'+j.id,anchor)
   retrying=true;try{return await run('slotGo:'+v)}finally{retrying=false} // 上次是在上一版上加要求的，重试也接着加
  }
  case 'slotHide':for(const j of p.work)if(j.asset===a.id&&broken(j)&&aimOf(a,j)===v)j.dismissed=true;delete a.autoWhy;save();return stage()
  case 'keepOld':delete a.fresh;returnedId=null;save();return keepPosition()
  case 'final':{ // 高清肖像还是同一张脸：四宫格已经有了就只换肖像，不重画
   const own=a?.items.find(o=>o.id===v),look=own&&!own.archived&&lookOf(a,own),had=own&&!own.archived&&!isDone(a,own)&&!swapping?rivals(a,own):[]
   const sharper=!look&&own?.hd&&own.output==='正面肖像'&&portraitFinal(a)?.id===own.from
   if(had.length&&!sharper){ // 已经有定稿：这张是多加的一张，原来的都留着
    if(own.kind==='参考')Object.assign(own,{kind:'候选',output:a.type===0?'正面肖像':a.layout==='仅文字'?'':a.layout,enabled:false,short:false})
    const h=look||a;h.more=[...(h.more||[]).filter(id=>id!==v),v];if(a.fresh===v)delete a.fresh;returnedId=null;wantHd(a,own);a.edited=true;hidePop();close();save();parent.zimuShell?.refresh?.()
    toast('又定稿了一张，现在有 '+(had.length+1)+' 张'+(a.type===1?'。下一步去调色':'，视频会一起用')+'。不要的点「删除定稿」');return showFinal(v)
   }
   if(look){ // 造型各定各的，平时那张四宫格不受影响
    if(isState(look)){ // 状态的头肩图和四宫格各定各的；视频优先用四宫格。换了另一张脸，旧脸的四宫格就不再算数
     const face=lookFace(a,look),sheet=a.items.find(o=>o.id===look.final&&!o.archived&&o.output==='人物四宫格')
     if(own.output==='正面肖像'){look.face=v;if(!sheet||jobOf(a,sheet)?.request?.extensionFrom!==v)look.final=v}
     else{if(face)look.face=face.id;look.final=v}
    }else look.final=v
    if(a.fresh===v)delete a.fresh;returnedId=null;wantHd(a,own);a.edited=true;hidePop();close();save();parent.zimuShell?.refresh?.()
    toast('「'+look.name+'」已定稿'+(look.links?.length?'，镜'+look.links.join('、镜')+'会自动用它':'。点标题右边的「关联镜头」，选它用在哪几镜'));return showFinal(v)
   }
   if(own?.kind==='参考'&&!own.archived&&a.type<3&&a.final!==v)Object.assign(own,{kind:'候选',output:a.type===0?'正面肖像':a.layout==='仅文字'?'':a.layout,enabled:false,short:false}) // 直接把参考图定稿：它就是成图了，四宫格也认它
   const m=a?.items.find(o=>o.id===v),sheet=a&&approved(a),face=sheet&&jobOf(a,sheet)?.request?.extensionFrom
   if(m&&!m.archived&&a.type===0&&m.output==='正面肖像'&&sheet?.output==='人物四宫格'&&!portraitFinal(a)&&face&&[m.id,m.from].includes(face)){ // 删了又选回同一张脸：四宫格就是照它做的，定稿不动
    a.portraitFinal=v;if(a.fresh===v)delete a.fresh;wantHd(a,m);hidePop();if(viewer)close();save();parent.zimuShell?.refresh?.();toast('正面肖像已定稿，四宫格不变');return showFinal()
   }
   if(!m?.hd||m.output!=='正面肖像'||a.type!==0||a.final===v||portraitFinal(a)?.id!==m.from||!madeOf(a,'人物四宫格').length)break
   if(a.final===m.from)a.final=v
   a.portraitFinal=v;if(a.fresh===v)delete a.fresh;hidePop();save();toast('已换成高清肖像，四宫格不变');return showFinal()
  }
  case 'propSingle':{
   const m=a?.items.find(o=>o.id===v)
   if(a?.type!==2||!m||m.output!=='道具四视图'||isDone(a,m))return
   m.output='单体特写';a.layout=m.output;save();render();return toast('已标为单体特写，原图不变')
  }
  case 'swapFinal':{ // 换掉原来定稿的那张：改图就换它改自的那张，其他换第一张
   const m=a?.items.find(o=>o.id===v),had=rivals(a,m);if(!had.length)return run('final:'+v)
   const h=lookOf(a,m)||a,src=[jobOf(a,m)?.request?.adjustment?.source,m.from],out=had.find(o=>src.includes(o.id))||had.find(o=>!h.more?.includes(o.id))||had[0]
   if(h.more?.includes(out.id)){h.more=h.more.map(id=>id===out.id?v:id);if(a.fresh===v)delete a.fresh;returnedId=null;wantHd(a,m);a.edited=true;hidePop();close();save();parent.zimuShell?.refresh?.();toast('已替换，原来那张还在「成图」里');return showFinal(v)}
   swapping=true;try{return await run('final:'+v)}finally{swapping=false}
  }
  case 'hdBack':{const m=a.items.find(m=>m.id===v);hidePop();if(m?.raw){m.file=m.raw;delete m.raw;delete m.up;delete m.hd;m.asIs=true;save();keepPosition();toast('已换回超分前的原图');parent.zimuShell?.refresh?.()}return}
  case 'dropFinal':{ // 只撤掉定稿，图片都还在
   const m=a?.items.find(o=>o.id===v);if(!m)return
   const x=a,top=$('.castScroll')?.scrollTop||0,sheet=x.final&&x.final!==v,look=lookOf(x,m);delete x.auto
   const h=look||x,left=rivals(x,m).length
   if(h.more?.includes(v)){h.more=h.more.filter(id=>id!==v);settleFinals(x);hidePop();close();save();parent.zimuShell?.refresh?.();toast('已删除这张的定稿，还有 '+left+' 张定稿');return keepPosition()}
   if(look&&[look.final,look.face].includes(v)){
    const face=lookFace(x,look)
    if(look.face===v)delete look.face
    if(look.final===v){if(face&&face.id!==v)look.final=face.id;else delete look.final} // 删的是四宫格，就退回用头肩图
    settleFinals(x)
    hidePop();close();save();parent.zimuShell?.refresh?.();toast('已删除「'+look.name+'」的定稿，图片还在');return keepPosition()}
   if(left&&x.type<3){ // 还有别的定稿：由下一张顶上
    if(portraitFinal(x)?.id===v){x.portraitFinal='';if(x.final===v)x.final=''}else x.final=''
    settleFinals(x);if(x.extensionFrom===v&&portraitFinal(x)){x.extensionFrom=portraitFinal(x).id;if(x.sheetRefs)x.sheetRefs=[x.extensionFrom]}
    hidePop();close();save();render();parent.zimuShell?.refresh?.();toast('已删除这张的定稿，还有 '+left+' 张定稿');return keepPosition()
   }
   if(x.final===v)await old('unfinal',anchor)
   else if(portraitFinal(x)?.id===v){delete x.portraitFinal;if(x.extensionFrom){delete x.extensionFrom;delete x.sheetRefs;x.layout='正面肖像'}close();save();render();parent.zimuShell?.refresh?.()}
   else return
   const sc=$('.castScroll');if(sc)sc.scrollTop=top
   return toast(sheet?'已删除正面肖像的定稿，四宫格的定稿不受影响':x.type===3?'已删除定稿，声音还在，可以重新选':'已删除定稿，图片还在，可以重新选')
  }
  case 'enlarge':return enlargePic(a.items.find(m=>m.id===v.slice(2)),+v[0])
  case 'toneSwap':if(bare.has(v))bare.delete(v);else bare.add(v);hidePop();tree();if(viewer){drawViewer();return}return keepPosition()
  case 'toneInfo':return showTone(a.items.find(m=>m.id===v))
  case 'toneRef':anchor?.classList.toggle('big');return
  case 'seePrompt':return showPrompt(a.items.find(m=>m.id===v))
  }
  return old(action,anchor)
 }
}

// ---- 底部的「下一步」：每个阶段只有一个黑色按钮。下一步在图上（定稿、生成四宫格）时，这里只放次要的 ----
// 现在选的这几张参考，是不是已经照着画过
const drawnWith=(x,key)=>p.work.some(j=>{
 if(j.asset!==x.id||j.kind!=='generate'||j.state!=='done'||j.request?.key!==key||j.request.adjustment)return false
 const was=(j.request.refs||[]).filter(r=>!r.template&&!r.generated).map(r=>r.id).sort().join(),now=chosenRefs(x).map(m=>m.id).sort().join()
 return was===now
})
const chosenRefs=x=>inOrder(x).filter(m=>m.kind==='参考'&&inUse(x,m))
function nextStep(x){
 if(!x||x.type>2||x.layout==='仅文字'||untouched(x)||x.auto&&!(x.auto==='wait'&&lastWork(p,x.id)?.kind==='generate'&&lastWork(p,x.id).state==='done')||busy(lastWork(p,x.id))||!['全部','参考','候选','已定稿'].includes(filter))return ''
 const bar=(tip,...b)=>'<div class="nextBar"><span>'+tip+'</span><div class="line">'+b.filter(Boolean).join('')+'</div></div>'
 const refs=chosenRefs(x),any=faceRefs(x).length,key=x.type?x.layout:'正面肖像',n=refs.length,made=madeOf(x,key).length,used=n&&drawnWith(x,key)
 const set=made?'':btn('slotSet:'+key,'加要求生成','soft','先写要求、定画幅，再生成') // 有图以后，重新生成那两个按钮在顶上，这里不再放
 const plain=btn('slotGo:'+key,'不用参考，直接生成','soft')
 if(x.type===0){
  if(x.profileDraft||x.wardrobeDraft)return bar('人物设定写好了，先看一眼',btn(x.profileDraft?'design:profile':'design:wardrobe',ico('doc')+'查看人物设定','solid'))
  if(portraitFinal(x)&&!(filter==='参考'&&n&&!used))return ''
  if(!needsFace(x)||approved(x)&&!portraitFinal(x)&&!(n&&!used))return ''
  if(!x.profile&&!made)return bar('先写好人物设定，再捏脸才准',n?btn('faceLab',ico('person')+'捏脸','soft'):'',btn('firstProfile',ico('spark')+'生成人物设定','solid'))
  if(n)return used?bar('满意就在图上点「定稿」；不满意，再调一调',btn('faceLab',ico('person')+'重新捏脸','soft','改一改每张脸用哪里、像多少')):bar('已选 '+n+' 张参考图',btn('faceLab',ico('person')+'捏脸','solid','选每张脸借用哪里'))
  if(made)return ''
  return any?bar('点图下面的「用作参考」，选一张或几张',plain):''
 }
 const what=x.type===1?'场景':'道具'
 if(filter==='已定稿')return ''
 if(n&&!used)return n>1?bar('已选 '+n+' 张参考图',btn('faceLab',ico('layers')+'融合','solid','选每张图参考哪一项，合成一张新的')):bar('已选 1 张参考图。再选一张，就能融合',set,btn('slotGo:'+key,ico('spark')+'生成图片','solid'))
 if(approved(x))return ''
 if(made)return n>1?bar('满意就在图上点「定稿」；不满意，再调一调',btn('faceLab',ico('layers')+'重新融合','soft','改一改每张图参考哪一项')):''
 return any?bar('点图下面的「用作参考」，选一张照着画，选几张就能融合',plain):''
}

// ---- 改了设定，之前找的图就不对了：找图变成主按钮 ----
const findSig=x=>JSON.stringify([Object.entries(x.fields||{}).filter(([k])=>!['身高','头身比'].includes(k)),x.description||''])
const staleFind=x=>!!x.findSig&&x.findSig!==findSig(x)&&faceRefs(x).length>0
const findFirst=x=>staleFind(x)&&!portraitFinal(x)&&!approved(x) // 已经定稿的，黑色按钮留给图上的下一步
const canFind=x=>!!x&&x.layout!=='仅文字'&&(x.type===1||x.type===2||x.type===0&&needsFace(x))
const findButton=(x,size='')=>staleFind(x)?btn('findPics',ico('search')+'按新条件找图',(findFirst(x)?'solid ':'soft ')+size,'你改了设定，按现在的重新找一批'):btn('findPics',ico('search')+findName(x),'soft '+size)
const railFind=x=>canFind(x)&&staleFind(x)&&!busy(findJob(x))?findButton(x):'' // 平时找图在图片区；只有改了设定，才在设定旁边提醒
function syncFind(){
 const el=$('#railFind'),html=railFind(a);if(el&&el.innerHTML!==html)el.innerHTML=html
 const old=$('.pickGroup [data-a="findPics"]');if(old&&(old.classList.contains('solid')!==findFirst(a)||staleFind(a)!==old.innerText.includes('新条件')))old.outerHTML=findButton(a,'tiny')
}

// ---- 没有人物设定，先写设定再找图 ----
function askProfile(then){
 if(a?.personDesign?.saved?.trim())return false
 if(!a||a.type!==0||a.profile||a.layout==='仅文字')return false
 if(a.profileDraft){adoptAll(a,true);save();return false}
 if(busy(lastWork(p,a.id)))return toast('这个人物还有一项正在做，做好再点'),true
 const known=a.description||scriptOf(p)||Object.values(a.fields).some(Boolean)
 modal('生成人物设定 · '+a.name,'<div class="designAsk"><p>找参考图、画图都照人物设定来。先让 AI 按剧本写好年龄、长相、气质和穿搭，找到的脸才对得上。</p>'+(known?'':'<label for="whoNote">这个人是谁？一句话就行</label><textarea id="whoNote" rows="2" placeholder="例如，三十岁左右的女店长，短发，爽快，常穿围裙"></textarea>')+'<p class="sub">约 1 分钟，用一次文字额度。在后台写，写好自动放进去，不会弹窗。'+({find:'到时再点一次「网上找图」。',eagle:'到时再点一次「从 Eagle 选图」。'}[then]||'')+'</p></div>',
  btn('skipProfile:'+then,'先不写，直接找','soft')+btn('profileFor',ico('spark')+'生成人物设定','solid'))
 $('#whoNote')?.focus();return true
}
function writeProfile(){
 const who=$('#whoNote');if(who&&!who.value.trim()){who.focus();return toast('先写一句这个人是谁')}
 if(who)a.description=who.value.trim()
 const j=enqueue(p,a);Object.assign(j,{kind:'profile',name:a.name+' · 人物设定',whole:true,note:''})
 close();refreshFlow(p,true,a);pump();toast('在后台写人物设定，写好自动放进去')
}
{
 const old=run
 run=async function(action,anchor){
  const k=action.split(':')[0],v=action.slice(k.length+1)
  if(!ready)return
  if(k==='firstProfile')return a?.description||scriptOf(p)||Object.values(a?.fields||{}).some(Boolean)?!a.profileDraft&&!busy(lastWork(p,a.id))?writeProfile():askProfile(''):askProfile('')
  if(k==='profileFor')return writeProfile()
  if(k==='skipProfile'){close();return v==='eagle'?eagleRefs():searchDialog()}
  return old(action,anchor)
 }
}
