'use strict'
// 额度：每个账号还剩多少。左下角和设置里的圆环、悬停的小卡片、「额度总览」读的是同一份。只看，不花额度。
// 圆环只画官方给了百分比的；只给积分数的画一个点、旁边写数；官方不给看的如实说，不估。
{
 const LOW=20,PIC={agy:'gemini',codex:'codex',trae:'doubao',kimi:'kimi',buddy:'deepseek',jimeng:'jimeng',libtv:'libtv',kling:'kling'},DECK=['jimeng','kling','libtv']
 const WORK=[['talk','剧本和分镜'],['draw','资产图片'],['rest','其他文字'],['rough','预演分镜'],['deck','视频']]
 let rows=[],busy=[],used={},turn=0,at=0,sent=''
 const idOf=k=>k==='nano'?'agy':k,row=k=>rows.find(r=>r.id===idOf(k)),logo=id=>`<img class="deckLogo" alt="" src="/logo/${PIC[id]}.png">`
 const ready=r=>!!r&&r.here!==false&&r.login!==false
 const tight=r=>ready(r)?r.windows.filter(w=>!w.aside).reduce((a,w)=>!a||w.left<a.left?w:a,null):null // 几个限额里最紧的那个，先用完的就是它
 const pct=x=>x>0?Math.max(1,Math.round(x*100)):0,sum=r=>ready(r)&&r.credits!=null&&!tight(r)
 const span=n=>/小时/.test(n)?'每 '+n:n
 const low=r=>{const t=tight(r);return t?pct(t.left)<LOW:sum(r)&&r.credits<1}
 // 一句话：放在选项下面的小字、读屏用
 const brief=(r,tiny)=>{if(!r)return '';const t=tight(r);return r.here===false?DECK.includes(r.id)&&r.id!=='libtv'?'未连接':'未安装':r.login===false?'未登录':t?(tiny?t.name:span(t.name))+'剩 '+pct(t.left)+'%':r.credits!=null?'剩 '+Math.floor(r.credits)+' 积分':r.note?'余额看官网':''}
 // ---- 圆环 ---- 只有积分数的（即梦、可灵）没有百分比可画，统一画成整圈墨色，不留灰圈
 const art=r=>{const t=tight(r),p=t?pct(t.left):0;return `<svg viewBox="0 0 20 20" aria-hidden="true"><circle class="t" cx="10" cy="10" r="8"/>${p?`<circle class="a" cx="10" cy="10" r="8" pathLength="100" stroke-dasharray="${p} 100" transform="rotate(-90 10 10)"/>`:''}${sum(r)?'<circle cx="10" cy="10" r="8"/><circle class="d" cx="10" cy="10" r="3.2"/>':''}</svg>`}
 const kind=r=>'qRing'+(low(r)?' low':'')+(tight(r)||sum(r)?'':' none')
 const say=r=>(r?.name||'')+' '+(brief(r)||'额度还没读到')
 // 左下角的小圆环。k 是哪一项工作（talk、rest、draw），或者直接是哪一家
 const who=k=>k==='draw'?idOf(page('asset')?.draw?.().now||''):WORK.some(w=>w[0]===k)?used[k]:idOf(k)
 const spot=k=>{const r=row(who(k));return r?`<i class="${kind(r)}" data-q="${k}" data-quota="${r.id}" role="img" aria-label="${esc(say(r))}">${art(r)}</i>`:`<i class="qRing none" data-q="${k}"${k==='ark'?' hidden':''}>${art(null)}</i>`}
 // 标志外面套一圈：设置里的选项和总览用
 const wrap=(k,html)=>{const r=row(k);return r&&(tight(r)||sum(r))?`<span class="qLogo${low(r)?' low':''}" data-quota="${r.id}" data-soft>${html}${art(r)}</span>`:html}
 function fill(){
  for(const v of [document,...Object.keys(views).filter(s=>s!=='video').map(s=>{try{return views[s].contentDocument}catch{}})])for(const el of v?.querySelectorAll('[data-q]')||[]){const s=spot(el.dataset.q);if(el.outerHTML!==s&&el._s!==s){const t=document.createElement('template');t.innerHTML=s;const n=v.importNode(t.content.firstChild,true);n._s=s;el.replaceWith(n)}}
  if(video.ready){const box=Object.fromEntries(['rest','libtv','jimeng','kling'].map(k=>[k,spot(k)])),s=JSON.stringify(box);if(s!==sent){sent=s;post('quota',box).catch(()=>{sent=''})}}
  const q=$('#aiPanel .aiQuota');if(q?.dataset.k){const s=line(q.dataset.k);if(q._s!==s)q.innerHTML=q._s=s}
  window.zimuSettings?.again?.();if(open.id&&!pop.hidden)draw()
 }
 // ---- 读 ----
 async function read(force=false){
  const me=++turn
  for(let i=0;i<50;i++){
   const d=await ask('shell/quota',{force:force&&!i}).catch(()=>null);if(me!==turn)return;if(d){rows=d.rows;busy=d.busy;at=Date.now();fill()}
   if(d&&!d.busy.length)return;await sleep(1300);if(me!==turn)return
  }
 }
 const use=o=>{if(Object.entries(o).every(([k,v])=>used[k]===v))return;Object.assign(used,o);fill()}
 // 左下角选模型的面板里：现在这一家还剩多少，换一家跟着变
 const line=k=>{const r=row(k),t=tight(r);return !r?'':`<button type="button" data-quota="${r.id}" class="qNote${low(r)?' low':''}" data-k="${k}">${art(r)}<span>${esc(r.account)}${brief(r)?'，'+esc(brief(r)):''}</span><small>${esc(t?.reset?when(t.reset).split('，')[0]:'')}</small></button>`}
 // ---- 时间写成人话 ----
 const ago=t=>{const m=Math.round((Date.now()/1000-t)/60);return m<1?'刚刚':m<60?m+' 分钟前':m<2880?Math.round(m/60)+' 小时前':Math.round(m/1440)+' 天前'}
 function when(t){
  if(!t)return '';const m=(t*1000-Date.now())/60000,d=new Date(t*1000),n=new Date(),days=Math.round((new Date(d).setHours(0,0,0,0)-new Date(n).setHours(0,0,0,0))/864e5),clock=String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')
  return m<=0?'已经重置，正在重新读':(days===0?'今天':days===1?'明天':(d.getMonth()+1)+' 月 '+d.getDate()+' 日')+' '+clock+' 重置'+(m<60?'，还有 '+Math.max(1,Math.round(m))+' 分钟':m<2880?'，还有 '+Math.round(m/60)+' 小时':'，还有 '+Math.round(m/1440)+' 天')
 }
 const lines=r=>r.windows.filter(w=>!w.aside||w.left<1).map(w=>`<div class="qLine${w.aside?' aside':''}${!w.aside&&pct(w.left)<LOW?' low':''}"><b>${esc(span(w.name))}${w.aside?`<small>${esc(w.group.replace('另一份：',''))} 另算</small>`:''}</b><span>剩 ${pct(w.left)}%</span><small>${esc(when(w.reset)||(w.left>=1?'还没开始用':'官方没给重置时间'))}</small></div>`).join('')
  +(r.credits!=null&&r.windows.length?`<div class="qLine"><b>剩余积分</b><span>${Math.floor(r.credits)}</span></div>`:'')+(r.money?`<div class="qLine"><b>加油包余额</b><span>${esc(r.money)}</span></div>`:'')
 const why=r=>r.here===false?DECK.includes(r.id)&&r.id!=='libtv'?'还没有连接。连好以后，这里显示剩余积分。':'还没有安装。装好、登录以后，这里显示剩余额度。':r.login===false?'还没有登录。登录以后，这里显示剩余额度。':r.note?esc(r.note)+'。':r.credits!=null&&!r.windows.length?r.credits<1?'积分用完了。去官网补，或者先换一家。':'积分用一点少一点，平台没有给重置时间。':!r.windows.length?'正在读取。':''
 const jobs=id=>WORK.filter(([k])=>who(k)===id&&(k!=='talk'||!SOLO)&&(!['deck','rough'].includes(k)||!SOLO)).map(w=>w[1])
 // ---- 悬停或点一下圆环，弹出来的小卡片 ----
 const pop=document.createElement('section');pop.id='quotaPop';pop.className='pop dock';pop.setAttribute('role','dialog');pop.setAttribute('aria-label','剩余额度');pop.hidden=true;document.body.append(pop)
 const open={id:'',pin:false,rect:null};let timer=0
 function draw(){
  const r=row(open.id);if(!r)return hide()
  const t=tight(r),go=r.here===false||r.login===false
  const html=`<header>${logo(r.id)}<div><b>${esc(r.name)}</b><small>${esc([r.account,r.plan].filter(Boolean).join(' · '))}</small></div></header>
   ${t?`<div class="qFace${low(r)?' low':''}">${art(r)}<strong>${pct(t.left)}<i>%</i></strong><small>${esc(span(t.name))}剩余</small></div>`:sum(r)?`<div class="qFace num${low(r)?' low':''}"><strong>${Math.floor(r.credits)}</strong><small>剩余积分</small></div>`:''}
   <div class="qLines">${lines(r)}</div>${why(r)?`<p>${why(r)}</p>`:''}${r.error?`<p>${esc(r.error)}${r.time&&(t||sum(r))?'，上面是'+ago(r.time)+'的数':''}。</p>`:''}
   <footer><small>${r.count?'近 7 天在这里用了 '+r.count+' 次':t||sum(r)?ago(r.time)+'读到':''}</small>${go?'<button data-qp="kit">'+(r.here===false?'去连接':'去登录')+'</button>':r.note?`<button data-qp="site">打开官网</button>`:''}<button data-qp="all">额度总览</button></footer>`
  if(pop._html!==html)pop.innerHTML=pop._html=html
 }
 function place(){
  const r=open.rect,w=pop.offsetWidth,h=pop.offsetHeight,x=Math.max(12,Math.min(r.left+r.width/2-w/2,innerWidth-w-12)),above=r.top-h-10
  pop.style.left=x+'px';pop.style.top=(above>8?above:Math.min(r.top+r.height+10,innerHeight-h-8))+'px'
 }
 function show(id,rect,pin,soft){
  clearTimeout(timer);if(!row(id)||gating)return;if(open.pin&&!pin)return
  if(pin&&open.pin&&open.id===id&&!pop.hidden)return hide()
  const same=open.id===id&&!pop.hidden;Object.assign(open,{id,rect,pin:!!pin});pop.classList.toggle('qPeek',!!soft)
  if(pin){for(const p of ['#projectPanel','#taskPanel','#aiPanel','#placePanel'])$(p).hidden=true;$('#veil').hidden=false}
  if(!same){pop.hidden=true;void pop.offsetWidth;pop.hidden=false}draw();place();if(Date.now()-at>60000)read()
 }
 function hide(){clearTimeout(timer);if(pop.hidden)return;pop.hidden=true;open.id='';if(open.pin&&['#projectPanel','#taskPanel','#aiPanel','#placePanel'].every(p=>$(p).hidden))$('#veil').hidden=true;open.pin=false}
 const later=(f,ms)=>{clearTimeout(timer);timer=setTimeout(f,ms)}
 pop.onpointerenter=()=>clearTimeout(timer);pop.onpointerleave=()=>open.pin||later(hide,220)
 pop.onclick=async e=>{const k=e.target.closest('[data-qp]')?.dataset.qp,id=open.id;if(!k)return;hide();if(k==='site')return void ask('shell/quotaSite',{id}).catch(fail);closePanels();zimuSettings.open(k==='all'?'quota':DECK.includes(id)&&id==='kling'?'deck':'kit').catch(fail)}
 // 各页的圆环都在这里听：悬停打开、移开收起、点一下定住。设置里的选项只管悬停，点下去还是选它
 function watch(doc,frame){
  if(doc._quota)return;doc._quota=true
  const hit=e=>e.target.closest?.('[data-quota]'),box=el=>{const r=el.getBoundingClientRect(),f=frame?.getBoundingClientRect()||{left:0,top:0};return {left:r.left+f.left,top:r.top+f.top,width:r.width,height:r.height}}
  doc.addEventListener('pointerover',e=>{const el=hit(e);if(el&&!el.closest('dialog')){const soft=el.dataset.soft!==undefined;later(()=>el.isConnected&&show(el.dataset.quota,box(el),false,soft),soft?380:90)}})
  doc.addEventListener('pointerout',e=>{const el=hit(e);if(el&&!el.contains(e.relatedTarget)&&!open.pin)later(hide,el.dataset.soft===undefined?220:60)})
  doc.addEventListener('click',e=>{const el=hit(e);if(el&&el.dataset.soft===undefined){e.preventDefault();e.stopImmediatePropagation();show(el.dataset.quota,box(el),true)}else if(!pop.contains(e.target))hide()},true)
  doc.addEventListener('keydown',e=>{if(e.key==='Escape'&&!pop.hidden){e.stopImmediatePropagation();e.preventDefault();hide()}},true)
 }
 watch(document)
 // 视频页是另一个地址，圆环在它那边画，动作传过来
 function far(d){if(!d)return open.pin||later(hide,220);const f=views.video.getBoundingClientRect(),r={left:d.left+f.left,top:d.top+f.top,width:d.width,height:d.height};d.pin?show(d.id,r,true):later(()=>show(d.id,r),90)}
 // ---- 额度总览：全部 AI，用没用到的都列，从多到少 ----
 const order=r=>{const t=tight(r);return t?3e3+t.left*100:sum(r)?2e3:ready(r)?1e3:0}
 function card(r){
  const t=tight(r),w=jobs(r.id)
  return `<section class="setBox2 qCard${low(r)?' low':''}"><header><span class="qBig${low(r)?' low':''}">${logo(r.id)}${art(r)}</span><div><b>${esc(r.name)}</b><small>${esc([r.account,r.plan].filter(Boolean).join(' · '))}</small></div><strong>${t?pct(t.left)+'<i>%</i>':sum(r)?Math.floor(r.credits)+'<i>积分</i>':'<em>没读到</em>'}</strong></header><div class="qLines">${lines(r)}${r.windows.length?'':`<p>${why(r)}</p>`}${r.error?`<p>${esc(r.error)}${r.time?'，这是'+ago(r.time)+'的数':''}。</p>`:''}</div><footer><small>${w.length?'正在用：'+w.join('、'):'现在没有选它'}</small><small>${r.count?'近 7 天用了 '+r.count+' 次':''}</small></footer></section>`
 }
 const mini=r=>{const w=jobs(r.id),off=!ready(r);return `<section class="setBox2 deck row">${logo(r.id)}<div><b>${esc(r.name)}</b><small>${off?esc(brief(r)):esc(r.account)+(r.count?'，近 7 天用了 '+r.count+' 次':'')}${w.length?'<br>正在用：'+w.join('、'):''}</small></div><button class="soft" data-set="${off?r.id==='kling'?'page:deck':'page:kit':'quotaSite:'+r.id}">${off?r.here===false?'去连接':'去登录':'打开官网'}</button>${off||!r.note?'':`<p class="mild">${esc(r.note)}。</p>`}</section>`}
 function overview(h){
  if(!rows.length)return '<div class="setWait"><div class="ring"></div>正在读取</div>'
  const list=[...rows].sort((a,b)=>order(b)-order(a)),A=list.filter(r=>ready(r)&&(tight(r)||sum(r)||r.error||!r.note)),B=list.filter(r=>ready(r)&&!A.includes(r)),C=list.filter(r=>!ready(r)),t=Math.min(...A.map(r=>r.time).filter(Boolean))
  return `<div class="qHead"><p>${busy.length?'正在读取最新的数':isFinite(t)?ago(t)+'读到。只查看，不花额度':''}</p><button class="soft" data-set="page:ai">去换模型</button><button class="soft" data-set="quotaAgain"${busy.length?' disabled':''}>${ico('redraw')}刷新</button></div>`
   +(A.length?`<div class="qCards">${A.map(card).join('')}</div>`:'')+(B.length?h('只能去官网看余额')+`<div class="decks two">${B.map(mini).join('')}</div>`:'')+(C.length?h('还没有连接')+`<div class="decks two">${C.map(mini).join('')}</div>`:'')
 }
 window.zimuQuota={line,read,use,fill,spot,wrap,watch,far,hide,overview,row,brief,ready,low,art,logo,again:()=>read(true)}
 setInterval(()=>{if(!document.hidden)read()},600000)
}
