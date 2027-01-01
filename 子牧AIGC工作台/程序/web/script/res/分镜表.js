'use strict';
// ---- 传统分镜头表：每一格都能直接改，改完就是剧本本身 ----
const sheetHeads=[['镜号',52],['基础信息',142],['人物',104],['分镜图',124],['景别',78],['视角',78],['运镜',82],['时长',74],['动作内容',222],['台词',160],['声音',100],['备注',98]];
// 剧本里台词和声音写在一起，表格里分两列看；带引号、写明谁说的算台词，其余算声音
const isSpeech=l=>!/^(?:声音|音效|环境声|音乐|配乐|BGM)/i.test(l)&&/^(?:台词|对白|旁白|画外音|独白|字幕)|[“「"]|^[^：:，。]{1,10}[：:]/.test(l);
const soundLines=s=>written(s,'sound').split('\n').filter(l=>l.trim());
const cellText={title:s=>s.title,cast:s=>castOf(s).join('\n'),action:s=>written(s,'action'),
 line:s=>soundLines(s).filter(l=>isSpeech(plain(l))).join('\n').replace(/^台词[　：: ]+/gm,''),
 noise:s=>soundLines(s).filter(l=>!isSpeech(plain(l))).join('\n').replace(/^声音[　：: ]+/gm,''),note:s=>s.note};
function writeCell(i,key,text){
 const s=p.shots[i];text=text.replace(/\u00a0/g,' ').replace(/\s+$/,'');if(!s||text===cellText[key](s))return;
 if(key==='title'){s.title=text.replace(/\n/g,' ').trim()||'新镜头';mark();status();return}
 if(key==='cast'){s.cast=text.split(/[\n、,，;；]/).map(x=>x.trim()).filter(Boolean).join('、');if(s.cast===castOf({...s,cast:undefined}).join('、'))delete s.cast;mark();status();return}
 if(key==='note'){s.note=text;mark();status();return}
 if(key==='action'){writeText(s,key,text);return}
 const rows=text.split('\n').map(l=>l.trim()).filter(Boolean),keep=soundLines(s);
 // 写「小满：你好」也认，自动补上引号，字幕和配音都靠它找台词
 const speech=key==='line'?rows.map(l=>/[“「"]/.test(l)?l:/^[^：:，。]{1,10}[：:]/.test(l)?l.replace(/^([^：:]+)[：:]\s*(.+)$/,'$1：“$2”'):isSpeech(l)?l:'台词　'+l):keep.filter(l=>isSpeech(plain(l)));
 const noise=key==='noise'?rows.map(l=>isSpeech(l)?'声音　'+l:l):keep.filter(l=>!isSpeech(plain(l)));
 writeText(s,'sound',[...speech,...noise].join('\n'));
}
let sheetPending=false;
function drawSheet(){
 if(castAsked!==draftId){castAsked=draftId;loadCast()}
 const host=$('sheet'),typing=host.contains(document.activeElement)&&document.activeElement.matches('[contenteditable],.placeInput');
 if(typing){sheetPending=true;return} // 正在打字就先不重画，免得光标跳走
 sheetPending=false;const ids=indices(),keep=[host.scrollLeft,host.scrollTop],text=(i,k,cls,hint)=>'<div class="write '+cls+'" contenteditable="plaintext-only" data-cell="'+k+'" data-i="'+i+'" data-hint="'+hint+'" aria-label="镜'+esc(p.shots[i].id)+hint+'">'+esc(cellText[k](p.shots[i]))+'</div>';
 const pick=(i,k)=>{const s=p.shots[i],path=stagePath(s,k)?.filter(Boolean),v=path?.at(-1)??value(s,k);return '<button type="button" class="pickCell" data-pick="'+k+'" data-i="'+i+'" aria-label="镜'+esc(s.id)+labels[k]+'">'+(k==='motion'&&s.moveRef?moveStill(s.moveRef):'<span class="look" data-move="'+(k==='motion'?moveKind(v):'')+'">'+iconOf[k](v)+'</span>')+'<span>'+esc(shotLabel(s,k))+'</span></button>'};
 const body=ids.map((i,j)=>{
  const s=p.shots[i],g=s.group,first=!j||p.shots[ids[j-1]].group!==g;let scene='';
  if(first){let n=1;while(p.shots[ids[j+n]]?.group===g)n++;const info=sceneOf(g);
   scene='<td rowspan="'+n+'" class="scene"><div class="stay"><div class="write sceneTitle" contenteditable="plaintext-only" data-group="'+g+'" data-hint="场次名">'+esc(p.groups[g].name)+'</div><input class="placeInput" data-group="'+g+'" value="'+esc(info.place)+'" placeholder="写场地" aria-label="场地"><div class="chips"><button type="button" class="chip" data-inout="'+g+'" title="内景还是外景">'+(info.inout||'内/外')+'</button><button type="button" class="chip" data-light="'+g+'" title="白天还是晚上">'+(info.light||'日/夜')+'</button></div></div></td>'}
  const pic=boardOf(s),sec=value(s,'sec');
  return '<tr data-row="'+i+'" class="'+(i===selected?'on ':'')+(first&&j?'cut':'')+'"><th scope="row"><b>'+esc(s.id)+'</b><button type="button" class="shotMore" data-more="'+i+'" title="加镜头、挪位置、删除" aria-label="镜'+esc(s.id)+'更多操作">⋯</button></th>'+scene+
   '<td>'+text(i,'cast','cast','没有人物')+'</td><td>'+(pic?'<button type="button" class="boardCell" data-look="'+i+'" title="点开看大图"><img alt="镜'+esc(s.id)+'分镜图" decoding="async" src="'+pic+'"></button>':'<button type="button" class="boardCell empty" data-board="'+i+'"'+(roleOf(s)==='card'?' title="整屏都是字，不用画分镜；想放图也可以点这里">字幕镜头':'>＋ 分镜图')+'</button>')+'</td><td>'+pick(i,'size')+'</td><td>'+pick(i,'pitch')+'</td><td>'+pick(i,'motion')+'</td><td><label class="secCell"><input type="number" min=".5" max="600" step=".5" data-i="'+i+'" data-k="sec" value="'+(sec??'')+'" placeholder="待标" aria-label="镜'+esc(s.id)+'时长">秒</label></td><td>'+text(i,'title','headline','标题')+text(i,'action','','写画面里发生什么')+'</td><td>'+text(i,'line','','例如　小满：你好')+'</td><td>'+text(i,'noise','','环境声、音效、音乐')+'</td><td>'+text(i,'note','','备注')+'</td></tr>';
 }).join('');
 host.innerHTML='<table><colgroup>'+sheetHeads.map(h=>'<col style="width:'+h[1]+'px">').join('')+'</colgroup><thead><tr>'+sheetHeads.map(h=>'<th scope="col">'+h[0]+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table>'+(ids.length?'':'<p class="noShots">当前筛选没有镜头</p>');
 host.scrollLeft=keep[0];host.scrollTop=keep[1];
}
function setScene(g,change){Object.assign(p.groups[g],change);mark();render(false)}
function installSheet(){
 const host=$('sheet');new IntersectionObserver(rows=>{if(rows.at(-1).isIntersecting)loadCast()}).observe(host); // 每次回到分镜表，都和资产页的人物对一遍
 const chosen=i=>{if(selected===i)return;selected=i;for(const r of host.querySelectorAll('tr.on'))r.classList.remove('on');host.querySelector('[data-row="'+i+'"]')?.classList.add('on');if(editing)inspector()};
 host.addEventListener('focusin',e=>{const r=e.target.closest('[data-row]');if(r)chosen(Number(r.dataset.row))});
 host.addEventListener('input',e=>{const c=e.target.closest('[data-cell]');if(c&&!e.isComposing)writeCell(Number(c.dataset.i),c.dataset.cell,c.innerText)});
 host.addEventListener('compositionend',e=>{const c=e.target.closest('[data-cell]');if(c)writeCell(Number(c.dataset.i),c.dataset.cell,c.innerText)});
 host.addEventListener('focusout',e=>{
  const c=e.target.closest('[data-cell]');if(c){const i=Number(c.dataset.i),k=c.dataset.cell;writeCell(i,k,c.innerText);const now=p.shots[i]?cellText[k](p.shots[i]):'';if(c.innerText!==now)c.textContent=now;if(editing)inspector()}
  const t=e.target.closest('.sceneTitle');if(t){const g=p.groups[t.dataset.group],name=t.innerText.replace(/\s+/g,' ').trim();if(name&&name!==g.name){g.name=name;mark();status();showGroups()}else t.textContent=g.name}
  if(sheetPending)setTimeout(drawView);
 });
 host.addEventListener('change',e=>{const el=e.target.closest('.placeInput');if(el){p.groups[el.dataset.group].place=el.value.trim();mark();status()}});
 host.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing&&(e.target.matches('.headline,.sceneTitle,.placeInput'))){e.preventDefault();e.target.blur()}if(e.key==='Escape'&&e.target.matches('[contenteditable],input'))e.target.blur()});
 host.addEventListener('click',e=>{
  const row=e.target.closest('[data-row]');if(row)chosen(Number(row.dataset.row));
  const b=e.target.closest('button');if(!b)return;const d=b.dataset;
  if(d.more!=null)return shotMenu(b)
  if(d.pick)return pickValue(b,d.pick,Number(d.i));
  if(d.look!=null){const s=p.shots[d.look];return openBoardViewer(s,shotBoardKeys(s)[0])}
  if(d.board!=null)return void addShotBoards('picker');
  const set=(k,g,list)=>{const r=b.getBoundingClientRect();window.rightMenu.open(r.left,r.bottom+4,'',list.map(v=>({text:v,run:()=>setScene(g,{[k]:v})})))};
  if(d.light!=null)return set('light',d.light,sceneLights);
  if(d.inout!=null)return set('inout',d.inout,scenePlaces);
 });
}
