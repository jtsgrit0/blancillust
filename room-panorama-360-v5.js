import * as THREE from "three";
import { TAU, DEG, clamp, wrap, basis, sphericalUv, samplePanorama } from "./panorama-math.js";

const container = document.getElementById("room-viewer");
const preview = window.previewRoom;
const bearing = document.getElementById("pano-bearing");
const rooms = {
  dress: { file: "./assets/BLANCILLUST-Dress-360.webp", yaw: 11 * DEG },
  studio: { file: "./assets/BLANCILLUST-Studio-360.webp", yaw: 16 * DEG }
};
const studioLink = document.getElementById("studio-profile");
const storeLink = document.getElementById("dress-store");
const objectTargets = {
  studio: { link: studioLink, points: [[1067,255],[1077,251],[1084,260],[1088,314],[1093,340],[1127,343],[1137,334],[1147,336],[1152,487],[1168,557],[1192,657],[1180,661],[1144,551],[1133,518],[1091,522],[1091,587],[1075,587],[1069,522],[1025,515],[1008,585],[995,654],[981,660],[988,603],[1004,528],[996,507],[1004,441],[1008,363],[1012,342],[1023,338],[1024,352],[1053,349],[1054,316],[1065,313]] },
  dress: { link: storeLink, points: [[1007,422],[1031,428],[1045,436],[1058,426],[1076,423],[1073,446],[1064,469],[1080,484],[1103,512],[1117,551],[1135,584],[1158,620],[1177,643],[1209,669],[1210,682],[1186,690],[1144,704],[1090,711],[1036,719],[987,717],[945,710],[898,702],[865,693],[840,682],[825,668],[839,649],[849,632],[890,619],[914,613],[938,573],[951,545],[973,519],[982,498],[1014,470],[1009,448]] }
};

function objectLinkAt(clientX, clientY) {
  const target = objectTargets[mode];
  if (!target?.link?.hasAttribute("href") || container.dataset.ready !== "true") return null;
  const rect = container.getBoundingClientRect();
  const x = clientX - rect.left, y = clientY - rect.top;
  if (x < 0 || x >= w || y < 0 || y >= h) return null;
  const [fx, fy, fz, rx, rz, ux, uy, uz] = basis(yaw, pitch);
  const scale = 2 * Math.tan(fov * DEG / 2) / h;
  const a = (x - w / 2) * scale, b = (h / 2 - y) * scale;
  const [u, v] = sphericalUv(fx + a * rx + b * ux, fy + b * uy, fz + a * rz + b * uz);
  const px = u * 1774, py = v * 887;
  let inside = false;
  const points = target.points;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i], [bx, by] = points[j];
    if ((ay > py) !== (by > py) && px < ax + (bx - ax) * (py - ay) / (by - ay)) inside = !inside;
  }
  return inside ? target.link : null;
}

