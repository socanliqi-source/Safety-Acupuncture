"use strict";

const el = id => document.getElementById(id);
const anatomy = window.bodyMeshes;
const records = window.bodyPoints;
const byId = new Map(records.map(point => [point.code + ":" + point.side, point]));
const canvas = el("model");
const overlay = el("markers");
const ink = overlay.getContext("2d");
const gl = canvas.getContext("webgl", { alpha:true, antialias:true });
const worldUp = [0,0,1];
const homeCenter = [0,0,0.88];
const sideNames = { left:"左", right:"右", midline:"正中" };
const viewNames = { front:"正面", back:"背面", radial:"橈側", rotated:"自由視点" };
const regions = { back:"背部", forearm:"前腕", abdomen:"腹部", leg:"下肢", face:"頭部" };
const color = { surface:[0.83,0.66,0.56], skeleton:[0.86,0.85,0.78] };
let center = [...homeCenter];
let yaw = 0;
let pitch = 0;
let zoom = 1;
let frame = "front";
let selected = null;
let comparison = false;
let panMode = false;
let layer = "surface";
let side = "left";
let latestOnly = false;
let width = 1;
let height = 1;
let dpr = 1;
let queued = false;
let hits = [];
let fallback = false;
let renderer;
const pointers = new Map();
let gestureMoved = false;

function id(point) { return point.code + ":" + point.side; }
function label(point) { return point.code + " " + point.name + "（" + sideNames[point.side] + "）"; }
function plus(a,b) { return a.map((v,i) => v+b[i]); }
function minus(a,b) { return a.map((v,i) => v-b[i]); }
function times(a,k) { return a.map(v => v*k); }
function dot(a,b) { return a.reduce((sum,v,i) => sum+v*b[i],0); }
function cross(a,b) { return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]; }
function unit(a) { return times(a,1/(Math.hypot(...a)||1)); }
function clamp(v,a,b) { return Math.max(a,Math.min(b,v)); }

function cameraBasis() {
  const c=Math.cos(yaw), s=Math.sin(yaw), cp=Math.cos(pitch), sp=Math.sin(pitch);
  return { right:[c,s,0], up:[-s*sp,c*sp,cp], depth:[s*cp,-c*cp,sp] };
}
function scale() { return Math.min(height/1.93,width/0.84)*zoom; }
function project(p,basis,k) {
  const offset=minus(p,center);
  return [width/2+dot(offset,basis.right)*k,height/2-dot(offset,basis.up)*k,dot(offset,basis.depth)];
}
function pan(dx,dy) {
  const b=cameraBasis(), k=scale();
  center=plus(center,plus(times(b.right,-dx/k),times(b.up,dy/k)));
}
function zoomAt(factor, from=[width/2,height/2], to=from) {
  const before=scale();
  zoom=clamp(zoom*factor,0.65,16);
  const after=scale(), b=cameraBasis();
  const dx=(from[0]-width/2)/before-(to[0]-width/2)/after;
  const dy=-(from[1]-height/2)/before+(to[1]-height/2)/after;
  center=plus(center,plus(times(b.right,dx),times(b.up,dy)));
  updateView();
}
function turn(dx,dy) {
  yaw+=dx;
  pitch=clamp(pitch+dy,-1.28,1.28);
  frame="rotated";
  updateView();
}
function view(next) {
  yaw=next==="back" ? Math.PI : 0;
  pitch=0; frame=next;
  updateView();
}
function centerHome() {
  center=[...homeCenter]; zoom=1;
  selected=null; comparison=false;
  updateDetails(); view("front");
}
let previousFrame;
function updateView() {
  const status = el("view-state");
  const text = viewNames[frame] + "・" + Math.round(100 * zoom) + "%";
  if (status.textContent !== text) status.textContent = text;
  const zoomIn = el("zoom-in");
  const zoomOut = el("zoom-out");
  if (zoomIn.disabled !== (zoom >= 16)) zoomIn.disabled = zoom >= 16;
  if (zoomOut.disabled !== (zoom <= 0.65)) zoomOut.disabled = zoom <= 0.65;
  if (previousFrame !== frame) {
    pressed("[data-view]", "view", frame);
    previousFrame = frame;
  }
  schedule();
}function pressed(selector,key,value) {
  for(const button of document.querySelectorAll(selector))button.setAttribute("aria-pressed",String(button.dataset[key]===value));
}
function schedule() {
  if(queued)return;
  queued=true;
  requestAnimationFrame(()=>{queued=false;draw();});
}

