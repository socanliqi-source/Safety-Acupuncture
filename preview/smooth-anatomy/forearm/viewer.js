"use strict";

const data = window.forearmData;
const byId = id => document.getElementById(id);
const canvas = byId("model");
const context = canvas.getContext("2d");
const meshCanvas = byId("mesh");
const gl = meshCanvas.getContext("webgl", { alpha: true, antialias: true });
const sortedPoints = [...data.points].sort((a, b) => a.distance - b.distance || a.code.localeCompare(b.code));
const pointIndex = new Map(data.points.map(point => [point.code, point]));
const cameras = { front: 0, back: Math.PI, side: Math.PI / 2 };
const sideName = { left: "左前腕", right: "右前腕" };
const viewName = { front: "掌側", back: "背側", side: "橈側" };
const boneLabels = ["橈骨", "尺骨"];
const muscleLabels = ["長掌筋", "橈側手根屈筋", "総指伸筋", "小指伸筋"];
const colors = {
  surface: [[185, 133, 116]],
  bone: [[231, 222, 197], [195, 211, 223]],
  soft: [[235, 135, 177], [244, 174, 122], [117, 182, 224], [159, 161, 240]],
};

let side = "left";
let layer = "surface";
let showArtery = false;
let selected = pointIndex.get("PC6");
let camera = "front";
let yaw = 0;
let pitch = 0;
let zoom = 1;
let width = 1;
let height = 1;
let queued = false;
let renderer = null;
let hitPoints = [];
let drag = null;
const buttons = new Map();

function arm() {
  return data.arms[side];
}

function label(point) {
  return point.code + " " + point.name;
}

function updatePressed(selector, key, value) {
  for (const button of document.querySelectorAll(selector)) {
    button.setAttribute("aria-pressed", String(button.dataset[key] === value));
  }
}

function updateCamera() {
  byId("view-caption").textContent = sideName[side] + "・" + (viewName[camera] || "回転表示");
  updatePressed("[data-view]", "view", camera);
  byId("zoom-in").disabled = zoom >= 2.5;
  byId("zoom-out").disabled = zoom <= 0.7;
  schedule();
}

function schedule() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    draw();
  });
}

function setCamera(next) {
  camera = next;
  yaw = cameras[next];
  pitch = 0;
  updateCamera();
}

function setZoom(factor) {
  zoom = Math.min(2.5, Math.max(0.7, zoom * factor));
  updateCamera();
}

function meshView() {
  if (layer === "soft") return arm().meshes.filter(mesh => mesh.layer !== "surface");
  return arm().meshes.filter(mesh => mesh.layer === layer);
}

const center = [0, 0, 0.5];

function cameraBasis() {
  const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return { right: [c, -s, 0], up: [-s * sp, -c * sp, cp], depth: [s * cp, c * cp, sp] };
}

function projection({ right, up, depth }, scale) {
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return point => {
    const offset = [point[0], point[1], point[2] - center[2]];
    return [width / 2 + dot(offset, right) * scale,
      height / 2 - dot(offset, up) * scale, dot(offset, depth)];
  };
}

function initRenderer() {
  try {
    if (!gl) return;
    const groups = {};
    for (const [name, arm] of Object.entries(data.arms)) {
      for (const layer of Object.keys(colors)) {
        groups[name + ":" + layer] = arm.meshes.filter(mesh => mesh.layer === layer).map(mesh => ({
          meshes: [mesh],
          color: colors[layer][layer === "surface" ? 0 : mesh.part].map(value => value / 255),
          smooth: layer !== "bone",
        }));
      }
    }
    renderer = createMeshRenderer(gl, groups);
  } catch {
    renderer = null;
  } finally {
    meshCanvas.style.visibility = renderer ? "visible" : "hidden";
  }
}

function polygon(vertices) {
  context.beginPath();
  context.moveTo(vertices[0][0], vertices[0][1]);
  for (const p of vertices.slice(1)) context.lineTo(p[0], p[1]);
  context.closePath();
}

function drawMeshes(project) {
  const triangles = [];
  for (const mesh of meshView()) {
    const projected = mesh.vertices.map(project);
    const rgb = colors[mesh.layer][mesh.layer === "surface" ? 0 : mesh.part];
    for (const [i, j, k] of mesh.faces) {
      const a = projected[i], b = projected[j], c = projected[k];
      if (Math.max(a[0],b[0],c[0]) < 0 || Math.min(a[0],b[0],c[0]) > width ||
          Math.max(a[1],b[1],c[1]) < 0 || Math.min(a[1],b[1],c[1]) > height) continue;
      const ux = b[0] - a[0], uy = b[1] - a[1];
      const vx = c[0] - a[0], vy = c[1] - a[1];
      const area = ux * vy - uy * vx;
      if (Math.abs(area) < 0.04) continue;
      const lighting = 0.61 + 0.39 * Math.min(1, Math.abs(area) / (Math.hypot(ux,uy) * Math.hypot(vx,vy)));
      triangles.push({ a,b,c, depth: (a[2]+b[2]+c[2])/3, rgb, lighting });
    }
  }
  triangles.sort((a,b) => a.depth - b.depth);
  for (const t of triangles) {
    polygon([t.a,t.b,t.c]);
    context.fillStyle = "rgb(" + t.rgb.map(c => Math.round(c * t.lighting)).join(",") + ")";
    context.fill();
  }
}

