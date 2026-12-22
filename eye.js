'use strict';
{
let COMMON=`precision highp float;precision highp int;precision highp sampler2D;precision highp sampler2DShadow;
layout(std140) uniform Frame{
  mat4 uVP,uSK,uSC,uEye;
  vec4 uCam;    // camera xyz, time
  vec4 uCamR;   // right, tan(half fov x)
  vec4 uCamU;   // up, tan(half fov y)
  vec4 uCamF;   // forward, focus distance
  vec4 uLid;    // upper height, lower height, blink, crease shift
  vec4 uGaze;   // gaze direction, lash lag
  vec4 uKey;    // key direction, intensity
  vec4 uKeyC;   // key colour, glitch
  vec4 uCur;    // cursor light position, intensity
  vec4 uCurC;   // cursor light colour, hold
  vec4 uPup;    // pupil radius, irritation, wetness, interior light
  vec4 uMisc;   // zoom, heartbeat, spin, frame
  vec4 uRes;    // width, height, blur scale, boot
};
// highlights are compressed before the MSAA resolve and expanded after it, so bright edges stay smooth
vec3 enc(vec3 c){c=clamp(c,0.,400.);return c/(1.+max(c.r,max(c.g,c.b))*.25);}
vec3 dec(vec3 c){return max(c,0.)/max(1.-max(c.r,max(c.g,c.b))*.25,.003);}
#define PI 3.14159265359
#define sat(x) clamp(x,0.,1.)
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
vec3 h13(float p){vec3 q=fract(vec3(p)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xxy+q.yzz)*q.zyx);}
float vn(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+17.3;a*=.5;}return s;}
float smx(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return max(a,b)+h*h*h*k/6.;}
// sphere cap that carries on along its tangent instead of dropping off
float cap(vec2 p,float R,float r0){float r=length(p);if(r<r0)return sqrt(R*R-r*r);float z=sqrt(R*R-r0*r0);return z-(r-r0)*r0/z;}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}

/* ---- lid anatomy. Unit = globe radius (12 mm). Anterior lid edge curves ---- */
const float HX=2.75;
const float FB=1.; // how much face there is around the globe
const float XM=-1.47,XL=1.07,TH=.135;
float lidu(float x){return sat((x-XM)/(XL-XM));}
float bell(float u,float a,float b){float m=a/(a+b);
  return pow(max(u,1e-5),a)*pow(max(1.-u,1e-5),b)/(pow(m,a)*pow(1.-m,b));}
float cantY(float x){float u=(x-XM)/(XL-XM);return -.125+.17*smoothstep(-.25,1.25,u)-.10*smoothstep(1.,1.9,u);}
float fUp(float u){return bell(u,.86,.76);}
float fLo(float u){return bell(u,1.10,.84);}
float edgeU(float x){float u=lidu(x);return cantY(x)+fUp(u)*uLid.x*(1.-uLid.z)-fLo(u)*.385*uLid.z;}
float edgeL(float x){float u=lidu(x);return cantY(x)-fLo(u)*mix(uLid.y,.375,uLid.z);}
float thick(float x){float u=lidu(x);return TH*smoothstep(0.,.13,u)*smoothstep(1.,.84,u);}
float creaseY(float x){float u=sat((x+1.62)/3.2);return cantY(x)+.02+bell(u,.52,.50)*(.68+uLid.w)+.004*sin(x*4.+1.)+.0025*sin(x*13.);}
float creaseK(float x){return smoothstep(-1.62,-1.05,x)*smoothstep(1.62,1.0,x);}
/* anterior surface of the draped tissue */
float faceZ(vec2 p){
  float b=0.;
  b+=.80*smoothstep(-1.20,-2.9,p.x);
  b-=.55*smoothstep(.85,2.9,p.x);
  b+=.62*smoothstep(.66,1.75,p.y)*(1.-.35*smoothstep(.6,2.2,p.x));
  b+=.22*smoothstep(-.75,-1.8,p.y);
  b-=.05*exp(-pow((p.y+.72-.28*p.x)/.16,2.))*smoothstep(.1,-1.1,p.x)*smoothstep(-2.1,-1.3,p.x);
  b*=FB;
  // globe under the lid, relaxing into the orbit like stretched tissue
  float r=length(p),g=r<.86?sqrt(1.288-r*r):.7406-.4180*(1.-exp(-(r-.86)*2.778));
  vec3 c=uGaze.xyz*.445;vec2 q=p-c.xy;
  float cz=c.z+sqrt(max(.6162-dot(q,q),0.)+1e-5);
  g=smx(g,cz,.10);
  return g+b;
}
vec3 upperS(vec2 p){ // plate and fold share this height field; the fold droops over the plate
  float z=faceZ(p),yc=creaseY(p.x),e=p.y-yc,k=creaseK(p.x),o=1.-.62*uLid.z;
  if(e>0.){float s=exp(-e/.055);
    z+=k*o*(.095*(1.-exp(-e/.045))*exp(-e/.50)-.008*s);
    p.y-=k*o*.045*exp(-e/.09)*(1.-exp(-e/.02));
  }else z-=k*o*.045*exp(e/.045)-.012*k*o*exp(-pow((e+.12)/.08,2.));
  return vec3(p,z);
}
vec3 lowerS(vec2 p){
  float e=cantY(p.x)-bell(sat((p.x+1.9)/3.45),1.7,1.4)*mix(uLid.y,.40,uLid.z)-p.y,z=faceZ(p),k=smoothstep(-1.6,-.9,p.x)*smoothstep(1.7,.9,p.x);
  z+=k*(.020*exp(-pow((e-.13)/.085,2.))-.020*exp(-pow((e-.34)/.06,2.))+.022*exp(-pow((e-.52)/.13,2.)));
  return vec3(p,z);
}
/* strip 0 upper margin+plate, 1 fold, 2 lower margin+cheek. b runs from the globe outward. info=(edge distance, margin param) */
const float MB=.22;
vec3 skinP(int s,float x,float b,out vec2 uv,out vec2 info){
  float u=lidu(x),yn;
  if(s==1){float yc=creaseY(x),t=b*b*.75+b*.25;yn=mix(yc,2.7,t);uv=vec2(x,yn);info=vec2(yn-edgeU(x),1.);return upperS(vec2(x,yn));}
  float ye=s==0?edgeU(x):edgeL(x),sg=s==0?1.:-1.,th=thick(x);
  vec3 A=s==0?upperS(vec2(x,ye)):lowerS(vec2(x,ye));
  float base=s==0?cantY(x)-fLo(u)*.37:cantY(x)-fLo(u)*.52;
  float RC=.003+.042*smoothstep(0.,.05,th);
  if(b<MB){float m=b/MB;
    vec3 d=normalize(vec3(A.x*.95,A.y*(s==0?.50:.85),.95)),I=A-d*(th+.03*smoothstep(0.,.03,th));
    vec2 q=vec2(x,ye+sg*RC);vec3 O=s==0?upperS(q):lowerS(q);
    vec3 a0=mix(I,A,.62),c;
    if(m<.55)c=mix(I,a0,m/.55);else{float t=(m-.55)/.45;c=mix(mix(a0,A,t),mix(A,O,t),t);}
    float e=RC*sat((m-.55)/.45);uv=vec2(x,base+sg*e-sg*(1.-sat(m/.55))*th);info=vec2(e,m);return c;}
  float t=(b-MB)/(1.-MB);
  if(s==0){float yc=creaseY(x);yn=mix(ye+RC,max(yc,ye+RC+.002),t);uv=vec2(x,base+yn-ye);info=vec2(yn-ye,1.);return upperS(vec2(x,yn));}
  t=t*t*.7+t*.3;yn=mix(ye-RC,-2.7,t);uv=vec2(x,base-(ye-yn));info=vec2(ye-yn,1.);return lowerS(vec2(x,yn));
}
/* root frame for lashes */
void lashRoot(float x,float s,float row,out vec3 P,out vec3 N,out vec3 B,out vec3 T){
  float y=s>0.?edgeU(x):edgeL(x);vec2 q=vec2(x,y+s*(.034+row));
  P=s>0.?upperS(q):lowerS(q);
  float x2=x+.01,y2=s>0.?edgeU(x2):edgeL(x2);T=normalize(vec3(.01,(y2-y)*.6,faceZ(vec2(x2,y2))-faceZ(vec2(x,y))));
  N=normalize(vec3(P.x*.75,P.y,max(P.z,.25)));N=normalize(N-T*dot(N,T));
  B=normalize(cross(N,T));B*=s*sign(B.y+1e-4);
}
`;
const LIGHT=`uniform sampler2DShadow tSK,tSC;uniform sampler2D tSKd,tSCd;uniform sampler2D tEnv;
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec2 vogel(int i,float n,float a){float r=sqrt((float(i)+.5)/n),t=float(i)*2.39996+a;return r*vec2(cos(t),sin(t));}
/* contact-hardening shadow: blocker search, then a disc as wide as the penumbra */
float shadowK(vec3 P,vec3 N){
  vec4 h=uSK*vec4(P+N*.010,1.);vec3 q=h.xyz*.5+.5;if(any(greaterThan(abs(q-.5),vec3(.499))))return 1.;
  float a=6.283*fract(ign(gl_FragCoord.xy)+uMisc.w*.618),z=q.z-.0006,s=0.,c=0.;
  for(int i=0;i<5;i++){float d=textureLod(tSKd,q.xy+vogel(i,5.,a)*.018,0.).r;if(d<z){s+=d;c+=1.;}}
  if(c<.5)return 1.;
  float w=clamp((z-s/c)*8.*.16/5.2,.0007,.020);s=0.;
  for(int i=0;i<7;i++)s+=textureLod(tSK,vec3(q.xy+vogel(i,7.,a)*w,z),0.);
  return s/7.;}
float shadowC(vec3 P,vec3 N){
  vec4 h=uSC*vec4(P+N*.012,1.);if(h.w<.05)return 1.;vec3 q=h.xyz/h.w*.5+.5;if(any(greaterThan(abs(q-.5),vec3(.499))))return 1.;
  float a=6.283*fract(ign(gl_FragCoord.xy+7.)+uMisc.w*.618),z=q.z-.0009,s=0.;
  for(int i=0;i<4;i++)s+=textureLod(tSC,vec3(q.xy+vogel(i,4.,a)*.0042,z),0.);
  return s*.25;}
/* hairs are thinner than any penumbra: one filtered tap */
float shadowKh(vec3 P,vec3 N){vec4 h=uSK*vec4(P+N*.010,1.);vec3 q=h.xyz*.5+.5;return any(greaterThan(abs(q-.5),vec3(.499)))?1.:textureLod(tSK,vec3(q.xy,q.z-.0006),0.);}
float shadowCh(vec3 P,vec3 N){vec4 h=uSC*vec4(P+N*.012,1.);if(h.w<.05)return 1.;vec3 q=h.xyz/h.w*.5+.5;return any(greaterThan(abs(q-.5),vec3(.499)))?1.:textureLod(tSC,vec3(q.xy,q.z-.0009),0.);}
/* widen a highlight where the normal turns faster than the pixel grid can follow */
float calmR(vec3 n,float r){vec3 a=dFdx(n),b=dFdy(n);return sqrt(sqrt(min(r*r*r*r+min(.7*(dot(a,a)+dot(b,b)),.30),1.)));}
float facing(vec3 n,vec3 v){float d=max(dot(n,v),0.);return max(d,min(fwidth(d)*1.6,.6));}
float ggx(float nh,float a){a*=a;float d=nh*nh*(a*a-1.)+1.;return a*a/(PI*d*d);}
float vis(float nl,float nv,float a){float k=a*.5;return .25/((nl*(1.-k)+k)*(nv*(1.-k)+k));}
float spec(vec3 N,vec3 V,vec3 L,float r,float f0){vec3 H=normalize(V+L);float nl=max(dot(N,L),0.),nv=max(dot(N,V),.02);
  float f=f0+(1.-f0)*pow(1.-max(dot(V,H),0.),5.);return ggx(max(dot(N,H),0.),r)*vis(nl,nv,r*r)*f*nl;}
/* eye white, shared by the globe and the conjunctiva that carries it into the corners */
vec3 scleraA(vec2 p){float r=length(p);vec3 a=mix(vec3(.650,.590,.505),vec3(.640,.625,.590),smoothstep(.95,.52,r));
  a=mix(a,vec3(.60,.47,.375),.50*smoothstep(.70,1.05,abs(p.x)));return mix(a,vec3(.52,.335,.275),.8*smoothstep(-.80,-1.03,p.x));}
float scleraO(vec3 w){float eU=edgeU(w.x*1.135)-w.y*1.135,eL=w.y*1.135-edgeL(w.x*1.135);
  return mix(mix(.13,.42,smoothstep(.85,1.05,abs(w.x))),1.,smoothstep(-.02,.30,eU))*mix(mix(.40,.7,smoothstep(.85,1.05,abs(w.x))),1.,smoothstep(-.02,.13,eL))*mix(.50,1.,smoothstep(1.10,.76,w.x))*mix(.62,1.,smoothstep(-1.12,-.80,w.x));}
/* room / street reflected in wet surfaces: stereographic around +z */
vec3 env(vec3 d,float lod){vec2 u=d.xy/(1.25+max(d.z,-.55))*.9;return textureLod(tEnv,.5+.5*u,lod).rgb;}
`;
const MIRROR=`/* what the cornea sees of its own lids: skin, waterline and a fringe of lashes */
vec2 lidMirror(vec3 p,vec3 R){
  float t=(1.28-p.z)/max(R.z,.03);vec2 q=p.xy+R.xy*min(t,6.);
  float up=q.y-edgeU(clamp(q.x,XM,XL))*1.05,lo=edgeL(clamp(q.x,XM,XL))*1.05-q.y;
  float lid=max(smoothstep(-.01,.05,up),smoothstep(-.01,.05,lo));
  float f=(q.x+up*q.x*.5)*30.+vn(vec2(q.x*9.,3.))*2.4;float id=floor(f);
  float len=.10+.17*h11(id+3.);float w=abs(fract(f)-.5);
  float k=sat(1.+up/len),l=smoothstep(.26*k+.05,.18*k,w)*smoothstep(0.,.12,k)*step(up,.02);
  f=(q.x+lo*q.x*.4)*21.+1.7;id=floor(f);len=.10+.12*h11(id+9.);w=abs(fract(f)-.5);
  k=sat(1.+lo/len);l=max(l,.75*smoothstep(.18*k+.05,.12*k,w)*smoothstep(0.,.12,k)*step(lo,.02));
  return vec2(lid,l);}
`;
// vertex shaders shared by both eyes
const VS_QUAD=`out vec2 v;void main(){v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v*2.-1.,0.,1.);}`;
// pass: 0 camera, 1 key shadow, 2 cursor shadow
const VS_PASS=`uniform int uPass;
vec4 proj(vec3 p){vec4 w=vec4(p,1.);return uPass==0?uVP*w:uPass==1?uSK*w:uSC*w;}
`;
const VS_SKIN=VS_PASS+`
#ifdef RELIEF_TEX
uniform sampler2D tN;
#endif
layout(location=0) in vec3 g; // x in 0..1, b, strip
out vec3 P,N,Tg;out vec2 U;out vec2 I;flat out int S;
void main(){
  S=int(g.z);float x=mix(-HX,HX,g.x);vec2 u2,i2;
  P=skinP(S,x,g.y,U,I);
#ifdef RELIEF_TEX
  float rh=textureLod(tN,.5+U/5.5,2.).w*(S==1?1.:smoothstep(.0,1.,(g.y-MB*.55)/.04));
#endif
  if(uPass==0){
    float e=.0035,f=S==1?.004:.0025;vec2 a,b;
    float b0=max(g.y-f,0.),b1=min(g.y+f,1.);
    vec3 X=skinP(S,x+e,g.y,a,b)-skinP(S,x-e,g.y,a,b),Y=skinP(S,x,b1,a,b)-skinP(S,x,b0,a,b);
    if(S==2)Y=-Y;vec3 n=cross(X,Y);float l=length(n);
    N=l>1e-11?n/l:vec3(0,0,1);if(N.z<-.6)N=-N;Tg=normalize(X);
  }else{N=vec3(0,0,1);Tg=vec3(1,0,0);}
#ifdef RELIEF_TEX
  P+=(uPass==0?N:normalize(vec3(P.xy*.35,1.)))*rh;
#endif
  gl_Position=proj(P);
}`;
const VS_FLOOR=VS_PASS+`layout(location=0) in vec3 g;out vec3 P,N;out vec2 U;
float fl(vec2 p){
  float z=faceZ(p)-.175,y=p.y+.115;
  float c=exp(-pow(length(vec2((p.x+1.255)/.135,y/.098)),3.2));
  z+=.105*c+.018*c*(vn(p*34.)-.5)+.007*c*vn(p*80.);
  float pl=p.x+1.045+.9*y*y-.05*y;
  z+=.036*exp(-pow(pl/.045,2.))-.012*exp(-pow((pl+.066)/.030,2.));
  z-=.030*smoothstep(-1.02,-1.2,p.x);
  z+=.006*(vn(p*18.)-.5);float zg=cap(p,1.,.88)-.012,k=.16,h=max(k-abs(z-zg),0.)/k;
  z=mix(max(z,zg)+h*h*h*k/6.,zg,smoothstep(1.02,.90,abs(p.x)));
  return z;}
void main(){vec2 p=vec2(mix(-1.62,1.3,g.x),mix(-.6,.55,g.y));U=p;float e=.004;
  P=vec3(p,fl(p));N=normalize(vec3(fl(p-vec2(e,0))-fl(p+vec2(e,0)),fl(p-vec2(0,e))-fl(p+vec2(0,e)),2.*e));
  gl_Position=proj(P);}`;
const VS_GLOBE=VS_PASS+`layout(location=0) in vec3 g;out vec3 P;
void main(){ // front cap of globe with corneal dome, in eye space
  float a=g.x*2.*PI,f=g.y*1.75,r;vec3 q=vec3(cos(a)*sin(f),sin(a)*sin(f),cos(f));
  float k=dot(q,vec3(0,0,.445)),d=k*k-.198025+.4225;r=max(1.,q.z>.8?k+sqrt(max(d,0.)):1.);
  P=mat3(uEye)*(q*r);gl_Position=proj(P);}`;
const VS_LASH=VS_PASS+`layout(location=0) in vec2 g; // along, side
layout(location=1) in vec4 a; // root x, side of lid, row, length
layout(location=2) in vec4 b; // start angle, end angle, sweep, clump dx
layout(location=3) in vec4 c; // radius, phase, tone, twist
out vec3 P,T;out vec3 W;out vec2 U;flat out vec3 K;
void main(){
  vec3 R,N,B,X;lashRoot(a.x,a.y,a.z,R,N,B,X);
  float t=g.x,L=a.w,lag=uGaze.w*(a.y>0.?1.:.25)*t;
  float a0=b.x,a1=b.y+lag*1.1+.02*sin(uCam.w*1.3+c.y*6.3)*t,da=a1-a0;
  float ph=a0+da*t;
  vec3 C=R-N*.020-B*.004+L*((sin(ph)-sin(a0))*N-(cos(ph)-cos(a0))*B)/da;
  vec3 D=cos(ph)*N+sin(ph)*B;
  float sw=b.z*(.30*t+1.15*t*t)+b.w*t*t*(1.6-.6*t)+c.w*sin(t*3.+c.y)*t;
  C+=X*sw*L;D=normalize(D+X*(b.z*(.30+2.3*t)+b.w*(3.2*t-1.8*t*t)));
  float r=c.x*(.72+.5*t*(1.-t))*mix(.25,1.,smoothstep(.015,.13,t))*pow(max(1.-t,0.),.62)+.00012;
  vec3 V=normalize(uPass==0?uCam.xyz-C:uPass==1?uKey.xyz:uCur.xyz-C);
  W=normalize(cross(D,V));P=C+W*r*g.y;T=D;U=g;K=vec3(c.z,c.y,a.y);
  gl_Position=proj(P);}`;
// downy hair that grows out of the skin itself
const VS_FUZZ=VS_PASS+`layout(location=0) in vec2 g;layout(location=1) in vec4 a; // x, b, strip, length
layout(location=2) in vec4 b; // angle, lift, phase, tone
out vec3 P,N;out vec2 U;flat out float K;
void main(){vec2 u,i;int s=int(a.z);vec3 R=skinP(s,a.x,a.y,u,i),X=skinP(s,a.x+.006,a.y,u,i)-R,Y=skinP(s,a.x,a.y+.004,u,i)-R;
  if(s==2)Y=-Y;vec3 n=normalize(cross(X,Y)+1e-9);if(n.z<0.)n=-n;vec3 T=normalize(X),B=cross(n,T);
  vec3 D=T*cos(b.x)+B*sin(b.x);float t=g.x;vec3 C=R+a.w*(D*t+n*(b.y*t-b.y*.75*t*t)+T*.25*sin(b.z)*t*t);
  vec3 V=normalize(uCam.xyz-C),W=normalize(cross(D,V));P=C+W*g.y*.00105*(1.-t*.8);N=n;U=g;K=b.w;gl_Position=proj(P);}`;

// ---------- lens and film ----------
const FS_COC=`in vec2 v;out vec4 o;uniform sampler2D tS;
float coc(float z){return clamp((z-uCamF.w)*uRes.z,-26.,26.);}
void main(){vec2 e=.5/vec2(textureSize(tS,0));vec4 a=texture(tS,v+e*vec2(-1,-1)),b=texture(tS,v+e*vec2(1,-1)),c=texture(tS,v+e*vec2(-1,1)),d=texture(tS,v+e);a.rgb=dec(a.rgb);b.rgb=dec(b.rgb);c.rgb=dec(c.rgb);d.rgb=dec(d.rgb);
  vec4 w=1./(1.+vec4(max(a.r,max(a.g,a.b)),max(b.r,max(b.g,b.b)),max(c.r,max(c.g,c.b)),max(d.r,max(d.g,d.b))));
  vec3 s=(a.rgb*w.x+b.rgb*w.y+c.rgb*w.z+d.rgb*w.w)/dot(w,vec4(1));
  float n=max(max(a.a,b.a),max(c.a,d.a));o=vec4(min(max(s,0.),vec3(400.)),coc(n)*.5);}`;
const FS_DOF=`in vec2 v;out vec4 o;uniform sampler2D tC;
void main(){vec2 px=1./vec2(textureSize(tC,0));vec4 c=textureLod(tC,v,0.);float cc=abs(c.a);vec3 s=c.rgb;float w=1.,mx=cc;
  float R=13.;for(int i=1;i<23;i++){float f=float(i),r=sqrt(f/23.)*R,a=f*2.39996323;vec4 t=textureLod(tC,v+vec2(cos(a),sin(a))*r*px,0.);
    float k=abs(t.a);if(t.a<c.a+.5)k=min(k,cc*1.6);float q=smoothstep(r-1.2,r+1.2,k);s+=t.rgb*q;w+=q;mx=max(mx,k*step(.5,q)*step(c.a,t.a));}
  o=vec4(s/w,mx);}`;
// second, smaller disc closes the gaps between the first one's taps
const FS_FILL=`in vec2 v;out vec4 o;uniform sampler2D tC;void main(){vec2 px=1./vec2(textureSize(tC,0));vec4 c=textureLod(tC,v,0.);float r=c.a*.27;vec3 s=c.rgb;float w=1.;
  if(r>.35)for(int i=0;i<8;i++){float a=float(i)*2.39996+.7,k=sqrt((float(i)+.7)/8.)*r;vec4 t=textureLod(tC,v+vec2(cos(a),sin(a))*k*px,0.);float q=smoothstep(.2,.7,t.a/max(c.a,.01));s+=t.rgb*q;w+=q;}
  o=vec4(s/w,c.a);}`;
const FS_DOWN=`in vec2 v;out vec4 o;uniform sampler2D tS;uniform float uFirst;
vec3 S(vec2 u){vec3 c=min(max(texture(tS,u).rgb,0.),vec3(240.));return uFirst>.5?c/(1.+max(c.r,max(c.g,c.b))*.04):c;}
void main(){vec2 e=1./vec2(textureSize(tS,0));
  vec3 a=S(v)*.125;a+=(S(v+e*vec2(-2,-2))+S(v+e*vec2(2,-2))+S(v+e*vec2(-2,2))+S(v+e*vec2(2,2)))*.03125;
  a+=(S(v+e*vec2(-2,0))+S(v+e*vec2(2,0))+S(v+e*vec2(0,-2))+S(v+e*vec2(0,2)))*.0625;
  a+=(S(v+e*vec2(-1,-1))+S(v+e*vec2(1,-1))+S(v+e*vec2(-1,1))+S(v+e*vec2(1,1)))*.125;o=vec4(a,1);}`;
const FS_UP=`in vec2 v;out vec4 o;uniform sampler2D tS,tB;uniform float uK;
void main(){vec2 e=1./vec2(textureSize(tS,0));vec3 a=texture(tS,v).rgb*4.;
  a+=(texture(tS,v+vec2(e.x,0)).rgb+texture(tS,v-vec2(e.x,0)).rgb+texture(tS,v+vec2(0,e.y)).rgb+texture(tS,v-vec2(0,e.y)).rgb)*2.;
  a+=texture(tS,v+e).rgb+texture(tS,v-e).rgb+texture(tS,v+vec2(e.x,-e.y)).rgb+texture(tS,v+vec2(-e.x,e.y)).rgb;
  o=vec4(mix(texture(tB,v).rgb,a/16.,uK),1);}`;
const FILM=`in vec2 v;out vec4 o;uniform sampler2D tS,tD,tB;
uniform float uSh;
vec3 scene(vec2 u){vec4 s=texture(tS,u);if(uSh>.01){vec2 e=1./vec2(textureSize(tS,0));vec3 a=texture(tS,u+vec2(e.x,0.)).rgb,b=texture(tS,u-vec2(e.x,0.)).rgb,c=texture(tS,u+vec2(0.,e.y)).rgb,d=texture(tS,u-vec2(0.,e.y)).rgb,mn=min(min(a,b),min(c,d)),mx=max(max(a,b),max(c,d));s.rgb=clamp(s.rgb+(s.rgb-(a+b+c+d)*.25)*uSh,min(mn,s.rgb),max(mx,s.rgb));}vec4 d=texture(tD,u);float c=max(abs(clamp((s.a-uCamF.w)*uRes.z,-26.,26.))*.5,d.a);
  return mix(dec(s.rgb),d.rgb,smoothstep(.45,1.5,c));}
vec3 plain(vec2 u){vec4 s=texture(tS,u);vec4 d=texture(tD,u);float c=max(abs(clamp((s.a-uCamF.w)*uRes.z,-26.,26.))*.5,d.a);return mix(max(s.rgb,0.),d.rgb,smoothstep(.45,1.5,c));}
vec3 tone(vec3 x){ // filmic curve with a soft highlight desaturation
  float p=max(x.r,max(x.g,x.b));x=mix(x,vec3(dot(x,vec3(.25,.6,.15))),.55*smoothstep(1.5,14.,p));
  x*=.92;vec3 a=x*(2.51*x+.03),b=x*(2.43*x+.59)+.14;return sat(a/b);}
vec3 srgb(vec3 c){return mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));}
float tri(vec2 p){float a=h21(p+fract(uMisc.w*.137)*91.),b=h21(p+47.+fract(uMisc.w*.137)*91.);return a+b-1.;}
`;

// ---------- iris and vessel bakes ----------
const IRIS_COMMON=`uniform vec4 uCr[30];uniform float uSeed;
float push(float th,float r){
  for(int i=0;i<30;i++){vec4 c=uCr[i];float d=th-c.x;d-=6.2831853*floor(d/6.2831853+.5);
    float e=exp(-pow(abs((r-c.y)/c.w),2.4));float w=c.z*e;
    th+=(d<0.?-1.:1.)*w*exp(-pow(d/(1.9*c.z+1e-4),2.));}
  return th;}
`;
const VS_IRIS=IRIS_COMMON+`uniform vec4 uA,uB;uniform vec2 uC; // A: count,r0,r1,width  B: h0,h1,wander,colour bias  C: jitter r, kind
out float s;out vec4 D;out float R;out float H;
void main(){
  int id=gl_InstanceID;float f=float(id);vec3 q=h13(f+uSeed*17.+uA.y*900.),q2=h13(f*1.7+uSeed*5.+311.);
  float n=43.,t=float(gl_VertexID/2)/n;float side=float(gl_VertexID&1)*2.-1.;
  float r0=uA.y+(q.x-.5)*uC.x,r1=uA.z+(q.y-.5)*uC.x;
  vec2 p[3];
  for(int k=0;k<3;k++){float tt=t+(float(k)-1.)*.01;float r=mix(r0,r1,tt);
    float th=6.2831853*(f+q.z)/uA.x;
    if(uC.y>.5)th+=(tt-.5)*(.16+.2*q2.y);
    if(uC.y>.5)r=uA.y+(q.x-.5)*uC.x+.022*sin(th*21.+uSeed)+.016*sin(th*47.+2.)+.03*(vn(vec2(th*3.,uSeed))-.5);
    th+=uB.z*(sin(r*(6.+6.*q2.x)+q2.y*6.3)*.55+sin(r*(17.+11.*q2.z)+q.x*6.3)*.18+(vn(vec2(th*7.,r*3.+uSeed))-.5)*2.0+(q2.z-.5)*4.*(r-.3)*step(uB.y,.6)+(q2.z-.5)*1.2*r);
    th=push(th,r);
    float R=mix(.2,1.,r);p[k]=R*vec2(cos(th),sin(th));if(k==1)D.w=r;}
  vec2 tg=normalize(p[2]-p[0]+1e-6);
  float w=uA.w*(.55+.9*q2.x)*(.35+.65*sin(PI*sat(t*.97+.015)))*(1.+.35*sin(t*17.+q.x*9.));
  s=side;H=mix(uB.x,uB.y,q2.z)*(.82+.18*sin(t*6.+q.y*6.3));R=D.w;D.xyz=vec3(q.y,q2.y,uB.w);
  gl_Position=vec4(p[1]+vec2(-tg.y,tg.x)*w*side,-H,1.);}`;
const FS_IRIS=`in float s;in vec4 D;in float R,H;layout(location=0) out vec4 c;layout(location=1) out vec4 h;
uniform vec3 uFib,uDeep,uCol,uPig;uniform vec4 uMix; // collarette radius, spread, pigment, brightness
void main(){
  float k=sqrt(max(1.-s*s,0.));
  float col=smoothstep(uMix.x+uMix.y,uMix.x-uMix.y*.4,R+.13*(D.x-.5)+(uMix.y>.25?.20*(D.y-.5):0.));
  vec3 f=mix(uFib,uFib*vec3(.88,.93,.98),D.x);f=mix(f,uCol*(.85+.35*D.y),col*(.70+.30*D.x));
  f=mix(uDeep*.7,f,sat((H-.12)*1.5+D.z));f*=(.70+.42*D.y)*(.66+.34*k);
  f*=mix(1.,.30,smoothstep(.74,.98,R));f=pow(f,vec3(1.18));
  c=vec4(sqrt(sat(f*uMix.w)),1.);h=vec4(H-.05*(1.-k),0,0,1);}`;
const FS_IRISBG=`in vec2 v;layout(location=0) out vec4 c;layout(location=1) out vec4 h;uniform vec3 uFib,uDeep,uCol,uPig;uniform vec4 uMix;uniform float uSeed;
void main(){vec2 p=v*2.-1.;float r=(length(p)-.2)/.8,a=atan(p.y,p.x);
  float n=fbm(vec2(a*14.,r*3.+uSeed))*.7+.3*vn(vec2(a*60.,r*9.));
  vec3 d=mix(uDeep*.38,uDeep*.9,n);d=mix(d,uCol*.35,smoothstep(uMix.x+.15,uMix.x-.05,r)*.7);
  gl_FragDepth=.9995;c=vec4(sqrt(sat(d*uMix.w)),1.);h=vec4(.04+.10*n,0,0,1);}`;
const FS_IRISN=IRIS_COMMON+`
#ifdef GOTHIC
#define PIT .10
#else
#define PIT .55
#endif
in vec2 v;layout(location=0) out vec4 o;layout(location=1) out vec4 c2;uniform sampler2D tH,tC;uniform vec3 uPig;uniform vec4 uMix;uniform vec4 uSpot[8];
float H(vec2 u){vec2 p=u*2.-1.;float r=(length(p)-.2)/.8,a=atan(p.y,p.x);float h=textureLod(tH,u,0.).r;
  // contraction furrows
  float f=0.;for(int i=0;i<5;i++){float fi=float(i);float rr=.50+.095*fi+.022*sin(a*(2.+fi)+fi*2.+uSeed)+.02*vn(vec2(a*4.,fi));
    f+=exp(-pow((r-rr)/.011,2.))*smoothstep(.30,.62,vn(vec2(a*1.9+fi*7.,uSeed)));}
  h-=.17*f;
  // pupillary ruff
  float b=abs(fract(a*70./6.2831853+.3*vn(vec2(a*20.,1.)))-.5)*2.;h+=.45*exp(-pow((r-.004)/.017,2.))*(1.-.55*b*b);
  return h*smoothstep(1.06,.93,r)+.0;}
void main(){vec2 e=vec2(1./float(textureSize(tH,0).x),0.);float h=H(v);
  vec2 g=vec2(H(v+e)-H(v-e),H(v+e.yx)-H(v-e.yx));
  vec2 e2=e*3.;vec2 g2=vec2(textureLod(tH,v+e2,1.).r-textureLod(tH,v-e2,1.).r,textureLod(tH,v+e2.yx,1.).r-textureLod(tH,v-e2.yx,1.).r);
  float ao=1.-sat((textureLod(tH,v,4.).r-h)*1.5)*.6-sat((textureLod(tH,v,6.).r-h)*1.2)*.4;
  o=vec4(g*.55+g2*.45,sat(ao),h);
  vec3 c=textureLod(tC,v,0.).rgb;c*=c;vec2 p=v*2.-1.;float r=(length(p)-.2)/.8,a=atan(p.y,p.x);
  float ru=smoothstep(.034,.0,r);c=mix(c,vec3(.030,.014,.007),ru*.95);
  for(int i=0;i<8;i++){vec4 s=uSpot[i];float d=length((p-s.xy)*(1.+.5*vn(p*30.)))/max(s.z,1e-4);c=mix(c,uPig*(.6+.8*vn(p*60.)),s.w*smoothstep(1.,.45,d));}
  c*=(.80+.4*vn(vec2(a*5.,r*4.)+uSeed))*mix(PIT,1.,smoothstep(.18,.55,h));
  c2=vec4(sqrt(sat(c)),1.);}`;
const VS_VEIN=`layout(location=0) in vec4 p;layout(location=1) in vec2 q;out float s;out float w;out float e;uniform float uS;
void main(){s=p.z;w=p.w;e=q.x;gl_Position=vec4(p.xy*uS,0.,1.);}`;
const FS_VEIN=`in float s,w,e;out vec4 o;uniform vec4 uM;void main(){float k=pow(max(1.-s*s,0.),1.3);o=uM*k*w;}`;

// ---------- the living eyeball ----------
const FS_FUND=`in vec2 v;out vec4 o;uniform sampler2D tV;
void main(){vec2 p=v*2.-1.;float n=fbm(p*7.),ch=fbm(p*vec2(26.,22.)+n*4.);
  vec3 c=mix(vec3(.50,.070,.010),vec3(.86,.205,.038),n);c*=.80+.40*smoothstep(.15,.85,ch);
  // striated nerve fibre layer
  vec2 dc=p-vec2(-.36,.02);float a=atan(dc.y,dc.x),r=length(dc);c+=vec3(.12,.06,.03)*vn(vec2(a*90.,r*3.))*exp(-r*2.6);
  vec4 V=textureLod(tV,v,0.);c*=exp(-V.r*vec3(.55,2.3,2.6)-V.g*vec3(1.1,2.9,2.8));c+=vec3(.35,.13,.06)*pow(V.r,6.)*.6;
  float m=length((p-vec2(.16,-.01))*vec2(1.,1.1));c*=1.-.72*exp(-m*m*34.);c+=vec3(.7,.4,.16)*exp(-m*m*9000.);
  float d=length(dc*vec2(1.12,1.))+.0015*sin(a*3.);float dk=smoothstep(.108,.092,d);
  vec3 dcz=mix(vec3(1.35,.80,.42),vec3(1.7,1.42,1.05),smoothstep(.066,.025,length(dc-vec2(.012,.0))));dcz*=.85+.25*vn(p*60.);
  dcz*=exp(-(V.r*vec3(.5,1.9,2.2)+V.g*vec3(1.,2.4,2.6))*smoothstep(.012,.05,d));c=mix(c,dcz,dk);
  c*=1.+.35*exp(-pow((d-.115)/.012,2.))*vec3(-.8,-.8,-.7);
  o=vec4(c,1.);}`;
const FS_GLOBE=`in vec3 P;out vec4 o;
uniform sampler2D tIC,tIN,tVe,tFu;
vec3 E2W(vec3 a){return mat3(uEye)*a;}vec3 W2E(vec3 a){return a*mat3(uEye);}
float sph(vec3 ro,vec3 rd,vec3 c,float r){vec3 q=ro-c;float b=dot(q,rd),h=b*b-dot(q,q)+r*r;return h<0.?-1.:-b-sqrt(h);}
const float IR=.505;const vec3 CC=vec3(0,0,.445);
#ifdef GOTHIC
// eight smaller pupils that part the fibres when nobody moves
float xp(int i,out vec2 c){float f=float(i),a=f*2.39996+.7+.35*sin(f*5.),R=IR*(.60+.26*fract(f*.618+.2));c=R*vec2(cos(a),sin(a));
  float o=smoothstep(f*.075,f*.075+.42,uMisc.z);return (.017+.017*fract(f*.37+.1))*o*(1.+.05*sin(uCam.w*1.3+f*2.));}
#endif
vec2 irisUV(vec2 p,out float rho){
#ifdef GOTHIC
  if(uMisc.z>.001)for(int i=0;i<8;i++){vec2 c;float w=xp(i,c);vec2 d=p-c;float l=length(d)+1e-5;p-=d/l*w*.95*exp(-pow(l/(w*2.4+1e-4),2.));}
#endif
  float r=length(p),pu=uPup.x;float a=atan(p.y,p.x);
#ifdef GOTHIC
  pu*=1.+(.13+.10*uCurC.a)*sin(a*2.+.7)+.085*sin(a*3.+2.1+.2*sin(uCam.w*.4))+.045*sin(a*5.+.4)+.10*(vn(vec2(a*7.,3.))-.5)+.13*(vn(vec2(a*31.,7.))-.5)*smoothstep(.0,.05,r);
#endif
  pu*=1.+.016*sin(a*3.+1.)+.010*sin(a*7.+2.);rho=(r-pu)/(IR-pu);
  float k=mix(1.25,.80,sat((uPup.x-.09)/.25));float q=rho>0.?pow(rho,k):rho;return .5+.5*p/max(r,1e-4)*mix(.2,1.,q);}
void main(){
  vec3 roW=uCam.xyz,rdW=normalize(P-uCam.xyz),ro=W2E(roW),rd=W2E(rdW);
  float tg=sph(ro,rd,vec3(0),1.),tc=sph(ro,rd,CC,.65);
  vec3 pg=ro+rd*tg,pc=ro+rd*tc;bool cor=tc>0.&&length(pc.xy)<.4925&&pc.z>.6;
  vec3 p=cor?pc:(tg>0.?pg:W2E(P));float r=length(p.xy);
  vec3 nc=normalize(p-CC),ng=normalize(p),n=normalize(mix(nc,ng,smoothstep(.435,.585,r)));
  n=normalize(n+ng*.0-normalize(vec3(p.xy,0.)+1e-5)*.16*exp(-pow((r-.51)/.035,2.))); // limbal sulcus
  vec3 pw=E2W(p),nw=E2W(n),V=-rdW;
  float lim=smoothstep(.448,.530,r+.022*(vn(p.xy*9.+3.)-.5)+.012*(vn(p.xy*31.)-.5));
  float eU=edgeU(pw.x*1.135)-pw.y*1.135,eL=pw.y*1.135-edgeL(pw.x*1.135);
  // occlusion from lids and lash curtain
  float ao=scleraO(pw);
  float sh=shadowK(pw,nw),sc=shadowC(pw,nw);
  vec3 K=uKeyC.rgb*uKey.w,cl=uCur.xyz-pw;float d2=dot(cl,cl);cl/=sqrt(d2);vec3 CL=uCurC.rgb*uCur.w/(d2+.12);
  // ---- sclera ----
  float ph=acos(clamp(normalize(p).z,-1.,1.));vec2 ve=.5+.5*normalize(p.xy+1e-6)*ph/1.75;
  vec3 col=vec3(0);vec4 v0=texture(tVe,ve);vec2 px=vec2(length(dFdx(P.xy)),length(dFdy(P.xy)));
  if(lim>.0){
    float irr=uPup.y,pul=1.+.10*uMisc.y;
    vec3 a=scleraA(p.xy);
#ifdef GOTHIC
    a=mix(vec3(.46,.425,.315),vec3(.40,.385,.325),smoothstep(.95,.52,r))*(.78+.4*fbm(p.xy*3.));irr=.10+.45*irr;pul=1.+.55*uMisc.y;v0.g*=1.2+.4*uMisc.y;v0.r=pow(v0.r,.9)*1.25;v0.b*=.16;
#endif
    a=mix(a,vec3(.60,.50,.41),.12*vn(p.xy*5.));
    a*=.95+.09*fbm(p.xy*9.);
    float deep=v0.g,fine=v0.r,cap=v0.b;
    a*=exp(-(deep*vec3(.36,.42,.26)*.45+fine*vec3(.30,1.55,1.45)*(.45+1.1*irr)*pul+cap*vec3(.10,1.0,.95)*(.07+1.15*irr)));
#ifdef GOTHIC
    {float hb=smoothstep(.615,.72,fbm(p.xy*2.6+vec2(3.7,1.2))+.16*(vn(p.xy*17.)-.5))*smoothstep(.50,.60,r);a=mix(a,vec3(.155,.010,.008)*(.7+.6*vn(p.xy*30.)),hb*.90);irr*=.12;a=mix(a,vec3(.085,.075,.070),.92*smoothstep(.74,.53,r+.05*(vn(p.xy*8.)-.5)));}
#endif
    a=mix(a,a*vec3(1.,.66,.62),irr*.55+.16*smoothstep(.7,1.,abs(p.x)));
    a=mix(a,vec3(.255,.240,.225),.62*smoothstep(.615,.490,r)); // limbal greying
    vec3 nb=normalize(nw+.05*vec3(vn(p.xy*26.)-.5,vn(p.xy*26.+9.)-.5,0.));
    vec3 wr=vec3(.44,.30,.25);
    vec3 d1=max((dot(nb,uKey.xyz)+wr)/(1.+wr),0.),dd=max((dot(nb,cl)+wr)/(1.+wr),0.);
    vec3 s3=vec3(mix(sh,sqrt(sh),.6),mix(sh,sqrt(sh),.25),mix(sh,sqrt(sh),.2)),c3=vec3(mix(sc,sqrt(sc),.6),mix(sc,sqrt(sc),.25),sc);
    vec3 ao3=pow(vec3(ao),vec3(.90,1.03,1.06));
    col=a*(d1*s3*K/PI+dd*c3*CL/PI+vec3(.044,.044,.046))*ao3;
  }
  // ---- through the cornea ----
  if(lim<1.){
    vec3 rr=refract(rd,nc,1./1.376);
    const float ZI=.812;const float HH=.042;
    float tt=(ZI+HH-p.z)/rr.z;vec3 q=p+rr*max(tt,0.);float rho;vec2 uv=irisUV(q.xy,rho);
    float lod=max(0.,log2(max(px.x,px.y)*float(textureSize(tIN,0).x)/(2.*IR)*1.05));
    vec3 st=rr*(HH*1.5/-rr.z)/14.;vec4 nh=vec4(0);float hp=0.;vec3 q0=q;
    for(int i=0;i<14;i++){q0=q;q+=st;uv=irisUV(q.xy,rho);float h=ZI+HH*(textureLod(tIN,uv,lod).w-.5*0.)-.030*rho*0.;if(q.z<h)break;}
    vec3 a0=q0,b0=q;for(int i=0;i<4;i++){vec3 m=(a0+b0)*.5;uv=irisUV(m.xy,rho);float h=ZI+HH*textureLod(tIN,uv,lod).w;if(m.z<h)b0=m;else a0=m;}
    q=b0;uv=irisUV(q.xy,rho);nh=textureLod(tIN,uv,lod);
    vec3 a=textureLod(tIC,uv,lod).rgb;a*=a;
#ifdef GOTHIC
    {float an=atan(q.y,q.x),w=vn(vec2(an*5.,rho*4.))*.5,s=1.-smoothstep(.0,.055+.05*rho,abs(vn(vec2(an*13.+w*3.,rho*3.5+w))-.5)),s2=1.-smoothstep(.0,.05,abs(vn(vec2(an*29.+w*4.,rho*5.+9.))-.5));
      float red=max(s,.7*s2)*smoothstep(.34,1.02,rho+.35*(vn(vec2(an*3.,1.))-.5));a=mix(a,vec3(.135,.006,.006)*(1.+.35*uMisc.y),sat(red*.92+.45*smoothstep(.90,1.05,rho)));}
#endif
    float bs=11.5*float(textureSize(tIN,0).x)/4096.;
    vec3 ni=normalize(vec3(-nh.xy*bs*mix(.22,1.,smoothstep(.30,.62,nh.w)),1.));
    vec3 lk=W2E(uKey.xyz),lc=W2E(cl);vec3 k1=normalize(lk+vec3(0,0,.45)),k2=normalize(lc+vec3(0,0,.55));
    // self shadow in the fibre relief
    float s1=0.,s2=0.;float jit=.5;
    for(int i=1;i<=7;i++){float f=(float(i)-jit+.5)/7.;float r2;vec2 u1=irisUV(q.xy+k1.xy/k1.z*HH*f*.9,r2);s1=max(s1,(textureLod(tIN,u1,lod+.5).w-nh.w-f*.9)*(1.4-f));
      u1=irisUV(q.xy+k2.xy/k2.z*HH*f*.9,r2);s2=max(s2,(textureLod(tIN,u1,lod+.5).w-nh.w-f*.9)*(1.4-f));}
    s1=exp(-s1*3.8);s2=exp(-s2*3.8);
    // corneal caustic: light pools on the side opposite the source
    vec2 e=q.xy/IR;float c1=.50+1.75*pow(sat(.5-.62*dot(e,lk.xy/max(length(lk.xy),.2))*length(lk.xy)*1.2),2.),c2=.60+2.2*pow(sat(.5-.62*dot(e,lc.xy)),2.);
    float aoi=nh.z;aoi*=mix(1.,.38,smoothstep(.76,1.0,rho))*mix(.55,1.,smoothstep(-.02,.10,rho));
    vec3 l1=K*sh*s1*(sat(dot(ni,k1))*.85+.15)*c1,l2=CL*sc*s2*(sat(dot(ni,k2))*.85+.15)*c2;
    vec3 rad=normalize(vec3(-q.y,q.x,0.)+1e-5);float fs=pow(sat(1.-abs(dot(ni,normalize(k1+W2E(V))))),2.);
    vec3 ic=a*((l1+l2)*1.05/PI*.80+vec3(.060,.060,.064)*aoi)*mix(aoi,1.,.25);
    ic+=(l1+l2)*pow(sat(dot(ni,normalize(k2+W2E(V)))),22.)*.012*aoi;
    // ---- pupil and what lies behind it ----
    float edge=smoothstep(.004,-.010,rho);
    vec3 pu=vec3(.0009,.0010,.0014);
#ifdef GOTHIC
    edge=smoothstep(.030,-.012,rho+.05*(vn(vec2(atan(q.y,q.x)*46.,rho*18.))-.5));float il=uPup.w,ro_=0.;
    // drifting cold stars, far beyond the back of the eye
    for(int k=0;k<4;k++){float f=float(k);vec2 u=rot(f*1.1+uCam.w*.006*(1.+f))*(q.xy*(5.+f*2.6)+rr.xy*(3.+f*2.)*1.6)*mix(3.4,6.2,il)+f*13.1+vec2(uCam.w*.012,uCam.w*.004);vec2 c=floor(u),j=h22(c+f*7.);float h=h21(c+f*31.),m=length(u-c-.2-.6*j);
      float tw=.7+.3*sin(uCam.w*(.5+h*1.4)+h*40.);pu+=mix(vec3(.55,.72,1.),vec3(1.,.93,.82),step(.86,h))*step(.62,h)*pow(h,7.)*tw*(.055+1.5*il)*(exp(-m*m*mix(900.,1300.,il))+.05*exp(-m*m*60.)*il);}
    pu+=vec3(.010,.014,.026)*il*pow(fbm(q.xy*9.+rr.xy*6.+uCam.w*.01),2.)*2.;
    for(int i=0;i<8;i++){vec2 c;float w=xp(i,c);if(w>.0005){vec2 d=q.xy-c;float l=length(d),n=vn(vec2(atan(d.y,d.x)*4.,float(i)*3.))-.5;float ho=smoothstep(w*1.12,w*.80,l*(1.+.42*n));
      ic=mix(ic*(1.-.55*smoothstep(w*2.3,w,l)),pu*1.4,ho);vec2 g=d-W2E(V).xy*w*.9-vec2(-.25,.28)*w;ic+=vec3(.6,.72,.95)*.55*ho*smoothstep(w*.17,w*.07,length(g));}}
#else
    vec2 pp=q.xy/max(uPup.x,.02);vec3 dir=normalize(vec3(pp*.56+rr.xy*1.3,-1.));
    float tb=sph(vec3(pp*.02,.5),-dir,vec3(0),.95);vec3 qb=vec3(pp*.02,.5);{float b=dot(qb,dir),h=b*b-dot(qb,qb)+.9025;qb+=dir*(-b+sqrt(max(h,0.)));}
    vec3 fu=textureLod(tFu,.5+.5*qb.xy/1.02,0.).rgb;float il=uPup.w;
    float vg=smoothstep(1.08,.25,length(pp));
    pu+=fu*(il*.62*mix(.12,1.,vg)*(1.+.08*uMisc.y));
    pu+=vec3(.75,.085,.02)*uCurC.a*.030*exp(-dot(pp-cl.xy*.5,pp-cl.xy*.5)*2.6)*(1.-sat(il*2.)); // red reflex
#endif
    ic=mix(ic,pu,edge);
    ic*=1.-.80*smoothstep(.385,.495,r); // limbal ring
    col=mix(ic,col,lim);
  }
  // ---- tear film ----
  float gz=1.-.90*sat(uPup.w);
  float wet=uPup.z,mw=.030+.030*wet;
#ifdef GOTHIC
  mw=.075+.02*sin(pw.x*7.);
#endif
 
  float mL=exp(-pow(max(eL-.012,0.)/mw,2.)),mU=exp(-pow(max(eU-.012,0.)/(mw*.55),2.));
  vec2 dn=vec2(vn(p.xy*15.+uCam.w*.12)-.5,vn(p.xy*15.+50.-uCam.w*.10)-.5)*mix(.006,.045,lim)+vec2(vn(p.xy*52.)-.5,vn(p.xy*52.+20.)-.5)*mix(.0008,.030,lim);
  vec3 nf=normalize(nw+E2W(vec3(dn,0.))+vec3(0,1,.25)*mL*1.15-vec3(0,1,-.2)*mU*.9);
  vec3 R=reflect(rdW,nf);float fr=.024+.976*pow(1.-max(dot(nf,V),0.),5.);
  vec2 lm=lidMirror(pw,R);float cov=(1.-lm.x)*(1.-.93*lm.y);
  float lodE=mix(.8,2.2,lim);vec3 rf=env(R,lodE)*(uKey.w/2.6);
  rf=mix(vec3(.035,.022,.018)*(.3+K*.12+CL*.22),rf,cov);
  col+=gz*rf*fr*mix(1.,.80,lim)*mix(.45,1.,smoothstep(-.02,.10,eU));
  // the warm fill is a small shaded lamp that travels with the pointer
  vec3 lv=uCur.xyz-pw;float tl=dot(lv,R);if(tl>0.){vec3 q=R*tl-lv;float d=length(q.xy*vec2(1.,1.2));col+=gz*vec3(1.,.60,.30)*uCur.w*5.*smoothstep(.17,.09,d)*fr*cov;}
  col+=K*sh*spec(nf,V,uKey.xyz,.19,.03)*.5*lim;
  o=vec4(enc(col),pw.z);}`;
const FS_FLOOR=`in vec3 P,N;in vec2 U;out vec4 o;
void main(){vec3 V=normalize(uCam.xyz-P);vec3 n0=normalize(N);vec2 q=U*70.;float e=.3;
  vec3 n=normalize(n0+vec3(vn(q)-vn(q+vec2(e,0)),vn(q)-vn(q+vec2(0,e)),0.)*.45);
  float ca=smoothstep(.17,.09,length((U-vec2(-1.255,-.115))*vec2(1.,1.35)));
  float wh=smoothstep(-1.02,-.96,U.x);vec3 a=mix(vec3(.56,.30,.255),vec3(.60,.27,.215),ca);a*=.86+.26*fbm(U*22.);a=mix(a,scleraA(U)*vec3(.93,.80,.77),wh);n=normalize(mix(n,normalize(vec3(U,.42)),wh*.9));
  a*=exp(-mix(1.,.5,wh)*vec3(.10,.95,.85)*((1.-smoothstep(0.,.09,abs(vn(U*vec2(11.,24.)+3.*vn(U*9.))-.5)))*.55+(1.-smoothstep(0.,.12,abs(vn(U*vec2(19.,40.)+2.*vn(U*17.))-.5)))*.35+uPup.y*.6));
  
#ifdef GOTHIC
  a=mix(a,mix(vec3(.20,.115,.10),vec3(.155,.115,.090),wh)*(.7+.6*fbm(U*16.)),.86);
#endif
  a=mix(a,vec3(.70,.55,.42),ca*.35*smoothstep(.55,.75,vn(U*52.)));
  float ao=scleraO(P);ao=mix(ao,sqrt(ao),1.-wh);ao=max(ao,.52*smoothstep(-1.02,-1.16,U.x));a*=mix(vec3(1.),vec3(1.,.42,.40),uPup.y*wh);ao*=mix(1.,.80,wh*step(0.,U.x));ao=max(ao,.26*step(.8,U.x));
  ao*=mix(1.,.55,exp(-pow((U.x+1.108+.9*(U.y+.115)*(U.y+.115))/.018,2.)));
  float sh=mix(shadowK(P,n0),1.,mix(.30,.12*step(.5,U.x),wh)),sc=shadowC(P,n0);vec3 cl=uCur.xyz-P;float d2=dot(cl,cl);cl/=sqrt(d2);float at=uCur.w/(d2+.12);
  float ww=mix(.3,.30,wh),w1=sat(dot(n,uKey.xyz)*(1.-ww)+ww),w2=sat(dot(n,cl)*(1.-ww)+ww);
  vec3 c=a*(uKeyC.rgb*uKey.w*w1*vec3(sqrt(sh),sh,sh)/PI+uCurC.rgb*at*w2*sc/PI+vec3(.030,.034,.045))*ao;
  vec3 R=reflect(-V,n);float f=(.03+.97*pow(1.-max(dot(n,V),0.),5.))*(1.-.93*wh);sc*=1.-.0*wh;
  c+=env(R,2.6)*f*ao*.55+(uCurC.rgb*at*sc*spec(n,V,cl,.13,.03)*ao+uKeyC.rgb*uKey.w*sh*spec(n,V,uKey.xyz,.19,.03)*ao*.6)*(1.-wh);
  o=vec4(enc(c),P.z);}`;

// ---------- the night outside: a moon far too large, and spires ----------
const FS_ENV=`in vec2 v;out vec4 o;
float spire(vec2 p,float x,float h,float w){p.x-=x;float b=step(p.y,h*.55)*smoothstep(.004,-.004,abs(p.x)-w),t=smoothstep(.004,-.004,abs(p.x)-w*1.12*sat((h-p.y)/(h*.45+.2)))*step(p.y,h);
  float c=step(abs(p.x),.0022)*step(p.y,h+.022)+step(abs(p.y-h-.012),.0022)*step(abs(p.x),.008);return max(max(b,t),c);}
void main(){vec2 u=(v*2.-1.)/.9;float r=length(u);
  float fo=fbm(u*2.2+vec2(3.,1.)),cl=fbm(vec2(u.x*2.2,u.y*6.)+fo*1.4);
  vec3 c=vec3(.010,.014,.022)+vec3(.050,.068,.100)*smoothstep(-.35,.7,u.y)*(.35+cl);
  vec2 mc=vec2(-.235,.190),m=u-mc;float d=length(m);const float MR=.285;
  float mare=fbm(m*7.+2.)*.6+fbm(m*17.)*.4;vec3 mo=vec3(.90,.95,1.)*(3.2+10.5*smoothstep(.25,.72,mare))*(.72+.28*sqrt(sat(1.-d*d/(MR*MR))));
  float ve=smoothstep(.45,.75,fbm(vec2(u.x*3.,u.y*13.)+5.));
  c+=vec3(.50,.66,.92)*(1.5*exp(-max(d-MR,0.)*8.)+.35*exp(-max(d-MR,0.)*2.4))*(1.-.45*ve)*step(MR,d);
  c=mix(c,mo*(1.-.72*ve),smoothstep(.004,-.004,d-MR));
  float s=0.;for(int i=0;i<13;i++){float f=float(i),h=h11(f*3.7);s=max(s,spire(u-vec2(0.,-.115),-.86+f*.135+.05*h11(f),.02+.20*h*h+.13*exp(-pow((f-6.6)*.60,2.)),.013+.016*h11(f+8.)));}
  float gr=u.y+.105-.05*vn(vec2(u.x*14.,1.))-.02*step(.5,fract(u.x*9.));s=max(s,smoothstep(.004,-.004,gr));
  vec3 fog=vec3(.10,.135,.19)*smoothstep(-.45,.10,u.y)*(.4+.8*fbm(vec2(u.x*3.,u.y*8.)+9.));
  c=mix(c,vec3(.004,.005,.008)+fog*.35*smoothstep(.35,-.1,u.y),s);
  vec2 g=u-vec2(-.55,-.62);c+=vec3(1.,.42,.12)*(3.*smoothstep(.030,.014,length(g*vec2(1.5,.75)))+.28*exp(-length(g)*5.));
  o=vec4(c*smoothstep(1.4,.95,r),1.);}`;
// ---------- the shell: relief is a function, so its slopes are exact ----------
const RELIEF=`float gn(vec2 p){return vn(p)-.5;}
// foliate scrollwork: a vine with spirals curling off alternate sides
float scroll(vec2 p){float k=3.14159,s=sin(p.x*k),y=p.y-.24*s;float d=abs(y)*.92;float id=floor(p.x),sg=mod(id,2.)<.5?1.:-1.;vec2 q=vec2(fract(p.x)-.5,p.y+sg*.16);
  float r=length(q),a=atan(q.y*sg,q.x);float sp=abs(fract((a+log(r+.02)*3.2)/6.2831853+.5)-.5)*r*2.1;d=min(d,mix(9.,sp,step(r,.33)*step(.045,r)));d=min(d,abs(r-.045));
  vec2 l=vec2(abs(fract(p.x*2.)-.5)-.22,abs(p.y)-.42);l=rot(.6)*l;d=min(d,abs(length(l*vec2(1.,2.2))-.10));return d;}
// the socket is an oval: signed distance to it and arc length along it
vec2 oval(vec2 p){vec2 q=p-vec2(-.03,-.035);float b=q.y>0.?.625:.800,a=1.60;vec2 ab=vec2(a,b);float k=length(q/ab)+1e-4,e=k*(k-1.)/length(q/(ab*ab));
  float th=atan(abs(q.y)/b,abs(q.x)/a),s=0.;for(int i=0;i<10;i++){float t=th*(float(i)+.5)/10.;s+=sqrt(a*a*sin(t)*sin(t)+b*b*cos(t)*cos(t))*th/10.;}
  float Q=0.;for(int i=0;i<10;i++){float t=1.5707963*(float(i)+.5)/10.;Q+=sqrt(a*a*sin(t)*sin(t)+b*b*cos(t)*cos(t))*.15707963;}
  return vec2(e,s/Q*sign(q.x+1e-5)*1.);}
struct Sh{float h,type,tis,seam,grv;}; // height, 0 iron .. 1 silver, flesh, seams, engraving
float bead(float t,float w){return sqrt(max(1.-t*t/(w*w),0.))*w;}
Sh shell(vec2 p){Sh s;float x=p.x,u=lidu(x),yu=cantY(x)-fLo(u)*.385,yl=cantY(x)-fLo(u)*.505,eu=p.y-yu,el=yl-p.y,up=step(yu,p.y);
  float d=up>.5?eu:el;vec2 ov=oval(p);float ED=d-ov.x;s.h=0.;s.type=0.;s.seam=9.;s.grv=9.;
  float out_=smoothstep(1.36,1.62,abs(x+.2));
  if(ov.x<0.){ // eyelid: silver plates like overlapping feathers
    s.type=1.;float w=up>.5?.285:.200,t=(x+.2)*(1.+.22*(up>.5?d:-d))/w+.13*(up>.5?1.:-1.),i=floor(t),f=fract(t);float ar=.045*pow(abs(f-.5)*2.,2.2);
    s.h+=.026*f-.010*smoothstep(.93,1.,f)+.007*bead(f-.07,.05)*10.*.1;s.seam=min(s.seam,min(f,1.-f)*w);
    vec2 q=vec2((up>.5?d:d+.02)/w*2.1+i*.5,(f-.52)*1.28);float g=scroll(q)*w*.5,fr=smoothstep(.10,.16,f)*smoothstep(.94,.88,f)*smoothstep(.075,.10,d)*smoothstep(-.004,-.035,ov.x);
    s.grv=mix(9.,g,step(.5,fr));s.h-=.0052*smoothstep(.0062,.0018,g)*fr;
    float b=min(abs(f-.13),abs(f-.91))*w;s.h-=.004*smoothstep(.0055,.002,b)*step(.05,d);
    s.h+=.006*smoothstep(.03,.0,abs(d-.045-ar*.0))*step(d,.075);
    s.h+=.004*gn(p*9.)+.0016*gn(p*47.); // dents from a century of hands
  }else{
    float e=ov.x;
    // three rolled mouldings round the socket
    s.h+=bead(e-.040,.036)*1.0+bead(e-.100,.017)+bead(e-.150,.026)*.9;s.type=mix(s.type,1.,step(abs(e-.100),.020)*.9);
    float rope=sin(ov.y*(p.y>-.035?178.:192.)+e*60.);s.h+=.006*rope*smoothstep(.018,.010,abs(e-.100));
    s.seam=min(s.seam,abs(e-.0775)+.004);s.seam=min(s.seam,abs(e-.122)+.004);
    // arcade of pointed arches standing outward from the rim
    float N=p.y>-.035?5.:6.,cs=ov.y*N,id=floor(cs);float wid=(p.y>-.035?1.80:1.93)/N*(1.+max(e-.2,0.)*.55);float ax=(fract(cs)-.5),W=.36;
    float t=(e-.200)/(wid*.80),h0=.42; // along the arch
    float ap;if(t<h0)ap=max(abs(ax)-W,-t);else ap=max(length(vec2(abs(ax)+W*.55,t-h0))-W*1.55,-1.);
    float st=(id==0.||id==-1.||id==13.||id==-13.||id==12.)?1.:0.;
    float in_=smoothstep(.02,-.02,ap);s.h-=.050*smoothstep(.0,-.10,ap);s.h+=.016*smoothstep(.055,.0,abs(ap-.035))+.007*smoothstep(.03,.0,abs(ap+.085));
    // tracery inside: two lancets and a foil
    vec2 q=vec2(ax,t);float mu=abs(ax);mu=mix(9.,mu,step(t,h0+.05));float fo=abs(length(q-vec2(0.,h0+.20))-.105);float la=abs(length(vec2(abs(abs(ax)-W*.5)+W*.24,q.y-h0+.12))-W*.70);la=mix(9.,la,step(h0-.12,t));
    float tr=min(min(mu,fo),la);s.h+=.034*smoothstep(.052,.020,tr)*in_;
    s.type=max(s.type,.0);s.type=mix(s.type,.8,smoothstep(.045,.030,abs(ap-.035)));
    // buttress between arches, capped with a small crocket
    float bu=abs(abs(ax)-.5);s.h+=.030*smoothstep(.055,.030,bu)*step(0.,t)*smoothstep(1.35,1.25,t);s.h+=.020*smoothstep(.09,.04,length(vec2(bu,(t-1.42)*.8)));
    // engraved spandrels and outer band
    float ou=smoothstep(.02,.06,ap)*step(t,1.62)*step(.9,t);float g=scroll(vec2(cs*2.,(t-1.40)*2.6))*wid*.42;s.h-=.0050*smoothstep(.0062,.002,g)*ou*(1.-smoothstep(.10,.06,length(vec2(bu,t-1.42))));s.grv=min(s.grv,mix(9.,g,step(.5,ou)));
    float ob=e-.200-1.52*wid*.80;s.h+=bead(ob,.030)+.010*smoothstep(-.01,.03,ob);s.seam=min(s.seam,abs(ob-.036)+.003);
    // rivets
    float rv=length(vec2((fract(cs*1.+.5)-.5)*wid,ob-.085));s.h+=.020*sqrt(max(1.-pow(rv/.026,2.),0.));s.type=mix(s.type,.55,step(rv,.027));s.seam=min(s.seam,abs(rv-.028));
    // big plates beyond, with joints
    vec2 bp=vec2(cs*.5,ob*1.6);if(ob>.12){float j=min(abs(fract(cs/3.+.5)-.5)*3.*wid,abs(ob-.62));s.h-=.018*smoothstep(.012,.004,j);s.seam=min(s.seam,j);}
    // casting texture and corrosion pits
    float pit=0.;for(int k=0;k<3;k++){float sc=16.*pow(2.1,float(k));vec2 z=p*sc+float(k)*9.,i=floor(z);float o=step(.60,h21(i+3.));pit+=o*smoothstep(.34,.0,length(z-i-.3-.4*h22(i)))/pow(1.8,float(k));}
    s.h-=.0085*pit*(1.-s.type*.8);s.h+=.0055*gn(p*13.)+.0035*gn(p*41.)*(1.-s.type)+.0014*gn(p*130.);
  }
  // scratches
  for(int k=0;k<4;k++){float f=float(k);vec2 z=rot(f*.9+.3)*p*vec2(3.2,34.)+f*7.;vec2 i=floor(z),w=fract(z);float o=step(.80,h21(i+f));s.h-=.0011*o*smoothstep(.10,.02,abs(w.y-.5+.3*(w.x-.5)))*smoothstep(0.,.2,w.x)*smoothstep(1.,.8,w.x);}
  // flesh that has crept over the metal
  float cz=smoothstep(1.62,1.30,abs(x+.2));float gr=.010+.075*fbm(vec2(x*4.2,up*7.+1.3))*smoothstep(.25,.6,fbm(vec2(x*2.1+3.,up*3.)))+.10*exp(-pow((x+1.50)/.20,2.))+.05*exp(-pow((x-1.12)/.12,2.));
  gr+=.05*pow(vn(vec2(x*19.,up*5.)),4.);gr*=cz;float te=smoothstep(gr+.012,gr-.012,d)*step(.002,gr);
  s.tis=te;float fh=.016*smoothstep(gr+.006,gr-.035,d)+.004*gn(p*38.)+.0025*gn(p*95.);s.h=mix(s.h,.014+fh,te);
  return s;}
`;
const FS_SHELLH=RELIEF+`in vec2 v;layout(location=0) out vec4 o;layout(location=1) out vec4 c;void main(){Sh s=shell((v*2.-1.)*2.75);o=vec4(s.h,sat(1.-smoothstep(.002,.016,min(s.seam,s.grv*1.6))),0.,1.);c=vec4(s.type,s.tis,0.,1.);}`;
// slopes from a baked height, so the heavy pattern code is compiled once and run once
const FS_HGRAD=`out vec4 o;uniform sampler2D tS;uniform float uK;float H(ivec2 a){return texelFetch(tS,clamp(ivec2(gl_FragCoord.xy)+a,ivec2(0),textureSize(tS,0)-1),0).r;}
void main(){vec2 g=vec2(H(ivec2(1,0))-H(ivec2(-1,0)),H(ivec2(0,1))-H(ivec2(0,-1)))*uK;vec4 c=texelFetch(tS,ivec2(gl_FragCoord.xy),0);o=vec4(clamp(g,-3.,3.),c.g,c.r);}`;
const FS_SHELLM=`in vec2 v;out vec4 o;uniform sampler2D tN,tC;void main(){vec2 p=(v*2.-1.)*2.75;vec2 s=textureLod(tC,v,0.).rg;vec4 n=textureLod(tN,v,0.);
  float a=n.w-textureLod(tN,v,4.).w,b=n.w-textureLod(tN,v,6.5).w;float wear=sat(a*78.+b*16.-.16+.85*(fbm(p*5.)-.5)),rec=sat(-a*120.-b*26.+n.z*.75+.1);
  float grime=sat(rec*1.15+.55*smoothstep(.42,.72,fbm(p*3.1+7.))*.6+.25*fbm(p*17.)-.12);
  o=vec4(s.x,grime,wear*(1.-rec),s.y);}`;
const FS_SHELL=`in vec3 P,N,Tg;in vec2 U;in vec2 I;flat in int S;out vec4 o;uniform sampler2D tN,tM;
void main(){vec2 u=.5+U/5.5;vec4 n=texture(tN,u),m=texture(tM,u);vec3 Ng=normalize(N),T=normalize(Tg-Ng*dot(Ng,Tg)),B=cross(Ng,T),V=normalize(uCam.xyz-P);
  float has=S==1?0.:smoothstep(.005,.05,thick(P.x)),mar=has*smoothstep(1.,.66,I.y),tis=max(m.a,mar);
  // small extra grain up close
  vec2 q=U*210.;vec2 mg=vec2(vn(q)-vn(q+vec2(.4,0)),vn(q)-vn(q+vec2(0,.4)))*.35;
  vec3 Nd=normalize(Ng-(T*(n.x+mg.x*(1.-tis))+B*(n.y+mg.y*(1.-tis)))*mix(1.,.12,mar));
  float yc=creaseY(P.x),k=creaseK(P.x),dc=P.y-yc,ao=1.;if(S==1)ao*=1.-k*.55*exp(-dc/.03);if(S==0)ao*=1.-k*.78*exp(min(dc,0.)/.085);
  ao*=1.-.72*m.g*(1.-tis);
  float ty=m.r,wear=m.b,gm=m.g,soot=smoothstep(.2,-.9,U.y)*smoothstep(.4,.7,fbm(U*3.))*.6;
  // iron: near-black oxide with rust ghosts. silver: sulphide tarnish over bright wear
  float bl=fbm(U*7.);vec3 iron=mix(vec3(.034,.034,.037),vec3(.075,.052,.040),smoothstep(.5,.75,fbm(U*5.+3.))*.6);iron=mix(iron,vec3(.30,.30,.31),wear*wear*.75);
  vec3 tar=mix(vec3(.105,.098,.088),vec3(.23,.205,.17),bl);tar=mix(tar,vec3(.10,.115,.14),smoothstep(.45,.75,fbm(U*4.+11.))*.6);vec3 sil=mix(tar,vec3(.83,.81,.76),sat(wear*1.05+.16*bl-.10));
  vec3 F0=mix(iron,sil,ty);F0=mix(F0,vec3(.018,.015,.012),sat(gm*.9+soot*.7));float ro=mix(mix(.62,.40,wear),mix(.46,.24,wear),ty);ro=mix(ro,.85,sat(gm*.8+soot));
  ro=calmR(Nd,ro);
  // dried water spots
  vec2 z=U*13.,i=floor(z);float ws=abs(length(z-i-.3-.4*h22(i))-.10-.12*h21(i))*step(.72,h21(i+9.));ws=smoothstep(.035,.0,ws)*step(.001,h21(i));ro=mix(ro,ro+.18,ws);F0*=1.-.28*ws;
  vec3 df=mix(vec3(.030,.026,.022)*(gm+.15),vec3(.045,.043,.04),ty*.4);
  float sh=shadowK(P,Ng),sc=shadowC(P,Ng);vec3 K=uKeyC.rgb*uKey.w*sh,cl=uCur.xyz-P;float d2=dot(cl,cl);cl/=sqrt(d2);vec3 C=uCurC.rgb*uCur.w/(d2+.12)*sc,L=uKey.xyz;
  vec3 am=mix(vec3(.022,.018,.016),vec3(.050,.066,.092),Nd.y*.5+.5);
  vec3 c=df*(K*sat(dot(Nd,L))+C*sat(dot(Nd,cl))+am)+F0*(K*spec(Nd,V,L,ro,1.)+C*spec(Nd,V,cl,ro,1.))+F0*am*1.3;
  float fr=pow(1.-facing(Nd,V),5.);c+=env(reflect(-V,Nd),mix(3.6,7.,ro))*mix(F0,vec3(1.),fr*(1.-ro)*.6)*.95;c*=ao;
  if(tis>.001){ // living edge
    vec3 a=mix(vec3(.205,.118,.102),vec3(.270,.200,.180),fbm(U*9.));a*=.7+.55*fbm(U*24.);a*=exp(-vec3(.25,1.5,1.4)*(1.-smoothstep(0.,.07,abs(vn(U*vec2(15.,22.)+2.*vn(U*9.))-.5)))*(.7+.5*uMisc.y));a=mix(a,vec3(.12,.03,.025),.6*smoothstep(.5,.75,fbm(U*13.+4.)));
    vec3 w=vec3(.42,.20,.14),d1=max((dot(Nd,L)+w)/(1.+w),0.),d3=max((dot(Nd,cl)+w)/(1.+w),0.);
    vec3 t=a*(K*d1+C*d3)/PI*1.15+a*am*1.2+(K*spec(Nd,V,L,.26,.035)+C*spec(Nd,V,cl,.26,.035))*.7+env(reflect(-V,Nd),2.8)*(.030+.5*fr);
    c=mix(c,t*mix(1.,.62,S==0?mar:0.)*(S==0?sat(ao+.2):1.),smoothstep(.2,.8,tis));}
  o=vec4(enc(c),P.z);}`;
const FS_NEEDLE=`in vec3 P,T;in vec3 W;in vec2 U;flat in vec3 K;out vec4 o;
void main(){vec3 V=normalize(uCam.xyz-P),t=normalize(T);float s=clamp(U.y,-1.,1.);vec3 F=normalize(cross(W,t));if(dot(F,V)<0.)F=-F;vec3 N=normalize(W*s+F*sqrt(max(1.-s*s,0.)));
  float q=vn(vec2(U.x*26.+K.y*9.,s*1.5+K.x*40.)),ta=smoothstep(.35,.75,vn(vec2(U.x*7.+K.y*5.,K.x*30.)));vec3 F0=mix(vec3(.70,.69,.66),vec3(.11,.095,.08),sat(ta*.9+(1.-smoothstep(.0,.16,U.x))*.8))*(.8+.3*q);float ro=calmR(N,mix(.22,.50,ta));
  float sh=shadowKh(P,N*.5),sc=shadowCh(P,N*.5);vec3 cl=uCur.xyz-P;float d2=dot(cl,cl);cl/=sqrt(d2);vec3 k=uKeyC.rgb*uKey.w*sh,C=uCurC.rgb*uCur.w/(d2+.12)*sc;
  o=vec4(enc(F0*(k*spec(N,V,uKey.xyz,ro,1.)+C*spec(N,V,cl,ro,1.))+env(reflect(-V,N),4.6)*F0*.8+vec3(.004)),P.z);}`;
// ---------- fittings ----------
const VS_PART=VS_PASS+`layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec4 a;uniform vec4 uDial;out vec3 P,N,Q;out vec2 U;flat out float id;out float ph;
void main(){vec3 q=p,m=n;id=a.z;ph=a.w;U=a.xy;Q=p;if(id>5.5&&id<6.5){mat2 r=rot(uDial.w);q.xy=uDial.xy+r*(q.xy-uDial.xy);m.xy=r*m.xy;}P=q;N=m;gl_Position=proj(q);}`;
const FS_PART=`in vec3 P,N,Q;in vec2 U;flat in float id;in float ph;out vec4 o;
float n3(vec3 p){vec3 w=abs(normalize(N))+.001;w/=w.x+w.y+w.z;return vn(p.yz)*w.x+vn(p.zx)*w.y+vn(p.xy)*w.z;}
void main(){vec3 n=normalize(N),V=normalize(uCam.xyz-P);if(!gl_FrontFacing)n=-n;int k=int(id+.5);float e=.0;
  float g1=n3(Q*9.+3.),g2=n3(Q*31.),g3=n3(Q*90.);vec3 bump=vec3(n3(Q*60.+7.)-.5+.6*(n3(Q*140.)-.5),n3(Q*60.+19.)-.5+.6*(n3(Q*140.+5.)-.5),0.)*.13;vec3 F0=vec3(.04),df=vec3(.0),em=vec3(0);float ro=.55,ao=1.;
  if(k==0){F0=mix(vec3(.040),vec3(.085,.060,.046),smoothstep(.5,.8,g1));F0=mix(F0,vec3(.22),.6*smoothstep(.62,.85,g2*.35+g1*.45+g3*.2));ro=.60;df=vec3(.018);n=normalize(n+bump*1.6);}
  else if(k==1){float t=smoothstep(.30,.75,g1*.6+g2*.4);F0=mix(vec3(.74,.72,.67),vec3(.12,.105,.09),t);ro=mix(.26,.52,t);df=vec3(.015);n=normalize(n+bump*.5);}
  else if(k==2){float w=fract(U.x),h=abs(w-.5)*2.;vec3 ax=normalize(cross(n,vec3(.3,.9,.2)));float t=n3(Q*14.+floor(U.x)*.7);F0=mix(vec3(.50,.235,.135),vec3(.13,.070,.050),smoothstep(.35,.8,t));ro=.38;ao=1.-.85*pow(h,6.);n=normalize(n+dFdx(P)*0.+normalize(dFdy(U.x)*dFdx(P)-dFdx(U.x)*dFdy(P)+1e-9)*0.+vec3(0.));
    vec3 gu=normalize(cross(n,cross(dFdx(P)*dFdy(U.x)-dFdy(P)*dFdx(U.x)+1e-12,n))+1e-9);gu=normalize(cross(gu,n)+1e-9);n=normalize(n+gu*0.+vec3(0.));n=normalize(n);ro=.34;}
  else if(k==3){ // braided cloth, fraying
    vec2 w=vec2(U.x*150.,U.y*12.);float a=sin((w.x+w.y*3.1416*2.)*1.),b=sin((w.x-w.y*3.1416*2.)*1.);float br=max(a,b);df=mix(vec3(.030,.022,.018),vec3(.105,.030,.024),ph)*(.35+.8*sat(br))*(.7+.6*g2);F0=vec3(.02);ro=.95;ao=.45+.55*sat(br*.7+.5);n=normalize(n+bump);
    float fr=smoothstep(.79,.86,vn(vec2(U.x*3.+ph*9.,ph*7.)));df=mix(df,vec3(.0),fr*.4);F0=mix(F0,vec3(.42,.20,.115),fr*.8);ro=mix(ro,.45,fr);}
  else if(k==4){ // enamel dial
    vec2 q=U*2.-1.;float r=length(q),a=atan(q.x,q.y);df=vec3(.50,.46,.36)*(.72+.35*g1);float T=a/4.4*20.;float tk=smoothstep(.09,.04,abs(fract(T+.5)-.5))*step(abs(a),2.24)*step(.66,r)*step(r,.80),mj=smoothstep(.05,.025,abs(fract(T/5.+.5)-.5))*step(abs(a),2.24)*step(.58,r)*step(r,.82);
    float arc=smoothstep(.010,.004,abs(r-.82))*step(abs(a),2.24);float red=step(1.25,a)*step(a,2.24)*step(.84,r)*step(r,.89);df=mix(df,vec3(.03,.026,.022),max(max(tk,mj),arc));df=mix(df,vec3(.20,.016,.012),red);
    float cr=smoothstep(.012,.0,abs(vn(q*3.+vn(q*9.))-.5))*step(.25,r);df*=1.-.65*cr;df*=1.-.75*smoothstep(.70,1.05,r+.2*g1);df=mix(df,vec3(.09,.065,.04),.6*smoothstep(.55,.8,fbm(q*2.+4.)));ro=.30;F0=vec3(.04);}
  else if(k==5){float dm=1.-.42*uMisc.y,fl=.92+.08*sin(uCam.w*17.+ph*20.)*sin(uCam.w*7.3);em=vec3(1.,.30,.055)*(8.5*dm*fl)*(.55+.45*sin(U.x*3.1416));df=vec3(.02);}
  else if(k==6){F0=vec3(.10,.10,.12);ro=.35;df=vec3(.004);}
  else if(k==7){df=vec3(.020,.013,.010)*(.7+.6*g1);F0=vec3(.045);ro=.42;n=normalize(n+bump*.6);}
  else if(k==8){df=vec3(.030);F0=vec3(.055)*(.6+.6*g2);ro=.62;} // anode
  else{df=vec3(.42,.38,.30)*(.6+.5*g1);F0=vec3(.04);ro=.5;} // mica, ivory
  float gm=smoothstep(.45,.75,n3(Q*5.+11.));if(k!=5&&k!=4){F0*=1.-.55*gm;ro=mix(ro,.8,gm*.5);}
  float sh=shadowK(P,n),sc=shadowC(P,n);vec3 K=uKeyC.rgb*uKey.w*sh,cl=uCur.xyz-P;float d2=dot(cl,cl);cl/=sqrt(d2);vec3 C=uCurC.rgb*uCur.w/(d2+.12)*sc,L=uKey.xyz,am=mix(vec3(.020,.017,.016),vec3(.050,.066,.092),n.y*.5+.5);
  ro=calmR(n,ro);
  vec3 c=df*(K*sat(dot(n,L))+C*sat(dot(n,cl))+am)/PI*2.6+F0*(K*spec(n,V,L,ro,1.)+C*spec(n,V,cl,ro,1.))+env(reflect(-V,n),mix(3.4,7.,ro))*(F0+(1.-F0)*pow(1.-facing(n,V),5.)*.25*(1.-ro))*.95;
  // glow of the filaments on whatever stands near them
  for(int i=0;i<2;i++){vec3 l=vec3(i==0?1.72:2.10,i==0?.42:.30,.62)-P;float d=dot(l,l);c+=(df+F0*.4)*vec3(1.,.30,.06)*.030*(1.-.42*uMisc.y)/(d+.012)*sat(dot(n,normalize(l))*.6+.4)*(k==5?0.:1.);}
  o=vec4(enc(c*ao+em),P.z);}`;
const VS_GLASS=VS_PASS+`layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec4 a;layout(location=3) in vec4 t;out vec3 P,N,Ax;out vec2 U;flat out float id;out float ph;out float R;out vec4 S;
void main(){id=a.z;ph=a.w;U=a.xy;R=t.w;Ax=t.xyz;N=n;float b=id<.5?.05*R*pow(.5+.5*sin(a.x*5.-uCam.w*0.-uMisc.y*1.5+ph),4.)*uMisc.y:0.;P=p+n*b;gl_Position=proj(P);S=gl_Position;}`;
const FS_GLASS=`in vec3 P,N,Ax;in vec2 U;flat in float id;in float ph;in float R;in vec4 S;out vec4 o;uniform sampler2D tScene;uniform vec4 uVial; // centre x, z, level, tilt
void main(){vec3 n=normalize(N),V=normalize(uCam.xyz-P);n=normalize(n+V*max(-dot(n,V)+.02,0.));vec3 T=normalize(Ax);vec2 uv=S.xy/S.w*.5+.5;int k=int(id+.5);
  vec2 sN=vec2(dot(n,uCamR.xyz),dot(n,uCamU.xyz));float sh=shadowK(P,n),sc=shadowC(P,n);vec3 K=uKeyC.rgb*uKey.w*sh,cl=uCur.xyz-P;float d2=dot(cl,cl);cl/=sqrt(d2);vec3 C=uCurC.rgb*uCur.w/(d2+.12)*sc,L=uKey.xyz;
  // dust, fingerprints, one hairline crack
  float du=smoothstep(.55,.95,fbm(vec2(U.x*9.+ph*5.,U.y*5.)))*.5+.35*step(.965,h21(floor(vec2(U.x*160.,U.y*60.)))),ck=smoothstep(.010,.0,abs(U.y-.62-.10*vn(vec2(U.x*14.,ph))-.05*vn(vec2(U.x*50.,2.))))*smoothstep(.15,.2,U.x)*smoothstep(.55,.4,U.x)*step(.5,fract(ph*3.7));
  vec3 Vp=V-T*dot(V,T);float sn=length(cross(normalize(Vp),normalize(n-T*dot(n,T)+1e-5)));vec3 c;float asp=uRes.y/uRes.x;
  if(k==1){ // evacuated bulb
    c=dec(textureLod(tScene,uv-sN*vec2(asp,1.)*.010*pow(sn,3.),0.).rgb)*mix(.90,.45,pow(sn,6.));float gt=smoothstep(.36,.62,U.y+.07*vn(vec2(U.x*9.,1.)));c=mix(c,vec3(.018,.020,.024)*(K+C*.6+.2)+env(reflect(-V,n),3.4)*.30,gt*.88);c*=1.-.30*smoothstep(.20,.0,U.y);}
  else if(k==3){c=dec(textureLod(tScene,uv-sN*vec2(asp,1.)*.006,0.).rgb)*.92;}
  else{ // thick capillary or vial: refract across the bore
    float ri=k==2?.86:.66,b=sn/1.5,ins=step(b,ri),bf=min(b*1.5/1.35,ri*.999),ch=2.*sqrt(max(ri*ri-bf*bf,0.))*R;vec2 off=-sN*vec2(asp,1.)*R*1.6*(1.-.3*sn);vec3 bg=dec(textureLod(tScene,uv+off*.55,0.).rgb);
    float bl=1.,sur=0.,men=0.;
    if(k==2){float lv=uVial.z+uVial.w*(P.x-uVial.x);bl=smoothstep(.004,-.004,P.y-lv);men=exp(-pow((P.y-lv-.008)/.010,2.));float ty=(lv-P.y)/min(-V.y,-1e-3);vec3 h=P-V*ty;if(P.y>lv&&V.y>.002&&length(h.xz-uVial.xy)<R*ri)sur=1.;}
    float flow=U.x*2.6-uCam.w*.16-uMisc.x*0.+ph*3.,dn=k==2?1.:.82+.3*vn(vec2(flow*5.,U.y*3.));if(k==0){float gap=smoothstep(.93,.97,vn(vec2(flow*1.7,ph*9.)));dn*=1.-.9*gap;}
    vec3 sig=vec3(13.,75.,85.)*dn*bl;vec3 tr=exp(-sig*ch*ins*1.6);
    vec3 body=vec3(.046,.0019,.0017)*(K*(.35+.65*sat(dot(n,L)))+C*(.35+.65*sat(dot(n,cl)))+.05)*.62*bl*ins*(1.+.7*uMisc.y*pow(.5+.5*sin(U.x*4.-uCam.w*3.),3.));
    c=bg*tr*mix(1.,.72,smoothstep(.75,1.,sn))+body*(1.-tr.g);c+=men*(vec3(.12,.010,.008)*(K+C)+.01)+sur*(vec3(.09,.006,.005)*(K+C)*.5+env(vec3(0.,.8,.6),4.)*.05);
    c*=mix(1.,.55,smoothstep(.86,.98,sn)*(1.-ins));}
  c+=(vec3(.10,.095,.085)*(K*sat(dot(n,L)+.2)+C*sat(dot(n,cl)+.2)))*(du*.16+ck*1.4)/PI*2.;
  float f=min(.04+.96*pow(1.-facing(n,V),5.),k==0?.085:.26);c+=env(reflect(-V,n),(k==1?2.6:1.2)+2.*du+6.*sat(fwidth(dot(n,V))*4.))*f*(k==1?.60:.8)+C*spec(n,V,cl,.08,.04)*(1.-du*.5);
  c+=env(reflect(-V,-n+2.*T*dot(n,T)),4.)*f*.16;
  o=vec4(enc(c),P.z);}`;
const FS_MOTE=`in vec2 q;in vec4 k;out vec4 o;void main(){float d=length(q);o=vec4(k.rgb*exp(-d*d*7.)*k.w,0.);}`;
const FS_FILM_GOTHIC=FILM+`void main(){vec2 q=v-.5;float asp=uRes.x/uRes.y;float r2=dot(q*vec2(asp,1.),q*vec2(asp,1.));
  vec2 ca=q*r2*.0010;vec3 c=scene(v);if(r2>.10){vec3 p0=plain(v);c.r=max(c.r+plain(v+ca).r-p0.r,0.);c.b=max(c.b+plain(v-ca).b-p0.b,0.);}float z=texture(tS,v).a;
  // thin fog that settles into the low places
  vec2 f=vec2(v.x*asp,v.y);float t=uCam.w*.02,fg=fbm(f*2.3+vec2(t,-t*.4))*fbm(f*1.1-vec2(t*.6,0.)+4.);fg*=smoothstep(.95,.15,z)*smoothstep(.05,1.1,r2)*(1.-uMisc.x);c=mix(c,vec3(.075,.100,.140),sat(fg*1.15));
  c=mix(c,texture(tB,v).rgb,.022);c*=1.-.50*smoothstep(.15,1.45,r2);c*=1.42*uRes.w;c=tone(c);
  float l=dot(c,vec3(.3,.6,.1));vec3 g=mix(vec3(l),c,.84);g=mix(g,c,smoothstep(.02,.12,c.r-max(c.g,c.b)));c=g*mix(vec3(.93,.99,1.08),vec3(1.),smoothstep(.0,.5,l));c+=vec3(.0025,.0035,.0055)*(1.-l);
  c=srgb(c);c+=tri(gl_FragCoord.xy)*(.0065+.010*(1.-l)*smoothstep(.0,.05,l));o=vec4(c+tri(gl_FragCoord.xy+13.)/255.,1.);}`;

const FS_FILM=FS_FILM_GOTHIC;
// ---------- GL plumbing ----------
const cv=document.querySelector('canvas');
const note=()=>{const n=document.createElement('p');n.textContent='This browser is not using your graphics card, so the live eye is paused. Turn on graphics (hardware) acceleration in the browser settings, restart the browser, and open this page again.';n.style.cssText='position:absolute;left:0;right:0;bottom:24px;margin:0 auto;max-width:34em;padding:0 16px;text-align:center;color:#fff;font:15px/1.5 system-ui,sans-serif;text-shadow:0 0 6px #000,0 1px 3px #000';document.body.append(n);};
const gl=cv.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'high-performance'});
if(!gl||!gl.getExtension('EXT_color_buffer_float')){cv.remove();note();throw new Error('WebGL 2 with float targets is not available; the still stays up.');}
gl.getExtension('OES_texture_float_linear');
const psc=gl.getExtension('KHR_parallel_shader_compile'),aniso=gl.getExtension('EXT_texture_filter_anisotropic');
const tq=gl.getExtension('EXT_disjoint_timer_query_webgl2');
const coarse=matchMedia('(pointer:coarse)').matches,calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const GPU_NAME=(()=>{const d=gl.getExtension('WEBGL_debug_renderer_info');return String(gl.getParameter(d?d.UNMASKED_RENDERER_WEBGL:gl.RENDERER)||'');})();
const LITE=coarse||/swiftshader|llvmpipe|softpipe|basic render|software/i.test(GPU_NAME);
const Q=Object.assign(LITE?{iris:2048,skin:2048,tile:1024,mir:256,cube:512,rain:1024,vein:2048,env:1024,shadow:1024,gx:300,gm:260,px:9e5,max:1}:{iris:4096,skin:4096,tile:2048,mir:512,cube:1024,rain:2048,vein:4096,env:2048,shadow:2048,gx:560,gm:380,px:2.6e6,max:1.45},self.EYE_Q||{});
Q.skin=Math.min(Q.skin,gl.getParameter(gl.MAX_TEXTURE_SIZE));
const progs=[];
// lit shaders read their noise from two small textures instead of computing it for every pixel
const NOISE_T=`uniform sampler2D tNz,tFb;
float vn(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);return textureLod(tNz,(i+f+.5)/256.,0.).r;}
float fbm(vec2 p){return textureLod(tFb,mat2(.8,.6,-.6,.8)*p/32.,0.).r;}
`;
const FS_NZ=`out vec4 o;void main(){vec2 i=floor(gl_FragCoord.xy);i-=256.*step(128.,i);o=vec4(h21(i));}`; // same lattice as vn()
const FS_FB=`in vec2 v;out vec4 o;float pn(vec2 p,float n){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);
  #define H(a) h21(mod(i+a,n)+n*.37)
  return mix(mix(H(vec2(0)),H(vec2(1,0)),f.x),mix(H(vec2(0,1)),H(vec2(1)),f.x),f.y);}
void main(){vec2 p=v*32.;float a=.5,s=0.,n=32.;for(int k=0;k<5;k++){s+=a*pn(p,n);p*=2.;n*=2.;a*=.5;}o=vec4(s);}`;
let _cf=null;const commonFast=()=>_cf||(_cf=COMMON.replace(/float vn\(vec2 p\)\{[^]*?\n[^]*?\}\n/,'').replace(/float fbm\(vec2 p\)\{.*\n/,'').replace('#define PI ',NOISE_T+'#define PI '));
const NZ={t:null,f:null};
function bakeNoise(){const a=prog(VS_QUAD,FS_NZ),b=prog(VS_QUAD,FS_FB);ready(a);ready(b);NZ.t=tex(256,256,gl.R16F,0,0,1);into(fbo([NZ.t]));use(a,{});quad();NZ.f=tex(1024,1024,gl.R16F,0,0,1);into(fbo([NZ.f]));use(b,{});quad();}
// big one-off textures are drawn in tiles, so the graphics card is never busy for long
function quadT(w,h,k=4){gl.enable(gl.SCISSOR_TEST);const a=Math.ceil(w/k),b=Math.ceil(h/k);for(let i=0;i<k*k;i++){gl.scissor((i%k)*a,Math.floor(i/k)*b,a,b);quad();gl.flush();}gl.disable(gl.SCISSOR_TEST);}
function prog(vs,fs){
  const fast=/shadowK\(|\/\*fast\*\//.test(fs);
  const p=gl.createProgram();
  for(const [t,s] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){const h=gl.createShader(t);gl.shaderSource(h,'#version 300 es\n'+(fast&&t===gl.FRAGMENT_SHADER?commonFast():COMMON)+s);gl.compileShader(h);gl.attachShader(p,h);}
  gl.linkProgram(p);const o={p,u:null};progs.push(o);return o;
}
function ready(o){
  if(!gl.getProgramParameter(o.p,gl.LINK_STATUS)){for(const s of gl.getAttachedShaders(o.p))console.error(gl.getShaderInfoLog(s));throw new Error('link '+gl.getProgramInfoLog(o.p));}
  o.u={};let unit=0;gl.useProgram(o.p);
  const b=gl.getUniformBlockIndex(o.p,'Frame');if(b!==gl.INVALID_INDEX)gl.uniformBlockBinding(o.p,b,0);
  for(let i=0,n=gl.getProgramParameter(o.p,gl.ACTIVE_UNIFORMS);i<n;i++){const a=gl.getActiveUniform(o.p,i),l=gl.getUniformLocation(o.p,a.name);if(!l)continue;
    const k=a.name.replace('[0]',''),e={l,t:a.type};if(a.type===gl.SAMPLER_2D||a.type===gl.SAMPLER_2D_SHADOW){e.unit=unit++;gl.uniform1i(l,e.unit);}o.u[k]=e;}
}
function use(o,vals){
  gl.useProgram(o.p);
  for(const [k,x] of [['tNz',NZ.t],['tFb',NZ.f]]){const e=o.u[k];if(e){gl.activeTexture(gl.TEXTURE0+e.unit);gl.bindTexture(gl.TEXTURE_2D,x.t);gl.bindSampler(e.unit,null);}}
  for(const k in vals){const e=o.u[k];if(!e)continue;const x=vals[k];
    if(e.unit!==undefined){gl.activeTexture(gl.TEXTURE0+e.unit);gl.bindTexture(gl.TEXTURE_2D,x.t||x);gl.bindSampler(e.unit,e.t===gl.SAMPLER_2D_SHADOW?cmpS:null);}
    else if(e.t===gl.FLOAT)gl.uniform1f(e.l,x);else if(e.t===gl.INT)gl.uniform1i(e.l,x);
    else if(e.t===gl.FLOAT_VEC2)gl.uniform2fv(e.l,x);else if(e.t===gl.FLOAT_VEC3)gl.uniform3fv(e.l,x);else gl.uniform4fv(e.l,x);}
}
const cmpS=gl.createSampler();
gl.samplerParameteri(cmpS,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);gl.samplerParameteri(cmpS,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
for(const f of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.samplerParameteri(cmpS,f,gl.LINEAR);
for(const f of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.samplerParameteri(cmpS,f,gl.CLAMP_TO_EDGE);
function tex(w,h,fmt,mips,near,rep){
  const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);const L=mips?Math.floor(Math.log2(Math.max(w,h)))+1:1;gl.texStorage2D(gl.TEXTURE_2D,L,fmt,w,h);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,near?gl.NEAREST:mips?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,near?gl.NEAREST:gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  if(rep){gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT);}
  if(mips&&aniso)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,8);
  return {t,w,h};
}
function fbo(cols,depth){
  const f=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f);
  cols.forEach((c,i)=>gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0+i,gl.TEXTURE_2D,c.t,0));
  if(depth)gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth.t,0);
  gl.drawBuffers(cols.length?cols.map((c,i)=>gl.COLOR_ATTACHMENT0+i):[gl.NONE]);
  const r=cols[0]||depth;return {f,w:r.w,h:r.h,c:cols};
}
function into(f){gl.bindFramebuffer(gl.FRAMEBUFFER,f?f.f:null);gl.viewport(0,0,f?f.w:cv.width,f?f.h:cv.height);}
const emptyVAO=gl.createVertexArray();
function quad(){gl.bindVertexArray(emptyVAO);gl.drawArrays(gl.TRIANGLES,0,3);}
function mips(t){gl.bindTexture(gl.TEXTURE_2D,t.t);gl.generateMipmap(gl.TEXTURE_2D);}
function vao(attrs,index){
  const v=gl.createVertexArray();gl.bindVertexArray(v);
  for(const [loc,size,data,div,stride,off] of attrs){let b=data;if(!(data instanceof WebGLBuffer)){b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);}
    gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,(stride||0)*4,(off||0)*4);if(div)gl.vertexAttribDivisor(loc,div);}
  if(index){const b=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,b);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,index,gl.STATIC_DRAW);}
  gl.bindVertexArray(null);return {v,n:index?index.length:0};
}
// ---------- maths ----------
const {sin,cos,exp,abs,min,max,sqrt,PI,floor,hypot,atan2,random}=Math;
const clamp=(x,a,b)=>min(max(x,a),b),mix=(a,b,t)=>a+(b-a)*t,ss=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
const norm=a=>{const l=hypot(...a)||1;return a.map(x=>x/l);},cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const rng=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
function mul(a,b){const r=new Float32Array(16);for(let c=0;c<4;c++)for(let i=0;i<4;i++)r[c*4+i]=a[i]*b[c*4]+a[4+i]*b[c*4+1]+a[8+i]*b[c*4+2]+a[12+i]*b[c*4+3];return r;}
function view(e,t,up){const f=norm([e[0]-t[0],e[1]-t[1],e[2]-t[2]]),r=norm(cross(up,f)),u=cross(f,r);return [r[0],u[0],f[0],0,r[1],u[1],f[1],0,r[2],u[2],f[2],0,-dot(r,e),-dot(u,e),-dot(f,e),1];}
const persp=(tx,ty,n,f)=>[1/tx,0,0,0,0,1/ty,0,0,0,0,(f+n)/(n-f),-1,0,0,2*f*n/(n-f),0],ortho=(s,n,f)=>[1/s,0,0,0,0,1/s,0,0,0,0,2/(n-f),0,0,0,(f+n)/(n-f),1];

