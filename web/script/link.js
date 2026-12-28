'use strict'
// ---- 预演分镜：一批镜头画成一张整图，切开后放回每一镜 ----
const Rough={now:null,
 shapes:['16:9','9:16','4:3','1:1','21:9'],
 // 画面跟哪些内容有关：这些变了，这张分镜就该更新。镜头运动和秒数不影响画面。
 sign(s,shape){const t=[shape||p.roughShape||'16:9',value(s,'size'),value(s,'pitch'),value(s,'pov'),s.title,written(s,'action'),written(s,'camera')].join('|');let h=5381;for(let i=0;i<t.length;i++)h=(h*33^t.charCodeAt(i))>>>0;return h.toString(36)},
 // none 还没有，old 剧本改过了，ok 最新，own 自己放的图
 state(s,shape){const top=shotBoardKeys(s)[0];if(!top)return 'none';const was=s.rough?.keys?.[top];return !was?'own':was===Rough.sign(s,shape)?'ok':'old'},
 // 剧本没变、只是换了比例：返回这张画面原来是按哪个比例画的
 turned(s,shape=p.roughShape||'16:9'){const was=s.rough?.keys?.[shotBoardKeys(s)[0]];return was&&Rough.shapes.find(v=>v!==shape&&Rough.sign(s,v)===was)||''},
 // 只补几镜时照着邻近的画：最近的两张已经画好的草稿，画风和人物才接得上
 near(us){
  const at=us.map(u=>p.shots.findIndex(s=>s.uid===u)),far=n=>Math.min(...at.map(k=>Math.abs(k-n)))
  return p.shots.map((s,n)=>({n,key:shotBoardKeys(s)[0],ok:!us.includes(s.uid)&&['ok','old'].includes(Rough.state(s))})).filter(x=>x.ok).sort((a,b)=>far(a.n)-far(b.n)).slice(0,2).map(x=>x.key)
 },
 // 新图放最前；满 4 张时先去掉最旧的草稿，自己放的图不动
 put(s,key,sign){
  let keys=[key,...shotBoardKeys(s).filter(k=>k!==key)];const mine=s.rough?.keys||{}
  while(keys.length>boardLimit){const old=keys.findLastIndex((k,i)=>i&&mine[k]);keys.splice(old<0?keys.length-1:old,1)}
  s.storyboardImages=keys;s.rough={keys:Object.fromEntries([...Object.entries(mine),[key,sign]].filter(([k])=>keys.includes(k)))}
 },
 // 画的时候可能已经换了剧本，结果仍放回原来那份
 async into(id,change){
  if(id===draftId){change(p);mark();clearTimeout(saveTimer);render(false);if(!await saveDraft(false))throw Error('分镜画好了，但剧本没有保存成功。');return}
  const old=drafts[id];if(!old)return;const data=copyObj(old.data);change(data);const entry={...old,data}
  await nativeStudio.postMessage({op:'save',id,entry:JSON.stringify(entry)});drafts[id]=entry;await nativeStudio.postMessage({op:'activateDraft',id:draftId})
 },
 // 切好的格子放回各自的镜头；存好了才告诉后台「收到了」
 keep(id,r,shots){const next=(Rough.line||Promise.resolve()).then(()=>Rough.store(id,r,shots));Rough.line=next.catch(()=>{});return next}, // 几张同时画好也一张一张存
 async store(id,r,shots){
  let made=0
  await Rough.into(id,q=>{
   for(const row of r.rows){const x=shots.find(x=>x.n===row.n),s=x&&q.shots.find(s=>s.uid===x.u);if(s){Rough.put(s,row.key,x.sign||Rough.sign(s));made++}}
   if(shots.length>1&&!q.sheets?.some(x=>x.key===r.sheet))q.sheets=[...(q.sheets||[]),{key:r.sheet,shape:r.shape,cols:r.cols,rows:r.lines,shots:shots.map(x=>x.u),at:Date.now()}].slice(-12)
  })
  await desk.call('studio','roughTaken',{job:r.job});return made
 },
 // 这次该画哪几镜：gap 只补空缺，old 剧本改过的，all 全部重画；only 某一镜，group 只管某一场，us 接着上次没画完的
 due({what='gap',only=null,group=null,us=null,shape}={}){
  return p.shots.map((s,n)=>({s,n,state:Rough.state(s,shape)})).filter(({s,n,state})=>only!=null?n===only:roleOf(s)!=='card'&&(group==null||s.group===group)&&(us?us.includes(s.uid):what==='all'||state===(what==='old'?'old':'none')))
 },
 // 一批两张：画完、切好、放回去，再画下两张。缺的自动补画；还没有样子可照着画时，第一张单独先画
 async run(todo,draw,alone,tell=()=>{},held=()=>false){
  let made=0,left=todo,wrong=''
  for(let round=0;round<3&&left.length;round++){
   const n=Math.ceil(left.length/Rough.most),packs=[...Array(n)].map((_,k)=>left.slice(Math.round(k*left.length/n),Math.round((k+1)*left.length/n))),next=[],from=made;let dry=0
   for(let k=0;k<n;){
    if(held())return {made,left:[...next,...packs.slice(k).flat()].sort((a,b)=>a.n-b.n),wrong:'',paused:true}   // 用户点了暂停：后面的不再发出去
    const batch=packs.slice(k,k+(alone()?1:2)),was=made;k+=batch.length;let halt=false;tell(round,batch.flat().length)
    await Promise.all(batch.map(async pack=>{try{const miss=await draw(pack,round);made+=pack.length-miss.length;next.push(...miss)}catch(e){next.push(...pack);if(held())return;wrong=e.message;halt||=/额度|登录|安装|停止|取消/.test(wrong)}}))
    dry=made>was?0:dry+1;if(halt||dry>2)return {made,left:[...next,...packs.slice(k).flat()].sort((a,b)=>a.n-b.n),wrong}   // 再试也没用的，不白白耗着
   }
   left=next.sort((a,b)=>a.n-b.n)
   if(made===from&&n>2)break // 一整轮一镜都没画出来，再来也一样
  }
  return {made,left,wrong:left.length?wrong:''}
 },
 most:9, // 一张整图最多画几镜：3×3，每格够大，不容易漏
 // 还剩哪几镜没画，记在这台电脑上：中途关了软件，下次接着画
 plan(id,us,hold=false){const k='rough.todo.'+id;try{if(us===undefined){const v=JSON.parse(localStorage.getItem(k)||'null');return v&&(v.hold||Date.now()-v.at<864e5)?v.us:[]}us.length?localStorage.setItem(k,JSON.stringify({us,at:Date.now(),hold})):localStorage.removeItem(k)}catch{}return []},
 // 暂停过、还没接着画的那几镜。只有用户自己点「继续」才会再画
 held(id=draftId){try{const v=JSON.parse(localStorage.getItem('rough.todo.'+id)||'null');return v?.hold?v.us:[]}catch{return []}},
 // 暂停：排着队还没发出去的收回来，不花额度；已经发出去的照样收图，后面的不再发
 async hold(on){
  const now=Rough.now;if(!now||now.held===on)return;now.held=on;now.left&&Rough.plan(now.id,now.left(),on);Rough.face()
  if(on)await desk.call('studio','roughHold',{script:now.id}).catch(()=>{})
 },
 // 剧本页上的那个按钮：正在画就报进度，都画好了就是进去看
 face(){
  const b=$('drawBoards');if(!b)return;const now=Rough.now?.id===draftId?Rough.now:null,rest=now?0:Rough.due({us:Rough.held()}).length,real=p.shots.filter(s=>roleOf(s)!=='card'),all=real.length&&real.every(s=>Rough.state(s)==='ok'||Rough.state(s)==='own')&&!Story.blank
  const want=now?['sketch',(now.held?'正在暂停 ':'正在画 ')+now.made+'/'+now.count]:rest?['sketch','继续画剩下的 '+rest+' 镜']:all?['play','看预演']:['sketch','生成预演分镜'];if(b._face!==want[1]){b._face=want[1];b._do=now||all&&!rest?'look':rest?'rest':'';b.innerHTML=ico(want[0])+'<span>'+want[1]+'</span>'}
 },
 // 上次画到一半关了软件：画好的收回来，还在画的接着等，没来得及交出去的接着画
 async resume(){
  const id=draftId;if(Rough.now||!drafts[id])return
  const left=await desk.call('studio','roughLeft',{script:id}).catch(()=>[]);if(Rough.now||id!==draftId)return
  let us=Rough.plan(id),made=0,wrong='';const hold=Rough.held(id).length>0
  if(left.length){
   const now=Rough.now={id,made:0,count:left.reduce((n,x)=>n+x.pack.length,0),again:0,since:Date.now(),text:'正在取回上次画的'}
   Rough.work=(async()=>{try{
    await Promise.all(left.map(async x=>{try{const r=await desk.call('studio','roughGet',{job:x.job},t=>{now.text=t});made+=await Rough.keep(id,r,x.pack);now.made=made;const got=new Set(r.rows.map(y=>y.n));us=us.filter(u=>!x.pack.some(y=>y.u===u&&got.has(y.n)))}catch(e){wrong=e.message}}))
    return {count:made,missed:[],loose:false,wrong}}finally{Rough.now=null}})();await Rough.work
   if(made)showToast('上次没收完的 '+made+' 张分镜图，已经放回来了。')
  }
  Rough.plan(id,us,hold);Rough.face();if(us.length&&!hold&&!wrong&&id===draftId)Rough.paint({us}).catch(e=>showToast(e.message))
 },
 paint(o={}){
  if(Rough.now)return Rough.now.id===draftId?Rough.work:Promise.reject(Error('另一份剧本的分镜还在画，画完再点一次。'))
  window.zimu.preview();if(o.shape)window.zimu.shape(o.shape)
  const id=draftId,shape=p.roughShape||'16:9',about={script:id,name:p.title,intro:p.intro,pid:parent.zimuPreview?.id()},all=o.what==='all'
  const list=Rough.due(o).map(({s,n})=>({u:s.uid,n,id:s.id,sign:Rough.sign(s,shape),full:shotBoardKeys(s).filter(k=>!s.rough?.keys?.[k]).length>=boardLimit,size:value(s,'size'),pitch:value(s,'pitch'),pov:value(s,'pov'),text:[s.title,written(s,'action')||written(s,'sound'),written(s,'camera').replace(/^｜.*$/m,'').slice(0,90)].filter(Boolean).join('。')})).filter(x=>!(all&&x.full))
  if(!list.length){Rough.plan(id,[]);return Promise.resolve({count:0})}
  if(list.some(x=>x.full))return Promise.reject(Error('这一镜已经放了 4 张自己的图，先在剧本页删掉一张再画。'))
  const now=Rough.now={id,made:0,count:list.length,again:0,since:Date.now(),text:'正在准备'},wait=new Set(list.map(x=>x.u)),kept=o.only!=null?Rough.held(id).filter(u=>!wait.has(u)):[],log=()=>Rough.plan(id,[...kept,...wait],!!now.held||kept.length>0),anew=all||o.only!=null;let ref=all?null:(p.sheets||[]).filter(x=>x.shape===shape).at(-1)?.key||null,loose=false
  now.left=()=>[...kept,...wait];Rough.face()
  const draw=async(shots,round)=>{
   const near=!all&&shots.length<5&&id===draftId?Rough.near(shots.map(x=>x.u)):[]
   const r=await desk.call('studio','roughs',{...about,shape,ref:near.length?near:ref,fresh:anew||round?crypto.randomUUID():'',shots:shots.map(({u,n,id,sign,size,pitch,pov,text})=>({u,n,id,sign,size,pitch,pov,text}))},t=>{now.text=t})
   await Rough.keep(id,r,shots);ref||=shots.length>1?r.sheet:null;loose||=r.loose;const got=new Set(r.rows.map(x=>x.n));for(const x of shots)if(got.has(x.n))wait.delete(x.u)
   now.made=list.length-wait.size;log();Rough.face();return shots.filter(x=>!got.has(x.n))
  }
  return Rough.work=(async()=>{
   try{
    if(!await window.flushWorkbenchDraft(true))throw Error('当前剧本还没保存好，请重试。')
    log()
    const r=await Rough.run(list,draw,()=>!ref,(round,n)=>{now.again=round?n:0},()=>now.held)
    const stop=now.held&&r.left.length>0;if(stop){log();return {count:r.made,paused:true,left:r.left.length}}
    Rough.plan(id,kept,kept.length>0)
    if(!r.made&&r.wrong)throw Error(r.wrong)
    return {count:r.made,missed:r.left.map(x=>x.n),loose,wrong:r.wrong}
   }finally{Rough.now=null;Rough.face()}
  })()
 }
}
window.zimu={
 ready:()=>true,
 key:()=>!Story.blank&&drafts[draftId]?draftId:null,
 blank:name=>Story.empty(name),
 title:()=>p.title,
 async open(key){
  if(key===draftId){Rough.resume().catch(()=>{});return true}
  if(!drafts[key])return false
  if(!await window.flushWorkbenchDraft())throw Error('当前剧本还没保存好，请重试。')
  await openSavedDraft(key,drafts[key]);Rough.resume().catch(()=>{});return true
 },
 talk(){document.querySelector('[data-view=talk]').click()},
 async handoff(){
  if(!await window.flushWorkbenchDraft(true))throw Error('剧本保存失败，请重试。')
  return {key:draftId,name:p.title,text:workingManuscript()}
 },
 // 预演：把每一镜和分镜图交出去，在那边改了参数再写回来。
 preview(){
  let fresh=false;for(const s of p.shots)if(!s.uid){s.uid=Math.random().toString(36).slice(2,10);fresh=true}if(fresh)mark()
  return {title:p.title,shape:p.roughShape||'16:9',sheets:p.sheets||[],cut:p.cut||null,shots:p.shots.map((s,i)=>({i,u:s.uid,id:s.id,group:p.groups[s.group]?.name||'',title:s.title,text:written(s,'action')||'',sound:written(s,'sound')||'',
   size:value(s,'size'),path:stagePath(s,'size'),pitch:value(s,'pitch'),motion:value(s,'motion'),moveRef:s.moveRef||null,sec:value(s,'sec'),card:roleOf(s)==='card',boards:shotBoardKeys(s),state:Rough.state(s),turned:Rough.state(s)==='old'?Rough.turned(s):''}))}},
 cut(v){p.cut=v;mark()},
 shape(v){if(p.roughShape===v)return;p.roughShape=v;for(const s of p.shots){const key=shotBoardKeys(s).find(k=>s.rough?.keys?.[k]===Rough.sign(s));if(key&&Rough.state(s)==='old')s.storyboardImages=[key,...shotBoardKeys(s).filter(k=>k!==key)]}mark();render(false)},
 pick(i,key){const s=p.shots[i];if(!s)return;s.storyboardImages=[key,...shotBoardKeys(s).filter(k=>k!==key)];mark();render(false)},
 paint:o=>Rough.paint(o),
 held:()=>Rough.now?0:Rough.due({us:Rough.held()}).length,
 hold:on=>Rough.hold(on),
 rest:()=>({us:Rough.held()}),
 shapes:Rough.shapes,
 due:o=>({n:Rough.due(o).length,most:Rough.most,apart:o?.shape?(due=>p.shots.filter(s=>!due.has(s)&&Rough.turned(s,o.shape)).length)(new Set(Rough.due(o).map(x=>x.s))):0,scene:o?.group!=null?p.groups[o.group]?.name||'这一场':''}),
 painting:()=>Rough.now&&{...Rough.now,mine:Rough.now.id===draftId},
 look:i=>{const s=p.shots[i];return s?JSON.stringify([s.edits,s.curve||null,s.moveRef||null]):''}, // 预演里撤销：时长、运镜、景别原样放回
 relook(i,v){const s=p.shots[i];if(!s||!v)return;const [edits,curve,ref]=JSON.parse(v);s.edits=edits;if(ref)s.moveRef=ref;else delete s.moveRef;if(curve)s.curve=curve;else delete s.curve;mark();render(false)},
 tweak(i,k,v,ref){
  const s=p.shots[i];if(!s)return
  if(k==='size'&&stagePath(s,k))setPath(s,k,[v,null,v])
  if((k==='motion'?setMove(i,v,ref):setValue(i,k,v))!==false)render(false)
 },
 async add(text){ // 自动写好的分镜，直接变成一份新剧本
  const next=loadProject(text,'新剧本');if(!await window.flushWorkbenchDraft())throw Error('当前剧本还没保存好，请重试。')
  applyProject(next,'work-'+Date.now()+'-'+Math.random().toString(36).slice(2,7));$('imp').open&&$('imp').close();if(view!=='track')document.querySelector('[data-view=table]').click();return draftId
 },
 theme(dark){document.documentElement.dataset.theme=dark?'dark':'light'}
}
// 新片子的入口：一句想法 → 自动写成分镜；已经有剧本就直接导入。
{
 const box=$('imp'),input=$('inputText');box.classList.add('easyStart')
 input.placeholder='写一句想法，点「生成分镜剧本」。比如：\n雨夜，一个女孩回到老咖啡馆，遇见三年前的恋人。\n\n已经有剧本，就粘贴或把文件拖进来，点「直接导入」。'
 box.querySelector('.bar').after(input)
 const row=document.createElement('div');row.className='startRow'
 row.innerHTML='<span>大约多长</span><div role="radiogroup" aria-label="片长">'+[15,30,60,120,300].map(n=>'<button type="button" role="radio" data-long="'+n+'" aria-checked="'+(n===30)+'">'+(n<60?n+' 秒':n/60+' 分钟')+'</button>').join('')+'<button type="button" role="radio" data-long="0" aria-checked="false">自定义</button></div><label class="ownLong" hidden><input type="number" min="0.2" max="10" step="0.5" value="3" aria-label="自定义片长，单位分钟">分钟</label>'
 const go=document.createElement('div');go.className='startGo';go.innerHTML='<button type="button" id="writeIdea" class="solid">生成分镜剧本</button>';$('impGo').textContent='直接导入';$('impGo').classList.remove('solid');go.prepend($('impGo'))
 const more=document.createElement('details');more.className='startMore';more.innerHTML='<summary>从文件导入，或打开已保存的剧本</summary>'
 input.after(row,$('impError'),go,more)
 for(const el of [...box.children])if(![box.querySelector('.bar'),input,row,$('impError'),go,more].includes(el))more.append(el)
 row.onclick=e=>{const b=e.target.closest('[data-long]');if(b)for(const x of row.querySelectorAll('[data-long]'))x.setAttribute('aria-checked',x===b);if(b){const own=row.querySelector('.ownLong');own.hidden=b.dataset.long!=='0';if(!own.hidden)own.firstChild.select()}}
 const howLong=()=>{const n=+row.querySelector('[aria-checked=true]').dataset.long;return n||Math.round(+row.querySelector('.ownLong input').value*60)}
 // 粘贴的已经是分镜，就把「直接导入」提到前面
 const ready=()=>{const shots=input.value.split('\n').filter(l=>matchShotHeader(plain(l))).length>1||input.value.trim()[0]==='{';$('impGo').classList.toggle('solid',shots);$('writeIdea').classList.toggle('solid',!shots)}
 input.addEventListener('input',ready)
 let writing=false
 $('writeIdea').onclick=async()=>{
  if(writing)return
  const idea=input.value.trim();if(idea.length<2){$('impError').textContent='先写一句想法，再点「生成分镜剧本」。';input.focus();return}
  const seconds=howLong();if(!(seconds>=10&&seconds<=600)){$('impError').textContent='自定义片长请填 0.2 到 10 分钟。';row.querySelector('.ownLong input').focus();return}
  writing=true;const b=$('writeIdea');b.disabled=$('impGo').disabled=true;$('impError').textContent='';const since=Date.now(),tick=()=>{b.textContent='正在写 · '+Math.round((Date.now()-since)/1000)+' 秒'};tick();const timer=setInterval(tick,1000)
  try{
   const r=await desk.call('studio','write',{id:crypto.randomUUID(),idea,seconds})
   await window.zimu.add(r.text);input.value='';showToast('写好了，共 '+r.shots+' 镜、'+r.seconds+' 秒。可以点「生成预演分镜」先看草稿，或进入下一步「资产」。')
  }catch(e){$('impError').textContent=e.message;if(!box.open)showToast(e.message)}
  finally{clearInterval(timer);writing=false;b.disabled=$('impGo').disabled=false;b.textContent='生成分镜剧本';ready()}
 }
}
// 导入时把选文件那一栏直接展开
{const show=$('importFile').onclick;$('importFile').onclick=()=>{$('imp').querySelector('.startMore').open=true;show()}}
setTimeout(()=>Rough.resume().catch(()=>{}),600)
// 右上角选了某一场，就只画这一场
$('drawBoards').onclick=()=>{const g=['table','track'].includes(view)?+$('groups').value:-1;const k=$('drawBoards')._do;parent.zimuShell?.draw(k==='look'?false:g>=0?{group:g}:k==='rest'?{us:Rough.held()}:{})}
document.getElementById('brain').onclick=e=>parent.zimuShell?.ai(e.currentTarget.getBoundingClientRect())

$('folder').onclick=()=>parent.zimuShell?.folder().catch(e=>showToast(e.message))
$('placeSet').onclick=()=>parent.zimuShell?.place(document.querySelector('.placeRow').getBoundingClientRect())
// 每次保存，顺手把排好版的剧本交给成果文件夹
{
 let last='';const paper=()=>{if(draftId==='demo'||!drafts[draftId])return;const text=workingManuscript(),key=draftId+text;if(key===last)return;last=key;return desk.call('studio','paper',{script:draftId,text}).catch(()=>{last=''})}
 const keep=saveDraft;saveDraft=async(...a)=>{const ok=await keep(...a);if(ok)await paper();return ok}
 const flush=window.flushWorkbenchDraft;window.flushWorkbenchDraft=async(...a)=>{const ok=await flush(...a);if(ok)await paper();return ok}
}
