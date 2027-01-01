// 在页面里量：选中圈、焦点圈会不会被滚动区或圆角容器切掉。返回被切的地方，空数组就是没问题。
function 查边框(win){
 const doc=win.document,out=new Map(),rules=[],inner=[];let seen=0
 const walk=list=>{for(const r of list){if(r.cssRules&&!r.selectorText){if(!r.media||win.matchMedia(r.media.mediaText).matches)walk(r.cssRules);continue}
  if(!r.selectorText)continue;const st=r.style;let w=0
  const sh=st.boxShadow||'';for(const m of sh.replace(/\([^()]*(\([^()]*\)[^()]*)*\)/g,'C').split(','))if(!/inset/.test(m)){const n=m.match(/0(?:px)? 0(?:px)? 0(?:px)? ([\d.]+)px/);if(n)w=Math.max(w,+n[1])}
  const line=st.cssText.match(/outline:[^;]*?([\d.]+)px/),ow=line?+line[1]:0,oo=parseFloat(st.outlineOffset)||0;if(ow)w=Math.max(w,ow+oo)   // 颜色写成变量时，浏览器不会把 outline 拆开，只能看原文
  if(/:focus/.test(r.selectorText)&&oo<0&&(!ow||ow+oo<=0))inner.push(r.selectorText.replace(/:focus-visible/g,''))                     // 圈画在里面的，不会被切
  if(w>=1)for(const s of r.selectorText.split(/,(?![^(]*\))/)){const state=/:focus|:hover|\.(on|active|selected|marked|drag|editing|over)\b|\[aria-(pressed|selected|current)|\.isShort/.test(s);if(!state)continue
   const base=s.replace(/::[\w-]+/g,'').replace(/:(focus-visible|focus-within|focus|hover)/g,'').replace(/\.(on|active|selected|marked|drag|editing|over|isShort)\b/g,'').replace(/\[aria-(pressed|selected|current)[^\]]*\]/g,'').trim()||'*'
   if(/::-webkit/.test(s))continue
   rules.push([base==='*'?'button,input,textarea,select,summary,a[href],[tabindex]:not([tabindex="-1"])':base.replace(/([>\s])$/,'$1*').replace(/^\s*$/,'*'),w,s.trim()])}}}
 for(const sheet of doc.styleSheets)try{walk(sheet.cssRules)}catch(e){}
 for(const [sel,w,src] of rules){let els=[];try{els=doc.querySelectorAll(sel)}catch(e){continue}
  for(const el of els){if(/:focus/.test(src)&&inner.some(k=>el.matches(k)))continue;if(/:focus/.test(src)&&!el.matches('button,input,textarea,select,summary,a[href],[tabindex]')&&!/within/.test(src))continue
   if(el.checkVisibility&&!el.checkVisibility({opacityProperty:false,visibilityProperty:true}))continue
   const b=el.getBoundingClientRect();if(b.width<4||b.height<4||el.matches('[type=file],[type=range]'))continue
   seen++
   for(let p=el.parentElement;p&&p!==doc.documentElement;p=p.parentElement){const c=win.getComputedStyle(p)
    if(c.position==='fixed'&&c.overflow==='visible')break
    const cx=c.overflowX!=='visible',cy=c.overflowY!=='visible';if(!cx&&!cy)continue
    const q=p.getBoundingClientRect(),z=q.width/(p.offsetWidth||q.width)||1,l=q.left+p.clientLeft*z,t=q.top+p.clientTop*z
    const L=(b.left-l)/z+p.scrollLeft,T=(b.top-t)/z+p.scrollTop,R=p.scrollWidth-L-b.width/z,B=p.scrollHeight-T-b.height/z,bad=[]
    if(cx){if(L<w-.3&&L>-w)bad.push('左'+(w-L).toFixed(1));if(R<w-.3&&R>-w)bad.push('右'+(w-R).toFixed(1))}
    if(cy){if(T<w-.3&&T>-w)bad.push('上'+(w-T).toFixed(1));if(B<w-.3&&B>-w)bad.push('下'+(w-B).toFixed(1))}
    if(bad.length){const name=e=>e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(typeof e.className==='string'&&e.className?'.'+e.className.trim().split(/\s+/).slice(0,2).join('.'):'')
     const k=src.slice(0,46)+' ⟶ '+name(el)+(el.dataset.a?'['+el.dataset.a.split(':')[0]+']':'')+' 在 '+name(p);if(!out.has(k))out.set(k,bad.join(' '))}
    if(c.position==='fixed'||p.scrollHeight>p.clientHeight+2&&cy||p.scrollWidth>p.clientWidth+2&&cx)break}}}   // 能滚动的，再往外量就没有意义了
 查边框.看过=seen
 return [...out].map(([k,v])=>k+' ：'+v)
}