// ---------- frame constants ----------
const F=new Float32Array(16*4+4*14),ubo=gl.createBuffer();gl.bindBuffer(gl.UNIFORM_BUFFER,ubo);gl.bufferData(gl.UNIFORM_BUFFER,F.byteLength,gl.DYNAMIC_DRAW);gl.bindBufferBase(gl.UNIFORM_BUFFER,0,ubo);
const SLOT={cam:64,camR:68,camU:72,camF:76,lid:80,gaze:84,key:88,keyC:92,cur:96,curC:100,pup:104,misc:108,res:112};
const put=(k,a,b,c,d)=>{const i=SLOT[k];F[i]=a;F[i+1]=b;F[i+2]=c;F[i+3]=d;};
const pushFrame=()=>{gl.bindBuffer(gl.UNIFORM_BUFFER,ubo);gl.bufferSubData(gl.UNIFORM_BUFFER,0,F);};

// ---------- meshes ----------
const u32=a=>new Uint32Array(a);
function grid(nx,ny,z){const p=[],ix=[];for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++)p.push(i/nx,j/ny,z);
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const a=j*(nx+1)+i;ix.push(a,a+1,a+nx+1,a+1,a+nx+2,a+nx+1);}return {p,ix};}
function skinMesh(gx){const p=[],ix=[];let base=0;
  for(const [s,ny] of [[0,floor(gx*.15)],[1,floor(gx*.17)],[2,floor(gx*.24)]]){const g=grid(gx,ny,s);for(const v of g.p)p.push(v);for(const i of g.ix)ix.push(i+base);base+=g.p.length/3;}
  return vao([[0,3,new Float32Array(p)]],u32(ix));}
