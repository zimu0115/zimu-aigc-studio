'use strict'
// 同一张定稿的脸，还能做两种：换服装（另出一张四宫格）、换表情或状态（另出一张 3∶4 头肩图）。
// 都归在同一个人物下面，各定各的稿；指定了镜头，视频到那几镜会自动用上。
// 表情宫格：从上到下是激动到平静，从左到右是亲近到疏离。第几格就是 moods/ 里的第几张白膜（00 到 24）。
// 白膜会作为参考图一起交给生图模型；后半句写给 AI，照 rules/character-state-writing 的部位写法，两边必须说的是同一个表情。
const MOODS=[
 ['欣然愉悦','眉毛舒展略抬，苹果肌明显抬起，下眼睑鼓起，眼睛带笑，嘴角对称上扬，双唇微启露出一线上牙'],['骤然错愕','眉毛抬起，内侧略高，眼睛比平时睁大，双唇突然分开一条缝，脸颊还没来得及动'],['惊魂未定','眉毛抬起并向中间靠拢，眉间有竖纹，上眼睑绷紧，眼睛略大，下唇向两侧绷直，嘴微张着喘气'],['心跳骤停','眉毛抬起并略微靠拢，眼睛睁大发直，虹膜上方露出一线眼白，下颌松开，嘴自然张着，脸颊僵住不动'],['暴怒沉怒','眉头压低靠拢，眉间两道竖纹，上眼睑绷紧，目光直逼镜头，双唇紧闭，下颌暗暗用力'],
 ['浅然莞尔','嘴唇闭合，两侧嘴角轻轻上扬，下眼睑微微鼓起，眉毛放松'],['难以置信','眉头收拢，一侧眉毛略高，眼睛盯住前方，双唇微张'],['受惊后退','眉毛抬高并靠拢，额头有浅横纹，眼睛睁大，嘴微张，脖子略绷紧'],['强忍悲戚','眉头内侧上抬，眼眶蓄着泪没有落下，双唇用力抿紧，下巴皱起'],['隐忍愠怒','眉头压低，眉间有竖纹，眼神发硬，嘴唇抿成一条直线，下颌略绷紧'],
 ['含情凝望','眼睑略垂，眼神柔软专注，眉头内侧很轻地上抬，双唇将开未开，嘴角有极淡的笑意'],['欲言又止','双唇微微分开像要开口，眉头内侧轻轻上抬，目光略偏向一侧，下唇略往里收'],['淡然自若','五官放松，嘴唇自然闭合，眼神平视'],['警觉审视','下眼睑收紧，眼睛略眯，一侧眉毛略压低，目光盯住前方，嘴唇闭紧'],['眉宇凝霜','双眉平平压低，眉间一道浅竖纹，眼神从眉下直视，嘴唇平直紧闭，脸颊不动'],
 ['满眼宠溺','眼睛弯起含笑，苹果肌柔和抬起，嘴唇闭合，嘴角明显上扬，眉毛舒展'],['万般无奈','眉头内侧略微上抬，眼皮略垂，嘴唇闭合，一侧嘴角往旁边扯出淡淡的苦笑'],['触景伤情','视线落向斜下方，眉头内侧上抬，眼里微微湿润，嘴唇松松闭合'],['隐忍心伤','眼睛看着前方，眉头内侧上抬并靠拢，眼皮略垂，嘴角向下，下唇略微内收'],['冷眼漠然','上眼睑盖住虹膜上三分之一，眉毛平直不动，嘴唇平直，脸上没有任何用力的地方'],
 ['积郁憋闷','眉头收拢下压，视线落在下方，嘴角向下，下唇往上顶，下巴绷紧'],['默然垂泪','一滴泪沿一侧脸颊流下，下眼睑湿润，眉头内侧轻微上抬，嘴唇闭合，脸部安静不用力'],['疲惫失神','上眼睑盖住虹膜上三分之一，视线没有焦点，眼下有淡淡的阴影，面颊松弛，双唇微微分开'],['哀悼压抑','双眼闭上，眉头内侧上抬，双唇抿紧，嘴角向下'],['疏离冷淡','目光移向一侧不看前方，眼睑略低，眉毛放松，嘴唇平直闭合']
]
const moodFace=i=>({template:true,layoutKey:'mood-'+String(i).padStart(2,'0'),version:'表情-v2',name:'表情白膜「'+MOODS[i][0]+'」',roles:['只参考表情']})
const MARKS=['刚哭过','生病','喝醉','受伤','淋湿','弄脏','出汗']
const lookShots=(x,id)=>{const l=x.looks?.find(l=>l.id===id);return l?.links?.length?'用在 镜'+l.links.slice(0,4).join('、')+(l.links.length>4?' 等 '+l.links.length+' 镜':''):'关联镜头'}
const shotChips=(x,on)=>{const list=x.links?.length?x.links:p.shots.map(s=>s.n);return list.length?'<div class="chips lookShots">'+list.map(n=>'<button type="button" class="soft" data-shot="'+esc(n)+'" aria-pressed="'+on.includes(n)+'" title="'+esc(shot(n)?.name||'')+'">镜'+esc(n)+'</button>').join('')+'</div>':'<p class="sub">剧本里还没有镜头，以后再选也行。</p>'}
const pickedShots=box=>[...box.querySelectorAll('[data-shot][aria-pressed=true]')].map(b=>b.dataset.shot)
const flip=b=>b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'))
const isState=l=>l?.kind==='state'
function keepLook(x,t){
 x.looks??=[];const l=x.looks.find(l=>l.id===t.id),row={id:t.id,name:t.name,kind:t.kind,state:t.state,outfit:t.outfit,links:t.links||[],images:t.images,...(t.marks?{mood:t.mood,marks:t.marks,say:t.say}:{})}
 for(const o of x.looks)if(o!==l&&isState(o)===isState(row))o.links=(o.links||[]).filter(n=>!row.links.includes(n)) // 一个镜头只穿一套、只有一种状态；衣服和状态可以同时有
 if(l){Object.assign(l,row);delete l.image}else x.looks.push(row)
}
// 没起名就用头几个字；和别的重名就加个数字
function lookName(x,typed,from,skip){
 const others=(x.looks||[]).filter(l=>l.id!==skip).map(l=>l.name),base=(typed||from.split(/[，,。、；;\s]/)[0].slice(0,8)||'新的').replace(/[（()）\/:]/g,'');let name=base,n=2
 while(others.includes(name))name=base+' '+n++
 return name
}
const lookFields=l=>`<section id="lookMore"><label for="lookName">起个名字（选填）</label><input id="lookName" maxlength="16" placeholder="${isState(l)?'例如，刚哭过':'例如，婚礼西装'}" value="${esc(l.name||'')}"><label>关联镜头（选填）</label>${shotChips(a,l.links||[])}</section>`
document.addEventListener('click',e=>{const b=e.target.closest('#lookMore [data-shot],#lookEdit [data-shot]');if(b)flip(b)})
function canLook(x){
 if(x?.type!==0)return false
 if(!portraitFinal(x))return toast('先把一张正面肖像定稿'),false
 if(busy(lastWork(p,x.id)))return toast('这个人物还有一张正在做，做好就能点'),false
 return true
}
// 换服装：和「生成四宫格」同一个窗口，多了名字和镜头。确认时把这一套写进请求
function openOutfit(l){
 if(!canLook(a))return
 showShapeDialog('人物四宫格',{portrait:portraitFinal(a),look:l||{}});$('#outfitPanel>label').innerHTML='换成什么衣服<span>（写一句，或加服装图）</span>'
}
function dressLook(t,id,outfit){
 const old=a.looks?.find(l=>l.id===id)
 if(isState(old)){t.look={...structuredClone(old),outfit:outfit.note,images:outfit.images};delete t.look.final;delete t.look.face;t.layout='「'+old.name+'」四宫格';return}
 const name=lookName(a,$('#lookName').value.trim(),outfit.note||'新服装',old?.id)
 t.look={id:old?.id||uid(),name,kind:old?old.kind:'outfit',state:old?.state||'',outfit:outfit.note,links:pickedShots($('#lookMore')),images:outfit.images}
 t.layout='「'+name+'」四宫格'
}
// 状态图定稿以后，照它画四宫格。衣服先填平时那一身
function stateSheet(l){
 const x=a,face=lookFace(x,l),main=final(x),job=main&&jobOf(x,main),last=x.sheetOutfit,same=job?.request?.key==='人物四宫格' // 平时那一身，看的是定稿的四宫格，不是最近试过的那张
 const usual=same?{note:job.request.outfitNote,images:job.request.outfitNote===last?.note?last?.images:[]}:main?.output==='人物四宫格'?null:last
 if(!face)return toast('先把这个状态的头肩图定稿')
 if(busy(lastWork(p,x.id)))return toast('这个人物还有一张正在做，做好就能点')
 showShapeDialog('人物四宫格',{portrait:face,look:{...l,outfit:l.outfit||usual?.note||ownClothes(x),images:l.images?.length?l.images:usual?.images||[]}})
}
// 换表情、状态：点一格选表情，再勾身上的痕迹；想说得更细才写字。AI 按表情写法改成画得准的描述，照定稿的脸重画一张头肩图
function openState(old){
 const x=a,pr=p,face=canLook(x)&&portraitFinal(x);if(!face)return
 let mood=old?.mood??null,marks=[...(old?.marks||[])]
 const same=mood===null||old.state?.includes('「'+MOODS[mood]?.[0]+'」')       // 以前存的格子换过表情了：不硬套，原来的描述放进输入框
 if(!same)mood=null
 modal('换表情、状态 · '+x.name,`<section id="moodForm"><div class="moodPad">
  <div class="moodFace"><img class="moodShow" alt=""><span><img alt="定稿的正面肖像" src="${source(face,256)}">用这张定稿的脸画，长相不变</span></div>
  <div class="moodGrid"><em>激动</em><em>平静</em><em>亲近</em><em>疏离</em><div role="radiogroup" aria-label="选一种表情">${MOODS.map(([n],i)=>`<button type="button" role="radio" data-mood="${i}" aria-label="${n}" title="${n}"><i></i></button>`).join('')}</div></div></div>
  <p class="moodNow"><span>表情</span><b></b><small></small></p>
  <div class="lookSide"><label>身上的痕迹（选填，最多两样）</label><div class="chips lookShots">${MARKS.map(n=>`<button type="button" class="soft" data-mark="${n}">${n}</button>`).join('')}</div>
  <label for="lookState">还有别的要求（选填）</label><textarea id="lookState" rows="2" placeholder="例如，左眉骨有一道擦伤，头发有点乱">${esc(old?(same?old.say:null)??old.state??'':'')}</textarea>${lookFields(old||{kind:'state'})}</div></section>`,
  '<span class="sub grow">另出一张 3∶4 头肩图，也要定稿才会用到视频里</span>'+btn('close','取消','soft')+'<button type="button" class="solid" id="lookGo">'+ico('spark')+'生成图片</button>',true)
 $('#overlay .modal').classList.add('adjust')
 const form=$('#moodForm'),say=$('#lookState'),go=$('#lookGo'),grid=form.querySelector('[role=radiogroup]')
 const show=i=>{const k=i??mood??12;const face=form.querySelector('.moodShow');face.src=templatePath(moodFace(k));face.alt=MOODS[k][0];form.querySelector('.moodNow b').textContent=i==null&&mood===null?'还没选，点右边任意一格':MOODS[k][0];form.querySelector('.moodNow small').textContent=i==null&&mood===null?'':MOODS[k][1]}
 const sync=()=>{
  const k=mood??12;[...grid.children].forEach((b,i)=>{b.setAttribute('aria-checked',String(i===mood));b.tabIndex=i===k?0:-1;b.classList.toggle('line',i%5===k%5||Math.floor(i/5)===Math.floor(k/5));b.classList.toggle('rest',mood===null&&i===12)})
  for(const b of form.querySelectorAll('[data-mark]'))b.setAttribute('aria-pressed',String(marks.includes(b.dataset.mark)))
  go.disabled=mood===null&&!marks.length&&!say.value.trim();show()
 }
 const dot=e=>e.target.closest?.('[data-mood]')
 grid.onpointerover=e=>{const b=dot(e);if(b)show(+b.dataset.mood)};grid.onpointerleave=()=>show()
 grid.onkeydown=e=>{const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-5,ArrowDown:5}[e.key];if(!step)return;e.preventDefault();const k=mood??12,n=k+step;if(n<0||n>24||Math.abs(step)===1&&Math.floor(n/5)!==Math.floor(k/5))return;mood=n;sync();grid.children[n].focus()}
 form.onclick=e=>{
  const b=dot(e),m=e.target.closest('[data-mark]')?.dataset.mark
  if(b){mood=mood===+b.dataset.mood?null:+b.dataset.mood;sync()}
  else if(m){marks=marks.includes(m)?marks.filter(n=>n!==m):[...marks,m].slice(-2);sync()}
 }
 say.oninput=sync;sync();MOODS.forEach((_,i)=>{new Image().src=templatePath(moodFace(i))})          // 先都取好，划过去不闪
 go.onclick=async()=>{
  const own=say.value.trim(),state=[mood===null?'':'表情「'+MOODS[mood][0]+'」：'+MOODS[mood][1],marks.length?'身上的痕迹：'+marks.join('、'):'',own].filter(Boolean).join('。')
  if(!state)return
  if(!form.isConnected||a!==x||p!==pr||portraitFinal(x)?.id!==face.id)return toast('定稿的正面肖像刚刚换了，请重新打开')
  const name=lookName(x,$('#lookName').value.trim(),mood!==null&&mood!==12?MOODS[mood][0]:marks[0]||own||MOODS[12][0],old?.id),t=collectRequest({...x,layout:'正面肖像',extensionFrom:face.id,sheetRefs:undefined,notes:''})
  Object.assign(t,{look:{id:old?.id||uid(),name,kind:'state',state,mood,marks,say:own,outfit:'',links:pickedShots(form)},layout:'「'+name+'」头肩图',like:undefined,requirements:'表情或状态：'+state})
  if(mood!==null)t.refs.push(moodFace(mood))
  await submitImageRequest(pr,x,t,true)
 }
}
function editLook(id){
 const x=a,l=x.looks?.find(l=>l.id===id);if(!l)return
 modal((isState(l)?'状态 · ':'服装 · ')+l.name,'<section id="lookEdit"><label for="lookName2">名字</label><input id="lookName2" maxlength="16" value="'+esc(l.name)+'"><label>关联镜头</label>'+shotChips(x,l.links||[])+'<p class="sub">'+(isState(l)?'选中的镜头，视频会照这个表情和状态来，这个状态也做了四宫格，就用它的四宫格；没做，衣服和身形仍看平时那张。':'选中的镜头，视频会用这套衣服；其他镜头还用平时那张四宫格。')+'</p></section>',btn('close','取消','soft')+btn('lookSave:'+id,'保存','solid'))
}
{
 const old=run
 run=async function(action,anchor){
  const k=action.split(':')[0],v=action.slice(k.length+1)
  if(!ready)return
  if(['newLook','newState','newLookOf'].includes(k)){
   if(viewer)close();hidePop();const l=k==='newLookOf'&&a.looks?.find(l=>l.id===v)
   return k==='newState'||isState(l)?openState(l):openOutfit(l)
  }
  if(k==='lookShots')return editLook(v)
  if(k==='lookSave'){
   const l=a.looks?.find(l=>l.id===v),name=$('#lookName2').value.trim().replace(/[（()）\/:]/g,'');if(!name)return toast('请写一个名字')
   if(a.looks.some(o=>o!==l&&o.name===name))return toast('这个名字已经用过了')
   keepLook(a,{...l,images:l.images||(l.image?[l.image]:undefined),name,links:pickedShots($('#lookEdit'))});close();save();parent.zimuShell?.refresh?.();return keepPosition()
  }
  return old(action,anchor)
 }
}
