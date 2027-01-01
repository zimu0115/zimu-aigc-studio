'use strict';
// ---- 分镜轨道：时长、景别、视角、运镜上下对齐，横着看就是整部片子的节奏 ----
let view='track',trackScale=null,trackMap=null,trackDrag=null;
const sizeAxis=()=>[...dims.size.opts].reverse();

// 示意图照着动的那一种：自定义的按里面第一种动法来
const moveKind=v=>v?moveSteps(v)[0]||'复合运动':'';
const iconOf={size:sizeIcon,pitch:pitchIcon,motion:moveIcon};

function shotLabel(s,k){const path=stagePath(s,k);return path?path.filter(Boolean).join(' → '):value(s,k)??'待选'}
const boardOf=s=>{const key=shotBoardKeys(s)[0];return key?boardUrl(key):''};

const trackHeights={top:48,clip:92,pitch:98,motion:98};
// 内容变了才重画一遍；缩放、收起侧栏只挪已有的格子（placeTracks），所以跟得上手
function drawTracks(){
 const host=$('tracks'),ids=indices();if(!host.clientWidth)return;
 if(!ids.length){stopZoom();trackMap=null;host.innerHTML='<p class="noShots">当前筛选没有镜头</p>';return}
 const secs=ids.map(i=>value(p.shots[i],'sec')??4),at=[],total=secs.reduce((a,b,j)=>(at[j]=a,a+b),0),levels=sizeAxis();
 const each=f=>ids.map((i,j)=>f(p.shots[i],i,j)).join('');
 const box=(i,j,cls,inner,more='')=>'<div class="cell '+cls+(i===selected?' on':'')+'" data-i="'+i+'" data-j="'+j+'" '+more+'>'+inner+'</div>';
 // 场次
 let top='';const scenes=[];ids.forEach((i,j)=>{const g=p.shots[i].group;if(j&&p.shots[ids[j-1]].group===g)return;let end=j;while(end+1<ids.length&&p.shots[ids[end+1]].group===g)end++;const info=sceneOf(g);scenes.push([at[j],at[end]+secs[end]-at[j]]);
  top+='<button type="button" class="sceneTag" data-scene="'+g+'" title="'+esc(p.groups[g].name)+'"><b>'+esc(p.groups[g].name)+'</b><small>'+esc([info.place,info.light].filter(Boolean).join(' · '))+'</small></button>'});
 const clips=each((s,i,j)=>{const pic=boardOf(s),sec=value(s,'sec');return box(i,j,'clip'+(pic?' pic':''),(pic?'<span class="film" style="background-image:url('+pic+')"></span>':'')+'<span class="clipText"><b>'+esc(s.id)+'</b><em>'+esc(s.title.replace(/^(?:主镜|连接镜)·/,''))+'</em></span><button type="button" class="shotMore" data-more="'+i+'" tabindex="-1" title="加镜头、挪位置、删除" aria-label="镜'+esc(s.id)+'更多操作">⋯</button><span class="secs">'+(sec==null?'待标':sec+' 秒')+'</span><i class="trim" data-trim="'+i+'" title="左右拖，改这一镜的秒数"></i>','role="button" tabindex="0" aria-label="镜'+esc(s.id)+'，'+esc(s.title)+'，'+(sec??'待标')+'秒"')});
 // 景别折线
 const pts=[];ids.forEach((i,j)=>{const nodes=stageNodes(p.shots[i],'size').filter(n=>n.v!=null);nodes.forEach((n,k)=>pts.push({i,j,stage:n.stage,v:n.v,t:at[j]+secs[j]*(nodes.length>1?.18+.64*k/(nodes.length-1):.5)}))});
 const chart=(ids.includes(selected)?'<i class="pickWash"></i>':'')+'<svg class="sizeLine" aria-hidden="true"><path class="grid"/><path class="line"/><path class="line inside"/></svg>'+pts.map(a=>'<button type="button" class="dot'+(a.i===selected?' on':'')+(a.stage===0?' open':'')+'" data-i="'+a.i+'" data-stage="'+a.stage+'" aria-label="镜'+esc(p.shots[a.i].id)+'景别'+a.v+'，上下拖动可改"><span>'+a.v+'</span></button>').join('');
 const pitch=each((s,i,j)=>{const path=stagePath(s,'pitch')?.filter(Boolean),v=path?.at(-1)??value(s,'pitch');return box(i,j,'eye'+(path?.length>1?' many':''),pitchIcon(v)+'<span>'+esc(shotLabel(s,'pitch'))+'</span>','role="button" tabindex="0" data-pick="pitch" title="点一下换视角"')});
 const motion=each((s,i,j)=>{const v=value(s,'motion');return box(i,j,'move',(s.moveRef?moveStill(s.moveRef):'<span class="look" data-move="'+moveKind(v)+'" style="--sec:'+clamp(secs[j],1.6,5)+'s">'+moveIcon(v)+'</span>')+'<span>'+esc(v||'待选')+'</span>','role="button" tabindex="0" data-pick="motion" title="'+esc(moveTips[v]||v||'点一下选运镜')+'"')});
 const name=(t,tip,h,extra='')=>'<div class="trackName" style="height:'+h+'px"><b>'+t+'</b><small>'+tip+'</small>'+extra+'</div>',row=(cls,h,inner)=>'<div class="track '+cls+'" style="height:'+h+'px">'+inner+'</div>';
 const keep=[host.scrollLeft,host.scrollTop],focus=host.contains(document.activeElement)&&document.activeElement!==host?[document.activeElement.dataset.i,document.activeElement.dataset.pick,document.activeElement.dataset.stage]:null;
 host.innerHTML=name('场次','',trackHeights.top)+row('heads',trackHeights.top,top+'<div class="ticks"></div>')+name('时长','拖右边改长短',trackHeights.clip)+row('clips',trackHeights.clip,clips)+
  name('景别','',0,levels.map(v=>'<i>'+v+'</i>').join(''))+row('sizes',0,chart)+name('视角','相机高低',trackHeights.pitch)+row('eyes',trackHeights.pitch,pitch)+name('运镜','相机怎么动',trackHeights.motion)+row('moves',trackHeights.motion,motion);
 const all=q=>[...host.querySelectorAll(q)],sizes=host.querySelector('.sizes');
 trackMap={ids,secs,at,total,levels,scenes,pts,step:0,H:0,x:[],
  el:{rows:all('.track'),cells:all('.cell'),tags:all('.sceneTag'),wash:host.querySelector('.pickWash'),dots:all('.dot'),ticks:host.querySelector('.ticks'),sizes,names:sizes.previousElementSibling,levels:[...sizes.previousElementSibling.querySelectorAll('i')],svg:sizes.querySelector('svg'),paths:[...sizes.querySelectorAll('path')]}};
 placeTracks();
 host.scrollLeft=keep[0];host.scrollTop=keep[1];
 if(focus)host.querySelector('[data-i="'+focus[0]+'"]'+(focus[1]?'[data-pick="'+focus[1]+'"]':focus[2]!=null?'[data-stage="'+focus[2]+'"]':'.clip'))?.focus({preventScroll:true});
}
// 显示多少东西由最短的那一镜说了算，整条轨道一起变：3 图和字都有，2 图和字、不带片名，1 只留竖排的字，0 只留色块
const fitFull=64,fitArt=46,fitOpen=78;
function levelOf(w){return w>=fitFull?3:w>=fitArt-.5?2:w>=10.5?1:0}
// 一秒占多宽：null 是刚打开时的合适大小，0 是全览（窗口变宽变窄都刚好装下整部片子）
function placeTracks(){
 const m=trackMap,host=$('tracks');if(!m||!host.clientWidth)return;
 const {el,secs,at,total,levels,pts}=m,fit=Math.max(200,host.clientWidth-92-16)/total,low=trackDrag?.trim?Math.min(fit,trackScale):fit,least=Math.min(...secs),scale=clamp(trackScale??Math.max(fit,26,Math.min(84,fitOpen/least)),low,Math.max(low,260)),W=total*scale;
 const H=Math.max(140,host.clientHeight-trackHeights.top-trackHeights.clip-trackHeights.pitch-trackHeights.motion-6),yOf=v=>H-24-(H-50)*levels.indexOf(v)/(levels.length-1),px=n=>n.toFixed(2)+'px';
 Object.assign(m,{fit,scale,W,yOf,x:at.map(t=>t*scale)});
 for(const r of el.rows)r.style.width=px(W+16);
 el.cells.forEach((c,n)=>{const j=n%secs.length;c.style.left=px(m.x[j]);c.style.width=px(secs[j]*scale)});
 const small=least*scale,level=trackDrag?.trim?trackDrag.level:levelOf(small),art=px(Math.min(88,Math.max(38,small-7))),word=px(clamp(small-2.5,8.5,11));m.level=level;
 if(host.dataset.level!==String(level))host.dataset.level=level;
 if(level>1&&m.art!==art)host.style.setProperty('--art',m.art=art);if(level===1&&m.word!==word)host.style.setProperty('--word',m.word=word);
 el.tags.forEach((t,n)=>{t.style.left=px(m.scenes[n][0]*scale);t.style.width=px(Math.max(2,m.scenes[n][1]*scale-4))});
 const step=[1,2,5,10,15,30,60,120,300,600].find(n=>n*scale>=52)||900;
 if(step!==m.step){m.step=step;let t='';for(let n=0;n<=total+.01;n+=step)t+='<i class="tick">'+time(n)+'</i>';el.ticks.innerHTML=t}
 [...el.ticks.children].forEach((t,n)=>{t.style.left=px(n*step*scale)});
 if(H!==m.H){m.H=H;el.sizes.style.height=el.names.style.height=H+'px';el.levels.forEach((n,k)=>{n.style.top=yOf(levels[k])+'px'})}
 if(el.wash){const j=m.ids.indexOf(selected);el.wash.style.left=px(m.x[j]);el.wash.style.width=px(Math.max(2,secs[j]*scale-3))}
 const spot=pts.map(a=>[a.t*scale,yOf(a.v)]);let line='',inside='';
 pts.forEach((a,n)=>{const d=el.dots[n],q=spot[n+1];d.style.left=px(spot[n][0]);d.style.top=px(spot[n][1]);
  if(q){const l='M'+spot[n][0].toFixed(2)+' '+spot[n][1].toFixed(2)+'L'+q[0].toFixed(2)+' '+q[1].toFixed(2);if(a.i===pts[n+1].i)inside+=l;else line+=l}});
 el.svg.setAttribute('width',W);el.svg.setAttribute('height',H);[levels.map(v=>'M0 '+yOf(v)+'H'+W).join(''),line,inside].forEach((d,k)=>el.paths[k].setAttribute('d',d));
 $('zoom').disabled=$('zoomOut').disabled=scale<=fit*1.002;$('zoomIn').disabled=scale>=259;
}
function drawView(){
 const track=view==='track',words=view==='talk'||view==='picked',none=!words&&typeof Story!=='undefined'&&!!Story.blank;$('studioLayout').dataset.view=none?'none':view;$('tracks').hidden=!track||none;$('sheet').hidden=view!=='table'||none;$('talk').hidden=view!=='talk';$('picked').hidden=view!=='picked';$('noBoards').hidden=!none;document.querySelector('.zoom').style.visibility=track?'':'hidden';
 for(const b of document.querySelectorAll('[data-view]')){const on=b.dataset.view===view;b.setAttribute('aria-checked',on);b.tabIndex=on?0:-1}
 $('brainName').textContent=view==='talk'?'剧本讨论':'转换分镜';
 if(words||none){$('viewHint').textContent=view==='picked'?'直接改字，自动保存':'';return words&&typeof Story!=='undefined'?Story.show():undefined}
 $('undoShot').disabled=!lastSteps().length;
 $('viewHint').textContent=track?'上下滑缩放，左右滑移动 · 点片段看详情 · 镜号下的 ⋯ 有更多操作':'每一格都能直接改，自动保存 · 镜号下的 ⋯ 有更多操作';
 track?drawTracks():drawSheet();
}
function revealShot(index){
 if(view!=='table'&&view!=='track')return;
 if(view==='table'){ // 只上下滚，表格比窗口宽时整页不会被带歪
  const box=$('sheet'),row=box.querySelector('[data-row="'+index+'"]');if(!row)return;const a=box.getBoundingClientRect(),b=row.getBoundingClientRect(),head=box.querySelector('thead')?.offsetHeight||0;
  if(b.top<a.top+head)box.scrollTop+=b.top-a.top-head;else if(b.bottom>a.bottom)box.scrollTop+=Math.min(b.bottom-a.bottom,b.top-a.top-head);return}
 const j=trackMap?.ids.indexOf(index),host=$('tracks');if(!(j>=0))return;stopZoom();
 const l=trackMap.x[j],r=l+trackMap.secs[j]*trackMap.scale,room=host.clientWidth-92;
 if(l<host.scrollLeft||r>host.scrollLeft+room)host.scrollLeft=Math.max(0,(l+r-room)/2);
}
// 缩放：记下目标，每一帧靠近一点。手指或鼠标指着的那一秒始终不动
let zooming=null;
function stopZoom(){if(zooming)cancelAnimationFrame(zooming.frame);zooming=null}
function zoomTracks(next,at=null,ease=70){
 if(!trackMap)return;const host=$('tracks'),m=trackMap,off=clamp(at??(host.clientWidth-92)/2,0,host.clientWidth-92),left=zooming&&Math.abs(zooming.left-host.scrollLeft)<1.5?zooming.left:host.scrollLeft;
 const goal=clamp(next,m.fit,Math.max(m.fit,260)),frame=zooming?.frame,last=zooming?.last??performance.now();
 zooming={goal,off,ease,left,last,sec:(left+off)/m.scale,frame};
 const move=now=>{
  const z=zooming,k=trackMap;if(!z||!k)return;const goal=Math.max(z.goal,k.fit),part=matchMedia('(prefers-reduced-motion: reduce)').matches?1:1-Math.exp(-Math.max(4,now-z.last)/z.ease);z.last=now;
  let scale=k.scale*(goal/k.scale)**part;const over=Math.abs(goal/scale-1)<.002;if(over)scale=goal;
  trackScale=scale<=k.fit*1.002?0:scale;placeTracks();
  z.left=clamp(z.sec*trackMap.scale-z.off,0,Math.max(0,trackMap.W+108-host.clientWidth));host.scrollLeft=z.left;
  if(over)zooming=null;else z.frame=requestAnimationFrame(move);
 };
 if(!frame)zooming.frame=requestAnimationFrame(move);
}

