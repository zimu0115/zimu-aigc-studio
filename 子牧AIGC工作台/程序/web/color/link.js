'use strict'
// 和外壳对接：打开哪个项目、把资产页定稿的场景带过来、右键菜单。
window.zimu={
 ready:()=>!!window.finalReady,
 key:()=>db?.project&&project()?.name!=='默认项目'?db.project:null,
 title:()=>project().name,
 open(key){if(!db.projects.some(x=>x.id===key))return false;if(db.project!==key){db.project=key;db.current=project().selected||null;draw()}return true},
 create(name){
  const base=name.replace(/[:\/]/g,'-').slice(0,50);let label=base,n=2
  while(db.projects.some(x=>x.name.toLowerCase()===label.toLowerCase()))label=base+' '+n++
  const p={id:id(),name:label,refs:[]};db.projects.unshift(p);db.project=p.id;db.current=null;draw();save();return p.id
 },
 // 资产页定稿的场景自动带来；在这里点了「定稿」的那一版才会进视频。规则和后台 picks.py 一致。
 async receive(source){
  if(!source)return
  const key=db.project,fresh=[];let grown=false;const plan=await call('outline',{source});if(db.project!==key)return
  if(outline?.project!==key)lastNow=null // 刚分好组，把正在看的那张所在的组打开
  outline={project:key,...plan}
  const all=await call('finals',{source}),root=o=>o.assetId.split('~')[0],now=new Set(all.map(r=>root(r.origin)+r.origin.itemId)),bases=new Set(all.map(r=>root(r.origin)));if(db.project!==key)return
  for(const a of db.assets)if(a.project===key&&a.relay&&bases.has(root(a.relay))&&!now.has(root(a.relay)+a.relay.itemId))for(const v of a.versions)if(!v.removed){v.removed=v.gone=true;grown=true} // 资产页撤掉定稿的，这里收起来；一项资产可以有好几张定稿，还在的都留着
  for(const {image,origin} of all){
   if(db.project!==key)return
   const old=db.assets.find(a=>a.project===key&&a.relay&&root(a.relay)===root(origin)&&a.relay.itemId===origin.itemId)
   if(old){
    if(old.relay.assetId!==origin.assetId){old.relay.assetId=origin.assetId;grown=true}
    for(const v of old.versions)if(v.gone){delete v.removed;delete v.gone;grown=true} // 又定稿回来了，调过的颜色也一起回来
    old.name=old.relay.name=origin.name;if(old.relay.up!==origin.up){old.relay.up=origin.up;grown=true}
    const v=old.versions[0],was=v&&db.images.find(i=>i.id===v.image) // 资产页定稿后又放大了：原图换成清楚的那张，调过颜色的版本不动
    if(v?.label==='原图'&&!v.before&&was&&was.w!==image.w){v.image=include(image);grown=true}
    continue
   }
   const v={id:id(),image:include(image),label:'原图',time:Date.now()+fresh.length,star:false}
   fresh.push({id:id(),project:key,name:origin.name,relay:origin,versions:[v],active:v.id})
  }
  db.assets.push(...fresh)
  const come=fresh.find(a=>a.relay.type===1),next=come||waitingScenes()[0];if(next&&(come||!scene()||final(scene())))db.current=next.id // 停在还没定稿的那张上
  draw();if(fresh.length||grown)await save()
 },
 flush:()=>save(),
 theme(dark){document.documentElement.classList.toggle('dark',dark);if(db&&db.dark!==dark){db.dark=dark;save()}}
}
window.menuRows=(e,url)=>{
 const el=e.target.closest('[data-v]'),a=el&&scenes().find(a=>a.versions.some(v=>v.id===el.dataset.v)),v=a?.versions.find(v=>v.id===el.dataset.v)
 return url&&v?{title:title(a)+' · '+nameOf(v),rows:[v!==shown(scene())&&{text:'和正在看的这张对比',run:()=>{picked=[shown(scene()).id,v.id];ACTS.duel()}},{text:v.star?'取消定稿':'定稿这张',run:()=>{db.current=a.id;choosePick(a,v)}},...extra(a,v)]}:null
}