function createRenderer() {
  if(!gl) return null;
  function shader(type,source) {
    const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  const program=gl.createProgram();
  gl.attachShader(program,shader(gl.VERTEX_SHADER,`
    attribute vec3 aPos, aNormal;
    uniform vec3 uCenter, uRight, uUp, uDepth;
    uniform vec2 uScale;
    uniform vec3 uColor;
    varying vec3 shade;
    void main() {
      vec3 p = aPos-uCenter;
      gl_Position = vec4(dot(p,uRight)*uScale.x,dot(p,uUp)*uScale.y,-dot(p,uDepth)*0.3,1.0);
      float l=0.46+0.54*abs(dot(normalize(aNormal),normalize(uDepth+uUp*0.48-uRight*0.28)));
      shade=uColor*l;
    }`));
  gl.attachShader(program,shader(gl.FRAGMENT_SHADER,`
    precision mediump float;
    varying vec3 shade;
    void main(){gl_FragColor=vec4(shade,1.0);}
  `));
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));
  const buffers={};
  for(const [name,meshes] of Object.entries(anatomy)){
    const values=[];
    for(const mesh of meshes)for(const [i,j,k] of mesh.f){
      const p=mesh.v[i],q=mesh.v[j],r=mesh.v[k];
      const normal=unit(cross(minus(q,p),minus(r,p)));
      if(!Math.hypot(...normal))continue;
      for(const point of [p,q,r])values.push(...point,...normal);
    }
    const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(values),gl.STATIC_DRAW);
    buffers[name]={buffer,count:values.length/6};
  }
  gl.clearColor(0,0,0,0);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
  const pos=gl.getAttribLocation(program,"aPos"),normal=gl.getAttribLocation(program,"aNormal");
  const locations=Object.fromEntries(["uCenter","uRight","uUp","uDepth","uColor","uScale"].map(name=>[name,gl.getUniformLocation(program,name)]));
  return (basis,k)=>{
    const b=buffers[layer];
    gl.viewport(0,0,canvas.width,canvas.height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,b.buffer);
    gl.enableVertexAttribArray(pos);gl.enableVertexAttribArray(normal);
    gl.vertexAttribPointer(pos,3,gl.FLOAT,false,24,0);gl.vertexAttribPointer(normal,3,gl.FLOAT,false,24,12);
    for(const [name,value] of Object.entries({uCenter:center,uRight:basis.right,uUp:basis.up,uDepth:basis.depth,uColor:color[layer]})){
      gl.uniform3fv(locations[name],value);
    }
    gl.uniform2f(locations.uScale,2*k/width,2*k/height);
    gl.drawArrays(gl.TRIANGLES,0,b.count);
  };
}

