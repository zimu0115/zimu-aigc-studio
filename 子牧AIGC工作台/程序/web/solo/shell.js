'use strict'
// 独立的「子牧资产工作台」的外框。和完整工作台是同一套页面，这里只改三件事：
// 顶栏换成人物、场景、道具、音色、调色；没有剧本、分镜和后面几步；设置里只留用得上的。
{
 const KINDS=['人物','场景','道具','音色'],TONE=KINDS.length // 前四个是资产页里的四类，最后一个是调色页
 $('#stages').setAttribute('aria-label','资产类别和调色')
 $('#stages').innerHTML='<i></i>'+KINDS.map((k,n)=>'<button data-stage="asset" data-kind-at="'+n+'">'+k+'</button>').join('')+'<button data-stage="color" data-kind-at="'+TONE+'"><em></em>调色</button>'
 let at=0 // 资产页停在哪一类
 const mark=()=>{const n=stage==='color'?TONE:at;$('#stages').style.setProperty('--at',n);for(const b of $('#stages').children)if(b.dataset.kindAt)b.setAttribute('aria-pressed',String(+b.dataset.kindAt===n));if(n===TONE)$('#stages [data-stage=color]').classList.remove('new')}
 const showKind=n=>{at=n;mark()}
 const pickKind=async n=>{
  if(!(n>=0&&n<=TONE))return
  if(n===TONE)return go('color')
  if(!page('asset')?.ready())return
  closePanels();views.asset.contentWindow.command('tab',n);showKind(n)
  if(stage!=='asset')return go('asset')
  if(!document.activeElement?.matches('input,textarea'))views.asset.contentWindow.focus()
 }
 $('#stages').onclick=e=>{const b=e.target.closest('[data-kind-at]');if(b)pickKind(+b.dataset.kindAt).catch(fail)}
 addEventListener('keydown',e=>{if(e.metaKey&&e.key>='1'&&e.key<=String(TONE+1)){e.preventDefault();e.stopImmediatePropagation();pickKind(e.key-1).catch(fail)}},true)
 zimuShell.go=n=>pickKind(n).catch(fail);zimuShell.kind=showKind
 paint=()=>{
  for(const el of $('#views').children)el.classList.toggle('on',el.dataset.view===stage)
  mark();const p=now();$('#projectName').textContent=p?.name||'我的资产';$('#projectHint').textContent=hint()
 }
 hint=()=>{let n=null;try{n=page('asset')?.count?.()}catch{};return n?(n.all?n.all+' 项资产'+(n.done?' · '+n.done+' 项已定稿':''):'还没有资产'):'正在打开'}
 refresh=async()=>{if(where.project!==now()?.id)spreadPlace();paint();page('asset')?.tones?.()}
 setInterval(()=>{const h=hint();if($('#projectHint').textContent!==h)$('#projectHint').textContent=h},1000)
}
