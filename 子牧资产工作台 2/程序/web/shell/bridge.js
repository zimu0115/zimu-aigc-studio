'use strict'
// 接在每个工作台页面最前面：页面照旧发指令，这里改成交给本机后台，不再经过别的软件。
;(()=>{
 const desk=document.currentScript.dataset.desk
 const native=()=>window.webkit?.messageHandlers?.zimuFiles
 const page=Math.random().toString(36).slice(2) // 这个窗口的编号，同一份存档只认最后打开的那个
 const sleep=ms=>new Promise(done=>setTimeout(done,ms))
 async function post(url,body){
  let r
  try{r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Zimu':'1'},body:JSON.stringify(body)})}
  catch{throw Error('本机后台暂时没有响应，请稍后再试。')}
  const d=await r.json()
  if(d.error&&!('done' in d))throw Error(d.error)
  return d
 }
 async function follow(id,note){
  let after=0,miss=0
  for(;;){
   let row
   try{row=await post('/api/wait',{id,after});miss=0}
   catch(e){if(++miss>40)throw e;await sleep(1000);continue}
   for(const text of row.notes){after++;note(text)}
   if(row.done){if(row.error)throw Error(row.error);return row.value}
   await sleep(after<3?300:700)
  }
 }
 async function upload(file){
  const r=await fetch('/api/upload?name='+encodeURIComponent(file.name),{method:'POST',headers:{'X-Zimu':'1'},body:file})
  const d=await r.json();if(d.error)throw Error(d.error);return d.value
 }
 async function uploadAll(files){const out=[];for(const f of files)out.push(await upload(f));return out}
 const TYPES={image:'png,jpg,jpeg,webp,heic,heif,tiff,tif,gif,bmp,avif',color:'png,jpg,jpeg,webp',move:'mp4,mov,m4v,png,jpg,jpeg,webp,heic',audio:'mp3,wav,m4a,aac,flac,aiff',script:'md,markdown,txt,json,pdf,docx,doc,rtf'}
 async function choose(kind,multiple=true,folders=false){
  const types=TYPES[kind].split(',')
  if(native())return (await native().postMessage({action:'pick',types,multiple,folders})).paths||[]
  return new Promise((resolve,reject)=>{
   const input=document.createElement('input');input.type='file';input.multiple=multiple;input.accept=types.map(t=>'.'+t).join(',')
   input.oncancel=()=>resolve([]);input.onchange=()=>uploadAll([...input.files]).then(resolve,reject);input.click()
  })
 }
 async function files(transfer){
  // 拖入的文件夹要在事件结束前取出来，再慢慢读。
  const entries=[...transfer.items].map(i=>i.webkitGetAsEntry?.()).filter(Boolean),plain=[...transfer.files],out=[]
  if(!entries.some(e=>e.isDirectory))return plain
  async function walk(e){
   if(e.name.startsWith('.'))return
   if(e.isFile)return out.push(await new Promise((ok,no)=>e.file(ok,no)))
   const reader=e.createReader()
   for(;;){const rows=await new Promise((ok,no)=>reader.readEntries(ok,no));if(!rows.length)break;for(const x of rows)await walk(x)}
  }
  for(const e of entries)await walk(e)
  return out
 }
 async function send(message){
  const {op,raw,...body}=message
  if(raw)body.paths=await uploadAll(raw)
  else if(desk==='asset'&&op==='pick')body.paths=await choose(body.value==='script'?'script':body.value==='audio'?'audio':'image',!['script','styleImage'].includes(body.value))
  else if(desk==='asset'&&op==='eagle'&&body.choose){body.paths=await choose('image',false,true);if(!body.paths.length)return null}
  else if(desk==='asset'&&op==='relinkImage')body.paths=await choose('image',false)
  else if(desk==='color'&&op==='pick')body.paths=await choose('color',body.multiple,body.multiple)
  else if(desk==='script'&&op==='chooseStoryboard')body.paths=await choose('image')
  const shell=window.parent!==window&&window.parent.zimuShell
  if(desk==='asset'&&op==='pending')return shell?.pending?.(+body.value)
  if(desk==='asset'&&op==='tab')return window.zimuTab?.(+body.value)
  if(op==='boot'||op==='save')body.page=page
  const d=await post('/api/'+desk+'/'+op,body)
  if(d.wait)return follow(d.wait,text=>desk==='color'?window.receive?.({job:body.job?.id,note:text}):window.command?.('taskProgress',{id:body.id,source:'工作台',text}))
  return d.value
 }
 window.desk={postMessage:send,post,files,choose,uploadAll,
  async call(name,op,body={},note=()=>{}){const d=await post('/api/'+name+'/'+op,body);return d.wait?follow(d.wait,note):d.value}}
 if(desk==='script'){
  // 剧本页一打开就要用到存档，所以这一次用同步读取。
  const x=new XMLHttpRequest();x.open('POST','/api/script/boot',false);x.setRequestHeader('X-Zimu','1');x.setRequestHeader('Content-Type','application/json');x.send('{}')
  window.studioLibrary=JSON.parse(x.responseText).value
 }
})()