// triangles smaller than a few pixels cost several times their share, so the mesh only gets finer when you zoom in
const mSkinHi=skinMesh(Q.gx),mSkinMid=skinMesh(Q.gm),mSkinLo=skinMesh(120);
const sheet=(a,b)=>{const g=grid(a,b,0);return vao([[0,3,new Float32Array(g.p)]],u32(g.ix));},mFloorHi=sheet(220,130),mFloorMid=sheet(80,46),mGlobe=sheet(56,44);
function hairMesh(list,seg){const g=[],ix=[];for(let i=0;i<=seg;i++){g.push(i/seg,-1,i/seg,1);if(i<seg){const a=i*2;ix.push(a,a+1,a+2,a+1,a+3,a+2);}}
  const d=new Float32Array(list.flat()),b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,d,gl.STATIC_DRAW);
  const m=vao([[0,2,new Float32Array(g)],[1,4,b,1,12,0],[2,4,b,1,12,4],[3,4,b,1,12,8]],u32(ix));m.count=list.length;return m;}
function lashes(seed,o){
  const R=rng(seed),L=[],XM=-1.47,XL=1.07,W=XL-XM;
  const row=(side,n,u0,u1,len,rad,a0,a1,swp)=>{
    let cx=0,left=0;
    for(let i=0;i<n;i++){const u=mix(u0,u1,(i+.5+(R()-.5)*.8)/n),x=XM+u*W;
      if(left--<=0){left=floor(R()*4.2);cx=x+left*.5*(u1-u0)*W/n;}
      const l=len(u)*(.72+.42*R()),k=(R()-.5);
      L.push([x,side,R()*.024,l, a0+(R()-.5)*.26,a1+(R()-.5)*.34,swp(x)+(R()-.5)*.13,clamp((cx-x)*.75/l,-.3,.3), rad*(.8+.45*R()),R()*6.28,R(),k*.10]);}
  };
  row(1,o.nU,.10,.985,u=>o.len*(.36+.66*ss(.02,.62,u)-.10*ss(.86,1,u)),o.rad,-.42,1.32,x=>(x+.32)*.52);
  row(1,o.nU*.45|0,.14,.97,u=>o.len*.72*(.34+.62*ss(.02,.6,u)),o.rad*.8,-.25,1.18,x=>(x+.30)*.50);
  row(-1,o.nL,.17,.965,u=>o.lenL*(.45+.55*ss(.05,.6,u)),o.radL,-.12,1.02,x=>(x+.22)*.50);
  return L;
}
// ---------- vessels: branching random walks turned into ribbons ----------
function ribbons(paths){const a=[];
  for(const p of paths){for(let i=0;i<p.length-1;i++){const A=p[i],B=p[i+1],P0=p[max(i-1,0)],P3=p[min(i+2,p.length-1)];
    let n0=[A.y-B.y+P0.y-A.y,B.x-A.x+A.x-P0.x],n1=[A.y-B.y+B.y-P3.y,B.x-A.x+P3.x-B.x];const l0=hypot(...n0)||1,l1=hypot(...n1)||1;n0=[n0[0]/l0*A.w,n0[1]/l0*A.w];n1=[n1[0]/l1*B.w,n1[1]/l1*B.w];
    const v=(P,n,s,k)=>a.push(P.x+n[0]*s,P.y+n[1]*s,s,k,P.e||0,0);
    v(A,n0,-1,A.k);v(A,n0,1,A.k);v(B,n1,-1,B.k);v(A,n0,1,A.k);v(B,n1,1,B.k);v(B,n1,-1,B.k);}}
  const d=new Float32Array(a),b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,d,gl.STATIC_DRAW);
  const m=vao([[0,4,b,0,6,0],[1,2,b,0,6,4]]);m.n=d.length/6;m.b=b;return m;}
