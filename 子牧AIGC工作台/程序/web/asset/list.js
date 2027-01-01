'use strict'
// 左侧列表的「⋯」和右键：改名、分级、复制、删除；以及资产图右键里的常用操作。
const act=(text,action,warn)=>({text,warn,run:()=>run(action)})
function assetRows(x){
 const m=chosenImage(x),person=x.type===0&&x.layout!=='仅文字'
 return [
  act('修改名称','rename'),
  person&&act('查看人物设定','design:profile'),
  act('关联镜头','link'),
  '-',
  act('移至'+(assetTier(p,x)==='主要'?'次要':'主要')+'资产','ovMove:'+x.id),
  act('复制成新资产','variant'),
  m&&x.type!==3&&act('在访达中显示','reveal:'+m.id),
  '-',
  act('删除','dropAsset:'+x.id,true)
 ]
}
function openRowMenu(id,x,y){
 const one=p.assets.find(o=>o.id===id);if(!one)return
 if(a!==one){close();selectAsset(id)}
 rightMenu.open(x,y,one.name,assetRows(one))
}
function pictureRows(m){
 const rows=[]
 if(m.archived)return [act('恢复图片','archive:'+m.id)]
 const done=isDone(a,m)
 if(m.id===portraitFinal(a)?.id&&!busy(lastWork(p,a.id)))rows.push(act('生成四宫格','toSheet:'+m.id),act('一键切换风格','characterStyle:'+m.id),...(madeOf(a,'人物四宫格').length?[act('换服装','newLook')]:[]),act('换表情、状态','newState'),'-')
 else if(a.type===0&&done&&!busy(lastWork(p,a.id)))rows.push(...(lookFace(a,lookOf(a,m))?.id===m.id||m.output==='正面肖像'&&a.more?.includes(m.id)?[act('生成四宫格','toSheet:'+m.id)]:[]),...(madeOf(a,'人物四宫格').length?[act('换服装','newLook')]:[]),act('换表情、状态','newState'),'-')
 if(a.type===1&&done&&!busy(lastWork(p,a.id)))rows.push(act('一键切换风格','characterStyle:'+m.id),'-')
 if(m.kind==='候选'||done)rows.push(act(done?'删除定稿':'定稿',(done?'dropFinal:':'final:')+m.id),...(!done&&rivals(a,m).length?[act('替换原来的定稿','swapFinal:'+m.id)]:[]))
 if(m.kind==='候选'&&a.type!==3)rows.push(act('修改','adjustImage:'+m.id))
 if(done&&tones[m.id])rows.push(act(bare.has(m.id)?'看调色后':'看调色前','toneSwap:'+m.id))
 if(done&&a.type!==3&&!m.wantHd&&!toneOf(m))rows.push(...[2,4].filter(n=>n!==upOf(m)).map(n=>act('高清超分 ×'+n,'enlarge:'+n+':'+m.id)))
 rows.push(act(inUse(a,m)?'不用作参考':'用作参考','refPick:'+m.id),'-',act('收起图片','archive:'+m.id),act('移出此资产','remove:'+m.id,true))
 return rows
}
window.menuRows=(e,url)=>{
 const row=e.target.closest('[data-a^="asset:"],.rowMore,.ovCard')
 if(row){
  const key=(row.matches('.ovCard')?row.querySelector('[data-a^="goto:"]'):row).dataset.a,x=p.assets.find(o=>o.id===key.slice(key.indexOf(':')+1));if(!x)return null
  if(row.matches('.ovCard'))return {title:x.name,only:true,rows:[act('打开资产','goto:'+x.id),act('移至'+(assetTier(p,x)==='主要'?'次要':'主要')+'资产','ovMove:'+x.id),'-',act('删除','dropAsset:'+x.id,true)]}
  if(a!==x)selectAsset(x.id)
  return {title:x.name,only:true,rows:assetRows(x)}
 }
 if(!url||!a||a.type===3)return null
 if(e.target.closest('#liveRefs')){const m=a.items.find(o=>o.id===e.target.closest('[data-ref]')?.dataset.ref);return m?{name:a.name+' · 参考图',top:[{text:'放大查看',run:()=>bigLook(source(m,2048),m.name)}],rows:[act('不用作参考','disconnect:'+m.id)]}:null}
 const file=decodeURIComponent(new URL(url).pathname.split('/').pop()),id=e.target.closest('[data-picture]')?.dataset.picture
 const m=a.items.find(o=>o.id===id)||a.items.find(o=>o.file===file)||a.items.find(o=>toneOf(o)?.image===file)
 if(!m)return null
 return {name:a.name+' · '+(m.kind==='参考'?'参考图':presetName(m.output||'成图',a.type)),top:viewer?[]:[act('放大查看','pic:'+m.id)],rows:pictureRows(m)}
}

