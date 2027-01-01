'use strict'
// 四类资产的切换原来在 Mac 外壳的工具栏里，现在放进页面左栏顶部。
{
 const draw=library
 library=function(){
  draw()
  const host=$('#library .inside')
  if(!host||host.querySelector('.zimuTabs'))return
  const nav=document.createElement('nav')
  nav.className='zimuTabs';nav.setAttribute('aria-label','资产类别');nav.style.setProperty('--index',p.tab)
  nav.innerHTML='<i></i>'+categories.map((c,n)=>'<button type="button" data-tab="'+n+'" aria-pressed="'+(n===p.tab)+'">'+c+'</button>').join('')
  nav.onclick=e=>{const b=e.target.closest('[data-tab]');if(b)window.command('tab',+b.dataset.tab)}
  host.firstElementChild.after(nav)
 }
 if($('#library .inside'))library() // 数据比这段脚本先到时，补画一次
 window.zimuTab=n=>{
  const nav=$('.zimuTabs');if(!nav)return
  nav.style.setProperty('--index',n);nav.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===n)))
 }
 // 剧本加减镜头后镜号会变：按标题和内容认回原来那一镜，资产的「关联镜头」不会错位
 function followShots(pr,was){
  const to=new Map(),used=new Set(),claim=same=>{for(const s of was)if(!to.has(s.n)){const k=pr.shots.findIndex((x,i)=>!used.has(i)&&same(s,x));if(k>=0){used.add(k);to.set(s.n,pr.shots[k].n)}}}
  claim((a,b)=>a.name===b.name&&a.body===b.body);claim((a,b)=>a.name===b.name);claim((a,b)=>a.body===b.body);claim((a,b)=>a.n===b.n)
  for(const x of pr.assets)if(x.links?.length)x.links=[...new Set(x.links.map(n=>to.get(n)).filter(Boolean))]
 }
 const untouched=pr=>pr.sample&&!pr.work?.length&&!pr.assets.some(x=>x.items.length||x.edited)
 const dropSample=()=>{db.projects=db.projects.filter(pr=>pr===p||!untouched(pr))}
 window.zimu={
  ready:()=>ready,
  key:()=>ready&&!p.sample?p.id:null,
  title:()=>p.name,
  open(key){const pr=db.projects.find(x=>x.id===key);if(!pr)return false;if(pr!==p){close();selectProject(pr)}syncTones();return true},
  tones:syncTones,
  // 调色页归过来的图：放进新的或已有的资产，直接定稿。资产里留的是调色前的原图，显示的是调色页定稿的那张
  roster:()=>p.assets.filter(x=>x.type<3&&!x.styleParent&&x.layout!=='仅文字').map(x=>({id:x.id,name:x.name,type:x.type,done:x.items.some(m=>isDone(x,m)),pic:(m=>m?new URL(view(m,512,x),location).href:'')(chosenImage(x))})).sort((x,y)=>x.done-y.done),
  async adopt({file,name,type,into,tall}){
   let x=into&&p.assets.find(o=>o.id===into)
   if(!x){const taken=n=>p.assets.some(o=>o.type===type&&o.name===n);let label=name,n=2;while(taken(label))label=name+' '+n++;x=make(type,label);if(!type&&!tall)x.layout='正面肖像';x.edited=true;p.assets.push(x)}
   const m={id:uid(),name,file,output:x.type?x.type===1?'场景空镜':'单体特写':tall?'人物四宫格':'正面肖像',roles:[roles[x.type][0]],kind:'候选',enabled:false}
   x.items.push(m);if(rivals(x,m).length)(x.more||=[]).push(m.id);else if(x.type||tall)x.final=m.id;else{x.portraitFinal=m.id;if(!approved(x))x.final=m.id}
   p.choice[x.type]=x.id;if(p.compose?.[x.type])p.compose[x.type].open=false;if(p.tab===x.type)a=x // 切到这一类，看到的就是它
   p.updated=Date.now();await bridge('save',JSON.stringify(db));render()
   return {source:p.id,label:p.name,assetId:x.id,name:x.name,type:x.type,links:x.links||[],itemId:m.id,file,output:m.output,up:0,made:!into}
  },
  async disown({assetId,itemId,made}){
   const x=p.assets.find(o=>o.id===assetId),m=x?.items.find(o=>o.id===itemId);if(!m)return
   if(p.work?.some(j=>j.asset===x.id&&JSON.stringify(j.request||'').includes(m.id))||x.items.some(o=>o.from===m.id))throw Error('「'+x.name+'」已经照这张图做过别的图，请到资产页里改')
   x.items=x.items.filter(o=>o!==m);if(x.final===m.id)x.final='';if(x.portraitFinal===m.id)delete x.portraitFinal;settleFinals(x)
   if(made&&!x.items.length)p.assets=p.assets.filter(o=>o!==x)
   if(a===x&&!p.assets.includes(x))a=cat()[0];p.updated=Date.now();await bridge('save',JSON.stringify(db));render()
  },
  create(name){const pr=newProject(name,'');pr.work=[];db.projects.push(pr);close();selectProject(pr,true);dropSample();save();return pr.id},
  receive({name,text,target}){
   const pr=db.projects.find(x=>x.id===target)
   if(pr!==p||pr?.text!==text)close()
   if(!pr){const next=newProject(name,text);next.work=[];db.projects.push(next);selectProject(next,true);dropSample();planNow();save();return next.id}
   if(name)pr.name=name
   if(pr!==p)selectProject(pr,true)
   if(pr.text===text)return pr.id
   const fresh=!pr.text?.trim()
   const was=pr.shots;pr.lastText=pr.text;pr.text=text;pr.shots=parseShots(text);followShots(pr,was);pr.updated=Date.now();render();save()
   if(fresh)planNow();else toast('剧本已更新到最新版，已有的资产和图片都保留')
   return pr.id
  },
  draw(way){if(way){db.draw=turnDraw(drawDefault(),'way',way);save();paintDraw()}const c=drawDefault();return {now:c.way,all:DRAW_WAYS.map(k=>[k,WAY_NAMES[k]]),show:drawShort(c)}}, // 全局设置里的「资产图片」
  // 「推荐」里点「用这个」：连型号一起换。即梦的型号以它当场报的为准，清晰度先挑不用会员的
  async drawUse(way,model){let c=turnDraw(drawDefault(),'way',way);if(way==='jimeng'){if(!jimeng.models.length)await readJimeng();c=tidyDraw({way,model,size:''})}db.draw=c;save();paintDraw();hidePop();return drawShort(drawDefault())},
  theme(dark){window.command('theme',dark)}
 }
 // 断网或重启后，成图可能晚一点才找到；找到就自动放进「成图」，不会重发。
 let looking=false
 setInterval(async()=>{
  if(!ready||looking||!db.projects.some(pr=>pr.work?.some(j=>j.kind==='generate'&&j.state==='unknown'&&!j.result)))return
  looking=true
  try{const found=await recoverImages();if(found){save();presentResult(...found)}}finally{looking=false}
 },6000)
}