// ---- 点一下选景别、视角、运镜：看图选，不用懂术语 ----
let picker=null;
const pickTips={size:{远景:'人很小，看环境',全景:'全身',中全景:'到膝盖',中景:'到腰',中近景:'到胸口',近景:'到肩膀',特写:'整张脸',大特写:'只有局部'},pitch:{大俯拍:'从正上方看',俯拍:'从高处往下',平视:'和眼睛一样高',仰拍:'从低处往上',大仰拍:'贴着脚往上'},motion:moveTips};
function pickValue(anchor,k,i,own){
 picker?.remove();const now=stagePath(p.shots[i],k)?null:value(p.shots[i],k);
 picker=document.createElement('div');picker.id='shotPicker';picker.dataset.kind=k;picker.popover='auto';picker.setAttribute('role','listbox');picker.setAttribute('aria-label',labels[k]);
 picker.innerHTML=dims[k].opts.map(v=>'<button type="button" role="option" aria-selected="'+(v===now)+'" data-value="'+v+'"><span class="look" data-move="'+(k==='motion'?v:'')+'">'+iconOf[k](v)+'</span><b>'+v+'</b><small>'+pickTips[k][v]+'</small></button>').join('')+(k==='motion'?'<button type="button" class="ownMove" role="option" aria-selected="'+(!!p.shots[i].moveRef||isOwnMove(now))+'"><b>自定义运镜…</b><small>'+esc(isOwnMove(now)?now:'几种动法连起来，自己写一句，或照着视频、图片动')+'</small></button>':'');
 document.body.append(picker);const me=picker;
 const take=(v,ref)=>{me.hidePopover();const s=p.shots[i];if(phaseDims.includes(k)&&stagePath(s,k))setPath(s,k,null);k==='motion'?setMove(i,v,ref):setValue(i,k,v);selected=i;render(false)};
 const place=()=>{const a=anchor.getBoundingClientRect(),r=me.getBoundingClientRect();me.style.left=clamp(a.left+a.width/2-r.width/2,8,innerWidth-r.width-8)+'px';me.style.top=clamp(a.bottom+8+r.height<innerHeight-8?a.bottom+8:a.top-r.height-8,8,Math.max(8,innerHeight-r.height-8))+'px'};
 const make=()=>{
  const tiles=me.innerHTML;me.dataset.make='1';me.setAttribute('role','dialog');me.innerHTML='<div></div>';
  moveMaker(me.firstChild,{now,ref:p.shots[i].moveRef||null,used:usedMoves(),done:take,back:()=>{delete me.dataset.make;me.setAttribute('role','listbox');me.innerHTML=tiles;place();me.querySelector('.ownMove').focus()}});place();me.querySelector('.mk').focus({preventScroll:true})};
 me.addEventListener('toggle',e=>{if(e.newState==='closed')me.remove()});
 me.onclick=e=>{if(e.target.closest('.ownMove'))return make();const b=e.target.closest('[data-value]');if(b)take(b.dataset.value)};
 me.onkeydown=e=>{if(me.dataset.make)return;const all=[...me.querySelectorAll('button')],n={ArrowRight:1,ArrowLeft:-1,ArrowDown:k==='pitch'?0:4,ArrowUp:k==='pitch'?0:-4}[e.key];if(n){e.preventDefault();all[clamp(all.indexOf(document.activeElement)+n,0,all.length-1)].focus()}};
 me.showPopover();if(own)return make();place();
 (me.querySelector('[aria-selected=true]')||me.querySelector('button')).focus({preventScroll:true});
}

