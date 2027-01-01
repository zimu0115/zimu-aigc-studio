'use strict'
// 「推荐」：选模型的地方点一下，讲清楚现在用哪个最好、哪个方便省钱、哪个是国内的，下面是排行榜。
// 名次和分数来自 rank-data.js（native/更新排行.py 生成），理由里的数字都从那里取，换了数据不会对不上。
{
 const D=window.zimuRankData,find=(list,name)=>D[list].rows.find(r=>r[0].split('|').pop()===name),no=(list,name)=>find(list,name)?.[2],gap=(list,a,b)=>Math.abs((find(list,a)?.[1]||0)-(find(list,b)?.[1]||0))
 const LISTS={zh:'中文',write:'写故事',all:'综合',see:'看图',refs:'带参考图',draw:'只用文字',i2v:'图片生成视频',t2v:'文字生成视频'}
 // 每张推荐卡：[标签, 哪一家, 型号, 名字, 理由]。型号空着就是这一家默认的那个
 const G=['agy','','Gemini 4 Neon'],NANO=['nano','','Nano Banana 3'],IMG=['codex','','Image 2.6']
 const KIND={
  talk:{title:'写剧本和分镜，用哪个',lists:['zh','write','all'],cards:()=>[
   ['效果最好','agy','gemini-4-carbon-high','Gemini 4 Carbon',`写故事全球第 ${no('write','Gemini 4 Carbon')}，中文全球第 ${no('zh','Gemini 4 Carbon')}。`],
   ['方便省钱',...G,`登一次谷歌，写字、画图都能用，花的是会员额度。中文只比最好的低 ${gap('zh','Gemini 4 Carbon','Gemini 4 Neon')} 分，几乎看不出差别。`],
   ['国内平替','buddy','glm-5.3','GLM 5.3',`这里能选的国产模型里，中文和写故事都是第一。想省积分就选 GLM 5.3 Flash，中文只低 ${gap('zh','GLM 5.3','GLM 5.3 Flash')} 分，扣的积分不到十分之一。`]]},
  rest:{title:'处理文字、调色、写提示词，用哪个',lists:['see','zh','all'],cards:()=>[
   ['效果最好','codex','','GPT-6.3 Astra',`看图全球第 ${no('see','GPT-6.3 Astra')}，综合全球第 ${no('all','GPT-6.3 Astra')}。调色要看参考图，这一项最要紧。`],
   ['方便省钱',...G,'登一次谷歌，写字、画图都能用，花的是会员额度。'],
   ['国内平替','buddy','glm-5.3-flash','GLM 5.3 Flash','看图和 DeepSeek、Kimi K3 是同一档，中文不输 Kimi K3，扣的积分不到它的二十分之一。']]},
  draw:{title:'人物、场景、道具，用哪个画',lists:['refs','draw'],cards:()=>[
   ['效果最好',...IMG,`照着参考图画，全球第 ${no('refs','Image 2.6')}；只用文字画，也是第 ${no('draw','Image 2.6')}。`],
   ['方便省钱',...NANO,`照着参考图画，只比 Image 2.6 低 ${gap('refs','Image 2.6','Nano Banana 3')} 分。用谷歌会员额度，不扣积分。`],
   ['国内平替','jimeng','','Seedream 5.5',`这里能选的国产画图模型里分数最高。按张扣即梦积分，画之前会先告诉你扣多少。`]]},
  rough:{title:'画预演分镜草稿，用哪个',lists:['refs','draw'],cards:()=>[
   ['效果最好',...IMG,`照着参考图画，全球第 ${no('refs','Image 2.6')}；只用文字画，也是第 ${no('draw','Image 2.6')}。`],
   ['方便省钱','agy','','Nano Banana 3',`只低 ${gap('refs','Image 2.6','Nano Banana 3')} 分。用谷歌会员额度，不扣积分。`],
   ['国内平替','','','暂时没有','预演分镜还没有接国内的画图模型，先从左边两个里选。']]},
  film:{title:'准备用哪个模型生成视频',lists:['i2v','t2v'],cards:()=>[
   ['综合最稳','','Seedance 2.5','Seedance 2.5',`图片生成视频，全球第 ${no('i2v','Seedance 2.5')}，适合连续剧情。它的下一代 2.6 排第 ${no('i2v','Seedance 2.6')}，在视频页可以选来生成。`],
   ['动作、表演','','Kling 4.5 Preview','可灵 4.5',`4.5 太新，还没有上榜；上一代 4.0 全球第 ${no('i2v','可灵 4.0')}，和 Seedance 2.5 几乎一样。`],
   ['文戏、打斗','','Minimax H3','海螺 H3',`图片生成视频，全球第 ${no('i2v','海螺 H3')}，投票的人很多，名次比较可靠。`]],
   note:'这几个都是国内公司的模型，不用另找平替。花多少积分看平台和清晰度，生成前会先告诉你。'}}
 const box=document.createElement('dialog');box.className='rankBox';box.setAttribute('aria-label','推荐');document.body.append(box)
 let kind='',list='',nowIs={},turn=0
 const shop=k=>k==='nano'?'agy':k,mark=n=>zimuSettings.mark(n,n)
 // 现在用的是哪个：名字对得上的那张卡和那一行会标出来
 async function current(){
  if(kind==='draw'){const d=page('asset')?.draw?.()||{};return {shop:d.now,name:d.show||''}}
  if(kind==='film'){const v=await post('writeFor',null).catch(()=>null);return {model:v?.now,name:v?.all.find(x=>x[0]===v.now)?.[1]||''}}
  const r=await ask('shell/ai',kind==='talk'?{step:'talk'}:{});return kind==='rough'?{shop:r.rough,name:r.roughs.find(x=>x.key===r.rough)?.name||''}:{shop:r.now,name:kind==='talk'?r.talk:r.show}
 }
 const flat=s=>String(s).toLowerCase().replace(/[^a-z0-9.一-龥]/g,''),same=(name,s)=>{const a=flat(name),b=flat(nowIs.name||'');return !!s&&shop(s)===shop(nowIs.shop||'')&&(b===a||b.startsWith(a)&&!/^(flash|pro|lite|\d)/.test(b.slice(a.length))||b.endsWith(a))}
 const chosen=([,s,m,n])=>kind==='film'?m===nowIs.model:same(n,s)
 function card(c,i){
  const [tag,s,m,n,why]=c,r=s?zimuQuota.row(s):null,on=chosen(c),off=r&&!zimuQuota.ready(r),note=kind==='film'||!s?'':off?zimuQuota.brief(r):zimuQuota.brief(r)
  return `<section class="rankCard${on?' on':''}"><em>${tag}</em><header>${s||kind==='film'?mark(n):''}<div><b>${esc(n)}</b>${r?`<small>${s==='buddy'?'在「DeepSeek」里选':esc(r.account)}</small>`:''}</div></header><p>${esc(why)}</p><footer>${note?`<small class="${r&&zimuQuota.low(r)?'low':''}">${/剩/.test(note)?zimuQuota.art(r):''}${esc(note)}</small>`:'<small></small>'}${!s&&kind!=='film'?'':on?`<span>${ico('check')}正在用</span>`:off?`<button class="soft" data-rank="kit">${r.here===false?'去连接':'去登录'}</button>`:`<button class="ink" data-rank="use:${i}">用这个</button>`}</footer></section>`
 }
 // 分数换成「和第一名盲比 100 次，大约赢几次」：50 就是不相上下
 const wins=(a,b)=>Math.round(100/(1+10**((b-a)/400)))
 function table(){
  const d=D[list],top=d.rows[0][1]
  return `<div class="rankRows" role="table" aria-label="${LISTS[list]}排行">${d.rows.map(([key,score,rank],i)=>{const [s,,n]=key.split('|').length>2?key.split('|'):['','',key.split('|')[1]],w=wins(score,top);return `<div role="row"${s&&same(n,s)?' class="on"':''}><span role="cell">${i+1}</span>${mark(n)}<b role="cell">${esc(n)}${s&&same(n,s)?'<small>正在用</small>':''}</b><i aria-hidden="true"><u style="width:${w*2}%"></u></i><strong role="cell">${w}</strong><small role="cell">全球第 ${rank}</small></div>`}).join('')}</div>`
 }
 function draw(){
  const k=KIND[kind],d=D[list].date.split('-')
  box.innerHTML=`<header><h2>${k.title}</h2><button class="setX" data-rank="close" aria-label="关闭">${ico('close')}</button></header><div class="rankMain"><div class="rankCards">${k.cards().map(card).join('')}</div>${k.note?`<p class="zNote">${k.note}</p>`:''}
   <div class="rankHead"><h3>排行榜</h3><div class="zSeg" role="radiogroup" aria-label="看哪个榜">${k.lists.map(x=>`<button role="radio" data-rank="list:${x}" aria-checked="${x===list}">${LISTS[x]}</button>`).join('')}</div></div><p class="rankSay">数字是和榜首盲比 100 次，大约能赢几次。50 就是不相上下，差 3 以内可以当成一样好。</p>${table()}
   <p class="zNote">只列工作台里用得到的${list==='see'?'，Gemini 4 还没有参加这个榜':''}。数据来自 Arena 全球用户盲投榜，${+d[0]} 年 ${+d[1]} 月 ${+d[2]} 日${['i2v','t2v','refs','draw'].includes(list)?'':'；榜上测的是各家最细致的一档，工作台默认用标准档，实际会略低一点'}。<button data-rank="site">看完整榜单</button></p></div>`
 }
 async function open(k){
  if(!KIND[k])return;const me=++turn;closePanels();kind=k;list=KIND[k].lists[0];nowIs=await current().catch(()=>({}));if(me!==turn)return
  draw();if(!box.open)box.showModal();box.tabIndex=-1;box.focus({preventScroll:true});box.querySelector('.rankMain').scrollTop=0
  zimuQuota.read().then(()=>{if(box.open&&me===turn){const m=box.querySelector('.rankMain'),y=m.scrollTop;draw();box.querySelector('.rankMain').scrollTop=y}})
 }
 // 换成推荐的这个：先换到这一家，再换到这个型号。这一家暂时没有这个型号就用它默认的，并说清楚
 async function pick(c){
  const [,s,m,n]=c
  let got=n;if(kind==='draw')got=await page('asset').drawUse(s,n)
  else if(kind==='film')await post('writeFor',m)
  else if(kind==='rough')spread(await ask('shell/ai',{rough:s}))
  else{
   const step=kind==='talk'?'talk':'';let r=await ask('shell/ai',{step,pick:s})
   const all=await ask('shell/models',{step}),hit=all.all.find(x=>x.key===m)||all.all.find(x=>flat(x.name)===flat(n))||all.all.find(x=>flat(x.name).startsWith(flat(n)))
   if(hit&&hit.key!==all.now)r=await ask('shell/ai',{step,model:hit.key})
   spread(r);nowIs=await current();draw();zimuSettings.again();return toast('已换成 '+(step?r.talk:r.show)+(hit?'':'。这个账号里暂时没有 '+n)+'，下一次写就用它')
  }
  nowIs=await current();draw();zimuSettings.again();toast('已换成 '+got)
 }
 box.onclick=async e=>{
  if(e.target===box)return box.close();const b=e.target.closest('[data-rank]');if(!b||b.getAttribute('aria-checked')==='true')return
  const [act,v]=b.dataset.rank.split(':')
  try{
   if(act==='close')box.close()
   if(act==='list'){const m=box.querySelector('.rankMain'),y=m.scrollTop;list=v;draw();box.querySelector('.rankMain').scrollTop=y}
   if(act==='site')await ask('shell/rankSite')
   if(act==='kit'){box.close();await zimuSettings.open('kit')}
   if(act==='use'){b.disabled=true;b.textContent='正在换';await pick(KIND[kind].cards()[+v])}
  }catch(x){fail(x);draw()}
 }
 window.zimuRank={open,button:k=>`<button type="button" class="rankBtn" data-rank-open="${k}" title="看看现在用哪个好">推荐</button>`}
 const hear=doc=>doc.addEventListener('click',e=>{const b=e.target.closest?.('[data-rank-open]');if(b){e.preventDefault();e.stopImmediatePropagation();open(b.dataset.rankOpen).catch(fail)}},true)
 hear(document);window.zimuRank.hear=hear
}