function polygon(points) {
  ink.beginPath();ink.moveTo(points[0][0],points[0][1]);
  for(const p of points.slice(1))ink.lineTo(p[0],p[1]);
  ink.closePath();
}
function drawFallback(basis,k) {
  const faces=[];
  for(const mesh of anatomy[layer]){
    const pp=mesh.v.map(p=>project(p,basis,k));
    for(const [i,j,l] of mesh.f){
      const a=pp[i],b=pp[j],c=pp[l];
      if(Math.max(a[0],b[0],c[0])<0||Math.min(a[0],b[0],c[0])>width||
          Math.max(a[1],b[1],c[1])<0||Math.min(a[1],b[1],c[1])>height)continue;
      const u=minus(b,a),v=minus(c,a);
      const area=Math.abs(u[0]*v[1]-u[1]*v[0]);
      if(area<0.05)continue;
      const light=0.55+0.45*area/(Math.hypot(u[0],u[1])*Math.hypot(v[0],v[1]));
      faces.push({points:[a,b,c],depth:(a[2]+b[2]+c[2])/3,light});
    }
  }
  faces.sort((a,b)=>a.depth-b.depth);
  for(const f of faces){
    polygon(f.points);ink.fillStyle="rgb("+color[layer].map(x=>Math.round(x*f.light*255)).join(",")+")";ink.fill();
  }
}
function drawSection(basis,k) {
  if(!selected?.section)return;
  const {center:origin,axis}=selected.section;
  const u=unit(cross(axis,[0,-1,0])),v=unit(cross(axis,u));
  const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>project(plus(origin,plus(times(u,a*.057),times(v,b*.062))),basis,k));
  polygon(corners);ink.fillStyle="rgba(255,211,91,.14)";ink.fill();
  ink.strokeStyle="#ffd35b";ink.lineWidth=1.7;ink.setLineDash([6,4]);ink.stroke();ink.setLineDash([]);
}
function peers(point) {
  if(!point?.section)return [];
  return records.filter(p=>p.side===point.side&&p.code!==point.code&&p.section?.distance===point.section.distance);
}
function drawMarkers(basis,k) {
  hits=[];
  const nearCodes=new Set(peers(selected).map(p=>id(p)));
  const projections=records.filter(p=>!latestOnly||p.batch==="2026-12-27"||p===selected).map(p=>({ p, xy:project(p.xyz,basis,k) }));
  projections.sort((a,b)=>Number(a.p===selected)-Number(b.p===selected)||a.xy[2]-b.xy[2]);
  for(const {p,xy:[x,y,depth]} of projections){
    if(x<0||x>width||y<0||y>height)continue;
    const active=p===selected, peer=nearCodes.has(id(p));
    const radius=active?8:peer?6.5:zoom<1.8?3:4.4;
    ink.beginPath();ink.arc(x,y,radius,0,2*Math.PI);
    ink.fillStyle=active?"#ffd35b":peer?"#8ce9ff":p.view==="back"?"#7addff":"#ff8790";
    ink.fill();ink.strokeStyle=active||peer?"#fff2bd":"#151922";ink.lineWidth=active?2.5:1;ink.stroke();
    hits.push({p,x,y,depth});
    if(!active)continue;
    const title=p.code+" "+p.name;
    ink.font="bold 16px system-ui";
    const w=ink.measureText(title).width,lx=clamp(x+12,8,width-w-9),ly=clamp(y,43,height-9);
    ink.fillStyle="#0a0c10";ink.fillRect(lx-4,ly-16,w+8,22);
    ink.fillStyle="#fff2bd";ink.fillText(title,lx,ly);
  }
}
function draw() {
  if(!ink)return;
  const b=cameraBasis(),k=scale();
  ink.setTransform(dpr,0,0,dpr,0,0);ink.clearRect(0,0,width,height);
  if(renderer&&!fallback)renderer(b,k);else drawFallback(b,k);
  drawSection(b,k);drawMarkers(b,k);
}

