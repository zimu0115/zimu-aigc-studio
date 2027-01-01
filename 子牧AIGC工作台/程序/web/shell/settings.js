'use strict'
// 全局设置和首次使用引导：同一个弹层里的两张卡片。所有选择都和左下角、任务栏共用同一份，这里只是另一个入口。
{
 const PAGES=[['look','通用','sliders'],['ai','AI 模型','spark'],['quota','额度总览','quota'],['deck','在线画布','play'],['api','本地连接 API','link'],['kit','部署与预登录','box'],['new','更新','up']].filter(([k])=>!SOLO||k!=='deck'&&k!=='api'),LEVEL={must:'必需',good:'推荐',more:'可选'}
 let at='look',decks=null,joining='',rows=null,news=null,busyCheck=false,mode='',step=0,chosen=new Set(SOLO?['agy','codex']:['agy','libtv','codex']),mac=null,fails={},notes={},installing=false,turn=0;const wanted=new Set()
 const layer=$('#settings'),live=()=>!layer.hidden
 const long=(op,body,note)=>waitFor('kit/'+op,body,note)
 const line=(name,sub,right='',id='')=>`<div class="setLine"${id?` data-line="${id}"`:''}><div><b>${esc(name)}</b><small>${sub}</small></div>${right}</div>`
 const seg=(act,list,now,label)=>`<div class="zSeg${list.length>4?' many':''}${list.length%4===1?' three':''}" role="radiogroup" aria-label="${esc(label)}">${list.map(([k,n,off])=>`<button role="radio" data-set="${act}:${esc(k)}" aria-checked="${k===now}"${off?' disabled title="还没有安装"':''}>${esc(n)}</button>`).join('')}</div>`
 const flip=(act,on,label)=>`<button class="setSwitch" role="switch" aria-label="${esc(label)}" aria-checked="${!!on}" data-set="${act}"></button>`
 const STAR='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>';let starred=null,starAsked=false
 // 打星：放在更新页右上角，星数写在按钮上。点了以后要说的话在下面一行
 const starBtn=a=>!a.repo?'':`<button class="starBtn${starred?.done?' on':''}" data-set="star"${starred?.done?' disabled':''} title="用你自己的 GitHub 账号，给这个项目加一颗星">${STAR}<span>${starred?.done?'已打星':'打星'}</span>${a.stars!=null?'<i>'+a.stars+'</i>':''}</button>`
 const starSay=()=>!starred?'':`<p class="starSay">${starred.done?'谢谢！用的是'+(starred.who?' '+esc(starred.who)+' 这个':'你的')+' GitHub 账号。':'网页打开了，点网页右上角的 Star 就好；没登录 GitHub 的要先登录。回到这里，星数会跟着变。'}</p>`
 const btn=(act,text,more='')=>`<button${more||' class="soft"'} data-set="${act}">${text}</button>`,tone=(text,k='')=>`<em class="${k}">${esc(text)}</em>`,h=(t,sub='')=>`<h3>${t}${sub?'<small>'+sub+'</small>':''}</h3>`

 // ---- 六页 ----
 // 标志：公司和模型的在 web/logo，工作台认识的才有；没有的用名字第一个字
 const LOGO=[[/^agy|gemini|nano|banana/i,'gemini'],[/codex|gpt|image/i,'codex'],[/libtv/i,'libtv'],[/pins/,'pinterest'],[/montage/,'montage'],[/remotion/,'remotion'],[/seedance/i,'seedance'],[/kling|可灵/i,'kling'],[/happywan/i,'happywan'],[/horse/i,'happyhorse'],[/^wan|万相/i,'wan'],[/magi/i,'magi'],[/^trae|doubao|豆包/i,'doubao'],[/^kimi/i,'kimi'],[/^buddy|deepseek/i,'deepseek'],[/^jimeng|即梦|seedream/i,'jimeng'],[/minimax|海螺/i,'hailuo'],[/vidu/i,'vidu'],[/pixverse/i,'pixverse']]
 for(const n of ['gemini','codex','doubao','kimi','deepseek','jimeng','libtv','seedance','kling','happywan','happyhorse','wan','magi'])(new Image).src='/logo/'+n+'.png' // 先取好，打开设置时标志立刻就有
 const mark=(id,name='')=>{const k=LOGO.find(([t])=>t.test(id))?.[1];return k?`<img class="deckLogo" alt="" src="/logo/${k}.png">`:`<i class="deckLogo word">${esc((name||id).slice(0,1).toUpperCase())}</i>`}
 const state=(text,k='')=>`<em class="setState ${k}">${esc(text)}</em>`,tick=`<i class="tick">${ico('check')}</i>`
 // 选用哪个：一家一块，带标志。list 每项是 [选项, 名字, 不能选, 小字]
 // off 是还不能用的原因：点了直接带去装好、连好，不放点不动的块
 const tiles=(act,list,now,label,cls='',paid=true)=>`<div class="tiles ${cls}" role="radiogroup" aria-label="${esc(label)}">${list.map(([k,n,off,sub])=>`<button role="radio" data-set="${off?'page:kit':act+':'+esc(k)}" aria-checked="${k===now}"${off?' class="off" title="点一下去'+(off==='未连接'?'连接':'安装')+'"':''}>${paid&&!off?zimuQuota.wrap(k,mark(k==='nano'?'agy':k,n)):mark(k==='nano'?'agy':k,n)}<span><b>${esc(n)}</b>${off||sub?'<small'+(paid&&!off&&zimuQuota.low(zimuQuota.row(k))?' class="low"':'')+'>'+esc(off||paid&&zimuQuota.brief(zimuQuota.row(k),true)||sub)+'</small>':''}</span>${off?'<i class="go">'+ico('right')+'</i>':tick}</button>`).join('')}</div>`
 const job=(name,sub,model,body,cls='',rank='')=>`<section class="setBox2 ${cls}"><header><div><b>${esc(name)}${rank?zimuRank.button(rank):''}</b><small>${esc(sub)}</small></div>${model?`<em title="${esc(model)}">${esc(model)}</em>`:''}</header>${body}</section>`
 // 外观的三张小窗口图
 const pane=d=>`<rect width="180" height="112" fill="${d?'#33343c':'#dcdde4'}"/><rect x="22" y="20" width="158" height="92" rx="9" fill="${d?'#1c1c20':'#fff'}"/><path d="M22 29a9 9 0 0 1 9-9h33v92H22z" fill="${d?'#26272d':'#f3f3f6'}"/>${[34,48,62].map((y,n)=>`<rect x="31" y="${y}" width="${[24,18,21][n]}" height="5" rx="2.500" fill="${d?'#4c4d56':'#d3d4db'}"/>`).join('')}<rect x="76" y="33" width="46" height="8" rx="4" fill="${d?'#f5f5f7':'#1d1d1f'}"/><rect x="76" y="50" width="84" height="26" rx="5" fill="${d?'#2f3037':'#eeeef2'}"/><rect x="76" y="86" width="34" height="12" rx="6" fill="${d?'#f5f5f7':'#111113'}"/>`
 const LOOKS=[['auto','跟随系统',pane(false)+`<g clip-path="url(#setHalf)">${pane(true)}</g><clipPath id="setHalf"><path d="M104 0H180V112H76z"/></clipPath>`],['light','浅色',pane(false)],['dark','深色',pane(true)]]
 const FOLDER='<svg class="setFolder" viewBox="0 0 96 78" aria-hidden="true"><defs><linearGradient id="setF" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--f1)"/><stop offset="1" stop-color="var(--f2)"/></linearGradient></defs><path d="M6 17q0-8 8-8h18q4 0 6.500 3l3 3.500H82q8 0 8 8V62q0 8-8 8H14q-8 0-8-8z" fill="var(--f3)"/><g fill="var(--f4)" stroke="var(--f5)" stroke-width=".8"><rect x="17" y="13" width="50" height="34" rx="4" transform="rotate(-4 42 30)"/><rect x="28" y="15" width="50" height="34" rx="4" transform="rotate(3 53 32)"/></g><path d="M6 34q0-6 6-6h72q6 0 6 6v28q0 8-8 8H14q-8 0-8-8z" fill="url(#setF)"/><path d="M8 33.500q.6-4.500 5-4.500h70q4.400 0 5 4.500" fill="none" stroke="var(--f4)" stroke-opacity=".7"/></svg>'
 const DRAW={
  look:()=>h('外观')+`<div class="looks" role="radiogroup" aria-label="外观">${LOOKS.map(([k,n,art])=>`<button role="radio" data-set="look:${k}" aria-checked="${k===look}"><svg viewBox="0 0 180 112" aria-hidden="true">${art}</svg><b>${n}</b>${tick}</button>`).join('')}</div>`
   +h('成果文件夹')+`<section class="setBox2 place">${FOLDER}<div><b>${where.ok===false?'暂时找不到这个文件夹':db.items.length?'全部 '+db.items.length+' 个项目都在这里':'做好的东西都放在这里'}</b><small>${esc(where.rootShow)}</small>${where.ok===false?'<i>如果在移动硬盘上，请先插上</i>':where.behind?'<i>有 '+where.behind+' 个项目的旧文件还留在原来的位置</i>':''}${where.away?'<i class="mild">另有 '+where.away+' 个项目单独放在外面，不跟着搬</i>':''}</div><footer>${where.behind?btn('bring','搬到一起'):''}${where.custom?btn('unplace','恢复默认'):''}${btn('place','更改位置')}${btn('folder','打开')}</footer></section>`,
  async ai(){
   const [talk,rest]=await Promise.all([ask('shell/ai',{step:'talk'}),ask('shell/ai')]),names=r=>['agy','codex','trae','kimi','buddy'].map(k=>r.all.find(x=>x.key===k)).filter(Boolean).map(x=>[x.key,x.name,x.here?'':'未安装',x.via]),draw=page('asset')?.draw?.(),jm=(decks||[]).find(d=>d.id==='jimeng'),here=k=>rest.all.find(x=>x.key===k)?.here,video=SOLO?null:await post('writeFor',null).catch(()=>null)
   const image=draw?job('资产图片','人物、场景、道具',draw.show,tiles('draw',draw.all.map(([k,n])=>[k,n,k==='jimeng'?jm?.connected?'':'未连接':k==='libtv'?rows?.some(r=>r.id==='libtv'&&!r.here)?'未安装':'':here(k==='nano'?'agy':k)?'':'未安装',{nano:'谷歌账号',codex:'ChatGPT 账号',jimeng:'Seedream',libtv:'多家模型'}[k]]),draw.now,'资产图片用哪个画'),'','draw'):''
   const foot='<p class="setNote">用的都是你自己账号里的额度，不按次另外收费。标志外面那一圈就是还剩多少，指一下看详情。具体型号在每一页左下角选。</p>'
   if(SOLO)return `<div class="jobs one">${job('写文字','写设定、长相方向、提示词',rest.show,tiles('rest',names(rest),rest.now,'写文字用哪个 AI','three'),'','rest')}${image}</div>`+foot
   const rough=rest.roughs.find(x=>x.key===rest.rough)?.name.split(' · ').pop()
   return `<div class="jobs">${job('剧本和分镜','讨论剧本、转换分镜',talk.talk,tiles('talk',names(talk),talk.now,'剧本和分镜用哪个 AI','three'),'','talk')}${image}</div>`
    +job('视频提示词','按哪个模型的写法来写，确认前还能改','',video?tiles('write',video.all.map(([m,n,good])=>[m,n,false,good]),video.now,'提示词按哪个模型写','three',false):'<p class="setNote">视频页还在打开，稍等再看</p>','wide','film')
    +`<div class="jobs last">${job('其他文字','处理文字、调色、写提示词',rest.show,tiles('rest',names(rest),rest.now,'其他文字用哪个 AI','three'),'','rest')}${job('预演分镜','画黑白草稿',rough,tiles('rough',rest.roughs.map(x=>[x.key,x.key==='codex'?'Codex':'Gemini',here(x.key)?'':'未安装',rest.all.find(y=>y.key===x.key)?.via]).reverse(),rest.rough,'预演分镜用哪个画','solo'),'','rough')}</div>`+foot
  },
  quota:()=>zimuQuota.overview(h),
  deck:()=>!decks?'<div class="setWait"><div class="ring"></div>正在读取</div>'
   :h('能直接生成','连好一个就够，勾上的会出现在视频页')+'<div class="decks">'+decks.filter(d=>!d.soon).map(deckCard).join('')+'</div>'
    +h('先连上账号','生成还没接通，接通后会移到上面')+'<div class="decks two">'+decks.filter(d=>d.soon&&d.main).map(d=>soonCard(d)).join('')+'</div><div class="decks mini">'+decks.filter(d=>d.soon&&!d.main).map(d=>soonCard(d,true)).join('')+'</div>',
  api:()=>`<section class="setBox2 api"><div class="apiFlow" aria-hidden="true"><span>${ico('lock')}</span><i></i><img class="deckLogo" alt="" src="/logo/ark.png"><i></i><img class="deckLogo" alt="" src="/logo/seedance.png"></div><b>火山方舟 · Seedance</b><small>用自己的密钥直接生成视频，不走在线画布</small>${rows?`${state(rows.ark?'已填写':'未填写',rows.ark?'ok':'')}<button class="${rows.ark?'soft':'ink'}" data-set="ark">${rows.ark?'修改密钥':'填写密钥'}</button>`:''}</section>`
    +`<div class="facts">${[['check','选填','连好了在线画布，就不用填'],['tag','按用量计费','火山方舟收费，不花画布积分'],['lock','只存在本机','密钥保存在你自己的电脑里']].map(([i,t,p])=>`<div>${ico(i)}<b>${t}</b><small>${p}</small></div>`).join('')}</div><p class="setNote">填好后，在视频页左下角「在哪里生成」里切换。</p>`,
  kit:()=>{
   if(!rows)return '<div class="setWait"><div class="ring"></div>正在检查</div>'
   const of=(...ids)=>ids.map(id=>rows.find(r=>r.id===id)).filter(Boolean).map(kitCard).join(''),jm=decks?.find(d=>d.id==='jimeng'),rest=rows.filter(r=>!r.ai&&r.id!=='libtv').map(r=>r.id)
   return h('写文字的 AI','装好登录一家就能用，花的是你账号里的额度')+'<div class="kits">'+of('agy','codex','trae','kimi','buddy')+'</div>'+h('画图和视频')+'<div class="kits">'+(jm?seedCard(jm):'')+of('libtv')+'</div>'+h('其他工具')+'<div class="kits">'+of(...rest)+'</div>'
    +`<section class="setBox2 own"><img class="deckLogo" alt="" src="/shell/zimu-logo.png"><div><b>工作台自带</b><small>运行环境、高清超分模型、提示词写法</small></div>${state('正常','ok')}</section>`
  },
  new:()=>{
   const a=news?.app;if(!a)return '<div class="setWait"><div class="ring"></div>正在读取</div>'
   if(a.repo&&a.stars==null&&!starAsked){starAsked=true;ask('kit/stars').then(n=>{if(n!=null&&news?.app){news.app.stars=n;if(mode==='set'&&at==='new')paintSet()}}).catch(()=>{})}
   const n=todo()-(a.has||a.ready?1:0),box=(...l)=>'<div class="setGroup">'+l.join('')+'</div>'
   return newsCard(a)+box(line('自动检查新版本','每天一次，也可以点右下角「全局检测」',flip('autoCheck',a.autoCheck,'自动检查新版本')),line('自动下载新版本','点「重启更新」才会换',flip('autoDownload',a.autoDownload,'自动下载新版本')))
    +box(line('AI 软件和账号','在「部署与预登录」里更新',busyCheck?state('正在检测'):!rows?state('正在读取'):n>0?state('有 '+n+' 项要处理',newKit()?'new':'no')+btn('page:kit','查看'):state('正常','ok')),
     line('项目主页',a.home?esc(a.home):'发布到 GitHub 后显示在这里',a.home?btn('home','打开'):tone('暂时空着')))
  }
 }
 function kitCard(r){
  const run=notes[r.id]||r.busy,fail=fails[r.id],info=[r.version?esc(r.version):r.here?'':'约 '+r.size+' MB'].filter(Boolean).join('')
  const [say,acts]=run?[state(run),btn('stop:'+r.id,'停止')]:!r.here?[state('未安装'),(fail?btn('site:'+r.id,'官网'):'')+btn('install:'+r.id,fail?'重试':'安装')]
   :[r.login===false?state('未登录','no'):!r.account?state('可以用了','ok'):r.login?state('已登录','ok'):state('没查到登录状态'),(r.latest?btn('update:'+r.id,'更新到 '+esc(r.latest),' class="soft fresh"'):'')+(fail?btn('site:'+r.id,'官网'):'')+(r.login===false||r.account&&!r.login?btn('login:'+r.id,'去登录'):r.id==='pins'?btn('logout:pins','退出'):'')]
  return `<section class="setBox2 kit"><header>${mark(r.id,r.name)}<div><b>${esc(r.name)}</b><small>${esc(r.use)}</small></div><em>${level(r)}</em></header>${run?'<div class="setTrack"><i></i></div>':''}${fail?'<p>'+esc(fail)+'</p>':''}<footer>${say}${info?'<small>'+info+'</small>':''}<div class="acts">${acts}</div></footer></section>`
 }
 // 即梦：资产图片用里面的 Seedream，视频也能用；和「在线画布」里是同一个连接
 function seedCard(d){
  const wait=d.waiting||joining===d.id,[say,act]=d.doing?[state(d.doing),'']:wait?[state('等你在网页上点同意'),btn('deckJoin:'+d.id,'重新打开')]:d.connected?[state('已连接','ok'),btn('deckLeave:'+d.id,'断开')]:[state('未连接'),btn('deckJoin:'+d.id,'连接')]
  return `<section class="setBox2 kit"><header>${logo(d)}<div><b>即梦</b><small>用 Seedream 画资产图片${SOLO?'':'，也做视频'}</small></div><em>${LEVEL.more}</em></header>${d.error&&!d.connected?'<p>'+esc(d.error)+'</p>':''}<footer>${say}<small>${d.connected&&d.credits!=null?'剩余积分 '+Math.floor(d.credits):d.connected?'':'约 '+d.size+' MB'}</small><div class="acts">${act}</div></footer></section>`
 }
 const pickBox=(act,on,name,off='')=>`<button class="setBox" role="checkbox" aria-label="${esc(name)}" aria-checked="${!!on}" data-set="${act}"${off}>${ico('check')}</button>`
 // 一个平台一行：左边勾选，右边连接。LibTV 走它自己的登录，其他的在网页上点一次同意
 const logo=d=>`<img class="deckLogo" alt="" src="/logo/${d.id}.png">`
 // 能先连上、生成还没接通的：只有连接，没有勾选框。常用四家一键连接，要装小工具的后台自己装
 const joinRight=(d,go)=>d.doing?tone(esc(d.doing)):d.waiting||joining===d.id?tone('等你在网页上点同意')+btn('deckJoin:'+d.id,'重新打开'):d.connected?tone(go?'已连接':'已连接 · 还不能生成',go?'ok':'')+(go?'':btn('deckLeave:'+d.id,'断开')):btn('deckJoin:'+d.id,go||(d.main?'一键连接':'连接'))
 const how=d=>d.size?'点一下自动装约 '+d.size+' MB 的官方小工具，再在网页上点同意':'不用装软件，网页上点同意就行'
 function soonCard(d,mini){
  const wait=d.waiting||joining===d.id,say=d.doing||(wait?mini?'等你同意':'等你在网页上点同意':d.connected?mini?'已连接':'已连接，还不能生成':'')
  const act=d.doing?'':wait?btn('deckJoin:'+d.id,'重新打开'):d.connected?btn('deckLeave:'+d.id,'断开'):btn('deckJoin:'+d.id,mini?'连接':'一键连接')
  return `<section class="setBox2 deck row" title="${esc(d.note+' · '+how(d))}">${logo(d)}<div><b>${esc(d.name)}</b>${say?state(say,d.connected?'ok':''):mini?'':`<small>${esc(d.note)}${d.size?'<br>会装约 '+d.size+' MB 的官方小工具':''}</small>`}</div>${act}${d.error&&!d.connected?'<p>'+esc(d.error)+'</p>':''}</section>`
 }
 function deckCard(d){
  const kit=d.id==='libtv'?rows?.find(r=>r.id==='libtv'):null,wait=d.waiting||joining===d.id
  const sub=d.id==='libtv'?'视频、声音、资产图片':d.connected?esc([d.member,d.credits==null?'':'剩余'+d.paid+' '+Math.floor(d.credits)].filter(Boolean).join(' · ')||'视频'):d.size?'视频 · 会装约 '+d.size+' MB 的官方小工具':'视频 · 不用装软件'
  const [say,act]=d.id==='libtv'?(!kit?['','']:!kit.here?[state('未安装'),btn('page:kit','去安装')]:kit.login?[state('已登录','ok'),'']:[state('未登录','no'),btn('login:libtv','去登录')])
   :d.doing?[state(d.doing),'']:wait?[state('等你在网页上点同意'),btn('deckJoin:'+d.id,'重新打开')]:d.connected?[state('已连接','ok'),btn('deckLeave:'+d.id,'断开')]:[state('未连接'),btn('deckJoin:'+d.id,d.size?'一键连接':'连接')]
  return `<section class="setBox2 deck${d.on?' on':''}"><header>${logo(d)}${pickBox('deckPick:'+d.id,d.on,d.name)}</header><b>${esc(d.name)}</b><small>${sub}</small>${d.error&&!d.connected?'<p>'+esc(d.error)+'</p>':''}<footer>${say}<div class="acts">${act}</div></footer></section>`
 }
 const deckAsk=(op,id,on)=>ask('kit/canvas',{do:op,id,on})
 async function readDecks(){decks=await deckAsk('rows');if(SOLO)decks=decks.filter(d=>d.id==='jimeng');return decks}
 const deckTell=()=>post('decks',decks).catch(()=>{}) // 视频页跟着变
 async function deckJoin(id){
  delete fails[id];joining=id;paint3();try{await deckAsk('connect',id)}catch(e){joining='';paint3();throw e}
  for(let i=0;i<300&&joining===id;i++){await sleep(2000);await readDecks().catch(()=>{});const d=decks?.find(d=>d.id===id);if(d&&!d.waiting){joining='';if(d.connected){await deckAsk('info',id).catch(fail);if(!d.on&&!d.soon)decks=await deckAsk('pick',id,true);await readDecks();deckTell();toast(d.name+(d.soon?' 连上了，生成还没接通':' 连好了'))}break}paint3()}
  paint3()
 }
 const paint3=()=>mode==='guide'?paintGuide():['deck','kit','ai'].includes(at)?paintSet():0
 // 写文字的 AI 有一家能用就够，别家没装不算事
 const anyAI=()=>rows?.some(r=>r.ai&&r.here&&r.login)
 const todo=()=>(rows||[]).filter(r=>r.latest||r.need!=='more'&&(!r.here&&!(r.ai&&anyAI())||r.here&&r.login===false)&&(r.id!=='libtv'||!decks||decks.find(d=>d.id==='libtv')?.on)).length+(news?.app?.has||news?.app?.ready?1:0)
 // 更新说明：第一段是一句话概括，「### 新增」这样的小标题分组，「- 标题：说明」一条一条；结尾写（仅 Windows）或（仅 Mac）的只给那边看，--- 以后是下载说明，不显示
 let ownOpen=false
 const newsList=(md,win)=>{const lead=[],groups=[];for(let t of String(md||'').split(/\n-{3,}\s*\n/)[0].split(/\r?\n/)){t=t.trim().replace(/\*\*/g,'');if(!t)continue
   const g=t.match(/^#{1,4}\s*(.+)/),i=t.match(/^[-*]\s+(.+)/);if(g){groups.push([g[1],[]]);continue}
   let s=i?i[1]:t;const only=s.match(/（仅 ?(Windows|Mac)）$/);if(only){if((only[1]==='Windows')!==!!win)continue;s=s.slice(0,only.index)}
   if(!groups.length)lead.push(s);else groups.at(-1)[1].push(s)}
  const item=s=>{const m=s.match(/^([^：，。]{2,12})：(.+)$/);return '<li>'+(m?'<b>'+esc(m[1])+'</b>'+esc(m[2]):esc(s))+'</li>'}
  return (lead.length?`<p class="newsLead">${esc(lead.join(' '))}</p>`:'')+groups.filter(g=>g[1].length).map(([n,l])=>`<section><h4>${esc(n)}<i>${l.length}</i></h4><ul>${l.map(item).join('')}</ul></section>`).join('')}
 const day=t=>{const m=String(t||'').match(/^\d+-(\d+)-(\d+)/);return m?+m[1]+' 月 '+ +m[2]+' 日发布':''}
 // 照系统「软件更新」的样子：图标、版本、大小在上，说明在中间，通栏大按钮在底下，小字放卡片外面
 const newsCard=a=>{
  const fresh=a.has||a.ready,v=fresh?a.ready||a.latest:a.version,t=a.checked?new Date(a.checked*1000).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'',pct=notes.app?.match(/(\d+)%/)?.[1]
  const head=(b,...l)=>`<header><img src="/shell/zimu-logo.png" alt=""><div><strong${fresh?' class="fresh"':''}>子牧AIGC工作台 ${esc(v)}</strong>${l.filter(Boolean).map((x,i)=>`<small${i||!b?'':' class="big"'}>${x}</small>`).join('')}</div>${starBtn(a)}</header>${starSay()}`
  if(!fresh)return `<div class="newsCard">${head(false,busyCheck?'正在检测新版本':esc(a.error)||(!a.repo?'还没有发布地址':a.checked?'已是最新版':'还没有检查过新版本'),t&&!busyCheck?'上次检测：'+t:'')}${a.own?(ownOpen?newsList(a.own,a.win):'')+`<button class="newsMore" data-set="own">${ownOpen?'收起':'这一版更新了什么'}</button>`:''}</div>`
  const go=notes.app?`<button class="ink newsGo" disabled style="--p:${pct||0}%">${esc(notes.app)}</button>`:a.ready?'<button class="ink newsGo" data-set="apply">重启更新</button>':'<button class="ink newsGo" data-set="download">下载新版</button>'
  return `<div class="newsCard">${head(true,a.size?(a.size/1048576).toFixed(1)+' MB':'',['从 '+esc(a.version)+' 更新',day(a.date)].filter(Boolean).join(' · '))}${newsList(a.notes,a.win)}<div class="newsActs">${go}<button class="newsLater" data-set="close">稍后</button></div></div><p class="newsFoot">更新时软件会自动关掉再打开。更新前会先备份项目，有任务在做时不会重启；万一新版打不开，会自动退回 ${esc(a.version)}。</p>`}
 async function paintSet(){
  if(mode!=='set')return;const mine=++turn,el=$('#setBody')
  for(const b of layer.querySelectorAll('[data-page]'))b.setAttribute('aria-selected',b.dataset.page===at)
  const c=$('#setCheck');c.disabled=busyCheck;c.textContent=busyCheck?'正在检测':'全局检测'
  dot();$('#setTitle').textContent=PAGES.find(p=>p[0]===at)[1]
  let html;try{html=await DRAW[at]()}catch(e){html='<div class="setWait">'+esc(e.message)+'</div>'}
  if(mine!==turn||mode!=='set'||!el.isConnected||el._html===html)return
  el._html=html;if(el.dataset.at===at){const t=document.createElement('div');t.innerHTML=html;blend(el,t)}else{el.dataset.at=at;el.innerHTML=html;el.scrollTop=0}
 }
 // 同一页重画：一样的留着不动，只换变了的字和状态
 function blend(a,b){
  const want=[...b.childNodes];[...a.childNodes].slice(want.length).forEach(n=>n.remove())
  want.forEach((n,i)=>{
   const o=a.childNodes[i];if(!o)return a.append(n);if(o.nodeName!==n.nodeName||o.className?.baseVal===undefined&&o.className!==n.className&&!/^(setBox2 deck|setState|starBtn)/.test(n.className||''))return o.replaceWith(n)
   if(o.nodeType!==1){if(o.data!==n.data)o.data=n.data;return}
   for(const x of [...o.attributes])if(!n.hasAttribute(x.name))o.removeAttribute(x.name)
   for(const x of n.attributes)if(o.getAttribute(x.name)!==x.value)o.setAttribute(x.name,x.value)
   blend(o,n)
  })
 }
 async function readRows(force){const [r,ark]=await Promise.all([ask('kit/rows',{force}),ask('kit/ark')]);rows=r;rows.ark=ark;return r}
 async function readNews(){news=await ask('kit/news');dot();return news}
 const newApp=()=>!!(news?.app?.ready||news?.app?.has),newKit=()=>rows?rows.some(r=>r.latest):!!news?.kits
 // 小蓝点＝有新版可以更新：齿轮、左边栏、卡片和按钮上是同一个意思
 const dot=()=>{
  $('#gear').classList.toggle('new',newApp()||newKit())
  for(const [k,on] of [['new',newApp()],['kit',newKit()]]){const b=layer.querySelector(`[data-page=${k}]`);if(b){b.classList.toggle('fresh',on);on?b.title='有新版可以更新':b.removeAttribute('title')}}
 }

 // ---- 打开、关闭 ----
 function show(m){
  closePanels();mode=m;layer.hidden=false;for(const e of [$('#bar'),$('#views')])e.inert=true
  layer.innerHTML=m==='set'?`<section class="setCard set" role="dialog" aria-modal="true" aria-label="全局设置" tabindex="-1"><header><h2>全局设置</h2><strong id="setTitle"></strong><button class="setX" data-set="close" aria-label="关闭">${ico('close')}</button></header><aside><nav role="tablist">${PAGES.map(([k,n,i])=>`<button role="tab" data-page="${k}">${ico(i)}${n}</button>`).join('')}</nav><div class="setBy"><small>联合开发者</small><b>@子牧🪵</b><b>@大冰🧊</b></div><button class="setGuide" data-set="guide">${ico('doc')}首次使用引导</button></aside><div id="setBody"></div><footer><button class="soft" id="setCheck" data-set="check" title="检测软件、账号和新版本，不花积分">全局检测</button><button class="ink" data-set="close">确认</button></footer></section>`
   :`<section class="setCard guide" role="dialog" aria-modal="true" aria-label="首次使用引导" tabindex="-1"><ol class="setSteps"></ol><div id="setBody"></div><footer><button class="soft" data-set="back">上一步</button><span id="setWhen"></span><button class="soft" data-set="later">以后再说</button><button class="ink" data-set="next"></button></footer></section>`
  layer.firstElementChild.focus({preventScroll:true});regions()
 }
 // 第一次用：引导必须走完，没有「以后再说」。登录和安装没成的照样能往下走，不会卡死
 let forced=false,passed=null
 async function first(){news??=await ask('kit/news').catch(()=>null);if(news?.guided)return;forced=true;openGuide().catch(fail);await new Promise(r=>passed=r);forced=false}
 // 一个项目都没有：先起名字，再看放在哪。没有关闭按钮，按 Esc、点空白都关不掉
 let made=null
 // 场记板：四张渲好的 3D 图轮着显示，就是打板动作
 async function clap(open){for(const a of open?[0,4,10,17]:[10,4,0,4,0]){layer.querySelectorAll('.slate img').forEach(i=>i.classList.toggle('on',+i.dataset.a===a));await new Promise(r=>setTimeout(r,open?55:32))}}
 function start(){
  closePanels();mode='start';layer.hidden=false;for(const e of [$('#bar'),$('#views')])e.inert=true
  const d=new Date(),day=d.getFullYear()+'.'+String(d.getMonth()+1).padStart(2,'0')+'.'+String(d.getDate()).padStart(2,'0')
  layer.innerHTML=`<section class="setCard start" role="dialog" aria-modal="true" aria-label="新建项目" tabindex="-1"><div class="startForm"><img src="/shell/zimu-logo.png" alt=""><div class="startMain"><h2>新建项目</h2><p class="setLead">先给片子起个名字，以后随时能改。</p><label for="startName">项目名称</label><input id="startName" maxlength="50" autocomplete="off" spellcheck="false" placeholder="片子叫什么"><div id="startPlace"></div></div><footer><button class="ink" data-set="startGo" disabled>创建并进入</button>${lost().length?`<button class="soft" data-set="startLost">找回删掉的项目</button>`:''}</footer></div>
   <div class="startArt" aria-hidden="true"><div class="slate">${['','d-'].map(k=>[0,4,10,17].map(a=>`<img class="${k?'night':'day'}" data-a="${a}" src="/shell/slate-${k}${a}.webp" alt="">`).join('')).join('')}<div class="slateInk"><small>片名</small><b id="slateName">未命名</b><span>场<i>1</i></span><span>镜<i>1</i></span><span>次<i>1</i></span><p><em>子牧AIGC工作台</em><em>${day}</em></p></div></div></div></section>`
  const art=$('.startArt'),fit=()=>{if(!art.isConnected)return size.disconnect();const s=Math.min(art.clientWidth*.86,art.clientHeight*.8,620);art.style.setProperty('--s',s+'px');art.style.setProperty('--k',s/1000)},size=new ResizeObserver(fit);size.observe(art);fit();clap(true)
  paintStart();regions();const i=$('#startName');i.focus();i.oninput=()=>{const v=i.value.trim();$('[data-set=startGo]').disabled=!v;$('#slateName').textContent=v||'未命名';$('#slateName').classList.toggle('on',!!v)}
  i.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();$('[data-set=startGo]').click()}} // 输入法选字时的回车不算
  return new Promise(r=>made=r)
 }
 const paintStart=()=>{const el=$('#startPlace');if(el)el.innerHTML=line('成果文件夹','全部项目都放在这里：'+esc(where.rootShow)+(where.ok===false?'<i>现在找不到这个文件夹。如果在移动硬盘上，请先插上，或换一个位置</i>':''),btn('startPlace','更改'))}
 function hide(){if(!live())return;passed?.();passed=null;layer.hidden=true;layer.innerHTML='';mode='';for(const e of [$('#bar'),$('#views')])e.inert=false;regions();views[seat(stage)]?.contentWindow?.focus()}
 async function openSet(p='look'){if(gating)return;at=PAGES.some(x=>x[0]===p)?p:'look';show('set');paintSet();zimuQuota.read();await Promise.all([readRows(),readNews(),readDecks()]).catch(fail);paintSet()}

 // ---- 首次使用引导：选择 → 安装 → 登录 → 完成 ----
 const must=r=>r.need==='must'&&!rows.some(x=>x.ai&&x.id!==r.id&&(x.here&&x.login||['trae','kimi','buddy'].includes(x.id)&&chosen.has(x.id))),level=r=>LEVEL[r.need==='must'&&!must(r)?'good':r.need] // 选了国内的 AI，就不强求 Gemini
 const mine=()=>(rows||[]).filter(r=>r.here||must(r)||(r.id==='libtv'&&!SOLO?decks?.find(d=>d.id==='libtv')?.on:chosen.has(r.id)))
 const kitRow=(r,name,...l)=>line(name,...l).replace('<div><b>',mark(r.id,r.name)+'<div><b>') // 首次引导的每一行也带标志
 const GUIDE=[
  ()=>['先看看要装什么',!rows||!mac?'正在检查这台电脑。':'至少要有一个写文字的 AI。选了豆包、Kimi 或 DeepSeek，Gemini 就可以不装。',!rows||!mac?'<div class="setWait"><div class="ring"></div>正在检查</div>':line('这台 Mac',esc(mac.text)+mac.bad.map(t=>'<i>'+esc(t)+'</i>').join('')+(mac.note?'<i class="mild">'+esc(mac.note)+'</i>':''),mac.ok?tone('可以用','ok'):btn('mac','再检查一次'))
    +[...rows].sort((a,b)=>!!b.ai-!!a.ai).filter(r=>SOLO||r.id!=='libtv').map(r=>`<div class="setLine"><button class="setBox" role="checkbox" aria-label="${esc(r.name)}" aria-checked="${r.here||must(r)||chosen.has(r.id)}" data-set="pick:${r.id}"${r.here||must(r)?' disabled':''}>${ico('check')}</button>${mark(r.id,r.name)}<div><b>${esc(r.name)}</b><small>${esc(r.use)}${r.here?'':' · 约 '+r.size+' MB'}</small></div>${tone(r.id==='pins'?'自带':r.here?'已安装':level(r),r.here?'ok':'')}</div>`).join('')
    +(decks&&!SOLO?h('用哪些在线画布生成视频（选填，可多选）')+decks.filter(d=>!d.soon).map(d=>{const kit=d.id==='libtv'&&rows.find(r=>r.id==='libtv');return `<div class="setLine">${pickBox('deckPick:'+d.id,d.on,d.name)}${logo(d)}<div><b>${esc(d.name)}</b><small>${kit?kit.here?'视频、声音和资产图片都能做':'视频、声音和资产图片都能做 · 约 '+kit.size+' MB':'下一步连接：'+how(d)}</small></div>${kit?.here?tone('已安装','ok'):tone('选填')}</div>`}).join('')+h('可以先连上的平台（生成还没接通）')+decks.filter(d=>d.main).map(d=>`<div class="setLine">${pickBox('want:'+d.id,d.connected||wanted.has(d.id),d.name,d.connected?' disabled':'')}${logo(d)}<div><b>${esc(d.name)}</b><small>${esc(d.note)} · ${how(d)}</small></div>${d.connected?tone('已连接','ok'):tone('选填')}</div>`).join('')+'<div class="deckMore">'+decks.filter(d=>d.soon&&!d.main).map(logo).join('')+'<span>更多平台，以后在设置里连</span></div>':''),'已经装过的会自动跳过',mine().every(r=>r.here)?'下一步':'开始安装'],
  ()=>[installing?'正在自动安装':mine().every(r=>r.here)?'都装好了':'还有几项没装好',installing?'不用管它，装好会自动进下一步。':mine().every(r=>r.here)?'下一步登录账号。':'可以点「重试」，也可以先往下走，以后再补。',mine().map(r=>kitRow(r,r.name,r.here?'可以用了':fails[r.id]?'<i>'+esc(fails[r.id])+'</i>':'从官方地址下载',r.here?tone('已装好','ok'):notes[r.id]?'<div class="setTrack"><i></i></div>'+tone(notes[r.id]):fails[r.id]?btn('site:'+r.id,'官网')+btn('install:'+r.id,'重试'):tone(installing?'等待':'还没装'))).join(''),installing?'可以先去用别的软件，不用等在这里':'',installing?'':'下一步'],
  ()=>['登录你的账号','只有这一步要你自己来。点「去登录」会打开官方页面，登录好这里自动变绿。',mine().filter(r=>r.here&&r.account).map(r=>kitRow(r,r.account,'给 '+esc(r.name.replace(/（.*/,''))+' 用'+(must(r)?'':' · 可以以后再登'),r.login?tone('已登录','ok'):btn('login:'+r.id,'去登录'))).join('')+(decks||[]).filter(d=>d.id!=='libtv'&&(d.on||d.main&&(d.connected||wanted.has(d.id)))).map(d=>line(d.name+' 账号',(d.soon?'先连上，生成还没接通':d.id==='jimeng'?SOLO?'画图用':'画图、生成视频用':'生成视频用')+' · 可以以后再连'+(d.error&&!d.connected?'<i>'+esc(d.error)+'</i>':''),joinRight(d,'去连接'))).join(''),'工作台看不到你的密码',!anyAI()?'先跳过，以后再登':'下一步'],
  ()=>{const lack=anyAI()?[]:mine().filter(r=>r.ai&&(!r.here||!r.login));return [lack.length?'还差一点':'都准备好了',lack.length?'差的这几项随时能补：点右上角的齿轮，进「部署与预登录」。':'以后想补装、换账号或更新，点右上角的齿轮。',mine().map(r=>kitRow(r,r.name,esc(r.use),r.here&&r.login!==false?tone('可以用了','ok'):r.here&&r.account?btn('login:'+r.id,'去登录'):tone(r.here?'未登录':'未安装','no'))).join('')+(notes.moved?'<p class="setNote">你还没有登录 Codex，这些活先交给 Gemini 做。以后想换，在设置的「AI 模型」里改。</p>':''),'检查没有花积分','开始使用']}
 ]
 function paintGuide(){
  if(mode!=='guide')return;const [title,lead,html,note,go]=GUIDE[step](),el=$('#setBody'),all=`<h2>${title}</h2><p class="setLead">${lead}</p>${html}`
  layer.querySelector('.setSteps').innerHTML=['选择','安装','登录','完成'].map((t,i)=>`<li${i===step?' aria-current="step"':i<step?' class="done"':''}>${i+1} ${t}</li>`).join('')
  if(el._html!==all){el._html=all;el.innerHTML=all}
  $('#setWhen').textContent=note;const b=layer.querySelector('[data-set=next]');b.textContent=go;b.hidden=!go;b.disabled=!rows||!mac&&step===0;layer.querySelector('[data-set=back]').style.visibility=step&&!installing?'':'hidden';layer.querySelector('[data-set=later]').hidden=step===3||forced
 }
 async function openGuide(){if(mode==='start')return;mode='';step=installing?1:0;show('guide');paintGuide();await Promise.all([readRows(true),readDecks().catch(()=>{}),ask('kit/mac').then(m=>mac=m)]).catch(fail);paintGuide()}
 async function installAll(){
  installing=true;fails={};paintGuide()
  for(const r of mine().filter(r=>!r.here))await install(r.id,true)
  installing=false;if(mode==='guide'&&step===1&&mine().every(r=>r.here)){await sleep(700);step=2;watch()}paintGuide()
 }
 async function handle(op,id,quiet){
  delete fails[id];notes[id]=op==='install'?'准备中':'正在更新';paint2()
  try{const r=await long(op,{id},t=>{notes[id]=t;paint2()});rows=Object.assign(rows.map(x=>x.id===id?r:x),{ark:rows.ark});if(!quiet)toast(r.name+(op==='install'?' 装好了':' 已更新到 '+r.version))}
  catch(e){fails[id]=e.message;if(!quiet&&!live())fail(e)}
  delete notes[id];paint2();readNews().catch(()=>{})
 }
 const install=(id,quiet)=>handle('install',id,quiet),paint2=()=>mode==='guide'?paintGuide():at==='kit'||at==='new'?paintSet():0
 // 登录时自己盯着，登录好就变绿
 let watching=0
 async function watch(){const me=++watching;for(let i=0;i<150&&me===watching&&live();i++){await sleep(4000);if(!live()||me!==watching)return;const was=JSON.stringify(rows);await readRows(true).catch(()=>{});if(JSON.stringify(rows)!==was){paint2();ACCOUNTS()}if(mode==='guide'&&step!==2)return}}
 const ACCOUNTS=()=>ask('shell/accounts',{force:true}).catch(()=>{})
 async function finish(){const moved=await ask('kit/guided').catch(()=>false);if(moved&&!notes.moved){spread();toast('你还没有登录 Codex，它的活先交给 Gemini 做')}hide()}

 const ACT={
  async startPlace(){await changePlace();paintStart()},
  async startLost(){await findLost();if(db.items.length){hide();made?.()}},
  async startGo(){
   const i=$('#startName'),b=$('[data-set=startGo]'),name=i.value.trim();if(!name||b.disabled)return
   b.disabled=i.disabled=true;b.textContent='正在创建';await clap(false);gating=false
   try{await begin(name)}catch(e){if(!db.items.length){gating=true;b.disabled=i.disabled=false;b.textContent='创建并进入';i.focus();throw e}fail(e)}
   hide();spreadPlace();made?.()
  },
  close:hide,guide:openGuide,folder:()=>zimuShell.flush().then(()=>ask('shell/openOut')),page:p=>{at=p;paintSet()},
  look:v=>{setLook(v);paintSet()},
  async place(){await changePlace();paintSet()},async unplace(){await changePlace('');paintSet()},async bring(){await changePlace(where.root,true);paintSet()},
  async talk(k){spread(await ask('shell/ai',{step:'talk',pick:k}));paintSet()},async rest(k){spread(await ask('shell/ai',{pick:k}));paintSet()},async rough(k){spread(await ask('shell/ai',{rough:k}));paintSet()},
  quotaAgain:()=>zimuQuota.again(),quotaSite:id=>ask('shell/quotaSite',{id}),
  draw(k){page('asset').draw(k);paintSet()},async write(k){await post('writeFor',k);paintSet()},
  async deckPick(id){decks=await deckAsk('pick',id,!decks.find(d=>d.id===id).on);deckTell();paint3()},deckJoin,
  want(id){wanted.has(id)?wanted.delete(id):wanted.add(id);paintGuide()},
  async deckLeave(id){decks=await deckAsk('forget',id);deckTell();paint3();toast('已断开，做好的视频都在')},
  async ark(){hide();await go('video');await post('ark')},
  install:id=>mode==='guide'?(async()=>{installing=true;await install(id,true);installing=false;paintGuide()})():install(id),update:id=>handle('update',id),stop:id=>ask('kit/stop',{id}),site:id=>ask('kit/site',{id}),
  async logout(id){toast(await ask('kit/logout',{id}));await readRows(true);paintSet()},
  async login(id){toast(await ask('kit/login',{id}));watch()},
  async check(){busyCheck=true;fails={};if(at!=='kit')at='new';paintSet();try{const r=await ask('kit/check');const ark=rows?.ark;rows=Object.assign(r.rows,{ark});news={...news,app:r.app};readNews()}finally{busyCheck=false;paintSet()}},
  async autoCheck(){news.app=await ask('kit/auto',{autoCheck:!news.app.autoCheck});paintSet()},async autoDownload(){news.app=await ask('kit/auto',{autoDownload:!news.app.autoDownload});paintSet()},
  async download(){notes.app='正在下载';paintSet();try{news.app=await long('download',{},t=>{notes.app=t;paintSet()})}finally{delete notes.app;paintSet()}},
  async apply(){await zimuShell.flush();const v=await ask('kit/apply');toast('正在换成 '+v+'，软件会自动重新打开');await sleep(900);native('quit')},
  home:()=>ask('kit/home'),own(){ownOpen=!ownOpen;paintSet()},
  async star(){starred=await ask('kit/star');if(starred.stars!=null)news.app.stars=starred.stars;paintSet()},
  async mac(){mac=null;paintGuide();mac=await ask('kit/mac');paintGuide()},pick(id){chosen.has(id)?chosen.delete(id):chosen.add(id);paintGuide()},
  back(){step=Math.max(0,step-1);watching++;paintGuide()},later:finish,
  async next(){
   if(step===3)return finish()
   if(step===0){step=1;if(mine().every(r=>r.here)){step=2;watch()}else return void installAll()}
   else if(step===1){step=2;watch()}
   else{step=3;watching++;notes.moved=await ask('kit/guided').catch(()=>false);if(notes.moved)spread();paintGuide();await readRows(true).catch(()=>{})} // 刚登录完就点过来的，再查一次
   paintGuide()
  }
 }
 layer.onclick=async e=>{
  if(e.target===layer&&mode==='set')return hide() // 点空白关掉；引导不关，免得误点
  const b=e.target.closest('button');if(!b||b.getAttribute('aria-checked')==='true'&&b.getAttribute('role')==='radio')return
  if(b.dataset.page){at=b.dataset.page;return paintSet()}
  const [act,...v]=(b.dataset.set||'').split(':');try{await ACT[act]?.(v.join(':'))}catch(x){fail(x)}
 }
 addEventListener('keydown',e=>{
  if(!live())return
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();mode==='set'?hide():0}
  else if(e.metaKey&&e.key>='1'&&e.key<='6'){e.preventDefault();e.stopImmediatePropagation()}
  else if(mode==='set'&&(e.key==='ArrowDown'||e.key==='ArrowUp')&&e.target.dataset?.page){const i=PAGES.findIndex(p=>p[0]===at);at=PAGES[(i+(e.key==='ArrowDown'?1:PAGES.length-1))%PAGES.length][0];paintSet();layer.querySelector('[data-page='+at+']').focus();e.preventDefault()}
 },true)
 $('#gear').onclick=()=>openSet()
 window.zimuSettings={mark,again:()=>mode==='set'&&(at==='ai'||at==='quota')?paintSet():0,join:deckJoin,open:openSet,guide:openGuide,first,start}
 // 开机：全新的电脑自动打开引导；有新版就在齿轮上亮一个点，并说一声
 // 去网页打完星回来，数字跟着变
 addEventListener('focus',async()=>{if(!starred||starred.done||mode!=='set'||at!=='new')return;const n=await ask('kit/stars').catch(()=>null);if(n!=null&&news?.app){news.app.stars=n;paintSet()}})
 let told=''
 async function look2(){
  const was=told,a=(await readNews()).app;if(a.done.time&&a.done.time*1000>Date.now()-180000&&!look2.done){look2.done=true;toast(a.done.ok?'已更新到 '+a.done.version:'没有更新：'+a.done.why)
   if(a.done.ok&&a.own&&news.guided&&a.told!==a.version&&!mode){ownOpen=true;ask('kit/told',{version:a.version});openSet('new')}} // 刚更新完，还没看过这一版说明的，打开给他看一次
  if(a.ready&&was!==a.ready){told=a.ready;if(!was&&!look2.open&&news.guided&&a.told!==a.ready&&!mode){ask('kit/told',{version:a.ready});openSet('new')}else toast('新版 '+a.ready+' 下载好了，点右上角的齿轮，在「更新」里看改了什么')}look2.open=true;if(mode==='set'&&at==='new')paintSet()
 }
 window.zimuStart=async fresh=>{await look2().catch(()=>{});if(!news?.guided&&SOLO&&fresh){forced=true;openGuide().catch(fail);await new Promise(r=>passed=r);forced=false}else if(!news?.guided&&SOLO){const r=await readRows().catch(()=>null);if(r?.some(x=>x.need==='must'&&(!x.here||!x.login)))openGuide()}setInterval(()=>look2().catch(()=>{}),60000)}
}
