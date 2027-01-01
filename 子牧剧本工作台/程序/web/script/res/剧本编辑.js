const writingFields={camera:'机位与取景',action:'人物与动作',sound:'对白、声音与切点',suggestion:'修改建议'};
let writingEditor=null,writingTarget=null,loadingWriting=false;

function manuscriptFieldLine(label,text){
 const gap=/^ {0,3}>/.test(text)?'\n\n':'　';
 return '**'+label+'**'+gap+text;
}
function workingManuscript(boardsByShot = [],project = p){
 const times=labelTimeLine(project.shots),lines=['# '+project.title];
 if(project.shots.some(s=>s.suggestion))lines.push(reviewBrief);
 const intro=(project.intro||'').replace(/^# [^\n]+\n?/,'').trim();
 if(intro)lines.push(intro);
 project.groups.forEach((g,group)=>{
  lines.push('## '+fmt(group+1)+'　'+g.name);
  const place=sceneLine(g,group,project);if(place)lines.push(place);
  if(g.context)lines.push(g.context);
  project.shots.forEach((s,i)=>{
   if(s.group!==group)return;
   const sec=value(s,'sec');
   lines.push('### 镜'+s.id+'　'+times[i]+(sec==null?'':'（'+sec+'秒）')+'｜'+s.title);
   for(const [slot,image] of (boardsByShot[i] || []).entries()){
    lines.push('![分镜图'+(slot+1)+'](分镜图/'+image.name+')');
   }
   lines.push(manuscriptFieldLine('机位与取景',camera(s)),'镜头用途：'+roleOfLabel(s));
   if(s.cast!==undefined)lines.push('出场人物：'+(s.cast||'无')); // 只有动手改过才写进剧本
   const phases=phaseText(s);if(phases)lines.push(phases);
   for(const key of ['action','sound']){
    const text=written(s,key);
    if(text)lines.push(manuscriptFieldLine(writingFields[key],text));
   }
   if(s.note)lines.push('**拍摄补充**　'+s.note);
   if(s.hold)lines.push('导演标记：此处有意保持。');
   if(s.suggestion)lines.push(suggestionSection(s));
  });
  if(g.assets.trim())lines.push('**本段所需素材**\n\n'+g.assets.trim());
 });
 return lines.join('\n\n')+'\n';
}
function followWrittenCamera(s,previous,text){
 if(s.demoAnchor&&s.id==='46')return;
 const oldTracks=readProfile({title:'',action:'',camera:previous,body:''}).tracks;
 const tracks=readProfile({title:'',action:'',camera:text,body:''}).tracks;
 const index=writingTarget.index;
 for(const k of cameraAxes){
  if(tracks[k]){
   if(JSON.stringify(tracks[k])!==JSON.stringify(oldTracks[k]))setPath(s,k,tracks[k]);
   continue;
  }
  const terms=[...new Set(text.match(cameraWords[k])||[])];
  if(terms.length!==1)continue;
  const before=[...new Set(previous.match(cameraWords[k])||[])];
  if(oldTracks[k])setPath(s,k,null);
  if(!stagePath(s,k)&&(before.length!==1||before[0]!==terms[0]))setValue(index,k,terms[0]);
 }
}
function writeText(s,key,text){
 if(key==='suggestion'){
  const content=trimFieldPadding(text.split(/\r?\n/));
  if(content!==s.suggestion){s.suggestion=content;mark();status()}
  return;
 }
 if(key==='camera'){
  followWrittenCamera(s,writingTarget.lastText,text);
  writingTarget.lastText=text;
  s.proseCameraValues=cameraValues(s);
 }
 if(text===written(s,key))return;
 if(text===s[key]){
  if(key==='camera')delete s.proseCameraValues;
  if(s.prose){delete s.prose[key];if(!Object.keys(s.prose).length)delete s.prose}
 }else{(s.prose??={})[key]=text}
 mark();status();
}
function showWorkingCamera(index){
 const readout=fieldButtons.get(index+'/camera')?.parentElement?.querySelector('.writingReadout');
 if(!readout||readout.hidden)return;
 const shot=p.shots[index];
 readout.textContent=[camera(shot),phaseText(shot)].filter(Boolean).join('\n');
}

const fieldButtons=new Map(),shotHeadings=[],outlineShots=[];
const writingOrder=Object.keys(writingFields);
const previewHost=document.createElement('div');
let manuscriptPreview,writingMode='wysiwyg',lastEditorValue=null;
let writingScope=null,writerSelected=-1,writerFrame=0,toolsFrame=0,formatSelection=null,blockRequest=null;
let slashDismissed=false,writerComposing=false;

function writerVisible(){return writingScope!==null}
function safeManuscriptHTML(html){
 return DOMPurify.sanitize(html,{USE_PROFILES:{html:true},FORBID_TAGS:['style','form','iframe','object','audio','video','img','source']});
}
function makeWriterNode(tag,cls,text){
 const node=document.createElement(tag);
 if(cls)node.className=cls;
 if(text!=null)node.textContent=text;
 return node;
}
function fieldText(shot,key){
 return key==='camera'?camera(shot):written(shot,key);
}
// 标黄和下划线，Markdown 没有对应记号，存成 <mark> 和 <u>
const keepTag=tagName=>(node,{entering})=>({type:entering?'openTag':'closeTag',tagName});
// 「版**「同桌吃面」**」这种加粗贴着中文标点的写法，Markdown 认不出来，会露出星号。垫一个看不见的字，显示前再拿掉
const tightMarks=text=>text.replace(/(\*\*|~~)(?=\S)((?:(?!\1)[^\n])+?)(?<=\S)\1/g,'$1\u200b$2\u200b$1');
function createWritingEditor(el,text,mode,events={},more={}){
 const rich=mode==='wysiwyg',editor=new toastui.Editor({...more,el,height:'auto',minHeight:'26px',language:'zh-CN',
  initialValue:rich?tightMarks(text):text,initialEditType:mode,previewStyle:'tab',usageStatistics:false,autofocus:false,hideModeSwitch:true,
  customHTMLSanitizer:safeManuscriptHTML,customHTMLRenderer:{htmlInline:{mark:keepTag('mark'),u:keepTag('u')}},toolbarItems:[],events});
 if(rich){ // 垫的字用完就拿掉，不留在文稿里，也不算进撤销
  const {view}=editor.wwEditor,tr=view.state.tr,at=[];
  view.state.doc.descendants((node,pos)=>{if(node.isText)for(let i=node.text.length;i--;)if(node.text[i]==='\u200b')at.push(pos+i)});
  at.sort((a,b)=>b-a).forEach(i=>tr.delete(i,i+1));if(at.length)view.dispatch(tr.setMeta('addToHistory',false));
 }
 return editor;
}
function excerptCue(shot){
 return writingScope==='shot'&&scriptCue?.shot===shot?scriptCue:null;
}
function markCameraClauses(element,key,expected,exactOnly){
 const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
 const nodes=[];
 while(walker.nextNode())nodes.push(walker.currentNode);
 for(const node of nodes){
  const clauses=node.data.split(/([，。；！？\n]+)/);
  const matches=clauses.map(clause=>{
   const terms=clause.match(cameraWords[key]);
   if(expected!=null&&terms?.includes(expected))return true;
   return !exactOnly&&!terms&&camCues[key].test(clause);
  });
  if(matches.some(Boolean)){
   node.replaceWith(...clauses.map((clause,i)=>matches[i]
    ?makeWriterNode('mark','script-highlight',clause):document.createTextNode(clause)));
  }
 }
}
function refreshExcerptCue(index){
 const description=$('excerptCue');
 if(!description)return;
 const shot=p.shots[index],cue=excerptCue(shot);
 const cameraField=fieldButtons.get(index+'/camera');
 const path=cue&&stagePath(shot,cue.key);
 description.hidden=!cue||(!path&&!!cameraField?.querySelector('.script-highlight'));
 if(description.hidden)return;
 const label=dims[cue.key]?.name||'镜头用途';
 const text=cue.key==='role'?roleOfLabel(shot):valLabel(cue.key,value(shot,cue.key));
 description.replaceChildren();
 if(!path){
  description.append(makeWriterNode('mark','script-highlight',label+' '+text));
  return;
 }
 description.append(document.createTextNode('镜内'+label+' '));
 const stages=path.map((value,stage)=>({value,stage})).filter(({value,stage})=>value!=null||stage===cue.stage);
 if(!stages.length){
  description.append(makeWriterNode('mark','script-highlight','待标注'));
  return;
 }
 stages.forEach(({value,stage},i)=>{
  if(i)description.append(document.createTextNode(' → '));
  const stageText=stageNames[stage]+' '+valLabel(cue.key,value);
  description.append(cue.stage<0||cue.stage===stage
   ?makeWriterNode('mark','script-highlight',stageText):document.createTextNode(stageText));
 });
}
function refreshBlock(index,key){
 const el=fieldButtons.get(index+'/'+key);
 if(!el||el.hidden)return;
 const shot=p.shots[index],raw=fieldText(shot,key)||'';
 const cue=key==='camera'?excerptCue(shot):null;
 const path=cue&&stagePath(shot,cue.key);
 const expected=cue&&(path?path[cue.stage]:value(shot,cue.key));
 const unambiguousStage=path&&expected!=null&&path.filter(v=>v===expected).length===1;
 const axis=cue&&cameraAxes.includes(cue.key)&&(!path||unambiguousStage)?cue.key:null;
 const exactOnly=Boolean(path)||(axis&&expected==null&&Object.hasOwn(shot.edits,axis));
 const highlight=axis?axis+'/'+expected+'/'+exactOnly:'';
 if(el._source===raw&&el._mode===writingMode&&el._highlight===highlight)return;
 el._source=raw;el._mode=writingMode;el._highlight=highlight;
 if(!raw){el.replaceChildren();return}
 if(writingMode==='markdown'||!window.toastui?.Editor||!window.DOMPurify){
  el.replaceChildren(...raw.split(/\r?\n/).map(line=>{
   const p=makeWriterNode('p','',line);if(!line)p.append(document.createElement('br'));return p;
  }));
 }else if(!/[\n\r*_#>|\x60~\[\]<&\\]|^\s|^(?:[-+]|\d+[.)])\s/.test(raw)){
  el.replaceChildren(makeWriterNode('p','',raw));
 }else{
  // Match the editor's paragraph and break rules in the reading view.
  manuscriptPreview??=createWritingEditor(previewHost,'','wysiwyg');
  manuscriptPreview.setMarkdown(tightMarks(raw),false);
  el.innerHTML=safeManuscriptHTML(manuscriptPreview.getHTML()).replaceAll('\u200b','');
 }
 if(axis)markCameraClauses(el,axis,expected,exactOnly);
}
function receiveWriting(){
 if(writingTarget?.free)return writingTarget.free.receive();
 if(loadingWriting||!writingTarget)return;
 const {shot,key}=writingTarget;
 const text=writingEditor?writingEditor.getMarkdown():$('writingFallback').value;
 if(text===lastEditorValue)return;
 lastEditorValue=text;
 writingTarget.edited=true;
 writeText(shot,key,text);
 if(key==='camera')showWorkingCamera(writingTarget.index);
 if(!writerFrame)writerFrame=requestAnimationFrame(()=>{
  writerFrame=0;
  if(key==='camera'||writingTarget?.key==='camera'){drawView();diagnose()}
  if(editing)inspector();
 });
}
function hideEditingTools(){
 workbenchPopups.setOpen($('textFormatBar'),false);
 workbenchPopups.setOpen($('blockPalette'),false);
 formatSelection=blockRequest=null;
}
function finishWritingField(){
 if(!writingTarget)return;
 receiveWriting();
 if(writingTarget.free){writingTarget=writingEditor=null;hideEditingTools();return}
 const {index,key,edited}=writingTarget;
 writingTarget=null;hideEditingTools();
 if(writingEditor){writingEditor.destroy();writingEditor=null}
 $('writingSurface').replaceChildren();
 $('writingDock').hidden=true;
 const el=fieldButtons.get(index+'/'+key);
 el.hidden=false;refreshBlock(index,key);
 $('finishWriting').disabled=true;
 $('quoteWriting').disabled=true;$('quoteWriting').setAttribute('aria-pressed','false');
 writerComposing=false;
 if(edited&&dirty)void saveDraft(false);
}
function caretOffsets(el,event){
 const selection=window.getSelection();
 let range=selection.rangeCount?selection.getRangeAt(0):null;
 const hasSelection=range&&!range.collapsed&&el.contains(range.commonAncestorContainer);
 if(!hasSelection){
  if(!event)return null;
  range=document.caretRangeFromPoint?.(event.clientX,event.clientY);
 }
 if(!range||!el.contains(range.commonAncestorContainer))return null;
 function endpoint(node,offset){
  const prefix=document.createRange();prefix.selectNodeContents(el);prefix.setEnd(node,offset);
  if(el.querySelector('.script-highlight'))return prefix.toString().length;
  const path=[];
  for(let n=node;n!==el;n=n.parentNode)path.unshift(Array.prototype.indexOf.call(n.parentNode.childNodes,n));
  return {path,offset,type:node.nodeType,flat:prefix.toString().length};
 }
 return hasSelection?[endpoint(selection.anchorNode,selection.anchorOffset),endpoint(selection.focusNode,selection.focusOffset)]:
  [endpoint(range.startContainer,range.startOffset),endpoint(range.endContainer,range.endOffset)];
}
function placeCaret(root,offsets){
 if(!root||!offsets)return;
 function at(point){
  let offset=point;
  if(typeof point==='object'){
   let node=root;
   for(const i of point.path)node=node?.childNodes[i];
   if(node?.nodeType===point.type&&point.offset<=(node.nodeType===3?node.length:node.childNodes.length))return [node,point.offset];
   offset=point.flat;
  }
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  let last=null,node;
  while((node=walker.nextNode())){
   if(offset<=node.length)return [node,offset];
   offset-=node.length;last=node;
  }
  return last?[last,last.length]:[root,0];
 }
 const [a,x]=at(offsets[0]),[b,y]=at(offsets[1]);
 window.getSelection().setBaseAndExtent(a,x,b,y);
}
function startWritingField(index,key,offsets=null,focus=true){
 const shot=p.shots[index],el=fieldButtons.get(index+'/'+key);
 if(!shot||!el)return;
 if(writingTarget?.index===index&&writingTarget.key===key){
  if(focus){if(writingEditor)writingEditor.focus();else $('writingFallback').focus()}
  return;
 }
 const scrollArea=writingScope==='shot'?$('desk'):$('writingSheet'),scroll=scrollArea.scrollTop;
 finishWritingField();
 const dock=$('writingDock'),fallback=$('writingFallback'),surface=$('writingSurface');
 el.after(dock);el.hidden=true;dock.hidden=false;dock.dataset.mode=writingMode;
 const text=fieldText(shot,key)||'';
 writingTarget={shot,key,index,lastText:text,edited:false};loadingWriting=true;
 slashDismissed=false;
 try{
  fallback.value=text;lastEditorValue=text;
  if(window.toastui?.Editor&&window.DOMPurify){
   writingEditor=createWritingEditor(surface,text,writingMode,{change:receiveWriting});
   lastEditorValue=writingEditor.getMarkdown();
  }
  fallback.hidden=!!writingEditor;surface.hidden=!writingEditor;
  if(!writingEditor)fitWritingFallback();
  $('finishWriting').disabled=false;
  $('quoteWriting').disabled=false;
 }finally{loadingWriting=false}
 if(focus){
  if(writingEditor){
   const root=surface.querySelector(writingMode==='wysiwyg'?'.toastui-editor-ww-container .ProseMirror':'.toastui-editor-md-container .ProseMirror');
   if(root){root.setAttribute('aria-label','镜'+shot.id+'，'+writingFields[key]);root.focus({preventScroll:true});placeCaret(root,offsets||[0,0])}
  }else{
   fallback.focus({preventScroll:true});
   const [a,b]=(offsets||[0,0]).map(point=>Math.min(text.length,point.flat??point));
   fallback.setSelectionRange(Math.min(a,b),Math.max(a,b),a>b?'backward':'forward');
  }
 }
 scrollArea.scrollTop=scroll;
 scheduleWritingTools();
}
function fitWritingFallback(){
 const field=$('writingFallback');
 field.style.height='0px';field.style.height=Math.max(26,field.scrollHeight)+'px';
}
function scrollInSheet(target){
 if(!target)return;
 const sheet=$('writingSheet');
 sheet.scrollTop+=target.getBoundingClientRect().top-sheet.getBoundingClientRect().top-16;
}
function setOutline(open){
 workbenchPopups.setOpen($('writingOutline'),open);
 $('outlineToggle').setAttribute('aria-expanded',String(open));
 if(open&&outlineShots[writerSelected]){
  const item=outlineShots[writerSelected];item.parentElement.open=true;
  const nav=$('writingOutline');nav.scrollTop=item.offsetTop-nav.clientHeight/3;
 }
}
function markWritingShot(index,scroll=false){
 if(writerSelected!==index){
  outlineShots[writerSelected]?.removeAttribute('aria-current');
  shotHeadings[writerSelected]?.removeAttribute('aria-current');
  writerSelected=index;
  outlineShots[index]?.setAttribute('aria-current','true');
  shotHeadings[index]?.setAttribute('aria-current','true');
 }
 if(scroll)scrollInSheet(shotHeadings[index]);
}
function syncWritingView(index,showExcerpt){
 if(writingScope!=='full'){
  if(!showExcerpt){if(writingScope==='shot')dismissWriting();return}
  if(writingScope!=='shot'||writerSelected!==index)mountWriting('shot',index);
 }
 if(!p.shots[index])return;
 for(const k of writingOrder)refreshBlock(index,k);
 if(writingScope==='shot')refreshExcerptCue(index);
 showWorkingCamera(index);
}
function buildWritingSheet(onlyIndex=null){
 const sheet=$('writingSheet'),outline=$('writingOutline');
 sheet.replaceChildren();outline.replaceChildren();
 if(onlyIndex===null)sheet.append(makeWriterNode('h1','doc-title',p.title));
 fieldButtons.clear();shotHeadings.length=outlineShots.length=0;
 let group=null,entry;
 function appendShot(shot,index){
  if(onlyIndex===null){
   if(group!==shot.group){
    group=shot.group;const name=p.groups[group]?.name||'剧本';
    sheet.append(makeWriterNode('h2','scene-heading',name));
    entry=makeWriterNode('details');entry.append(makeWriterNode('summary','',name));outline.append(entry);
   }
   const title=makeWriterNode('h3','shot-heading');
   title.append(makeWriterNode('span','','镜'+shot.id),document.createTextNode(shot.title));
   shotHeadings[index]=title;sheet.append(title);
   const jump=makeWriterNode('button','','镜'+shot.id+'　'+shot.title);
   jump.type='button';jump.dataset.jump=index;entry.append(jump);outlineShots[index]=jump;
  }
  for(const key of writingOrder){
   const block=makeWriterNode('section','doc-block'),el=makeWriterNode('div','manuscriptField toastui-editor-contents');
   el.dataset.index=index;el.dataset.field=key;el.dataset.placeholder=key==='suggestion'?'填写这镜想改的地方，留空表示无需修改':'点击输入';el.tabIndex=0;
   el.setAttribute('role','button');el.setAttribute('aria-label','编辑镜'+shot.id+'的'+writingFields[key]);
   fieldButtons.set(index+'/'+key,el);refreshBlock(index,key);
   const header=makeWriterNode('div','field-head');
   header.append(makeWriterNode('span','field-name',writingFields[key]));
   block.append(header,el);
   if(key==='camera'&&onlyIndex!==null){
    const description=makeWriterNode('p','excerpt-cue');
    description.id='excerptCue';description.hidden=true;
    header.after(description);
   }
   if(key==='camera'&&onlyIndex===null){
    const readout=makeWriterNode('p','writingReadout');
    readout.id='camera-readout-'+index;readout.hidden=true;
    const toggle=makeWriterNode('button','readout-toggle','当前拍摄描述');
    toggle.type='button';toggle.setAttribute('aria-controls',readout.id);
    toggle.setAttribute('aria-expanded','false');
    toggle.onclick=()=>{
     readout.hidden=!readout.hidden;toggle.setAttribute('aria-expanded',String(!readout.hidden));
     if(!readout.hidden)showWorkingCamera(index);
    };
    header.append(toggle);block.append(readout);
   }
   sheet.append(block);
  }
 }
 if(onlyIndex===null)p.shots.forEach(appendShot);
 else appendShot(p.shots[onlyIndex],onlyIndex);
}
function dismissWriting(){
 cancelRailFold();
 if(!writerVisible())return;
 finishWritingField();setOutline(false);hideEditingTools();
 const pane=$('writingPane');
 if(writingScope==='full')$('boardFoot').before($('continuity'));
 pane.querySelector('.writer-inner').append($('writingDock'));
 pane.hidden=true;pane.inert=true;delete pane.dataset.scope;
 $('rightRail').append(pane);$('studioLayout').classList.remove('has-writer');
 $('editManuscript').setAttribute('aria-expanded','false');
 writingScope=null;writerSelected=-1;
}
function mountWriting(scope,index){
 dismissWriting();
 const full=scope==='full',pane=$('writingPane');
 (full?$('rightRail'):$('excerptPanel')).append(pane);
 if(full)pane.querySelector('.writer-foot').before($('continuity'));
 writingScope=scope;pane.dataset.scope=scope;pane.inert=false;pane.hidden=false;
 writingMode=full&&$('writingMode').getAttribute('aria-pressed')==='true'?'markdown':'wysiwyg';
 $('writingSheet').dataset.mode=writingMode;
 // A newly unhidden writer needs its off-screen position before entering.
 if(full&&!reduceMotion.matches)pane.getBoundingClientRect();
 $('studioLayout').classList.toggle('has-writer',full);
 $('editManuscript').setAttribute('aria-expanded',String(full));
 buildWritingSheet(full?null:index);markWritingShot(index);
 $('writingSheet').scrollTop=0;
}
function openWriting(index=selected){
 if(!p.shots[index])return;
 cancelRailFold();
 if(writingScope!=='full')mountWriting('full',index);
 editing=true;inspector();
 markWritingShot(index,true);
 startWritingField(index,'action');
}
function closeWriting(){
 if(writingScope!=='full'){closeInspector(true);return}
 foldRail($('writingPane'),()=>{
  dismissWriting();
  inspector();
  const control=$('editManuscript');
  (control.getClientRects().length?control:$('editHere')).focus({preventScroll:true});
 });
}
function activateBlock(el,offsets){
 const index=Number(el.dataset.index);
 markWritingShot(index);
 if(index!==selected&&indices().includes(index))selectIndex(index);
 startWritingField(index,el.dataset.field,offsets);
}
$('writingSheet').addEventListener('click',e=>{
 const el=e.target.closest('.manuscriptField');if(!el)return;
 e.preventDefault();activateBlock(el,caretOffsets(el,e));
});
$('writingSheet').addEventListener('keydown',e=>{
 const el=e.target.closest('.manuscriptField');
 if(el&&(e.key==='Enter'||e.key===' ')){e.preventDefault();activateBlock(el,null)}
});
$('writingOutline').onclick=e=>{
 const item=e.target.closest('[data-jump]');if(!item)return;
 const index=Number(item.dataset.jump);setOutline(false);
 if(indices().includes(index)&&selected!==index)selectIndex(index);
 openWriting(index);
};
$('outlineToggle').onclick=()=>setOutline(!workbenchPopups.isOpen($('writingOutline')));
$('closeWriting').onclick=()=>closeWriting();
$('editManuscript').setAttribute('aria-controls','writingPane');
$('editManuscript').setAttribute('aria-expanded','false');
$('editManuscript').onclick=()=>openWriting(selected);
$('writeFromSource').onclick=()=>{$('sourceDialog').close();openWriting(selected)};
$('writingFallback').oninput=()=>{fitWritingFallback();receiveWriting()};
async function completeWriting(){
 const target=writingTarget;
 if(!target)return;
 receiveWriting();
 const version=revision;
 if(!await window.flushWorkbenchDraft()||target!==writingTarget||revision!==version)return;
 finishWritingField();
 fieldButtons.get(target.index+'/'+target.key)?.focus({preventScroll:true});
}
$('finishWriting').onclick=completeWriting;
$('writingMode').onclick=()=>{
 const target=writingTarget||{index:writerSelected,key:'action'};
 finishWritingField();writingMode=writingMode==='markdown'?'wysiwyg':'markdown';
 $('writingSheet').dataset.mode=writingMode;
 for(const el of fieldButtons.values())refreshBlock(Number(el.dataset.index),el.dataset.field);
 $('writingMode').setAttribute('aria-pressed',String(writingMode==='markdown'));
 $('writingMode').title=writingMode==='markdown'?'返回排版后的正文':'查看或编辑 Markdown 源码';
 startWritingField(target.index,target.key);
};
$('exportManuscript').onclick=()=>{receiveWriting();download(p.title+'·修改稿.md',workingManuscript(),'text/markdown;charset=utf-8')};

const inlineFormats=[
 ['bold','加粗（⌘B）','B'],['italic','斜体（⌘I）','I'],['strike','删除线','S'],['code','行内代码','‹›'],['blockQuote','段落引用','引用']
];
const paragraphFormats=[
 {name:'一级标题',icon:'H1',command:'heading',params:{level:1}},
 {name:'二级标题',icon:'H2',command:'heading',params:{level:2}},
 {name:'三级标题',icon:'H3',command:'heading',params:{level:3}},
 {name:'无序列表',icon:'•',command:'bulletList'},
 {name:'有序列表',icon:'1.',command:'orderedList'},
 {name:'待办事项',icon:'☑',command:'taskList'},
 {name:'引用',icon:'❝',command:'blockQuote'}
];
for(const [command,label,glyph] of inlineFormats){
 const b=makeWriterNode('button','format-'+command,glyph);b.type='button';b.title=label;
 b.setAttribute('aria-label',label);b.dataset.command=command;$('textFormatBar').append(b);
}
// 头脑风暴的格式：三级标题、加粗、标黄、下划线、删除线。加粗和删除线两边共用同一个按钮
for(const [command,label,glyph] of [['h1','一级标题','H1'],['h2','二级标题','H2'],['h3','三级标题','H3'],['mark','标黄','标黄'],['u','下划线','U']]){
 const b=makeWriterNode('button','format-'+command,glyph);b.type='button';b.title=label;b.setAttribute('aria-label',label);b.dataset.command=command;b.dataset.free='only';b.hidden=true;$('textFormatBar').append(b);
}
for(const c of ['bold','strike'])$('textFormatBar').querySelector('[data-command='+c+']').dataset.free='both';
// 选中的字全都是这个格式，才算已经加上；只有空行时才看空行
function freeState(command){
 const {selection:{from,to},doc,schema}=writingEditor.wwEditor.view.state,level=+(/^h(\d)$/.exec(command)?.[1]||0),mark=schema.marks[{bold:'strong'}[command]||command],blocks=[],texts=[];
 doc.nodesBetween(from,to,(node,pos)=>{if(node.isTextblock)blocks.push({node,pos});else if(node.isText)texts.push(node)});
 const filled=blocks.filter(b=>b.node.content.size),lines=filled.length?filled:blocks;
 return {from,to,level,mark,lines,on:level?lines.length>0&&lines.every(b=>b.node.type.name==='heading'&&b.node.attrs.level===level):texts.length>0&&texts.every(n=>mark.isInSet(n.marks))};
}
const freeActive=command=>freeState(command).on;
// 点一下加上，再点一下去掉
function freeFormat(command){
 const {view}=writingEditor.wwEditor,{tr,schema:{nodes}}=view.state,{from,to,level,mark,lines,on}=freeState(command);
 if(level)for(const {pos} of lines)tr.setBlockType(pos+1,pos+1,on?nodes.paragraph:nodes.heading,on?null:{level});
 else if(on)tr.removeMark(from,to,mark);else tr.addMark(from,to,mark.create());
 view.dispatch(tr);
}
const addParagraph=makeWriterNode('button','paragraph-add','+');
addParagraph.type='button';addParagraph.title='段落样式（行首输入 /）';
addParagraph.setAttribute('aria-label','选择段落样式');addParagraph.setAttribute('aria-haspopup','listbox');
$('writingDock').prepend(addParagraph);
function activeWriterRoot(){
 return writingEditor?.isWysiwygMode()?(writingTarget?.free?.surface||$('writingSurface')).querySelector('.toastui-editor-ww-container .ProseMirror'):null;
}
function richQuoteRange(){
 const {$from,$to}=writingEditor.wwEditor.view.state.selection;
 return $from.blockRange($to,node=>node.type.name==='blockQuote');
}
const quotePrefix=/^( {0,3})>[ \t]?/;
function sourceQuoteSelection(){
 const fallback=$('writingFallback'),source=writingEditor?writingEditor.getMarkdown():fallback.value;
 const lines=source.split('\n');
 function position(offset){
  const before=source.slice(0,offset).split('\n');
  return [before.length,before.at(-1).length+1];
 }
 const [from,to]=writingEditor?writingEditor.getSelection():[position(fallback.selectionStart),position(fallback.selectionEnd)];
 const first=from[0]-1,last=to[0]-1-(to[1]===1&&to[0]>from[0]?1:0);
 const rows=lines.slice(first,last+1);
 return {from,to,first,last,rows,lines,quoted:rows.every(line=>quotePrefix.test(line))};
}
function updateQuoteState(){
 if(!writingTarget)return;
 const free=!!writingTarget.free;$('textFormatBar').classList.toggle('free',free);for(const b of $('textFormatBar').children)b.hidden=free?!('free' in b.dataset):b.dataset.free==='only';
 if(free){for(const b of $('textFormatBar').children)if(!b.hidden)b.setAttribute('aria-pressed',String(freeActive(b.dataset.command)));return}
 const quoted=writingEditor?.isWysiwygMode()?!!richQuoteRange():sourceQuoteSelection().quoted;
 for(const button of [$('quoteWriting'),$('textFormatBar').querySelector('[data-command="blockQuote"]')]){
  button.setAttribute('aria-pressed',String(quoted));button.title=quoted?'取消段落引用':'设为段落引用';
 }
}
function toggleWritingQuote(){
 if(!writingTarget||writerComposing)return;
 if(writingEditor?.isWysiwygMode()){
  const range=richQuoteRange(),view=writingEditor.wwEditor.view;
  if(range)view.dispatch(view.state.tr.lift(range,range.depth-1));
  else writingEditor.exec('blockQuote');
  writingEditor.focus();
 }else{
  const {from,to,first,last,rows,lines,quoted}=sourceQuoteSelection();
  const updated=rows.map(line=>quoted?line.replace(quotePrefix,'$1'):'> '+line);
  function mapped([line,col]){
   const i=line-1-first;
   if(i<0||i>=rows.length)return [line,col];
   const shift=updated[i].length-rows[i].length;
   return [line,Math.max(1,col+shift)];
  }
  const start=[first+1,1],end=[last+1,rows.at(-1).length+1],replacement=updated.join('\n');
  if(writingEditor){
   writingEditor.replaceSelection(replacement,start,end);
   writingEditor.setSelection(mapped(from),mapped(to));writingEditor.focus();
  }else{
   const field=$('writingFallback');
   const offset=([line,col])=>lines.slice(0,line-1).reduce((n,s)=>n+s.length+1,0)+col-1;
   const direction=field.selectionDirection;
   field.setRangeText(replacement,offset(start),offset(end));
   lines.splice(first,rows.length,...updated);
   field.focus();field.setSelectionRange(offset(mapped(from)),offset(mapped(to)),direction);
   fitWritingFallback();
  }
 }
 receiveWriting();updateQuoteState();scheduleWritingTools();
}
$('quoteWriting').onmousedown=e=>e.preventDefault();
$('quoteWriting').onclick=toggleWritingQuote;
// 头脑风暴里，行首打「# 」「## 」「### 」直接变成标题
function watchWritingSurface(surface){
surface.addEventListener('beforeinput',event=>{
 if(event.inputType!=='insertText'||event.data!==' '||event.isComposing||writerComposing||
    !event.cancelable||!writingEditor?.isWysiwygMode())return;
 const view=writingEditor.wwEditor.view,{selection,schema,tr}=view.state,{$from}=selection;
 if(writingTarget?.free){
  const sign=selection.empty&&$from.parent.type.name==='paragraph'&&$from.parentOffset<4&&$from.parent.textBetween(0,$from.parentOffset);
  if(/^#{1,3}$/.test(sign)){event.preventDefault();view.dispatch(tr.delete(selection.from-$from.parentOffset,selection.from).setBlockType(selection.from-$from.parentOffset,selection.from-$from.parentOffset,schema.nodes.heading,{level:sign.length}));receiveWriting();scheduleWritingTools()}
  return;
 }
 if(!selection.empty||$from.parent.type.name!=='paragraph'||$from.parentOffset!==1||
    $from.parent.textBetween(0,1)!=='>')return;
 const range=$from.blockRange(),quote=schema.nodes.blockQuote;
 if(!range||!range.parent.canReplaceWith(range.startIndex,range.endIndex,quote))return;
 event.preventDefault();
 tr.delete(selection.from-1,selection.from);
 tr.wrap(tr.selection.$from.blockRange(),[{type:quote}]);
 view.dispatch(tr.scrollIntoView());receiveWriting();scheduleWritingTools();
},true);
surface.addEventListener('input',()=>{slashDismissed=false;scheduleWritingTools()});
surface.addEventListener('compositionstart',()=>{writerComposing=true;hideEditingTools()});
surface.addEventListener('compositionend',()=>{writerComposing=false;slashDismissed=false;scheduleWritingTools()});
}
watchWritingSurface($('writingSurface'));
function placeWriterMenu(menu,anchor,above=false){
 workbenchPopups.setOpen(menu,true);
 const area=(writingTarget?.free?.area||(writingScope==='shot'?$('desk'):$('writingSheet'))).getBoundingClientRect();
 const sheet={left:Math.max(0,area.left),right:Math.min(innerWidth,area.right),top:Math.max(0,area.top),bottom:Math.min(innerHeight,area.bottom)};
 menu.style.maxWidth=Math.max(1,sheet.right-sheet.left-10)+'px';
 menu.style.maxHeight=Math.max(1,Math.min(245,sheet.bottom-sheet.top-6))+'px';
 const size={width:menu.offsetWidth,height:menu.offsetHeight};
 const left=above?(anchor.left+anchor.right-size.width)/2:anchor.left;
 menu.style.left=Math.max(sheet.left+5,Math.min(left,sheet.right-size.width-5))+'px';
 const up=anchor.top-size.height-6,down=anchor.bottom+5;
 const top=above&&up>=sheet.top?up:down+size.height<=sheet.bottom?down:Math.max(sheet.top+3,up);
 menu.dataset.popupAbove=String(top<anchor.top);
 menu.style.top=top+'px';
}
function readEditorRange(){
 const root=activeWriterRoot(),sel=window.getSelection();
 if(!root||!sel?.rangeCount||!root.contains(sel.anchorNode)||!root.contains(sel.focusNode))return null;
 return sel.getRangeAt(0);
}
function slashAtCursor(range){
 if(!range?.collapsed||!writingEditor)return null;
 const root=activeWriterRoot(),node=range.startContainer,element=node.nodeType===1?node:node.parentElement;
 const paragraph=element.closest('p');if(!paragraph||!root.contains(paragraph))return null;
 const lead=range.cloneRange();lead.selectNodeContents(paragraph);lead.setEnd(node,range.startOffset);
 const token=lead.toString();
 if(!/^\/[^\s/]{0,12}$/.test(token))return null;
 const [from,to]=writingEditor.getSelection();
 if(from!==to||!Number.isInteger(to))return null;
 return {from:to-token.length,to,query:token.slice(1),typed:true};
}
function showParagraphMenu(request,anchor){
 const matches=(writingTarget?.free?paragraphFormats.slice(0,3):paragraphFormats).filter(item=>item.name.includes(request.query)||item.icon.toLowerCase().includes(request.query.toLowerCase()));
 if(!matches.length){workbenchPopups.setOpen($('blockPalette'),false);blockRequest=null;return}
 const previous=blockRequest;
 const active=previous&&previous.query===request.query?Math.min(previous.active,matches.length-1):0;
 blockRequest={...request,matches,active};
 const menu=$('blockPalette');
 menu.replaceChildren(...matches.map((item,i)=>{
  const button=makeWriterNode('button');button.type='button';button.tabIndex=-1;button.dataset.item=i;
  button.setAttribute('role','option');button.setAttribute('aria-selected',String(i===active));
  button.append(makeWriterNode('span','',item.icon),document.createTextNode(item.name));return button;
 }));
 placeWriterMenu(menu,anchor);
}
// 选中的文字实际占的位置。⌘A 全选时选区按整个编辑框的宽度算，不能直接用
function selectedTextRect(range,bounds){
 const root=range.commonAncestorContainer,walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),part=document.createRange();let box=null;
 for(let node=root.nodeType===3?root:walk.nextNode();node;node=walk.nextNode()){
  if(!range.intersectsNode(node))continue;
  part.setStart(node,node===range.startContainer?range.startOffset:0);part.setEnd(node,node===range.endContainer?range.endOffset:node.length);
  const r=part.getBoundingClientRect();if(!r.width||r.bottom<bounds.top||r.top>bounds.bottom)continue;
  box=box?{left:Math.min(box.left,r.left),right:Math.max(box.right,r.right),top:Math.min(box.top,r.top),bottom:Math.max(box.bottom,r.bottom)}:{left:r.left,right:r.right,top:r.top,bottom:r.bottom};
 }
 return box;
}
// ⌘A 的选区从正文最外层算起，收到第一个字和最后一个字上，点完格式才能原样选回来
function textEnds([from,to]){
 if(typeof from!=='number')return [from,to];
 let first=null,last=0;writingEditor.wwEditor.view.state.doc.nodesBetween(from,to,(node,pos)=>{if(node.isTextblock){first??=pos+1;last=pos+1+node.content.size}});
 return first===null?[from,to]:[Math.max(from,first),Math.min(to,last)];
}
function refreshEditingTools(){
 updateQuoteState();
 const range=readEditorRange(),sheet=writingTarget?.free?.area||$('writingSheet');
 if(range)writingTarget?.free?.mark(range);
 if(writerComposing||!range||!sheet.contains(document.activeElement)||document.activeElement.closest('[inert]')){hideEditingTools();return}
 let rect=range.getBoundingClientRect();const bounds=sheet.getBoundingClientRect();
 if(range.collapsed&&!rect.height){const node=range.startContainer;rect=(node.nodeType===1?node:node.parentElement).getBoundingClientRect()} // 光标在行尾时，苹果内核量不出位置
 if(rect.bottom<bounds.top||rect.top>bounds.bottom){hideEditingTools();return}
 if(blockRequest&&!blockRequest.typed)return;
 if(!range.collapsed){
  workbenchPopups.setOpen($('blockPalette'),false);blockRequest=null;formatSelection=textEnds(writingEditor.getSelection());
  placeWriterMenu($('textFormatBar'),selectedTextRect(range,bounds)||rect,true);return;
 }
 workbenchPopups.setOpen($('textFormatBar'),false);formatSelection=null;
 const slash=!slashDismissed&&slashAtCursor(range);
 if(slash)showParagraphMenu(slash,rect);
 else{blockRequest=null;workbenchPopups.setOpen($('blockPalette'),false)}
}
function scheduleWritingTools(){
 if(!toolsFrame&&writingTarget)toolsFrame=requestAnimationFrame(()=>{toolsFrame=0;refreshEditingTools()});
}
function applyParagraph(item){
 const request=blockRequest;if(!request||!writingEditor||!item)return;
 if(request.typed){
  const fresh=slashAtCursor(readEditorRange());
  if(!fresh||fresh.from!==request.from||fresh.to!==request.to){hideEditingTools();return}
 }
 hideEditingTools();slashDismissed=true;
 writingEditor.setSelection(request.from,request.to);
 if(request.typed)writingEditor.deleteSelection(request.from,request.to);
 if(item.command==='blockQuote'){toggleWritingQuote();return}
 writingEditor.exec(item.command,item.params);
 writingEditor.focus();receiveWriting();
}
let paragraphButton=addParagraph; // 最近点的那个「＋」
function openParagraphs(e){
 paragraphButton=e.currentTarget;
 if(!activeWriterRoot())return;
 if(blockRequest&&!blockRequest.typed){hideEditingTools();return}
 const [from,to]=writingEditor.getSelection();
 workbenchPopups.setOpen($('textFormatBar'),false);
 showParagraphMenu({from,to,query:'',typed:false},paragraphButton.getBoundingClientRect());
}
addParagraph.onmousedown=e=>e.preventDefault();
addParagraph.onclick=openParagraphs;
for(const id of ['textFormatBar','blockPalette'])$(id).addEventListener('mousedown',e=>e.preventDefault());
$('textFormatBar').onclick=e=>{
 const cmd=e.target.closest('button')?.dataset.command;
 if(!cmd||!formatSelection||!writingEditor)return;
 writingEditor.setSelection(...formatSelection);
 if(cmd==='blockQuote'){toggleWritingQuote();return}
 if(writingTarget?.free)freeFormat(cmd);else writingEditor.exec(cmd);
 writingEditor.focus();
 receiveWriting();scheduleWritingTools();
};
$('blockPalette').onclick=e=>{
 const button=e.target.closest('[data-item]');
 if(button&&blockRequest)applyParagraph(blockRequest.matches[Number(button.dataset.item)]);
};
document.addEventListener('selectionchange',scheduleWritingTools);
document.addEventListener('pointerup',()=>setTimeout(scheduleWritingTools),true); // 又选了同一段字时，选区没变，不会有上面那个消息
function watchWritingArea(scrollArea){
 scrollArea.addEventListener('scroll',()=>{if(blockRequest&&!blockRequest.typed)hideEditingTools();scheduleWritingTools()},{passive:true});
}
watchWritingArea($('writingSheet'));watchWritingArea($('desk'));
function adaptWritingTools(){
 if(writingTarget&&!writingEditor)fitWritingFallback();
 if(blockRequest&&!blockRequest.typed)placeWriterMenu($('blockPalette'),paragraphButton.getBoundingClientRect());
 scheduleWritingTools();
}
window.addEventListener('resize',adaptWritingTools);
let lastWritingWidth=0;
new ResizeObserver(([entry])=>{
 const width=entry.contentRect.width;
 if(width!==lastWritingWidth){lastWritingWidth=width;adaptWritingTools()}
}).observe($('writingPane'));
window.addEventListener('scroll',scheduleWritingTools,{passive:true});
function finishAfterFocusChange(){
 const target=writingTarget;
 if(target)setTimeout(()=>{if(target===writingTarget&&!writerComposing)finishWritingField()},0);
}
$('writingDock').addEventListener('focusout',e=>{
 const next=e.relatedTarget;
 if(next&&!next.closest('#writingDock,.writer-foot,.writer-head,#writingOutline,#textFormatBar,#blockPalette'))finishAfterFocusChange();
});
document.addEventListener('pointerdown',e=>{
 if(writingTarget?.free&&!e.target.closest('#textFormatBar,#blockPalette,.paragraph-add'))hideEditingTools();
 if(!writerVisible())return;
 if(e.target.closest('#railDivider'))return;
 if(!e.target.closest('#writingOutline,#outlineToggle'))setOutline(false);
 if(!e.target.closest('#textFormatBar,#blockPalette,.paragraph-add'))hideEditingTools();
 if(!e.target.closest('#writingDock,.manuscriptField,.writer-foot,.writer-head,#writingOutline,#textFormatBar,#blockPalette,#tracks,#sheet'))finishAfterFocusChange();
},true);
document.addEventListener('keydown',e=>{
 if(!(writerVisible()||writingTarget?.free)||e.isComposing||writerComposing||document.querySelector('dialog[open]'))return;
 const within=e.target.closest('#writingPane,#textFormatBar,#blockPalette,.richDoc');
 if(!within)return;
 if(e.key==='Escape'&&(!writingTarget?.free||blockRequest||workbenchPopups.isOpen($('textFormatBar')))){
  e.preventDefault();e.stopImmediatePropagation();
  if(blockRequest||workbenchPopups.isOpen($('textFormatBar'))){slashDismissed=true;hideEditingTools();return}
  if(workbenchPopups.isOpen($('writingOutline'))){setOutline(false);$('outlineToggle').focus();return}
  if(writingTarget){void completeWriting();return}
  closeWriting();return;
 }
 if(blockRequest&&['ArrowUp','ArrowDown','Enter'].includes(e.key)){
  e.preventDefault();e.stopImmediatePropagation();
  if(e.key==='Enter'){applyParagraph(blockRequest.matches[blockRequest.active]);return}
  const len=blockRequest.matches.length;
  blockRequest.active=(blockRequest.active+len+(e.key==='ArrowUp'?-1:1))%len;
  Array.from($('blockPalette').children).forEach((b,i)=>b.setAttribute('aria-selected',String(i===blockRequest.active)));
  return;
 }
 if(!writingTarget||writingTarget.free||!(e.key==='ArrowUp'||e.key==='ArrowDown')||e.shiftKey||e.metaKey||e.altKey||e.ctrlKey)return;
 const range=readEditorRange();if(!range?.collapsed)return;
 const root=activeWriterRoot(),test=range.cloneRange(),back=e.key==='ArrowUp';
 test.selectNodeContents(root);
 if(back)test.setEnd(range.startContainer,range.startOffset);else test.setStart(range.endContainer,range.endOffset);
 const edge=writingEditor.getSelection()[0],size=writingEditor.wwEditor?.view.state.doc.content.size;
 if(test.toString().length||(back?edge!==1:edge!==size-1))return;
 const flat=writingTarget.index*writingOrder.length+writingOrder.indexOf(writingTarget.key)+(back?-1:1);
 if(flat<0||flat>=p.shots.length*writingOrder.length)return;
 if(writingScope==='shot'&&Math.floor(flat/writingOrder.length)!==writingTarget.index)return;
 e.preventDefault();e.stopImmediatePropagation();
 const index=Math.floor(flat/writingOrder.length),key=writingOrder[flat%writingOrder.length];
 activateBlock(fieldButtons.get(index+'/'+key),back?[Infinity,Infinity]:[0,0]);
 const scrollArea=writingScope==='shot'?$('desk'):$('writingSheet');
 const dock=$('writingDock').getBoundingClientRect(),sheet=scrollArea.getBoundingClientRect();
 if(dock.top<sheet.top)scrollArea.scrollTop+=dock.top-sheet.top-24;
 else if(dock.bottom>sheet.bottom)scrollArea.scrollTop+=dock.bottom-sheet.bottom+20;
},true);


// ---- 富文本块：初期头脑风暴用，和右侧「编辑剧本」共用同一套格式条、斜杠菜单和「＋」 ----
// 文字存的是 Markdown。换内容时整个重建，免得按撤销退回到别的项目
function richDoc(host,{area=host,label,placeholder='',change}){
 const surface=makeWriterNode('div','richDoc'),plus=makeWriterNode('button','paragraph-add','+');let editor=null,raw=null,value='',busy=false;
 plus.type='button';plus.title=addParagraph.title;plus.setAttribute('aria-label','选择段落样式');plus.onmousedown=e=>e.preventDefault();plus.onclick=e=>{if(writingTarget?.free!==doc)doc.focus();openParagraphs(e)};
 host.classList.add('richHost');host.append(plus,surface);watchWritingSurface(surface);
 const read=()=>editor.getMarkdown().replace(/^[ \t]*<br ?\/?>[ \t]*$/gm,'').trim(),field=()=>surface.querySelector('.toastui-editor-ww-container .ProseMirror');
 const doc={surface,area,
  get value(){return value},get focused(){return surface.contains(document.activeElement)},
  receive(){if(busy||!editor)return;const text=read();if(text===value)return;value=raw=text;change(text)},
  set(text){if(editor&&(text===raw||text===value))return;doc.build(text)},
  build(text){
   if(writingTarget?.free===doc)finishWritingField();editor?.destroy();busy=true;surface.replaceChildren();
   editor=createWritingEditor(surface,text,'wysiwyg',{change:()=>doc.receive()},{placeholder});raw=text;value=read();const el=field();el?.setAttribute('aria-label',label);if(el)el.spellcheck=false;busy=false
  },
  claim(){if(writingTarget?.free===doc)return;finishWritingField();writingTarget={free:doc};writingEditor=editor;slashDismissed=false;scheduleWritingTools()},
  focus(end){field()?.focus({preventScroll:true});doc.claim();if(end)editor.moveCursorToEnd(true)},
  select:()=>editor.getSelection(),restore:at=>{try{editor.setSelection(...at)}catch{}},
  mark(range){ // 「＋」跟着光标所在的那一段
   let el=range.startContainer;const root=field();if(!root?.contains(el)||el===root)return;while(el.parentNode!==root)el=el.parentNode
   if(el.getBoundingClientRect){const line=parseFloat(getComputedStyle(el).lineHeight)||26;host.style.setProperty('--row',Math.round(el.getBoundingClientRect().top-host.getBoundingClientRect().top+host.scrollTop+(line-24)/2)+'px')}
  },
  destroy(){if(writingTarget?.free===doc)finishWritingField();editor?.destroy();editor=null}
 };
 surface.addEventListener('focusin',()=>doc.claim());
 surface.addEventListener('focusout',()=>setTimeout(()=>{if(writingTarget?.free===doc&&!writerComposing&&document.activeElement!==document.body&&!doc.focused&&!document.activeElement.closest('#textFormatBar,#blockPalette,.paragraph-add'))finishWritingField()},0));
 host.addEventListener('click',e=>{if(e.target===host||e.target===surface)doc.focus(true)});
 return doc
}
// 只读的 Markdown：聊天里的回复。画过的记下来，不重复算
const richShown=new Map();
function richHTML(text){
 if(richShown.has(text))return richShown.get(text);
 manuscriptPreview??=createWritingEditor(previewHost,'','wysiwyg');manuscriptPreview.setMarkdown(tightMarks(text),false);
 const box=makeWriterNode('div');box.innerHTML=safeManuscriptHTML(manuscriptPreview.getHTML()).replaceAll('\u200b','');for(const a of box.querySelectorAll('a'))a.replaceWith(...a.childNodes);
 if(richShown.size>400)richShown.clear();richShown.set(text,box.innerHTML);return box.innerHTML
}
const plainWords=text=>text.replace(/^[ \t]*(#{1,6}|>|[-*+]|\d+\.)(?:[ \t]+|$)(\[[ x]\][ \t]+)?/gm,'').replace(/\*\*|~~|`|<\/?(?:mark|u)>/g,'').replace(/\\([^\w\s])/g,'$1');