function grow(R,out,x,y,a,w,k,o,depth=0){
  const p=[];let da=0,steps=o.steps*(.6+.8*R())*(o.short?.62**depth:1),f=R()*9;
  for(let i=0;i<steps;i++){p.push({x,y,w:max(w,o.minw),k:k*min(1,w/o.minw)*min(1,(steps-i)/10)});
    da+=(R()-.5)*o.kink;da*=.80;const t=o.dir(x,y,a);a+=da+t+sin(i*.55+f)*o.wave;x+=cos(a)*o.ds;y+=sin(a)*o.ds;w*=o.taper;
    if(o.stop(x,y))break;
    if(depth<o.depth&&R()<o.branch)grow(R,out,x,y,a+(R()<.5?-1:1)*(.45+.5*R()),w*(.55+.3*R()),k,o,depth+1);}
  if(p.length>2)out.push(p);
}
const wrapA=d=>d-2*PI*Math.round(d/(2*PI));
function scleraVessels(seed,fat=1){
  const R=rng(seed),fine=[],deep=[],cap=[];
  const sector=()=>{const s=R()<.52?0:PI;return s+(R()+R()+R()-1.5)*1.25;};
  const inward=g=>(x,y,a)=>wrapA(atan2(-y,-x)-a)*g;
  for(let i=0;i<54;i++){const t=sector(),r=1.45+.25*R();grow(R,fine,cos(t)*r,sin(t)*r,t+PI+(R()-.5)*.5,.0062*fat*(.35+R()*R()*1.4),.95,{steps:120,ds:.013,kink:.26,wave:.09*fat,taper:.985,minw:.0015,branch:.075,depth:3,dir:inward(.035),stop:(x,y)=>hypot(x,y)<.535});}
  for(let i=0;i<22;i++){const t=R()*2*PI,r=1.55;grow(R,deep,cos(t)*r,sin(t)*r,t+PI+(R()-.5)*.3,.017*(.5+R())/fat,fat>1?.4:.75,{steps:90,ds:.018,kink:.07,wave:.02,taper:.982,minw:.005,branch:.05,depth:2,dir:inward(.06),stop:(x,y)=>hypot(x,y)<.60});}
  for(let i=0;i<620;i++){const t=R()<.6?sector():R()*2*PI,r=.60+R()*1.0;grow(R,cap,cos(t)*r,sin(t)*r,t+PI+(R()-.5)*1.7,.0018*(.6+R()),.8,{steps:46,ds:.010,kink:.36,wave:.13,taper:.99,minw:.0013,branch:.07,depth:2,dir:inward(.03),stop:(x,y)=>hypot(x,y)<.525});}
  // limbal arcades
  for(let i=0;i<420;i++){const t=R()*2*PI,r=.60+.05*R();grow(R,cap,cos(t)*r,sin(t)*r,t+PI+(R()-.5)*1.1,.0019,.75,{steps:12,ds:.008,kink:.6,wave:.2,taper:.97,minw:.0011,branch:.10,depth:1,dir:inward(.1),stop:(x,y)=>hypot(x,y)<.512});}
  return [[fine,[1,0,0,0]],[deep,[0,1,0,0]],[cap,[0,0,1,0]]];
}
function skinVessels(seed){
  const R=rng(seed),a=[],b=[];const o={steps:60,ds:.014,kink:.40,wave:.12,taper:.985,minw:.0016,branch:.07,depth:2,dir:()=>0,stop:()=>false};
  for(let i=0;i<70;i++){const x=-1.35+2.5*R(),u=(x+1.47)/2.64,up=R()<.55,y=up?-.42*4*u*(1-u)*.8+.02+.75*R():-.62*4*u*(1-u)*.85-.12-.45*R();grow(R,a,x,y,R()*6.28,.0026*(.6+R()),.55,o);}
  for(let i=0;i<16;i++){const x=-1.3+2.4*R(),y=(R()<.6?.05+.6*R():-.75-.4*R());grow(R,b,x,y,(R()<.5?0:PI)+(R()-.5)*1.6,.016*(.6+R()),.6,{...o,steps:70,ds:.02,kink:.16,wave:.03,minw:.006});}
  return [[a,[1,0,0,0]],[b,[0,1,0,0]]];
}
function fundusVessels(seed){
  const R=rng(seed),art=[],ven=[];const dx=-.36,dy=.02;
  for(const [out,w0,off] of [[art,.0085,.0],[ven,.0125,.13]])
    for(const [a0,q] of [[1.15,1],[-1.15,1],[2.25,.8],[-2.25,.8],[.40,.28],[-.36,.28],[2.95,.3]]){
      const a=a0+off*(a0>0?1:-1)+(R()-.5)*.14;
      // temporal vessels arc around the macula; everything else fans outward
      const dir=(x,y,h)=>{const mx=x-.16,my=y+.01,r=hypot(mx,my);if(x<dx+.06&&abs(a0)>2)return wrapA(atan2(y-dy,x-dx)-h)*.035;
        const side=y>dy?1:-1,tan=atan2(my,mx)-side*PI/2,out=atan2(my,mx),k=clamp((.44-r)/.30,-1,1);return wrapA(tan+side*k*.75-h)*(r<.24?.20:.055)+(r<.2?wrapA(out-h)*.05:0);};
      grow(R,out,dx+cos(a)*.015,dy+sin(a)*.015,a,w0*q,.92,{steps:125,ds:.012,kink:.085,wave:.030,taper:.984,minw:.0014,branch:.080,depth:3,short:1,dir,stop:(x,y)=>hypot(x,y)>1||hypot(x-.16,y+.01)<.10});}
  return [[art,[1,0,0,0]],[ven,[0,1,0,0]]];
}