function drawSection(project) {
  const level = selected.distance / 12;
  const corners = [[-0.24,-0.22,level],[0.24,-0.22,level],[0.24,0.22,level],[-0.24,0.22,level]];
  polygon(corners.map(project));
  context.fillStyle = "rgba(255,211,91,0.13)";
  context.strokeStyle = "#ffd35b";
  context.lineWidth = 1.5;
  context.setLineDash([7,4]);
  context.fill();
  context.stroke();
  context.setLineDash([]);
}

function drawArtery(project) {
  if (!showArtery) return;
  for (const line of arm().artery) {
    if (line.length < 2) continue;
    const pts = line.map(project);
    context.beginPath();
    context.moveTo(pts[0][0],pts[0][1]);
    for (const p of pts.slice(1)) context.lineTo(p[0],p[1]);
    context.lineWidth = 5;
    context.strokeStyle = "#40182b";
    context.stroke();
    context.lineWidth = 2.5;
    context.strokeStyle = "#ff96be";
    context.stroke();
  }
}

function drawMarkers(project) {
  hitPoints = [];
  const visible = data.points.filter(point => arm().points[point.code]);
  visible.sort((a,b) => Number(a.code === selected.code) - Number(b.code === selected.code));
  for (const point of visible) {
    const [x,y] = project(arm().points[point.code].local);
    const active = point.code === selected.code;
    const peer = point.distance === selected.distance;
    if (x < 0 || x > width || y < 0 || y > height) continue;
    const radius = active ? 9 : peer ? 7.5 : 5;
    context.beginPath();
    context.arc(x,y,radius,0,Math.PI*2);
    context.fillStyle = point.face === "背側" ? "#7addff" : "#ff7680";
    context.fill();
    context.lineWidth = peer ? 2.5 : 1.4;
    context.strokeStyle = peer ? "#fff0af" : "#0a0c10";
    context.stroke();
    hitPoints.push({ point,x,y });
    if (!active) continue;
    context.font = "bold 16px system-ui";
    const name = label(point);
    const textWidth = context.measureText(name).width;
    const lx = Math.max(8,Math.min(x+13,width-textWidth-12));
    const ly = Math.min(height-10,Math.max(45,y));
    context.fillStyle = "#0a0c10";
    context.fillRect(lx-4,ly-16,textWidth+8,22);
    context.fillStyle = "#fff0af";
    context.fillText(name,lx,ly);
  }
}

function draw() {
  if (!context) return;
  const basis = cameraBasis();
  const scale = Math.min(height / 1.33, width / 0.65) * zoom;
  const project = projection(basis, scale);
  context.clearRect(0,0,width,height);
  if (renderer) {
    const layers = layer === "soft" ? ["bone", "soft"] : [layer];
    renderer(layers.map(name => side + ":" + name), center, basis, 2 * scale / width, 2 * scale / height);
  } else {
    drawMeshes(project);
  }
  drawSection(project);
  drawArtery(project);
  drawMarkers(project);
}

function makePointButton(point, compact) {
  const b = document.createElement("button");
  b.type = "button";
  b.dataset.point = point.code;
  b.textContent = label(point);
  const available = Boolean(arm().points[point.code]);
  const desc = point.face + "、手関節から" + point.distance + "寸、" + (available ? "未検証の候補あり" : "座標未算出");
  b.setAttribute("aria-label", label(point) + "（" + point.reading + "）、" + desc);
  b.setAttribute("aria-pressed", String(selected.code === point.code));
  if (!compact) {
    const small = document.createElement("span");
    small.textContent = point.face + "・" + point.distance + "寸" + (available ? "" : "・座標未算出");
    b.append(small);
  }
  b.addEventListener("click", () => selectPoint(point));
  return b;
}