const canvas = document.createElement("canvas");
canvas.setAttribute("aria-hidden", "true");
canvas.hidden = true;
container.appendChild(canvas);
const ctx = canvas.getContext("2d", { alpha: false });
let mode = preview.current(), yaw = 0, pitch = 0, fov = 64, w = 1, h = 1;
let frame = 0, drag = null, frameImage = null, lastView = "";
let gpu = null, pano = null, camera = null;
let strokeStarted = null;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const xmlns = "http://www.w3.org/2000/svg";
const outline = document.createElementNS(xmlns, "svg");
outline.setAttribute("class", "magic-outline");
outline.setAttribute("aria-hidden", "true");
outline.setAttribute("focusable", "false");
function svgNode(tag, attributes = {}, parent = outline) {
  const node = document.createElementNS(xmlns, tag);
  Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
  parent.appendChild(node);
  return node;
}
const strokes = ["aura", "ribbon", "core"].map(name => svgNode("path", { class: "magic-" + name }));
const starShape = "M0 -10 2.5 -3.4 9.5 -3.1 4 1.6 5.8 8.4 0 4.5 -5.8 8.4 -4 1.6 -9.5 -3.1 -2.5 -3.4Z";
const glintShape = "M0 -6 Q1 -1 6 0 Q1 1 0 6 Q-1 1 -6 0 Q-1 -1 0 -6Z";
const drawTime = 2950;
const dustTime = 1750;
const easeTrace = x => x - .075 * Math.sin(2 * Math.PI * x);
const dust = svgNode("g", { class: "magic-dust" });
const glints = Array.from({ length: 112 }, (_, i) => {
  const kind = i % 3;
  const color = kind === 0 ? " gold" : kind === 1 ? " rose" : "";
  return {
    node: kind === 2 ? svgNode("circle", { r: 2.3, class: "magic-sparkle" }, dust)
      : svgNode("path", { d: glintShape, class: "magic-sparkle" + color }, dust),
    born: Math.floor(i / 4) * drawTime / 27,
    angle: i * 2.399963,
    speed: 32 + (i * 17) % 63,
    size: .62 + (i * 13 % 46) / 37
  };
});
const wand = svgNode("g", { class: "magic-wand" });
svgNode("circle", { r: 13, fill: "#ff92ce", opacity: ".28" }, wand);
svgNode("path", { d: "M0 5V31", stroke: "#69364e", "stroke-width": "4.8", "stroke-linecap": "round" }, wand);
svgNode("path", { d: "M0 5V31", stroke: "#ffbbd9", "stroke-width": "2.6", "stroke-linecap": "round" }, wand);
svgNode("path", { d: "M0 8V14", stroke: "#fff1b6", "stroke-width": "3.5", "stroke-linecap": "round" }, wand);
svgNode("path", { d: starShape, fill: "#fff1b6", stroke: "#fff9ed", "stroke-width": "1.2", "stroke-linejoin": "round" }, wand);
svgNode("path", { d: glintShape, fill: "#fffefc", transform: "scale(.48)" }, wand);
reducedMotion.addEventListener("change", () => renderNext());
const traceData = Object.fromEntries(Object.entries(objectTargets).map(([id, target]) => {
  const source = id === "studio" ? [...target.points].reverse() : target.points;
  const start = source.findIndex(([x, y]) => id === "studio" ? x === 1004 && y === 441 : x === 1007 && y === 422);
  const points = [...source.slice(start), ...source.slice(0, start)];
  const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const trim = (a, b) => {
    const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
    return lerp(a, b, Math.min(.43, 12 / Math.max(1, length)));
  };
  const rounded = points.map((p, i) => ({
    p,
    before: trim(p, points[(i + points.length - 1) % points.length]),
    after: trim(p, points[(i + 1) % points.length])
  }));
  const samples = [];
  rounded.forEach(({ before, p, after }, i) => {
    for (let j = 0; j < 7; j++) {
      const t = j / 7;
      samples.push(lerp(lerp(before, p, t), lerp(p, after, t), t));
    }
    const next = rounded[(i + 1) % points.length].before;
    const steps = Math.max(1, Math.ceil(Math.hypot(after[0] - next[0], after[1] - next[1]) / 2));
    for (let j = 0; j < steps; j++) samples.push(lerp(after, next, j / steps));
  });
  samples.push(samples[0]);
  const length = [0];
  for (let i = 1; i < samples.length; i++) {
    length.push(length[i - 1] + Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][1] - samples[i - 1][1]));
  }
  const steps = Math.ceil(length[length.length - 1] / 1.7);
  let at = 1;
  const vectors = Array.from({ length: steps + 1 }, (_, i) => {
    const distance = length[length.length - 1] * i / steps;
    while (at < length.length - 1 && length[at] < distance) at++;
    const f = clamp((distance - length[at - 1]) / Math.max(.0001, length[at] - length[at - 1]), 0, 1);
    const [x, y] = lerp(samples[at - 1], samples[at], f);
    const az = (x / 1774 - .5) * TAU;
    const el = (.5 - y / 887) * Math.PI;
    return [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)];
  });
  return [id, vectors];
}));

