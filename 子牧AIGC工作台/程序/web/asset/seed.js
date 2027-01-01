const SAMPLE="# 最后一把伞\n\n人物：阿禾，26岁，便利店夜班店员；陈叔，58岁，出租车司机。\n场景：街角的小便利店，暖白灯光，玻璃门外是下雨的街道。\n道具：一把旧的蓝色雨伞，伞柄上缠着胶布。\n\n## 第一场 雨夜\n\n### 镜01｜全景｜4秒\n雨夜的街角，只有便利店还亮着灯。雨水顺着玻璃门往下流。\n\n### 镜02｜中景｜4秒\n阿禾站在收银台后面擦杯子，抬头看见门外屋檐下有人在躲雨。\n\n### 镜03｜近景｜5秒\n陈叔拍着湿透的外套，隔着玻璃朝里面不好意思地笑了笑。\n\n## 第二场 借伞\n\n### 镜04｜特写｜3秒\n阿禾从柜台下拿出一把蓝色旧雨伞，伞柄上缠着胶布。\n\n### 镜05｜中景｜5秒\n阿禾推开门，把伞递过去。阿禾：“拿着吧，明天路过再还我。”\n\n### 镜06｜全景｜6秒\n陈叔撑着蓝伞走进雨里，走出几步，回头挥了挥手。\n"
const categories=['人物','场景','道具','音色'],fields=[['年龄','身高','体态','发型','服装','气质','头身比'],['地域','时间','天气','光线','空间关系','陈设'],['形状','材质','颜色','尺寸','细节','状态'],['年龄感','声线','口音','语速','气息','情绪']]
const roles=[['整体参考','五官','脸型','眉眼','鼻子','嘴巴','发型','服装','体型','肤质','气质','记忆点','仅参考版式','仅参考画风'],['整体参考','空间布局','光线','建筑','色调','陈设','天气','仅参考画风'],['整体参考','形状','材质','细节','配色','使用状态'],['音色','口音','语速','情绪','气息']]
// Preserve the keys used by saved projects, imported images and the script analyser.
const personPresets={
 '正面肖像':{label:'正面肖像',icon:'person',hint:'3∶4，确定五官和发型'},
 '人物四宫格':{label:'四宫格',icon:'grid',hint:'正侧肖像与正背服装'},
 '仅文字':{label:'纯文字描述',icon:'doc',hint:'整理角色设定，不附图片'},
 '正面全身照':{label:'正面全身照',icon:'person',hint:'9∶16竖幅，正面站立，从头顶到鞋底完整入画'},
 '人物三视图':{label:'人物三视图',icon:'layers',hint:'正面头肩、正面服装与背面全身',brief:'左侧正面肖像、中间去头正面全身、右侧完整背面全身'},
 '正背全身':{label:'正背全身照',icon:'compare',hint:'身形和服装正反面'},
 '特写三视图':{label:'特写三视图',icon:'layers',hint:'正面、侧面、背面头部特写',brief:'同一人物，单张横向三联图。从左到右依次为正面头部特写、90度侧面头部特写、180度背面头部特写。保持头部大小、发型、光线和背景一致，背面呈现后脑与发型，不回头，不混入全身画面。'},
 '局部细节':{label:'局部特写',icon:'view',hint:'手部、衣袖等局部'},
 '表情参考':{label:'表情组图',icon:'grid',hint:'同一角色的情绪变化'}
}
// Keys stay stable for saved assets. Each category owns its labels, instructions and common choices.
const textPreset=hint=>({label:'纯文字描述',icon:'doc',hint})
const assetPresets=[personPresets,{
 '场景空镜':{label:'全景空镜',icon:'scene',hint:'确定空间关系和主光方向'},
 '反向视角':{label:'反向空镜',icon:'compare',hint:'从对面看同一空间'},
 '仅文字':textPreset('整理环境、光线和空间关系'),
 '俯视布局':{label:'俯视布局图',icon:'grid',hint:'明确出入口、陈设和动线'},
 '局部细节':{label:'环境特写',icon:'view',hint:'补充局部材质和陈设'}
},{
 '道具四视图':{label:'道具四视图',icon:'grid',hint:'正面、侧面、背面和俯视'},
 '单体特写':{label:'单体特写',icon:'box',hint:'看清完整轮廓和关键细节'},
 '仅文字':textPreset('整理外观、尺寸和使用状态'),
 '状态对比':{label:'状态对比图',icon:'compare',hint:'同一道具变化前后并排'},
 '材质细节':{label:'细节特写',icon:'view',hint:'放大纹理、标记或磨损处'}
},{
 '对白试音':{label:'声音',icon:'voice',hint:'按人物生成，或导入本地声音'}
}]
const primaryByType=[['正面肖像','人物四宫格'],['场景空镜','反向视角','仅文字'],['道具四视图','单体特写','仅文字'],['对白试音']]
const layouts=assetPresets.map(group=>Object.keys(group))
// Keep historical images and drafts labelled with their original framing.
const pastPortraits={'半身参考':'半身定妆照','侧面肖像':'侧面肖像','背面参考':'背影全身照'}
const presetName=(key,type=0)=>assetPresets[type]?.[key]?.label||(type===0&&pastPortraits[key])||key
const uid=()=>crypto.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2)
function make(type,name,description='',links=[],values=[],group=''){
 return {id:uid(),type,name,group,description,links,fields:Object.fromEntries(fields[type].map((k,i)=>[k,values[i]||''])),locked:[],items:[],final:'',notes:'',layout:layouts[type][0],mode:'自动匹配',voice:''}
}
function parseShots(text){
 const lines=text.replace(/\r\n?/g,'\n').split('\n'),out=[];let group='',s=null,extra=false
 for(let line of lines){
  line=line.trim()
  if(/^##\s+/.test(line)){group=line.replace(/^##\s+/,'');s=null;continue}
  const m=line.match(/^(?:#{1,5}\s*)?(?:第\s*(\d+)\s*镜|镜(?:头|号)?\s*(\d+)[A-Za-z]?)(?=[\s｜|、：:·.（—-]|$)(.*)$/)
  if(m){let tail=m[3].trim().replace(/^[：:、. -]+/,'');s={n:String(m[1]||m[2]).padStart(2,'0'),name:tail.split(/[｜|]/).pop().trim()||'未命名镜头',body:'',group};out.push(s);extra=false;continue}
  if(line.includes('本段所需素材'))extra=true
  if(s&&!extra&&line)s.body+=(s.body?'\n\n':'')+line.replaceAll('**','')
 }
 return out
}
function newProject(name,text='',shots=parseShots(text)){return {id:uid(),name,text,shots,assets:[],jobs:[],tab:0,choice:[],updated:Date.now()}}
function demo(){
 const p=newProject('最后一把伞',SAMPLE);p.sample=true
 const add=(t,n,d,links,v=[])=>{const x=make(t,n,d,links,v);x.tier='主要';p.assets.push(x);return x}
 add(0,'阿禾','便利店夜班店员，话不多，心细。',['02','04','05'],['26岁','','','','店员围裙','温和']).sample=true
 add(0,'陈叔','出租车司机，被雨困在屋檐下。',['03','05','06'],['58岁','','','','湿透的外套','朴实'])
 add(1,'街角便利店','店里暖白灯光，玻璃门外是下雨的街道。',['01','02','03','05'],['','雨夜','大雨','暖白灯光','收银台正对玻璃门'])
 add(2,'蓝色旧雨伞','伞柄上缠着胶布。',['04','05','06'],['','','蓝色','','伞柄缠胶布','旧'])
 return p
}
function imported(name,raw){
 let text=raw.replace(/^\uFEFF/,'').trim(),shots,title=''
 if(/\.json$/i.test(name)||text.startsWith('{')){
  const json=JSON.parse(text)
  const obj=json.drafts?.[json.active]?.data||json.project||json.data||json
  if(!obj.sourceText&&!obj.shots?.length)throw Error('请选择曲镜工作台的剧本JSON文件')
  title=String(obj.title||'');text=String(obj.sourceText||'')
  if(Array.isArray(obj.shots)&&obj.shots.length)shots=obj.shots.map((s,i)=>({n:String(s.id??i+1).padStart(2,'0'),name:String(s.title||'镜头'),body:[s.camera,s.action,s.sound,s.suggestion].filter(Boolean).join('\n\n')||String(s.body||''),group:String(obj.groups?.[s.group]?.title||'')}))
 }
 title=(title||text.match(/^#\s+(.+)/m)?.[1]||name.replace(/\.[^.]+$/,'')).trim()
 const p=newProject(title,text,shots)
 return p
}