// ---------- the reliquary ----------
COMMON=COMMON.replace('HX=2.75','HX=3.3').replace('const float FB=1.;','const float FB=.22;')+'\n#define GOTHIC\n#define RELIEF_TEX\n';
const VS_MOTE=`out vec2 q;out vec4 k; // dust in the moonlight
void main(){float f=float(gl_InstanceID)+1.;vec2 c=vec2(gl_VertexID==1||gl_VertexID==2||gl_VertexID==4,gl_VertexID==2||gl_VertexID==4||gl_VertexID==5)*2.-1.;q=c*1.6;
  vec3 h=h13(f*3.1);float t=uCam.w*(.008+.014*h.z);vec3 p=vec3(fract(h.x+t*.6+.02*sin(uCam.w*.3+f))*5.4-2.7,fract(h.y+t*.5)*2.8-1.4,1.25+1.6*h.z);float s=.0016+.0026*h.x,d=length(p-uCur.xyz);
  k=vec4(uCurC.rgb*uCur.w*.05/(d*d+.12)+uKeyC.rgb*uKey.w*.020,.55*(.4+.6*sin(uCam.w*(.5+h.x)+f)*sin(uCam.w*(.5+h.x)+f)));
  s*=2.*uCamU.w*5.;float bl=abs(p.z-uCamF.w)*.0045,S2=s+bl;k.a*=s*s/(S2*S2);gl_Position=uVP*vec4(p+(uCamR.xyz*c.x+uCamU.xyz*c.y)*S2*1.6,1.);}`;