function updateDetails() {
  const point = selected;
  const coordinate = arm().points[point.code];
  byId("selected-name").textContent = label(point) + "（" + point.reading + "）";
  const level = point.distance === 0 ? "手関節の基準断面" : "手関節から" + point.distance + "寸の断面";
  byId("selected-level").textContent = sideName[side] + "・" + level + "・" + point.face;
  byId("selected-state").textContent = coordinate ? "体表座標あり・解剖学的妥当性は未検証" : "座標未算出。共通の断面を表示しています。";
  byId("xyz").textContent = coordinate ? coordinate.xyz.map((n,i) => "XYZ"[i] + " " + n.toFixed(6)).join("、") + "（m、Blender座標）" : "";
  byId("basis").textContent = coordinate ? coordinate.note + " 教材" + coordinate.page + "頁。" : "";
  byId("evidence").hidden = !coordinate;
  if (!coordinate) byId("evidence").open = false;
  const peers = sortedPoints.filter(other => other.distance === point.distance && other.code !== point.code);
  const ul = byId("peers");
  const children = peers.map(peer => {
    const li = document.createElement("li");
    li.append(makePointButton(peer,true));
    return li;
  });
  if (!children.length) {
    const li = document.createElement("li");
    li.textContent = "該当なし";
    children.push(li);
  }
  const focusId = ul.contains(document.activeElement) ? document.activeElement.dataset.point : null;
  ul.replaceChildren(...children);
  if (focusId) (ul.querySelector('[data-point="'+focusId+'"]') || buttons.get(focusId))?.focus();
  for (const [code, button] of buttons) button.setAttribute("aria-pressed", String(code === point.code));
  const message = label(point) + "、" + level + "、" + (coordinate ? "座標候補あり" : "座標未算出");
  byId("announce").textContent = message;
  schedule();
}

function selectPoint(point) {
  selected = point;
  updateDetails();
}

function selectSide(next) {
  side = next;
  updatePressed("[data-arm]", "arm", side);
  updateCamera();
  updateDetails();
}

function selectLayer(next) {
  layer = next;
  updatePressed("[data-layer]", "layer", layer);
  const layerLabel = layer === "soft" ? "骨格と筋・腱。骨格は" + boneLabels.join("、") + "。筋・腱は" + muscleLabels.join("、") :
    layer === "bone" ? "骨格。" + boneLabels.join("、") : "体表";
  byId("announce").textContent = layerLabel + "を表示";
  schedule();
}

for (const point of sortedPoints) {
  const button = makePointButton(point,false);
  buttons.set(point.code,button);
  byId("choices").append(button);
}
byId("coverage").textContent = "前腕21穴と手関節・肘の参照5穴。各側の座標候補は"+Object.keys(arm().points).length+"穴。";
for (const button of document.querySelectorAll("[data-arm]")) button.onclick = () => selectSide(button.dataset.arm);
for (const button of document.querySelectorAll("[data-layer]")) button.onclick = () => selectLayer(button.dataset.layer);
for (const button of document.querySelectorAll("[data-view]")) button.onclick = () => setCamera(button.dataset.view);
byId("zoom-in").onclick = () => setZoom(1.23);
byId("zoom-out").onclick = () => setZoom(1/1.23);
byId("reset").onclick = () => { zoom=1; setCamera("front"); };
byId("compare").onclick = () => { selectPoint(pointIndex.get("PC6")); zoom=1; setCamera("side"); };
byId("artery").onclick = () => {
  showArtery = !showArtery;
  byId("artery").setAttribute("aria-pressed",String(showArtery));
  schedule();
};

canvas.addEventListener("pointerdown", e => {
  drag = { x:e.clientX,y:e.clientY,distance:0 };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", e => {
  if (!drag) return;
  const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
  drag.x=e.clientX; drag.y=e.clientY; drag.distance+=Math.hypot(dx,dy);
  if (drag.distance < 4) return;
  camera=null;
  yaw+=dx*.01;
  pitch=Math.min(0.85,Math.max(-0.85,pitch+dy*.008));
  updateCamera();
});
canvas.addEventListener("pointerup", e => {
  if (drag && drag.distance < 6) {
    const box=canvas.getBoundingClientRect();
    const h=hitPoints.map(p => ({p,d:Math.hypot(p.x-(e.clientX-box.left),p.y-(e.clientY-box.top))}))
      .sort((a,b) => a.d-b.d)[0];
    if (h && h.d <= 16) selectPoint(h.p.point);
  }
  drag=null;
});
canvas.addEventListener("pointercancel", () => { drag=null; });
canvas.addEventListener("keydown", e => {
  if (["+","=","-"].includes(e.key)) {
    e.preventDefault();
    setZoom(e.key === "-" ? 1/1.23 : 1.23);
  } else if (["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(e.key)) {
    e.preventDefault();
    camera=null;
    if (e.key === "ArrowLeft") yaw-=Math.PI/12;
    if (e.key === "ArrowRight") yaw+=Math.PI/12;
    if (e.key === "ArrowUp") pitch=Math.min(0.85,pitch+0.12);
    if (e.key === "ArrowDown") pitch=Math.max(-0.85,pitch-0.12);
    updateCamera();
  }
});
meshCanvas.addEventListener("webglcontextlost", event => {
  event.preventDefault();
  renderer = null;
  meshCanvas.style.visibility = "hidden";
  schedule();
});
meshCanvas.addEventListener("webglcontextrestored", () => {
  initRenderer();
  schedule();
});
initRenderer();

new ResizeObserver(() => {
  const ratio=Math.min(2,window.devicePixelRatio||1);
  width=canvas.clientWidth; height=canvas.clientHeight;
  canvas.width=Math.round(width*ratio); canvas.height=Math.round(height*ratio);
  context?.setTransform(ratio,0,0,ratio,0,0);
  schedule();
}).observe(canvas);
updateCamera();
updateDetails();
