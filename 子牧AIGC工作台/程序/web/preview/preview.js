'use strict'
// 预演：剧本 → 黑白草稿分镜 → 粗剪。分镜由 AI 一次画一整张，切开后按时长连起来；播放、剪辑、生成视频都在本机，不花额度。
const $=s=>document.querySelector(s),view=$('#view'),X=view.getContext('2d')
const SIZES=[['远景','人很小'],['全景','全身'],['中全景','到膝盖'],['中景','到腰'],['中近景','到胸口'],['近景','到肩膀'],['特写','整张脸'],['大特写','局部']]
const TALL={远景:.34,全景:.84,中全景:1.22,中景:1.62,中近景:2.25,近景:3.1,特写:4.5,大特写:7.6} // 整个人有几个画面高，镜内景别变化时按它推算放大多少
const MOVES=Object.entries(moveTips)
const FRAMES={'16:9':[1280,720],'9:16':[720,1280],'4:3':[1280,960],'1:1':[1024,1024],'21:9':[1680,720]} // 和后台 studio.py 的 SHAPES 一致
const JOINS=[['cut','直接切过去','直切'],['mix','两个画面慢慢融在一起','叠化'],['black','先黑一下再出来','黑场']]
const block=(x,w,k)=>'<rect class="'+k+'" x="'+x+'" y="14" width="'+w+'" height="26" rx="5"/>',JOIN={cut:block(9,38,'a')+block(49,38,'b'),mix:block(9,50,'a')+block(37,50,'b')+'<path d="M39 38 57 16"/>',black:block(9,29,'a')+block(40,16,'k')+block(58,29,'b')}
const joinIcon=v=>'<svg class="art join" viewBox="0 6 96 42" aria-hidden="true">'+JOIN[v]+'</svg>',ART={join:joinIcon,motion:moveIcon,size:sizeIcon}
let data={shots:[],title:''},shots=[],clips=[],W=1280,H=720,at=0,playing=false,last=0,sel=0,rec=null,show={subs:true,info:true,voice:false},past=[],spoken=-1
const host=()=>parent.zimuPreview,script=()=>host().script()
const toast=t=>{const e=$('#toast');e.textContent=t;e.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>e.hidden=true,5200)}
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),mix=(a,b,t)=>a+(b-a)*t,ease=t=>t*t*(3-2*t),tenth=n=>Math.round(n*10)/10
const safe=t=>String(t??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))
const pics=new Map()
function pic(key){ // 图片只载一次
 if(!key)return null
 let e=pics.get(key);if(e)return e.ok?e.img:null
 const img=new Image();e={img,ok:false};pics.set(key,e)
 e.done=new Promise(r=>{img.onload=()=>{e.ok=true;r()};img.onerror=()=>{pics.delete(key);r()}});img.src='/script/board/'+key;return null
}

