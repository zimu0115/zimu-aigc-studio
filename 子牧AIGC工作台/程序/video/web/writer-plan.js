'use strict';
// Keep script boundaries and asset decisions local until the author confirms a writing request.
window.WriterPlan=(()=>{
 const groups={person:'人物',scene:'场景',prop:'道具',audio:'音色',video:'视频',move:'运镜参考'};
 const kinds={image:'图片',video:'视频',audio:'音频'};
 const clean=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\s，。、《》【】()（）:：·_\-.'"“”]/gu,'');
 const strip=s=>s.trim().replace(/^#{1,6}\s*/,'').replace(/^[\[【*]+/,'');
 const heading=/^(?:第\s*[零〇一二三四五六七八九十百千万两\d]+\s*(?:段|场|篇|幕|节|章|集)|(?:段落|片段|场景|场次|段|场|scene|part|seq(?:uence)?)\s*[#：:.\-]?\s*[零一二三四五六七八九十百\d]+|(?:内景|外景|内\/外景|内外景|INT\.|EXT\.)[ .·，、:：\-\t]|(?:\d+[-－—]\d+)(?=\s|[.．：:、]))/i;
 const shot=/^(?:第\s*[\d０-９零〇一二三四五六七八九十百两]+\s*镜(?:头)?|(?:镜头?|分镜(?:头)?|shot)\s*[#：:.\-]?\s*(?:[\d０-９]+|[零〇一二三四五六七八九十百两]+(?=$|[\s、.．｜|：:，。】)\]）\-—])))/i;
 // 「03　网吧里松开的手」是场标题。00:15、1.5秒等时间标注不作标题。
 const numberedScene=line=>/^(?:[0-9０-９]{2,3}[^\S\r\n]+|[0-9０-９]{1,3}[.．、：:｜|·](?![0-9０-９])[^\S\r\n]*)\S/.test(strip(line).trimStart());
 // 旧版自动分段把场标题挂在上一段末尾。只移动有明确下一场开头的孤立标题。
 function repairTitles(rows,locked=()=>false){
   let changed=false;
   for(let i=1;i<rows.length;i++){
     const left=rows[i-1],right=rows[i];
     if(!['ai','local'].includes(left.intake)||right.intake!==left.intake||locked(left)||locked(right))continue;
     const end=left.text.trimEnd(),at=end.lastIndexOf('\n')+1;
     if(!at||!numberedScene(end.slice(at))||!end.slice(0,at).trim())continue;
     const next=strip(right.text.trimStart().split('\n',1)[0]);
     if(!heading.test(next)&&!shot.test(next))continue;
     const title=left.text.slice(at);
     left.text=left.text.slice(0,at);
     right.text=title+(title.includes('\n')?'':'\n\n')+right.text;
     changed=true;
   }
   return changed;
 }
 function normalize(text,filename=''){
   text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
   if(/\.json$/i.test(filename)||/^\s*[{[]/.test(text)){
     let obj;
     try{obj=JSON.parse(text);}catch{if(/\.json$/i.test(filename))throw Error('JSON格式不完整，请改用纯文本剧本。');}
     if(obj){
       const parts=Array.isArray(obj)?obj:obj.segments||obj.scenes||obj.shots||obj.段落||obj.分镜;
       if(Array.isArray(parts)&&parts.length){
         text=parts.map((p,i)=>{
           if(typeof p==='string')return '第'+(i+1)+'段\n'+p;
           const body=Object.entries(p).filter(([k,v])=>!['id','n','title','name','标题'].includes(k)&&v!=null&&v!=='')
             .map(([k,v])=>['text','script','body','content','原文'].includes(k)&&typeof v==='string'?v:k+'：'+(typeof v==='object'?JSON.stringify(v):v)).join('\n');
           return (obj.shots||obj.分镜?'镜'+(p.n??p.id??i+1):'第'+(i+1)+'段')+' '+(p.title||p.name||p.标题||'')+'\n'+body;
         }).join('\n\n');
       }else text=obj.sourceText||obj.script||obj.text||text;
     }
   }
   if(typeof text!=='string'||!text.trim())throw Error('请先放入剧本文字。');
   if(text.length>300000)throw Error('剧本超过30万字，请按集导入。');
   return text.trim();
 }
 // 只有标题、没有内容的段，并到下一段里。
 function partition(text){
   const out=cut(text),parts=[];let title='';
   for(const p of out.parts){
     if(/^#{1,6}[^\n]*$/.test(p.trim())||(!p.trim().includes('\n')&&numberedScene(p))){title+=p.trim()+'\n\n';continue;}
     parts.push(title+p);title='';
   }
   if(title)parts.push(title.trim());
   return {intro:out.intro,parts};
 }
 // 一段里有几个镜头，就拆成几段；场名跟着每一段走，出片时知道在哪场戏。
 function byShot(text){
   const list=units(text);
   return list.filter(u=>shot.test(strip(u.text))).length>=2?list.map(u=>compose([u])):[text];
 }
 // 手动切分用的最小单位：有镜头就是一个镜头，没有就是一个自然段（再不行按句子）。head 是它所在那场的场名和场地。
 function units(text){
   const hash=/^\s*#{1,6}\s*(?:镜|分镜|shot)/im.test(text),lines=text.split('\n'),out=[];let head=[],cur=null;
   const isShot=l=>shot.test(strip(l))&&(!hash||/^\s*#/.test(l)),isScene=l=>numberedScene(l)||/^\s*#{1,2}\s/.test(l)||heading.test(strip(l))&&(!hash||/^\s*#/.test(l));
   if(lines.some(isShot)){
     for(const l of lines){
       if(isShot(l))out.push(cur={head:head.join('\n').trim(),lines:[l]});
       else if(cur&&isScene(l)){head=[l];cur=null;}
       else (cur?cur.lines:head).push(l);
     }
     if(!cur&&head.join('').trim())out.push({head:'',lines:head});
     return out.map(u=>({head:u.head,text:u.lines.join('\n').trim()}));
   }
   // 没有镜号时，紧接正文的场标题也要从下一段开始。
   let blocks=lines.map((l,i)=>i&&numberedScene(l)?'\n'+l:l).join('\n').split(/\n\s*\n+/);if(blocks.filter(b=>b.trim()).length<2)blocks=lines;
   if(blocks.filter(b=>b.trim()).length<2)blocks=text.match(/[^。！？!?]+[。！？!?]*[」”"]?/g)||[text];
   let pendingTitle=false;
   for(const b of blocks.map(b=>b.trim()).filter(Boolean)){
     if(!b.includes('\n')&&(/^#{1,6}/.test(b)||numberedScene(b))){
       head=pendingTitle?[...head,b]:[b];pendingTitle=true;
     }else{
       if(numberedScene(b))head=[];
       out.push({head:head.join('\n'),text:b});pendingTitle=false;
     }
   }
   if(pendingTitle)out.push({head:'',text:head.join('\n')});
   return out.length?out:[{head:'',text:text.trim()}];
 }
 // 几个单位合成一段：场名只在换场时写一次
 function compose(list){
   const out=[];let last='';for(const u of list){if(u.head&&u.head!==last)out.push(u.head);last=u.head||last;out.push(u.text);}
   return out.join('\n\n');
 }
 function cut(text){
   // Group headings from the asset workbench outrank their individual shot headings.
   const titles=[...text.matchAll(/^##[ \t　]+(.+)$/gm)];
   if(titles.length>=2&&titles.every(m=>/^(?:\d{1,3}[\s、·.．]|第.+?[篇段场幕节章节]|场景|段落|片段)/.test(m[1].trim())||/^###\s*镜/m.test(text))){
     return {intro:text.slice(0,titles[0].index).trim(),parts:titles.map((m,i)=>text.slice(m.index,titles[i+1]?.index).trim())};
   }
   // 只有一场戏：场名前面的人物、场景介绍是前言，不算进第一段
   if(titles.length===1&&titles[0].index&&/^###\s*镜/m.test(text.slice(titles[0].index)))return {intro:text.slice(0,titles[0].index).trim(),parts:split(text.slice(titles[0].index))};
   return {intro:'',parts:split(text)};
 }
 function split(text){
   const lines=text.split('\n');
   // Prefer explicit dramatic units. A scene containing several shots stays together.
   const indices=re=>lines.map((s,i)=>re.test(strip(s))?i:-1).filter(i=>i>=0);
   const breaks=indices(/^(?:第\s*[零〇一二三四五六七八九十百千万两\d]+\s*(?:段|篇)|(?:段落|片段|part|段)\s*[#：:.\-]?\s*[零一二三四五六七八九十百\d]+)/i);
   const numbered=lines.map((l,i)=>numberedScene(l)?i:-1).filter(i=>i>=0);
   let starts=breaks.length>1?breaks:numbered.length>1?numbered:indices(heading);
   if(starts.length<2){
     for(const list of [indices(shot),indices(/^(?:\d{1,3}[、.．:：)）]\s*[^0-9]|\d{2,3}\s+\S)/),lines.map((s,i)=>/^#{1,5}\s+\S/.test(s)?i:-1).filter(i=>i>=0)]){
       if(list.length>=2){starts=list;break;}
     }
   }
   if(starts.length){
     starts[0]=0;
     return starts.map((start,i)=>lines.slice(start,starts[i+1]).join('\n').trim()).filter(Boolean);
   }
   return text.split(/\n\s*\n+|(?=^[-—=]{3,}\s*$)/m).map(s=>s.trim()).filter(Boolean);
 }
 function group(a){
   if(a.relay?.origin?.move)return 'move';
   if(a.mediaType==='audio'||a.mediaType==='video')return a.mediaType;
   const type=['person','scene','prop'][a.relay?.origin?.type];
   if(type)return type;
   const label=[a.category,a.name,a.filename,a.relative?.split('/').slice(-2,-1)].join(' ');
   if(/(?:道具|物件|产品|物品|\bP\d+)/i.test(label))return 'prop';
   if(/(?:场景|布景|环境图|背景图|空镜|内景|外景|\b(?:BG|S|SC)\d+)/i.test(label))return 'scene';
   if(/人物|角色|定妆|肖像|头肩|三视|四宫|服装|\b(?:C|CH)\d+/i.test(label))return 'person';
   if(/室|街|楼|庭|屋|村|厅|房|巷|站台|车站|教室|校园|公司|酒店|海边|公园|森林|院子/.test(label))return 'scene';
   return 'prop';
 }
 function ref(a,g=group(a)){
   return {id:a.id,kind:a.mediaType,name:a.name,group:g,modified:a.modified,size:a.size,asset:a.relay?.origin?.assetId,look:a.relay?.origin?.look};
 }
 function aliases(a){
   const keys=new Set();
   for(const name of [a.relay?.origin?.name,a.relay?.name,a.name,a.filename].filter(Boolean)){
     const file=name.replace(/\.[a-z0-9]{2,5}$/i,'').replace(/\s*(?:[vV]\d+|版本\d+|定稿|成品|调色版|副本)$/,'');
     const prefix=file.match(/^([a-z]{1,3}\d{1,4})(?=\W|_|$)/i);
     if(prefix)keys.add(clean(prefix[1]));
     const stem=file.replace(/^(?:[a-z]{1,3}\d{1,4}|人物|角色|场景|道具|音频|音色)[\s_\-：:·]*/i,'');
     for(let word of [stem,...stem.split(/[·＿_()（）\s\-\/]+/)]){
       word=clean(word.replace(/(?:的声音|声音|配音|正面头肩照|头肩照|人物四宫格|四宫格|三视图|参考图|场景图|特写|定稿|调色版|挂)$/,''));
       if(word.length>=2&&!/^(?:原图|人物|道具|场景|参考|角色|素材|图片|音频|视频|全景|正面|侧面|背面|背景|调色|未命名|参考调色|v?\d+)$/i.test(word)&&!/[a-f0-9]{30}/.test(word))keys.add(word);
     }
   }
   return [...keys];
 }
 function index(bank){
   return bank.filter(a=>!a.isReferenceCopy&&(a.mediaType!=='video'||a.relay?.origin?.move)&&(!a.jobId||a.approved||a.relay)).map(a=>{
     const origin=a.relay?.origin,keys=origin?.move?[]:aliases(a);
     return {a,keys,links:(origin?.links||[]).map(n=>String(n).replace(/^镜头?\s*/,'').replace(/^0+(?=\d)/,'')),
       identity:origin?.assetId?[origin.source,origin.assetId].join(':'):a.mediaType+':'+(keys.find(k=>/^[a-z]+\d+$/.test(k))||a.id)};
   });
 }
 function match(text,records,source){
   const key=clean(text),headings=text.split('\n').map(strip).filter(line=>shot.test(line));
   const shotText=headings.length?headings.map(line=>line.match(shot)[0]).join('\n'):text;
   const shots=new Set([...shotText.matchAll(/(?:镜头?|shot|分镜头?)\s*[#：:.\-]?\s*0*(\d+)(?!\d)/gi)].map(m=>m[1]));
   const exact=new Set([...(headings.length?headings.map(l=>l.slice(0,30)).join('\n'):text).matchAll(/(?:镜头?|shot|分镜头?)\s*[#：:.\-]?\s*0*(\d+[a-z]?)/gi)].map(m=>m[1].toUpperCase())); // 运镜参考只认自己那一镜，镜3 和镜3A 不混
   const byIdentity=new Map();
   for(const {a,keys,links,identity} of records){
     const origin=a.relay?.origin;
     if(source&&origin?.source&&origin.source!==source)continue;
     const tied=links.some(n=>origin?.move?exact.has(n.toUpperCase()):shots.has(n));
     if(origin?.extra&&!tied)continue; // 换了衣服、换了状态的造型：指定了镜头才自动用上，平时只用平常那张
     const label=keys.find(k=>/^[a-z]+\d+$/.test(k)?new RegExp('(?:^|[^a-z0-9])'+k+'(?![0-9])','i').test(text):key.includes(k));
     if(!tied&&!label)continue;
     const score=(tied?10:0)+(label?4:0)+(a.relay?2:0)+(a.approved?1:0);
     const prev=byIdentity.get(identity);
     if(prev&&(prev.score>score||prev.score===score&&(prev.a.relay?.sent||prev.a.modified)>=(a.relay?.sent||a.modified)))continue;
     byIdentity.set(identity,{a,score,tied,why:tied?'关联镜号':'剧本提到「'+label+'」'});
   }
   // 同一家店的雨夜和清晨、同一个人的不同年纪：这一段的镜号关联了哪个，就只用哪个。
   const root=a=>{const o=a.relay?.origin;return o?o.type+':'+clean(String(o.base||o.name).replace(/[（(].*?[)）]/g,'')):'';};
   const chosen=new Set([...byIdentity.values()].filter(v=>v.tied&&root(v.a)).map(v=>root(v.a)));
   for(const [id,v] of byIdentity)if(!v.tied&&chosen.has(root(v.a)))byIdentity.delete(id);
   // 场景已经关联了镜头，就以镜头为准：剧本里顺口提到「小面馆门头」，不等于这段要用店里那张。没有台词的人，也不带他的声音。
   const kind=v=>v.a.relay?.origin?.type,place=[...byIdentity.values()].some(v=>v.tied&&kind(v)===1);
   for(const [id,v] of byIdentity){
     if(v.tied||!v.a.relay?.origin?.links?.length)continue;
     const who=String(v.a.relay.origin.name).replace(/[（(].*$/,'').trim();
     if(kind(v)===1&&place||kind(v)===3&&!new RegExp(who.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?:[（(][^）)]*[）)])?\\s*[：:]').test(text))byIdentity.delete(id);
   }
   // 这段没点名场景，而全片只有一个场景定稿时，默认就用它。
   const scenes=records.filter(r=>r.a.relay?.origin?.type===1&&(!source||r.a.relay.origin.source===source));
   if(new Set(scenes.map(r=>String(r.a.relay.origin.assetId).split('~')[0])).size===1)for(const r of scenes)if(!byIdentity.has(r.identity))byIdentity.set(r.identity,{a:r.a,score:0,why:'全片唯一的场景'}); // 同一个场景定稿了几张，就都带上
   return [...byIdentity.values()].sort((l,r)=>r.score-l.score).map(({a,why})=>({...ref(a),why}));
 }
 function label(slots){
   const n={image:0,video:0,audio:0};
   for(const t of slots)t.label=kinds[t.kind]+(++n[t.kind]);
 }
 function removeSlot(s,index){
   label(s.slots);
   const old=s.slots.splice(index,1)[0];
   if(!old)return;
   const num=Number(old.label.slice(2));
   s.prompt=s.prompt.replace(/(图片|视频|音频)\s*(\d+)/g,(m,type,n)=>{
     if(type!==kinds[old.kind])return m;
     return +n===num?'{{待替换'+m+'}}':+n>num?type+(+n-1):m;
   });
   label(s.slots);
 }
 return {partition,byShot,units,compose,repairTitles,normalize,index,match,ref,group,groups,kinds,label,removeSlot};
})();