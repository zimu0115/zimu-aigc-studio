'use strict'
// 音色只有两条路：按人物生成一段约 15 秒的声音，或导入本地已有的声音。都在同一个列表里，试听后定稿。
const voiceBusy=new Map(),voiceWhy=new Map(),voiceLive=new Map(),voiceData=new Map()
const voiceSeconds=text=>Math.round((String(text||'').match(/[\u3400-\u9fff]|[a-z0-9]+/gi)||[]).length/3.8)
const plainName=s=>String(s||'').replace(/[\s·・（）()，,、]/g,'')
// 这个声音是谁的：先找同名的人物，再找同一个人的其他年龄段
function voicePerson(x,pr=p){
 const people=pr.assets.filter(o=>o.type===0&&!o.styleParent),name=plainName(x.name)
 return people.find(o=>plainName(o.name)===name)||people.find(o=>x.group&&o.group===x.group)||people.find(o=>name.startsWith(plainName(o.name))||plainName(o.name).startsWith(name))
}
function voiceMaterial(x,pr=p){
 const who=voicePerson(x,pr),f=who?.fields||{},pf=who?.profile||{},rows=[['人物',x.name]]
 for(const k of ['年龄','体态','气质'])rows.push([k,f[k]])
 for(const k of ['bio','personality','experience','temperament'])rows.push([profileLabels[k],pf[k]])
 if(!pf.bio)rows.push(['人物描述',who?.description])
 if(who?.drawSource)rows.push(['最新人物设定，年龄和气质以这份为准',who.drawSource==='description'?who.description:who.personDesign?.saved])
 rows.push(['剧本里的声音描述',x.description],['剧本里的台词',x.voice])
 for(const [k,v] of Object.entries(x.fields))rows.push([k+(x.locked.includes(k)?'（必须照写）':''),v])
 rows.push(['关联镜头',x.links.map(shot).filter(Boolean).map(s=>s.body.trim()).join('\n').slice(0,3000)])
 return rows.filter(([,v])=>String(v||'').trim()).map(([k,v])=>k+'：'+String(v).trim()).join('\n')
}
function voiceDesk(){
 const who=voicePerson(a),s=a.sound||={voice:'',line:''}
 $('#stage').className='catalog'
 $('#stage').innerHTML=`<div class="shelf"><div class="scroll voiceDesk">
 <section class="voiceCard"><h2>AI 音色</h2><p class="sub">${who?'按「'+esc(who.name)+'」的人物小传、性格、年龄和性别来写，':''}在这个项目的在线画布里用 Seed Audio 1.5 生成，约 15 秒。声音目前只支持 LibTV，用它的积分。</p>
 <label for="soundVoice">声音描述</label><textarea class="desc" id="soundVoice" data-sound="voice" rows="4" placeholder="留空就由 AI 按人物来写">${esc(s.voice)}</textarea>
 <label for="soundLine">要念的台词 <span class="sub" id="soundTime"></span></label><textarea class="desc" id="soundLine" data-sound="line" rows="3" placeholder="留空就由 AI 从剧本里取，补足到 15 秒左右">${esc(s.line)}</textarea>
 <div id="voiceFoot" class="row"></div></section>
 <section class="voiceCard voiceImport"><div class="grow"><h2>本地音色</h2><p class="sub">已经有现成的声音，一次可以选好几个，也可以拖进来。试听后留下一段。</p></div>${btn('voiceImport',ico('import')+'选择声音文件','soft')}</section>
 <div id="voiceList"></div></div></div>`
 paintVoice()
}
function paintVoice(){
 const foot=$('#voiceFoot'),list=$('#voiceList');if(!foot||a?.type!==3)return
 const s=a.sound||{},working=voiceBusy.get(a.id),row=voiceLive.get(a.id),why=voiceWhy.get(a.id),n=voiceSeconds(s.line)
 $('#soundTime').textContent=n?'约 '+n+' 秒'+(n>25?' · 有点长，建议 70 字以内':''):''
 const going=working||row&&['排队','生成中'].includes(row.state)&&(row.state==='排队'?'正在排队':'LibTV 正在生成，一般半分钟到两分钟')
 const say=going?'<b class="easySpin"></b>'+esc(going):row?.state==='待核对'?esc(row.why||'尚未取得云端结果。取回声音只查询原任务。'):why?esc(why):''
 const html=`<span class="sub grow">${say}</span>`+(going?'':btn('voiceWrite',s.voice||s.line?'重新写':'先写出来看看','soft','只写文字，不生成声音，不用积分')+(row?.state==='待核对'?btn('voiceFetch',row.why?.includes('云端已完成')?'重新下载原声音':'取回声音','solid'):btn('voiceMake',ico('spark')+'生成声音','solid')))
 if(foot._html!==html)foot.innerHTML=foot._html=html
 const items=inOrder(a).toReversed().sort((l,r)=>(r.id===a.final)-(l.id===a.final)),rows=items.length?`<h3>${a.final?items.length>1?'已定稿的在最上面，想换就在别的上面点「定稿」':'这个人物的声音':'试听，选一段点「定稿」'}</h3>`+items.map(m=>{ // 每段声音只出现一次，定稿的排第一
  const done=m.id===a.final
  return `<div class="audioItem ${done?'approvedTile':''}"><div class="row"><strong class="truncate grow" title="${esc(m.name)}">${esc(m.name)}</strong><span class="tag">${done?'已定稿 · ':''}${m.sound?'生成':'导入'}</span></div><audio controls preload="metadata" data-audio="${m.id}"></audio><div class="row"><span class="grow"></span>${done?btn('dropFinal:'+m.id,'删除定稿','soft tiny','退回没定稿的状态，声音还在'):btn('final:'+m.id,'定稿','solid tiny','把这段定为这个人物的声音')}${icon('item:'+m.id,'more','更多操作','mini dim')}</div></div>`}).join(''):''
 if(list._html!==rows){
  list.innerHTML=list._html=rows
  for(const e of list.querySelectorAll('audio')){
   const m=items.find(o=>o.id===e.dataset.audio),type=m.file.split('.').pop()
   const put=data=>{voiceData.set(m.file,data);if(e.isConnected)e.src='data:audio/'+({mp3:'mpeg',m4a:'mp4'}[type]||type)+';base64,'+data}
   voiceData.has(m.file)?put(voiceData.get(m.file)):bridge('read',m.file).then(put).catch(err=>toast(err.message))
  }
 }
}
async function voiceText(x,pr){
 voiceBusy.set(x.id,'正在按人物写声音描述和台词');voiceWhy.delete(x.id);paintVoice()
 try{
  const r=await desk.call('asset','voiceWrite',{id:x.id,title:x.name+' · 声音描述',value:voiceMaterial(x,pr)})
  x.sound={voice:r.voice.trim(),line:r.line.trim()};save(pr)
  if(a===x&&$('#soundVoice')){$('#soundVoice').value=x.sound.voice;$('#soundLine').value=x.sound.line}
  return true
 }catch(e){voiceWhy.set(x.id,e.message);return false}
 finally{voiceBusy.delete(x.id);paintVoice()}
}
async function voiceStart(x,pr){
 if(voiceBusy.has(x.id)||['排队','生成中','待核对'].includes(voiceLive.get(x.id)?.state))return
 if(!(x.sound?.voice.trim()&&x.sound.line.trim())){
  const mine={...x.sound};if(!await voiceText(x,pr))return
  for(const k of ['voice','line'])if(mine[k]?.trim())x.sound[k]=mine[k] // 自己写了一半的，照自己写的来
  if(a===x&&$('#soundVoice')){$('#soundVoice').value=x.sound.voice;$('#soundLine').value=x.sound.line}
  save(pr)
 }
 const who=voicePerson(x,pr),base=who?.drawSource==='description'?who.description:who?.personDesign?.saved||who?.description
 const age=(who?.drawEdits?.年龄?who.fields.年龄:base)?.match(/(\d{1,3})\s*岁/)?.[1],spoken=x.sound.voice.match(/(\d{1,3})\s*岁/)?.[1]
 const ageNote=age&&spoken&&age!==spoken?askRow('请核对','人物设定'+age+'岁，音色描述'+spoken+'岁。若非刻意区分，请取消后调整。'):''
 const before=JSON.stringify(x.sound)
 if(!await askGo('确认生成 · '+x.name,ageNote+askRow('模型','LibTV · Seed Audio 1.5')+askRow('做什么','一段约 15 秒的声音，会用掉 LibTV 积分')+askRow('声音','<p class="askWish">'+esc(x.sound.voice)+'</p>')+askRow('台词','<p class="askWish">'+esc(x.sound.line)+'</p>'),'开始生成'))return
 if(voiceBusy.has(x.id)||['排队','生成中','待核对'].includes(voiceLive.get(x.id)?.state))return
 if(p!==pr||a!==x||before!==JSON.stringify(x.sound))return toast('音色或项目已变化，请重新确认。')
 voiceBusy.set(x.id,'正在交给 LibTV');voiceWhy.delete(x.id);paintVoice()
 try{await desk.call('asset','voiceMake',{id:x.id,mark:uid(),project:pr.id,name:x.name,...x.sound},text=>{voiceBusy.has(x.id)&&voiceBusy.set(x.id,text);paintVoice()})}
 catch(e){voiceWhy.set(x.id,e.message);voiceBusy.delete(x.id);return paintVoice()}
 voiceLive.set(x.id,{state:'排队'}) // 已经交出去了，进度从这里开始一直跟到有结果
 voiceBusy.delete(x.id);paintVoice();voiceTick().catch(()=>{})
}
// 声音在后台做。做好了自动收进列表，关掉页面再打开也会接上，每段只收一次。
async function voiceTick(){
 const all=db.projects.flatMap(pr=>pr.assets.filter(x=>x.type===3).map(x=>({pr,x})))
 if(!all.length)return
 const rows=await desk.call('asset','voices',{ids:all.map(o=>o.x.id)})
 voiceLive.clear()
 for(const r of rows){
  const {pr,x}=all.find(o=>o.x.id===r.asset);x.soundGot||=[]
  if(x.soundGot.includes(r.id))continue
  if(['排队','生成中','待核对'].includes(r.state)){voiceLive.set(x.id,r);continue}
  x.soundGot.push(r.id)
  if(r.file){
   const n=x.items.filter(m=>m.sound).length+1
   const known=x.items.find(m=>m.file===r.file&&!m.archived)
   const sound={voice:r.voice,line:r.line,task:r.id}
   if(known)known.sound={...known.sound,...sound}
   else x.items.push({id:uid(),name:x.name+' · 生成的声音 '+n,file:r.file,output:'',roles:[roles[3][0]],kind:'候选',enabled:false,sound})
   voiceWhy.delete(x.id)
   if(p!==pr||a!==x)toast(x.name+'的声音做好了')
   else heading()
  }else if(r.state==='失败')voiceWhy.set(x.id,r.why||'这次没有做成，可以再试一次。')
  save(pr)
 }
 paintVoice()
}
setInterval(()=>{if(ready&&[...voiceLive.values()].some(r=>r.state!=='待核对'))voiceTick().catch(()=>{})},2000)
{const wait=setInterval(()=>{if(ready){clearInterval(wait);voiceTick().catch(()=>{})}},300)}
document.addEventListener('input',e=>{
 const k=e.target.dataset?.sound;if(!k||a?.type!==3)return
 a.sound[k]=e.target.value;clearTimeout(voiceDesk.saving);const pr=p;voiceDesk.saving=setTimeout(()=>save(pr),400);paintVoice()
})
{
 const old=run
 run=async function(action,anchor){
  const k=action.split(':')[0],v=action.slice(k.length+1)
  if(ready&&a?.type===3)switch(k){
   case 'voiceImport':return pick('candidate')
   case 'voiceWrite':return void await voiceText(a,p)
   case 'voiceMake':return voiceStart(a,p)
   case 'voiceFetch':{const x=a,r=voiceLive.get(x.id);if(!r||voiceBusy.has(x.id))return;voiceBusy.set(x.id,'正在从原任务取回声音');paintVoice()
    try{await desk.call('shell','look',{id:r.id});await voiceTick();if(voiceLive.get(x.id)?.state==='待核对')toast(voiceLive.get(x.id).why||'尚未查到结果。请稍后再取，无需重新生成。')}finally{voiceBusy.delete(x.id);paintVoice()}return}
   case 'item':{const m=a.items.find(o=>o.id===v);return m&&pop(anchor,(m.sound?btn('voiceUse:'+v,'用回这段的描述和台词'):'')+btn('reveal:'+v,ico('folder')+'在访达中显示')+btn('remove:'+v,'移出此资产'))}
   case 'voiceUse':a.sound={...a.items.find(o=>o.id===v).sound};hidePop();save();return voiceDesk()
  }
  return old(action,anchor)
 }
}