function drawOutline(now) {
  strokeStarted ??= now;
  const still = reducedMotion.matches;
  const age = Math.max(0, now - strokeStarted);
  const elapsed = still ? 1 : Math.min(1, age / drawTime);
  const t = easeTrace(elapsed);
  const vectors = traceData[mode];
  const limit = vectors.length - 1;
  const current = limit * t;
  const end = Math.floor(current);
  const [fx, fy, fz, rx, rz, ux, uy, uz] = basis(yaw, pitch);
  const mag = h / (2 * Math.tan(fov * DEG / 2));
  function project([x, y, z]) {
    const depth = x * fx + y * fy + z * fz;
    if (depth < .06) return null;
    return [w / 2 + (x * rx + z * rz) * mag / depth,
      h / 2 - (x * ux + y * uy + z * uz) * mag / depth];
  }
  const position = p => p[0].toFixed(1) + " " + p[1].toFixed(1);
  let d = "", prev = false;
  for (let i = 0; i <= end; i++) {
    const p = project(vectors[i]);
    if (p) d += (prev ? "L" : "M") + position(p);
    prev = !!p;
  }
  const headStart = project(vectors[end]);
  const headEnd = project(vectors[Math.min(end + 1, limit)]);
  const sub = current - end;
  const head = headStart && headEnd
    ? headStart.map((value, i) => value + (headEnd[i] - value) * sub)
    : headStart;
  if (head && sub > 0) d += "L" + position(head);
  strokes.forEach(path => path.setAttribute("d", d));
  const finish = still ? 0 : clamp(1 - (age - drawTime) / 420, 0, 1);
  const showWand = finish > 0 && head && Math.abs(head[0] - w / 2) < w / 2 + 35 &&
    Math.abs(head[1] - h / 2) < h / 2 + 35;
  wand.setAttribute("opacity", showWand ? finish.toFixed(3) : "0");
  if (showWand) {
    wand.setAttribute("transform", "translate(" + position(head) + ") rotate(" +
      (-33 + 12 * Math.sin(t * TAU)).toFixed(1) + ")");
  }
  const pageScale = w < 600 ? .78 : 1;
  glints.forEach(({ node, born, angle, speed, size }) => {
    const life = (age - born) / dustTime;
    if (still || life < 0 || life >= 1) { node.setAttribute("opacity", "0"); return; }
    const p = project(vectors[Math.round(limit * easeTrace(born / drawTime))]);
    if (!p) { node.setAttribute("opacity", "0"); return; }
    const radius = (13 + speed * Math.pow(life, .68)) * pageScale;
    const [x, y] = [p[0] + radius * Math.cos(angle), p[1] + radius * Math.sin(angle) - 22 * life];
    const shimmer = .78 + .22 * Math.sin(angle + life * 9);
    const strength = Math.min(1, life * 26) * (1 - Math.pow(life, 2.2)) * shimmer;
    node.setAttribute("opacity", strength.toFixed(3));
    node.setAttribute("transform", "translate(" + position([x, y]) + ") rotate(" +
      (angle * 23 + life * 70).toFixed(1) + ") scale(" + (size * (1 - .36 * life)).toFixed(2) + ")");
  });
  outline.removeAttribute("hidden");
  if (!still && age < drawTime + dustTime) renderNext();
}
const initialYaw = () => (rooms[mode]?.yaw ?? 0) + (rooms[mode] && w < h ? 14 * DEG : 0);
const defaultFov = () => w < h ? 80 : 76;
const renderNext = () => { if (!frame) frame = requestAnimationFrame(render); };
const setPitch = value => { pitch = clamp(value, -89.9 * DEG, 89.9 * DEG); };
const setYaw = value => { yaw = wrap(value + Math.PI, TAU) - Math.PI; };

function setupGpu() {
  try {
    gpu = new THREE.WebGLRenderer({ antialias: true });
    gpu.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    gpu.outputColorSpace = THREE.SRGBColorSpace;
    gpu.domElement.setAttribute("aria-hidden", "true");
    gpu.domElement.hidden = true;
    container.appendChild(gpu.domElement);
    gpu.domElement.addEventListener("webglcontextlost", event => {
      event.preventDefault();
      if (gpu) gpu.domElement.hidden = true;
      gpu = null;
      renderNext();
    });
    pano = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(64, 1, .1, 60);
  } catch (error) {
    console.warn("Using the spherical Canvas renderer.", error);
    if (gpu) gpu.domElement.hidden = true;
    gpu = null;
  }
}

function loadRoom(id) {
  const room = rooms[id];
  if (!room || room.image || room.loading || room.failed) return;
  room.loading = true;
  const image = new Image();
  image.onload = () => {
    room.loading = false;
    room.image = image;
    if (mode === id) renderNext();
  };
  image.onerror = () => {
    room.loading = false; room.failed = true;
    if (mode === id) preview.showAlert("360\uB3C4 \uC774\uBBF8\uC9C0\uB97C \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC5B4\uC694.");
  };
  image.src = room.file;
}

function drawSoftware(room) {
  if (!room.pixels) {
    const buffer = document.createElement("canvas");
    buffer.width = room.image.naturalWidth;
    buffer.height = room.image.naturalHeight;
    const s = buffer.getContext("2d", { willReadFrequently: true });
    s.drawImage(room.image, 0, 0);
    const pixels = s.getImageData(0, 0, buffer.width, buffer.height);
    room.pixels = pixels;
  }
  const cap = drag ? 520 : 880;
  const scale = Math.min(1, cap / w, cap / h, Math.sqrt(365000 / (w * h)));
  const width = Math.max(1, Math.floor(w * scale)), height = Math.max(1, Math.floor(h * scale));
  if (!frameImage || frameImage.width !== width || frameImage.height !== height) {
    canvas.width = width; canvas.height = height;
    frameImage = ctx.createImageData(width, height);
  }
  const p = room.pixels;
  samplePanorama(frameImage.data, p.width, p.height, p.data, width, height, yaw, pitch, fov * DEG);
  ctx.putImageData(frameImage, 0, 0);
  canvas.hidden = false;
}

