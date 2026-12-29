'use strict'
// 和外壳说话：外壳告诉它打开哪个项目、现在是提示词页还是视频页；它告诉外壳做到哪了。
{
 const home=document.referrer?new URL(document.referrer).origin:'',sent={}
 window.tellShell=data=>{const k=Object.keys(data)[0],v=JSON.stringify(data);if(k==='count'||k==='deck'){if(sent[k]===v)return;sent[k]=v}if(parent!==window)parent.postMessage({zimu:'video',...data},home||'*')}
 const ready=()=>tellShell({ready:true,key:state.project,title:state.project?projectName():''})
 async function open(key){if(!state.boot?.projects.some(p=>p.id===key&&p.available))await boot(true);if(state.project===key){await library(true);await openPlan();paint()}else await chooseProject(key);ready()}
 const HEAR={open,desk(v){desk=v;if(v==='video'&&tab!=='make')tab='make';close();pop();paint()},write(){if(desk==='prompt')autoWrite()},async flush(){persist();await localStorage.flush?.()},ark(){arkDialog()},decks,moveFits,moveSwitch,writeFor(v){if(v)aimSet(v);return {all:aims().map(([n,m,good])=>[m,n,good]),now:aimNow()[1]}},brain(v){$('brain').querySelector('b').textContent=v},quota:ringsIn,place(v){$('folder').querySelector('b').textContent=v.name;$('folder').title=v.show?'打开 '+v.show:''},
  theme(v){root.classList.toggle('dark',!!v);try{localStorage.setItem('zimu-workbench-theme',v?'dark':'light')}catch{}}}
 addEventListener('message',async e=>{
  if(e.source!==parent||home&&e.origin!==home||!e.data?.zimuShell)return
  const {id,act,value}=e.data
  try{const got=await HEAR[act]?.(value);tellShell({done:true,id,value:got})}catch(error){tellShell({done:true,id,error:error.message})}
 })
 root.classList.toggle('dark',localStorage.getItem('zimu-workbench-theme')==='dark')
 addEventListener('beforeunload',persist)
 ;(async()=>{
  for(;;){try{await boot();break}catch(e){fail(e);await nap(2000)}}
  paint();ready()
  setInterval(poll,2200);setInterval(()=>{if(!document.hidden)library().catch(()=>{})},9000)
 })()
}