function visibleRecords() {
  const query=el("find").value.normalize("NFKC").trim().toLowerCase();
  return records.filter(p=>(p.side===side||p.side==="midline")&&(!latestOnly||p.batch==="2026-12-27")&&
    [p.code,p.name,p.reading,regions[p.region]].some(v=>String(v||"").toLowerCase().includes(query)));
}
function refill(preferred=el("point").value) {
  const options=visibleRecords();
  const placeholder=document.createElement("option");
  placeholder.value="";
  placeholder.textContent=options.length?"経穴を選んでください":"該当する経穴なし";
  const entries=options.map(p=>{
    const option=document.createElement("option");option.value=id(p);option.textContent=label(p);return option;
  });
  el("point").replaceChildren(placeholder,...entries);
  el("point").value=options.some(p=>id(p)===preferred)?preferred:"";
  el("focus").disabled=!el("point").value;
  el("result-count").textContent=options.length+"件・"+sideNames[side]+"側と正中";
}
function changeSide(next) {
  side=next;
  pressed("[data-side]","side",side);
  const counterpart=selected && byId.get(selected.code+":"+side);
  refill(counterpart?id(counterpart):"");
  if(counterpart) focusOn(counterpart,comparison);
}
function updateDetails() {
  const p=selected;
  el("selected-name").textContent=p?label(p):"全身表示";
  const section=p?.section;
  el("selected-info").textContent=p?regions[p.region]+(section?"・手関節から"+section.distance+"寸の共有断面":"")+"・未検証の候補":
    "経穴を選ぶと、その位置へ寄ります。";
  el("details").hidden=!p;
  el("coords").textContent=p?p.xyz.map((value,i)=>"XYZ"[i]+" "+value.toFixed(6)).join("、")+"（m、Blender座標）":"";
  el("basis").textContent=p?p.note+(p.sourcePage?" 教材"+p.sourcePage+"頁。":""):"";
  const others=peers(p);
  el("section-choices").hidden=!others.length;
  const focusCode=el("section-choices").contains(document.activeElement)?document.activeElement.dataset.code:null;
  el("section-choices").replaceChildren(...others.map(other=>{
    const b=document.createElement("button");
    b.type="button";b.dataset.code=other.code;b.textContent=other.name+"へ切り替え";
    b.onclick=()=>focusOn(other,comparison);
    return b;
  }));
  if(focusCode)(el("section-choices").querySelector("button")||el("compare")).focus();
  el("announce").textContent=(p?label(p)+"、"+el("selected-info").textContent:"全身表示に戻りました。");
}
function focusOn(point,compare=false) {
  selected=point;
  comparison=compare;
  if(point.side!=="midline") side=point.side;
  pressed("[data-side]","side",side);
  if(latestOnly&&point.batch!=="2026-12-27")setLatestOnly(false);
  if(!visibleRecords().includes(point))el("find").value="";
  refill(id(point));
  center=[...point.xyz];
  zoom=point.region==="forearm"?8:5.5;
  pitch=0;
  if(compare&&point.section){
    center=[...point.section.center];zoom=8;
    yaw=point.side==="left"?Math.PI/2:-Math.PI/2;
    frame="radial";
  }else{
    frame=point.view;yaw=frame==="back"?Math.PI:0;
  }
  updateDetails();updateView();
}
function shortcut(code,compare=false) {
  const point=byId.get(code+":"+side)||byId.get(code+":midline");
  if(point)focusOn(point,compare);
}