const IRIS=[
  {f:[.300,.318,.330],d:[.030,.034,.040],c:[.245,.250,.245],p:[.10,.012,.010],m:[.24,.10,0,1.0],s:.35},
  {f:[.330,.322,.280],d:[.036,.032,.024],c:[.270,.225,.150],p:[.11,.014,.010],m:[.22,.12,0,.95],s:.6},
  {f:[.245,.285,.315],d:[.020,.030,.044],c:[.260,.270,.275],p:[.10,.012,.012],m:[.28,.10,0,1.05],s:.3}];
let mLash,mPart,mGlass,mFuzz=null;const IT={},DIAL=[1.80,-.60],VIAL={x:-2.02,y:-.40,z:.60,r:.150,h:.62};
let slosh=0,sloshV=0,needle=0,needleV=0,rouse=0;
const shellZ=(x,y)=>{const r=hypot(x,y),g=r<.86?sqrt(1.288-r*r):.7406-.418*(1-exp(-(r-.86)*2.778));return g+.22*(.8*ss(-1.2,-2.9,x)-.55*ss(.85,2.9,x)+.62*ss(.66,1.75,y)*(1-.35*ss(.6,2.2,x))+.22*ss(-.75,-1.8,y));};
// opaque and glass fittings are ordinary Three.js geometry, merged into two buffers
const mirror=t=>{gl.bindTexture(gl.TEXTURE_2D,t.t);for(const w of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,w,gl.MIRRORED_REPEAT);};
function buildMachine(){
  const V=(x,y,z)=>new THREE.Vector3(x,y,z),op=[],gls=[],R=rng(31),M=new THREE.Matrix4(),NM=new THREE.Matrix3();
  const put_=(g,m,id,ph=R(),uvs=1)=>{if(m)g.applyMatrix4(m);const q=g.index?g.toNonIndexed():g,p=q.attributes.position,n=q.attributes.normal,u=q.attributes.uv;
    for(let i=0;i<p.count;i++)op.push(p.getX(i),p.getY(i),p.getZ(i),n.getX(i),n.getY(i),n.getZ(i),u.getX(i)*uvs,u.getY(i),id,ph);};
  const at=(x,y,z,rx=0,ry=0,rz=0,s=1)=>new THREE.Matrix4().compose(V(x,y,z),new THREE.Quaternion().setFromEuler(new THREE.Euler(rx,ry,rz)),typeof s==='number'?V(s,s,s):V(...s));
  const cyl=(r0,r1,h,seg=40)=>new THREE.CylinderGeometry(r0,r1,h,seg,1),box=(a,b,c)=>new THREE.BoxGeometry(a,b,c),tor=(r,t,a=10,b=44)=>new THREE.TorusGeometry(r,t,a,b);
  const lathe=(pts,seg=56)=>new THREE.LatheGeometry(pts.map(p=>new THREE.Vector2(...p)),seg);
  const plate=(pts,d,b)=>{const s=new THREE.Shape();pts.forEach((p,i)=>i?s.lineTo(...p):s.moveTo(...p));s.closePath();return new THREE.ExtrudeGeometry(s,{depth:d,bevelEnabled:true,bevelThickness:b,bevelSize:b,bevelSegments:3,steps:1});};
  const screw=(x,y,z,r=.026)=>{const a=R()*3;put_(cyl(r,r*1.08,.016,28),at(x,y,z,PI/2),1);put_(box(r*1.7,.005,.004),at(x,y,z+.0085,0,0,a),0);put_(tor(r*1.12,.004,8,28),at(x,y,z-.004),0);};
  const curve=pts=>new THREE.CatmullRomCurve3(pts.map(p=>V(...p)),false,'centripetal');
  const wire=(pts,r,ph)=>{const c=curve(pts),L=c.getLength();put_(new THREE.TubeGeometry(c,floor(L*44),r,8,false),null,3,ph??R(),L);};
  const staple=(x,y,z,a,w=.05)=>{const c=curve([[-w,0,-.02],[-w*.9,0,.03],[0,0,.052],[w*.9,0,.03],[w,0,-.02]]);put_(new THREE.TubeGeometry(c,24,.009,8,false),at(x,y,z,0,0,a),1);};
  const glassAdd=(g,m,id,ph,axis,r,tans)=>{const n0=g.attributes.position.count,ti=[];for(let i=0;i<n0;i++){const t=tans?tans(i):axis;ti.push(t.x,t.y,t.z);}g.setAttribute('ax',new THREE.Float32BufferAttribute(ti,3));if(m)g.applyMatrix4(m);
    const q=g.index?g.toNonIndexed():g,p=q.attributes.position,n=q.attributes.normal,u=q.attributes.uv,x=q.attributes.ax;for(let i=0;i<p.count;i++)gls.push(p.getX(i),p.getY(i),p.getZ(i),n.getX(i),n.getY(i),n.getZ(i),u.getX(i),u.getY(i),id,ph,x.getX(i),x.getY(i),x.getZ(i),r);};
  const tube=(pts,r,ph)=>{const c=curve(pts),L=c.getLength(),n=floor(L*60),g=new THREE.TubeGeometry(c,n,r,20,false),T=g.tangents;const u=g.attributes.uv;for(let i=0;i<u.count;i++)u.setX(i,u.getX(i)*L);glassAdd(g,null,0,ph,null,r,i=>T[floor(i/21)]);return c;};
  const Y=V(0,1,0);
  // two valves on an iron shelf bolted to the temple side
  for(const [x,y,h,r] of [[1.72,.13,.56,.150],[2.10,.02,.53,.142]]){const z=.62;
    glassAdd(lathe([[r*.62,0],[r*.96,.05*h],[r,.16*h],[r,.62*h],[r*.985,.70*h],[r*.94,.77*h],[r*.86,.83*h],[r*.74,.885*h],[r*.58,.930*h],[r*.40,.962*h],[r*.24,.982*h],[r*.13,1.0*h],[r*.09,1.03*h],[r*.05,1.055*h],[.0005,1.065*h]].map(p=>[max(p[0],.0005),p[1]]),64),at(x,y,z),1,R(),Y,r);
    put_(lathe([[.001,-.13],[r*.84,-.13],[r*.86,-.02],[r*.80,0],[r*.70,.012],[.001,.014]].map(p=>[p[0],p[1]])),at(x,y,z),7);put_(tor(r*.87,.010),at(x,y-.030,z,PI/2),1);put_(tor(r*.87,.007),at(x,y-.105,z,PI/2),1);
    put_(cyl(r*.44,r*.44,.24,40),at(x,y+h*.46,z),8,.3);for(const k of [-.4,0,.4])put_(tor(r*.445,.004,8,40),at(x,y+h*(.46+k*.45),z,PI/2),1);
    for(const s of [-1,1]){put_(cyl(.0055,.0055,h*.74,10),at(x+s*r*.62,y+h*.37,z+.02),1);}
    put_(cyl(r*.80,r*.80,.006,48),at(x,y+h*.72,z),9);put_(cyl(r*.72,r*.72,.006,48),at(x,y+h*.19,z),9);
    // hairpin filaments in front of the anode
    for(const s of [-1,1]){const c=curve([[s*r*.30-.014,h*.20,r*.50],[s*r*.30-.012,h*.40,r*.52],[s*r*.30-.006,h*.665,r*.50],[s*r*.30+.006,h*.665,r*.50],[s*r*.30+.012,h*.40,r*.52],[s*r*.30+.014,h*.20,r*.50]]);put_(new THREE.TubeGeometry(c,60,.0042,8,false),at(x,y,z),5,R());}
    for(const s of [-.5,0,.5])put_(cyl(.009,.007,.07,10),at(x+s*r,y-.16,z+.03),1);}
  put_(plate([[1.50,-.13],[2.34,-.21],[2.36,-.10],[2.30,-.05],[1.56,.02],[1.49,-.04]].map(p=>[p[0],p[1]-.05]),.09,.012),at(0,0,.55),0);
  for(const [x,y] of [[1.555,-.115],[1.91,-.150],[2.29,-.185]])screw(x,y,.665,.022);
  // dial with a trembling needle, on its own iron boss
  const [dx,dy]=DIAL,dz=.62;put_(cyl(.285,.310,.14,72),at(dx,dy,dz-.075,PI/2),0);put_(new THREE.CircleGeometry(.225,72),at(dx,dy,dz),4,.4);put_(lathe([[.222,-.01],[.226,.030],[.240,.046],[.262,.040],[.276,.012],[.280,-.03]],80),at(dx,dy,dz,PI/2),1);
  const nd=new THREE.Shape();nd.moveTo(-.007,-.055);nd.lineTo(.007,-.055);nd.lineTo(.0035,.13);nd.lineTo(0,.185);nd.lineTo(-.0035,.13);nd.closePath();put_(new THREE.ExtrudeGeometry(nd,{depth:.005,bevelEnabled:false}),at(dx,dy,dz+.018),6);put_(cyl(.020,.024,.022,28),at(dx,dy,dz+.022,PI/2),1);
  glassAdd(new THREE.SphereGeometry(.52,64,24,0,2*PI,0,.445),at(dx,dy,dz+.040-.52*cos(.445),PI/2),3,.7,V(0,.02,1),.23);
  for(let i=0;i<4;i++){const a=PI/4+i*PI/2;screw(dx+cos(a)*.292,dy+sin(a)*.292,dz+.004,.018);put_(tor(.032,.010,10,30),at(dx+cos(a)*.292,dy+sin(a)*.292,dz-.004),0);}
  // hand-wound coils on iron cores
  for(const [x,y,a,l,r] of [[-1.98,.66,.42,.40,.098],[-1.50,.905,.30,.34,.082],[-2.30,.36,.95,.30,.078]]){const z=shellZ(x,y)+r+.075,m=at(x,y,z,0,0,a+PI/2),n=floor(l*.86/.0125);
    const q=(g,id,ph,uv)=>put_(g,m,id,ph,uv);q(cyl(r*.36,r*.36,l*1.34,28),0);
    const prof=[];for(let i=0;i<=n;i++)for(let k=0;k<4;k++){const f=(i+k/4)/n;if(f>1)break;prof.push([r*(.93+.05*sin(f*3.1)+.018*sin(i*2.3))+.0058*sin(PI*k/4),(f-.5)*l*.86]);}q(lathe(prof,28),2,R(),n);
    for(const s of [-1,1]){q(lathe([[.02,-.012],[r*1.20,-.012],[r*1.25,0],[r*1.20,.012],[.02,.012]].map(p=>[p[0],p[1]+s*l*.46]),44),7);q(cyl(r*.46,r*.46,.03,6),0);}
    for(const s of [-1,1]){const px=x+cos(a)*s*l*.60,py=y+sin(a)*s*l*.60;put_(box(.05,.05,z-shellZ(px,py)+.02),at(px,py,(z+shellZ(px,py))/2,0,0,a),0);screw(px,py,z+.022,.017);}}
  // vial and the glass capillaries that feed the sclera
  {const {x,y,z,r,h}=VIAL;glassAdd(new THREE.CylinderGeometry(r,r,h,72,1,true),at(x,y,z),2,.31,Y,r);glassAdd(lathe([[r,0],[r*.96,.04],[r*.70,.085],[r*.34,.115],[r*.30,.17]],56),at(x,y+h/2,z),1,.52,Y,r);put_(lathe([[.001,-.07],[r*1.12,-.07],[r*1.14,.0],[r*1.05,.03],[r*1.02,.03]],56),at(x,y-h/2,z),1);
    put_(lathe([[.001,.0],[r*.40,.0],[r*.42,.05],[r*.24,.065],[.001,.066]],40),at(x,y+h/2+.165,z),1);
    for(const [yy,w] of [[.17,1],[-.14,1]]){put_(tor(r*1.045,.011,12,64),at(x,y+yy,z,PI/2),1);put_(box(.10,.030,z-shellZ(x-.24,y+yy)+.02),at(x-r-.075,y+yy,(z+shellZ(x-.24,y+yy))/2),0);screw(x-r-.075,y+yy,z+.018,.016);}
    const b=[x,y-h/2-.06,z];
    put_(tor(.034,.012,10,28),at(x+.11,y-h/2-.055,z+.05,0,.8),1);
    tube([[x+.10,b[1]+.01,z+.05],[x+.34,b[1]-.045,z+.12],[-1.30,-.83,.86],[-1.00,-.725,.985],[-.86,-.60,1.02],[-.795,-.455,.88],[-.765,-.365,.64],[-.745,-.325,.40]],.0235,.13);
    tube([[x+.02,y+h/2+.22,z+.01],[x+.10,y+h/2+.33,z+.10],[-1.70,.19,.84],[-1.50,.06,.86],[-1.37,-.035,.74],[-1.27,-.085,.50],[-1.20,-.105,.22]],.0205,.57);
    tube([[1.60,-.42,.62],[1.44,-.46,.74],[1.22,-.62,.93],[.98,-.70,1.00],[.80,-.60,1.03],[.735,-.455,.90],[.70,-.365,.67],[.675,-.32,.42]],.0215,.83);
    tube([[1.60,-.36,.64],[1.40,-.24,.76],[1.25,-.15,.80],[1.12,-.055,.70],[1.02,-.035,.46],[.95,-.03,.20]],.0165,.37);
    put_(cyl(.052,.060,.10,32),at(1.605,-.392,.64,0,0,PI/2-.2),1);put_(tor(.056,.008,10,30),at(1.565,-.40,.645,0,PI/2-.2),1);
    for(const [a,q,c,e] of [[-1.30,-.83,.86,.5],[1.22,-.62,.93,-.8],[-1.50,.06,.86,-.7]])staple(a,q,c-.012,e,.040);}
  // silver ferrules crimped where glass goes into flesh
  for(const [p,d,r] of [[[-1.245,-.090,.455],[.42,-.10,-.90],.0205],[[-.775,-.392,.705],[.25,.45,-.85],.0235],[[.712,-.392,.735],[-.3,.45,-.84],.0215],[[1.045,-.040,.52],[-.4,.05,-.9],.0165]]){const q=new THREE.Quaternion().setFromUnitVectors(V(0,0,1),V(...d).normalize()),m=new THREE.Matrix4().compose(V(...p),q,V(1,1,1));put_(tor(r*1.22,r*.36,12,36),m,1);put_(tor(r*1.5,r*.22,10,36),m.clone().multiply(new THREE.Matrix4().makeTranslation(0,0,.022)),1);}
  // cloth-covered leads: coil -> rim -> valves -> dial -> pump
  const on=(x,y,d=.045)=>[x,y,shellZ(x,y)+d+.02];
  wire([[-1.86,.755,shellZ(-1.86,.755)+.22],on(-1.74,.80,.12),on(-1.62,.82,.10),[-1.60,.872,shellZ(-1.6,.87)+.17]],.013,.9);
  for(let k=0;k<3;k++){const o=k*.036,j=()=>(R()-.5)*.018;wire([[-1.34+o*.4,.955,shellZ(-1.34,.95)+.15],on(-1.02,.985-o+j(),.075),on(-.55,1.02-o+j(),.07),on(0,1.03-o+j(),.07),on(.55,1.005-o+j(),.07),on(1.02,.92-o+j(),.075),on(1.32,.70-o*1.2+j(),.08),on(1.45,.36-o+j(),.09),[1.50+o,.05,.64],[1.62+o*2.2,-.06,.67+.02*k]],.0145,k===1?.95:R()*.4);}
  for(const [x,y,a] of [[-.55,.985,1.65],[.55,.970,1.45],[1.32,.66,.55]])staple(x,y,shellZ(x,y)+.055,a,.075);
  wire([[1.86,-.075,.66],[1.90,-.20,.80],[1.96,-.27,.72],[1.93,-.335,.60]],.0135,.2);wire([[2.02,-.115,.65],[2.14,-.26,.78],[2.16,-.42,.70],[2.08,-.50,.60]],.0135,.95);wire([[2.24,-.14,.64],[2.40,-.32,.72],[2.42,-.66,.62],[2.55,-.95,.50]],.0145,.3);
  wire([[-2.16,.60,shellZ(-2.16,.6)+.2],[-2.32,.62,.62],[-2.42,.50,.60],[-2.36,.45,shellZ(-2.36,.45)+.18]],.0125,.3);wire([[-2.22,.24,shellZ(-2.22,.24)+.17],[-2.24,.12,.62],[-2.40,-.10,.56],[-2.46,-.5,.52],[-2.5,-1.1,.48]],.0135,.93);
  wire([[1.62,-.80,.58],[1.40,-.965,.60],on(1.05,-1.02,.08),on(.55,-1.045,.075),on(0,-1.05,.075),on(-.55,-1.04,.075),on(-1.10,-1.0,.08),[-1.62,-.93,.60],[-1.93,-.80,.60]],.0145,.25);
  const pack=(a,n,sp)=>{const d=new Float32Array(a),b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,d,gl.STATIC_DRAW);let o=0;const m=vao(sp.map((s,i)=>{const r=[i,s,b,0,n,o];o+=s;return r;}));m.n=d.length/n;return m;};
  mPart=pack(op,10,[3,3,4]);mGlass=pack(gls,14,[3,3,4,4]);
}
const arr=(m,o,v)=>{use(o,v);gl.bindVertexArray(m.v);gl.drawArrays(gl.TRIANGLES,0,m.n);};
const THEME={presets:IRIS.length,seed:3.17,motes:60,bloomK:.55,key:[-.44,.52,.80],frame:1.03,dof:9,crease:-.075,starts:true,hitch:true,minPupil:.105,
  skinFS:()=>FS_SHELL,lashFS:()=>FS_NEEDLE,
  keyI:s=>2.5*(1+(calm?0:.05)*sin(s.t*.17)),keyC:()=>[.70,.84,1.06],
  curI:s=>(calm?1:1+.12*sin(s.t*9.1)*sin(s.t*5.3)+.09*sin(s.t*13.7+sin(s.t*3.)))*mix(3.6,15.,s.lamp),curC:()=>[1.,.50,.19],
  light:(s,c)=>{const k=ss(0,1,s.lamp),f=calm?0:.02*sin(s.t*7.3);return [mix(-1.75+f,c[0],k),mix(-1.55,c[1]+.05,k),mix(1.95,2.15,k)];},
  bpm:()=>44+58*rouse,blinkGap:()=>9+random()*11,blinkOpt:{close:.24,hold:.07,open:.62,amp:1},
  tick(s,dt){rouse=clamp(kd(rouse,0,dt,7)+s.lamp*dt*.9,0,1);s.arouse=min(s.arouse,.3);slosh+=sloshV*dt;sloshV+=(-slosh*60-sloshV*2.2+(s.sx-(s.osx??s.sx))/max(dt,1e-3)*.12+s.beat*.10)*dt;s.osx=s.sx;slosh=clamp(slosh,-.22,.22);
    const tg=.72-1.05*(s.beat*.35+rouse*1.1)-.10*s.stare;needleV+=((tg-needle)*190-needleV*8+(random()-.5)*(calm?6:46))*dt;needle+=needleV*dt;},
  programs:()=>({env:prog(VS_QUAD,FS_ENV),irisBg:prog(VS_QUAD,FS_IRISBG),iris:prog(VS_IRIS,FS_IRIS),irisN:prog(VS_QUAD,FS_IRISN),vein:prog(VS_VEIN,FS_VEIN),shellH:prog(VS_QUAD,FS_SHELLH),hgrad:prog(VS_QUAD,FS_HGRAD),shellM:prog(VS_QUAD,FS_SHELLM),
    part:prog(VS_PART,LIGHT+FS_PART),sPart:prog(VS_PART,'void main(){}'),glass:prog(VS_GLASS,LIGHT+FS_GLASS)}),
  dial:()=>[...DIAL,0,needle],
  cast(i){arr(mPart,P.sPart,{uPass:i,uDial:THEME.dial()});},
  extra(L){arr(mPart,P.part,{...L,uDial:THEME.dial()});},
  glass(L){gl.bindFramebuffer(gl.READ_FRAMEBUFFER,RT.ms.f);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,RT.s.f);gl.blitFramebuffer(0,0,RT.w,RT.h,0,0,RT.w,RT.h,gl.COLOR_BUFFER_BIT,gl.NEAREST);into(RT.ms);gl.enable(gl.CULL_FACE);
    arr(mGlass,P.glass,{...L,tScene:RT.s.c[0],uVial:[VIAL.x,VIAL.z,VIAL.y+.115+.010*S.beat,slosh]});gl.disable(gl.CULL_FACE);},
  bakes(){
    const veins=(sets,size,s)=>{const t=tex(size,size,gl.RGBA8,1),f=fbo([t]);into(f);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.enable(gl.BLEND);gl.blendEquation(gl.MAX);
      for(const [p,m] of sets){const r=ribbons(p);use(P.vein,{uM:m,uS:s});gl.bindVertexArray(r.v);gl.drawArrays(gl.TRIANGLES,0,r.n);gl.deleteBuffer(r.b);}gl.blendEquation(gl.FUNC_ADD);gl.disable(gl.BLEND);mips(t);return t;};
    return [
      ()=>{T.env=tex(Q.env,Q.env,gl.RGBA16F,1);into(fbo([T.env]));use(P.env,{});quad();mips(T.env);},
      ()=>{T.eye={tVe:veins(scleraVessels(29,1.75),Q.vein,1/1.75)};T.floor={};},
      ()=>{const s=Q.skin,n=tex(s,s,gl.RGBA16F,1),h=tex(s,s,gl.RG32F,0,1),c=IT.tc=tex(s>>1,s>>1,gl.RGBA8,0),f=gl.createFramebuffer();into(fbo([h]));use(P.shellH,{});gl.drawBuffers([gl.COLOR_ATTACHMENT0]);quadT(s,s,6);
        gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT1,gl.TEXTURE_2D,c.t,0);gl.drawBuffers([gl.NONE,gl.COLOR_ATTACHMENT1]);gl.viewport(0,0,c.w,c.h);quadT(c.w,c.h);
        into(fbo([n]));use(P.hgrad,{tS:h,uK:s/11});quad();gl.deleteTexture(h.t);mips(n);mirror(n);T.skin={tN:n};},
      ()=>{const m=tex(Q.skin>>1,Q.skin>>1,gl.RGBA8,1);into(fbo([m]));use(P.shellM,{tN:T.skin.tN,tC:IT.tc});quadT(Q.skin>>1,Q.skin>>1);gl.deleteTexture(IT.tc.t);mips(m);mirror(m);T.skin.tM=m;T.sskin={tN:T.skin.tN};},
      ()=>{const l=lashes(5,{nU:40,nL:30,len:.50,lenL:.26,rad:.0072,radL:.0056});const R=rng(8);l.forEach(a=>{a[4]=a[1]>0?.05+.35*R():.05+.3*R();a[5]=a[4]+(a[1]>0?.35+.45*R():.25+.4*R());a[6]*=.8;a[7]*=.35;a[11]=(R()-.5)*(R()<.2?.7:.16);});mLash=hairMesh(l,22);},
      ()=>buildMachine()];
  },
  iris(i,seed){
    const c=IRIS[i],R=rng(floor(seed*977)),n=Q.iris;
    if(!IT.h){IT.c=tex(n,n,gl.RGBA8,0);IT.h=tex(n,n,gl.R16F,1);IT.d=tex(n,n,gl.DEPTH_COMPONENT24,0,1);IT.f=fbo([IT.c,IT.h],IT.d);IT.n=tex(n,n,gl.RGBA16F,1);IT.a=tex(n,n,gl.RGBA8,1);IT.g=fbo([IT.n,IT.a]);}
    const cr=new Float32Array(120);for(let k=0;k<30;k++){const near=k<15,r=near?.30+.20*R():.52+.28*R();cr.set([R()*6.283,r,near?.020+.085*R()*R():.014+.045*R(),.06+.15*R()],k*4);}
    const sp=new Float32Array(32);const U={uCr:cr,uSeed:seed%50,uFib:c.f,uDeep:c.d,uCol:c.c,uPig:c.p,uMix:c.m};
    into(IT.f);gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.depthMask(true);gl.clearDepth(1);gl.clear(gl.DEPTH_BUFFER_BIT);use(P.irisBg,U);quad();
    const L=(cnt,r0,r1,w,h0,h1,wan,b,j=0,k=0)=>{use(P.iris,{...U,uA:[cnt,r0,r1,w],uB:[h0,h1,wan,b],uC:[j,k]});gl.bindVertexArray(emptyVAO);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,88,cnt);};
    L(4600,.06,1.04,.0019,.08,.30,.070,-.10,.14);L(3000,.02,1.03,.0019,.24,.50,.060,.0,.50);L(1900,.10,1.0,.0022,.40,.72,.055,.06,.60);L(800,.12,.92,.0032,.55,.88,.065,.12,.70);L(230,.15,.84,.0048,.68,.96,.075,.18,.60);
    L(2100,-.01,.27,.0016,.34,.62,.020,.0,.14);L(500,.0,.30,.0026,.52,.80,.030,.08,.20);
    gl.disable(gl.DEPTH_TEST);mips(IT.h);into(IT.g);use(P.irisN,{...U,uSpot:sp,tH:IT.h,tC:IT.c});quad();mips(IT.n);mips(IT.a);T.eye.tIC=IT.a;T.eye.tIN=IT.n;},
  holdF:46,holdV:.08,holdTone(c,o,g,out){o.type='sawtooth';const f=c.createBiquadFilter();f.type='lowpass';f.frequency.value=190;o.connect(f).connect(g).connect(out);},
  // a pump organ heard through stone, wind, mains hum of the valves
  drone(c,out,noise){for(const [f,v] of [[41.2,.11],[41.45,.10],[61.7,.045],[82.6,.026],[98.2,.014]]){const o=c.createOscillator(),g=c.createGain(),l=c.createOscillator(),lg=c.createGain();o.type='triangle';o.frequency.value=f;g.gain.value=v;l.frequency.value=.03+random()*.06;lg.gain.value=v*.6;l.connect(lg).connect(g.gain);o.connect(g).connect(out);o.start();l.start();}
    const s=c.createBufferSource(),b=c.createBiquadFilter(),g=c.createGain(),l=c.createOscillator(),lg=c.createGain();s.buffer=noise;s.loop=true;b.type='bandpass';b.frequency.value=320;b.Q.value=1.6;g.gain.value=.022;l.frequency.value=.07;lg.gain.value=170;l.connect(lg).connect(b.frequency);s.connect(b).connect(g).connect(out);s.start();l.start();},
  sBlink(t,h){h(2100,6,.05,.06,.002,1500);setTimeout(()=>h(1500,8,.09,.07,.002,900),130);setTimeout(()=>h(2400,7,.06,.05,.002,1200),560);},sMove(t,h,e){h(1500,5,.04,.010+.02*e,.004,800);},sPoke(t,h){h(420,1.2,.35,.07,.05,900);t(196,174,.9,.03,'sine',.05);},sChange(t,h){t(58,29,1.8,.28,'sine',.03);h(180,.7,1.5,.09,.10,60);}
};

