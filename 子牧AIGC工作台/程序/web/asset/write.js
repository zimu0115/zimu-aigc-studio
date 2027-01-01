'use strict'
// 清单一整理好，人物设定就在后台接着写，不用一个一个点。
// 主要人物马上写；次要人物等你几分钟没动，再悄悄写。只写字，不画图。
const needWrite=x=>x.type===0&&!x.styleParent&&!x.sample&&x.layout!=='仅文字'&&!x.profile&&!x.profileDraft&&!x.items.some(m=>!m.archived&&m.kind==='候选')
const QUIET_REST=3*60e3
let handsAt=Date.now()
for(const type of ['pointerdown','keydown','wheel'])addEventListener(type,()=>handsAt=Date.now(),{capture:true,passive:true})
function writeProfile1(x){
 Object.assign(enqueue(p,x),{kind:'profile',quiet:true,whole:true,note:'',name:x.name+' · 人物设定'})
}
function writeTick(){
 if(!ready||!p?.assets||p.sample)return
 let moved=false
 for(const x of p.assets){
  if(x.profileDraft&&!x.profile&&!busy(lastWork(p,x.id))&&!$('.reviewDesign')){adoptAll(x,true);delete x.after;delete x.asked;moved=true} // 以前留着等确认的第一稿：也直接放好
  if(!x.toWrite)continue
  const j=lastWork(p,x.id)
  if(!needWrite(x)||j?.quiet&&j.pauseRequested||x.toWrite>3){delete x.toWrite;delete x.writeNow;moved=true;continue} // 写好了、你叫停了、试过三次都不行
  if(busy(j)||x.writeAt>Date.now())continue
  if(kinOf(x).some(y=>y.toWrite&&p.assets.indexOf(y)<p.assets.indexOf(x)))continue // 同一个人的不同年纪：先写第一个，后面的照着他的长相
  if(x.tier==='次要'&&!x.writeNow&&(Date.now()-handsAt<QUIET_REST||p.work.some(busy)||p.assets.some(y=>y.toWrite&&y.tier!=='次要')))continue
  x.toWrite++;x.writeAt=Date.now()+20e3;writeProfile1(x);moved=true
 }
 if(moved){save();refreshFlow(p);if(a&&!document.activeElement?.matches('textarea,input'))inspect(true);pump()}
}
setInterval(()=>{try{writeTick()}catch(e){console.error(e)}},1500)
{
 const old=run
 run=async function(action,anchor){
  if(ready&&action==='writeAll'){ // 旧项目、手动加的人物：一次全写
   for(const x of p.assets)if(needWrite(x)){x.toWrite=1;x.writeNow=true;delete x.writeAt}
   writeTick();return toast('正在写人物设定，写好会自己放进去')
  }
  return old(action,anchor)
 }
}
