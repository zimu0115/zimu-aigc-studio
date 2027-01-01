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
// ZIMU-PERSON-drawer start
// 抽屉刷新任务时只更新 .body。账号提示独立显示一次，避免每条旧记录都附带验证按钮。
;(()=>{
 const panel=$('#taskPanel'),tasksButton=$('#tasks')
 const showTasks=tasksButton.onclick,readAccounts=drawAccounts
 let pending=false,revision=0,checkedFailure=''
 function showStatus(status){
  const box=panel.querySelector('.googleCheck')
  if(!box||panel.hidden)return
  const {state,text}=status
  box.dataset.status=state
  box.hidden=false
  box.innerHTML='<span>'+esc(text)+'</span>'+
   (state==='verify'?'<button data-google="open">去验证</button>':'')+
   (state==='verify'||state==='unknown'?'<button class="soft" data-google="check">重新检查</button>':'')
 }
 tasksButton.onclick=function(e){
  showTasks.call(this,e)
  if(panel.hidden)return
  panel.scrollTop=0
  panel.querySelector('.sub').insertAdjacentHTML('afterend','<div class="googleCheck" role="status" hidden></div>')
  if(pending)showStatus({state:'checking',text:'正在检查Google账号…'})
 }
 drawAccounts=async function(force){
  const id=++revision,container=panel.querySelector('.accounts')
  const failure=jobs.find(j=>j.why==='当时Google账号需要验证')
  const rows=await readAccounts(force||!!(failure&&failure.id!==checkedFailure))
  if(id!==revision||pending||panel.hidden||!container?.isConnected)return rows
  if(rows&&failure)checkedFailure=failure.id
  const google=rows?.find(r=>r.google)
  if(google?.google==='verify'||google?.google==='unknown')showStatus({state:google.google,text:google.text})
  else if(google?.google==='ready'&&force)showStatus({state:'ready',text:'Google额度查询已通过，可回到资产手动重试'})
  else if(!rows)showStatus({state:'unknown',text:'未能检查Google账号'})
  else panel.querySelector('.googleCheck')?.setAttribute('hidden','')
  return rows
 }
 async function check(open){
  if(pending)return
  pending=true
  ++revision
  showStatus({state:'checking',text:'正在检查Google账号…'})
  try{
   const status=await ask('shell/verifyGoogle',{open})
   if(status.state==='ready'){
    status.text+='，可回到资产手动重试'
    const list=panel.querySelectorAll('.account')
    for(const row of list)if(row.querySelector('b')?.textContent.includes('Nano Banana')){
     row.classList.add('ok')
     row.querySelector('small').textContent='Google额度查询已通过'
     row.querySelector('[data-login]')?.remove()
    }
    ask('shell/quota',{force:true,only:'agy'}).then(()=>window.zimuQuota?.read()).catch(()=>{})
   }
   showStatus(status)
   if(panel.hidden)toast(status.text)
   return status
  }catch{
   const text='暂时无法检查Google账号，请稍后再试'
   showStatus({state:'unknown',text})
   if(panel.hidden)toast(text)
  }finally{pending=false}
 }
 panel.addEventListener('click',e=>{
  const button=e.target.closest('button[data-google]')
  if(button)check(button.dataset.google==='open')
 })
 window.zimuShell.verifyGoogle=()=>check(true)
})()
// ZIMU-PERSON-drawer end
