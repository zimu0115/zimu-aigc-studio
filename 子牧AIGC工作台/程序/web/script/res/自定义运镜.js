'use strict';
// ---- 自定义运镜：先点怎么动，再点快慢和感觉；想得更细才写字。剧本页和预演共用这一份 ----
// 存下来的就是一句话，例如「先环绕，再升起，由慢到快」。写进剧本时外面包一层 自定义「…」，读回来一个字不变
const moveTips={固定:'镜头不动',摇摄:'原地转头看',推近:'慢慢靠近',拉远:'慢慢离开',横移:'平着滑过去',跟拍:'跟着人走',手持跟拍:'跟着走，带晃动',复合运动:'边移动边靠近',环绕:'绕着人转',升起:'从低往高',下降:'从高往低',甩镜:'猛地一转',滑动变焦:'人不变，背景拉近',俯冲:'从高处扎下去',穿越:'穿过门窗缝隙',第一视角:'就像自己在看'};
const ownMove=/自定义「([^「」\n]{1,80})」/;
const {isOwnMove,cleanMove,moveSteps,moveMaker,moveStill}=(()=>{
 const names=Object.keys(moveTips),speeds=['很慢','匀速','由慢到快','由快到慢','突然加速'],feels=['像稳定器一样平滑','手持轻晃','一镜到底'],most=3;
 const safe=t=>String(t??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const isOwnMove=v=>typeof v==='string'&&!!v&&v.length<=80&&!moveTips[v]&&!/[「」\n]/.test(v);
 const cleanMove=t=>String(t||'').replace(/[「」\s｜|]+/g,' ').trim().slice(0,80);
 // 一句话里依次提到了哪几种动法：示意图和预演照着演
 function moveSteps(v){
  if(moveTips[v])return [v];const found=[];let t=String(v||'');
  for(const n of [...names].sort((a,b)=>b.length-a.length)){let k;while((k=t.indexOf(n))>=0){found.push([k,n]);t=t.slice(0,k)+'　'.repeat(n.length)+t.slice(k+n.length)}}
  return found.sort((a,b)=>a[0]-b[0]).map(x=>x[1]);
 }
 const line=o=>{const n=o.moves.length;return cleanMove([...o.moves.map((m,i)=>n<2?m:(i?i===n-1&&n>2?'最后':'再':'先')+m),o.speed,o.feel,o.say.trim()].filter(Boolean).join('，'))};
 // 把存下来的一句话拆回选项，拆不出来的放进输入框
 function split(v){
  const o={moves:[],speed:'',feel:'',say:''};if(!v)return o;const rest=[];
  for(const x of String(v).split('，')){const m=x.replace(/^(?:先|再|最后)/,'');if(moveTips[m]&&o.moves.length<most&&!rest.length)o.moves.push(m);else if(speeds.includes(x)&&!o.speed)o.speed=x;else if(feels.includes(x)&&!o.feel)o.feel=x;else rest.push(x)}
  o.say=rest.join('，');return o;
 }
 // 带了参考的运镜：示意图的位置换成参考的首帧，视频多一个播放标记
 const moveStill=ref=>'<span class="moveStill"'+(ref.kind==='video'?' data-film':'')+'><img alt="运镜参考'+(ref.kind==='video'?'视频的首帧':'图')+'" draggable="false" src="/script/board/'+safe(ref.first)+'"></span>';
 const bare={video:'照参考视频运镜',image:'照参考图运镜'},isBare=v=>Object.values(bare).includes(v);
 // host：放在哪个框里；now：现在的运镜；ref：现在的参考；used：这部片子里已经用过的自定义运镜 [{v,ref}]
 function moveMaker(host,{now,ref:had=null,used=[],done,back}){
  const o=split(now==='固定'||isBare(now)?'':now);let ref=had,busy='';host.classList.add('moveMaker');
  const seen=new Set();used=used.filter(x=>{const k=x.v+(x.ref?.key||'');return !seen.has(k)&&seen.add(k)}).slice(0,6);
  const full=()=>line(o)||(ref?bare[ref.kind]:'');
  const chips=(list,k)=>list.map(n=>'<button type="button" class="mk" data-'+k+'="'+n+'">'+n+'</button>').join('');
  host.innerHTML='<div class="mkHead"><b>自定义运镜</b><button type="button" class="mkBack">返回</button></div>'+
   '<div class="mkBody"><h4>怎么动 <small>按先后点，最多 '+most+' 个</small></h4><div class="mkMoves">'+names.filter(n=>n!=='固定'&&n!=='复合运动').map(n=>'<button type="button" class="mk" data-m="'+n+'" title="'+moveTips[n]+'"><i></i>'+n+'</button>').join('')+'</div>'+
   '<div class="mkTwo"><div><h4>快慢 <small>选填</small></h4><div>'+chips(speeds,'s')+'</div></div><div><h4>感觉 <small>选填</small></h4><div>'+chips(feels,'f')+'</div></div></div>'+
   '<h4>参考画面 <small>选填，照着它的镜头动</small></h4><div class="mkRef"></div>'+
   '<h4><label for="mkSay">还想说得更细 <small>选填</small></label></h4><input id="mkSay" maxlength="50" autocomplete="off" placeholder="例如，从桌面底下升起来，停在她的眼睛上">'+
   (used.length?'<h4>这部片子用过的</h4><div class="mkUsed">'+used.map((x,n)=>'<button type="button" class="mk" data-u="'+n+'">'+(x.ref?moveStill(x.ref):'')+'<span>'+safe(x.v)+'</span></button>').join('')+'</div>':'')+'</div>'+
   '<div class="mkFoot"><p></p><button type="button" class="mkGo solid ink">用这个运镜</button></div>';
  const $=q=>host.querySelector(q),say=$('#mkSay');
  const sync=()=>{
   for(const b of host.querySelectorAll('[data-m]')){const k=o.moves.indexOf(b.dataset.m);b.setAttribute('aria-pressed',k>=0);b.firstChild.textContent=k>=0&&o.moves.length>1?k+1:''}
   for(const b of host.querySelectorAll('[data-s]'))b.setAttribute('aria-pressed',b.dataset.s===o.speed);
   for(const b of host.querySelectorAll('[data-f]'))b.setAttribute('aria-pressed',b.dataset.f===o.feel);
   const t=full();$('.mkFoot p').textContent=t||'先点一种动法，写一句，或放一段参考';$('.mkGo').disabled=!t||!!busy;
  };
  const drawRef=()=>{
   $('.mkRef').innerHTML=busy?'<p class="mkWait"><i></i>'+safe(busy)+'</p>':ref?moveStill(ref)+'<span class="mkName"><b>'+safe(ref.name||'参考')+'</b><small>'+(ref.kind==='video'?'视频，'+(ref.whole>ref.sec+.5?'只取前 '+ref.sec+' 秒':ref.sec+' 秒'):'图片')+'</small></span><button type="button" class="mkPick">换一个</button><button type="button" class="mkDrop">删除</button>'
    :'<button type="button" class="mkPick mkAdd"><b>＋ 上传视频或图片</b><small>也可以拖进来。视频 2 秒以上，超过 10 秒只取前 10 秒</small></button>';sync();
  };
  // 收下一份参考：先存到本机，再看视频页选的模型收不收，收不了就弹窗说清楚
  async function take(paths){
   if(!paths?.length||busy)return;busy='正在读取';drawRef();let got=null,wrong='';
   try{
    got=await window.desk.call('script','moveRef',{paths:paths.slice(0,1)});busy='正在核对视频模型';if(host.isConnected)drawRef();
    if(!await window.parent.zimuShell?.moveFits?.(got.kind))got=null;
   }catch(e){got=null;wrong=e.message}
   busy='';if(!host.isConnected)return;if(got)ref=got;drawRef();if(wrong)$('.mkFoot p').textContent=wrong;
  }
  const body=$q=>host.querySelector($q);
  host.ondragover=e=>{e.preventDefault();e.stopPropagation();body('.mkRef')?.classList.add('over')};host.ondragleave=e=>{if(!host.contains(e.relatedTarget))body('.mkRef')?.classList.remove('over')};
  host.ondrop=async e=>{e.preventDefault();e.stopPropagation();body('.mkRef')?.classList.remove('over');const files=[...e.dataTransfer.files].slice(0,1);if(!files.length||busy)return;try{take(await window.desk.uploadAll(files))}catch(x){$('.mkFoot p').textContent=x.message}};
  say.value=o.say;say.oninput=()=>{o.say=say.value;sync()};
  say.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'&&!e.isComposing&&!$('.mkGo').disabled){e.preventDefault();$('.mkGo').click()}if(e.key==='Escape'){e.preventDefault();back()}};
  host.onclick=e=>{
   const b=e.target.closest('button');if(!b)return;const d=b.dataset;e.stopPropagation();
   if(b.classList.contains('mkBack'))return back();
   if(b.classList.contains('mkGo'))return done(full(),ref);
   if(b.classList.contains('mkPick'))return void window.desk.choose('move',false).then(take,x=>{$('.mkFoot p').textContent=x.message});
   if(b.classList.contains('mkDrop')){ref=null;return drawRef()}
   if(d.u)return done(used[d.u].v,used[d.u].ref);
   if(d.m&&o.moves.length>=most&&!o.moves.includes(d.m)){$('.mkFoot p').textContent='最多选 '+most+' 个。先点掉一个，再选「'+d.m+'」';return}
   if(d.m)o.moves=o.moves.includes(d.m)?o.moves.filter(x=>x!==d.m):[...o.moves,d.m];
   if(d.s)o.speed=o.speed===d.s?'':d.s;if(d.f)o.feel=o.feel===d.f?'':d.f;sync();
  };
  drawRef();
 }
 return {isOwnMove,cleanMove,moveSteps,moveMaker,moveStill};
})();
