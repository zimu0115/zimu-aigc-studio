#include <metal_stdlib>
#ifndef DARK
#define DARK 0
#endif
using namespace metal;
struct P{ uint w,h,seed,spp; float ang; };
struct Rng{ uint s; float f(){ s=s*747796405u+2891336453u; uint x=((s>>((s>>28)+4u))^s)*277803737u; x=(x>>22)^x; return float(x)*2.3283064e-10f; } };
static float rbox(float3 p,float3 b,float r){float3 q=abs(p)-b+r;return length(max(q,0.f))+min(max(q.x,max(q.y,q.z)),0.f)-r;}
static float cyl(float3 p,float R,float h,float r){float2 d=float2(length(p.xy)-R,abs(p.z)-h)+r;return min(max(d.x,d.y),0.f)+length(max(d,0.f))-r;}
constant float2 PIV=float2(-1.93,3.60);
static float3 toArm(float3 p,float a){p.xy-=PIV;float c=cos(a),s=sin(a);p.xy=float2(c*p.x+s*p.y,-s*p.x+c*p.y);p.xy+=PIV;return p;}
struct H{float d;int m;float3 q;};
static void add(thread H&h,float d,int m,float3 q){if(d<h.d){h.d=d;h.m=m;h.q=q;}}
// 大圆角的板：R 是正面看的圆角，e 是边缘倒圆
static float slab(float3 p,float3 b,float R,float e){float2 q=abs(p.xy)-b.xy+R;float d=length(max(q,0.f))+min(max(q.x,q.y),0.f)-R;float2 w=float2(d,abs(p.z)-b.z)+e;return min(max(w.x,w.y),0.f)+length(max(w,0.f))-e;}
static H scene(float3 p,float a){
 H h;h.d=1e9;h.m=0;h.q=p;
 // 板身和下打板是一整块：下面大圆角、上面小圆角，中间一道细缝，板面刻横竖线
 float body=slab(p-float3(0,1.79,-.04),float3(2.2,1.79,.28),p.y>1.79?.20:.46,.09);
 if(body<.08){float g=slab(p-float3(0,3.02,-.04),float3(3,.011,.3),.004,.003);g=max(g,-slab(p-float3(0,1.79,-.04),float3(2.178,1.768,.258),p.y>1.79?.19:.44,.08));
  float3 z=p-float3(0,0,.24);
  g=min(g,rbox(z-float3(0,1.46,0),float3(1.76,.0075,.016),.004));g=min(g,rbox(z-float3(0,.80,0),float3(1.76,.0075,.016),.004));
  g=min(g,rbox(z-float3(-.60,1.13,0),float3(.0075,.33,.016),.004));g=min(g,rbox(z-float3(.60,1.13,0),float3(.0075,.33,.016),.004));
  body=max(body,-g);}
 add(h,body,p.y>3.02?3:2,p);
 float3 q=toArm(p,a);
 add(h,slab(q-float3(0,3.89,-.04),float3(2.2,.27,.28),.2,.09),4,q);
 add(h,cyl(p-float3(PIV,.245),.115,.035,.028),5,p-float3(PIV,.28));
 return h;}
static float3 nrm(float3 p,float a){float2 e=float2(1,-1)*.0007;return normalize(e.xyy*scene(p+e.xyy,a).d+e.yyx*scene(p+e.yyx,a).d+e.yxy*scene(p+e.yxy,a).d+e.xxx*scene(p+e.xxx,a).d);}
static bool bound(float3 o,float3 d,thread float&t0,thread float&t1){float3 lo=float3(-2.9,-.02,-.7),hi=float3(2.7,6.4,.5);float3 a=(lo-o)/d,b=(hi-o)/d,m=min(a,b),x=max(a,b);t0=max(max(m.x,max(m.y,m.z)),0.f);t1=min(x.x,min(x.y,x.z));return t1>t0;}
static bool march(float3 o,float3 d,float a,thread float&t,thread H&h){float t1;if(!bound(o,d,t,t1))return false;for(int i=0;i<160&&t<t1;i++){h=scene(o+d*t,a);if(h.d<.0004)return true;t+=h.d*.96;}return false;}
static float box(float3 d,float3 n,float3 u,float w,float hh,float soft){float k=dot(d,n);if(k<=.05)return 0;float3 v=cross(n,u);float x=abs(dot(d,u)/k),y=abs(dot(d,v)/k);return smoothstep(w,w-soft,x)*smoothstep(hh,hh-soft,y);}
static float3 env(float3 d){ // 影棚：暗场，左上大柔光、右侧条灯、背后轮廓灯、前方低位渐变板
 float3 c=mix(float3(.09,.092,.10),float3(.34,.35,.37),smoothstep(-.35,1.f,d.y));
 float3 y=float3(0,1,0),n=normalize(float3(-.75,.85,.75));float g=.55+.9*saturate(dot(d,normalize(float3(-.9,.7,.2))));c+=float3(1.,.972,.935)*7.4*g*box(d,n,normalize(cross(y,n)),.62,.50,.22);
 n=normalize(float3(1.,.30,.10));c+=float3(.90,.95,1.)*4.2*box(d,n,normalize(cross(y,n)),.16,.95,.10);
 n=normalize(float3(-.2,.9,-1.));c+=float3(1.)*6.5*box(d,n,normalize(cross(y,n)),.9,.22,.12);
 n=normalize(float3(.15,.10,1.));c+=float3(.97,.98,1.)*.95*box(d,n,normalize(cross(y,n)),.75,.75,.6);
 {float3 e=normalize(float3(-.50,-.23,.84));float x=dot(d-e,normalize(float3(1.,.55,.6)));if(dot(d,e)>.6)c+=float3(1.,.99,.97)*(DARK?1.3:4.2)*smoothstep(.012,-.012,x)*smoothstep(-.42,-.02,x);}
 if(DARK){float3 m=normalize(float3(.75,.12,.65));c+=float3(.92,.95,1.)*2.6*box(d,m,normalize(cross(float3(0,1,0),m)),.12,1.1,.1);}
 return c;}
