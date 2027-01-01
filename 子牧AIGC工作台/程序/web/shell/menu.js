'use strict'
// 右键菜单，剧本、资产、调色和任务列表共用。图片都有「打开、访达、复制、存到下载」，各页再用 window.menuRows 加自己的常用操作。
;(()=>{
 const css=document.createElement('style')
 css.textContent=`.zmenu{position:fixed;inset:auto;margin:0;padding:5px;min-width:184px;max-width:280px;max-height:calc(100vh - 16px);overflow:auto;font:13px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;user-select:none;-webkit-user-select:none}
.zmenu b{display:block;padding:5px 10px 6px;font-size:11.5px;font-weight:500;color:#86868b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zmenu button{display:block;width:100%;height:auto;min-height:0;margin:0;padding:6px 10px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;box-shadow:none;outline:0}
.zmenu button.warn{color:#d43c2f}.zmenu hr{height:1px;margin:5px 10px;border:0;background:#00000014}
.zmenu.night hr{background:#ffffff1f}.zmenu.night button.warn{color:#ff7a6b}`
 document.head.append(css)
 let box=null
 const say=text=>{if(!text)return;const f=typeof toast==='function'?toast:typeof showToast==='function'?showToast:null;f?.(text)}
 function shut(){box?.remove();box=null}
 function open(x,y,title,rows){
  shut();rows=rows.filter(Boolean)
  box=document.createElement('div');box.className='zmenu';box.setAttribute('role','menu');box.popover='manual'
  const root=document.documentElement;box.classList.toggle('night',root.classList.contains('dark')||root.dataset.theme==='dark')
  if(title){const b=document.createElement('b');b.textContent=title;box.append(b)}
  rows.forEach((r,i)=>{
   if(r==='-'){if(i&&i<rows.length-1&&rows[i-1]!=='-')box.append(document.createElement('hr'));return}
   const b=document.createElement('button');b.type='button';b.role='menuitem';b.textContent=r.text;if(r.warn)b.className='warn'
   b.onclick=async e=>{e.stopPropagation();shut();try{say(await r.run())}catch(err){say(err?.message||String(err))}}
   box.append(b)
  })
  const home=[...document.querySelectorAll('dialog:modal')].pop()||document.body;home.append(box);box.showPopover() // 弹窗开着时，菜单要放进弹窗里才点得动
  const r=box.getBoundingClientRect()
  box.style.left=Math.max(8,Math.min(x,innerWidth-r.width-8))+'px';box.style.top=Math.max(8,Math.min(y,innerHeight-r.height-8))+'px'
 }
 async function picture(url,act,name){
  const r=await fetch('/api/shell/picture',{method:'POST',headers:{'Content-Type':'application/json','X-Zimu':'1'},body:JSON.stringify({url,act,name})}).catch(()=>{throw Error('本机后台没有响应。')})
  const d=await r.json();if(d.error)throw Error(d.error);return act==='copy'||act==='save'?d.value:''
 }
 const files=(url,name)=>[['用预览打开','open'],['在访达中显示','reveal'],['复制图片','copy'],['存到下载文件夹','save']].map(([text,act])=>({text,run:()=>picture(url,act,name)}))
 const ours=src=>{try{const u=new URL(src,location.href);return u.origin===location.origin&&/^\/(asset\/media|color\/img|script\/board|job)\//.test(u.pathname)?u.href:''}catch{return ''}}
 // 图上常盖着按钮和标签，所以按位置找，但只在同一小块里找，不会点穿到弹窗后面
 function under(e){
  if(e.target.closest?.('img'))return e.target.closest('img')
  const row=e.target.closest?.('button[data-v],.job');if(row)return row.querySelector('img') // 整行都算
  const hit=m=>{const r=m.getBoundingClientRect();return r.width>12&&e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom&&m.checkVisibility?.({visibilityProperty:true})!==false}
  for(let n=e.target,i=0;n?.querySelectorAll&&n!==document.body&&i<4;n=n.parentElement,i++){const m=[...n.querySelectorAll('img')].filter(hit).pop();if(m)return m;if(n.matches('dialog,.modal,#overlay'))break}
  return null
 }
 let picked='' // 按下右键之前用户自己选的字；苹果电脑会在右键时自动选中那个词，不能算
 addEventListener('pointerdown',()=>{picked=String(getSelection()).trim()},true)
 document.addEventListener('contextmenu',e=>{
  if(e.target.closest?.('.zmenu'))return e.preventDefault()
  shut();if(e.target.closest?.('input,textarea,[contenteditable]:not([contenteditable=false])')||picked)return // 打字和选字的地方用系统自带的
  const img=under(e),url=img?ours(img.currentSrc||img.src):'',mine=window.menuRows?.(e,url)
  if(!url&&!mine)return
  e.preventDefault();e.stopPropagation();getSelection().removeAllRanges()
  const list=url&&!mine?.only?files(url,mine?.name):[]
  open(e.clientX,e.clientY,mine?.title,[...(mine?.top||[]),...list,'-',...(mine?.rows||[])])
 })
 for(const type of ['pointerdown','wheel'])addEventListener(type,e=>{if(box&&!box.contains(e.target))shut()},true)
 for(const type of ['blur','resize'])addEventListener(type,shut)
 addEventListener('keydown',e=>{
  if(!box)return
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();return shut()}
  if(!['ArrowDown','ArrowUp'].includes(e.key))return
  e.preventDefault();e.stopImmediatePropagation()
  const all=[...box.querySelectorAll('button')],i=all.indexOf(document.activeElement);all[(i+(e.key==='ArrowDown'?1:-1)+all.length)%all.length].focus()
 },true)
 window.rightMenu={open,shut,picture}
})()