// ---- 剧本里的镜头 → 时间线上的一段一段 ----
function read(){
 data=script().preview()
 shots=data.shots.map((s,n)=>({...s,n,sec:clamp(+s.sec||4,.3,600),size:s.size||'中景',motion:s.motion||'固定',line:[...String(s.sound).matchAll(/([^\s：:，。“”「」]{1,8})[：:]\s*[“"「]([^”"」]+)[”"」]/g)].map(m=>({who:m[1].replace(/^台词/,''),say:m[2]}))}))
 const by=new Map(shots.map(s=>[s.u,s]));clips=(data.cut?.clips||[]).filter(c=>by.has(c.u)).map(c=>({...c}))
 // 剧本新加的镜头，接在它前一镜的后面
 shots.forEach((s,n)=>{if(clips.some(c=>c.u===s.u))return;const before=shots[n-1],k=before?clips.findLastIndex(c=>c.u===before.u):-1;clips.splice(k+1,0,{u:s.u})})
 // 拆开的几段加起来等于剧本里的秒数；剧本那边改过，就按比例跟着变
 for(const s of shots){const own=clips.filter(c=>c.u===s.u);if(own.length===1)own[0].sec=s.sec;else{const sum=own.reduce((n,c)=>n+(c.sec||0),0);if(!own.every(c=>c.sec>0))own.forEach(c=>c.sec=s.sec/own.length);else if(Math.abs(sum-s.sec)>.051)own.forEach(c=>c.sec*=s.sec/sum)}}
 clips.forEach(c=>c.s=by.get(c.u))
}
const plain=()=>clips.map(({s,...c})=>c)
const save=()=>script().cut({clips:plain(),show})
const note=()=>{past.push(JSON.stringify({clips:plain(),looks:shots.map(s=>script().look(s.i)),sel}));if(past.length>60)past.shift();$('#undo').disabled=false} // 每次改之前记一份，能撤销
function change(run){
 note()
 const c=clips[sel],from=begin(sel),f=c?clamp((at-from)/c.sec,0,.98):0;const put=run(c);save();strip();if(clips[sel])at=typeof put==='number'?put:begin(sel)+f*(clips[sel].off?0:clips[sel].sec)
}
function undo(){
 const was=JSON.parse(past.pop()||'null');$('#undo').disabled=!past.length;if(!was)return
 was.looks.forEach((v,n)=>{if(shots[n]&&script().look(shots[n].i)!==v)script().relook(shots[n].i,v)});script().cut({clips:was.clips,show});read();sel=Math.min(was.sel,clips.length-1);strip();at=begin(sel)
}
function setSec(c,sec){ // 改这一段；剧本里的秒数是这一镜各段之和
 c.sec=Math.max(.3,tenth(sec));const s=c.s;s.sec=tenth(clips.filter(x=>x.u===c.u).reduce((n,x)=>n+x.sec,0));script().tweak(s.i,'sec',s.sec)
}

// ---- 画 ----
function wrap(g,t,max){const out=[];let line='';for(const ch of t){if(ch==='\n'||g.measureText(line+ch).width>max){out.push(line);line=ch==='\n'?'':ch}else line+=ch}if(line)out.push(line);return out}
const FONT='-apple-system,"PingFang SC"'
function card(g,s,w,h){ // 还没有分镜的镜头，先放一张文字卡，节奏照样能看
 const u=Math.min(w,h)/720;g.fillStyle=s.card?'#0b0b0d':'#fff';g.fillRect(0,0,w,h);g.textAlign='center';g.fillStyle=s.card?'#fff':'#111'
 g.font='700 '+44*u+'px '+FONT;const name=wrap(g,s.title,w*.8).slice(0,2);let y=h*.42;for(const l of name){g.fillText(l,w/2,y);y+=56*u}
 if(s.card)return
 g.fillStyle='#8a8a90';g.font='600 '+24*u+'px '+FONT;g.fillText('第 '+(s.n+1)+' 镜',w/2,h*.42-74*u);g.font='400 '+25*u+'px '+FONT;g.fillStyle='#55555c';for(const l of wrap(g,(s.text||s.sound).replace(/\s+/g,' '),w*.72).slice(0,4)){g.fillText(l,w/2,y+12*u);y+=38*u}
}
function picture(g,c,t,w,h){ // t：这一段演到哪（0 到 1）
 const s=c.s,img=pic(s.boards[0]),e=ease(t),m=s.motion;g.save();g.beginPath();g.rect(0,0,w,h);g.clip();g.fillStyle='#fff';g.fillRect(0,0,w,h);g.imageSmoothingQuality='high'
 if(!img||s.card){card(g,s,w,h);g.restore();return}
 let z=1,x=0,y=0;const path=(s.path||[]).filter(Boolean),k=path.length>1?clamp(TALL[path.at(-1)]/TALL[path[0]],.5,2):1
 if(k!==1)z=k>1?mix(1,k,e):mix(1/k,1,e)
 // 自定义的几种动法按先后各演一段，前一段演完的样子接着往下走
 const steps=moveSteps(m);if(!steps.length&&m!=='固定')steps.push('复合运动')
 steps.forEach((v,n)=>{const own=clamp(t*steps.length-n,0,1),a=ease(own),wave=Math.sin
  if(k===1){if(v==='推近'||v==='复合运动')z*=mix(1,1.18,a);else if(v==='拉远')z*=mix(1.18,1,a);else if(v==='俯冲')z*=mix(1,1.5,own*own);else if(v==='穿越')z*=mix(1,1.7,own*own);else if(v==='滑动变焦')z*=mix(1.14,1,a)}
  if(v==='摇摄'||v==='横移'||v==='复合运动'){z*=1.14;x+=mix(-.06,.06,a)}
  if(v==='环绕'){z*=1.18;x+=wave((a-.5)*Math.PI)*.075}
  if(v==='甩镜'){z*=1.3;x+=mix(-.13,.13,clamp((own-.55)/.18,0,1))}
  if(v==='升起'||v==='俯冲'){z*=1.14;y+=mix(.06,-.06,a)*(v==='升起'?1:-1)}if(v==='下降'){z*=1.14;y+=mix(-.06,.06,a)}
  if(v==='跟拍'||v==='手持跟拍'||v==='第一视角'){z*=1.08;x+=mix(-.03,.03,own);y+=Math.abs(wave(own*c.sec*3.3))*.008}
  if(v==='手持跟拍'||v==='第一视角'){x+=wave(own*c.sec*5.1)*.006;y+=wave(own*c.sec*6.7+1)*.007}
 })
 z*=c.near||1;const cover=Math.max(w/img.naturalWidth,h/img.naturalHeight)*z,dw=img.naturalWidth*cover,dh=img.naturalHeight*cover
 g.drawImage(img,clamp((w-dw)/2-(x+(c.x||0))*w,w-dw,0),clamp((h-dh)/2-(y+(c.y||0))*h,h-dh,0),dw,dh);g.restore()
}
function draw(g,k,t,w,h){
 const c=clips[k];if(!c)return
 const live=order(),n=live.indexOf(k),before=clips[live[n-1]],after=clips[live[n+1]],now=t*c.sec
 g.globalAlpha=1
 const d=playing&&c.in==='mix'&&before?Math.min(.6,c.sec*.4,before.sec*.4):0
 if(d&&now<d){picture(g,before,1,w,h);g.globalAlpha=now/d;picture(g,c,t,w,h);g.globalAlpha=1}else picture(g,c,t,w,h)
 const dark=(playing&&c.in==='black'?1-now/Math.min(.4,c.sec*.4):0),end=playing&&after?.in==='black'?1-(c.sec-now)/Math.min(.4,c.sec*.4):0,black=clamp(Math.max(dark,end),0,1);if(black){g.fillStyle='rgba(0,0,0,'+black+')';g.fillRect(0,0,w,h)}
 const u=Math.min(w,h)/720,s=c.s
 if(show.info&&!s.card){ // 左上角：第几镜 · 景别 · 运动 · 秒数
  const text=[s.n+1,s.size,s.motion,tenth(c.sec)+' 秒'].join('  ·  ');g.font='600 '+21*u+'px '+FONT;g.textAlign='left';const tw=g.measureText(text).width;g.fillStyle='rgba(17,17,19,.84)';g.beginPath();g.roundRect(22*u,22*u,tw+30*u,38*u,19*u);g.fill();g.fillStyle='#fff';g.fillText(text,37*u,48*u)
 }
 if(show.subs&&s.line.length){const whole=place(k,t),L=s.line[clamp(Math.floor((whole-.06)/.88*s.line.length),0,s.line.length-1)]
  if(whole>.06&&whole<.97){const f=Math.round(34*u);g.font='600 '+f+'px '+FONT;g.textAlign='center';g.lineJoin='round';const rows=wrap(g,L.say,w*.84);rows.forEach((r,i)=>{const y=h*.93-(rows.length-1-i)*f*1.4,tw=g.measureText(r).width;g.fillStyle='rgba(17,17,19,.84)';g.beginPath();g.roundRect(w/2-tw/2-14*u,y-f*1.02,tw+28*u,f*1.4,9*u);g.fill();g.fillStyle='#fff';g.fillText(r,w/2,y)})}}
}
// 这一段的 t，换算成整个镜头演到哪：台词按整镜走，拆开也不会重复
function place(k,t){const c=clips[k],own=clips.filter(x=>x.u===c.u&&!x.off),sum=own.reduce((n,x)=>n+x.sec,0);let n=0;for(const x of own){if(x===c)break;n+=x.sec}return sum?(n+t*c.sec)/sum:t}

// ---- 时间 ----
const order=()=>clips.map((_,k)=>k).filter(k=>!clips[k].off)
const total=()=>clips.reduce((n,c)=>n+(c.off?0:c.sec),0)
const begin=k=>clips.slice(0,k).reduce((n,c)=>n+(c.off?0:c.sec),0)
function where(t){let n=0,end=0;for(let k=0;k<clips.length;k++){const c=clips[k];if(c.off)continue;end=k;if(t<n+c.sec)return [k,(t-n)/c.sec];n+=c.sec}return [end,.999]}
const clock=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0')
const head=document.createElement('i');head.id='head'
function frame(now){
 requestAnimationFrame(frame);const dt=Math.min(.1,(now-last)/1000);last=now;if(!clips.length)return
 if(playing){at+=dt;if(at>=total()){at=Math.max(0,total()-.001);play(false)}}
 let [k,t]=where(at);if(!playing&&clips[sel]?.off){k=sel;t=.5}
 draw(X,k,t,W,H);if(k!==sel){sel=k;panel()}
 if(playing&&show.voice&&spoken!==clips[k].u&&t>.04){spoken=clips[k].u;for(const l of clips[k].s.line){const v=new SpeechSynthesisUtterance(l.say);v.lang='zh-CN';speechSynthesis.speak(v)}}
 const b=$('#strip').querySelector('[data-k="'+k+'"]');if(b&&!drag){const x=b.offsetLeft+b.offsetWidth*t,box=$('#track');head.style.left=x+'px';if(playing&&(x<box.scrollLeft||x>box.scrollLeft+box.clientWidth-60))box.scrollLeft=x-60}
 $('#clock').textContent=clock(at)+' / '+clock(total())
}
function play(on){
 playing=on??!playing;if(playing&&!total())playing=false;if(playing&&at>=total()-.05)at=0;if(!playing){window.speechSynthesis?.cancel();if(rec)rec.stop()}else spoken=-1
 document.body.classList.toggle('playing',playing);if(shots.length)state();$('#play svg path').setAttribute('d',playing?'M7 5.500h3.500v13H7zM13.500 5.500H17v13h-3.500z':'M8 5.500v13l11-6.500z')
}
function jump(k){play(false);sel=clamp(k,0,clips.length-1);at=begin(sel)+.001;panel()}

// ---- 右侧 ----
function panel(){
 const c=clips[sel];if(!c)return
 const s=c.s,own=clips.filter(x=>x.u===c.u),busy=script().painting()
 $('#no').textContent='第 '+(s.n+1)+' 镜，共 '+shots.length+' 镜'+(own.length>1?'（拆成 '+own.length+' 段，这是第 '+(own.indexOf(c)+1)+' 段）':'');$('#name').textContent=s.title;$('#text').textContent=[s.text,s.sound].filter(Boolean).join('\n')
 $('#sec').textContent=tenth(c.sec)+' 秒';$('#near').value=c.near||1;$('#nearText').textContent=Math.round((c.near||1)*100)+'%'
 $('#versions').innerHTML=s.boards.length>1?s.boards.map((k,i)=>'<button data-key="'+k+'" aria-pressed="'+!i+'" title="换成这张"><img alt="" src="/script/board/'+k+'"></button>').join(''):''
 $('#old').hidden=s.state!=='old';$('#old').textContent=s.turned?'画面还是按 '+s.turned+' 画的。':'剧本改过了，画面还是旧的。';iconText($('#again'),s.boards.length?'redraw':'sketch',s.boards.length?'重画':'画这镜');$('#again').disabled=!!busy||s.card;$('#whole').hidden=!data.sheets.length
 iconText($('#off'),c.off?'eye':'eyeOff',c.off?'放回来':'不用');$('#off').title=c.off?'把这一段放回来':'播放时跳过这一段，随时能放回来';$('#cut').disabled=!!c.off
 const tiles=(rows,k,on)=>{const box=$('#'+k);if(!box.firstChild)box.innerHTML=rows.map(([v,tip,name])=>'<button data-'+k+'="'+v+'" title="'+tip+'"><i class="look"'+(k==='motion'?' data-move="'+v+'"':'')+'>'+ART[k](v)+'</i><span>'+(name||v)+'</span></button>').join('');for(const b of box.children)b.setAttribute('aria-pressed',b.dataset[k]===on)}
 tiles(JOINS,'join',c.in||'cut');tiles(MOVES,'motion',s.motion);const mine=!!s.moveRef||isOwnMove(s.motion);$('#ownMove').setAttribute('aria-pressed',mine);$('#ownMove small').textContent=mine?s.motion:'几种动法连起来，或照着视频动';$('#ownMove .moveStill')?.remove();if(mine&&s.moveRef)$('#ownMove').insertAdjacentHTML('afterbegin',moveStill(s.moveRef));if(!$('#moveMaker').hidden&&$('#moveMaker').shot!==s.i)closeMaker();tiles(SIZES,'size',s.size)
 for(const b of $('#strip').querySelectorAll('[data-k]'))b.classList.toggle('on',+b.dataset.k===sel)
}
function strip(){
 const avail=$('#track').clientWidth-6,all=clips.reduce((n,c)=>n+c.sec,0),pps=Math.max(20,(avail-3*clips.length)/(all||1)),high=Math.min(199,Math.round(224*H/W)),broad=Math.round(high*W/H)
 $('#strip').innerHTML=clips.map((c,k)=>'<button data-k="'+k+'" class="'+(c.off?'off ':'')+(c.s.state==='old'?'old':'')+'" style="width:'+Math.max(30,c.sec*pps)+'px" title="'+safe(c.s.title)+'"><canvas width="'+broad+'" height="'+high+'"></canvas><span>'+(c.s.n+1)+'</span><u></u></button>').join('');$('#strip').append(head);strip.pps=pps
 thumbs();panel();state()
}
function thumbs(){for(const b of $('#strip').querySelectorAll('[data-k]')){const c=b.querySelector('canvas');picture(c.getContext('2d'),clips[+b.dataset.k],.5,c.width,c.height)}}
// 顶上的说明和按钮：没画、有改动、都最新，各说各的
function state(){
 const real=shots.filter(s=>!s.card),none=real.filter(s=>s.state==='none').length,old=real.filter(s=>s.state==='old').length,turned=old&&real.every(s=>s.state!=='old'||s.turned)?[...new Set(real.map(s=>s.turned).filter(Boolean))].join('、'):'',busy=script().painting(),rest=script().held()
 const b=$('#draw'),blank=real.length&&none===real.length,[sheets,long]=cost(none)
 b.hidden=!!busy||!none&&!!old;b.disabled=!real.length;b.dataset.what=none?'gap':'all';iconText(b,none?'sketch':'redraw',blank?'生成预演分镜':none?'补画空缺的 '+none+' 镜':'全部重画')
 if(rest){b.hidden=!!busy;b.dataset.what='rest';iconText(b,'sketch','继续画剩下的 '+rest+' 镜')}
 $('#renew').hidden=!!busy||!old||!!rest;iconText($('#renew'),'redraw',(turned?'按 '+data.shape+' 重画 ':'更新改过的 ')+old+' 镜')
 $('#sub').textContent=!shots.length?'剧本里还没有镜头，先在剧本页新建一份。':blank?'现在是文字卡，生成分镜后会自动换成画面。':[rest&&'已暂停，还剩 '+rest+' 镜没画。',!rest&&none&&'还有 '+none+' 镜没有画面。',old&&(turned?old+' 镜的画面还是按 '+turned+' 画的，边上会被裁掉。':old+' 镜的剧本改过，画面还是旧的。')].filter(Boolean).join('')||'拖动时间条上的画面可以换顺序，拖右边缘改时长。'
 $('#empty').hidden=!blank||!!busy||playing;$('#emptyText').textContent=real.length+' 镜，'+sheetsOf(real.length)+'，大约 '+long+' 分钟。'
 $('#big').hidden=!$('#empty').hidden
}

// ---- 画分镜 ----
// 先确认：画几镜、用几次额度、用哪个画，都默认填好；点「开始画」才发出去
const cost=n=>{const k=Math.ceil(n/script().due({}).most);return [k,k<2?2:Math.ceil(k*1.2)+1]}
const sheetsOf=n=>n===1?'单独画成 1 张，不拼格子':n<=script().due({}).most?'一镜一格，拼成 1 张整图再自动切开':'画成 '+cost(n)[0]+' 张整图再自动切开'
async function agree(o){
 if(script().painting()||!script().due(o).n)return {} // 已经在画了或没有要画的，交给原来的提示
 const r=await desk.call('shell','ai',{step:'talk'}),box=$('#ask')
 const draw=now=>$('#askWay').innerHTML=r.roughs.map(x=>'<button type="button" role="radio" data-way="'+x.key+'" aria-checked="'+(x.key===now)+'">'+safe(x.name)+'</button>').join('')
 let way=r.rough;draw(way);$('#askWay').onclick=e=>{const b=e.target.closest('[data-way]');if(b)draw(way=b.dataset.way)}
 let shape=data.shape;const tell=()=>{
  const {n,scene,apart}=script().due({...o,shape}),[sheets,long]=cost(n)
  $('#askShape').innerHTML=frameShapes(script().shapes,shape,v=>'data-shape="'+v+'"','',true)
  $('#askText').textContent=(o.only!=null?'只画第 '+(o.only+1)+' 镜，':(scene?'只画「'+scene+'」，':'')+(o.us?'接着画剩下的 ':o.what==='old'?'更新 ':o.what==='all'?'重画 ':'空缺的 ')+n+' 镜，')+sheetsOf(n)+'。'+(sheets>2?'两张一批，画好一批放一批。':'')+(n>1?'漏掉的会自动补画，只用点这一次。':'')+(sheets>1?'画到一半随时能暂停。':'')+'大约用 '+sheets+' 次出图额度、'+long+' 分钟，不用积分。原来的画面会留着。'+(apart?'另外 '+apart+' 镜之前是按别的比例画的，想统一，画完在右上角重画。':'')
 }
 tell();$('#askShape').onclick=e=>{const b=e.target.closest('[data-shape]');if(b){shape=b.dataset.shape;tell();$('#askShape').querySelector('[aria-checked=true]').focus()}}
 box.returnValue='';box.showModal();box.focus();await new Promise(done=>box.onclose=done);if(box.returnValue!=='ok')return null
 if(way!==r.rough)await desk.call('shell','ai',{step:'talk',rough:way});return {shape}
}
async function paint(o={}){
 let yes;try{yes=await agree(o);if(!yes)return}catch(e){return toast(e.message)}
 if(yes.shape&&yes.shape!==data.shape)ratio(yes.shape)
 const wait=script().paint({...o,...yes});watch()
 try{
  const r=await wait;refresh();if(r.paused)return toast('已暂停。画好 '+r.count+' 镜，剩下 '+r.left+' 镜没有发出去，不花额度。想接着画，点「继续画剩下的」。')
  if(!r.count&&!r.missed){const old=script().due({...o,what:'old'}).n;return toast(old?'没有空缺的画面。有 '+old+' 镜的剧本改过了，要换新就点「更新改过的」。':'每一镜都有画面了。')}
  const bad=[r.missed?.length&&'画好了 '+r.count+' 镜。第 '+r.missed.map(n=>n+1).join('、')+' 镜补画后还是没成'+(r.wrong?'：'+r.wrong:'，可以稍后再点「补画空缺的」。'),r.loose&&'整图的格子不太整齐，个别画面可能切歪，可以点「重画」。'].filter(Boolean)
  toast(bad.length?bad.join(' '):'画好了 '+r.count+' 镜，点播放看整条。')
 }catch(e){refresh();toast(e.message)}
}
let seen=''
function watch(){ // 画的时候显示进度；画完一张，画面就先换上一批
 clearInterval(watch.t);const tick=()=>{const b=script().painting(),e=$('#busy'),h=$('#hold');if(!b){clearInterval(watch.t);e.hidden=true;refresh();return}
  e.hidden=false;h.hidden=!b.mine||b.count<=script().due({}).most&&!b.held;const word=b.held?'继续':'暂停';if(h.textContent!==word)h.textContent=word;h.title=b.held?'接着画后面的':'已经发出去的会画完放回来，后面的不再画'
  e.firstChild.textContent=b.held?'正在暂停，等手上这张画完'+(b.made?' · 画好 '+b.made+'/'+b.count:''):(b.mine?b.again?'正在补画漏掉的 '+b.again+' 镜':'正在画 '+b.count+' 镜':'另一份剧本的分镜正在画')+(b.made?' · 画好 '+b.made+'/'+b.count:'')+' · '+Math.round((Date.now()-b.since)/1000)+' 秒';e.title=b.text
  if(seen!==b.id+b.made){seen=b.id+b.made;refresh()}}
 tick();watch.t=setInterval(tick,500)
}
async function refresh(){const keep=clips[sel]?.u;read();const k=clips.findIndex(c=>c.u===keep);if(k>=0&&clips[sel]?.u!==keep)sel=k;if(!shots.length)return state();strip();await load()}
async function load(){for(const s of shots)pic(s.boards[0]);await Promise.all([...pics.values()].map(e=>e.done));if(!drag)thumbs()}

// ---- 按钮 ----
$('#draw').onclick=e=>{const what=e.currentTarget.dataset.what;paint(what==='rest'?script().rest():{what})};$('#hold').onclick=()=>{script().hold(!script().painting()?.held);watch()};$('#renew').onclick=()=>paint({what:'old'});$('#drawFirst').onclick=()=>paint()
$('#again').onclick=()=>paint({only:clips[sel].s.i})
$('#versions').onclick=e=>{const b=e.target.closest('[data-key]');if(b){script().pick(clips[sel].s.i,b.dataset.key);refresh()}}
$('#whole').onclick=()=>{const u=clips[sel]?.u,rows=[...data.sheets].reverse();rows.sort((a,b)=>b.shots.includes(u)-a.shots.includes(u));$('#sheetPics').innerHTML=rows.map(r=>'<img alt="预演分镜整图" src="/script/board/'+r.key+'">').join('');$('#sheet').showModal()}
$('#sheetClose').onclick=()=>$('#sheet').close()
$('#ask').onclick=e=>{const b=e.target.closest('[data-end]');if(b||e.target.id==='ask')$('#ask').close(b?.dataset.end||'')}
function split(){
 const c=clips[sel];if(!c||c.off)return;let [k,t]=where(at);if(k!==sel)t=.5;const a=tenth(c.sec*t),b=tenth(c.sec-a)
 if(a<.3||b<.3)return toast('离这一段的开头或结尾太近了。先把红线移到中间，再点「拆开」。')
 change(()=>{c.sec=a;const next={...c,sec:b,in:'cut'};clips.splice(sel+1,0,next);sel++;return begin(sel)+.001});toast('拆成了两段。后一段可以单独放大、拖走或不用。')
}
const drop=()=>change(c=>{c.off=!c.off;if(!c.off)delete c.off})
$('#cut').onclick=split;$('#off').onclick=drop;$('#undo').onclick=undo
document.querySelector('.step').onclick=e=>{const b=e.target.closest('[data-sec]');if(b)change(c=>setSec(c,c.sec+ +b.dataset.sec))}
$('#join').onclick=e=>{const b=e.target.closest('[data-join]');if(b)change(c=>{c.in=b.dataset.join})}
$('#near').onpointerdown=()=>{$('#near').from=clips[sel].near||1};$('#near').oninput=e=>{clips[sel].near=+e.target.value;$('#nearText').textContent=Math.round(e.target.value*100)+'%'}
$('#near').onchange=e=>{const v=+e.target.value;clips[sel].near=$('#near').from||1;change(c=>{c.near=v;if(v===1)delete c.x,delete c.y})}
function setMove(v,ref){const s=clips[sel].s;if(v!==s.motion||(ref?.key||'')!==(s.moveRef?.key||'')){note();script().tweak(s.i,'motion',v,ref)}refresh().then(()=>{at=begin(sel)+.001;if(!playing)play(true)})}
$('#motion').onclick=e=>{const b=e.target.closest('[data-motion]');if(b)setMove(b.dataset.motion)}
function closeMaker(){$('#moveMaker').hidden=true;$('#motion').hidden=$('#ownMove').hidden=false}
$('#ownMove').onclick=()=>{const box=$('#moveMaker');box.shot=clips[sel].s.i;box.hidden=false;$('#motion').hidden=$('#ownMove').hidden=true
 moveMaker(box,{now:clips[sel].s.motion,ref:clips[sel].s.moveRef,used:shots.filter(s=>s.moveRef||isOwnMove(s.motion)).map(s=>({v:s.motion,ref:s.moveRef})),back:closeMaker,done:(v,ref)=>{closeMaker();setMove(v,ref)}});box.scrollIntoView({block:'nearest'})}
$('#size').onclick=e=>{const b=e.target.closest('[data-size]');if(!b||b.dataset.size===clips[sel].s.size)return;note();script().tweak(clips[sel].s.i,'size',b.dataset.size);refresh();if(clips[sel].s.state==='old')toast('景别已写回剧本。点「重画」换成新画面。')}
$('#show').onclick=e=>{const b=e.target.closest('[data-show]');if(b){const k=b.dataset.show;show[k]=!show[k];b.setAttribute('aria-pressed',show[k]);if(k==='voice'&&!show.voice)speechSynthesis.cancel();save()}}
$('#frame').onclick=e=>{const b=e.target.closest('[data-frame]');if(!b||b.dataset.frame===data.shape)return;script().shape(b.dataset.frame);ratio(b.dataset.frame);refresh();if(shots.some(s=>s.state==='old'))toast('已经换成 '+b.title+'。现在的画面会被裁掉一部分，重画后构图才合适。')}
$('#frame').innerHTML=Object.keys(FRAMES).map(v=>{const [w,h]=FRAMES[v],m=18/Math.max(w,h);return '<button data-frame="'+v+'" aria-label="'+v+' '+FRAME_NOTES[v]+'" title="'+v+' '+FRAME_NOTES[v]+'"><u style="width:'+Math.round(w*m)+'px;height:'+Math.round(h*m)+'px"></u></button>'}).join('')
function ratio(v){[W,H]=FRAMES[v]||FRAMES['16:9'];view.width=W;view.height=H;view.style.setProperty('--ar',W/H);for(const x of $('#frame').children)x.setAttribute('aria-pressed',x.dataset.frame===v)}
$('#play').onclick=$('#big').onclick=()=>play()
$('#done').onclick=()=>{play(false);clearInterval(watch.t);host().close()}
addEventListener('keydown',e=>{if(document.querySelector('dialog[open]')||rec)return;const k=e.key;if(e.target.matches('input:not([type=range])'))return;if(e.metaKey&&k==='z'){e.preventDefault();undo()}else if(e.metaKey||e.target.type==='range')return;else if(k===' '){e.preventDefault();play()}else if(k==='Escape')$('#done').click();else if(k==='ArrowRight')jump(sel+1);else if(k==='ArrowLeft')jump(sel-1);else if(k==='s')split();else if(k==='Backspace'||k==='Delete')drop()})

// ---- 在画面上拖：放大以后调位置 ----
view.onpointerdown=e=>{
 if(rec)return;const c=clips[sel],x0=e.clientX,y0=e.clientY,was=[c.x||0,c.y||0],near=c.near||1;let moved=false;view.setPointerCapture(e.pointerId)
 view.onpointermove=m=>{if(Math.hypot(m.clientX-x0,m.clientY-y0)>4)moved=true;if(moved&&near>1){const lim=(near-1)/2;c.x=clamp(was[0]-(m.clientX-x0)/view.clientWidth,-lim,lim);c.y=clamp(was[1]-(m.clientY-y0)/view.clientHeight,-lim,lim)}}
 view.onpointerup=view.onpointercancel=()=>{view.onpointermove=view.onpointerup=view.onpointercancel=null;if(!moved)return play();if(near>1){const now=[c.x,c.y];[c.x,c.y]=was;change(()=>{[c.x,c.y]=now})}else toast('先把「放大」调大，再拖动调整位置。')}
}
// ---- 时间条：点一下跳过去，拖中间换顺序，拖右边缘改时长 ----
let drag=null
$('#strip').onpointerdown=e=>{
 const b=e.target.closest('[data-k]');if(!b||rec||e.button)return
 const k=+b.dataset.k,c=clips[k],x0=e.clientX,edge=e.target.tagName==='U',sec=c.sec,left=b.offsetLeft,box=$('#strip');let moved=false,to=k;const mark=document.createElement('div');mark.className='mark';play(false);b.setPointerCapture(e.pointerId)
 b.onpointermove=m=>{
  const dx=m.clientX-x0;if(!moved&&Math.abs(dx)<5)return;moved=drag=true
  if(edge){const v=Math.max(.3,tenth(sec+dx/strip.pps));b.style.width=Math.max(30,v*strip.pps)+'px';b.querySelector('span').textContent=v+' 秒';b.v=v;return}
  b.classList.add('lift');b.style.transform='translateX('+dx+'px)';const mid=m.clientX-box.getBoundingClientRect().left,others=[...box.querySelectorAll('[data-k]')].filter(x=>x!==b);to=others.filter(x=>x.offsetLeft+x.offsetWidth/2<mid).length;const at=others[to]||null;mark.style.left=(at?at.offsetLeft-3:others.at(-1).offsetLeft+others.at(-1).offsetWidth+1)+'px';mark.isConnected||box.append(mark)
 }
 b.onpointerup=b.onpointercancel=u=>{
  b.onpointermove=b.onpointerup=b.onpointercancel=null;mark.remove();drag=null
  if(!moved){jump(k);const f=clamp((u.clientX-b.getBoundingClientRect().left)/b.offsetWidth,0,.98);if(!c.off)at=begin(k)+f*c.sec;return}
  sel=k;if(edge)change(x=>setSec(x,b.v));else if(to!==k)change(()=>{clips.splice(k,1);clips.splice(to,0,c);sel=to});else strip()
  if(clips[sel]&&!edge)at=begin(sel)+.001
 }
}
addEventListener('resize',()=>{clearTimeout(strip.t);strip.t=setTimeout(()=>clips.length&&strip(),150)})

// ---- 生成预演视频：照着播放录一遍，存进成果文件夹 ----
$('#film').onclick=async()=>{
 if(!total())return toast('还没有可以生成的画面。')
 const type=['video/mp4;codecs=avc1','video/mp4','video/webm'].find(t=>window.MediaRecorder?.isTypeSupported(t));if(!type)return toast('这台 Mac 的系统太旧，暂时不能生成预演视频。')
 await load();const chunks=[],full=total(),b=$('#film');let reached=0;at=0;draw(X,...where(0),W,H);rec=new MediaRecorder(view.captureStream(30),{mimeType:type,videoBitsPerSecond:8e6});b.disabled=true;document.body.classList.add('filming')
 rec.ondataavailable=e=>e.data.size&&chunks.push(e.data);const tick=setInterval(()=>{reached=Math.max(reached,at);iconText(b,'film','正在生成 '+Math.round(reached/full*100)+'%')},100)
 rec.onstop=async()=>{clearInterval(tick);rec=null;b.disabled=false;iconText(b,'film','生成预演视频');document.body.classList.remove('filming');if(reached<full-.4)return toast('中途停了，这次没有保存。')
  try{const f=new File(chunks,'预演.'+(type.includes('mp4')?'mp4':'webm'),{type}),r=await fetch('/api/upload?name='+encodeURIComponent(f.name),{method:'POST',headers:{'X-Zimu':'1'},body:f}).then(r=>r.json());if(r.error)throw Error(r.error);await desk.call('studio','film',{id:host().id(),paths:[r.value]});toast('已存到成果文件夹的「预演」里。')}catch(x){toast(x.message)}}
 sel=-1;rec.start(500);play(true)
}
window.start=async()=>{
 play(false);past=[];$('#undo').disabled=true;read();at=0;sel=0;show={subs:true,info:true,voice:false,...data.cut?.show};for(const b of $('#show').children)b.setAttribute('aria-pressed',!!show[b.dataset.show])
 $('#title').textContent=data.title;iconText($('#film'),'film','生成预演视频');ratio(data.shape);const draw=host().draw;host().draw=false;if(shots.length){strip();load()}else state()
 if(script().painting())watch();else if(draw&&shots.length)paint(draw)
}
last=performance.now();requestAnimationFrame(frame);host()&&start().catch(e=>toast(e.message))