// ---------- sound: starts on the first click, M mutes ----------
const AU=(()=>{let c,out,on=true,hum,humG,noise;
  const env=(g,t,a,d,v)=>{g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(v,t+a);g.gain.exponentialRampToValueAtTime(.0001,t+a+d);};
  const tone=(f0,f1,d,v,type='sine',a=.004)=>{if(!c||!on)return;const t=c.currentTime,o=c.createOscillator(),g=c.createGain();o.type=type;o.frequency.setValueAtTime(f0,t);o.frequency.exponentialRampToValueAtTime(max(f1,1),t+d);env(g,t,a,d,v);o.connect(g).connect(out);o.start(t);o.stop(t+a+d+.05);};
  const hiss=(f,q,d,v,a=.01,f1=f)=>{if(!c||!on)return;const t=c.currentTime,s=c.createBufferSource(),b=c.createBiquadFilter(),g=c.createGain();s.buffer=noise;s.loop=true;b.type='bandpass';b.frequency.setValueAtTime(f,t);b.frequency.exponentialRampToValueAtTime(f1,t+a+d);b.Q.value=q;env(g,t,a,d,v);s.connect(b).connect(g).connect(out);s.start(t,random());s.stop(t+a+d+.05);};
  return {start(){if(c)return;try{c=new (self.AudioContext||self.webkitAudioContext)();}catch{return;}
      out=c.createGain();out.gain.value=0;const comp=c.createDynamicsCompressor();out.connect(comp).connect(c.destination);out.gain.linearRampToValueAtTime(.8,c.currentTime+3);
      noise=c.createBuffer(1,c.sampleRate*2,c.sampleRate);const d=noise.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=random()*2-1;
      THEME.drone(c,out,noise);hum=c.createOscillator();humG=c.createGain();humG.gain.value=0;THEME.holdTone(c,hum,humG,out);hum.start();
      setInterval(()=>{if(humG)humG.gain.setTargetAtTime(S.hold*THEME.holdV,c.currentTime,.08);hum.frequency.setTargetAtTime(THEME.holdF*(1+.5*S.hold+.6*S.zoom),c.currentTime,.1);},60);c.resume?.();},
    mute(){on=!on;if(out)out.gain.setTargetAtTime(on?.8:0,c.currentTime,.1);},
    beat(){const v=.16+.5*S.irr+.22*S.hold;tone(62,38,.13,v);setTimeout(()=>tone(54,34,.12,v*.6),150);},
    blink(){THEME.sBlink(tone,hiss);},move(e){THEME.sMove(tone,hiss,e);},poke(){THEME.sPoke(tone,hiss);},change(){THEME.sChange(tone,hiss);}};
})();

// ---------- programs ----------
const P={
  skin:prog(VS_SKIN,LIGHT+(THEME.skinFS||(()=>FS_SKIN))()),floor:prog(VS_FLOOR,LIGHT+FS_FLOOR),lash:prog(VS_LASH,LIGHT+(THEME.lashFS||(()=>FS_LASH))()),globe:prog(VS_GLOBE,LIGHT+MIRROR+FS_GLOBE),
  sSkin:prog(VS_SKIN,'void main(){}'),sLash:prog(VS_LASH,'void main(){}'),
  mote:prog(VS_MOTE,FS_MOTE),coc:prog(VS_QUAD,FS_COC),dof:prog(VS_QUAD,FS_DOF),fill:prog(VS_QUAD,FS_FILL),down:prog(VS_QUAD,FS_DOWN),up:prog(VS_QUAD,FS_UP),film:prog(VS_QUAD,FS_FILM),
  ...THEME.programs()
};
// ---------- render targets ----------
const shK=tex(Q.shadow,Q.shadow,gl.DEPTH_COMPONENT24,0,1),shC=tex(Q.shadow,Q.shadow,gl.DEPTH_COMPONENT24,0,1),fK=fbo([],shK),fC=fbo([],shC);
const T={};let RT=null,scale=1;
function targets(){
  const w=max(2,Math.round(cv.width*scale)),h=max(2,Math.round(cv.height*scale));if(RT&&RT.w===w&&RT.h===h)return;
  if(RT)for(const k of RT.kill)k();
  const kill=[],tx=(...a)=>{const t=tex(...a);kill.push(()=>gl.deleteTexture(t.t));return t;},fb=c=>{const f=fbo(c);kill.push(()=>gl.deleteFramebuffer(f.f));return f;};
  const ms=gl.createFramebuffer(),rc=gl.createRenderbuffer(),rd=gl.createRenderbuffer();kill.push(()=>{gl.deleteFramebuffer(ms);gl.deleteRenderbuffer(rc);gl.deleteRenderbuffer(rd);});
  const n=min(Q.msaa||4,(gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES)||[0])[0]||0);
  gl.bindRenderbuffer(gl.RENDERBUFFER,rc);gl.renderbufferStorageMultisample(gl.RENDERBUFFER,n,gl.RGBA16F,w,h);
  gl.bindRenderbuffer(gl.RENDERBUFFER,rd);gl.renderbufferStorageMultisample(gl.RENDERBUFFER,n,gl.DEPTH_COMPONENT24,w,h);
  gl.bindFramebuffer(gl.FRAMEBUFFER,ms);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,rc);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,rd);
  const hw=max(1,w>>1),hh=max(1,h>>1),R=gl.RGBA16F;
  RT={w,h,kill,ms:{f:ms,w,h},s:fb([tx(w,h,R)]),c:fb([tx(hw,hh,R)]),d:fb([tx(hw,hh,R)]),e:fb([tx(hw,hh,R)]),b:[],u:[]};
  let bw=hw,bh=hh;for(let i=0;i<7&&min(bw,bh)>8;i++){bw=max(1,bw>>1);bh=max(1,bh>>1);RT.b.push(fb([tx(bw,bh,R)]));RT.u.push(fb([tx(bw,bh,R)]));}
}
let W=0,H=0;
function resize(){const d=Q.dpr||self.devicePixelRatio||1,r=cv.getBoundingClientRect();const w=max(1,Math.round((r.width||innerWidth)*d)),h=max(1,Math.round((r.height||innerHeight)*d));
  if(w!==W||h!==H){W=cv.width=w;H=cv.height=h;}}
addEventListener('resize',resize);

// ---------- state ----------
const S={t:0,frame:0,yaw:0,pit:0,sac:null,lastSac:0,micro:0,mx:0,my:0,drift:[0,0],
  pupil:.17,pv:0,light:.3,hold:0,irr:.06,wet:.15,startle:0,squint:0,sleep:0,arouse:0,beat:0,beatT:0,
  zoom:0,zoomT:0,orbit:[0,0],orbitT:[0,0],cam:[0,0],blink:1,bl:null,nextBlink:3,lag:0,lagV:0,pb:1,boot:0,awake:false,glitch:0,spin:0,spinV:0,
  px:.12,py:-.08,sx:0,sy:0,down:0,downT:0,drag:null,last:-99,speed:0,idleTo:0,idle:[0,0],inside:true,preset:0,change:null,cur:[0,0,2.4],lamp:0,flash:0,lag2:[],still:0,stare:0};
const blink=(o={})=>{if(S.bl&&!o.force)return;S.bl={t:0,close:o.close||.075,hold:o.hold||.025,open:o.open||.20,amp:o.amp||1,then:o.then,from:S.blink};AU.blink();};

