'use strict';
// 编辑内容存进数据文件夹（编辑内容.json）。嵌在外壳里的页面，浏览器自带的本地存储退出就清空，不能依赖。
(()=>{
 const read=()=>{const r=new XMLHttpRequest();r.open('GET','/api/local',false);r.send();if(r.status!==200)throw Error('读取编辑内容失败');return JSON.parse(r.responseText);};
 let token='',values=new Map(),dirty=new Map(),timer,sending=Promise.resolve();
 try{const saved=read();token=saved.csrf;values=new Map(Object.entries(saved.values));}catch(e){console.error(e);return;}   // 读不到就退回浏览器自带的
 async function push(){
  clearTimeout(timer);if(!dirty.size)return true;
  const batch=dirty;dirty=new Map();
  const post=()=>fetch('/api/local',{method:'POST',headers:{'Content-Type':'application/json','X-Workbench-Token':token},body:JSON.stringify({values:Object.fromEntries(batch)})});
  try{let r=await post();if(r.status===403){token=read().csrf;r=await post();}if(!r.ok)throw Error();return true;}
  catch{for(const [k,v] of batch)if(!dirty.has(k))dirty.set(k,v);clearTimeout(timer);timer=setTimeout(flush,3000);return false;}               // 没存上就过会儿再存
 }
 const flush=()=>sending=sending.then(push);
 const change=(k,v)=>{k=String(k);if((values.get(k)??null)===v)return;v===null?values.delete(k):values.set(k,v);dirty.set(k,v);clearTimeout(timer);timer=setTimeout(flush,250);};
 Object.defineProperty(window,'localStorage',{configurable:true,value:Object.create(null,{
  getItem:{value:k=>values.get(String(k))??null},setItem:{value:(k,v)=>change(k,String(v))},removeItem:{value:k=>change(k,null)},flush:{value:flush}})});
 window.addEventListener('pagehide',flush);
})();