function render(now) {
  frame = 0;
  bearing.textContent = Math.round(wrap((yaw - initialYaw()) / DEG, 360)) % 360 + "\u00b0 / " + Math.round(pitch / DEG) + "\u00b0";
  const room = rooms[mode];
  if (!room?.image) return;
  const view = [mode, w, h, yaw, pitch, fov, !!drag, !!gpu].join(":");
  if (view !== lastView && gpu) {
    try {
      if (!room.texture) {
        room.texture = new THREE.Texture(room.image);
        room.texture.colorSpace = THREE.SRGBColorSpace;
        room.texture.mapping = THREE.EquirectangularReflectionMapping;
        room.texture.wrapS = THREE.RepeatWrapping;
        room.texture.needsUpdate = true;
      }
      pano.background = room.texture;
      camera.aspect = w / h;
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.rotation.set(pitch, -Math.PI / 2 - yaw, 0, "YXZ");
      gpu.render(pano, camera);
      gpu.domElement.hidden = false;
    } catch (error) {
      gpu.domElement.hidden = true;
      gpu = null;
      console.warn("Using the spherical Canvas renderer.", error);
    }
  }
  if (view !== lastView && !gpu) drawSoftware(room);
  lastView = view;
  drawOutline(now);
  container.dataset.ready = "true";
  container.dataset.renderer = gpu ? "three-pano" : "canvas-pano";
  preview.showAlert("");
}

function home() {
  setYaw(initialYaw());
  setPitch(-4 * DEG);
  fov = defaultFov();
  renderNext();
}

function select(id) {
  mode = id;
  lastView = "";
  strokeStarted = null;
  outline.setAttribute("hidden", "");
  delete container.dataset.overObject;
  container.style.cursor = "";
  drag = null;
  canvas.hidden = true;
  if (gpu) gpu.domElement.hidden = true;
  container.removeAttribute("data-renderer");
  home();
  if (rooms[id]?.failed) preview.showAlert("360\uB3C4 \uC774\uBBF8\uC9C0\uB97C \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC5B4\uC694.");
  else loadRoom(id);
}

function zoom(amount) {
  fov = clamp(fov + amount, 34, 91);
  renderNext();
}

container.addEventListener("pointerdown", event => {
  if (drag || !event.isPrimary || event.button !== 0) return;
  container.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, dist: 0 };
});
container.addEventListener("pointermove", event => {
  if (drag?.id !== event.pointerId) {
    if (!drag && event.pointerType === "mouse") {
      const hit = !!objectLinkAt(event.clientX, event.clientY);
      container.dataset.overObject = String(hit);
      container.style.cursor = hit ? "pointer" : "";
    }
    return;
  }
  container.style.cursor = "";
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  drag.x = event.clientX; drag.y = event.clientY;
  drag.dist += Math.abs(dx) + Math.abs(dy);
  const step = fov * DEG / h;
  setYaw(yaw - dx * step);
  setPitch(pitch + dy * step);
  renderNext();
});
container.addEventListener("pointerup", event => {
  if (drag?.id !== event.pointerId) return;
  const isTap = drag.dist + Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y) < 5;
  if (isTap) objectLinkAt(event.clientX, event.clientY)?.click();
  drag = null;
  renderNext();
});
for (const name of ["pointercancel", "lostpointercapture"]) container.addEventListener(name, () => {
  if (drag) { drag = null; renderNext(); }
});
container.addEventListener("pointerleave", () => { container.style.cursor = ""; });
container.addEventListener("wheel", event => zoom(event.deltaY * .025), { passive: true });
container.addEventListener("keydown", event => {
  switch (event.key) {
    case "ArrowLeft": setYaw(yaw - 12 * DEG); break;
    case "ArrowRight": setYaw(yaw + 12 * DEG); break;
    case "ArrowUp": setPitch(pitch + 12 * DEG); break;
    case "ArrowDown": setPitch(pitch - 12 * DEG); break;
    case "Home": home(); break;
    default: return;
  }
  event.preventDefault();
  renderNext();
});
document.getElementById("pano-home").addEventListener("click", home);
document.getElementById("pano-in").addEventListener("click", () => zoom(-7));
document.getElementById("pano-out").addEventListener("click", () => zoom(7));
document.addEventListener("preview-room-change", event => select(event.detail));
function resize() {
  lastView = "";
  w = Math.max(1, container.clientWidth);
  h = Math.max(1, container.clientHeight);
  outline.setAttribute("viewBox", "0 0 " + w + " " + h);
  if (gpu) gpu.setSize(w, h, false);
  renderNext();
}
setupGpu();
container.appendChild(outline);
window.addEventListener("resize", resize);
resize();
select(mode);