// ---------- eye movements ----------
function moveGaze(dt){
  const now=S.t,act=now-S.last<5&&S.inside;let ty,tp;const zk=1-.86*ss(.05,.6,S.zoom);
  if(act){ty=atan2(S.cur[0],2.75);tp=atan2(S.cur[1],2.75);}
  else if(calm){ty=tp=0;}
  else{if(now>S.idleTo){S.idleTo=now+.35+2.6*random()**2;if(random()<.28)S.idle=[atan2(S.cur[0],2.75),atan2(S.cur[1],2.75)];else S.idle=[(random()-.5)*.95,(random()-.55)*.42];}
    [ty,tp]=S.idle;}
  ty=clamp(ty,-.62,.62)*zk;tp=clamp(tp,-.36,.36)*zk;
  if(THEME.starts&&S.stare>.01){ty*=1-S.stare;tp*=1-S.stare;}
  if(S.sleep>.6){ty=sin(now*2.1)*.25*(sin(now*.7)>.2?1:.1);tp=-.10+.08*sin(now*1.7);}
  const ey=ty-S.yaw,ep=tp-S.pit,e=hypot(ey,ep);
  if(S.sac){const s=S.sac;s.p+=dt/s.d;const u=min(s.p,1),k=u*u*u*(10-15*u+6*u*u),o=1+.035*sin(PI*min(1,u*1.0))*u;
    S.yaw=s.a[0]+(s.b[0]-s.a[0])*k*o;S.pit=s.a[1]+(s.b[1]-s.a[1])*k*o;if(s.p>=1){S.sac=null;S.lastSac=now;}}
  else{
    if(e>.085&&now-S.lastSac>.07){S.sac={a:[S.yaw,S.pit],b:[S.yaw+ey*.97,S.pit+ep*.97],p:0,d:.022+.135*e};AU.move(e);
      if(!THEME.blinkGap&&e>.38&&random()<.45&&now>S.boot+2)blink({close:.06,open:.15,amp:.9});}
    else{const k=1-exp(-dt/.070);S.yaw+=ey*k;S.pit+=ep*k;}
    // fixation is never still: tremor, drift, microsaccades
    if(now>S.micro){S.micro=now+.35+random()*1.1;const q=calm?.3:1;S.mx=(random()-.5)*.018*q;S.my=(random()-.5)*.012*q;}
  }
  const k=1-exp(-dt/.012);S.drift[0]+=(S.mx+.0022*sin(now*3.1)+.0006*sin(now*170)-S.drift[0])*k;S.drift[1]+=(S.my+.0018*sin(now*2.3+1)+.0006*sin(now*190)-S.drift[1])*k;
}
function moveLids(dt){
  if(S.awake&&!S.bl&&S.t>S.nextBlink&&S.sleep<.5){S.nextBlink=S.t+(THEME.blinkGap?THEME.blinkGap():(1.8+random()*5.2)*(1-.55*S.irr));if(!(S.stare>.1))blink(THEME.blinkOpt||{});if(!THEME.blinkGap&&random()<.14)S.nextBlink=S.t+.38;}
  let b=0;const rest=ss(.25,1,S.sleep);
  if(S.bl){const q=S.bl;q.t+=dt;let t=q.t;
    if(t<q.close){let u=t/q.close;if(THEME.hitch)u=u<.5?u*1.24:u<.70?.62:.62+(u-.70)*1.267;b=mix(q.from,q.amp,u*u*(3-2*u));}
    else{if(q.then){const f=q.then;q.then=null;f();}
      t-=q.close;if(t<q.hold)b=q.amp;else{t=(t-q.hold)/q.open;if(t>=1){S.bl=null;b=0;}else{if(THEME.hitch)t=t<.42?t*.9:t<.55?.378:.378+(t-.55)*1.382;const u=1-t;b=q.amp*u*u*(1+.6*t);}}}}
  if(!S.awake)b=1;
  S.blink=max(b,rest);
  const v=(S.blink-S.pb)/max(dt,1e-4);S.pb=S.blink;S.lagV+=(-S.lag*420-S.lagV*24+clamp(v,-16,16)*9)*dt;S.lag=clamp(S.lag+S.lagV*dt,-.5,.5);
}
const kd=(a,b,dt,t)=>a+(b-a)*(1-exp(-dt/t));
function moveBody(dt){
  const act=S.t-S.last;S.stare=clamp(S.stare+(THEME.starts&&act>8?dt*.16:-dt*1.6),0,1);THEME.tick?.(S,dt);
  S.hold=kd(S.hold,S.down&&!S.drag&&S.t-S.downT>.13?1:0,dt,S.down?.16:.30);
  S.sleep=act>45&&!THEME.starts?min(1,S.sleep+dt*.14):max(0,S.sleep-dt*2.2);
  S.startle=kd(S.startle,0,dt,.55);S.glitch=kd(S.glitch,0,dt,.16);
  S.irr=clamp(S.irr+(S.hold*.055-(S.irr>.06?.020:0))*dt,.04,1);S.wet=kd(S.wet,.15+.85*S.irr,dt,2.5);
  S.speed=kd(S.speed,0,dt,.25);S.arouse=kd(S.arouse,clamp(S.speed*.25,0,1),dt,.8);
  S.squint=kd(S.squint,.75*S.hold+.25*S.irr,dt,.12);
  // light reflex: quick to close, slow to open, never quite steady
  const cd=hypot(S.cur[0]-sin(S.yaw),S.cur[1]-sin(S.pit)),near=exp(-cd*cd*2.2);
  S.flash=kd(S.flash,0,dt,.55);S.lamp=kd(S.lamp,max(S.hold,S.flash),dt,.07);
  S.lag2.push([S.t,THEME.clickLight?S.lamp:S.hold]);while(S.lag2.length>2&&S.lag2[1][0]<S.t-.2)S.lag2.shift();
  const L=clamp(.34+(THEME.clickLight?.10:.26)*near+1.0*S.lag2[0][1]-.30*S.arouse-.20*S.startle-.35*ss(.3,.8,S.zoom),0,1);
  S.light=kd(S.light,L,dt,L>S.light?.16:.85);
  const hip=.006*sin(S.t*1.27)+.005*sin(S.t*2.31+1)+.003*sin(S.t*4.7),tg=mix(.315,THEME.minPupil||.082,Math.pow(S.light,.72))+hip+.006*S.beat;
  S.pv+=((tg-S.pupil)*95-S.pv*17)*dt;S.pupil=clamp(S.pupil+S.pv*dt,.07,.34);
  const bpm=THEME.bpm?THEME.bpm(S):58+46*S.irr+24*S.arouse+34*S.hold;S.beatT+=dt*bpm/60;if(S.beatT>=1){S.beatT-=1;AU.beat();}
  const p=S.beatT;S.beat=exp(-p*p*160)+.55*exp(-((p-.24)**2)*190);
  S.zoom=kd(S.zoom,S.zoomT,dt,.22);
  for(const i of [0,1]){if(!S.drag)S.orbitT[i]=kd(S.orbitT[i],0,dt,2.2);S.orbit[i]=kd(S.orbit[i],S.orbitT[i],dt,.12);}
  S.cam[0]=kd(S.cam[0],calm?0:S.sx*.16,dt,.5);S.cam[1]=kd(S.cam[1],calm?0:S.sy*.10,dt,.5);
  S.spinV=kd(S.spinV,.10+2.4*S.hold+.5*S.arouse,dt,.4);S.spin+=S.spinV*dt;
  S.sx=kd(S.sx,S.px,dt,.018);S.sy=kd(S.sy,S.py,dt,.018);
}
// ---------- camera, lights, constants ----------
let camInfo={};
function setup(){
  const fr=THEME.frame||.80,a=cv.width/cv.height,h0=a>1.62?fr:min(fr*1.62/a,1.5*fr/.8),z=exp(S.zoom*Math.log(15)),hh=h0/z,D=8;
  const g=[sin(S.yaw+S.drift[0])*cos(S.pit+S.drift[1]),sin(S.pit+S.drift[1]),cos(S.yaw+S.drift[0])*cos(S.pit+S.drift[1])];
  const zk=ss(.02,.35,S.zoom),tg=[mix(a>1.62?-.09:a<1?0:-.08,g[0]*.86,zk),mix(-.02,g[1]*.86,zk),mix(.75,.82,zk)];
  const oy=S.orbit[0]+S.cam[0]*(1-zk),op=S.orbit[1]+S.cam[1]*(1-zk);
  const e=[tg[0]+D*sin(oy)*cos(op),tg[1]+D*sin(op),tg[2]+D*cos(oy)*cos(op)],f=norm([tg[0]-e[0],tg[1]-e[1],tg[2]-e[2]]),r=norm(cross(f,[0,1,0])),u=cross(r,f);
  const ty=hh/(D-.15),tx=ty*a,V=view(e,tg,[0,1,0]);
  F.set(mul(persp(tx,ty,3,14),V),0);
  // cursor light sits exactly under the pointer, in front of the eye
  const dz=mix(1.65,1.25,zk),k=(D-dz)*1,cx=S.sx*tx*k,cy=S.sy*ty*k,cur=[0,1,2].map(i=>e[i]+f[i]*k+r[i]*cx+u[i]*cy);
  S.cur=cur;const L=THEME.light?THEME.light(S,cur):cur;
  const kdv=norm(THEME.key),kc=[-.15,0,.55];F.set(mul(ortho(2.6,1,9),view(kc.map((c,i)=>c+kdv[i]*5),kc,[0,1,0])),16);
  F.set(mul(persp(1.55,1.55,.25,7),view(L,[L[0]*.30-.05,L[1]*.30,.35],[0,1,0])),32);
  const X=norm(cross([0,1,0],g)),Y=cross(g,X);F.set([...X,0,...Y,0,...g,0,0,0,0,1],48);
  put('cam',...e,S.t);put('camR',...r,tx);put('camU',...u,ty);
  const foc=mix(.93,.82,zk);put('camF',...f,foc);
  const wide=S.startle*.10-S.squint*.15;
  put('lid',.425+(S.pit>0?.42:.60)*S.pit+wide,.505-.20*S.pit-S.squint*.13+S.startle*.03,S.blink,.06*S.pit-.02*S.squint+(THEME.crease||0));
  put('gaze',...g,S.lag);
  put('key',...kdv,THEME.keyI(S));put('keyC',...THEME.keyC(S),S.glitch);
  put('cur',...L,THEME.curI(S)*mix(1,.42,zk));put('curC',...THEME.curC(S),S.hold);
  put('pup',S.pupil,ss(.05,1,S.irr),S.wet,ss(.42,.80,S.zoom)*(1+.5*S.hold));
  put('misc',S.zoom,S.beat,THEME.starts?S.stare:S.spin,S.frame%1024);
  put('res',RT.w,RT.h,(RT.h/1440)*(THEME.dof||7.5)*mix(1,2.2,zk),S.boot);
  camInfo={tx,ty};
}
// ---------- one frame ----------
function draw(m,o,vals,n){use(o,vals);gl.bindVertexArray(m.v);if(n)gl.drawElementsInstanced(gl.TRIANGLES,m.n,gl.UNSIGNED_INT,0,n);else gl.drawElements(gl.TRIANGLES,m.n,gl.UNSIGNED_INT,0);}
const memo={};const moved=(k,v,e)=>{const b=memo[k];if(b&&v.every((x,i)=>abs(x-b[i])<e))return false;memo[k]=v;return true;};
function render(){
  resize();targets();setup();pushFrame();THEME.pre?.();
  gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.disable(gl.CULL_FACE);gl.depthMask(true);
  gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1.5,2);
  const pose=[F[SLOT.lid],F[SLOT.lid+1],F[SLOT.lid+2]*1.5,F[SLOT.lid+3],F[SLOT.gaze]*.6,F[SLOT.gaze+1]*.6,S.lag*.2,scale];
  for(const [f,i] of [[fK,1],[fC,2]]){if(!moved(i,i===1?pose:[...pose,F[SLOT.cur]*.4,F[SLOT.cur+1]*.4,F[SLOT.cur+2]*.4],.0035))continue;into(f);gl.clear(gl.DEPTH_BUFFER_BIT);draw(mSkinLo,P.sSkin,{uPass:i,...T.sskin});draw(mLash,P.sLash,{uPass:i},mLash.count);THEME.cast?.(i);}
  gl.disable(gl.POLYGON_OFFSET_FILL);
  into(RT.ms);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  const L={uPass:0,tSK:shK,tSC:shC,tSKd:shK,tSCd:shC,tEnv:T.env,...(THEME.uni?.())};
  draw(S.zoom>.22?mSkinHi:mSkinMid,P.skin,{...L,...T.skin});draw(mLash,P.lash,L,mLash.count);
  if(S.blink<.995){draw(S.zoom>.22?mFloorHi:mFloorMid,P.floor,{...L,...T.floor});draw(mGlobe,P.globe,{...L,...T.eye});}
  if(THEME.extra)THEME.extra(L);if(typeof mFuzz!=='undefined'&&mFuzz)draw(mFuzz,P.fuzz,L,mFuzz.count);
  if(THEME.glass)THEME.glass(L);
  if(THEME.motes){gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);gl.colorMask(true,true,true,false);gl.depthMask(false);use(P.mote,THEME.uni?.()||{});gl.bindVertexArray(emptyVAO);gl.drawArraysInstanced(gl.TRIANGLES,0,6,THEME.motes);}
  gl.depthMask(true);gl.colorMask(true,true,true,true);gl.disable(gl.BLEND);gl.disable(gl.DEPTH_TEST);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER,RT.ms.f);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,RT.s.f);gl.blitFramebuffer(0,0,RT.w,RT.h,0,0,RT.w,RT.h,gl.COLOR_BUFFER_BIT,gl.NEAREST);
  const pass=(o,to,v)=>{into(to);use(o,v);quad();};
  pass(P.coc,RT.c,{tS:RT.s.c[0]});pass(P.dof,RT.d,{tC:RT.c.c[0]});pass(P.fill,RT.e,{tC:RT.d.c[0]});
  let src=RT.c.c[0];RT.b.forEach((b,i)=>{pass(P.down,b,{tS:src,uFirst:i?0:1});src=b.c[0];});
  let up=RT.b[RT.b.length-1].c[0];for(let i=RT.b.length-2;i>=0;i--){pass(P.up,RT.u[i],{tS:up,tB:RT.b[i].c[0],uK:THEME.bloomK});up=RT.u[i].c[0];}
  pass(P.film,null,{uSh:.55*ss(1.05,.60,scale),tS:RT.s.c[0],tD:RT.e.c[0],tB:up,...(THEME.film?THEME.film(RT):{})});
}
function step(dt){for(let n=max(1,Math.ceil(dt/.006)),i=0;i<n;i++){const h=dt/n;S.t+=h;moveGaze(h);moveLids(h);moveBody(h);}
  if(S.awake)S.boot=min(1,S.boot+dt/1.4);S.frame++;}

// ---------- pacing: start light, climb while the graphics card has room, never queue up frames ----------
const soft=/swiftshader|llvmpipe|softpipe|basic render|software/i.test(GPU_NAME);
const STEPS=[.22,.27,.33,.40,.48,.57,.67,.80,1,1.2,1.45];
const gov={ref:16.7,iv:[],gpu:0,q:[],n:0,wait:20,cap:99,up:0,fps:0,k:0};
const snap=s=>{let b=0;STEPS.forEach((x,i)=>{if(x<=s+.001)b=i;});return b;};
function govStart(){resize();const px=W*H;gov.k=Q.fixed?8:snap(sqrt((soft?9e4:Q.px)/px));if(!Q.fixed)gov.k=min(gov.k,8);scale=Q.fixed?1:STEPS[gov.k];}
const budget=()=>max(gov.ref,4.1);
function govern(ms){ // ms: time since the last drawn frame
  gov.fps=gov.fps?mix(gov.fps,1000/ms,.06):1000/ms;if(Q.fixed)return;gov.iv.push(ms);if(gov.iv.length>24)gov.iv.shift();gov.wait-=ms>45?5:1;if(gov.wait>0||gov.iv.length<(ms>45?2:6))return;
  const s=[...gov.iv].sort((a,b)=>a-b),med=s[s.length>>1],T=max(gov.ref,5.5),load=gov.gpu?max(gov.gpu/(T*.68),med>T*1.6&&gov.gpu>T*.5?med/T:0):med/(max(gov.ref,5.5)*1.12);
  const set=k=>{gov.k=k;scale=STEPS[k];gov.wait=14;gov.up=0;gov.iv=[];gov.gpu=0;};
  if(load>1.05&&gov.k>0){let k=min(gov.k-1,snap(scale*sqrt(1/load)));gov.cap=gov.k-1;gov.capT=S.t;gov.hold=min((gov.hold||8)*3,600);set(max(0,k));}
  else if(load<(gov.gpu?.62:.97)){if(gov.cap<99&&S.t-gov.capT>gov.hold)gov.cap=99;const nk=gov.k+1;if(++gov.up>10&&nk<STEPS.length&&STEPS[nk]<=Q.max&&nk<=gov.cap&&(STEPS[nk]<=1||gov.gpu&&load<.40)&&(!gov.gpu||load*(STEPS[nk]/scale)**2<.95))set(nk);}
  else gov.up=0;}
function timeGPU(fn){
  if(!tq||S.frame%3||gov.q.length>3){fn();return;}
  const q=gl.createQuery();gl.beginQuery(tq.TIME_ELAPSED_EXT,q);fn();gl.endQuery(tq.TIME_ELAPSED_EXT);gov.q.push([q,scale]);
  while(gov.q.length&&gl.getQueryParameter(gov.q[0][0],gl.QUERY_RESULT_AVAILABLE)){const [x,sc]=gov.q.shift();if(sc===scale&&!gl.getParameter(tq.GPU_DISJOINT_EXT)){const m=gl.getQueryParameter(x,gl.QUERY_RESULT)/1e6;if(m>.05)gov.gpu=gov.gpu?mix(gov.gpu,m,.25):m;}gl.deleteQuery(x);}
}
// P shows the numbers: handy when something feels slow
let box=null;function stats(){if(!box)return;if(S.t<box.t)return;box.t=S.t+.25;box.textContent=GPU_NAME.replace(/^ANGLE \(|\)$/g,'').slice(0,90)+(soft?'  << no graphics card in use: turn on hardware acceleration in the browser settings':'')+`\n${gov.fps.toFixed(0)} fps, graphics card ${gov.gpu?gov.gpu.toFixed(1)+' ms':'time not available'}, drawing ${RT.w} x ${RT.h} for ${W} x ${H}`;}
function toggleStats(){if(box){box.remove();box=null;return;}box=document.createElement('pre');box.t=0;box.style.cssText='position:absolute;left:12px;top:10px;margin:0;color:#fff;font:13px/1.5 ui-monospace,Consolas,monospace;text-shadow:0 0 4px #000,0 1px 2px #000;pointer-events:none;white-space:pre-wrap';document.body.append(box);}

// ---------- input: everything happens on the eye itself ----------
let hideT=0;
function point(e){const r=cv.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*2-1,y=1-(e.clientY-r.top)/r.height*2;
  const d=hypot(x-S.px,y-S.py);S.speed=min(6,S.speed+d*2.2);if(S.sleep>.3)wake();
  if(S.drag){S.orbitT[0]=clamp(S.orbitT[0]-(x-S.px)*1.1,-.75,.75);S.orbitT[1]=clamp(S.orbitT[1]-(y-S.py)*.7,-.42,.42);}
  S.px=x;S.py=y;S.last=S.t;S.inside=true;}
function wake(){S.sleep=min(S.sleep,.24);S.startle=1;S.last=S.t;S.glitch=1;}
const next=n=>{if(S.change!==null)return;S.change=n;blink({force:true,close:.085,hold:.16,open:.30,then:()=>{S.preset=((n%THEME.presets)+THEME.presets)%THEME.presets;THEME.iris(S.preset,random()*1000);S.change=null;S.startle=.7;S.glitch=1;AU.change();}});};
const ptr=new Map();let pinch=0,tap=0;
cv.addEventListener('contextmenu',e=>e.preventDefault());
cv.addEventListener('pointerdown',e=>{AU.start();ptr.set(e.pointerId,e);try{cv.setPointerCapture(e.pointerId);}catch{}point(e);
  if(ptr.size===2){const [a,b]=[...ptr.values()];pinch=hypot(a.clientX-b.clientX,a.clientY-b.clientY);S.down=0;return;}
  if(e.button===2||e.button===1||e.shiftKey){S.drag=1;e.preventDefault();return;}
  S.down=1;S.downT=S.t;});
addEventListener('pointermove',e=>{if(ptr.has(e.pointerId))ptr.set(e.pointerId,e);
  if(ptr.size===2){const [a,b]=[...ptr.values()],d=hypot(a.clientX-b.clientX,a.clientY-b.clientY);S.zoomT=clamp(S.zoomT+(d-pinch)*.0028,0,1);pinch=d;S.last=S.t;return;}
  point(e);},{passive:true});
const lift=e=>{ptr.delete(e.pointerId);S.drag=null;if(!S.down)return;S.down=0;
  if(S.t-S.downT<.22&&e.type==='pointerup'){ // a poke
    if(S.t-tap<.33){tap=-9;next(S.preset+1);return;}tap=S.t;
    if(THEME.click){THEME.click();return;}
    S.flash=1;S.irr=min(1,S.irr+.07);AU.poke();}
  else S.startle=.35;};
addEventListener('pointerup',lift);addEventListener('pointercancel',lift);
document.addEventListener('pointerleave',()=>{S.inside=false;S.idleTo=S.t+.9;S.idle=[atan2(S.cur[0]*1.3,2.75),atan2(S.cur[1]*1.3,2.75)];});
cv.addEventListener('wheel',e=>{e.preventDefault();const k=e.deltaMode===1?28:1;S.zoomT=clamp(S.zoomT-e.deltaY*k*.00062,0,1);S.last=S.t;},{passive:false});
addEventListener('keydown',e=>{const k=e.key.toLowerCase();S.last=S.t;AU.start();
  if(k===' '){e.preventDefault();blink({hold:.12});}else if(k==='f'){if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen?.().catch(()=>{});}
  else if(k==='m')AU.mute();else if(k==='p')toggleStats();else if(k>='1'&&k<='9')next(+k-1);});

// ---------- boot ----------
// wait until the card has finished what it was given, so loading never freezes the browser
const idle=async()=>{const f=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();for(let i=0;i<900;i++){await new Promise(r=>setTimeout(r,4));if(gl.clientWaitSync(f,0,0)!==gl.TIMEOUT_EXPIRED)break;}gl.deleteSync(f);};
async function boot(){
  if(soft&&!self.EYE_Q&&!/[?&]run/.test(location.search)){cv.remove();note();return;}
  govStart();
  const need=[...progs],pend=()=>psc&&need.some(o=>!gl.getProgramParameter(o.p,psc.COMPLETION_STATUS_KHR));
  while(pend())await new Promise(r=>setTimeout(r,16));
  for(const o of need){ready(o);if(!psc)await new Promise(r=>setTimeout(r));}
  put('lid',.425,.505,0,0);put('gaze',0,0,1,0);put('res',1,1,1,1);pushFrame();
  gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);bakeNoise();
  for(const job of THEME.bakes()){job();gl.flush();await idle();}
  THEME.iris(0,THEME.seed);
  let last=performance.now();
  // at most two frames on their way to the screen, so the picture keeps up with the mouse and the rest of the PC stays smooth
  const sync=[];let seen=last,gaps=[],away=false;document.addEventListener('visibilitychange',()=>{away=true;});
  const go=t=>{requestAnimationFrame(go);if(self.EYE_MANUAL)return;const gap=t-seen;seen=t;if(gap>1&&gap<60){gaps.push(gap);if(gaps.length>40){gaps.sort((a,b)=>a-b);gov.ref=clamp(gaps[8],2,34);gaps=[];}}
    if(away||gap>4000){away=false;last=t-16;gov.iv=[];gov.wait=6;} // back from another tab; a slow frame is not that
    while(sync.length&&gl.clientWaitSync(sync[0],0,0)!==gl.TIMEOUT_EXPIRED)gl.deleteSync(sync.shift());if(sync.length>1)return;
    const ms=t-last;if(ms<budget()*.86)return;last=t;govern(ms);step(min(ms/1000,.05));timeGPU(render);sync.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0));gl.flush();stats();};
  self.EYE={P,S,step,render,setup,next,blink,gov,get scale(){return scale;}};
  // the page opens on a still of this same frame, so the live eye starts open and simply takes over
  Object.assign(S,{awake:true,blink:0,pb:0,boot:1,nextBlink:S.t+2.6,last:S.t});let shown=0;const reveal=()=>{if(++shown<4)return requestAnimationFrame(reveal);document.documentElement.classList.add('live');};
  if(!self.EYE_MANUAL)requestAnimationFrame(reveal);
  requestAnimationFrame(go);
}
boot().catch(e=>{console.warn(e);self.EYE_ERR=String(e);cv.remove();});

}