function installShots(){
 const host=$('tracks');try{const was=localStorage.getItem('script.view');if(['talk','picked','table','track'].includes(was))view=was}catch{}
 for(const b of document.querySelectorAll('[data-view]'))b.onclick=()=>{
  if(view===b.dataset.view)return;view=b.dataset.view;try{localStorage.setItem('script.view',view)}catch{}
  if(typeof dismissWriting==='function')dismissWriting();if(view!=='track')editing=false;render(false);revealShot(selected);
 };
 $('addShot').onclick=()=>addShotAt();$('addScene').onclick=()=>addSceneAfter();$('undoShot').onclick=undoShots;
 const from=()=>zooming?.goal??trackMap?.scale;$('zoomIn').onclick=()=>zoomTracks(from()*1.3);$('zoomOut').onclick=()=>zoomTracks(from()/1.3);$('zoom').onclick=()=>zoomTracks(0);
 host.addEventListener('pointerdown',e=>{
  if(e.button)return;const trim=e.target.closest('[data-trim]'),dot=e.target.closest('.dot');if(!trim&&!dot)return;
  e.preventDefault();const i=Number(trim?trim.dataset.trim:dot.dataset.i),j=trackMap.ids.indexOf(i);
  trackDrag={i,trim:!!trim,stage:dot?Number(dot.dataset.stage):-1,x:e.clientX,y:e.clientY,sec:trackMap.secs[j],from:trackMap.yOf(dot?stageNodes(p.shots[i],'size').find(n=>n.stage===Number(dot.dataset.stage))?.v:null),moved:false,scale:trackScale,level:trackMap.level};
  stopZoom();if(trim)trackScale=trackMap.scale;host.setPointerCapture(e.pointerId);host.classList.add(trim?'trimming':'lifting');
 });
 host.addEventListener('pointermove',e=>{
  const d=trackDrag;if(!d)return;const dx=e.clientX-d.x,dy=e.clientY-d.y;if(!d.moved&&Math.abs(d.trim?dx:dy)<4)return;d.moved=true;
  let done;if(d.trim)done=setValue(d.i,'sec',Math.max(.5,Math.round((d.sec+dx/trackMap.scale)*(e.shiftKey?10:2))/(e.shiftKey?10:2)));
  else{const n=trackMap.levels.length-1,at=clamp(Math.round((trackMap.H-24-(d.from+dy))/((trackMap.H-50)/n)),0,n);done=editStage(d.i,'size',d.stage,trackMap.levels[at])}
  if(done){selected=d.i;drawView();status()}
 });
 const drop=e=>{const d=trackDrag;if(!d)return;trackDrag=null;host.classList.remove('trimming','lifting');if(host.hasPointerCapture(e.pointerId))host.releasePointerCapture(e.pointerId);if(d.trim)trackScale=d.scale;d.done=true;if(d.moved){render(false);if(d.trim&&d.level>1&&trackMap.level<2)zoomTracks(Math.min(260,(fitArt+2)/Math.min(...trackMap.secs)));host.dataset.moved='1';setTimeout(()=>delete host.dataset.moved)}else if(e.type==='pointerup')openPointParameters(d.i)};
 host.addEventListener('pointerup',drop);host.addEventListener('pointercancel',drop);
 const act=(el,e)=>{
  if(el.dataset.more!=null)return shotMenu(el);
  if(el.dataset.scene!=null){const g=Number(el.dataset.scene);selectIndex(p.shots.findIndex(s=>s.group===g));return renameScene(el,g)}
  if(el.dataset.pick){const i=Number(el.dataset.i),k=el.dataset.pick;selectIndex(i);return pickValue(host.querySelector('.cell[data-i="'+i+'"][data-pick="'+k+'"]'),k,i)}
  if(el.classList.contains('clip'))openPointParameters(Number(el.dataset.i));
 };
 host.addEventListener('click',e=>{if(host.dataset.moved)return;const el=e.target.closest('[data-more],[data-scene],[data-pick],.clip');if(el&&!e.target.closest('[data-trim]'))act(el,e)});
 host.addEventListener('keydown',e=>{
  if(e.target.matches('input'))return;const el=e.target.closest('[data-i]'),i=el?Number(el.dataset.i):selected,ids=indices();
  if(['Enter',' '].includes(e.key)&&el){e.preventDefault();return el.classList.contains('dot')?openPointParameters(i,true):act(el,e)}
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();const next=ids[ids.indexOf(i)+(e.key==='ArrowLeft'?-1:1)];if(next==null)return;const same=el?.dataset.pick?'[data-pick="'+el.dataset.pick+'"]':el?.classList.contains('dot')?'.dot':'.clip';selectIndex(next);revealShot(next);return host.querySelector('[data-i="'+next+'"]'+(same==='.dot'?'.dot':same))?.focus({preventScroll:true})}
  if(el?.classList.contains('dot')&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();const stage=Number(el.dataset.stage),now=stageNodes(p.shots[i],'size').find(n=>n.stage===stage)?.v,levels=sizeAxis();if(editStage(i,'size',stage,levels[clamp(levels.indexOf(now)+(e.key==='ArrowUp'?1:-1),0,levels.length-1)])){selected=i;render(false)}}
  if(e.key==='Backspace'||e.key==='Delete'){e.preventDefault();dropShotAt(i)}
 });
 // 上下滑是缩放，左右滑是移动；一次滑动只做一件事，手指稍微滑歪也不会串
 let swipe=null;
 host.addEventListener('wheel',e=>{
  if(!trackMap||trackDrag){if(trackDrag)e.preventDefault();return}
  const unit=e.deltaMode===1?16:e.deltaMode===2?host.clientHeight:1,dx=e.deltaX*unit,dy=e.deltaY*unit,pinch=e.ctrlKey||e.metaKey,now=performance.now();
  if(!pinch){
   const way=e.shiftKey||Math.abs(dx)>=Math.abs(dy)*.8?'x':'y';
   if(!swipe||now-swipe.at>200)swipe={way,turn:0};
   swipe.turn=way===swipe.way?0:swipe.turn+1;if(swipe.turn>3){swipe.way=way;swipe.turn=0}swipe.at=now;
   if(swipe.way==='x'){stopZoom();return}
   if(host.scrollHeight>host.clientHeight+1)return; // 窗口很矮、轨道装不下时，上下滑先用来看下面的轨道
  }
  e.preventDefault();if(dy)zoomTracks((zooming?.goal??trackMap.scale)*Math.exp(-clamp(dy*(pinch?.01:.0034),-.19,.19)),e.clientX-host.getBoundingClientRect().left-92,35);
 },{passive:false});
 let pinch=0;host.addEventListener('gesturestart',e=>{e.preventDefault();pinch=trackMap?.scale||0});host.addEventListener('gesturechange',e=>{e.preventDefault();if(pinch)zoomTracks(pinch*e.scale,e.clientX-host.getBoundingClientRect().left-92,25)});host.addEventListener('gestureend',e=>{e.preventDefault();pinch=0});
 installSheet();
}
// 双击或点场次名：直接改名
function renameScene(el,g){
 const tag=$('tracks').querySelector('[data-scene="'+g+'"]');if(!tag)return;
 const input=document.createElement('input');input.className='sceneName';input.value=p.groups[g].name;input.setAttribute('aria-label','这一场的名字');input.style.left=tag.style.left;input.style.width='min('+tag.style.width+',260px)';
 tag.replaceWith(input);input.select();let over=false;
 const end=ok=>{if(over)return;over=true;const name=input.value.trim();if(ok&&name&&name!==p.groups[g].name){p.groups[g].name=name;mark()}render()};
 input.onblur=()=>end(true);input.onkeydown=e=>{e.stopPropagation();if(e.isComposing)return;if(e.key==='Enter')end(true);if(e.key==='Escape')end(false)};
}
