'use strict'
// ---- 剧本讨论：先写想法，再和 AI 一场一场聊；入选剧本：手改，转成分镜 ----
// blank：这个项目还没有分镜时，记着项目名；页面上不显示任何别的剧本
const Story={pid:null,data:null,blank:null}
{
 const talk=$('talk'),picked=$('picked'),none=$('noBoards'),shell=()=>parent!==window?parent.zimuShell:null,pidNow=()=>parent!==window&&parent.zimuPreview?.id()||null
 const svg=(d,w=1.7)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+d+'"/></svg>'
 const WIDE='M14.500 4H20v5.500M20 4l-6 6M9.500 20H4v-5.500M4 20l6-6',NARROW='M20 10h-6V4M14 10l6-6M4 14h6v6M10 14l-6 6'
 const clock=at=>{const s=Math.max(0,Math.round(Date.now()/1000-at));return s<60?s+' 秒':Math.floor(s/60)+' 分 '+s%60+' 秒'}
 let turn=0,done=0,sending=0,open=null,seen='',stuck=true,spot=0
 const later=new Map(),timers=new Map() // 正在手改、还没存的字

 // 所有请求都从这里走：旧的回答晚到了，不会盖掉新的
 async function ask(op,more={},pid=S.pid){
  const n=++turn;if(op!=='load')sending++
  try{const r=await desk.call('talk',op,{id:pid,...more});if(pid===S.pid&&n>done){done=n;S.data=r;draw();place().catch(fail);if(r.undoToken){
    const token=r.undoToken
    window.zimuUndo.push({token,async run(){
     if(S.pid!==pid||sending||later.size){showToast('正在保存，请稍后撤销');return false}
     await ask('rewind',{token},pid)
    }})
   }}return r}
  finally{if(op!=='load')sending--}
 }
 const S=Story,fail=e=>showToast(e?.message||String(e)),waiting=()=>!!S.data&&(S.data.msgs.some(m=>m.state==='wait')||S.data.scenes.some(s=>s.board?.state==='wait'||s.fix?.state==='wait'))
 // 手改半秒后自动存；切换项目、退出软件前先存好
 function keep(key,op,more){const pid=S.pid;if(!pid)return;later.set(key,()=>ask(op,more,pid));clearTimeout(timers.get(key));timers.set(key,setTimeout(()=>save(key).catch(fail),500))}
 async function save(key){const run=later.get(key);if(!run)return;later.delete(key);clearTimeout(timers.get(key));try{await run()}catch(e){if(!later.has(key))later.set(key,run);throw e}}
 S.flush=async()=>{for(const key of [...later.keys()])await save(key)}
 const fit=el=>{el.style.height='auto';el.style.height=el.scrollHeight+2+'px'}
 const fill=(el,text)=>{if(el!==document.activeElement&&!later.has(el.dataset.key)&&el.value!==text)el.value=text}

 // ---- 剧本讨论 ----
 talk.innerHTML='<section class="brainstorm"><button type="button" class="brainHead" data-do="fold" aria-expanded="true" aria-controls="brainBody"><b>初期头脑风暴</b><span class="peek"></span>'+ico('down')+'</button><div id="brainBody"><div class="brainDoc"></div><div class="brainFoot"><span class="brainTools"><span class="sizes" role="group" aria-label="字号"><button type="button" data-do="smaller" title="字小一点" aria-label="字小一点">A−</button><button type="button" data-do="bigger" title="字大一点" aria-label="字大一点">A+</button></span><button type="button" class="wide" data-do="full">'+svg(WIDE)+'<span>全屏</span></button></span><button type="button" class="solid" data-do="start"></button></div></div></section><div id="chat" role="log" aria-label="剧本讨论"></div><form class="sayBox"><textarea rows="1" aria-label="说点什么" placeholder="说说哪里要改，或接着往下聊"></textarea><button class="solid sendIt" title="发送" aria-label="发送">'+ico('up')+'</button></form>'
 const brain=talk.querySelector('.brainstorm'),idea=richDoc(brain.querySelector('.brainDoc'),{label:'初期头脑风暴',placeholder:'把脑子里的想法都倒在这里：想讲什么故事、有哪些人、哪一幕最打动你、大概多长。想到哪写到哪，不用整理。',change:text=>{keep('brain','brain',{text});gate()}}),chat=$('chat'),box=talk.querySelector('.sayBox'),say=box.querySelector('textarea')
 const byDraft=()=>'talk.say.'+S.pid,remember=()=>{try{say.value?localStorage.setItem(byDraft(),say.value):localStorage.removeItem(byDraft())}catch{}}
 // 字号：记住上次调的；全屏：浮到最上层，不受外面布局限制
 const SIZES=[13,14.5,16,18,20,23,27]
 function size(step=0){
  let k=2;try{k=+(localStorage.getItem('talk.size')??2)}catch{}
  k=Math.max(0,Math.min(SIZES.length-1,(k||0)+step));brain.style.setProperty('--text-size',SIZES[k]+'px');brain.querySelector('[data-do=smaller]').disabled=!k;brain.querySelector('[data-do=bigger]').disabled=k===SIZES.length-1
  if(step)try{localStorage.setItem('talk.size',k)}catch{}
 }
 size();idea.set('')
 function full(on){
  if(on===brain.classList.contains('full'))return
  hideEditingTools();const at=idea.select(),b=brain.querySelector('.wide');brain.classList.toggle('full',on)
  if(on){brain.popover='manual';brain.showPopover()}else{brain.hidePopover();brain.removeAttribute('popover')}
  b.innerHTML=svg(on?NARROW:WIDE)+'<span>'+(on?'退出全屏':'全屏')+'</span>';idea.focus();idea.restore(at)
 }
 function sceneCard(m,last){
  const c=m.scene,now=S.data.scenes.find(s=>s.id===c.id),mine=now?.msg===m.id
  return '<section class="sceneCard'+(mine?' picked':'')+'"><header><b>第'+cn(c.no)+'场</b><span>'+esc(c.name)+'</span></header><div class="sceneText">'+esc(c.text)+'</div><footer>'
   +(mine?'<span class="isPicked">'+ico('check')+'已入选</span><button type="button" data-do="goPicked" data-scene="'+c.id+'">'+ico('pen')+'手改这一场</button>':'<button type="button" class="solid" data-do="pick" data-msg="'+m.id+'">'+ico('check')+'入选</button>'+(last?'<button type="button" data-do="other" data-no="'+c.no+'">'+ico('redraw')+'换一版</button>':''))+'</footer></section>'
 }
 const cn=n=>{const t='零一二三四五六七八九十';return n<=10?t[n]:n<20?'十'+t[n-10]:n<100?t[Math.floor(n/10)]+'十'+(n%10?t[n%10]:''):String(n)}
 function row(m,last){
  if(m.who==='me')return (m.kind==='brain'?'<small>初期头脑风暴</small><div class="words richText toastui-editor-contents">'+richHTML(m.text):'<div class="words">'+esc(m.text))+'</div>'
  const name='<small>'+esc(m.ai)+'</small>'
  if(m.state==='wait')return name+'<div class="writing"><i></i><i></i><i></i><span>正在写 · <time data-at="'+m.at+'">'+clock(m.at)+'</time></span><button type="button" data-do="stop">'+ico('stop')+'停止</button></div>'
  if(m.state==='bad')return name+'<div class="words bad">'+esc(m.why)+'</div><button type="button" data-do="again">'+ico('redraw')+'再试一次</button>'
  return name+(m.text?'<div class="words richText toastui-editor-contents">'+richHTML(m.text)+'</div>':'')+(m.scene?sceneCard(m,last):'')
 }
 // 「更新想法」只在想法真的改过之后才能点
 let sent='',same=null
 const moved=()=>{const v=idea.value.trim();return v!==sent&&v!==same}
 function gate(){const b=brain.querySelector('[data-do=start]'),fresh=!S.data?.msgs.length,wait=!!S.data?.msgs.some(m=>m.state==='wait'),still=!fresh&&!moved();b.disabled=wait||still;b.title=still&&!wait?'想法没有改动':''}
 function drawTalk(){
  const d=S.data;talk.classList.toggle('loading',!d&&!!S.pid);if(!d&&S.pid)return
  const msgs=d?.msgs||[],fresh=!msgs.length;if(open===null)open=fresh
  talk.classList.toggle('fresh',fresh);brain.classList.toggle('open',open);brain.querySelector('.brainHead').setAttribute('aria-expanded',open);$('brainBody').inert=!open
  if(!open&&brain.contains(document.activeElement)&&document.activeElement.closest('#brainBody')){document.activeElement.blur();hideEditingTools()}
  $('viewHint').textContent=fresh?'想到哪写到哪，自动保存':'回车发送，Shift + 回车换行 · 用左边选的模型聊'
  sent=msgs.findLast(m=>m.kind==='brain')?.text.trim()??'';if(!later.has('brain')&&!idea.focused){idea.set(d?.brain||'');same=(d?.brain||'').trim()===sent?idea.value.trim():null};brain.querySelector('.peek').textContent=open?'':plainWords(later.has('brain')?idea.value:d?.brain||'').replace(/\s+/g,' ').slice(0,160)
  iconText(brain.querySelector('[data-do=start]'),'chat',fresh?'开始讨论':'更新想法，继续聊');const wait=msgs.some(m=>m.state==='wait')
  box.querySelector('.sendIt').disabled=wait;gate()
  const lastScene=msgs.findLast(m=>m.scene),end=!wait&&!!d&&lastScene?.scene.no<=d.scenes.length&&msgs.some(m=>m.last&&m.scene&&d.scenes.some(s=>s.msg===m.id))
  const want=[...msgs.map(m=>[m.id,m.who+(m.kind==='pick'?' small':''),row(m,m===lastScene)]),...(end?[['end','end','<span>剧本齐了，一共 '+d.scenes.length+' 场。</span><button type="button" class="solid" data-do="goPicked">去入选剧本</button>']]:[])]
  const have=new Map([...chat.children].map(el=>[el.dataset.id,el])),near=stuck,was=spot
  want.forEach(([id,cls,html],n)=>{let el=have.get(id);have.delete(id);if(!el){el=document.createElement('article');el.dataset.id=id}el.className='msg '+cls;if(el._html!==html)el.innerHTML=el._html=html;if(chat.children[n]!==el)chat.insertBefore(el,chat.children[n]||null)})
  for(const el of have.values())el.remove()
  const tail=want.at(-1)?.[0]+'|'+msgs.at(-1)?.state
  if(tail!==seen){ // 有新内容：长回复从头看起，短的滚到底；正在往上翻旧内容时不打扰
   const first=!seen,el=[...chat.children].findLast(x=>x.classList.contains('ai'));if(first||near)chat.scrollTop=!first&&msgs.at(-1)?.state==='ok'&&el&&el.offsetHeight>chat.clientHeight-20?el.offsetTop-12:chat.scrollHeight;spot=chat.scrollTop
   seen=tail
  }else chat.scrollTop=was
 }
 chat.onscroll=()=>{if(!chat.clientHeight)return;spot=chat.scrollTop;stuck=chat.scrollHeight-chat.scrollTop-chat.clientHeight<140}

 // ---- 入选剧本 ----
 const linked=id=>S.blank?-1:p.groups.findIndex(g=>g.from===id),stateOf=s=>{const g=linked(s.id);return s.board?.state==='wait'?'wait':s.board?.state==='bad'?'bad':g<0?'none':p.groups[g].sign===s.sign?'ok':'old'}
 picked.innerHTML='<div class="pickHead"><input class="filmName" data-key="title" aria-label="片名" placeholder="片名"><span class="count"></span><button type="button" data-do="add">'+ico('pen')+'手写一场</button><button type="button" class="solid" data-do="boards"></button></div><div class="scenes"></div>'+vacant('script','还没有入选的场次','在「剧本讨论」里点「入选」，那一场就会放到这里。也可以自己手写。','<button type="button" class="solid" data-do="goTalk">去剧本讨论</button><button type="button" data-do="add">'+ico('pen')+'手写一场</button>')
 const list=picked.querySelector('.scenes'),film=picked.querySelector('.filmName')
 function note(s){
  const k=stateOf(s),g=linked(s.id),busy=s.fix?.state==='wait',tools=k==='wait'?'':(s.old&&!busy?'<button type="button" class="undoIcon" data-do="unswap" title="撤回到上一版（再点一次换回来）" aria-label="撤回到上一版">'+ico('undo')+'</button>':'')+'<button type="button" data-do="polish" title="AI 看完整部剧本，只改这一场"'+(busy?' disabled':'')+'>'+ico('spark')+'AI再润色</button>'
  return {wait:'<span class="writing"><i></i><i></i><i></i><span>正在拆分镜 · <time data-at="'+s.board?.at+'">'+clock(s.board?.at)+'</time></span></span>',bad:'<span class="bad">'+esc(s.board?.why)+'</span>'+tools+'<button type="button" data-do="board">'+ico('toBoard')+'转成分镜</button>',none:tools+'<button type="button" data-do="board">'+ico('toBoard')+'转成分镜</button>',
   old:'<span>改过了，分镜还是旧的</span>'+tools+'<button type="button" data-do="board">'+ico('toBoard')+'转成分镜</button>',ok:tools+'<span class="isPicked">'+ico('check')+'已转成分镜 · '+(g<0?0:p.shots.filter(x=>x.group===g).length)+' 镜</span>'}[k]
 }
 // 一场戏的结构是固定的：第几场、场次名、内外景、地点、日夜各占一格，只有正文能随便打字。
 // 存的还是一份完整的文字，第一行「内景｜地点｜夜」由这几格拼出来，AI、分镜和导出都照旧能读
 const fixing=new Map() // 正在写「想怎么改」的场次，还没发出去
 function drawFix(el,s){
  const box=el.querySelector('.fix'),f=s.fix,k=fixing.has(s.id)?'write':f?.state||'';box.hidden=!k;el.classList.toggle('changing',k==='wait')
  for(const x of el.querySelectorAll('[data-part],.setting button'))x.tagName==='BUTTON'?x.disabled=k==='wait':x.readOnly=k==='wait'
  const html={write:'<textarea rows="2" maxlength="6000" aria-label="这一场想怎么改" placeholder="想怎么改？比如：加一段，让他先在门口犹豫一下。想法已经写在下面的正文里，就留空"></textarea><button type="button" data-do="unfix">取消</button><button type="button" class="solid" data-do="fixIt">'+ico('spark')+'开始润色</button>'
   ,wait:'<span class="writing"><i></i><i></i><i></i><span>'+esc(f?.ai||'')+' 正在通读全剧、润色这一场 · <time data-at="'+f?.at+'">'+clock(f?.at)+'</time></span></span><button type="button" data-do="unfix">'+ico('stop')+'停止</button>'
   ,bad:'<p class="bad">'+esc(f?.why)+'</p><button type="button" data-do="unfix">收起</button><button type="button" data-do="fixAgain">'+ico('redraw')+'再试一次</button>'
   ,ok:'<div class="fixSay richText toastui-editor-contents">'+richHTML('**改好了**　'+(f?.say||''))+'</div><button type="button" data-do="unfix">知道了</button>'}[k]||''
  if(box._html!==html){box.innerHTML=box._html=html;const t=box.querySelector('textarea');if(t){t.value=fixing.get(s.id)||'';t.oninput=()=>{fixing.set(s.id,t.value);fit(t)};t.onkeydown=e=>{if(enter(e)&&!e.shiftKey){e.preventDefault();act.fixIt(t).catch(fail)}else if(e.key==='Escape'&&!e.isComposing){e.stopPropagation();act.unfix(t).catch(fail)}};fit(t)}}
 }
 const NEW='写新地点…',UNSET={inout:'内景 / 外景',place:'选择地点',light:'日 / 夜'}
 function split(text){
  const lines=text.trimStart().split('\n'),a=lines[0].split(/[｜|]/).map(x=>x.trim()),none={inout:'',place:'',light:'',body:text}
  if(a.length<2||!a.some(x=>scenePlaces.includes(x)||sceneLights.includes(x)))return none
  const inout=scenePlaces.includes(a[0])||a.length>2?a.shift():'',light=sceneLights.includes(a.at(-1))||a.length>1?a.pop():'',place=a.join('｜')
  return {inout,place:place==='地点'?'':place,light,body:lines.slice(1).join('\n').replace(/^\s*\n/,'')}
 }
 const joined=el=>{const v=k=>el.querySelector('[data-set='+k+']').dataset.now||'',body=el.querySelector('[data-part=text]').value;return v('inout')||v('place')||v('light')?[v('inout'),v('place')||'地点',v('light')].filter(Boolean).join('｜')+'\n\n'+body:body}
 const keepText=el=>keep('text:'+el.dataset.scene,'scene',{scene:el.dataset.scene,text:joined(el)})
 function choices(el,k,now){ // 现在的值不在选项里（比如「深夜」）也照样显示，不会被悄悄改掉
  const box=el.querySelector('[data-set='+k+']'),all=k==='place'?[...new Set([...(S.data?.scenes||[]).map(s=>split(s.text).place),...(S.blank?[]:p.groups.map(g=>g.place||''))])].filter(Boolean):k==='inout'?scenePlaces:sceneLights
  const rows=[...(now?[]:['']),...(now&&!all.includes(now)?[now]:[]),...all,...(k==='place'?[NEW]:[])],sign=now+'|'+rows.join('|');if(box.nextElementSibling?.ariaExpanded==='true')return void setTimeout(()=>{if(el.isConnected)drawPicked()},400) // 菜单正开着，换了选项会点错，关上再更新
  box.dataset.now=now;if(box._sign===sign)return;box._sign=sign
  box.replaceChildren(...rows.map(v=>{const o=new Option(v||UNSET[k],v,false,v===now);o.disabled=!v;return o}));box.value=now;workbenchMenus.sync(box);box.nextElementSibling.classList.toggle('unset',!now)
 }
 function writePlace(el){ // 新地点：临时变成输入框，回车或点别处就定下来；空着等于没改
  const box=el.querySelector('[data-set=place]'),b=box.nextElementSibling,was=box.dataset.now,i=document.createElement('input');let over=false
  i.className='newPlace';i.value=was;i.maxLength=30;i.placeholder='比如：老街面馆';i.setAttribute('aria-label','新地点');b.hidden=true;b.after(i);i.focus();i.select()
  const end=ok=>{if(over)return;over=true;const v=ok?i.value.replace(/[｜|\s]+/g,' ').trim():'';i.remove();b.hidden=false;box._sign='';choices(el,'place',v||was);if(v&&v!==was)keepText(el)}
  i.onblur=()=>end(true);i.onkeydown=e=>{if(e.isComposing||e.keyCode===229)return;if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();e.stopPropagation();end(e.key==='Enter');b.focus()}}
 }
 // 还没有分镜时，「分镜表」和「分镜轨道」里那块空白说清楚现在到哪了
 function drawNone(){
  const rows=S.data?.scenes||[],busy=rows.some(x=>stateOf(x)==='wait'),toGo=!busy&&rows.length>0;none.querySelector('b').textContent=busy?'正在拆分镜':'还没有分镜';none.querySelector('p').textContent=busy?'大约 1 分钟，写好会自动出现在这里。':toGo?'剧本已经有了，点「全部转成分镜」，就会出现在这里。':'剧本一场一场定下来以后，在「入选剧本」里点「全部转成分镜」，就会出现在这里。';const jump=none.querySelector('button');jump.hidden=busy;jump.dataset.do=toGo?'goPicked':'goTalk';jump.textContent=toGo?'去入选剧本':'去剧本讨论'
 }
 function drawPicked(){
  picked.classList.toggle('loading',!S.data&&!!S.pid);if(!S.data&&S.pid)return
  const rows=S.data?.scenes||[],todo=rows.filter(s=>['none','old','bad'].includes(stateOf(s)));picked.classList.toggle('none',!rows.length)
  fill(film,S.data?.title||'');picked.querySelector('.count').textContent=rows.length?'共 '+rows.length+' 场':'';const all=picked.querySelector('.pickHead [data-do=boards]');all.disabled=!todo.length;const done=rows.length&&!todo.length&&!waiting();iconText(all,done?'check':'toBoard',done?'都转好了':'全部转成分镜')
  const have=new Map([...list.children].map(el=>[el.dataset.scene,el]))
  rows.forEach((s,n)=>{
   let el=have.get(s.id);have.delete(s.id)
   if(!el){el=document.createElement('article');el.dataset.scene=s.id;el.innerHTML='<header><b></b><input data-key="name:'+s.id+'" data-part="name" aria-label="场次名" placeholder="场次名"><span class="state"></span><button type="button" class="more" data-do="more" title="更多操作" aria-label="更多操作">⋯</button></header><div class="setting">'+[['inout','内景还是外景'],['place','地点'],['light','白天还是晚上']].map(([k,t])=>'<select id="'+k+'-'+s.id+'" data-set="'+k+'" aria-label="'+t+'"></select>').join('')+'</div><div class="fix" hidden></div><textarea data-key="text:'+s.id+'" data-part="text" aria-label="剧本正文" placeholder="写这一场发生了什么：谁在做什么，说了什么。" spellcheck="false"></textarea>'}
   if(list.children[n]!==el)list.insertBefore(el,list.children[n]||null)
   el.querySelector('b').textContent=s.label;fill(el.querySelector('input'),s.name);const t=el.querySelector('[data-part=text]'),before=t.value,was=split(s.text);if(!later.has('text:'+s.id)&&!el.querySelector('.newPlace'))for(const k of ['inout','place','light'])choices(el,k,was[k]);fill(t,was.body);if(t.value!==before||!t.style.height)fit(t);drawFix(el,s)
   const st=el.querySelector('.state'),html=note(s);if(st._html!==html)st.innerHTML=st._html=html
  })
  for(const el of have.values())el.remove()
 }
 let wide=0;new ResizeObserver(()=>requestAnimationFrame(()=>{if(list.clientWidth!==wide){wide=list.clientWidth;if(wide)for(const t of list.querySelectorAll('textarea'))fit(t)}})).observe(list)

 // ---- 分镜写好了，放进「分镜表」和「分镜轨道」 ----
 let placing=false
 const head=s=>s.label+(s.name?' '+s.name:'')
 function parts(s){ // 一场拆好的文字，读成镜头；第一行的「内景｜地点｜夜」就是这一场的基础信息
  const next=loadProject('# '+(S.data.title||S.blank||'剧本')+'\n\n## '+head(s)+'\n'+s.board.text,'剧本'),g=next.groups[0],set=split(s.text)
  if(sceneLights.includes(set.light))g.light=set.light;if(scenePlaces.includes(set.inout))g.inout=set.inout;if(set.place&&!g.place)g.place=set.place
  g.name=head(s);g.from=s.id;g.sign=s.board.sign;return {g,shots:next.shots}
 }
 function about(ready,intro=''){ // 人物、场景、道具介绍：已经有的不动，新出现的补在后面
  const out=intro.split('\n');for(const [label,key] of [['人物','people'],['场景','places'],['道具','props']]){
   const at=out.findIndex(l=>l.startsWith(label+'：')),names=new Set(at<0?[]:out[at].slice(3).split('；').map(x=>x.split(/[，,]/)[0].trim().replace(/[。.]$/,''))),add=[]
   for(const s of ready)for(const x of s.board[key]||[]){const n=x.name.trim();if(n&&!names.has(n)){names.add(n);add.push(n+'，'+x.about.trim().replace(/[。；;\s]+$/,'').replaceAll('；','，').replaceAll('\n',' '))}}
   if(add.length)at<0?out.push(label+'：'+add.join('；')+'。'):out[at]=out[at].replace(/[。\s]*$/,'')+'；'+add.join('；')+'。'
  }
  return out.filter((l,n)=>l.trim()||n).join('\n').trim()
 }
 // 场次的前后和编号，跟着入选剧本走；不是从这里来的场次原地不动
 function align(){
  const rows=S.data.scenes,old=p.groups,slots=old.map((g,n)=>g.from&&rows.some(s=>s.id===g.from)?n:-1).filter(n=>n>=0),sorted=slots.map(n=>old[n]).sort((a,b)=>rows.findIndex(s=>s.id===a.from)-rows.findIndex(s=>s.id===b.from)),next=[...old]
  slots.forEach((n,k)=>{next[n]=sorted[k];const s=rows.find(s=>s.id===sorted[k].from);sorted[k].name=/^第[零一二三四五六七八九十\d]{1,4}场/.test(sorted[k].name)?sorted[k].name.replace(/^第[零一二三四五六七八九十\d]{1,4}场/,s.label):sorted[k].name})
  const to=old.map(g=>next.indexOf(g));for(const s of p.shots)s.group=to[s.group];p.groups=next;p.shots.sort((a,b)=>a.group-b.group)
 }
 const outOfOrder=()=>{if(S.blank||!S.data)return false;const at=p.groups.filter(g=>g.from).map(g=>S.data.scenes.findIndex(s=>s.id===g.from)).filter(n=>n>=0);return at.some((n,k)=>k&&n<at[k-1])}
 async function place(){
  const d=S.data,pid=S.pid,ready=d?.scenes.filter(s=>s.board?.state==='ok')||[];if(placing||sending||!ready.length||d.scenes.some(s=>s.board?.state==='wait'))return
  const own=shell()?.script(pid);if(own?own!==draftId||S.blank:!S.blank)return // 页面还没换到这个项目
  placing=true;const names=ready.map(s=>s.label).join('、')
  try{
   if(S.blank){
    const got=ready.map(parts),next=loadProject('# '+(d.title||S.blank)+'\n\n## 场\n'+ready[0].board.text,'剧本');next.title=d.title||S.blank;next.intro=about(ready);next.groups=got.map(x=>x.g);next.shots=got.flatMap((x,k)=>x.shots.map(s=>Object.assign(s,{group:k})));next.shots.forEach((s,k)=>{s.id=fmt(k+1)});next.sourceText=''
    applyProject(next,'work-'+Date.now()+'-'+Math.random().toString(36).slice(2,7));if(!await saveDraft(false))throw Error('分镜写好了，但没有保存成功，稍后会再试。');await shell()?.own(pid,draftId);showToast(names+'已转成分镜，在「分镜表」和「分镜轨道」里看。')
   }else{
    const swap=localStorage.getItem('talk.swap.'+pid);p.intro=about(ready,p.intro||'')
    reshape(()=>{
     if(swap){const keepers=p.groups.map((g,n)=>d.scenes.some(s=>s.id===g.from));p.shots=p.shots.filter(s=>keepers[s.group])}
     const fresh=[]
     for(const s of ready){
      const {g,shots}=parts(s);let n=p.groups.findIndex(x=>x.from===s.id),at
      if(n>=0){at=p.shots.findIndex(x=>x.group===n);if(at<0)at=p.shots.length;p.shots=p.shots.filter(x=>x.group!==n);p.groups[n]=g}
      else{const i=d.scenes.indexOf(s),prev=d.scenes.slice(0,i).findLast(x=>linked(x.id)>=0),after=d.scenes.slice(i+1).find(x=>linked(x.id)>=0);n=prev?linked(prev.id)+1:after?linked(after.id):p.groups.length;for(const x of p.shots)if(x.group>=n)x.group++;p.groups.splice(n,0,g);at=p.shots.findIndex(x=>x.group>n);if(at<0)at=p.shots.length}
      for(const x of shots)x.group=n;p.shots.splice(at,0,...shots);fresh.push(...shots)
     }
     align();return {next:fresh[0],fresh}
    },()=>names+'已转成分镜，不满意可以在「分镜表」里点「撤销」')
    if(!await saveDraft(false))throw Error('分镜写好了，但没有保存成功，请稍后再试。');localStorage.removeItem('talk.swap.'+pid)
   }
   await ask('taken',{scenes:ready.map(s=>s.id)},pid)
  }finally{placing=false;drawPicked()}
 }
 async function toBoards(ids,at){
  if(!ids.length)return;await S.flush();const go=async swap=>{try{swap?localStorage.setItem('talk.swap.'+S.pid,'1'):localStorage.removeItem('talk.swap.'+S.pid)}catch{}await ask('boards',{scenes:ids})}
  // 项目里本来就有别处来的分镜：先问清楚放哪
  if(!S.blank&&!p.groups.some(g=>g.from)&&p.shots.length)return window.rightMenu.open(at.left,at.bottom+4,'这个项目已经有 '+p.shots.length+' 镜',[{text:'接在现有分镜后面',run:()=>go(false).catch(fail)},{text:'换掉现有分镜（可以撤销）',run:()=>go(true).catch(fail)}])
  await go(false)
 }

 // ---- 点按 ----
 const act={
  fold(){open=!open;drawTalk();if(open)idea.focus()},
  async start(){
   if(brain.querySelector('[data-do=start]').disabled)return
   const text=idea.value.trim();if(text.length<2){showToast('先写几句想法。');idea.focus();return}
   if(!S.pid){S.pid=await shell()?.begin(text.replace(/\s+/g,' ').slice(0,12));if(!S.pid)return}
   later.delete('brain');clearTimeout(timers.get('brain'));stuck=true;full(false);await ask('start',{text});open=false;document.activeElement?.blur();drawTalk()
  },
  smaller:()=>size(-1),bigger:()=>size(1),full:()=>full(!brain.classList.contains('full')),
  stop:()=>ask('stop'),again:()=>{stuck=true;return ask('again')},
  async pick(b){b.disabled=true;stuck=true;const n=S.data.scenes.length,r=await ask('pick',{msg:b.dataset.msg});showToast(r.scenes.length>n?'已放进「入选剧本」':'已换成这一版')},
  other:b=>{stuck=true;return ask('send',{text:'第'+cn(+b.dataset.no)+'场换一版，换个完全不同的写法。'})},
  goPicked(b){go('picked');const el=list.querySelector('[data-scene="'+b.dataset.scene+'"]');if(el){el.scrollIntoView({block:'start'});el.querySelector('[data-part=text]').focus({preventScroll:true})}},goTalk(){go('talk')},
  async add(b,at){await S.flush();const r=await ask('add',at==null?{}:{at}),el=list.children[at??r.scenes.length-1];el?.scrollIntoView({block:'center'});el?.querySelector('input').select()},
  board:b=>toBoards([b.closest('[data-scene]').dataset.scene],b.getBoundingClientRect()),
  boards:b=>toBoards(S.data.scenes.filter(s=>['none','old','bad'].includes(stateOf(s))).map(s=>s.id),b.getBoundingClientRect()),
  more(b){
   const id=b.closest('[data-scene]').dataset.scene,rows=S.data.scenes,n=rows.findIndex(s=>s.id===id),s=rows[n],r=b.getBoundingClientRect(),run=(op,more)=>async()=>{try{await S.flush();await ask(op,{scene:id,...more});if(op==='move'&&outOfOrder()){reshape(()=>{const now=p.shots[selected];align();return {next:now}},()=>'已移动，分镜的顺序也跟着换了');saveDraft(false)}if(op==='drop')showToast('已删除'+s.label+'，点最下面的「找回删掉的」可以恢复'+(linked(id)>=0?'。它的分镜还留着':''))}catch(e){fail(e)}}
   window.rightMenu.open(r.right-184,r.bottom+4,s.label+'　'+s.name,[...(stateOf(s)==='ok'?[{text:'重新转成分镜',run:()=>toBoards([id],r).catch(fail)},'-']:[]),{text:'向前加一场',run:()=>act.add(null,n).catch(fail)},{text:'向后加一场',run:()=>act.add(null,n+1).catch(fail)},n>0&&{text:'往前挪',run:run('move',{step:-1})},n<rows.length-1&&{text:'往后挪',run:run('move',{step:1})},'-',{text:'删除这一场',warn:true,run:run('drop')}])
  },
  back:()=>ask('back'),
  polish(b){const id=b.closest('[data-scene]').dataset.scene;if(!fixing.has(id))return openFix(id);if(!fixing.get(id).trim()){fixing.delete(id);return drawPicked()}list.querySelector('[data-scene="'+id+'"] .fix textarea').focus()},
  async fixIt(b){
   const id=b.closest('[data-scene]').dataset.scene,text=(fixing.get(id)||'').trim()
   document.activeElement?.blur();await S.flush();fixing.delete(id);try{await ask('fix',{scene:id,text})}catch(e){fixing.set(id,text);drawPicked();throw e}
  },
  async unfix(b){const id=b.closest('[data-scene]').dataset.scene;if(fixing.delete(id)&&!S.data.scenes.find(s=>s.id===id)?.fix)return drawPicked();await ask('unfix',{scene:id})},
  async fixAgain(b){const id=b.closest('[data-scene]').dataset.scene;openFix(id,S.data.scenes.find(s=>s.id===id).fix?.want||'')},
  async unswap(b){await S.flush();await ask('swap',{scene:b.closest('[data-scene]').dataset.scene});showToast('已换成另一版，再点一次箭头换回来')}
 }
 // 粘贴与文件导入都用同一次项目保存，不触发聊天或拆镜任务。
 S.importScript=async(pid,text,filename)=>{
  await follow()
  if(!pid||S.pid!==pid||pidNow()!==pid)throw Error('项目已切换，请回到原项目导入。')
  await S.flush()
  if(pid!==pidNow()||S.pid!==pid)throw Error('项目已切换，请回到原项目导入。')
  const before=S.data||await ask('load',{},pid)
  if(pid!==pidNow()||S.pid!==pid)throw Error('项目已切换，请回到原项目导入。')
  const result=await ask('importScript',{text,filename},pid)
  if(S.pid!==pid||pidNow()!==pid)return
  go('picked')
  const added=result.scenes.length-before.scenes.length
  if(!before.scenes.length)picked.scrollTop=0
  else list.children[before.scenes.length]?.scrollIntoView({block:'start'})
  showToast('已将'+added+'场剧本'+(before.scenes.length?'追加到':'放入')+'「入选剧本」')
 }
 const go=v=>document.querySelector('[data-view='+v+']').click()
 function openFix(id,text=''){if(!fixing.has(id))fixing.set(id,text);drawPicked();const box=list.querySelector('[data-scene="'+id+'"] .fix');box.scrollIntoView({block:'nearest',behavior:'smooth'});box.querySelector('textarea')?.focus({preventScroll:true})}
 for(const el of [talk,picked,none])el.addEventListener('click',e=>{const b=e.target.closest('[data-do]');if(b&&!b.disabled)Promise.resolve(act[b.dataset.do]?.(b)).catch(x=>{if(b.isConnected)b.disabled=false;fail(x)})})
 const grow=()=>{say.style.height='auto';say.style.height=Math.min(170,say.scrollHeight)+'px'}
 say.oninput=()=>{grow();remember()}
 const enter=e=>e.key==='Enter'&&!e.isComposing&&e.keyCode!==229 // 输入法选字的回车不算
 say.onkeydown=e=>{if(enter(e)&&!e.shiftKey){e.preventDefault();box.requestSubmit()}}
 brain.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing&&e.keyCode!==229&&brain.classList.contains('full')){e.preventDefault();e.stopPropagation();full(false)}})
 idea.surface.addEventListener('keydown',e=>{if(enter(e)&&e.metaKey){e.preventDefault();e.stopPropagation();act.start().catch(fail)}},true);watchWritingArea(idea.area)
 box.onsubmit=async e=>{e.preventDefault();const text=say.value.trim();if(!text||S.data?.msgs.some(m=>m.state==='wait'))return;say.value='';grow();stuck=true;try{await S.flush();await ask('send',{text});remember()}catch(x){if(!say.value){say.value=text;grow()}fail(x)}}
 film.oninput=()=>keep('title','title',{text:film.value})
 list.addEventListener('input',e=>{const el=e.target,id=el.closest('[data-scene]')?.dataset.scene;if(!id)return;if(el.dataset.part==='text'){fit(el);keepText(el.closest('article'))}else if(el.dataset.part==='name'&&el.value.trim())keep(el.dataset.key,'scene',{scene:id,name:el.value})})
 list.addEventListener('change',e=>{const el=e.target,k=el.dataset.set;if(!k)return;const card=el.closest('article');if(el.value===NEW){el.value=el.dataset.now;workbenchMenus.sync(el);return writePlace(card)}el.dataset.now=el.value;el.nextElementSibling.classList.remove('unset');keepText(card)})
 list.addEventListener('focusout',e=>{const el=e.target;if(el.dataset.part==='name'&&!el.value.trim())el.value=S.data?.scenes.find(s=>s.id===el.closest('article').dataset.scene)?.name||''}) // 场次名不留空，清空了就还原

 // ---- 换项目、换标签 ----
 const lost=document.createElement('button');lost.type='button';lost.className='lost';lost.dataset.do='back';lost.textContent='找回删掉的';picked.append(lost)
 function draw(){drawNone();if(view==='talk')drawTalk();if(view==='picked'){drawPicked();lost.hidden=!S.data?.gone}}
 S.show=draw
 async function follow(){
  window.closeForeignImport?.();const pid=pidNow();if(pid===S.pid)return
  full(false);const old=S.flush();S.pid=pid;S.data=null;open=null;fixing.clear();same=null;seen='';stuck=true;done=turn;chat.replaceChildren();list.replaceChildren();idea.set('');film.value='';say.value=(()=>{try{return localStorage.getItem(byDraft())||''}catch{return ''}})()
  draw();grow();await old.catch(fail);if(pid)await ask('load')
 }
 S.follow=follow
 setInterval(()=>{
  follow().catch(fail);if(S.pid&&!S.data&&!sending)ask('load').catch(()=>{});else if(S.data&&waiting()&&!sending)ask('load').catch(()=>{})
  else if(S.data?.scenes.some(s=>s.board?.state==='ok'))place().catch(fail)
  for(const t of document.querySelectorAll('#talk time,#picked time')){const s=clock(+t.dataset.at);if(t.textContent!==s)t.textContent=s}
 },1000)

 // 还没有分镜的项目：底下垫一份示例，但不显示、不保存、不算数
 const put=applyProject,store=saveDraft,line=status
 applyProject=(...a)=>{S.blank=null;put(...a);follow().catch(fail)}
 saveDraft=async(...a)=>S.blank?true:store(...a)
 status=()=>{line();for(const id of ['exportBtn','drawBoards'])$(id).disabled=!!S.blank;if(S.blank){$('meta').textContent='还没有分镜';$('status').textContent='';$('meta').title=$('meta').textContent}Rough.face()}
 S.empty=name=>{if(S.blank===name)return;const next=demoProject();next.title=name;put(next,'demo','示例');S.blank=name;dirty=false;clearTimeout(saveTimer);if(view!=='talk'&&view!=='picked')view='talk';render(false);follow().catch(fail)}
 const flush=window.flushWorkbenchDraft;window.flushWorkbenchDraft=async(...a)=>{await S.flush().catch(fail);return flush(...a)}
 drawView()
}
