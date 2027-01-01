'use strict';
// ---- 景别、视角、运镜的示意图。只留要说的事：人、相机、往哪动。墨色是人，蓝色是相机，不画背景和装饰 ----
// 只把 sizeIcon、pitchIcon、moveIcon 三个交出去，里面的名字不和别处撞
const {sizeIcon,pitchIcon,moveIcon}=(()=>{
const svgOf=(box,inner,cls='')=>'<svg viewBox="'+box+'" class="'+cls+'" aria-hidden="true" focusable="false">'+inner+'</svg>';
const artUse=(id,more='')=>'<use href="#art-'+id+'" '+more+'/>';
(()=>{
 const ink='fill="url(#art-ink)"',blue='fill="url(#art-blue)"';
 // 人都是身高 100，脚底 y=100，中线 x=0
 const head='<circle cy="10" r="9.500" '+ink+'/>',parts={
  front:head+'<path d="M-15.500 36.500Q-15.500 23 0 23T15.500 36.500V56Q15.500 60 11.500 60H10.500V95.500Q10.500 100 6 100T1.500 95.500V66H-1.500V95.500Q-1.500 100-6 100T-10.500 95.500V60H-11.500Q-15.500 60-15.500 56Z" '+ink+'/>',
  side:head+'<path d="M-10.500 34Q-10.500 23 0 23T10.500 34V94.500Q10.500 100 5 100H-5Q-10.500 100-10.500 94.500Z" '+ink+'/>',
  walk:'<circle cx="3" cy="10" r="9.500" '+ink+'/><path d="M-7 32Q-6 23 2 23T9 32L7.500 57 16 94Q17 99 12.500 100T7 96.500L-1 66-10.500 96.500Q-12 101-16.500 99.500T-19 93.500L-8.500 57Z" '+ink+'/>',
  eyes:'<ellipse cx="-3.600" cy="9.300" rx="1.100" ry="1.450"/><ellipse cx="3.600" cy="9.300" rx="1.100" ry="1.450"/>',
  cam:'<rect x="-9" y="-6.500" width="14" height="13" rx="3.500" '+blue+'/><path d="M6.500-2.500 11-5.300Q12-5.800 12-4.700V4.700Q12 5.800 11 5.300L6.500 2.500Z" '+blue+'/>'};
 document.body.insertAdjacentHTML('afterbegin','<svg id="artShelf" width="0" height="0" aria-hidden="true"><defs><linearGradient id="art-ink" x1=".2" y1="0" x2=".6" y2="1"><stop class="ink1"/><stop offset="1" class="ink2"/></linearGradient><linearGradient id="art-blue" x1=".2" y1="0" x2=".6" y2="1"><stop class="blue1"/><stop offset="1" class="blue2"/></linearGradient><linearGradient id="art-beam"><stop class="blue2" stop-opacity=".42"/><stop offset="1" class="blue2" stop-opacity=".05"/></linearGradient><clipPath id="art-screen"><rect x="1.700" y="1.700" width="92.600" height="50.600" rx="7.300"/></clipPath>'+
  Object.entries(parts).map(([k,v])=>'<g id="art-'+k+'">'+v+'</g>').join('')+'</defs></svg>');
})();
const screenOf=(inner,cls)=>svgOf('0 0 96 54','<rect class="screen" x="1" y="1" width="94" height="52" rx="8"/><g clip-path="url(#art-screen)">'+inner+'</g>','art '+cls);
const blankArt=screenOf('<path class="none" d="M48 20v14M41 27h14"/>','unset');
const manAt=(kind,x,y,k)=>artUse(kind,'transform="translate('+x+' '+y+') scale('+k+')"');

// 景别：同一个人在画框里占多大。[放大多少, 头顶在哪]
const manSize={远景:[.19,28],全景:[.42,6],中全景:[.62,7],中景:[.86,7],中近景:[1.16,7],近景:[1.56,7],特写:[2.300,3.500],大特写:[4.600,-17]};
function sizeIcon(v){
 const at=manSize[v];if(!at)return blankArt;const [k,y]=at;
 return screenOf(manAt('front',48,y,k)+(k>2?'<g class="eyes">'+manAt('eyes',48,y,k)+'</g>':''),'sizeIcon');
}
// 视角：从侧面看，相机在人的上面、平着还是下面。[左右, 高低, 朝向]
const eyes={大俯拍:[48,10,90],俯拍:[17,10,23],平视:[17,21,0],仰拍:[17,41,-20],大仰拍:[42,42,-43]};
function pitchIcon(v){
 const at=eyes[v];if(!at)return blankArt;const top=v==='大俯拍',len=top?40:v==='大仰拍'?38:58,wide=top?13:v==='大仰拍'?12:14,turn='<g transform="translate('+at[0]+' '+at[1]+') rotate('+at[2]+')">';
 const aim='<g class="aim'+(v==='平视'?' level':'')+'">';return svgOf('0 0 96 54',turn+aim+'<path class="beam" d="M12-4 '+len+'-'+wide+'V'+wide+'L12 4Z" fill="url(#art-beam)"/></g></g>'+manAt('side',top?48:75,top?27:15,top?.23:.35)+'<path class="floor" d="M'+(top?28:8)+' 52H'+(top?68:88)+'"/>'+turn+aim+artUse('cam')+'</g></g>','art pitchIcon');
}
// 运镜：画框里的人照着这种镜头的样子动；蓝色箭头是相机怎么走，墨色箭头是人怎么走
const right=(x,y,n)=>'<path d="M'+x+' '+y+'h'+n+'m-5.500-5.500 5.500 5.500-5.500 5.500"/>',slide=(x,y,n)=>'<path d="M'+x+' '+y+'h'+n+'"/><path class="tip" d="M'+(x+n-5.5)+' '+(y-5.5)+'l5.500 5.500-5.500 5.500"/>',left=(x,y,n)=>'<path d="M'+x+' '+y+'h-'+n+'m5.500-5.500-5.500 5.500 5.500 5.500"/>';
const moves={
 固定:[['front',48,8,.38],'<path d="M8 17V11Q8 8 11 8h6M79 8h6q3 0 3 3v6M88 37v6q0 3-3 3h-6M17 46H11q-3 0-3-3v-6"/>'],
 摇摄:[['front',48,18,.32],'<path d="M17 25Q48-6 77 21.500"/><path class="tip" d="M77.500 13.500v8.500H69"/>'],
 推近:[['front',48,7,.4],right(9,27,17)+left(87,27,17)],
 拉远:[['front',48,7,.4],left(26,27,17)+right(70,27,17)],
 横移:[['front',48,5,.31],slide(18,44,60)],
 跟拍:[['walk',42,5,.31],slide(18,44,60),right(58,22,15)],
 手持跟拍:[['walk',42,5,.31],'<path d="M16 44.500q4.500-8 9 0t9 0 9 0 9 0 9 0 9 0 8-1.500"/>',right(58,22,15)],
 复合运动:[['front',62,6,.42],'<path d="M10 45Q12 20 38 20"/><path class="tip" d="M31.500 13.500l6.500 6.500-6.500 6.500"/>'],
 环绕:[['front',48,6,.34],'<path d="M22 30Q18 46 48 46Q79 46 75 30"/><path class="tip" d="M68.500 34.500 74.500 28.500 80.500 34.500"/>'],
 升起:[['front',58,8,.38],'<path d="M22 45V11"/><path class="tip" d="M16 16.500 22 10.500 28 16.500"/>'],
 下降:[['front',58,8,.38],'<path d="M22 9V43"/><path class="tip" d="M16 37.500 22 43.500 28 37.500"/>'],
 甩镜:[['front',30,8,.38],'<path d="M46 27H83"/><path class="tip" d="M76.500 20.500l6.500 6.500-6.500 6.500"/><path d="M50 14h15"/><path d="M50 40h15"/>'],
 滑动变焦:[['front',48,7,.4],right(9,17,14)+left(87,17,14)+left(23,37,14)+right(73,37,14)],
 俯冲:[['front',70,21,.27],'<path d="M12 10Q40 12 53 34"/><path class="tip" d="M44.500 33.500l9 1.500 2-9"/>'],
 穿越:[['front',48,19,.26],right(7,30,15)+left(89,30,15),'<path d="M31 48V10H65V48"/>'],
 第一视角:[['front',48,3,.28],'<path d="M30 43Q48 30 66 43Q48 56 30 43Z"/><path d="M48 41.500a1.500 1.500 0 1 1-.01 0Z"/>']};
const moveIcon=v=>{const m=moves[v]||v&&moves[moveSteps(v)[0]||'复合运动'];return m?screenOf('<g class="hand"><g class="man">'+manAt(...m[0])+(m[2]?'<g class="step">'+m[2]+'</g>':'')+'</g></g><g class="way">'+m[1].replaceAll('<path ','<path pathLength="1" ')+'</g>','finder'):blankArt};
return {sizeIcon,pitchIcon,moveIcon};
})();
