'use strict';
// ---- 加镜头、删镜头、换位置、加一场；每改一步记一步，都能撤销 ----
// 只恢复分镜图的引用。图片文件和已提交的生成任务保持不变。
const notMine=new Set(['rough','uid']);
let stepLog=[],stepOwner=null,stepBase=null,stepKey='',stepAt=0;
const shotText=s=>JSON.stringify(s,(k,v)=>notMine.has(k)?undefined:v);
const takeStep=()=>({shots:p.shots.map(s=>[s,shotText(s)]),groups:JSON.stringify(p.groups)});
function lastSteps(){if(stepOwner!==p){stepOwner=p;stepLog=[];stepBase=takeStep();stepKey=''}return stepLog}
// 改的是哪一格：同一格连着打字算一步
function stepTarget(old,now){
 if(old.groups!==now.groups||old.shots.length!==now.shots.length||old.shots.some(([s],i)=>s!==now.shots[i][0]))return '';
 const at=[];
 old.shots.forEach(([,was],i)=>{if(was===now.shots[i][1])return;const a=JSON.parse(was),b=JSON.parse(now.shots[i][1]);
  for(const k of new Set([...Object.keys(a),...Object.keys(b)])){if(JSON.stringify(a[k])===JSON.stringify(b[k]))continue;
   if(k==='edits')for(const e of new Set([...Object.keys(a.edits||{}),...Object.keys(b.edits||{})])){if(a.edits?.[e]!==b.edits?.[e])at.push(i+'.'+e)}
   else at.push(i+'.'+k)}});
 return at.join();
}
function noteStep(){
 const steps=lastSteps(),now=takeStep(),old=stepBase;
 if(old.groups===now.groups&&old.shots.length===now.shots.length&&old.shots.every(([s,t],i)=>s===now.shots[i][0]&&t===now.shots[i][1]))return;
 const key=stepTarget(old,now),time=Date.now();
 if(!key||key!==stepKey||time-stepAt>1500||!steps.length){steps.push(old);if(steps.length>80)steps.shift()
  window.zimuUndo.push({token:old,shot:p,run(){
   if(lastSteps().at(-1)!==old)return false
   undoShots();return 'silent'
  }})}
 stepBase=now;stepKey=key;stepAt=time;$('undoShot').disabled=false;
}
function blankShot(group){
 const s=createShot('',group,'新镜头','','','',3,'新加镜头','');
 Object.assign(s.base,{size:'中景',pitch:'平视',height:'眼高',motion:'固定',pov:'客观旁观'});return s;
}
// 自带的示例剧本按镜号写死了几处特别标注，重排之前先换成普通标注
function settleSample(){
 for(const s of p.shots)if(s.demoAnchor){
  const role=roleOf(s),was=Object.fromEntries(phaseDims.map(k=>[k,stagePath(s,k)]));
  delete s.demoAnchor;profileCache.delete(s);const curve=s.curve??={};
  if(readProfile(s).role!==role)curve.role=role;else delete curve.role;
  for(const k of phaseDims)if(JSON.stringify(readProfile(s).tracks[k]||null)!==JSON.stringify(was[k])&&!Object.hasOwn(s.edits,k))(curve.tracks??={})[k]=was[k];
 }
}
// 镜号原来是连着的就保持连着；导入时自带跳号或 19A 这类镜号的，只给新镜头补字母，其他不动
function numberShots(running,fresh){
 if(running){p.shots.forEach((s,i)=>{s.id=fmt(i+1)});return}
 for(const s of fresh){
  const base=p.shots[p.shots.indexOf(s)-1]?.id.match(/\d+/)?.[0]||'00',used=new Set(p.shots.map(x=>x.id));
  s.id=[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(x=>base+x).find(x=>!used.has(x))||base+'Z';
 }
}
// run 直接改 p.shots 和 p.groups，返回接下来选中的镜头和新加的镜头
function reshape(run,message){
 if(typeof dismissWriting==='function')dismissWriting();
 settleSample();
 lastSteps();const running=p.shots.every((s,i)=>+s.id===i+1&&/^\d+$/.test(s.id));
 const {next,fresh=[]}=run();
 const kept=p.groups.filter((g,n)=>p.shots.some(s=>s.group===n)),place=p.groups.map(g=>kept.indexOf(g)),filter=p.groups[groupFilter];
 for(const s of p.shots)s.group=place[s.group];p.groups=kept;
 numberShots(running,fresh);
 afterReshape(Math.max(0,p.shots.indexOf(next)),filter?p.groups.indexOf(filter):-1);showToast(message());
}
function afterReshape(index,filter){
 selected=index;groupFilter=filter>=0&&p.shots[index].group===filter?filter:-1;
 excerptShot=null;scriptCue=null;mark();render();revealShot(index);
}
function undoShots(){
 if(typeof dismissWriting==='function')dismissWriting();
 const back=lastSteps().pop();if(!back)return;window.zimuUndo.remove(back);
 const now=stepBase,at=back.shots.findIndex(([s,t],i)=>now.shots[i]?.[0]!==s||now.shots[i][1]!==t);
 p.shots=back.shots.map(([s,text])=>{
  for(const k of Object.keys(s))if(!notMine.has(k))delete s[k];
  profileCache.delete(s);return Object.assign(s,JSON.parse(text));
 });
 p.groups=JSON.parse(back.groups);stepBase=back;stepKey='';
 afterReshape(Math.min(at<0?selected:at,p.shots.length-1),groupFilter);if(galleryShot)updateBoardGallery(galleryShot);showToast('已撤销');
}
function addShotAt(index=selected,before=false){
 reshape(()=>{const near=p.shots[index],s=blankShot(near.group);p.shots.splice(index+(before?0:1),0,s);return {next:s,fresh:[s]}},()=>'已加上镜'+p.shots[selected].id+'，后面的镜号自动往后排');
}
function copyShotAt(index){
 reshape(()=>{const s=copyObj(p.shots[index]);delete s.uid;p.shots.splice(index+1,0,s);return {next:s,fresh:[s]}},()=>'已复制成镜'+p.shots[selected].id);
}
function dropShotAt(index=selected){
 if(p.shots.length<2){showToast('至少要留一个镜头');return}
 const id=p.shots[index].id;
 reshape(()=>{const [gone]=p.shots.splice(index,1),same=p.shots.findLastIndex((s,i)=>i<index&&s.group===gone.group);return {next:p.shots[index]||p.shots[same]||p.shots.at(-1)}},()=>'已删除镜'+id+'，点「撤销」可以找回');
}
// 挪到相邻的位置；挪过一场的边界，就算进那一场
function moveShot(index,step){
 const s=p.shots[index],other=p.shots[index+step];if(!other)return;
 reshape(()=>{if(other.group!==s.group)s.group=other.group;else{p.shots[index]=other;p.shots[index+step]=s}return {next:s,fresh:[]}},()=>'已移动');
}
function addSceneAfter(index=selected){
 reshape(()=>{
  const at=p.shots[index].group+1;for(const s of p.shots)if(s.group>=at)s.group++;
  p.groups.splice(at,0,newGroup('新的一场'));const s=blankShot(at),after=p.shots.findLastIndex(x=>x.group<at);
  p.shots.splice(after+1,0,s);return {next:s,fresh:[s]};
 },()=>'已加上新的一场，先写场地和内容');
}
const shotRows=i=>[
 {text:'向前加镜头',run:()=>addShotAt(i,true)},{text:'向后加镜头',run:()=>addShotAt(i)},{text:'复制这一镜',run:()=>copyShotAt(i)},'-',
 i>0&&{text:'往前挪',run:()=>moveShot(i,-1)},i<p.shots.length-1&&{text:'往后挪',run:()=>moveShot(i,1)},'-',{text:'删除这一镜',warn:true,run:()=>dropShotAt(i)}];
// 镜号上的「⋯」和右键是同一份菜单，轨道和表格都能用
function shotMenu(b){const i=Number(b.dataset.more),r=b.getBoundingClientRect();window.rightMenu.open(r.left,r.bottom+4,'镜'+p.shots[i].id,shotRows(i))}
window.menuRows=e=>{
 if(e.target.closest?.('[contenteditable]'))return null;
 const el=e.target.closest?.('#tracks [data-i],#sheet [data-row]');if(!el)return null;
 const i=Number(el.dataset.i??el.dataset.row);return p.shots[i]?{title:'镜'+p.shots[i].id+'　'+p.shots[i].title,rows:shotRows(i)}:null;
};

// ---- 每一场的场地、内外景、日夜：没填时按剧本认，填过的以填的为准 ----
const sceneLights=['日','夜','晨','黄昏'],scenePlaces=['内景','外景','内外景'];
function readScene(g,lines){
 const row=lines.findIndex(l=>/^场地：/.test(l));
 if(row>=0)for(const x of lines.splice(row,1)[0].slice(3).split('｜').map(x=>x.trim()))if(sceneLights.includes(x))g.light=x;else if(scenePlaces.includes(x))g.inout=x;else if(x)g.place=x;
 g.context=lines.join('\n').trim();
}
// 标题里写明了「公交站台 夜 外景」，就照标题的，不去正文里猜
function headScene(name){
 const words=plain(name).replace(/^第[零一二三四五六七八九十百\d]+场[：:\s]*/,'').split(/[\s｜|·/，,、.．-]+/).filter(Boolean),out={};
 for(const w of words){
  if(!out.inout&&/^(?:内景|外景|内外景)$/.test(w))out.inout=w;
  else if(!out.light&&/^(?:日|白天|夜|夜晚|晚上|晨|清晨|早晨|黄昏|傍晚)$/.test(w))out.light=/^(?:日|白天)$/.test(w)?'日':/夜|晚上/.test(w)?'夜':/晨/.test(w)?'晨':'黄昏';
  else out.rest??=w;
 }
 return out.inout||out.light?{inout:out.inout,light:out.light,place:out.rest}:{};
}
function sceneOf(index,project=p){
 const g=project.groups[index],head=headScene(g.name),near=plain(g.name+'\n'+g.context.split('\n').slice(0,3).join('\n')),shots=project.shots.filter(s=>s.group===index),far=shots.map(s=>s.title+'。'+written(s,'action')).join('\n').slice(0,900);
 const light=t=>/黄昏|傍晚|日落|夕阳/.test(t)?'黄昏':/清晨|早晨|凌晨|晨光|日出/.test(t)?'晨':/夜|晚上|月光/.test(t)?'夜':/白天|中午|下午|上午|日间|阳光/.test(t)?'日':'';
 const known=[...(project.intro||'').matchAll(/^场景：(.*)$/gm)].flatMap(m=>m[1].split(/[；;]/)).map(x=>x.split(/[，,]/)[0].trim().replace(/[。.]$/,'')).filter(Boolean);
 const kind=/([\u4e00-\u9fff]{1,8}?(?:咖啡馆|便利店|会议室|候车室|小院|教室|宿舍|办公室|厨房|客厅|卧室|走廊|车站|站台|月台|灯塔|医院|餐厅|网吧|店|馆|街|巷|桥|海边|公园|广场|码头|车厢))/;
 const place=g.place??head.place??(known.find(x=>near.includes(x))||known.find(x=>far.includes(x))||near.match(/｜\s*([^，,。｜\n]{2,14})/)?.[1]||far.match(kind)?.[1]||'');
 const inout=g.inout??head.inout??(/(店|馆|室|厅|房|堂|屋|网吧|车厢|走廊|内|里)$/.test(place)?'内景':/(外|门前|门口|村|摊|街|路|巷|桥|海边|公园|广场|码头|小院|院子|树下|山|田|屋顶)/.test(place)?'外景':place?'内景':'');
 return {place,inout,light:g.light??head.light??(light(near)||light(far))};
}
// 只有动手填过才写进剧本，没碰过的老剧本一个字都不变
function sceneLine(g,index,project=p){
 if(g.place===undefined&&g.inout===undefined&&g.light===undefined)return '';
 const {place,inout,light}=sceneOf(index,project),row=[place,inout,light].filter(Boolean).join('｜');return row&&'场地：'+row;
}

// ---- 每一镜出场的人物：动手填过的以填的为准；资产页拆过人物的，按那边关联的镜头；都没有就按剧本里的名字认 ----
let castBook=null,castAsked=null;
const castList=t=>String(t||'').split(/[、,，;；\n]/).map(x=>x.trim()).filter(x=>x&&x!=='无');
async function loadCast(){
 const id=draftId;let book=null;try{book=await desk.call('shell','cast',{script:id})}catch{return}
 if(id!==draftId||castBook?.id===id&&castBook.mark===JSON.stringify(book))return;
 castBook={id,mark:JSON.stringify(book),people:book?.people||[],shots:book?.shots||[]};if(view==='table')drawView();
}
function castNames(){
 const names=new Set();if(castBook?.id===draftId)for(const x of castBook.people)names.add(x.root);
 for(const m of (p.intro||'').matchAll(/^人物[：:](.*)$/gm))for(const x of m[1].split(/[；;]/)){const n=x.split(/[，,。（(]/)[0].trim();if(n&&n.length<=10)names.add(n)}
 for(const s of p.shots)for(const m of written(s,'sound').matchAll(/(?:^|[\s。！？」”])([\u4e00-\u9fff]{1,6})(?:[（(][^）)]*[）)])?[：:]\s*[「“"]/g))if(!/^(?:声音|音效|台词|对白|旁白|字幕|画外音?|独白|环境声|音乐|手机|电话|广播|电视)/.test(m[1]))names.add(m[1]);
 const all=p.shots.map(s=>written(s,'action')).join('\n'),label=/^(?:声音|音效|台词|对白|旁白|字幕|画外音?|独白|环境声?|音乐|手机|电话|广播|电视|地点|场地|场景|时间|人物|道具|服装|镜头|画面|动作|备注|注意|标题|景别|运镜|机位|时长|内景|外景)/;
 for(const m of all.matchAll(/^[\s>*-]*([\u4e00-\u9fff]{2,5})(?:[（(][^）)\n]*[）)])?[：:]/gm))if(!label.test(m[1])&&all.split(m[1]).length>2)names.add(m[1]); // 「老周：再开一段吧」这种没加引号的台词；名字至少出现两次才算
 return [...names];
}
function castOf(s){
 if(s.cast!==undefined)return castList(s.cast);
 if(castBook?.id===draftId&&castBook.people.length){ // 剧本加减过镜头，镜号会变，先按标题认
  const at=castBook.shots.find(x=>x.name===s.title&&x.n===s.id)||castBook.shots.find(x=>x.name===s.title);
  const known=at?castBook.people.filter(x=>x.links.includes(at.n)).map(x=>x.name):[];if(known.length)return known; // 后加的镜头，资产页还没关联过人物，就按名字认
 }
 const text=[s.title,written(s,'action'),written(s,'sound')].join('\n'),all=castNames().filter(n=>text.includes(n));
 return all.filter(n=>!all.some(o=>o!==n&&o.includes(n)&&!text.replaceAll(o,'').includes(n)));
}
