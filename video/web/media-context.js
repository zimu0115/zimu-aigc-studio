'use strict';
(() => {
  const labels={reveal:'在访达中显示',download:'下载素材',copy:'复制素材'};
  const pendingTargets=new Map();
  let popup=null,selection=null,opener=null;
  function report(message,error=false){
    if(typeof window.toast==='function')window.toast(message,error);
    else if(typeof window.notify==='function')window.notify(message,error);
    else window.alert(message);
  }
  function targetFor(node){
    if(!(node instanceof Element))return null;
    const preview=node.closest('.image-open,.attachment-preview,.video-frame-pick,.video-group-option,.template-image,.preview');
    const media=node.closest('img,video')||preview?.querySelector('img,video');
    if(!media)return null;
    const raw=media.currentSrc||media.src;
    if(!raw)return null;
    if(raw.startsWith('blob:')||raw.startsWith('data:image/'))return {previewURL:raw,name:media.dataset.mediaName||'素材.png'};
    let url;try{url=new URL(raw,location.href);}catch{return null;}
    if(url.origin!==location.origin||!['/media','/template','/motion-template'].includes(url.pathname))return null;
    url.searchParams.delete('thumb');url.hash='';
    return {url:url.href};
  }
  function dismiss(restore=false){
    if(popup){if(typeof popup.hidePopover==='function'&&popup.matches(':popover-open'))popup.hidePopover();popup.remove();popup=null;}
    selection=null;
    if(restore&&opener?.isConnected)opener.focus({preventScroll:true});
  }
  function pngBlob(target){
    return fetch(target.url?'/media/original?url='+encodeURIComponent(target.url):target.previewURL).then(async response=>{
      if(!response.ok)throw new Error('素材读取失败。');
      const blob=await response.blob();
      if(blob.type==='image/png')return blob;
      if(!blob.type.startsWith('image/'))throw new Error('复制视频文件请使用子牧工作台桌面版。');
      const bitmap=await createImageBitmap(blob),canvas=document.createElement('canvas');
      canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);bitmap.close();
      return new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('图片复制失败。')),'image/png'));
    });
  }
  function encodedImage(blob){
    if(blob.size>120*1024*1024)throw new Error('图片过大，请降低图片尺寸后再复制。');
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(String(reader.result).split(',')[1]);
      reader.onerror=reader.onabort=()=>reject(new Error('图片读取失败，请重试。'));
      reader.readAsDataURL(blob);
    });
  }
  async function operate(operation,target){
    const native=window.webkit?.messageHandlers?.workbenchFiles;
    if(native&&!target.url&&['copy','download'].includes(operation)){
      const blob=await pngBlob(target);
      const result=await native.postMessage({action:'renderedImage',operation,name:target.name||'素材.png',data:await encodedImage(blob)});
      if(result?.cancelled)return;
      report(operation==='copy'?'素材已复制到剪贴板。':'素材已保存。');return;
    }
    if(operation==='copy'){
      if(!navigator.clipboard?.write||typeof ClipboardItem==='undefined')throw new Error('复制素材请使用子牧工作台桌面版。');
      await navigator.clipboard.write([new ClipboardItem({'image/png':pngBlob(target)})]);
      report('素材已复制。');return;
    }
    if(operation==='download'){
      const a=document.createElement('a');
      a.href=target.url?'/media/download?url='+encodeURIComponent(target.url):target.previewURL;
      a.download=target.name||'';document.body.appendChild(a);a.click();a.remove();return;
    }
    if(!target.url)throw new Error('这张临时预览尚未关联本地文件，请在桌面版重新选择原图。');
    const response=await fetch('/api/bootstrap');if(!response.ok)throw new Error('本地后台暂时不可用。');
    const boot=await response.json();
    const result=await fetch('/api/media/reveal',{method:'POST',headers:{'Content-Type':'application/json','X-Workbench-Token':boot.csrf},body:JSON.stringify({url:target.url})});
    const data=await result.json();if(!result.ok)throw new Error(data.error||'无法定位素材。');
  }
  window.WorkbenchMediaMenu=Object.freeze({
    async perform(token,operation){
      const target=pendingTargets.get(token);pendingTargets.delete(token);
      if(!target||!['copy','download'].includes(operation))throw new Error('素材菜单已失效，请重新右键选择。');
      try{await operate(operation,target);}catch(error){report(error.message||'素材操作失败，请重试。',true);}
      return true;
    }
  });
  function fallbackMenu(event,target){
    dismiss();selection=target;opener=document.activeElement;
    popup=document.createElement('div');popup.setAttribute('role','menu');popup.setAttribute('aria-label','素材操作');
    popup.style.cssText='position:fixed;inset:auto;margin:0;padding:6px;min-width:170px;border:1px solid #cfc4ad;border-radius:10px;background:#f7f1e5;box-shadow:0 10px 28px #302a1f2b;z-index:2147483647;';
    for(const [operation,label] of Object.entries(labels)){
      const button=document.createElement('button');button.type='button';button.setAttribute('role','menuitem');button.textContent=label;
      button.style.cssText='display:block;width:100%;min-height:36px;padding:7px 12px;border:0;border-radius:6px;background:transparent;color:#302f29;font:14px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;text-align:left;';
      const highlight=()=>{button.style.background='#d96452';button.style.color='#fff';};
      const reset=()=>{button.style.background='transparent';button.style.color='#302f29';};
      button.addEventListener('focus',highlight);button.addEventListener('blur',reset);
      button.addEventListener('mouseenter',()=>button.focus());
      button.addEventListener('click',e=>{e.stopPropagation();const captured=selection;dismiss();operate(operation,captured).catch(error=>report(error.message,true));});
      popup.appendChild(button);
    }
    const topLayer=typeof popup.showPopover==='function';
    if(topLayer)popup.setAttribute('popover','manual');
    const host=topLayer?document.body:document.querySelector('dialog[open]')||document.body;
    host.appendChild(popup);if(topLayer)popup.showPopover();
    const box=popup.getBoundingClientRect();
    popup.style.left=Math.max(8,Math.min(event.clientX,innerWidth-box.width-8))+'px';
    popup.style.top=Math.max(8,Math.min(event.clientY,innerHeight-box.height-8))+'px';
    popup.firstElementChild.focus({preventScroll:true});
  }
  document.addEventListener('contextmenu',event=>{
    const target=targetFor(event.target);if(!target)return;
    // Cancel WebKit's built-in menu synchronously, before asking the native app to show ours.
    event.preventDefault();event.stopImmediatePropagation();dismiss();
    const native=window.webkit?.messageHandlers?.workbenchFiles;
    if(native){
      const generated=!target.url,token=generated?crypto.randomUUID():null;
      pendingTargets.clear();if(token)pendingTargets.set(token,target);
      native.postMessage({action:'mediaMenu',...(target.url?{url:target.url}:{}),...(token?{previewToken:token}:{})})
        .catch(error=>{if(token)pendingTargets.delete(token);report(error.message||'素材菜单未能打开。',true);});
    }else fallbackMenu(event,target);
  },true);
  document.addEventListener('pointerdown',event=>{if(popup&&!popup.contains(event.target))dismiss();},true);
  document.addEventListener('keydown',event=>{
    if(!popup)return;
    if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();dismiss(true);return;}
    if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
      event.preventDefault();const buttons=[...popup.children],index=buttons.indexOf(document.activeElement);
      const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;
      buttons[next].focus();
    }else if(event.key==='Tab')dismiss();
  },true);
  addEventListener('blur',()=>dismiss());addEventListener('resize',()=>dismiss());
  addEventListener('scroll',event=>{if(popup&&!popup.contains(event.target))dismiss();},true);
})();
