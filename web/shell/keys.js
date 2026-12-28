'use strict'
// 焦点框只给键盘用：弹窗打开时系统会自动选中第一个按钮，用鼠标的人不该看到它带着框。按 Tab 或方向键后才显示。所有页面共用。
;(()=>{
 const root=document.documentElement,css=document.createElement('style'),typing=t=>t?.closest?.('input,textarea,select,[contenteditable]')
 css.textContent=':root:not(.keys) :is(button,a,summary,dialog,[tabindex],[popover]):focus-visible{outline-color:transparent!important}'
 document.head.append(css)
 addEventListener('keydown',e=>{if(e.key==='Tab'||/^(Arrow|Home|End)/.test(e.key)&&!typing(e.target))root.classList.add('keys')},true)
 addEventListener('pointerdown',()=>root.classList.remove('keys'),true)
})()

// ---- 选画幅：小矩形 + 比例 + 两个字的用途。常用的四种直接摆出来，其余收在「更多」里 ----
const FRAME_NOTES={'16:9':'横屏','9:16':'竖屏','4:3':'文艺','1:1':'方形','21:9':'电影','3:4':'肖像','3:2':'摄影','2:3':'海报','adaptive':'跟随'}
const FRAME_MAIN=['16:9','9:16','4:3','1:1']
const frameKey=v=>String(v).replace(/[∶：]/,':')
function frameShapes(all,now,attr,usual='',open=false){
 const front=v=>open||FRAME_MAIN.includes(frameKey(v))||v===now||v===usual,rank=v=>{const i=FRAME_MAIN.indexOf(frameKey(v));return i<0?(v===usual?-1:9):i}
 const list=[...all].sort((x,y)=>rank(x)-rank(y)),rest=list.filter(v=>!front(v))
 const one=v=>{const k=frameKey(v),[w,h]=k.split(':').map(Number),m=16/Math.max(w,h);return `<button type="button" role="radio" ${attr(v)} aria-checked="${v===now}" class="${front(v)?'':'rare'}"><i>${w&&h?`<u style="width:${Math.round(w*m)}px;height:${Math.round(h*m)}px"></u>`:'<u class="auto"></u>'}</i><b>${w&&h?k:'自动'}</b><small>${v===usual&&!FRAME_MAIN.includes(k)?'默认':FRAME_NOTES[k]||''}</small></button>`}
 return `<div class="zShapes" role="radiogroup" aria-label="画幅">${[...list.filter(front),...rest].map(one).join('')}${rest.length?`<button type="button" class="moreShapes" data-more-shapes title="${rest.map(frameKey).join('、')}"><i>···</i><b>更多</b><small>不常用</small></button>`:''}</div>`
}
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-more-shapes]');if(b){e.stopPropagation();b.parentNode.classList.add('all')}},true)

// ---- 下拉框：点开的列表和左下角的面板一个样，不用系统自带的蓝色菜单。原来的下拉框还在，值和事件都照旧 ----
;(()=>{
 let box=null,from=null,marks=''
 const mark=s=>s.id?'#'+CSS.escape(s.id):s.dataset.set?`[data-set="${s.dataset.set}"]`:'',TICK='<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>'
 const title=s=>s.getAttribute('aria-label')||[...s.labels||[]].map(l=>[...l.childNodes].filter(n=>n!==s&&!n.contains(s)).map(n=>n.textContent).join('').trim())[0]||''
 function shut(back){if(!box)return;const s=from;box.remove();box=from=null;if(back&&s.isConnected)s.focus({preventScroll:true})}
 function choose(i){
  const s=from.isConnected?from:marks&&document.querySelector('select'+marks);shut(true)
  if(!s||s.selectedIndex===i)return
  s.selectedIndex=i;s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}))
 }
 function open(s){
  if(box&&from===s)return shut(true)
  shut();if(s.disabled||!s.options.length)return
  from=s;marks=mark(s);box=document.createElement('div');box.className='zPick';box.popover='manual'
  const name=title(s),list=document.createElement('div');list.className='zList';list.setAttribute('role','radiogroup');list.setAttribute('aria-label',name||'选择')
  if(name){const h=document.createElement('h2');h.className='zHead';h.textContent=name;box.append(h)}
  let group=null
  for(const o of s.options){
   const g=o.parentElement.matches('optgroup')?o.parentElement:null
   if(g&&g!==group){const l=document.createElement('span');l.className='zLabel';l.textContent=g.label;list.append(l)}group=g
   const b=document.createElement('button'),t=document.createElement('span');b.type='button';b.setAttribute('role','radio');b.setAttribute('aria-checked',o.selected);b.disabled=o.disabled;t.textContent=o.label;b.append(t);b.insertAdjacentHTML('beforeend',TICK)
   b.onclick=e=>{e.stopPropagation();choose(o.index)};list.append(b)
  }
  box.append(list);(s.closest('dialog[open]')||document.body).append(box);box.showPopover()
  const a=s.getBoundingClientRect(),low=innerHeight-a.bottom-14,high=a.top-14
  box.style.minWidth=Math.max(200,Math.min(a.width,320))+'px'
  const up=box.offsetHeight>low&&high>low;box.style.maxHeight=Math.min(460,up?high:low)+'px'
  box.style.left=Math.max(8,Math.min(a.width>200?a.left:a.right-box.offsetWidth,innerWidth-box.offsetWidth-8))+'px'
  box.style.top=(up?a.top-box.offsetHeight-6:a.bottom+6)+'px'
  const now=box.querySelector('[aria-checked=true]')||box.querySelector('button');now?.focus({preventScroll:true});now?.scrollIntoView({block:'nearest'})
 }
 const hit=e=>e.target.closest?.('select:not([multiple],[size])')
 addEventListener('mousedown',e=>{const s=hit(e);if(!s||e.button)return;e.preventDefault();open(s)},true)
 addEventListener('pointerdown',e=>{if(box&&!box.contains(e.target)&&hit(e)!==from)shut()},true)
 addEventListener('wheel',e=>{if(box&&!box.contains(e.target))shut()},{capture:true,passive:true})
 for(const t of ['blur','resize'])addEventListener(t,e=>{if(e.target===window)shut()})
 addEventListener('keydown',e=>{
  const s=hit(e);if(!box){if(s&&!e.metaKey&&!e.ctrlKey&&['Enter',' ','ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();e.stopImmediatePropagation();open(s)}return}
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();return shut(true)}
  if(e.key==='Tab')return shut(true)
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
  e.preventDefault();e.stopImmediatePropagation()
  const all=[...box.querySelectorAll('button:not(:disabled)')],i=all.indexOf(document.activeElement)
  all[e.key==='Home'?0:e.key==='End'?all.length-1:(i+(e.key==='ArrowDown'?1:-1)+all.length)%all.length]?.focus()
 },true)
})()