static float3 cosd(float3 n,thread Rng&r){float z=r.f()*2-1,p=r.f()*6.2831853;float s=sqrt(max(0.f,1-z*z));return normalize(n+float3(s*cos(p),s*sin(p),z)*.9999);}
static float3 ggx(float3 n,float3 v,float ro,thread Rng&r){float a=ro*ro,u=r.f(),p=r.f()*6.2831853;float c=sqrt((1-u)/(1+(a*a-1)*u)),s=sqrt(max(0.f,1-c*c));float3 t=normalize(abs(n.y)<.9?cross(n,float3(0,1,0)):cross(n,float3(1,0,0))),b=cross(n,t);float3 h=normalize(t*s*cos(p)+b*s*sin(p)+n*c);return reflect(-v,h);}
static float noise(float3 p){float3 i=floor(p);return fract(sin(dot(i,float3(12.99,78.23,37.7)))*43758.5);}
static void mat(H h,float3 p,thread float3&al,thread float&f0,thread float&ro,thread bool&met){al=.7;f0=.045;ro=.3;met=false;
 if(h.m==2){al=DARK?float3(.0065,.0066,.0075):float3(.86,.862,.87);ro=DARK?.30:.32;if(p.z>.215&&p.z<.2385&&abs(p.x)<1.78&&p.y>.75&&p.y<1.5)al=DARK?float3(.62):float3(.16);}
 else if(h.m==3||h.m==4){float k=h.m==3?h.q.x-(h.q.y-3.31)*.55:h.q.x+(h.q.y-3.89)*.55;float s=fract((k+2.2)/1.26+.12);bool w=s>.5;al=w?float3(.86,.862,.87):float3(.013,.013,.015);ro=.24;}
 else if(h.m==5){met=true;al=float3(.66,.665,.68);ro=.2;}
 if(!met)al*=mix(1.f,.80f,smoothstep(-2.2f,4.0f,p.x*.75-(p.y-1.8)*.75));}
kernel void go(texture2d<float,access::read_write> A[[texture(0)]],texture2d<float,access::read_write> B[[texture(1)]],constant P&u[[buffer(0)]],constant float3*cam[[buffer(1)]],uint2 g[[thread_position_in_grid]]){
 Rng r;r.s=(g.x*1973u+g.y*9277u+u.seed*26699u)|1u;for(int i=0;i<3;i++)r.f();
 float3 col=0;float cov=0;float2 sh=0;
 for(uint s=0;s<u.spp;s++){
  float2 px=(float2(g)+float2(r.f(),r.f()))/float2(u.w,u.h)*2-1;px.y=-px.y;
  float3 o=cam[0],d=normalize(cam[3]+cam[1]*px.x+cam[2]*px.y),th=1,L=0;bool obj=false;
  for(int b=0;b<6;b++){
   float t;H h;bool hit=march(o,d,u.ang,t,h);
   if(!hit){
    if(d.y<-1e-4){float tf=-o.y/d.y;float3 p=o+d*tf;
     if(b==0){float3 w=cosd(float3(0,1,0),r);float3 e=env(w);float l=dot(e,float3(.3,.6,.1));sh.y+=l;float t2;H h2;if(!march(p+float3(0,.002,0),w,u.ang,t2,h2))sh.x+=l;break;}
     o=p+float3(0,.001,0);d=cosd(float3(0,1,0),r);th*=.62;continue;}
    if(b==0)break;
    L+=th*min(env(d),float3(7));break;}
   if(b==0){obj=true;cov+=1;}
   float3 p=o+d*t,n=nrm(p,u.ang),v=-d;if(dot(n,v)<0)n=normalize(n+v*(.02-dot(n,v)));
   float3 al;float f0,ro;bool met;mat(h,p,al,f0,ro,met);
   float nv=max(dot(n,v),0.f);
   if(met){d=ggx(n,v,ro,r);if(dot(d,n)<=0)break;th*=mix(al,float3(1),pow(1-nv,5.f));}
   else{float F=f0+(1-f0)*pow(1-nv,5.f)*.8;float pr=clamp(F,.15f,.9f);
    if(r.f()<pr){d=ggx(n,v,ro,r);if(dot(d,n)<=0)break;th*=F/pr;}else{d=cosd(n,r);th*=al*(1-F)/(1-pr);}}
   o=p+n*.0022;
  }
  if(obj)col+=min(L,float3(12));
 }
 A.write(A.read(g)+float4(col,cov),g);B.write(B.read(g)+float4(sh,float(u.spp),0),g);}