function localPos(e) {
  const bounds=overlay.getBoundingClientRect();
  return [e.clientX-bounds.left,e.clientY-bounds.top];
}
function midpoint(a,b) { return [(a[0]+b[0])/2,(a[1]+b[1])/2]; }
function distance(a,b) { return Math.hypot(a[0]-b[0],a[1]-b[1]); }
overlay.addEventListener("pointerdown",e=>{
  if(pointers.size===0)gestureMoved=false;
  if((e.button!==0&&e.pointerType!=="touch")||pointers.size>=2)return;
  const p=localPos(e);pointers.set(e.pointerId,{last:p,start:p});overlay.setPointerCapture(e.pointerId);
  if(pointers.size===2)gestureMoved=true;
});
overlay.addEventListener("pointermove",e=>{
  const pointer=pointers.get(e.pointerId);if(!pointer)return;
  const prev=pointer.last,p=localPos(e);
  pointer.last=p;
  if(pointers.size===2){
    const other=[...pointers.entries()].find(([key])=>key!==e.pointerId)[1].last;
    const initial=distance(prev,other),current=distance(p,other);
    if(initial>2&&current>2)zoomAt(current/initial,midpoint(prev,other),midpoint(p,other));
    return;
  }
  if(!gestureMoved&&distance(p,pointer.start)<4)return;
  gestureMoved=true;
  if(panMode||e.shiftKey){pan(p[0]-prev[0],p[1]-prev[1]);schedule();}
  else turn((p[0]-prev[0])*.009,(p[1]-prev[1])*.009);
});
overlay.addEventListener("pointerup",e=>{
  if(!pointers.has(e.pointerId))return;
  pointers.delete(e.pointerId);
  if(gestureMoved)return;
  const [x,y]=localPos(e);
  const candidates=hits.filter(h=>Math.hypot(h.x-x,h.y-y)<14)
    .sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y)||b.depth-a.depth);
  if(candidates.length)focusOn(candidates[0].p);
});
for(const event of ["pointercancel","lostpointercapture"]) overlay.addEventListener(event,e=>pointers.delete(e.pointerId));
overlay.addEventListener("wheel",e=>{
  e.preventDefault();
  const factor=Math.exp(-clamp(e.deltaY,-160,160)*(e.deltaMode===1?.035:.0025));
  zoomAt(factor,localPos(e));
},{passive:false});
overlay.addEventListener("keydown",e=>{
  const arrows={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  if(Object.hasOwn(arrows,e.key)){
    e.preventDefault();
    const [x,y]=arrows[e.key];
    if(e.shiftKey){pan(x*28,y*28);schedule();}else turn(x*.19,y*.16);
  }else if(["+","=","-"].includes(e.key)){
    e.preventDefault();zoomAt(e.key==="-"?1/1.24:1.24);
  }
});
for(const b of document.querySelectorAll("[data-home]"))b.onclick=centerHome;
for(const b of document.querySelectorAll("[data-shortcut]"))b.onclick=()=>shortcut(b.dataset.shortcut);
for(const b of document.querySelectorAll("[data-view]"))b.onclick=()=>view(b.dataset.view);
for(const b of document.querySelectorAll("[data-side]"))b.onclick=()=>changeSide(b.dataset.side);
for(const b of document.querySelectorAll("[data-layer]"))b.onclick=()=>{
  layer=b.dataset.layer;pressed("[data-layer]","layer",layer);schedule();
};
el("zoom-in").onclick=()=>zoomAt(1.24);
el("zoom-out").onclick=()=>zoomAt(1/1.24);
el("compare").onclick=()=>shortcut("PC6",true);
el("pan").onclick=()=>{panMode=!panMode;el("pan").setAttribute("aria-pressed",String(panMode));};
function setLatestOnly(value) {
  latestOnly=value;
  el("latest-only").setAttribute("aria-pressed",String(latestOnly));
  refill();
  schedule();
}
el("latest-only").onclick=()=>setLatestOnly(!latestOnly);
el("find").addEventListener("input",()=>refill());
el("point").addEventListener("change",()=>{const p=byId.get(el("point").value);if(p)focusOn(p);else el("focus").disabled=true;});
el("focus").onclick=()=>{const p=byId.get(el("point").value);if(p)focusOn(p);};
function fallbackDisplay() {
  fallback=true;el("rendering").hidden=false;
  el("rendering").textContent="簡易3D描画で表示しています。";schedule();
}
canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();fallbackDisplay();});
canvas.addEventListener("webglcontextrestored",()=>{
  try{renderer=createRenderer();fallback=!renderer;el("rendering").hidden=!fallback;schedule();}
  catch{fallbackDisplay();}
});
try{renderer=createRenderer();if(!renderer)fallbackDisplay();}catch{fallbackDisplay();}
new ResizeObserver(()=>{
  dpr=Math.min(2,window.devicePixelRatio||1);width=Math.max(1,overlay.clientWidth);height=Math.max(1,overlay.clientHeight);
  for(const c of [canvas,overlay]){c.width=Math.round(width*dpr);c.height=Math.round(height*dpr);}
  schedule();
}).observe(el("viewport"));
refill();
updateView();
