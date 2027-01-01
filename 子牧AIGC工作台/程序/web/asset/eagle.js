'use strict'
// 从 Eagle 选图：人物参考、捏脸、场景、改图、转换风格共用这一个窗口。只读素材库，选中的复制一份进项目。
// 左边是素材库自己的文件夹层级，左下角换素材库；选中的图一直摆在底部，换文件夹、换素材库都还在。
const eagleButton=(size='')=>btn('eagleRefs',ico('layers')+'从 Eagle 选','soft '+size,'从你的 Eagle 收藏里选参考图，会先按设定自动匹配')
const eagleText=x=>[x.name,x.description,...Object.entries(x.fields||{}).filter(([k])=>!['身高','头身比'].includes(k)).map(([k,v])=>v?k+' '+v:''),...(x.type===0?['face','features','hair','temperament','body'].map(k=>x.profile?.[k]):[])].filter(Boolean).join(' ')
const eagleKind=x=>['person','scene','prop'][x.type]
// 盖在最上面的一张大图，点一下或按 Esc 就回到原来的窗口，下面的内容不动
function bigLook(src,name=''){
 const d=document.createElement('dialog');d.className='bigLook';d.innerHTML='<img alt="'+esc(name)+'" src="'+esc(src)+'"><button type="button" class="icon soft" aria-label="关闭" title="关闭 · Esc">'+ico('close')+'</button>'
 d.onclick=()=>d.close();d.onclose=()=>d.remove();document.body.append(d);d.showModal()
}
// 返回选好的图；没选返回 null。one：只选一张
function eaglePick({kind,text='',one=false,title='从 Eagle 选图'}){
 return new Promise(resolve=>{
  const d=document.createElement('dialog');d.className='askGo eagleBox';d.tabIndex=-1
  const auto=['person','scene','prop'].includes(kind),want={person:'人物设定',scene:'场景设定',prop:'道具设定'}[kind]
  d.innerHTML=`<div class="row"><h2 class="truncate">${esc(title)}</h2><button type="button" class="icon soft" data-no aria-label="关闭" title="关闭">${ico('close')}</button></div>
  <div class="eagleBody"><aside class="eagleSide"><nav class="eagleTree" aria-label="Eagle 文件夹"></nav>
   <button type="button" class="eagleLib" popovertarget="eagleLibs" title="换一个素材库">${ico('layers')}<span class="truncate">素材库</span>${ico('down')}</button></aside>
  <section class="eagleMain"><label class="eagleFind">${ico('search')}<input type="text" aria-label="搜索 Eagle"></label>
   <div class="eagleGrid" role="listbox" aria-label="Eagle 里的图片" aria-multiselectable="${!one}"></div><p class="eagleNote sub" role="status"></p></section></div>
  <div class="bottomrow"><div class="eagleTray" aria-label="已选的图"></div><button type="button" class="soft" data-no>取消</button><button type="button" class="solid" data-yes disabled>用选中的图</button></div>
  <div class="zPick eagleLibs" id="eagleLibs" popover="auto"></div>`
  const q=s=>d.querySelector(s),grid=q('.eagleGrid'),note=q('.eagleNote'),yes=q('[data-yes]'),find=q('input'),tree=q('.eagleTree'),tray=q('.eagleTray'),lib=q('.eagleLib'),pop=q('.eagleLibs')
  let see=auto?'auto':'',picked=[],turn=0,data=null,rows=[],loading=false,out=null,libs=null,side=null,shut=null,drawn=''
  const has=id=>picked.some(m=>m.id===id)
  // ---- 左边：匹配、全部、未分类、文件夹 ----
  const line=(key,name,n,ic,depth=0,kids=0)=>'<div class="eagleRow" style="--d:'+depth+'">'+(kids?'<button type="button" class="eagleFold" data-fold="'+esc(key)+'" aria-expanded="'+!shut.has(key)+'" aria-label="'+(shut.has(key)?'展开':'收起')+esc(name)+'">'+ico('right')+'</button>':'')+'<button type="button" class="eagleDir" data-dir="'+esc(key)+'" aria-current="'+(see===key)+'" title="'+esc(name)+'">'+ico(ic)+'<span class="truncate">'+esc(name)+'</span>'+(n===''?'':'<small>'+n+'</small>')+'</button></div>'
  const names=(list,key)=>{for(const f of list||[]){if(f.id===key)return f.name;const n=names(f.kids,key);if(n)return n}return ''}
  const place=()=>names(side?.tree,see)||(see==='-'?'未分类':'')
  function paintTree(){
   if(!side){tree.innerHTML='';drawn='';return}
   const walk=(list,depth)=>list.map(f=>line(f.id,f.name,f.n,'folder',depth,f.kids.length)+(f.kids.length&&!shut.has(f.id)?walk(f.kids,depth+1):'')).join('')
   const html=(auto?line('auto','按'+want+'匹配','','spark'):'')+line('','全部图片',data.total,'picture')+(side.loose&&side.tree.length?line('-','未分类',side.loose,'box'):'')+(side.tree.length?'<b class="eagleHead">文件夹</b>'+walk(side.tree,0):'')
   if(html===drawn)return
   const top=tree.scrollTop;tree.innerHTML=drawn=html;tree.scrollTop=top
  }
  // ---- 底部：选了哪些 ----
  function count(){
   yes.disabled=!picked.length;yes.textContent=picked.length>1?'用这 '+picked.length+' 张':'用选中的图'
   for(const x of grid.querySelectorAll('[data-id]'))x.setAttribute('aria-selected',String(has(x.dataset.id)))
   const ids=picked.map(m=>m.id);for(const b of [...tray.querySelectorAll('[data-drop]')])if(!ids.includes(b.dataset.drop))b.remove()
   if(!picked.length)return void(tray.innerHTML='<span class="sub">'+(one?'选中的图会放在这里':'选中的图会放在这里，换文件夹、换素材库都不会丢')+'</span>')
   tray.querySelector('.sub')?.remove()
   for(const m of picked)if(!tray.querySelector('[data-drop="'+m.id+'"]')){tray.insertAdjacentHTML('beforeend','<button type="button" data-drop="'+esc(m.id)+'" aria-label="不要「'+esc(m.name)+'」" title="'+esc(m.name)+' · 点一下移除"><img alt="" draggable="false" src="eagle/'+esc(m.id)+'"><i>'+ico('close')+'</i></button>');tray.scrollLeft=tray.scrollWidth}
  }
  function pickOne(id,only){
   const m=rows.find(r=>r.id===id);if(!m)return
   if(one)picked=has(id)&&!only?[]:[{id,name:m.name}]
   else if(has(id)){if(!only)picked=picked.filter(x=>x.id!==id)}
   else{if(picked.length>=10)return toast('一次最多选 10 张');picked=[...picked,{id,name:m.name}]}
   count()
  }
  const tile=m=>'<button type="button" role="option" class="eagleTile" data-id="'+esc(m.id)+'" aria-selected="'+has(m.id)+'" title="'+esc([m.name,...m.tags].join(' · '))+'"><img loading="lazy" draggable="false" alt="" src="eagle/'+esc(m.id)+'"><i>'+ico('check')+'</i>'+(m.why.length?'<small class="truncate">'+esc(m.why.join('、'))+'</small>':'')+'</button>'
  const paint=()=>{const top=grid.scrollTop;grid.innerHTML=rows.map(tile).join('');grid.scrollTop=top}
  async function load(more=false,extra={}){
   if(more&&(loading||rows.length>=data.count))return
   const mine=++turn,moving=extra.library||extra.choose,word=find.value.trim();loading=true
   if(!data||moving)note.innerHTML='<b class="easySpin"></b><span>正在打开素材库…</span>'
   let r
   try{r=await bridge('eagle','',{kind,text,find:word,auto:see==='auto',dir:see==='auto'?'':see,at:more?rows.length:0,...extra})}catch(e){if(mine===turn&&d.isConnected){loading=false;note.textContent=e.message||String(e)}return}
   if(mine!==turn||!d.isConnected)return
   loading=false;if(!r){if(moving)load();return}
   if(moving)fresh()
   data=r
   if(!r.ok){rows=[];side=null;paintTree();lib.hidden=true;grid.innerHTML=vacant('library','没有找到 Eagle 素材库','素材库放在桌面或文稿里时，要您选一次，工作台才看得到。请选名字以 .library 结尾的文件夹，以后会记住。','<button type="button" class="solid" data-choose>选择素材库</button>','wide');note.textContent='';return}
   if(r.tree){
    side={tree:r.tree,loose:r.loose}
    if(!shut){let n=0;const all=[];(function walk(l){for(const f of l){n++;if(f.kids.length)all.push(f.id);walk(f.kids)}})(r.tree);shut=new Set(n>40?all:[])} // 文件夹很多就先收着
   }
   paintTree();lib.hidden=false;lib.querySelector('span').textContent=r.library;lib.title='现在用的是「'+r.library+'」，点开换一个\n'+r.path
   const at=place();find.placeholder=at?'在「'+at+'」里搜名称、标签':'搜名称、标签、文件夹'
   const next=more?[...rows,...r.rows]:r.rows,same=JSON.stringify(next)===JSON.stringify(rows);rows=next;if(!same||!more&&!rows.length||moving)paint()
   note.innerHTML=r.left?'<b class="easySpin"></b><span>正在本机认图，还剩 '+r.left+' 张，不花额度。对上的会陆续出现</span>':''
   if(!rows.length&&!r.left)grid.innerHTML=word?vacant('search',at?'「'+at+'」里没有搜到':'没有搜到',at?'可以到全部图片里搜。':'换个词试试。',at?'<button type="button" class="soft" data-wide>搜全部图片</button>':'','wide')
     :see==='auto'?vacant('search','没有和'+want+'对得上的图','可以点左边的文件夹自己挑。在 Eagle 里加上标签，下次会匹配得更准。','<button type="button" class="soft" data-dir="">看全部图片</button>','wide')
     :vacant('library',at?'「'+at+'」里没有图片':'素材库里还没有图片','视频、GIF 和文档不能当参考图，这里不显示。','','wide')
   else if(!r.left&&rows.length)note.textContent=word?(at?'「'+at+'」里':'')+'搜到 '+r.count+' 张':see==='auto'?'匹配到 '+r.count+' 张，越靠前越像':(at?at+' · ':'')+'共 '+r.count+' 张'
   if(r.left&&see==='auto'&&!word)setTimeout(()=>{if(d.isConnected&&mine===turn)load()},1000)
  }
  function fresh(){if(see!=='auto')see='';side=shut=null;rows=[];find.value='';grid.scrollTop=0;grid.innerHTML='';getLibs()}
  const go=v=>{see=v;find.value='';grid.scrollTop=0;paintTree();load()}
  // ---- 左下角：换素材库 ----
  async function getLibs(){try{libs=await bridge('eagleLibs')}catch{libs??=[]}if(d.isConnected&&pop.matches(':popover-open'))paintLibs()}
  function paintLibs(){
   pop.innerHTML='<h2 class="zHead">素材库</h2><div class="zList" role="radiogroup" aria-label="素材库">'+(libs?libs.map((l,i)=>'<button type="button" role="radio" data-lib="'+i+'" aria-checked="'+(l.path===data?.path)+'" title="'+esc(l.path)+'"><span>'+esc(l.name)+'</span>'+ico('check')+'<small class="truncate">'+esc(l.where)+'</small></button>').join(''):'<p class="zNote"><b class="easySpin"></b> 正在找这台电脑上的素材库</p>')+'</div><div class="eagleMore zList"><button type="button" class="zMore" data-choose><span>列表里没有？手动添加…</span></button></div>'
  }
  pop.addEventListener('beforetoggle',e=>{if(e.newState!=='open')return;paintLibs();const r=lib.getBoundingClientRect();pop.style.left=r.left+'px';pop.style.bottom=innerHeight-r.top+6+'px';pop.style.minWidth=Math.max(260,r.width)+'px';pop.style.maxHeight=Math.min(420,r.top-20)+'px'})
  d.onclick=e=>{
   const t=e.target
   if(t===d||t.closest('[data-no]'))return d.close()
   const l=t.closest('[data-lib]');if(l){pop.hidePopover();const x=libs[+l.dataset.lib];return x.path===data?.path?undefined:load(false,{library:x.path})}
   if(t.closest('[data-choose]')){if(pop.matches(':popover-open'))pop.hidePopover();return load(false,{choose:true})}
   const f=t.closest('[data-fold]');if(f){const k=f.dataset.fold;shut.has(k)?shut.delete(k):shut.add(k);return paintTree()}
   const g=t.closest('[data-dir]');if(g)return go(g.dataset.dir)
   if(t.closest('[data-wide]')){see='';grid.scrollTop=0;return load()}
   if(t.closest('[data-yes]'))return done()
   const x=t.closest('[data-drop]');if(x){picked=picked.filter(m=>m.id!==x.dataset.drop);return count()}
   const b=t.closest('[data-id]');if(b)pickOne(b.dataset.id)
  }
  // 右键：放大查看、在访达中显示
  d.addEventListener('contextmenu',e=>{
   const b=e.target.closest('[data-id],[data-drop]');if(!b)return
   e.preventDefault();e.stopPropagation();const id=b.dataset.id||b.dataset.drop,name=[...rows,...picked].find(m=>m.id===id)?.name||''
   rightMenu.open(e.clientX,e.clientY,name,[{text:'放大查看',run:()=>bigLook('eagle/'+id+'?big=1',name)},{text:'在访达中显示',run:()=>bridge('eagleReveal',id)},'-',{text:has(id)?'取消选中':'选中',run:()=>{if(b.dataset.drop){picked=picked.filter(m=>m.id!==id);count()}else pickOne(id)}}])
  })
  grid.ondblclick=e=>{const b=e.target.closest('[data-id]');if(b){pickOne(b.dataset.id,true);done()}}
  grid.onscroll=()=>{if(grid.scrollTop+grid.clientHeight>grid.scrollHeight-300&&data?.ok)load(true)}
  let wait;find.oninput=()=>{clearTimeout(wait);wait=setTimeout(()=>{grid.scrollTop=0;load()},260)}
  find.onkeydown=e=>{if(e.key==='Enter')e.preventDefault()}
  for(const t of ['paste','drop','dragover'])d.addEventListener(t,e=>e.stopPropagation())
  async function done(){
   if(!picked.length||yes.dataset.busy)return
   yes.dataset.busy=1;yes.disabled=true;yes.textContent='正在复制…'
   try{out=await bridge('eagleTake','',{ids:picked.map(m=>m.id)});d.close()}catch(e){delete yes.dataset.busy;count();note.textContent=e.message||String(e)}
  }
  d.addEventListener('close',e=>{if(e.target!==d)return;turn++;d.remove();resolve(out?.length?out:null)})
  document.body.append(d);count();d.showModal();d.focus();load();getLibs()
 })
}
// 给当前这项资产加参考图：选中的直接当参考
async function eagleRefs(){
 const x=a,pr=p;if(!x||x.type>2)return
 const again=!!$('#genPanel'),key=x.layout
 const files=await eaglePick({kind:eagleKind(x),text:eagleText(x),title:'从 Eagle 选参考图 · '+x.name});if(!files)return
 if(x.layout==='仅文字')chooseLayout(x.type===0?'正面肖像':layouts[x.type][0])
 addMedia(files,'add',x,pr);if(again&&a===x)openGen(key)
}
{
 const old=run
 run=async function(action,anchor){
  if(action==='eagleRefs'&&ready){hidePop();return askProfile('eagle')?undefined:eagleRefs()}
  return old(action,anchor)
 }
}
