'use strict'
// Small symbols use the control's foreground colour, including disabled and selected states.
const ico = (() => {
 const path = d => `<path d="${d}"/>`
 const shade = (d,opacity=.15) => `<path d="${d}" fill="currentColor" fill-opacity="${opacity}" stroke="none"/>`
 const tile = (x,y,w,h,r=2,alpha=.13) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="currentColor" fill-opacity="${alpha}"/>`
 const dot = (x,y,r) => `<circle cx="${x}" cy="${y}" r="${r}" stroke="none" fill="currentColor"/>`
 const padlock = tile(4.5,10,15,11,2.8)+path('M12 14.3v2.6')
 const glyphs={
  layers:shade('M2 8 12 3 22 8 12 13Z',.23)+path('m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5'),
  person:'<circle cx="12" cy="7.1" r="4.05" fill="currentColor" fill-opacity=".19"/>'+shade('M3.7 20q.5-6.5 8.3-6.5t8.3 6.5z',.25)+path('M5.5 21c-1.2 0-1.8-.6-1.6-1.7.6-3.7 3.7-5.7 8.1-5.7s7.5 2 8.1 5.7c.2 1.1-.4 1.7-1.6 1.7Z'),
  scene:tile(2.4,4,19.2,16,3.1,.05)+dot(15.8,8.7,1.7)+shade('M3 16 8 10.8l5 5 3-2.5L21 18l-1 2H5Z',.23)+path('m3 16 4-4.4q1-1.1 2.1 0l6.5 7m-2.6-3 2.1-2.1q1-1 2.1 0l4 4'),
  box:shade('M3.1 7 12 2.4 21 7l-9 4.8z')+shade('M12 11.8 21 7v10l-9 4.8Z',.28)+path('M3 7 12 2.3 21 7v10l-9 4.7L3 17ZM3 7l9 4.8L21 7m-9 4.8v9.6M7.6 4.6l8.9 4.8'),
  voice:[5,12,19,10,16,6].map((h,i)=>`<path stroke-width="2.15" opacity="${(i===0||i===5) ? .65 : 1}" d="M${2.5+i*3.8} ${12-h/2}v${h}"/>`).join(''),
  grid:[3,14].map(y=>[3,14].map(x=>tile(x,y,7,7,1.9,x===y ? .22 : .05)).join('')).join(''),
  view:path('M3 9V6q0-3 3-3h3m6 0h3q3 0 3 3v3m0 6v3q0 3-3 3h-3m-6 0H6q-3 0-3-3v-3')+'<circle cx="12" cy="12" r="4.2" fill="currentColor" fill-opacity=".18"/>',
  expand:path('M3.5 10V3.5H10m-6.5 0L10 10m4-6.5h6.5V10m0-6.5L14 10M3.5 14v6.5H10m-6.5 0L10 14m10.5 0v6.5H14m6.5 0L14 14'),
  tasks:path('M10.5 6H21m-10.5 6H21m-10.5 6H21M2.5 5.8l1.7 1.7L7.5 4M2.5 12l1.7 1.7 3.3-3.5')+dot(5,18.2,1.55),
  doc:shade('M13.5 2.3v6h6z',.3)+path('M7.5 2.3H14l5.5 5.6v11q0 2.8-2.8 2.8H7.5q-3 0-3-3V5.3q0-3 3-3ZM13.5 2.5V7q0 1.4 1.4 1.4h4.4M8.5 12H16m-7.5 4H14'),
  gear:'<path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37 1 .608 2.296.07 2.572-1.065Z"/><circle cx="12" cy="12" r="3"/>',
  lock:padlock+path('M7.5 10V7a4.5 4.5 0 1 1 9 0v3'),unlock:padlock+path('M7.5 10V7a4.5 4.5 0 0 1 8.9-1'),
  pen:shade('M3 21 4 16 16 4l4 4L8 20Z')+path('m4 16 12-12a2.9 2.9 0 0 1 4 4L8 20l-5 1ZM14.2 5.8l4 4'),
  more:[5,12,19].map(x=>dot(x,12,1.7)).join(''),
  clip:path('m20.5 10.5-9.1 9.1a5.6 5.6 0 0 1-8-8l8.3-8.3a4 4 0 0 1 5.7 5.7L9 17.4a2.2 2.2 0 0 1-3.1-3.1l7.7-7.7'),
  sliders:[7.5,16.5,10].map((x,i)=>`<g transform="translate(0 ${5+i*7})"><path d="M3 0H${x-2.1}M${x+2.1} 0H21"/><circle cx="${x}" cy="0" r="2.1" fill="currentColor" fill-opacity=".18"/></g>`).join(''),
  quota:'<circle cx="12" cy="12" r="8.6" opacity=".3"/>'+path('M12 3.4a8.6 8.6 0 1 1-8.2 11.2').replace('/>',' stroke-width="2.3"/>'),
  spark:'<path fill="currentColor" fill-opacity=".14" d="M10 3q1 8 8.8 9Q11 13 10 21q-1-8-8.4-9Q9 11 10 3Z"/>'+path('M18.7 2v5.6M16 4.8h5.4m-2.7 11.7v4M16.7 18.5h4'),
  folder:shade('M3 9h18v10H3z')+path('M5.4 4H10l2.5 2.6h6.1q3 0 3 3v7.6q0 3-3 3H5.4q-3 0-3-3V7q0-3 3-3ZM2.4 10h19.2'),
  copy:tile(8,8,13,13,2.8)+path('M4.6 16Q2.7 15.8 2.7 13.3V5.5q0-2.8 2.8-2.8h7.8q2.5 0 2.7 2'),
  compare:tile(2.5,4,7.5,16,2,.25)+tile(14,4,7.5,16,2,.04),
  link:path('M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2M10 14a5 5 0 0 0 7 0l3-3a5 5 0 1 0-7-7l-2 2'),
  import:path('M4 14v4q0 3 3 3h10q3 0 3-3v-4M12 2.8v12.5m-4.9-4.9L12 15.3l4.9-4.9'),
  search:'<circle cx="10.2" cy="10.2" r="7.1"/><path stroke-width="2.35" d="m15.7 15.7 5.2 5.2"/>',
  down:path('m6 9 6 6 6-6'),right:path('m9 6 6 6-6 6'),left:path('m15 6-6 6 6 6'),up:path('M12 20V4M5 11l7-7 7 7'),
  play:shade('M8 5.2 19 12 8 18.8Z',.25)+path('M8 5.2 19 12 8 18.8Z'),pause:path('M9 5.5v13M15 5.5v13'),
  // 预演和剧本页的动作：画成它会做的那件事
  picture:'<rect x="3.5" y="5" width="17" height="14" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 4.500-4 3.500 3 3.500-3.500 5 4.500"/>',
  sketch:path('M20.5 9V7.500q0-3-3-3h-12q-3 0-3 3v9q0 3 3 3H10')+shade('m13 21 .8-3.600 5.900-5.900a1.900 1.900 0 0 1 2.700 2.700l-5.900 5.900Z',.25)+path('m13 21 .8-3.600 5.900-5.900a1.900 1.900 0 0 1 2.700 2.700l-5.900 5.900Z'),
  board:tile(2.5,4.5,19,15,3,.04)+shade('M12 4.500h6.500q3 0 3 3V12H12Z',.28)+path('M12 4.500v15M2.500 12h19'),
  fan:path('M6.700 12h9.600M6.400 10.900 15.700 6.100M6.400 13.100l9.300 4.800')+'<circle cx="4.500" cy="12" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="18.600" cy="12" r="2"/><circle cx="18" cy="19" r="2"/>',
  redraw:path('M19.800 12.500a7.800 7.800 0 1 1-2.100-5.900L20 9M20 4v5h-5'),
  scissors:'<circle cx="6" cy="6.500" r="2.700"/><circle cx="6" cy="17.500" r="2.700"/>'+path('M8.300 8 20 17.500M8.300 16 20 6.500'),
  eye:path('M2.500 12C3 10.200 6.400 5.200 12 5.200s9 5 9.500 6.800c-.5 1.800-3.900 6.800-9.500 6.800S3 13.800 2.500 12Z')+'<circle cx="12" cy="12" r="2.900" fill="currentColor" fill-opacity=".2"/>',
  eyeOff:path('M10 5.400q1-.2 2-.2c5.600 0 9 5 9.500 6.800-.3.900-1.200 2.500-2.800 4M6.300 7.200C4.100 8.600 2.800 10.900 2.500 12c.5 1.800 3.900 6.800 9.500 6.800 1.700 0 3.200-.5 4.500-1.200M10 10a2.900 2.900 0 0 0 4 4M4 4l16 16'),
  undo:path('M8.500 4.500 4 9l4.500 4.500M4 9h10.500a5.500 5.500 0 0 1 0 11H9'),
  wide:tile(2.5,6.5,19,11,2.6),tall:tile(6.5,2.5,11,19,2.6),
  subs:tile(2.5,4.5,19,15,3,.04)+path('M7.500 15.500h9').replace('/>',' stroke-width="2.6"/>'),
  tag:tile(2.5,4.5,19,15,3,.04)+path('M6.500 8.700h5.500').replace('/>',' stroke-width="2.6"/>'),
  speak:shade('M4 9.500v5h3.500L12 18.500v-13L7.500 9.500Z',.22)+path('M4 9.500v5h3.500L12 18.500v-13L7.500 9.500ZM15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11'),
  film:tile(2.5,4.5,19,15,3,.04)+shade('M10 8.700 15.800 12 10 15.300Z',.9)+path('M10 8.700 15.800 12 10 15.300Z'),
  toBoard:path('M2.500 5.500h10M2.500 10h5.500M2.500 14.500h5.500')+tile(11.5,9.5,10,11,2.2,.2)+path('M11.500 15h10'),
  shotAdd:path('M21 10V7.500q0-3-3-3H5.500q-3 0-3 3v8q0 3 3 3H11M17.500 14v7M14 17.500h7'),
  sceneAdd:path('M20.500 11V9.500h-17V17q0 2.500 2.500 2.500h5M3.500 9.500l-.6-2.900q-.2-1 .8-1.200l14.500-2.700q1-.2 1.200.8l.5 2.600ZM8 4.600l2.400 3.600M13 3.700l2.400 3.600M17.500 14v7M14 17.500h7'),
  chat:shade('M12 4c5 0 9 3.200 9 7.300s-4 7.300-9 7.300q-1.500 0-2.900-.4L4.500 20.500l1-3.900Q3 14.500 3 11.300C3 7.200 7 4 12 4Z',.12)+path('M12 4c5 0 9 3.200 9 7.300s-4 7.300-9 7.300q-1.500 0-2.900-.4L4.500 20.500l1-3.900Q3 14.500 3 11.300C3 7.200 7 4 12 4Z'),
  stop:tile(6,6,12,12,2.6,.3),
  merge:path('M12 2.500v7M8.800 6.500 12 9.700l3.200-3.200M12 21.500v-7M8.800 17.500 12 14.300l3.200 3.200M3.500 12h17'),
  export:path('M4 14v4q0 3 3 3h10q3 0 3-3v-4M12 15.3V2.8m-4.9 4.9L12 2.8l4.9 4.9'),
  drop:shade('M6.5 13.5h11q0 6-5.500 6.300-5.500-.3-5.500-6.300Z',.2)+path('M12 3.500S6 9.800 6 14a6 6 0 0 0 12 0c0-4.200-6-10.500-6-10.500Z'),
  trash:shade('M6.500 7h11l-.8 13H7.300Z',.13)+path('M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5'),
  swap:path('M8 7 4 12l4 5M16 7l4 5-4 5'),
  text:path('M5 7V5h14v2M12 5v14M9 19h6'),palette:shade('M12 3a9 9 0 1 0 0 18c1.500 0 2.200-1 1.800-2.300-.5-1.500.4-2.700 2-2.700H18a3 3 0 0 0 3-3C21 7 17 3 12 3Z',.12)+path('M12 3a9 9 0 1 0 0 18c1.500 0 2.200-1 1.800-2.300-.5-1.500.4-2.700 2-2.700H18a3 3 0 0 0 3-3C21 7 17 3 12 3Z')+dot(7.4,11.6,1.25)+dot(10,7.5,1.25)+dot(14.6,7.5,1.25)+dot(17.3,11,1.25),
  derive:'<circle cx="5.5" cy="12" r="2.9" fill="currentColor" fill-opacity=".22"/><circle cx="18.5" cy="5.8" r="2.6"/><circle cx="18.5" cy="18.2" r="2.6"/>'+path('M8.4 12H10q2.500 0 2.500-2.500V8.300q0-2.500 2.500-2.500h.9M10 12q2.500 0 2.500 2.500v1.200q0 2.500 2.500 2.500h.9'),
  plus:path('M4.5 12h15M12 4.5v15'),minus:path('M4.5 12h15'),close:path('m6 6 12 12M18 6 6 18'),check:path('m4 12 5.2 5.2L20 6.4'),circle:'<circle cx="12" cy="12" r="9"/>',info:path('M12 10.800v7.400')+dot(12,6.300,1.500)
 }
 return n=>`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${glyphs[n]||glyphs.circle}</svg>`
})()

// 写在 data-ico 里的按钮自动带上图标；按钮上的字要变时用 iconText，图标不会丢
const iconText = (b,icon,text) => { const k=icon+'|'+text; if(b.dataset.now!==k){ b.dataset.now=k; b.innerHTML=ico(icon)+'<span></span>'; b.lastChild.textContent=text } }
for(const b of document.querySelectorAll('[data-ico]')) b.insertAdjacentHTML('afterbegin',ico(b.dataset.ico))

// 空状态图标：每张一个伙伴（冰块或木头），最多配一样东西，浅深各一张。
// 平时完全不动。鼠标靠近才朝它那边转身、探过去；碰到身上，顺着划过来的方向被推一下（划得越快推得越重），再弹回来；走开就归位。样式在 shell/same.css
const artIcon = (() => {
 const root=new URL('mates/',document.currentScript.src),drawn={script:1,board:1,person:1,scene:1,box:1,voice:1,tasks:1,add:1,tone:1,video:1,cut:1,search:1,library:1,sliders:1,wait:1}
 const calm=matchMedia('(prefers-reduced-motion:reduce)'),lives=new WeakMap(),REST={x:0,y:0,vx:0,vy:0,on:0}
 let mouse=null,raf=0,last=0
 // 该朝哪边、使多大劲：身体边上最足，越远越弱，正中间是正对着您
 function aim(m,s){
  const r=m.getBoundingClientRect();s.w=r.width;s.tx=s.ty=0;const was=s.on;s.on=0
  if(!mouse||!r.width||calm.matches)return
  const x=mouse.x-r.x-r.width/2,y=mouse.y-r.y-r.height*.55,d=Math.hypot(x,y)||1,body=r.width*.27,far=Math.max(130,r.width*.9),out=Math.max(0,1-(d-body)/far),pull=d<body?d/body:out*out*(3-2*out)
  s.tx=x/d*pull;s.ty=y/d*pull;s.on=+(d<body)
  if(s.on&&!was){const v=Math.hypot(mouse.dx,mouse.dy);if(v){const push=Math.min(1,v/14)*18/v;s.vx+=mouse.dx*push;s.vy+=mouse.dy*push}}
 }
 function step(now){
  const dt=Math.min(.032,(now-last)/1000||.016);last=now;let busy=false
  for(const m of document.querySelectorAll('.mate')){
   let s=lives.get(m);if(!s)lives.set(m,s={...REST});aim(m,s)
   for(const k of ['x','y']){s['v'+k]+=((s['t'+k]-s[k])*150-s['v'+k]*14)*dt;s[k]+=s['v'+k]*dt}
   const still=Math.abs(s.tx-s.x)+Math.abs(s.ty-s.y)<.002&&Math.abs(s.vx)+Math.abs(s.vy)<.02;if(still){s.x=s.tx;s.y=s.ty;s.vx=s.vy=0}else busy=true
   m.firstChild.style.transform=s.x||s.y?`perspective(${Math.round(s.w*3.2)}px) translate(${(s.x*5).toFixed(2)}%,${(s.y*6).toFixed(2)}%) rotateX(${(-s.y*22).toFixed(2)}deg) rotateY(${(s.x*22).toFixed(2)}deg) rotate(${(s.x*5).toFixed(2)}deg)`:''
  }
  raf=busy?requestAnimationFrame(step):0
 }
 const wake=()=>{if(!raf){last=0;raf=requestAnimationFrame(step)}}
 addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;mouse={x:e.clientX,y:e.clientY,dx:mouse?e.clientX-mouse.x:0,dy:mouse?e.clientY-mouse.y:0};wake()},{passive:true})
 for(const [who,what] of [[document.documentElement,'pointerleave'],[window,'blur']])who.addEventListener(what,()=>{mouse=null;wake()})
 return key=>{const k=key in drawn?key:'tasks',pic=(f,c)=>`<img class="${c}" alt="" draggable="false" decoding="sync" src="${root}${k}${f}.webp">`
  return `<span class="assetArt mate" aria-hidden="true"><span class="lean">${pic('','day')+pic('-d','dusk')}</span></span>`}
})()
// 全工作台的空状态只有这一种样子：质感图标、一句标题、一句说明、按钮。size：不写是整页，small 是弹窗和面板里，tiny 是侧栏和小格子。样式在 shell/same.css
const vacant=(art,title,text='',buttons='',size='')=>`<div class="empty vacant ${size}"><span class="vArt">${artIcon(art)}</span><b>${title}</b>${text?`<p>${text}</p>`:''}${buttons?`<div class="line">${buttons}</div>`:''}</div>`
for(const el of document.querySelectorAll('[data-art]')) el.innerHTML=artIcon(el.dataset.art)
