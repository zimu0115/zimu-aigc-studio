'use strict'
// 剪辑页：先选想剪成什么感觉，交给 AI 在后台剪；剪好连同剪切点、声音轨、字幕轨送回来，在这里微调。
// 左边是做好的视频，上面看效果，下面是轨道。拖片段的两头改长短，按住中间拖着换顺序，拖声音的两头让它早到或晚走。
// 预览直接连着放原片段，改了马上能看；满意了再在本机合成一条「成片」，合成不花额度。
const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))
const JOINS=[['cut','直接切'],['dissolve','叠化'],['fade','黑场']],BLEND=.5,SEAM=.1,LEAST=.3,FRAMES=10
const wide=new Set() // 左栏里展开了旧版本的段
let st=null,cuts=[],fin={look:'keep',bars:false},want={},word='',sel='',at=0,view='edit',take=0,past=[],next=[],pps=0,zoom=1,doing='',note='',oops='',toastTimer
const put=(el,html)=>{if(el._html!==html){el._html=html;el.innerHTML=html}}
const uid=()=>crypto.randomUUID().replaceAll('-','').slice(0,16),round=n=>Math.round(n*100)/100,clone=v=>JSON.parse(JSON.stringify(v))
const ask=(op,body={},say)=>window.desk.call('film',op,{project:st?.project,...body},say)
const clip=k=>st.clips.find(c=>c.id===k),cut=()=>cuts.find(c=>c.id===sel)
const nameOf=m=>m?(m.part?'第 '+m.part+' 段 · ':'')+m.name:'视频已删除'
const clock=t=>{t=Math.max(0,t);return Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')+'.'+Math.floor(t%1*10)}
function say(text){clearTimeout(toastTimer);const t=$('#toast');t.textContent=text;t.classList.add('show');toastTimer=setTimeout(()=>t.classList.remove('show'),3800)}
const fail=e=>say(e?.message||String(e))
addEventListener('unhandledrejection',e=>fail(e.reason))

// ---- 时间轴：叠化要和前一段重叠半秒，和合成时的算法一致 ----
function laid(list=cuts){
 const long=c=>(c.out-c.in)/(c.speed||1);let t=0;const rows=list.map((c,i)=>{const len=long(c),before=list[i-1],lead=!before||c.join==='cut'?0:Math.min(BLEND,long(before)/2,len/2);if(c.join==='dissolve')t-=lead;const row={c,i,from:t,len,lead,m:clip(c.clip),v:c.speed||1,early:Math.min(c.early||0,t),late:c.late||0,over:0};t+=len;return row})
 // 直接切的地方，声音不能断：同一段原片接着放就原样连过去；不同的两段，前一段多带一点点、边降边让后一段升起来
 rows.forEach((r,i)=>{const n=rows[i+1];if(!n||n.c.join!=='cut')return;if(n.c.clip===r.c.clip&&n.v===r.v&&!r.late&&!n.early&&Math.abs(n.c.in-r.c.out)<.02)r.flow=n.flowIn=true;else if(!r.late)r.over=Math.max(0,Math.min(SEAM,((r.m?.seconds||0)-r.c.out)/r.v))})
 return rows
}
const total=(rows=laid())=>rows.length?rows.at(-1).from+rows.at(-1).len:0
const indexAt=(t,rows)=>{let k=0;rows.forEach((r,i)=>{if(t>=r.from-.001)k=i});return k}

// ---- 改动：每一步都能撤销，自动存 ----
let saving
const snap=()=>clone({cuts,fin}),same_=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function change(fn,keep=true){
 if(doing)return say('正在处理，做完再改')
 oops=''
 const was=snap();fn();if(cuts[0]){cuts[0].join='cut';delete cuts[0].early}
 if(same_(was,snap()))return draw()
 if(keep){past.push(was);past=past.slice(-60);next=[]}
 st.raw=false;at=Math.min(at,total());stop();view='edit';draw();show();clearTimeout(saving);saving=setTimeout(store,250)
}
const store=()=>{clearTimeout(saving);saving=0;return ask('save',{cuts,finish:fin,hand:true})}
const flush=()=>saving?store():null
function back(from,to){if(!from.length||doing)return;to.push(snap());({cuts,fin}=from.pop());if(!cut())sel='';word='';at=Math.min(at,total());stop();view='edit';draw();show();store()}
const fresh=m=>({id:uid(),clip:m.id,in:0,out:m.seconds,join:'cut'})
function insert(m,i=cuts.length){const c=fresh(m);change(()=>{cuts.splice(i,0,c);sel=c.id});seek(laid().find(r=>r.c.id===c.id).from+.01);say('放进来了：'+nameOf(m))}
function split(){
 const rows=laid(),r=rows[indexAt(at,rows)];if(!r)return;const p=round(r.c.in+(at-r.from)*r.v)
 if(p-r.c.in<LEAST||r.c.out-p<LEAST)return say('播放线离片段的头或尾太近，切不开。先把它移到要切的地方')
 change(()=>{const a=cuts[r.i],b={...clone(r.c),id:uid(),in:p,join:'cut'};a.out=p;delete a.late;delete b.early;if(a.texts){b.texts=a.texts.filter(t=>t.at>=p);a.texts=a.texts.filter(t=>t.at<p)}cuts.splice(r.i+1,0,b);sel=b.id})
}
function drop(){if(!cut())return;const i=cuts.findIndex(c=>c.id===sel);change(()=>{cuts.splice(i,1);sel=cuts[Math.min(i,cuts.length-1)]?.id||''})}

// ---- 预览：声音整条提前排好，一刻不断；画面跟着声音走，下一段提前在后面跑起来，切过去时已经在动 ----
const pool=new Map();let playing=false,raf=0,now=0,boot=.05 // boot：播放器从叫它到真动起来要多久，边放边校准
const opened=new Set(),AHEAD=.45,preroll=r=>Math.min(AHEAD,r.c.in/r.v) // 往前倒多少秒开始跑；原片前面没那么多的，有多少倒多少
function video(r){
 let v=pool.get(r.c.id)
 if(v&&v.dataset.clip!==r.c.clip){v.remove();pool.delete(r.c.id);v=null}
 if(!v){v=document.createElement('video');v.playsInline=true;v.muted=true;v.preload='auto';v.dataset.clip=r.c.clip;v.src='/film/clip/'+r.c.clip;v.style.opacity=0;v.want=r.c.in;v.onloadedmetadata=()=>{v.playbackRate=v.rate||1;if(v.want!=null&&Math.abs(v.currentTime-v.want)>.02)v.currentTime=v.want};pool.set(r.c.id,v);$('#reel').append(v);const saw=(_,m)=>{v.frame=m.mediaTime;v.requestVideoFrameCallback?.(saw)};v.requestVideoFrameCallback?.(saw)}
 return v
}
const pace=(v,k)=>{k=Math.round(k*50)/50;if(v.rate!==k){v.rate=k;v.playbackRate=k}}
function goTo(v,t){v.want=t;if(v.readyState&&Math.abs(v.currentTime-t)>.03)v.currentTime=t}
const spotIn=(r,t)=>round(Math.max(0,Math.min(r.m.seconds-.02,r.c.in+(t-r.from)*r.v)))
const beat=r=>1/(r.m.fps||30),last=(r,v)=>(v.frame??v.currentTime)>r.c.out-beat(r)*1.3 // 正显示的是不是这一刀的最后一帧
function turned(rows,i,t){ // 直接切：前一刀放到最后一帧、后一刀的第一帧也到了，才换过去。早一帧晚一帧都会闪出原片里别的镜头
 const r=rows[i],b=rows[i-1];if(!playing||!b||!b.m||r.c.join!=='cut')return t>=r.from-.001;if(opened.has(r.c.id))return true
 if(t<r.from-.1)return false;const v=pool.get(r.c.id),p=pool.get(b.c.id),due=t>=r.from||p&&last(b,p),ready=v&&v.readyState>1&&(v.frame??v.currentTime)>=r.c.in-beat(r)*.6
 if(due&&ready||t>r.from+.2){opened.add(r.c.id);return true}return false
}
const ramp=(x,n)=>n?Math.min(1,Math.max(0,x/n)):1
function mix(rows,t){ // 这一刻谁露出来，和成片一致
 const near=new Set()
 rows.forEach((r,i)=>{
  if(t<r.from-3||t>r.from+r.len+1.2||!r.m)return;const fresh=!pool.has(r.c.id),v=video(r);near.add(r.c.id);if(fresh)pace(v,r.v),goTo(v,t<r.from?r.c.in-preroll(r)*r.v:spotIn(r,t));const after=rows[i+1],x=t-r.from,on=turned(rows,i,t)&&(after?.c.join==='cut'?!turned(rows,i+1,t):x<r.len||!after),tail=after&&after.c.join!=='cut'?after.lead:0;v.muted=!(on&&deaf.has(r.c.clip))
  v.style.zIndex=i;v.style.opacity=on?ramp(x,r.lead)*(after?.c.join==='fade'?ramp(r.len-x,tail):1):0
 })
 for(const [k,v] of pool)if(!near.has(k)){v.pause();v.removeAttribute('src');v.load();v.remove();pool.delete(k)}
 const now_=rows.flatMap(r=>(r.c.texts||[]).map(w=>({w,a:r.from+(w.at-r.c.in)/r.v}))).filter(({w,a})=>t>=a-.001&&t<a+w.len).filter((x,_,l)=>x.w.kind==='title'||!l.some(y=>y.w.kind==='line'&&y.a>x.a)) // 字：下一句来了，上一句让位
 put($('#words'),now_.map(({w})=>`<p class="${w.kind}">${esc(w.text)}</p>`).join(''));now_.forEach(({w,a},i)=>{const soft=Math.min(w.kind==='title'?.5:.12,w.len/2);$('#words').children[i].style.opacity=playing?ramp(t-a,soft)*ramp(a+w.len-t,soft):1})
}
function skin(){ // 质感、黑边：和合成用同一组数
 const k=st.looks[fin.look]||st.looks.keep,[w,h]=st.frame,f=$('#frame'),edge=fin.bars?Math.max(0,(1-w/2.35/h)/2):0
 f.style.setProperty('--r',w/h);f.style.setProperty('--edge',edge*100+'%');f.style.setProperty('--low',edge*100+'cqh');$('#reel').style.filter=k.filter;$('#dark').style.background=k.dark?`radial-gradient(ellipse at center,transparent 52%,rgba(0,0,0,${k.dark}) 100%)`:'none';$('#grain').style.opacity=k.grain
}
// 声音：每段先整个读进来，按时间轴一次排好
let ctx=null,live=[],turn=0;const sounds=new Map(),slow=new Map(),deaf=new Set() // deaf：声音读不进来的，退回让播放器自己出声
const ear=()=>ctx??=new AudioContext()
function sound(id){
 if(!sounds.has(id))sounds.set(id,(async()=>{try{const r=await fetch('/film/clip/'+id);if(!r.ok)throw 0;return await ear().decodeAudioData(await r.arrayBuffer())}catch{deaf.add(id);return null}})())
 return sounds.get(id)
}
function stretch(b,k){ // 快放、慢放不变调：切成小块，找最接得上的地方叠起来
 const step=Math.round(b.sampleRate*.02),size=step*2,seek=Math.round(b.sampleRate*.01),n=Math.max(size,Math.floor(b.length/k)),out=ear().createBuffer(b.numberOfChannels,n,b.sampleRate),src=[...Array(b.numberOfChannels).keys()].map(c=>b.getChannelData(c)),dst=src.map((_,c)=>out.getChannelData(c)),a=src[0];let last=0
 for(let o=0;o+size<=n;o+=step){
  let p=Math.min(b.length-size,Math.round(o*k));if(p<0)break
  if(o){const want=last+step;let best=-Infinity,at=p;for(let q=Math.max(0,p-seek);q<=Math.min(b.length-size,p+seek);q+=4){let s=0;for(let i=0;i<step;i+=8)s+=a[q+i]*(a[want+i]||0);if(s>best){best=s;at=q}}p=at}
  for(let c=0;c<src.length;c++)for(let i=0;i<size;i++){const w=i<step?(o?i/step:1):2-i/step;dst[c][o+i]+=src[c][p+i]*w}
  last=p
 }
 return out
}
async function voice(r){const b=await sound(r.c.clip);if(!b||r.v===1)return b;const k=r.c.clip+'@'+r.v;if(!slow.has(k))slow.set(k,stretch(b,r.v));return slow.get(k)}
const warm=()=>{for(const id of new Set(cuts.map(c=>c.clip)))if(clip(id))sound(id)} // 打开页面就先读好，点播放不用等
function line_(r,n){ // 这一段声音从哪响到哪、怎么升怎么降（以画面开头为 0）
 const tail=n&&n.c.join!=='cut'?n.lead:0;return {a:-r.early,z:r.len+r.late+r.over,up:r.early?Math.min(.25,r.early):r.lead||(r.flowIn?0:.04),down:r.late?Math.min(.25,r.late):tail||r.over||(r.flow?0:.02)}
}
function speak(rows,bufs,from,t0){
 rows.forEach((r,i)=>{
  const b=bufs[i];if(!b)return;const {a,z,up,down}=line_(r,rows[i+1]),x0=Math.max(a,from-r.from),x1=Math.min(z,(b.duration-r.c.in/r.v));if(x1-x0<.01)return
  const s=ctx.createBufferSource(),g=ctx.createGain(),T=x=>t0+r.from+x-from,loud=x=>ramp(x-a,up)*ramp(z-x,down);s.buffer=b;s.connect(g).connect(ctx.destination)
  g.gain.setValueAtTime(loud(x0),Math.max(0,T(x0)));for(const x of [a+up,z-down,z].sort((p,q)=>p-q))if(x>x0+.001)g.gain.linearRampToValueAtTime(loud(x),T(x))
  s.start(Math.max(0,T(x0)),Math.max(0,r.c.in/r.v+x0),x1-x0);live.push(s)
 })
}
const hush=()=>{for(const s of live)try{s.stop();s.disconnect()}catch{}live=[]}
function show(t=at){
 at=Math.max(0,Math.min(t,total()));const rows=laid();if(!rows.length){mix([],0);return head()}
 const t_=Math.min(at,total()-.02);now=indexAt(t_,rows);mix(rows,t_)
 if(!playing)for(const r of rows){const v=pool.get(r.c.id);if(v){v.end=false;pace(v,r.v);goTo(v,at<r.from?r.c.in-preroll(r)*r.v:spotIn(r,Math.min(r.from+r.len-.02,at)))}}
 head()
}
const seek=t=>{const was=playing;stop();show(t);if(was)play()}
function chase(rows){ // 画面追着声音走
 for(const r of rows){
  const v=pool.get(r.c.id);if(!v)continue;const ahead=r.from-at,seen=ahead<=0
  if(at>=r.from+r.len+.05||ahead>preroll(r)+boot){if(!v.paused)v.pause();v.met=v.end=false;continue}
  if(v.end)continue
  if(seen&&last(r,v)){v.end=true;v.pause();continue} // 停在自己的最后一帧，不露出后面的
  if(v.paused){if(v.ended)continue;const p=seen?spotIn(r,at):r.c.in-Math.min(preroll(r),ahead)*r.v;if(Math.abs(v.currentTime-p)>.12)goTo(v,p);v.led=!seen;v.play().catch(()=>{});continue}
  if(!seen||v.seeking||v.readyState<2)continue
  const off=(r.c.in-v.currentTime)/r.v-ahead // 正数：画面落后了。中途改快慢会让播放器自己顿一下，所以差得不多就不动它
  if(!v.met){v.met=true;if(v.led&&Math.abs(off)<.3)boot=Math.max(0,Math.min(.15,boot+off*.3))}
  if(Math.abs(off)>.4)goTo(v,spotIn(r,at));else if(Math.abs(off)>.15)pace(v,r.v*(off>0?1.1:.9));else if(Math.abs(off)<.03)pace(v,r.v)
 }
}
async function play(){
 if(!laid().length)return
 if(at>=total()-.05)show(0)
 if(view!=='edit'){view='edit';draw()}
 opened.clear();for(const v of pool.values())v.end=false;playing=true;show();line();const mine=++turn,rows=laid();ear()
 const bufs=await Promise.all([Promise.all(rows.map(r=>r.m?voice(r):null)),Promise.race([ctx.resume(),new Promise(r=>setTimeout(r,400))])]).then(r=>r[0])
 for(const end=performance.now()+1500;performance.now()<end;){const v=pool.get(rows[now].c.id);if(!v||v.readyState>2&&!v.seeking)break;await new Promise(r=>setTimeout(r,20))}
 if(mine!==turn||!playing)return
 const from=at,heard=ctx.state==='running',tick=heard?()=>ctx.currentTime-Math.min(.3,ctx.outputLatency||ctx.baseLatency||0):()=>performance.now()/1000,t0=(heard?ctx.currentTime:tick())+.06
 if(heard)speak(rows,bufs,from,t0)
 const step=()=>{
  if(!playing||mine!==turn)return
  at=Math.max(at,from+tick()-t0);const all=total(rows)
  if(at>=all-.01){at=all;stop();return show()}
  now=indexAt(at,rows);mix(rows,at);chase(rows);head();raf=requestAnimationFrame(step)
 };step()
}
function stop(){turn++;hush();if(!playing)return;playing=false;cancelAnimationFrame(raf);for(const v of pool.values())v.pause();line()}

// ---- 画面 ----
const btn=(act,html,cls='soft',tip='',off=false)=>`<button type="button" class="${cls}" data-act="${act}"${tip?` title="${esc(tip)}"`:''}${off?' disabled':''}>${html}</button>`
const lastTake=()=>st.takes.at(-1),shape=(l,f)=>JSON.stringify([f?.look||'keep',!!f?.bars,l.map(c=>[c.clip,c.in,c.out,c.join,c.speed||1,c.early||0,c.late||0,(c.texts||[]).map(t=>[t.kind,t.text,t.at,t.len])])]),sameAs=t=>!!t&&shape(t.cuts,t.finish)===shape(cuts,fin)
const STEPS=['整理剧本和分镜','看每段的画面，听声音','按你要的感觉剪第一遍','自己检查，再改一遍','合成成片']
function draw(){if(!st)return;skin();library();heading();stage();line();track()}
function library(){
 const used=new Map();for(const c of cuts)used.set(c.clip,(used.get(c.clip)||0)+1)
 const parts=[...new Set(st.clips.map(c=>c.part||c.id))];$('#count').textContent=st.clips.length?parts.length+' 段':''
 put($('#clips'),parts.map(k=>{
  const all=st.clips.filter(c=>(c.part||c.id)===k),open=wide.has(k),own=open?all:all.filter((c,i)=>!i||used.get(c.id)),rest=all.length-own.length
  return `<section><h3 class="truncate" title="${esc(own[0].name)}">${own[0].part?'第 '+own[0].part+' 段':'其他'}<span class="truncate">${esc(own[0].name)}</span></h3>${own.map(c=>`<button type="button" class="clipCard" data-clip="${c.id}" title="点一下放到最后，也可以拖到下面的片段轨里"><span class="pic"><img alt="" loading="lazy" draggable="false" src="/clip/${c.id}">${c.star?'<em>定稿</em>':''}<i>${c.seconds.toFixed(1)} 秒</i></span><span class="meta"><b>第 ${c.version} 版</b><small>${used.get(c.id)?'已用'+(used.get(c.id)>1?' '+used.get(c.id)+' 次':''):''}</small>${ico('plus')}</span></button>`).join('')}${rest||open&&all.length>1?`<button type="button" class="more" data-act="wide:${k}">${ico(open?'down':'right')}${open?'收起':'另外 '+rest+' 版'}</button>`:''}</section>`}).join('')||vacant('video','「视频」页做好的片段会出现在这里','','','tiny'))
}
function heading(){
 const has=cuts.length,t=lastTake(),same=sameAs(t),busy=!!doing,raw=st.raw
 put($('#heading'),`<div class="titleBlock"><h1 class="truncate">剪辑</h1><div class="sub said ${oops&&!raw?'oops':''}" title="${esc(oops&&!raw?oops:st.say)}">${esc(raw||doing==='plan'?'':oops?oops:st.say||(has?'拖片段两头改长短，按住中间拖着换顺序':''))}</div></div>
 ${st.takes.length&&doing!=='plan'?`<div class="pills" role="group" aria-label="看哪个">${[['edit','预览'],['take','成片']].map(([k,n])=>`<button type="button" data-act="view:${k}" aria-pressed="${view===k}">${n}</button>`).join('')}</div>`:''}
 ${busy?doing==='render'?`<div class="work" role="status"><i class="spin"></i><span>${esc(note.replace(/^\d\|/,'')||'正在合成')}</span>${btn('halt','停止')}</div>`:'':raw?'':has||st.clips.length?btn('ai',ico('spark')+(st.say?'重新剪':'AI 剪辑'),'soft','重新选感觉，让 AI 再剪一遍')+(same?view==='take'?'':btn('make',ico('film')+'看成片','solid','片段没有改过，成片就是最新的'):btn('make',ico('film')+'生成成片','solid','把现在的样子在本机合成，不花额度',!has)):''}`)
}
const listed=l=>l.length>6?l.slice(0,6).join('、')+' 等 '+l.length:l.join('、')
function stage(){
 const b=$('#blank'),card=html=>{b.dataset.url='';if(b.querySelector('video'))b._html='';b.hidden=false;$('#screen').hidden=true;put(b,html)}
 if(doing==='plan'){const [,n,text]=note.match(/^(\d)\|(.*)$/)||[0,1,note],k=+n;return card(`<div class="empty cutting" role="status"><b>${esc($('[data-brain]').textContent||'AI')} 正在剪</b><p>可以先去别的页面，剪好了会放在这里，不会弹窗。</p><ol>${STEPS.map((s,i)=>`<li class="${i+1<k?'past':i+1===k?'now':''}">${i+1<k?ico('check'):i+1===k?'<i class="spin"></i>':'<i class="dot"></i>'}<span>${s}</span>${i+1===k?`<small class="truncate">${esc(text)}</small>`:''}</li>`).join('')}</ol>${k===5?btn('halt','停止合成'):''}</div>`)}
 const t=view==='take'&&(st.takes.find(t=>t.n===take)||lastTake())
 if(t){take=t.n;stop();b.hidden=false;const url=t.url;if(b.dataset.url!==url){b.dataset.url=url;b._html='';b.innerHTML=`<video class="done" controls playsinline src="${url}"></video>`}$('#screen').hidden=true;return}
 if(st.raw&&cuts.length){const m=st.missing;return card(`<div class="empty invite"><div class="fan">${cuts.slice(0,5).map(c=>`<img alt="" src="/clip/${c.clip}">`).join('')}</div><b>${cuts.length} 段视频准备好了，还没有剪</b>${oops?`<p class="oops" role="alert">${esc(oops)}</p>`:''}<p>先选想剪成什么感觉。AI 会照着剧本和分镜，看完每段的画面再剪，剪好送回这里给你微调。${m.length?'<br>第 '+listed(m)+' 段还没定稿，这次先不剪进去。':''}</p><div class="acts">${btn('ai',ico('spark')+'开始剪辑','solid')}${btn('hand','自己动手剪','soft','按顺序铺好，自己改长短、换顺序')}</div></div>`)}
 b.dataset.url='';$('#screen').hidden=!cuts.length;b.hidden=!!cuts.length;const film=st.clips.length
 if(!cuts.length)card(film?vacant('cut','片段轨是空的','点左边的片段放进来，或让 AI 直接剪一条。',btn('ai',ico('spark')+'开始剪辑','solid')):vacant('video','还没有能剪的视频','在「视频」页给每一段定稿，这里就可以开始剪。',btn('video','去视频页','solid')))
}
function late(){ // 新定稿、还没放进片段轨的
 const have=new Set(cuts.map(c=>clip(c.clip)).filter(Boolean).map(m=>m.part||m.id));return st.clips.filter(c=>c.star&&!have.has(c.part||c.id))
}
const theWord=()=>word&&cuts.flatMap(c=>c.texts||[]).find(t=>t.id===word)
const SPEEDS=[.5,.6,.75,1,1.25,1.5,2]
function line(){
 if(st.raw||doing==='plan')return put($('#line'),'')
 const c=cut(),i=cuts.indexOf(c),m=c&&clip(c.clip),w=theWord(),t=view==='take'&&(st.takes.find(t=>t.n===take)||lastTake()),news=cuts.length?late():[]
 if(t)return put($('#line'),`<div class="grow"><b class="truncate">第 ${t.n} 版成片</b><small class="truncate">${t.seconds} 秒 · ${t.w} × ${t.h} · ${t.count} 个片段 · ${new Date(t.time*1000).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}${sameAs(t)?'':' · 之后又改过片段'}</small></div>
  ${st.takes.length>1?`<select id="takes" aria-label="看哪一版">${[...st.takes].reverse().map(x=>`<option value="${x.n}" ${x.n===t.n?'selected':''}>第 ${x.n} 版 · ${x.seconds} 秒</option>`).join('')}</select>`:''}${sameAs(t)?'':btn('undoTo','回到这一版的片段','soft','把片段轨换成合成这一版时的样子，可以撤销')}${btn('reveal',ico('folder'),'icon','在访达中显示')}${btn('trash',ico('trash'),'icon','删除这一版')}${btn('save',ico('import')+'下载','solid')}`)
 put($('#line'),!cuts.length?'':`${btn('play',playing?'<svg class="ic" viewBox="0 0 24 24"><path d="M9 6v12M15 6v12" stroke-width="2.4"/></svg>':ico('play'),'icon playBtn','播放或暂停（空格）')}<span class="time"><b id="clock">${clock(at)}</b> / ${clock(total())}</span>
 ${w?`<label class="num wordBox">${w.kind==='title'?'片名':'字幕'}<input id="wordText" maxlength="60" value="${esc(w.text)}" aria-label="文字内容"></label><label class="num">停<input id="wordLen" inputmode="decimal" value="${w.len}" aria-label="停几秒">秒</label><div class="grow"></div>${btn('wordDrop',ico('trash'),'icon','删掉这行字（Delete）')}`:c?`<div class="grow"><b class="truncate">${i+1}. ${esc(nameOf(m))}</b><small class="truncate" title="${esc(c.why)}">${esc(m?c.why||'第 '+m.version+' 版 · 原片 '+m.seconds+' 秒':'请替换或移走它')}</small></div>
 ${m?`<label class="num">从<input id="numIn" inputmode="decimal" value="${round(c.in)}" aria-label="从第几秒开始">到<input id="numOut" inputmode="decimal" value="${round(c.out)}" aria-label="到第几秒结束">秒</label><select id="speed" aria-label="播放快慢" title="播放快慢">${[...new Set([...SPEEDS,c.speed||1])].sort((a,b)=>a-b).map(v=>`<option value="${v}" ${v===(c.speed||1)?'selected':''}>${v===1?'原速':v<1?'慢放 '+v+'×':'加快 '+v+'×'}</option>`).join('')}</select>`:''}
 ${i?`<div class="zSeg join" role="radiogroup" aria-label="和前一段怎么接">${JOINS.map(([k,n])=>`<button type="button" role="radio" data-act="join:${k}" aria-checked="${c.join===k}" title="${k==='cut'?'和前一段直接接上':k==='dissolve'?'和前一段慢慢融在一起，半秒':'前一段变黑，再亮起这一段'}">${n}</button>`).join('')}</div>`:''}`:`<div class="grow"><small class="truncate">${news.length?'有 '+news.length+' 段新定稿还没放进来':'点一个片段，可以改长短、替换、换接法'}</small></div>${news.length?btn('late',ico('plus')+'按顺序放进来'):''}<select id="look" aria-label="整条片子的质感" title="整条片子的质感">${Object.entries(st.looks).map(([k,v])=>`<option value="${k}" ${k===fin.look?'selected':''}>质感 · ${v.name}</option>`).join('')}</select>${btn('bars','宽银幕黑边',fin.bars?'soft on':'soft','上下加黑边，再点一下去掉')}`}
 ${w?'':btn('split',ico('scissors'),'icon','从播放线切成两段（S）')+btn('wordAdd',ico('text'),'icon','在播放线这里加一行字')}${c&&!w?btn('swap',ico('swap')+'替换','soft','换成别的视频')+btn('drop',ico('trash'),'icon','从片段轨里移走，视频还在（Delete）'):''}<span class="sep"></span>${btn('undo',ico('undo'),'icon','撤销（⌘Z）',!past.length)}${btn('redo',ico('undo'),'icon flip','重做（⇧⌘Z）',!next.length)}`)
}
const HIGH=62,tileW=m=>Math.max(34,Math.round(HIGH*m.w/m.h))
function tiles(r,wide){const m=r.m;if(!m)return '';const w=tileW(m),n=Math.ceil(wide/w);let out='';for(let k=0;k<n&&k<80;k++){const t=r.c.in+k*w/pps*r.v,f=Math.max(0,Math.min(FRAMES-1,Math.floor(t/m.seconds*FRAMES)));out+=`<i style="width:${w}px;background-image:url(/film/strip/${m.id});background-size:${w*FRAMES}px 100%;background-position:${-f*w}px 0"></i>`}return out}
function scale(){const box=$('#track').clientWidth-36,all=total()||1;pps=Math.max(12,Math.min(120,Math.max(6,box/all)*zoom))}
const waves=new Map() // 每段的声音起伏，用到才去取
function wave(r,wide){
 if(!r.m?.audio)return '';const w=waves.get(r.m.id);if(!w){if(w===undefined){waves.set(r.m.id,null);fetch('/film/sound/'+r.m.id).then(x=>x.json()).then(x=>{waves.set(r.m.id,x.wave||[]);if(!drag)track()}).catch(()=>waves.delete(r.m.id))}return ''}
 const n=Math.max(2,Math.floor(wide/3)),a=r.c.in-r.early*r.v,z=r.c.out+r.late*r.v;let d='';for(let k=0;k<n;k++){const v=w[Math.floor((a+(z-a)*k/n)*10)]??-60,h=Math.max(1,(v+54)/50*20);d+=`M${k*3+1.5} ${13-h/2}v${h}`}return `<svg width="${wide}" height="26" aria-hidden="true"><path d="${d}"/></svg>`
}
function track(hold=null){
 const box=$('#track');box.hidden=!cuts.length||st.raw||doing==='plan';if(box.hidden)return
 if(!hold)scale();const rows=laid(),all=total(rows),gap=[1,2,5,10,15,30,60].find(g=>g*pps>=54)||60,said=rows.some(r=>r.c.texts?.length)
 box.classList.toggle('said',said);let marks='';for(let t=0;t<=all;t+=gap)marks+=`<span style="left:${t*pps}px">${Math.floor(t/60)}:${String(t%60).padStart(2,'0')}</span>`
 const blocks=rows.map((r,i)=>{
  const after=rows[i+1],over=r.c.join==='dissolve'?r.lead/2:0,tail=after?.c.join==='dissolve'?after.lead/2:0,left=(r.from+over)*pps,w=Math.max(10,(r.len-over-tail)*pps-3),on=r.c.id===sel&&!word
  const sw=Math.max(6,(r.early+r.len+r.late)*pps-3)
  return `<div class="cut ${on?'on':''} ${r.m?'':'lost'}" role="button" tabindex="0" aria-label="${i+1}，${esc(nameOf(r.m))}，${r.len.toFixed(1)} 秒" aria-pressed="${on}" data-cut="${r.c.id}" style="left:${left}px;width:${w}px"><div class="tiles">${tiles(r,w)}</div><b class="truncate">${i+1}　${esc(r.m?.name||'视频已删除')}</b><u>${r.v!==1?r.v+'× · ':''}${r.len.toFixed(1)} 秒</u>${i&&r.c.join!=='cut'?`<em title="${r.c.join==='fade'?'黑场':'叠化'}">${r.c.join==='fade'?'黑':'叠'}</em>`:''}<s class="grip l" data-grip="in" title="拖动改开头"></s><s class="grip r" data-grip="out" title="拖动改结尾"></s></div>`
   +(r.m?.audio?`<div class="snd ${on?'on':''} ${r.early||r.late?'slid':''}" data-snd="${r.c.id}" title="这一段的声音。拖两头，让它比画面早到或晚走" style="left:${(r.from-r.early)*pps}px;width:${sw}px">${wave(r,sw)}${i?'<s class="grip l" data-grip="early"></s>':''}<s class="grip r" data-grip="late"></s></div>`:'')
   +(r.c.texts||[]).map(t=>`<button type="button" class="word truncate ${t.id===word?'on':''}" data-word="${t.id}" title="点一下改字" style="left:${(r.from+(t.at-r.c.in)/r.v)*pps}px;width:${Math.max(16,t.len*pps-3)}px">${t.kind==='title'?'<i>片名</i>':''}${esc(t.text)}</button>`).join('')}).join('')
 const el=$('#strip');el.style.width=Math.max(all*pps,box.clientWidth-36)+'px';put(el,`<div class="ruler">${marks}</div>${blocks}<div id="mark" hidden></div><div id="head"><i></i></div>`);head()
}
function head(){
 const h=$('#head');if(h)h.style.transform=`translateX(${at*pps}px)`;const c=$('#clock');if(c)c.textContent=clock(at)
 if(playing){const b=$('#track'),x=at*pps+18;if(x>b.scrollLeft+b.clientWidth-40)b.scrollLeft=x-60}
}

// ---- 拖动：两头改长短，中间换顺序，左边的片段拖进来 ----
let drag=null
const spot=x=>{const r=$('#strip').getBoundingClientRect();return Math.max(0,(x-r.left)/pps)}
function gapAt(x,skip){const rows=laid(),t=spot(x);let i=rows.length;for(const r of rows)if(t<r.from+r.len/2){i=r.i;break}return i}
document.addEventListener('pointerdown',e=>{
 if(e.button||!st)return
 const text=e.target.closest('.word');if(text){word=text.dataset.word;sel='';stop();if(view!=='edit')view='edit';const r=laid().find(r=>r.c.texts?.some(t=>t.id===word)),w=theWord();show(r.from+(w.at-r.c.in)/r.v+Math.min(.6,w.len/2));return draw()}
 const grip=e.target.closest('.grip'),b=e.target.closest('.cut,.snd'),card=e.target.closest('.clipCard'),rule=e.target.closest('#track')
 if(!b&&!card&&!rule)return
 if(rule){e.preventDefault();$('#track').focus({preventScroll:true})}
 if(b){sel=b.dataset.cut||b.dataset.snd;word=''}
 if(grip){if(doing)return say('正在处理，做完再改');stop();view='edit';const r=laid().find(r=>r.c.id===sel);if(!r.m)return;drag={kind:grip.dataset.grip,x:e.clientX,r,was:clone(r.c),id:e.pointerId};document.body.classList.add('sizing')}
 else if(b?.dataset.snd)drag=null
 else if(b)drag={kind:'move',x:e.clientX,y:e.clientY,el:b,id:e.pointerId}
 else if(card)drag={kind:'new',x:e.clientX,y:e.clientY,el:card,clip:card.dataset.clip,id:e.pointerId}
 else{drag={kind:'head',id:e.pointerId};sel='';word='';if(view!=='edit')view='edit';stop();show(spot(e.clientX))}
 if(b||rule)draw()
})
addEventListener('pointermove',e=>{
 const d=drag;if(!d||e.pointerId!==d.id)return
 if(d.kind==='head')return show(spot(e.clientX))
 if(d.kind==='early'||d.kind==='late'){
  const move=(e.clientX-d.x)/pps*(d.kind==='early'?-1:1),c=cut();if(!c)return;d.on=true;const room=d.kind==='early'?Math.min(c.in/d.r.v,d.r.from):(d.r.m.seconds-c.out)/d.r.v,n=round(Math.max(0,Math.min(2,room,(d.was[d.kind]||0)+move)));if(n>=.05)c[d.kind]=n;else delete c[d.kind];d.full=room<.05;track(true);line();return
 }
 if(d.kind==='in'||d.kind==='out'){
  const move=(e.clientX-d.x)/pps*d.r.v,c=cut();if(!c)return;d.on=true;if(d.kind==='in')delete c.early;else delete c.late
  if(d.kind==='in')c.in=round(Math.max(0,Math.min(d.was.out-LEAST,d.was.in+move)));else c.out=round(Math.min(d.r.m.seconds,Math.max(d.was.in+LEAST,d.was.out+move)))
  track(true);const el=document.querySelector(`[data-cut="${sel}"]`);if(d.kind==='in'&&el){const x=(d.r.from+(c.join==='dissolve'?d.r.lead/2:0)+(c.in-d.was.in)/d.r.v)*pps+'px';el.style.left=x;const s=document.querySelector(`[data-snd="${sel}"]`);if(s)s.style.left=x}
  const r=laid().find(r=>r.c.id===sel);show(d.kind==='in'?r.from+(r.lead||0)+.001:r.from+r.len-.03);line();return
 }
 if(!d.on&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<6)return
 if(!d.on){if(doing){drag=null;return say('正在处理，做完再改')}d.on=true;stop();const g=document.createElement('div'),m=clip(d.clip||cut()?.clip);g.id='ghost';g.innerHTML=(m?`<img alt="" src="/clip/${m.id}">`:'')+`<b>${esc(nameOf(m))}</b>`;document.body.append(g);if(d.kind==='move')document.querySelector(`[data-cut="${sel}"]`)?.classList.add('away')}
 $('#ghost').style.transform=`translate(${e.clientX+12}px,${e.clientY-30}px)`
 const t=$('#track').getBoundingClientRect(),over=!$('#track').hidden&&e.clientY>t.top-30&&e.clientY<t.bottom+30,mark=$('#mark')
 d.to=d.kind==='move'||over?gapAt(e.clientX):null;if(!cuts.length&&e.clientX>$('main').getBoundingClientRect().left)d.to=0
 if(mark){mark.hidden=d.to===null;if(d.to!==null){const rows=laid();mark.style.left=(d.to<rows.length?rows[d.to].from:total(rows))*pps-2+'px'}}
 if(over||d.kind==='move'){const b=$('#track');if(e.clientX>t.right-40)b.scrollLeft+=12;else if(e.clientX<t.left+40)b.scrollLeft-=12}
})
function release(e){
 const d=drag;if(!d||e.pointerId!==d.id)return;drag=null;$('#ghost')?.remove();document.body.classList.remove('sizing')
 if(['in','out','early','late'].includes(d.kind)){if(!d.on)return;const i=cuts.findIndex(c=>c.id===sel),end=clone(cuts[i]);cuts[i]=d.was;if(e.type==='pointercancel')return draw();if(d.full)say('原片'+(d.kind==='early'?'前面':'后面')+'没有更多声音了。先把片段的这一头剪短一点，就能拖了');if(d.kind==='in'||d.kind==='out')end.why='';if(end.texts)end.texts=end.texts.filter(t=>t.at<end.out&&t.at>=end.in-.001);return change(()=>{cuts[i]=end})}
 if(!d.on||e.type==='pointercancel'){if(d.kind==='move'&&!d.on){const rows=laid(),r=rows.find(r=>r.c.id===sel);if(r&&(at<r.from||at>r.from+r.len))show(r.from+r.lead+.01)}if(d.on)draw();return}
 d.done=true;swallow=Date.now()
 if(d.kind==='new'){if(d.to!==null)insert(clip(d.clip),d.to);return}
 const i=cuts.findIndex(c=>c.id===sel),to=d.to>i?d.to-1:d.to;change(()=>{const [c]=cuts.splice(i,1);cuts.splice(to,0,c)});if(i!==to)say('现在是第 '+(to+1)+' 个')
}
let swallow=0
addEventListener('pointerup',release);addEventListener('pointercancel',release)
$('#track').addEventListener('wheel',e=>{if(e.ctrlKey||e.metaKey){e.preventDefault();const t=spot(e.clientX);zoom=Math.max(1,Math.min(12,zoom*Math.exp(-e.deltaY*.01)));track();$('#track').scrollLeft=t*pps+18-(e.clientX-$('#track').getBoundingClientRect().left)}},{passive:false})
new ResizeObserver(()=>st&&!drag&&track()).observe($('#track'))

// ---- 弹窗 ----
const box=$('#box');let picked=''
const open=(title,body,foot,wide)=>{box.className='modal'+(wide?' wide':'');box.innerHTML=`<div class="row"><h2>${title}</h2><button type="button" class="icon soft" data-act="shut" aria-label="关闭">${ico('close')}</button></div>${body}<div class="bottomrow">${foot}</div>`;box.showModal();box.focus()}
box.addEventListener('click',e=>{if(e.target===box)box.close()})
async function tools(){ // 没装剪辑工具：说清楚，带过去装
 if(!st.ready)Object.assign(st,{ready:(await ask('open')).ready})
 if(st.ready)return true
 open('先装剪辑工具','<p class="sub big">合成要用到 OpenMontage 和 Remotion，都是免费的，装一次就行，大约 750 MB。装在自己的文件夹里，不影响别的软件。<br>没装之前，也可以先在这里排顺序、改长短、看预览。</p>',btn('shut','以后再说')+btn('install','去安装','solid'));return false
}
let extra=''
function ai_(){
 const parts=new Set([...cuts.map(c=>clip(c.clip)).filter(Boolean),...late()].map(m=>m.part||m.id)).size,face=clip(cuts[0]?.clip)||st.clips[0]
 const chip=(g,x)=>{const on=(want[g.id]||[]).includes(x.id)||g.id==='look'&&!want.look?.length&&x.id==='keep';return `<button type="button" role="${g.many>1?'checkbox':'radio'}" aria-checked="${on}" data-act="tag:${g.id}:${x.id}">${g.id==='look'?`<img alt="" src="/clip/${face.id}" style="filter:${st.looks[x.id].filter}">`:''}<b>${x.name}</b>${x.tip?`<small>${x.tip}</small>`:''}</button>`}
 return `<div class="scroll brief">${st.tags.map(g=>`<section><h3>${g.name}${g.many>1&&g.many<9?`<small>最多 ${g.many} 个</small>`:g.many>1?'<small>可多选</small>':''}</h3><div class="opts ${g.id} ${g.rows[0].tip?'two':''}" role="group" aria-label="${g.name}">${g.rows.map(x=>chip(g,x)).join('')}</div></section>`).join('')}
 </div><div class="brief own"><section><h3>自己写<small>选填</small></h3><textarea id="wish" rows="2" maxlength="2000" placeholder="例如：结尾多停两秒；第 3 段放到最前面；整体像王家卫的电影">${esc(extra)}</textarea></section></div>`
}
async function ai(){
 if(!await tools())return
 if(!cuts.length&&!late().length)return say('还没有定稿的视频。先到「视频」页给每一段定稿')
 want=clone(st.brief||{});extra=st.wish||'';open('想剪成什么感觉？',`<p class="sub big">点一下选中，再点一下取消。不选的由 AI 按剧本决定。</p>${ai_()}`,`<span class="cost">${esc($('[data-brain]').textContent||'AI')} · 用 2 次文字额度 · 约 2 到 4 分钟${st.takes.length||past.length?'<br>现在的排法会被换掉，点撤销能回来':''}</span>`+btn('shut','取消')+btn('aiGo',ico('spark')+'开始剪辑','solid'),true);box.classList.add('briefBox')
}
async function work(kind,op,body){
 stop();doing=kind;note='正在准备';oops='';draw()
 const mine=st.project,was=snap()
 try{const r=await ask(op,body,t=>{note=t;if(st.project===mine&&doing){heading();stage()}});if(st.project===mine){if(op==='plan'){past.push(was);next=[]}take_(r)}return true}
 catch(e){fail(e);if(st.project===mine&&!/已停止/.test(e?.message))oops=e?.message||String(e);if(op==='plan'){const r=await ask('open',{project:mine}).catch(()=>null);if(r&&st.project===mine)take_(r)}return false}finally{if(st.project===mine){doing='';draw();if(view==='edit')show()}}
}
function take_(r){st=r;cuts=r.cuts;fin=r.finish;word='';if(!cut())sel='';warm()}
async function aiGo(){
 const wish=$('#wish').value.trim(),brief=clone(want);box.close();stop();view='edit';await flush();const mine=st.project;st.brief=brief;st.wish=wish
 if(!await work('plan','plan',{wish,brief,make:true,ticket:uid()})||st.project!==mine)return
 at=0;sel='';if(sameAs(lastTake())){view='take';take=lastTake().n}draw();if(view==='edit')show();say('剪好了')
}
async function make(){
 if(sameAs(lastTake())){view='take';take=lastTake().n;return draw()}
 if(!await tools())return
 const mine=st.project;await flush();if(await work('render','render',{cuts,finish:fin})&&st.project===mine){view='take';take=lastTake().n;draw();say('成片做好了')}
}
function swap(){
 const c=cut(),m=clip(c.clip),list=[...st.clips].filter(x=>x.id!==c.clip).sort((a,b)=>(b.part===m?.part)-(a.part===m?.part));picked=''
 if(!list.length)return say('没有别的视频可以换。同一段多生成几条，就能在这里挑')
 open('换成哪一条？',`<p class="sub big">长短会尽量和现在一样，换好还能再改。</p><div class="scroll swapGrid" role="radiogroup" aria-label="换成哪一条">${list.map(x=>`<button type="button" role="radio" aria-checked="false" data-act="choose:${x.id}"><img alt="" src="/clip/${x.id}"><b class="truncate">${esc(nameOf(x))}</b><small>第 ${x.version} 版 · ${x.seconds.toFixed(1)} 秒${x.star?' · 定稿':''}</small></button>`).join('')}</div>`,btn('shut','取消')+btn('swapGo','换成这条','solid','',true),true)
}
function number(){
 const c=cut(),m=clip(c?.clip);if(!m)return;const a=parseFloat($('#numIn').value),b=parseFloat($('#numOut').value);if(!isFinite(a)||!isFinite(b)){$('#line')._html='';return line()}
 const from=round(Math.max(0,Math.min(m.seconds-LEAST,a))),to=round(Math.min(m.seconds,Math.max(from+LEAST,b)));$('#line')._html='';if(from!==c.in||to!==c.out)change(()=>{if(from!==c.in)delete c.early;if(to!==c.out)delete c.late;Object.assign(c,{in:from,out:to,why:''});if(c.texts)c.texts=c.texts.filter(t=>t.at>=from-.001&&t.at<to)});else line()
}
function typed(){ // 改字、改停留时间
 const w=theWord();if(!w)return;const text=$('#wordText').value.trim().slice(0,60),len=round(Math.max(.4,Math.min(20,parseFloat($('#wordLen').value)||w.len)));$('#line')._html=''
 if(!text)return ACTS.wordDrop();change(()=>Object.assign(theWord(),{text,len}))
}
const ACTS={
 hand(){st.raw=false;view='edit';draw();show();store()},bars(){change(()=>{fin.bars=!fin.bars})},
 tag(v){const [k,id]=v.split(':'),g=st.tags.find(g=>g.id===k),l=want[k]||[];want[k]=l.includes(id)?l.filter(x=>x!==id):g.many===1?[id]:[...l,id].slice(-g.many);extra=$('#wish').value;const top=box.querySelector('.brief').scrollTop;const n=document.createElement('div');n.innerHTML=ai_();box.querySelector('.brief').replaceWith(n.firstElementChild);box.querySelector('.brief').scrollTop=top;box.querySelector(`[data-act="tag:${v}"]`)?.focus({preventScroll:true})},
 wordAdd(){const rows=laid(),r=rows[indexAt(at,rows)];if(!r)return;const t={id:uid(),kind:'line',text:'在这里打字',at:round(Math.min(r.c.out-.1,r.c.in+(at-r.from)*r.v)),len:2};sel='';change(()=>{(cuts[r.i].texts||=[]).push(t);word=t.id});const i=$('#wordText');i?.focus();i?.select()},
 wordDrop(){const id=word;word='';change(()=>{for(const c of cuts)if(c.texts){c.texts=c.texts.filter(t=>t.id!==id);if(!c.texts.length)delete c.texts}})},
 play:()=>playing?stop():play(),split,drop,swap,ai,aiGo,make,shut:()=>box.close(),undo:()=>back(past,next),redo:()=>back(next,past),halt:()=>ask('stop'),
 view(k){stop();view=k;if(k==='take')take=lastTake().n;draw();if(k==='edit')show()},join(k){change(()=>{cut().join=k})},
 choose(k){picked=k;for(const b of box.querySelectorAll('[role=radio]'))b.setAttribute('aria-checked',b.dataset.act==='choose:'+k);box.querySelector('[data-act=swapGo]').disabled=false},
 swapGo(){const m=clip(picked),c=cut();box.close();if(m&&c){change(()=>{const len=c.out-c.in;Object.assign(c,{clip:m.id,in:0,out:round(Math.min(m.seconds,len)),why:''});delete c.early;delete c.late;if(c.texts)c.texts=c.texts.filter(t=>t.kind==='title').map(t=>({...t,at:.2}))});seek(laid().find(r=>r.c.id===c.id).from+.01);say('已换成：'+nameOf(m)+' 第 '+m.version+' 版')}},
 late(){const list=late();change(()=>{for(const m of list){const i=cuts.findIndex(c=>{const o=clip(c.clip);return o&&(o.part||999)>(m.part||999)});cuts.splice(i<0?cuts.length:i,0,fresh(m))}});say('放好了 '+list.length+' 段')},
 undoTo(){const t=st.takes.find(t=>t.n===take);change(()=>{cuts=clone(t.cuts);fin={look:'keep',bars:false,...t.finish}});say('片段轨已换成第 '+t.n+' 版的样子')},
 reveal:()=>ask('reveal',{n:take}),async save(){await ask('export',{n:take});say('已存到「下载」文件夹')},
 trash(){open('删除第 '+take+' 版成片？','<p class="sub big">会移到废纸篓。片段和别的版本都不受影响。</p>',btn('shut','取消')+btn('trashGo','删除','solid'))},
 async trashGo(){box.close();const r=await ask('drop',{n:take});st.takes=r.takes;view=st.takes.length?'take':'edit';take=lastTake()?.n||0;draw();if(view==='edit')show();say('已移到废纸篓')},
 wide(k){const v=isNaN(+k)?k:+k;wide.has(v)?wide.delete(v):wide.add(v);library()},
 install(){box.close();parent.zimuShell?.settings('kit')},video:()=>parent.zimuShell?.go(4)
}
document.addEventListener('click',e=>{
 const card=e.target.closest('.clipCard');if(card&&Date.now()-swallow>300)return doing?say('正在处理，做完再改'):insert(clip(card.dataset.clip))
 const b=e.target.closest('[data-act]');if(!b||b.disabled)return;const [,k,v]=b.dataset.act.match(/^(\w+):?(.*)$/s);Promise.resolve(ACTS[k](v)).catch(fail)
})
document.addEventListener('change',e=>{if(e.target.id==='takes'){take=+e.target.value;draw()}if(/^num/.test(e.target.id))number();if(/^word/.test(e.target.id))typed();if(e.target.id==='speed'){const v=+e.target.value;change(()=>{const c=cut();v===1?delete c.speed:c.speed=v;for(const [k,room] of [['early',c.in/v],['late',(clip(c.clip).seconds-c.out)/v]])if(c[k]>room)delete c[k]})}if(e.target.id==='look'){const v=e.target.value;change(()=>{fin.look=v})}})
addEventListener('keydown',e=>{
 if(e.target.matches('input')&&e.key==='Enter'&&!e.isComposing)return e.target.blur()
 if(!st||st.raw||doing==='plan'||box.open||e.target.matches('input,textarea,select')||e.isComposing)return
 const k=e.key,cmd=e.metaKey||e.ctrlKey
 if(cmd&&k.toLowerCase()==='z'){e.preventDefault();return e.shiftKey?ACTS.redo():ACTS.undo()}
 if(cmd||e.altKey||!cuts.length)return
 const b=e.target.closest?.('.cut')
 if(k===' '){if(e.target.closest?.('button'))e.target.blur();e.preventDefault();return view==='take'?$('.done')?.[$('.done').paused?'play':'pause']():ACTS.play()}
 if(b&&k==='Enter'){sel=b.dataset.cut;return draw()}
 if(view!=='edit')return
 if((k==='Delete'||k==='Backspace')&&word){e.preventDefault();return ACTS.wordDrop()}
 if((k==='Delete'||k==='Backspace')&&cut()){e.preventDefault();return drop()}
 if(k.toLowerCase()==='s')return split()
 if(k==='ArrowLeft'||k==='ArrowRight'){e.preventDefault();seek(at+(k==='ArrowLeft'?-1:1)*(e.shiftKey?1:.1))}
 if(k==='Escape'&&(sel||word)){sel=word='';draw()}
})
{const c=document.createElement('canvas');c.width=c.height=220;const x=c.getContext('2d'),d=x.createImageData(220,220);let s=7;for(let i=0;i<d.data.length;i+=4){s=s*16807%2147483647;d.data[i]=d.data[i+1]=d.data[i+2]=s%256;d.data[i+3]=255}x.putImageData(d,0,0);$('#grain').style.backgroundImage=`url(${c.toDataURL()})`} // 颗粒，和合成时是同一块
$('#folder').insertAdjacentHTML('afterbegin',ico('folder'));$('#placeSet').innerHTML=ico('sliders');$('#brain').insertAdjacentHTML('afterbegin',ico('spark'))
$('#folder').onclick=()=>parent.zimuShell?.folder().catch(fail);$('#placeSet').onclick=()=>parent.zimuShell?.place($('.placeRow').getBoundingClientRect());$('#brain').onclick=e=>parent.zimuShell?.ai(e.currentTarget.getBoundingClientRect())

// ---- 和外壳对接 ----
async function load(id){
 const same=st?.project===id;if(!same)await flush()
 const r=await window.desk.call('film','open',{project:id})
 if(!same){stop();past=[];next=[];sel='';at=0;view='edit';zoom=1;doing='';oops='';mix([],0)}else if(doing||saving)return Object.assign(st,{clips:r.clips,ready:r.ready,missing:r.missing}),draw() // 正在改、正在做的，不被存档盖掉
 take_(r);if(r.doing){doing=r.doing;note=r.note;watch(id)}
 draw();if(view==='edit')show()
}
async function watch(id){while(st.project===id&&doing){await new Promise(r=>setTimeout(r,2000));const r=await window.desk.call('film','open',{project:id}).catch(()=>null);if(!r||st.project!==id)continue;if(r.doing){doing=r.doing;note=r.note;heading();stage()}else{doing='';take_(r);view='edit';if(sameAs(lastTake())){view='take';take=lastTake().n}draw();if(view==='edit')show()}}} // 页面重开过，接着等
window.zimu={ready:()=>true,key:()=>null,title:()=>'',open:load,flush:()=>flush(),pause:stop,theme(d){document.documentElement.classList.toggle('dark',d)}}
