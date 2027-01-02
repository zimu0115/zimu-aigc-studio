'use strict'
// 省事模式：一键做完一个资产（人设→肖像→四宫格），网上找脸、按部位捏脸。
// 每一步都走原来的任务中心，所以断网、重启、排队、不重复扣额度的规则完全一样。
// 参考图能借哪几项：人物是脸上的部位，场景和道具是各自的几个方面。窗口长得一样
const PARTS=[['脸型','眉眼','鼻子','嘴巴','发型','气质'],['空间布局','光线','建筑','色调','陈设','天气'],['形状','材质','细节','配色','使用状态']]
const partsOf=()=>PARTS[a.type],whole=()=>a.type?'整体参考':'整张脸'
const say=t=>toast(t)
const jobOf=(x,m)=>p.work.find(j=>j.id===m.job)
const portraitsOf=x=>x.items.filter(m=>!m.archived&&m.kind==='候选'&&!m.look&&m.output==='正面肖像')
// 四宫格要对得上现在这张定稿肖像；自己导入的四宫格也算数。
const sheetsOf=(x,face)=>x.items.filter(m=>!m.archived&&!m.look&&m.kind==='候选'&&m.output==='人物四宫格'&&(!m.job||!jobOf(x,m)?.request?.extensionFrom||jobOf(x,m).request.extensionFrom===face?.id))
const listed=x=>x.type<3&&!x.styleParent&&x.layout!=='仅文字'
function stepOf(x){
 const news=!x.redo&&x.fresh&&x.items.find(m=>m.id===x.fresh&&!m.archived) // 刚重画的那张，等你决定要不要换上
 if(news&&!isDone(x,news))return {pick:news,n:news.output==='正面肖像'?1:2,text:news.output==='正面肖像'?'新的正面肖像好了。满意就点「定稿」，想换掉原来的就点「替换」；不要就点「不换」':'新的一张好了。点「定稿」就多一张，想换掉原来的就点「替换」；不要就点「不换」'}
 if(x.type!==0){
  if(final(x)&&!x.redo)return {done:true}
  const m=x.items.findLast(m=>!m.archived&&m.kind==='候选')
  return x.redo||!m?{act:'image',text:'正在生成图片'}:{pick:m,text:'看看这张，满意就在图上点「定稿」'}
 }
 if(!x.redo&&approved(x)&&approved(x).output!=='正面肖像')return {done:true,n:3}
 if(x.profileDraft||x.wardrobeDraft)return {act:'adopt',n:0}
 if(!x.profile&&!portraitsOf(x).length)return {act:'profile',n:0,text:'正在写人物设定'}
 const face=portraitFinal(x),faces=portraitsOf(x)
 if(x.redo==='face'||!faces.length)return {act:'face',n:1,text:'正在生成正面肖像'}
 if(!face)return {pick:faces.at(-1),n:1,text:'选一张满意的正面肖像，点「定稿」，再点「生成四宫格」'}
 const sheet=sheetsOf(x,face).at(-1)
 if(x.redo==='sheet'||!sheet)return {act:'sheet',n:2,text:'正在生成四宫格'}
 if(approved(x)?.output!=='人物四宫格')return {pick:sheet,n:2,text:'看看四格的脸和衣服，满意就在图上点「定稿」'}
 return {done:true,n:3}
}
const imagesLeft=x=>{const s=stepOf(x);return s.done||s.pick&&s.n!==1?0:x.type!==0?1:s.n===2||s.pick?1:2}
// 人物、场景、道具一定稿，后台自动放大到 2 倍，不耽误别的操作：出图只有约 1K。换的是同一张图的文件，原图记在 raw 里。
const wantHd=(x,m)=>{if(x.type<3&&m?.kind==='候选'&&!m.hd&&!m.raw&&!m.asIs)m.wantHd=1}
function finalize(x,m){
 if(portraitFinal(x))x.portraitFinal=portraitFinal(x).id
 if(m.output==='正面肖像')x.portraitFinal=m.id
 x.final=m.id;x.edited=true;delete x.fresh;wantHd(x,m)
}
function adoptAll(x,keep){ // keep：你自己填过的留着，只补空的
 for(const part of ['profile','wardrobe']){
  if(!x[part+'Draft'])continue
  const d=designValues(x,part)
  for(const [id,key] of Object.entries(designFields[part]))if(!x.locked.includes(key)&&d[id]&&!(keep&&x.edited&&x.fields[key]))x.fields[key]=d[id]
  x[part]=d;delete x[part+'Draft'];if(part==='wardrobe')delete x.autoWardrobe
 }
 if(!keep)x.edited=true;delete x.handoff
}
// 身高和头身比小白不用管：设定里写了就用，没写按年龄和性别给常见值。
function isWoman(x){
 const said=[x.fields.性别,x.fields.体态,x.profile?.body].join(' ').match(/男性|女性/)?.[0];if(said)return said==='女性' // 人设写明了就照人设，小传里的“女儿”“父亲”不算
 const own=[x.name,x.description,x.profile?.body,x.profile?.face,x.profile?.bio].join(' '),count=r=>(own.match(r)||[]).length
 const f=count(/女性|女人|女孩|女生|女士|女主|母亲|妈妈|奶奶|姥姥|姐姐|妹妹|婆婆|阿姨|姑娘/g),m=count(/男性|男人|男孩|男生|先生|男主|父亲|爸爸|爷爷|姥爷|哥哥|弟弟|叔叔|大叔|胡茬|喉结/g)
 return f!==m?f>m:count(/她/g)>count(/他/g) // 剧情里常会提到别人，先看明确的称呼，再看谁说得多
}
function autoShape(x){
 const text=[x.name,x.description,x.fields.体态,x.profile?.body,x.profile?.bio].join(' ')
 let h=profileHeight(x.fields.身高)||+(text.match(/身高[^\d，。；]{0,4}(\d{2,3})\s*(?:厘米|公分|cm)/i)?.[1]||text.match(/(1[3-9]\d)\s*(?:厘米|公分|cm)/i)?.[1]||0)
 if(!h&&x.group){const y=p.assets.find(y=>y!==x&&y.type===0&&y.group===x.group&&profileHeight(y.fields.身高)&&figureGroup(y,0)==='adult'&&figureGroup(x,0)==='adult');if(y)h=profileHeight(y.fields.身高)} // 同一个人的不同年纪
 if(!h){
  const age=[x.fields.年龄,x.name,x.description].map(yearsIn).find(n=>n>=0)??30
  h=age<4?95:age<7?115:age<10?132:age<13?148:age<16?162:isWoman(x)?165:175
 }
 const group=x.figureGroupOverride||figureGroup(x,h),saved=parseFloat(x.fields.头身比)
 return {height:h+'厘米',ratio:(saved>0&&saved<=8?saved:suggestedHeads(group,h))+'头身',figureGroup:group}
}
// 同一个人的不同年纪、不同造型：后做的那个，照着先定稿的那张脸画。
const personOf=x=>(x.group||x.name).replace(/[（(].*?[)）]/g,'').split(/[·\s]/)[0].trim()
const kinOf=x=>x.type===0?p.assets.filter(y=>y!==x&&y.type===0&&!y.sample&&personOf(y)===personOf(x)):[]
const hasRef=x=>x.items.some(m=>m.kin||m.kind==='参考'&&connected(x,m)&&!m.archived)
function kinFace(x){
 const y=!hasRef(x)&&kinOf(x).find(y=>portraitFinal(y)||final(y)?.output==='人物四宫格'),face=y&&(portraitFinal(y)||final(y))
 return face&&{id:uid(),name:y.name+'的定稿脸（同一个人，保持同一张脸，只按年龄调整）',file:face.file,kind:'参考',roles:['五官','脸型'],enabled:true,short:true,date:Date.now(),kin:true}
}
function sameFace(x){const m=kinFace(x);if(m){x.items.push(m);x.mode='自动匹配'}}
// 同一个地方的不同时间、天气：「便利店（雨夜）」「便利店（清晨）」，后做的照着先定稿的格局画，换场不会像换了一家店。
const placeKin=x=>x.type===1&&/[（(]/.test(x.name)?p.assets.filter(y=>y!==x&&y.type===1&&!y.sample&&/[（(]/.test(y.name)&&personOf(y)===personOf(x)):[]
// 一里一外：「小面馆」和「老街面馆门口」是同一家店。只有一处对得上时才认，免得把两家店混成一家。
const shopName=n=>n.replace(/[（(].*$/,'').match(/[\u4e00-\u9fff](?:馆|店|铺|院|室|房|堂|厅|吧|楼|站|厂|屋)/g)?.at(-1),outdoors=n=>/门口|门前|门外|外面|外景|外墙|外观/.test(n)
function shopKin(x){
 const shop=x.type===1&&shopName(x.name);if(!shop)return []
 const all=p.assets.filter(y=>y.type===1&&!y.sample&&shopName(y.name)===shop),side=o=>all.filter(y=>outdoors(y.name)===o),one=l=>new Set(l.map(personOf)).size===1
 return one(side(true))&&one(side(false))?side(!outdoors(x.name)):[]
}
function kinPlace(x){
 if(hasRef(x))return
 const y=placeKin(x).find(y=>final(y)),z=!y&&shopKin(x).find(y=>final(y)),from=y||z;if(!from)return
 const name=y?y.name+'的定稿图（同一个地方，格局、门窗、家具和招牌保持一致，只改时间和天气）':z.name+'的定稿图（同一家店，这次画'+(outdoors(x.name)?'店外面，隔着玻璃能看到里面':'店里面')+'。门窗样式、门上的牌子、墙面材料和灯光颜色照着它，机位换到'+(outdoors(x.name)?'外面':'里面')+'）'
 return {id:uid(),name,file:final(from).file,kind:'参考',roles:y?['整体参考']:['建筑','光线'],enabled:true,short:true,date:Date.now(),kin:true}
}
function samePlace(x){const m=kinPlace(x);if(m){x.items.push(m);x.sceneRoute='reference';x.mode='自动匹配'}}
function sendAuto(x,act){
 if(act==='adopt'){adoptAll(x);return true}
 const before=lastWork(p,x.id)?.id
 if(act==='profile'){
  const j=enqueue(p,x);Object.assign(j,{kind:'profile',name:x.name+' · 人物设定',whole:true,note:''});pump()
 }else{
  let t
  if(act==='sheet'){
   const face=portraitFinal(x),old=x.sheetOutfit?.portrait===face.id?x.sheetOutfit:null
   Object.assign(x,{layout:'人物四宫格',extensionFrom:face.id,sheetRefs:[face.id],manualPreset:true,sheetOutfit:old||{portrait:face.id,note:'',images:[]}})
   t=collectRequest({...x,notes:''},autoShape(x));t.shapePreference=x.shapePreference||'';t.fromExpansionMenu=true
  }else{
   if(act==='face'){x.layout='正面肖像';delete x.extensionFrom;delete x.sheetRefs;sameFace(x)}
   if(x.type===1)samePlace(x)
   t=addOn(x,collectRequest(x),x.buildOn)
  }
  submitImageRequest(p,x,t,false,true).catch(e=>say(e.message||String(e)))
 }
 const j=lastWork(p,x.id);if(j?.id===before)return false
 x.autoJob=j.id;delete x.redo;return true
}
function halt(x,why){const kept=x.again&&x.final;delete x.auto;delete x.redo;delete x.again;x.autoWhy=kept?'没有重新生成成功，原来那张还在用。'+why:why;x.autoTries=0}
// 剧本一来就自动整理资产清单。整理完只说一声，不弹窗；要一次做完，自己点「全部自动生成」。
function planNow(){
 if(!scriptOf(p))return
 p.askAll=true;startPlan(p);say('正在从剧本里找人物、场景和道具，约 1 分钟')
}
function autoTick(){
 if(!ready||!p.assets)return
 if(p.askAll){
  const j=p.work.find(j=>j.kind==='inventory')
  if(j?.state==='done'){delete p.planTries;delete p.askAll;save();say(p.assets.some(x=>x.toWrite)?'资产清单整理好了，正在接着写主要人物的设定':'资产清单整理好了，在左边选一项开始')}
  else if(!busy(j)&&(p.planTries=(p.planTries||0)+1)<4&&!/没有登录|重新登录|额度用完/.test(j?.detail||'')&&!j?.pauseRequested)startPlan(p)
  else if(!busy(j)){delete p.askAll;delete p.planTries;say('资产清单没有整理完，点左下角「资产清单」，再点「整理资产清单」。')}
 }
 let changed=false
 for(const x of p.assets){
  if(!x.auto||x.autoAt>Date.now())continue
  const j=lastWork(p,x.id);if(busy(j)||pausingJobs.has(j?.id))continue
  // ZIMU-PERSON-resume start
  // 旧版可能在等待下一轮时退出，恢复时也要认回这次失败。
  if(!x.autoJob&&x.autoAt&&(x.autoTries||x.autoMiss)&&['generate','prompt'].includes(j?.kind)&&['failed','resolved','paused'].includes(j.state))x.autoJob=j.id
  // ZIMU-PERSON-resume end
  if(j&&j.id===x.autoJob&&j.state!=='done'){
   changed=true
   if(j.pauseRequested){halt(x,'已暂停。点一下就接着做。');continue}
   if(j.state==='unknown'){
    // 只找成果，绝不重发。后台刚重启、断网时多等一会儿。
    if(x.autoLook?.id!==j.id)x.autoLook={id:j.id,n:0}
    if(x.autoLook.n<14){x.autoLook.n++;x.autoAt=Date.now()+Math.min(60000,4000*x.autoLook.n);fetchImage(j.id);continue}
    halt(x,'这张可能已经画好但没收回来，稍后会自动再找。也可以点「重试」。');continue
   }
   const why=String(j.detail||'这一步没有完成。')
   if(/没有登录|重新登录|额度用完|积分不够/.test(why)){for(const y of p.assets)if(y.auto)halt(y,why);say(why);break}
   // ZIMU-PERSON-stop start
   // 一次确认只做一次。状态不明的图由上面单独取回，明确失败则等用户决定。
   if(j.kind==='generate'||j.kind==='prompt'||why.includes('Google账号需要验证')){
    halt(x,why);delete x.autoAt;delete x.autoLook;delete x.autoMiss;delete x.autoJob;continue
   }
   // ZIMU-PERSON-stop end
   // 刷新或重启打断、确定没发出去的，不算失败，直接再来。
   if(/没有真正发出|还没发出就中断|在提交前中断/.test(why)&&(x.autoMiss=(x.autoMiss||0)+1)<9)x.autoTries=x.autoTries||0
   else x.autoTries=(x.autoTries||0)+1
   delete x.autoJob
   if(x.autoTries>2||/安全规则|LibTV 没有做成/.test(why)){halt(x,why);continue}
   x.autoAt=Date.now()+4000*(x.autoTries||1);continue
  }
  if(j?.id===x.autoJob&&j?.state==='done'){x.autoTries=0;delete x.autoMiss;delete x.buildOn;if(x.again){if(x.final)x.fresh=j.result;delete x.again}}
  const s=stepOf(x)
  if(s.done){delete x.auto;changed=true;if(x.type===0)say(x.name+' 已定稿，视频会直接用');continue}
  if(s.pick){changed=true;if(x.auto==='all'){finalize(x,s.pick);parent.zimuShell?.refresh?.()}else delete x.auto;continue}
  delete x.autoWhy;changed=true
  if((s.act==='face'||s.act==='profile')&&kinOf(x).some(y=>y.auto&&p.assets.indexOf(y)<p.assets.indexOf(x)&&(s.act==='face'?!portraitFinal(y):!y.profile)))continue // 等同一个人的第一张脸先定下来
  if([...placeKin(x),...shopKin(x)].some(y=>y.auto&&!final(y)&&p.assets.indexOf(y)<p.assets.indexOf(x)))continue // 等同一个地方的第一张先定下来
  if(!sendAuto(x,s.act))halt(x,'没能自动开始，请点「重试」。')
 }
 if(changed){save();render()}else easyBar()
}
setInterval(()=>{const s=a&&$('.labFind .easySpin+span'),j=s&&findJob(a),t=j&&busy(j)&&findText(j);if(t&&s.textContent!==t)s.textContent=t},700)
setInterval(()=>{try{autoTick()}catch(e){console.error(e)}},1500)
// 点了生成先确认：默认都填好，点「开始生成」才真的开始。不出图的步骤不打扰。
async function askStart(x,mode='wait',redo,lab){
 const pr=p,s=redo?{act:redo}:stepOf(x);if(!s.act)return start(x,mode,redo)
 const sheet=s.act==='sheet',key=x.type?x.layout:sheet?'人物四宫格':'正面肖像',face=portraitFinal(x),kin=x.type===1?kinPlace(x):x.type===0&&!sheet?kinFace(x):null
 const refs=sheet?[face,figureTemplate(autoShape(x).figureGroup,parseFloat(autoShape(x).ratio)),...(x.sheetOutfit?.portrait===face.id?x.sheetOutfit.images:[])]:[...taskMedia({...x,layout:key,extensionFrom:undefined}),...kin?[kin]:[]]
 const now=frameOf(x,key)||usualFrame(key)
 const c=await confirmDraw({name:x.name,kind:presetName(key,x.type),refs,wish:sheet?x.sheetOutfit?.note:x.notes?.trim(),before:s.act==='profile'?'会先写好人物设定，再画这一张':'',frame:sheet?'':now,usual:usualFrame(key),fixed:now,from:drawAgain(x,key),
  lead:drawSay[sheet?'sheet':lab?(x.type?'mix':'face'):x.buildOn?'addOn':redo&&madeOf(x,key).length?'again':kin?(x.type?'samePlace':'samePerson'):refs.length?'firstRef':'first']})
 if(!c||p!==pr||!pr.assets.includes(x))return false
 if(busy(lastWork(pr,x.id)))return toast('这一项还有一张正在做，做好就能点')
 useDraw(x,c);if(!sheet)setFrame(x,key,c.frame)
 start(x,mode,redo);return true
}
function start(x,mode='wait',redo){
 if(!p.assets.includes(x))return
 if(x.type===0&&!['正面肖像','人物四宫格'].includes(x.layout))x.layout='正面肖像'
 if(redo){x.redo=redo;x.again=true;delete x.fresh;delete x.autoJob} // 旧任务已经了结，别当成刚画好的
 {const j=lastWork(p,x.id);if(j&&['paused','failed','resolved'].includes(j.state))delete x.autoJob} // 暂停或没成功的旧任务不能再拦住这一次
 x.auto=mode;delete x.autoWhy;delete x.autoAt;delete x.autoLook;x.autoTries=0;autoTick()
}

// ---- 顶部引导条：现在到哪一步、下一步点什么 ----
const bar=document.createElement('div');bar.id='easy';$('#assetProgress').after(bar)
function easyButtons(){
 if(!ready||!a||a.type>2)return ''
 const left=p.assets.filter(x=>listed(x)&&!stepOf(x).done),running=p.assets.filter(x=>x.auto).length
 return (running>1?btn('easyStop','停止自动生成（还有 '+running+' 项）','soft tiny'):left.length>1?btn('easyAll',ico('layers')+'全部自动生成','soft tiny'):'')
}
function easyBar(){
 if(!ready)return
 // 每张图自己会说做到哪了，这里不再重复流程；只有整理资产清单时才出现一行进度。
 const slots=!!a&&a.type<3&&a.layout!=='仅文字'
 bar.hidden=!!a||!busy(p.work?.find(j=>j.kind==='inventory'))
 if(!bar.hidden&&!bar.innerHTML)bar.innerHTML='<span class="easyText"><b class="easySpin"></b>正在从剧本里找人物、场景和道具，约 1 分钟</span>'
 $('#assetProgress').classList.toggle('inSlots',slots||!bar.hidden)
 heading()
}
// 还没有图：先有设定，再分两条路——直接生成，或照着图画。
{const old=emptyPictureDesk;emptyPictureDesk=function(job,pending,search){
 if(!a||a.type>2||a.layout==='仅文字'||filter!=='全部')return old(job,pending,search)
 if(pending)return empty(symbols[a.type],'正在网上找图',findText(job),btn('queue','查看进度','soft')+pauseJobButton(job,'soft'))
 if(a.profileDraft||a.wardrobeDraft)return empty(symbols[0],'人物设定写好了','先看一眼，哪里不对可以直接改。满意就点「采用人物设定」，再生成图片。',btn(a.profileDraft?'design:profile':'design:wardrobe',ico('doc')+'查看人物设定','solid'))
 if(a.type===0&&!a.profile){
  const n=p.assets.filter(needWrite).length
  return empty(symbols[0],'还没有人物设定','AI 按剧本写好年龄、长相、性格和穿搭，约 1 分钟。后面画图、找参考都照它来。',btn('firstProfile',ico('spark')+'生成人物设定','solid')+(n>1?btn('writeAll',n+' 个人物一起写','soft'):'')).replace('class="empty vacant','class="empty vacant bigActs')
 }
 const face=a.type===0,what=face?'正面肖像':a.type===1?'场景图':'道具图'
 const way=(title,text,acts)=>'<section><h3>'+title+'</h3><p>'+text+'</p><div>'+acts+'</div></section>'
 return `<div class="empty vacant twoWays"><span class="vArt">${artIcon(symbols[a.type])}</span><b>${face?'人物设定写好了':'还没有'+what}</b><p>${face?'右上角「人物设定」可以看和改。':'右边的设定可以直接改。'}下面选一种开始，画之前都会请你确认。</p><div class="ways">
 ${way('直接生成',face?'照人物设定画一张 3∶4 正面肖像。':'照剧本和设定画一张。',btn('easyOne',ico('spark')+'生成图片','solid'))}
 ${way('照着图画',face?'先找参考图，选一张或几张，再捏脸。':'先找参考图。选一张照着画，选两张以上就能融合。',btn('findPics',ico('search')+'网上找图','soft')+eagleButton()+btn('add',ico('import')+'导入图片','soft'))}
 </div>${findNote()}</div>`
}}
{const draw=stage;stage=function(){draw();easyBar()}}
{const offer=offerWriting;offerWriting=(pr,x,j)=>x.auto||j.request?.adjustment?undefined:offer(pr,x,j)} // 自动做的时候不弹提示词

// ---- 全部自动生成 ----
function allDialog(){
 const rows=p.assets.filter(x=>listed(x)&&!stepOf(x).done)
 modal('全部自动生成','<p class="sub easyLead">点一下选中，再点一下取消。</p><div class="easyPick">'+[0,1,2].map(t=>{
  const list=rows.filter(x=>x.type===t);if(!list.length)return ''
  return '<h3>'+categories[t]+'</h3><div>'+list.map(x=>'<button type="button" class="soft" data-easy="'+x.id+'" aria-pressed="'+(t<2||x.tier==='主要')+'">'+esc(x.name)+'</button>').join('')+'</div>'}).join('')+'</div>'+(rows.length?'<h3 class="easyModel">生图模型</h3><div class="drawPick"></div>':'')+'<p class="easyCost" id="easyCost"></p>',
  btn('easyGo:wait','生成后我自己定稿','soft')+btn('easyGo:all','生成并自动定稿','solid'))
 const c=allDialog.c=drawDefault(),cost=()=>{const on=[...$$('[data-easy][aria-pressed=true]')],n=on.reduce((s,b)=>s+imagesLeft(p.assets.find(x=>x.id===b.dataset.easy)),0);$('#easyCost').textContent=n?'一共 '+n+' 张图，约 '+Math.max(1,Math.ceil(n*.7))+' 分钟。'+(on.some(b=>{const x=p.assets.find(x=>x.id===b.dataset.easy);return x.type===0&&imagesLeft(x)>1})?'选「生成后我自己定稿」的话，四宫格会等你定稿肖像时再确认一次。':'')+'切到别的页面也会继续。':on.length?'选中的都已经有图了，只差定稿。':'还没有选中。次要的道具默认不选，要生成就点一下。'
  const wait=$('[data-a="easyGo:wait"]'),all=$('[data-a="easyGo:all"]'),left=c.way==='jimeng'?priceOf(c)?.credits:null,stop=!n?'':seedStop(c)||(c.price&&left!=null&&left<n*c.price?'这 '+n+' 张最多要 '+n*c.price+' 即梦积分，你还剩 '+Math.floor(left)+'。少选几个，或换一个型号。':'');if(n&&c.price)$('#easyCost').textContent+='最多用 '+n*c.price+' 即梦积分。';if(stop&&stop!=='wait')$('#easyCost').textContent=stop;wait.disabled=all.disabled=!on.length||!!stop;wait.style.display=on.length&&!n?'none':'';all.textContent=on.length&&!n?'自动定稿':'生成并自动定稿'}
 $('.easyPick').onclick=e=>{const b=e.target.closest('[data-easy]');if(b){b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));cost()}}
 if(rows.length)mountDraw($('#overlay .drawPick'),c,cost);else cost()
}

// ---- 捏脸（人物）、融合（场景和道具）：同一个窗口。只在选好参考图之后才打开 ----
let lab=null
const findName=x=>x.items.some(m=>!m.archived&&m.kind==='参考')?'再找一批':'网上找图' // 已经有参考图了，就是再找
const faceRefs=x=>x.items.filter(m=>!m.archived&&m.kind==='参考')
function openLab(){
 if(!a||a.type>2)return
 const mine=chosenRefs(a)
 if(mine.length<(a.type?2:1)){openFiltered('参考');return toast(a.type?'先点图下面的「用作参考」，选两张以上再融合':'先点图下面的「用作参考」，选一张或几张脸')}
 lab={id:a.id,parts:{},ids:mine.map(m=>m.id)}
 for(const m of mine)for(const r of m.roles)if(partsOf().includes(r))lab.parts[r]??=m.id
 shareParts(mine.filter(m=>!Object.values(lab.parts).includes(m.id)),mine.length===1);drawLab()
}
// 选中的几张图，自动各分几项；只选了一张脸就用整张。分好的都能改
function shareParts(list,one){
 const W=whole(),P=partsOf();if(!list.length||lab.parts[W]&&!one)return
 if(one&&!Object.keys(lab.parts).length)return void(lab.parts={[W]:list[0].id})
 delete lab.parts[W]
 const free=P.filter(k=>!lab.parts[k]);if(free.length>=list.length)return free.forEach((k,i)=>lab.parts[k]=list[i%list.length].id)
 list.forEach((m,i)=>lab.parts[P[i%P.length]]=m.id) // 空着的不够分：从头各给一个
}
const LIKES=[['轻','有一点像'],['中','比较像'],['重','很像']]
// 找图的进度和换一组词，就写在参考图下面
const findJob=x=>p.work.find(j=>j.asset===x.id&&j.searchRequested)
const findText=j=>j.progress?.at(-1)?.text||j.detail||'正在按设定想搜索词'
function findNote(){
 const j=findJob(a);if(!j||j.dismissed)return ''
 if(busy(j))return '<p class="labFind"><b class="easySpin"></b><span>'+esc(findText(j))+'</span></p>'
 const words=j.words?.length?j.words.map((w,i)=>btn('labWord:'+i,esc(w),'soft tiny','用这组词再找一批')).join('')+btn('labMore','自己逛逛','dim tiny','打开 Pinterest 窗口，看中的直接拖进来'):''
 if(j.state==='done')return words?'<p class="labFind"><span>换一组词再找</span>'+words+'</p>':''
 return '<p class="labFind bad"><span>没有找成：'+esc(j.detail)+'</span></p>'+(words?'<p class="labFind"><span>换一组词再找</span>'+words+'</p>':'')
}
function drawLab(){
 if(lab?.id!==a.id)return
 const face=a.type===0,list=lab.ids.map(id=>a.items.find(m=>m.id===id&&!m.archived)).filter(Boolean),used=Object.keys(lab.parts).length,top=$('#overlay .modal.lab .scroll')?.scrollTop||0
 if(!list.length)return close()
 const card=m=>'<article class="'+(Object.values(lab.parts).includes(m.id)?'on':'')+'"><img alt="" src="'+source(m,512)+'"><div>'+[whole(),...partsOf()].map(k=>'<button type="button" data-part-of="'+m.id+'" data-face-part="'+k+'" aria-pressed="'+(lab.parts[k]===m.id)+'">'+k+'</button>').join('')+'</div>'+icon('labCut:'+m.id,'grid','这是一张拼图，切开用','mini labCut')+(list.length>1?icon('labDrop:'+m.id,'close','不用作参考，图还留着','mini labDrop'):'')+'</article>'
 modal((face?'捏脸 · ':'融合 · ')+a.name,'<p class="sub easyLead">'+(face?'每张脸用哪里，已经分好了，点一下就能改。没点到的按人物设定自动补。':'每张图参考哪一项，已经分好了，点一下就能改。没点到的按'+(a.type===1?'场景':'道具')+'设定自动补。')+'</p><div class="labGrid'+(face?'':' wide')+'">'+list.map(card).join('')+'</div>'+(face?'<div class="labLike"><strong>像多少</strong><div class="zSeg" role="radiogroup" aria-label="像多少">'+LIKES.map(([k,t])=>'<button type="button" role="radio" data-like="'+k+'" aria-checked="'+((a.faceLike||'重')===k)+'">'+t+'</button>').join('')+'</div><span class="sub">指选中的部位。合成出来仍是一张新的脸</span></div>':''),
  '<span class="sub grow">下一步选比例和生图模型</span>'+btn('close','再选几张','soft')+(list.length>1?btn('labMix','随机搭配','soft'):'')+btn('labGo',ico('spark')+'生成图片','solid'),true)
 $('#overlay .scroll').after(...$$('#overlay .labLike'))
 $('#overlay .modal').classList.add('lab');$('#overlay .scroll').scrollTop=top;$('[data-a=labGo]').disabled=!used
}
document.addEventListener('click',e=>{
 const like=e.target.closest('[data-like]');if(like&&labOpen()){a.faceLike=like.dataset.like;save();return drawLab()}
 const b=e.target.closest('[data-face-part]');if(!b||!lab)return
 const k=b.dataset.facePart,id=b.dataset.partOf
 if(lab.parts[k]===id)delete lab.parts[k]
 else if(k===whole())lab.parts={[k]:id}
 else{delete lab.parts[whole()];lab.parts[k]=id}
 drawLab()
})
const addFaces=(x,files,batch)=>files.map(f=>{let m=x.items.find(m=>m.file===f.value);if(!m)x.items.push(m={id:uid(),name:f.name,file:f.value,roles:['整体参考'],kind:'参考',enabled:false,batch});else if(m.archived){m.archived=false;m.kind='参考'}return m})
// 窗口开着时拖进来、粘贴进来的图：当作已选，分到还空着的几项
function bringFaces(files){
 const fresh=addFaces(a,files).filter(m=>!lab.ids.includes(m.id));lab.ids.push(...fresh.map(m=>m.id))
 if(fresh.length){const spare=!lab.parts[whole()]&&partsOf().some(k=>!lab.parts[k]);if(!spare)lab.parts={};shareParts(spare?fresh:lab.ids.map(id=>a.items.find(m=>m.id===id)),false)}
 save();render();drawLab()
}
const labOpen=()=>lab?.id===a?.id&&!!$('#overlay .modal.lab')
async function takeFaces(t,origin){
 const x=a,files=[...t.files];let got
 if(files.length)got=await dropFiles(files,origin,true)
 else{const url=linkIn(t);if(!url)return toast('没有认出图片。请在网页上点开大图，再拖进来');toast('正在取回这张图');got=await bridge('grab',url)}
 if(a!==x||!labOpen()){addFaces(x,got);return save()}
 bringFaces(got);toast('已放进来')
}
document.addEventListener('dragover',e=>{if(labOpen()){e.preventDefault();const m=$('#overlay .modal.lab');m.classList.add('over');clearTimeout(m.off);m.off=setTimeout(()=>m.classList.remove('over'),200)}})
for(const type of ['drop','paste'])document.addEventListener(type,e=>{
 const t=e.dataTransfer||e.clipboardData;if(!labOpen()||!t||!t.files.length&&!linkIn(t)&&type==='paste')return
 e.preventDefault();takeFaces(t,e.isTrusted?type:'').catch(err=>toast(err.message||String(err)))
})
// 换一组搜索词，再找一批
function findMore(i){
 if(busy(lastWork(p,a.id)))return toast('这一项还有一件事正在做，做好再找图')
 const words=findJob(a)?.words||[];enqueue(p,a,{search:true,word:words[i]||'',words});openFiltered('参考');refreshFlow(p,false,a);pump()
}
function applyLab(){
 const x=a,parts=lab?.parts||{};if(!Object.keys(parts).length)return
 for(const m of faceRefs(x)){
  const mine=Object.keys(parts).filter(k=>parts[k]===m.id)
  m.enabled=m.short=!!mine.length;if(mine.length){m.roles=mine.map(k=>k==='整张脸'?'整体参考':k);delete m.offBoard}
 }
 if(x.type===1)x.sceneRoute='reference'
 x.mode='自动匹配';delete x.buildOn;save()
 askStart(x,'wait',x.type?madeOf(x,x.layout).length||x.final?'image':undefined:'face',true).then(ok=>{if(ok===true){close();filter='全部';heading();stage();say((x.type?'正在融合':'正在画新脸')+'，做好会显示在这里')}})
}
function cutDialog(id){
 modal('把拼图切开','<p class="sub easyLead">这张图横着几格、竖着几格？</p><div class="cutGrid">'+[[2,1],[3,1],[2,2],[3,2],[2,3],[3,3],[4,3],[4,4]].map(([c,r])=>'<button type="button" data-a="labSplit:'+id+','+c+','+r+'"><i style="--c:'+c+';--r:'+r+'">'+'<b></b>'.repeat(c*r)+'</i>'+c+' × '+r+'</button>').join('')+'</div>',btn('labBack','返回','soft'))
}
// 定稿以后自动来到「已定稿」：接着能做的事都在那里
function showFinal(id){if(!a||a.type>2||a.layout==='仅文字')return;filter='已定稿';compare=[];mode=0;keepPosition();const sc=$('.castScroll');if(sc)sc.scrollTop=0;if(id)document.querySelector('[data-picture="'+id+'"]')?.scrollIntoView({block:'center'})} // 状态图在下面，定稿后停在它那里
{
 const old=run
 run=async function(action,anchor){
  const k=action.split(':')[0],v=action.slice(k.length+1)
  if(!ready)return
  switch(k){
  case 'easyOne':return askStart(a)
  case 'easyAll':return allDialog()
  case 'easyGo':{const ids=[...$$('[data-easy][aria-pressed=true]')].map(b=>b.dataset.easy);close();for(const x of p.assets)if(ids.includes(x.id)){useDraw(x,allDialog.c);x.auto=v;delete x.autoWhy;delete x.autoAt;delete x.autoLook;x.autoTries=0;if(x.type===0&&!['正面肖像','人物四宫格'].includes(x.layout))x.layout='正面肖像'}autoTick();return}
  case 'easyStop':for(const x of p.assets)delete x.auto;save();render();return say('正在生成的这张会做完，后面的不再继续')
  case 'easyColor':return parent.zimuShell?.color()
  case 'faceLab':close();return openLab()
  case 'labBack':return drawLab()
  case 'labWord':return findMore(+v)
  case 'labMore':return void await bridge('openSearch',findJob(a)?.word||findJob(a)?.words?.[0]||'')
  case 'labCut':return cutDialog(v)
  case 'labDrop':lab.ids=lab.ids.filter(id=>id!==v);for(const k in lab.parts)if(lab.parts[k]===v)delete lab.parts[k];return drawLab()
  case 'labSplit':{
   const [id,c,r]=v.split(','),x=a,m=x.items.find(o=>o.id===id),files=await desk.call('studio','cuts',{file:m.file,cols:+c,rows:+r});if(a!==x||lab?.id!==x.id)return
   m.archived=true;m.enabled=m.short=false;for(const k in lab.parts)if(lab.parts[k]===id)delete lab.parts[k]
   const fresh=addFaces(x,files,uid());lab.ids=[...lab.ids.filter(o=>o!==id),...fresh.map(o=>o.id)];shareParts(fresh,false);save();render();return drawLab()}
  case 'labMix':{const ids=lab.ids.slice().sort(()=>Math.random()-.5);lab.parts=Object.fromEntries(partsOf().map((k,i)=>[k,ids[i%ids.length]]));return drawLab()}
  case 'labGo':return applyLab()
  }
  if(k==='final'&&a?.auto==='wait')delete a.auto // 图刚出来就点定稿：到此为止，四宫格等你自己点
  const was=a?.final;await old(action,anchor)
  if(k==='final'&&a)delete a.fresh
  if(k==='final'&&a&&a.final===v&&was!==v){
   const m=approved(a);wantHd(a,m);save();parent.zimuShell?.refresh?.()
   if(a.type===0&&m?.output==='正面肖像'){
    if(a.auto){start(a,a.auto);toast('正面肖像已定稿，正在自动生成四宫格')}
    else toast(sheetsOf(a,m).length?'正面肖像已定稿。四宫格在「全部」里，满意就点「定稿」':'正面肖像已定稿，正在后台放大。接着点「生成四宫格」')
   }
   else toast(a.type===3?'已定为'+a.name+'的声音':a.type===1?'场景已定稿，正在后台超分到 2 倍。下一步去调色':'已定稿，正在后台超分到 2 倍，视频会用这张')
   if(!a.auto)showFinal()
  }
  if(k==='unfinal')parent.zimuShell?.refresh?.()
 }
}
setTimeout(function resume(){if(!ready)return setTimeout(resume,500);easyBar()},800)
