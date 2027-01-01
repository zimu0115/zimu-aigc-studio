'use strict'
// 视频库共用当前项目的素材、段落和播放器，不复制视频。
const videoGallery=(()=>{
 let session=null
 const current=()=>tab==='gallery'&&session?.desk===desk&&session.epoch===state.epoch
 function sync(){
  const open=current()
  $('desk').classList.toggle('galleryOpen',open)
  if(!open)$('stage').classList.remove('galleryMulti')
  if(!open)session=null
 }
 function open(){
  if(!state.project||!state.loaded||!ctx)return
  session={desk,epoch:state.epoch,project:state.project,previous:tab,picks:new Set(),multi:false,busy:'',clips:new Map()}
  tab='gallery'
  paint()
  $('stage').querySelector('.galleryScroll')?.scrollTo(0,0)
 }
 function leave(){
  tab=session?.previous||'make'
  paint()
 }
 function describe(p,i){
  const text=p.text||''
  const shots=[...text.matchAll(/^[ \t#*]*(?:(?:分?镜头?|shot)\s*[#：:.\-]?\s*(\d+[a-z]?|[零〇一二三四五六七八九十百两]+)|第\s*([\d零〇一二三四五六七八九十百两]+)\s*镜)/gim)]
  const nums=[...new Set(shots.map(m=>/^\d+$/.test(m[1]||m[2])?num(m[1]||m[2]):m[1]||m[2]))]
  const partNo='第'+num(i+1)+'段'
  const number=nums.length?'镜'+nums.join('、')+' · '+partNo:partNo
  const first=shots[0]&&text.slice(shots[0].index).split('\n')[0]
  const short=first?.split(/[｜|]/).slice(1).map(s=>s.replace(/[*#]/g,'').trim()).find(s=>s&&!/^[\d.]+秒$/.test(s))
  return {number,title:short||p.draft?.title||titleOf(p),index:i}
 }
 function collect(){
  const byScene=new Map()
  plan.parts.forEach((p,i)=>{
   const scene=sceneOf(p)
   if(scene&&!byScene.has(scene))byScene.set(scene,{p,i})
  })
  const clips=state.assets.filter(motion).map(a=>{
   const pair=byScene.get(a.sceneId)
   const meta=pair?(pair.meta??=describe(pair.p,pair.i)):{index:Infinity,number:'其他视频',title:a.name}
   return {...meta,a,version:'第'+(a.version||1)+'版'}
  })
  clips.sort((x,y)=>x.index-y.index||String(x.a.sceneId).localeCompare(String(y.a.sceneId))||(y.a.version||0)-(x.a.version||0)||y.a.modified-x.a.modified)
  session.clips=new Map(clips.map(c=>[c.a.id,c]))
  for(const id of session.picks)if(!session.clips.has(id))session.picks.delete(id)
  return clips
 }
 const caption=c=>[c.number,c.title,c.version].join(' · ')
 function tile(c){
  const {a}=c,t=caption(c),seconds=Math.round(+a.duration||0)
  const duration=seconds?Math.floor(seconds/60)+':'+num(seconds%60):''
  return `<div class="galleryCell"><button type="button" class="galleryTile" data-act="galleryTile:${esc(a.id)}" title="${esc(t)}" aria-label="${esc(t)}">
    <span class="galleryLine"><span class="truncate">${esc(c.number)}</span><small>${esc(c.version)}</small></span>
    <b class="truncate">${esc(c.title)}</b>
    <span class="galleryPoster"><img loading="lazy" decoding="async" draggable="false" alt="" src="${esc(a.thumb)}">
     <span class="galleryPlay">${ico('play')}</span><span class="galleryTick">${ico('check')}</span>
     ${a.approved?'<span class="galleryMark">已定稿</span>':''}${duration?'<time>'+duration+'</time>':''}
    </span>
   </button><button type="button" class="clipInfo" data-act="galleryInfo:${esc(a.id)}" aria-label="查看${esc(t)}的生成详情" title="查看生成时的提示词和参考资产">详情</button></div>`
 }
 function controls(){
  const g=session,n=g.picks.size,count=g.clips.size,busy=!!g.busy
  const actions=g.multi?
   `<span class="galleryCount" role="status">${esc(g.busy||'已选'+n+'条')}</span>`+
   btn('galleryDownload',ico('import')+'批量下载','soft','',!n||busy)+
   btn('galleryRemove',ico('trash')+'批量删除','soft warn','',!n||busy)+
   btn('galleryCancel','取消','dim','',busy):
   btn('galleryManage',ico('grid')+'批量管理','soft','',!count)
  put($('heading'),btn('galleryBack',ico('left')+'返回','dim',desk==='prompt'?'返回提示词页':'返回视频页',busy)+
    `<div class="titleBlock"><h1>视频库</h1><div class="sub truncate">${esc(projectName())} · 共${count}条</div></div>`+actions)
 }
 function paintGrid(){
  const g=session,clips=collect()
  controls()
  const el=$('stage')
  put(el,`<div class="scroll galleryScroll">${clips.length?'<div class="galleryGrid">'+clips.map(tile).join('')+'</div>':vacant('video','还没有视频','本项目生成的视频和不同版本都会显示在这里。',btn('galleryBack','返回视频页','soft'))}</div>`)
  el.classList.toggle('galleryMulti',g.multi)
  for(const b of el.querySelectorAll('.clipInfo'))b.disabled=g.multi||!!g.busy
  for(const b of el.querySelectorAll('.galleryTile')){
   b.disabled=!!g.busy
   if(g.multi)b.setAttribute('aria-pressed',String(g.picks.has(b.dataset.act.split(':')[1])))
   else b.removeAttribute('aria-pressed')
  }
 }
 function select(id,b){
  const g=session,c=g.clips.get(id)
  if(!c||g.busy)return
  if(g.multi){
   if(g.picks.has(id))g.picks.delete(id);else g.picks.add(id)
   b.setAttribute('aria-pressed',String(g.picks.has(id)))
   controls()
   return
  }
  modal(caption(c),`<video class="preview galleryMovie" controls autoplay muted playsinline preload="metadata" poster="${esc(c.a.thumb)}" src="${esc(c.a.url)}"></video>`,
   btn('galleryLocate:'+id,ico('view')+'定位相应片段','solid')+btn('reveal:'+id,ico('folder')+'在访达中显示','soft'),'galleryPreview')
  const header=$('box').querySelector('header')
  header.lastElementChild.insertAdjacentHTML('beforebegin',btn('galleryInfo:'+id,ico('doc')+'详情','clipInfo','查看生成时的提示词和参考资产'))
 }
 function details(id){
  const g=session,c=g?.clips.get(id)
  if(!current()||!c||g.multi||g.busy)return
  const movie=$('box').open&&$('box').querySelector('.galleryMovie')
  const time=movie?movie.currentTime:0,playing=movie&&!movie.paused,rate=movie?.playbackRate,muted=movie?.muted,volume=movie?.volume
  if(movie)movie.pause()
  const back=()=>{
   if(g!==session||!current()||!g.clips.has(id)||g.multi)return close()
   select(id)
   const v=$('box').querySelector('.galleryMovie')
   if(!v)return
   v.defaultPlaybackRate=rate;v.playbackRate=rate;v.volume=volume;v.muted=muted
   if(!playing){v.autoplay=false;v.pause()}
   if(time>0)v.currentTime=time
  }
  return record(c.a.jobId,id,movie?back:null)
 }
 function locate(id){
  const a=asset(id)
  if(!a||!current())return toast('这条视频已不在当前项目里。',true)
  const i=plan.parts.findIndex(p=>a.sceneId&&sceneOf(p)===a.sceneId)
  close()
  if(desk==='prompt'){desk='video';tell({viewingClip:state.project})}
  if(i>=0){active=i;tab='make';shown[part().id]=a.jobId}
  else{tab='others';shown.others=a.jobId}
  paint()
  $('partList').querySelector('.current')?.scrollIntoView({block:'nearest'})
  if(i<0)toast('原段落已变更，已在「其他视频」中定位这条视频。')
 }
 function manage(on){
  if(!session||session.busy)return
  session.picks.clear()
  session.multi=on
  paintGrid()
 }
 function confirmRemoval(g,rows){
  const named=rows.map(row=>{
   const c=g.clips.get(row.id)
   if(!c)throw Error('视频列表已更新，请重新选择。')
   return `<li><b>${esc(caption(c))}${row.approved?' · 已定稿':''}</b>${row.files.map(f=>'<small>'+esc(f.path)+'</small>').join('')}</li>`
  }).join('')
  const n=rows.filter(r=>r.approved).length
  modal('将这'+rows.length+'条视频移到废纸篓？',
   `<p>${n?'其中有'+n+'条已定稿。':''}工作台原件和下方列出的成果文件都会移到系统废纸篓。剧本、提示词和其他版本保留。</p>
   <ul class="galleryList">${named}</ul>
   <p class="sub">已有剪辑可能失去素材。本项目内可按Ctrl+Z撤销，也可在废纸篓中点「放回」。</p>`,
   btn('close','取消','soft')+btn('galleryTrash','移到废纸篓','galleryDanger'),'galleryConfirm')
  $('box').querySelector('[data-act="galleryTrash"]').confirmedRows=rows
 }
 async function run(op,rows){
  const g=session
  if(!current()||!g.multi||g.busy)return
  const ids=rows?rows.map(r=>r.id):[...g.picks]
  if(!ids.length)return
  if(op==='trash'){
   if(!rows||ids.length!==g.picks.size||!ids.every(id=>g.picks.has(id)))return toast('选择已变化，请重新确认。',true)
   close()
  }
  let folder
  if(op==='download'&&document.documentElement.classList.contains('win')){
   folder=await window.webkit?.messageHandlers?.studio?.postMessage({op:'place'}) // Windows 由软件窗口来选保存位置
   if(!folder||!current()||g!==session||g.busy)return
  }
  g.busy={download:'正在批量下载…',check:'正在核对文件…',trash:'正在移到废纸篓…'}[op]
  paintGrid()
  try{
   const result=await api('/api/gallery/'+op,{project:g.project,ids,rows,folder,confirmed:op==='trash'})
   if(g.epoch!==state.epoch||result.cancelled)return
   if(op==='trash'){
    if(result.token){
     const project=g.project,token=result.token,epoch=g.epoch
     window.zimuUndo.push({token,message:'已将视频放回原位置',async run(){
      if(project!==state.project||epoch!==state.epoch)return false
      try{await api('/api/gallery/restore',{project,token})}
      finally{if(epoch===state.epoch){await library(true);paint()}}
     }})
    }
    await library(true)
   }
   if(session!==g)return
   if(op==='check')return confirmRemoval(g,result.rows)
   for(const id of result.done)g.picks.delete(id)
   const summary=(op==='download'?'已下载':'已移到废纸篓')+result.done.length+'条。'
   if(!result.error)g.multi=false
   toast(summary+(result.error||''),!!result.error)
  }finally{
   g.busy=''
   if(session===g)paintGrid()
  }
 }
 Object.assign(ACTS,{
  gallery:open,galleryBack:leave,galleryTile:select,galleryInfo:details,galleryLocate:locate,
  galleryManage:()=>manage(true),galleryCancel:()=>manage(false),
  galleryDownload:()=>run('download'),galleryRemove:()=>run('check'),
  galleryTrash:(_,b)=>run('trash',b.confirmedRows)
 })
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.defaultPrevented&&current()&&!$('box').open&&!session.busy){
   if(session.multi)manage(false);else leave()
  }
 })
 return {sync,current,paintGrid,processing:()=>!!session?.busy}
})()