// ---- 删除：整项移走，随时能恢复；图片原文件不动 ----
const kin=x=>p.assets.filter(o=>o===x||o.styleParent===x.id)
function dropAsset(id){
 const x=p.assets.find(o=>o.id===id);if(!x)return
 if(kin(x).some(o=>busy(lastWork(p,o.id))))return toast('「'+x.name+'」还有一张正在做，等它做完或暂停后再删除')
 modal('删除「'+x.name+'」？','<p>这'+(x.type===0?'个人物':'一项')+(inOrder(x).length?'的设定和 '+inOrder(x).length+(x.type===3?' 段声音':' 张图')+'会从项目里移走。'+(x.type===3?'声音':'图片')+'原文件还在电脑里，删错了可以恢复。':'会从项目里移走，删错了可以恢复。')+'</p>',btn('close','取消','soft')+btn('dropYes:'+id,'确认删除','solid'))
}
function dropNow(id){
 const x=p.assets.find(o=>o.id===id);if(!x)return
 const gone=kin(x),ids=new Set(gone.map(o=>o.id)),order=cat(),next=order[order.indexOf(x)+1]||order[order.indexOf(x)-1]
 const rows=gone.map(o=>({at:p.assets.indexOf(o),x:o}))
 p.trash=[{id:uid(),time:Date.now(),name:x.name,type:x.type,rows,work:p.work.filter(j=>ids.has(j.asset)),jobs:p.jobs.filter(j=>ids.has(j.asset))},...(p.trash||[])].slice(0,20)
 for(const o of gone)delete o.auto
 p.assets=p.assets.filter(o=>!ids.has(o.id));p.work=p.work.filter(j=>!ids.has(j.asset));p.jobs=p.jobs.filter(j=>!ids.has(j.asset))
 close();if(ids.has(p.choice[x.type]))p.choice[x.type]=next?.id||''
 selectAsset(p.choice[p.tab]);undoToast('已删除「'+x.name+'」',p.trash[0].id);parent.zimuShell?.refresh?.()
}
function restoreAsset(id){
 const t=p.trash?.find(o=>o.id===id);if(!t)return
 for(const r of [...t.rows].sort((x,y)=>x.at-y.at))p.assets.splice(Math.min(r.at,p.assets.length),0,r.x)
 p.work.push(...t.work);p.work.sort((x,y)=>y.date-x.date);p.jobs.push(...t.jobs);p.trash=p.trash.filter(o=>o!==t)
 const first=t.rows.find(r=>!r.x.styleParent)||t.rows[0]
 close();p.tab=t.type;bridge('tab',String(p.tab));query='';selectAsset(first.x.id);toast('「'+t.name+'」已恢复');parent.zimuShell?.refresh?.()
}
let undoLast=null
// ⌘Z 等于点一下提示条上的「撤销」
addEventListener('keydown',e=>{if(!(e.metaKey||e.ctrlKey)||e.shiftKey||e.key.toLowerCase()!=='z'||e.target.closest?.('input,textarea,[contenteditable]'))return;const b=$('#toast.show.undo button');if(b){e.preventDefault();b.click()}})
function undoToast(text,id){
 undoLast=typeof id==='function'?id:null
 toast(text);const el=$('#toast');el.insertAdjacentHTML('beforeend',btn(undoLast?'undoLast':'restoreAsset:'+id,'撤销'));el.classList.add('undo')
 clearTimeout(msgTimer);msgTimer=setTimeout(()=>el.classList.remove('show','undo'),8000)
}
function trashDialog(){
 modal('最近删除',p.trash?.length?'<div class="cardlist">'+p.trash.map(t=>'<div class="listrow trashRow"><span class="grow truncate"><b class="truncate">'+esc(t.name)+'</b><span class="sub">'+categories[t.type]+' · '+inOrder(t.rows[0].x).length+'张图 · '+new Date(t.time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+'</span></span>'+btn('restoreAsset:'+t.id,'恢复','soft tiny')+'</div>').join('')+'</div><p class="sub">保留最近删除的 20 项。</p>':'<p>没有删除过的内容。</p>')
}
{
 const more=run
 run=async function(action,anchor){
  const k=action.split(':')[0],v=action.slice(k.length+1)
  if(k==='rowMenu'){const r=anchor.getBoundingClientRect();return openRowMenu(v,r.right-8,r.bottom+2)}
  if(k==='dropAsset')return dropAsset(v)
  if(k==='dropYes')return dropNow(v)
  if(k==='restoreAsset')return restoreAsset(v)
  if(k==='trash')return trashDialog()
  return more(action,anchor)
 }
 // 列表每一行右边加「⋯」
 const draw=tree
 tree=function(){
  draw()
  for(const b of $$('.tree [data-a^="asset:"]')){
   if(b.closest('.rowWrap'))continue
   const row=document.createElement('div');row.className='rowWrap';b.replaceWith(row)
   row.append(b);row.insertAdjacentHTML('beforeend',icon('rowMenu:'+b.dataset.a.slice(6),'more','更多操作','mini rowMore'))
  }
 }
 const paintInv=paintInventory
 paintInventory=function(...args){
  paintInv(...args);const foot=$('.ovFooter')
  if(foot&&p.trash?.length&&!foot.querySelector('[data-a=trash]'))foot.insertAdjacentHTML('afterbegin',btn('trash','最近删除 '+p.trash.length,'dim tiny'))
 }
}
