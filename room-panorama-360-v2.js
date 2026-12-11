import * as THREE from "three";
import { RGBELoader } from "./assets/vendor/RGBELoader.js";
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
  studio: { link: studioLink, points: [[1017,352],[1125,344],[1126,490],[1008,487]] },
  dress: { link: storeLink, points: [[1002,424],[1073,420],[1071,463],[1098,507],[1129,569],[1165,626],[1211,676],[1149,704],[1010,717],[890,705],[825,672],[845,636],[911,620],[950,559],[979,504],[1011,475]] }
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
let frame = 0, drag = null, frameImage = null;
let gpu = null, pano = null, cafe = null, camera = null, cafeWorld = null;
let cafeTexture = null, cafeLoading = false, cafeFailed = false, tags = [];
let pointer = null, ray = null;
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
      gpu.domElement.hidden = true;
      gpu = null;
      if (mode === "cafe") noCafeGpu();
      else renderNext();
    });
    pano = new THREE.Scene();
    cafeWorld = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(64, 1, .1, 60);
    cafe = new THREE.PerspectiveCamera(72, 1, .1, 60);
    pointer = new THREE.Vector2();
    ray = new THREE.Raycaster();
  function cafeTag(text, color, azimuth, elevation, modal) {
    const canvas = document.createElement("canvas");
    canvas.width = 640; canvas.height = 160;
    const ctx = canvas.getContext("2d");
    ctx.beginPath();
    ctx.roundRect(8, 8, 624, 144, 20);
    ctx.fillStyle = "#151014";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.font = "bold 46px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "white";
    ctx.fillText(text, 320, 82);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, toneMapped: false }));
    sprite.scale.set(3.8, .95, 1);
    sprite.position.set(Math.sin(azimuth) * Math.cos(elevation) * 8, Math.sin(elevation) * 8, -Math.cos(azimuth) * Math.cos(elevation) * 8);
    sprite.userData.modal = modal;
    cafeWorld.add(sprite);
    return sprite;
  }
  tags = [
    cafeTag("\uC637\uAC78\uC774 \uBCF4\uAE30", "#00ff83", -2.1, -.29, "wardrobeBackdrop"),
    cafeTag("\uCEA0\uBC84\uC2A4 \uBCF4\uAE30", "#ff3d9a", -1.38, .05, "canvasBackdrop")
  ];
  } catch (error) {
    console.warn("Using the spherical Canvas renderer.", error);
    if (gpu) gpu.domElement.hidden = true;
    gpu = null;
  }
}

function noCafeGpu() {
  preview.showAlert("WebGL\uC744 \uC9C0\uC6D0\uD558\uB294 \uBE0C\uB77C\uC6B0\uC800\uC5D0\uC11C \uAE30\uC874 360\uB3C4 \uCE74\uD398\uB97C \uBCFC \uC218 \uC788\uC5B4\uC694.");
}

function loadCafe() {
  if (!gpu) { noCafeGpu(); return; }
  if (cafeFailed) { preview.showAlert("360\uB3C4 \uCE74\uD398 \uC774\uBBF8\uC9C0\uB97C \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC5B4\uC694."); return; }
  if (cafeTexture || cafeLoading) return;
  cafeLoading = true;
  new RGBELoader().load("./assets/comfy_cafe_4k.hdr", texture => {
    cafeLoading = false;
    texture.mapping = THREE.EquirectangularReflectionMapping;
    cafeWorld.background = cafeTexture = texture;
    renderNext();
  }, undefined, () => {
    cafeLoading = false;
    cafeFailed = true;
    if (mode === "cafe") loadCafe();
  });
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

function render() {
  frame = 0;
  bearing.textContent = Math.round(wrap((yaw - initialYaw()) / DEG, 360)) % 360 + "\u00b0 / " + Math.round(pitch / DEG) + "\u00b0";
  if (mode === "cafe") {
    if (!gpu || !cafeTexture) return;
    cafe.aspect = w / h;
    cafe.fov = fov;
    cafe.updateProjectionMatrix();
    cafe.rotation.set(pitch, yaw, 0, "YXZ");
    gpu.render(cafeWorld, cafe);
    gpu.domElement.hidden = false;
  } else {
    const room = rooms[mode];
    if (!room?.image) return;
    if (gpu) {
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
    if (!gpu) drawSoftware(room);
  }
  container.dataset.ready = "true";
  container.dataset.renderer = gpu ? "three-pano" : "canvas-pano";
  preview.showAlert("");
}

function home() {
  setYaw(mode === "cafe" ? 2.03 : initialYaw());
  setPitch(mode === "cafe" ? -.08 : -4 * DEG);
  fov = mode === "cafe" ? (w < 560 ? 84 : 72) : defaultFov();
  renderNext();
}

function select(id) {
  mode = id;
  container.style.cursor = "";
  drag = null;
  canvas.hidden = true;
  if (gpu) gpu.domElement.hidden = true;
  container.removeAttribute("data-renderer");
  home();
  if (id === "cafe") loadCafe();
  else if (rooms[id]?.failed) preview.showAlert("360\uB3C4 \uC774\uBBF8\uC9C0\uB97C \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC5B4\uC694.");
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
      container.style.cursor = objectLinkAt(event.clientX, event.clientY) ? "pointer" : "";
    }
    return;
  }
  container.style.cursor = "";
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  drag.x = event.clientX; drag.y = event.clientY;
  drag.dist += Math.abs(dx) + Math.abs(dy);
  const step = fov * DEG / h;
  setYaw(yaw - dx * step);
  setPitch(pitch + (mode === "cafe" ? -dy : dy) * step);
  renderNext();
});
container.addEventListener("pointerup", event => {
  if (drag?.id !== event.pointerId) return;
  const isTap = drag.dist + Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y) < 5;
  if (isTap && mode !== "cafe") {
    objectLinkAt(event.clientX, event.clientY)?.click();
  } else if (isTap && cafeTexture && gpu && mode === "cafe") {
    const rect = container.getBoundingClientRect();
    pointer.set(2 * (event.clientX - rect.left) / w - 1, 1 - 2 * (event.clientY - rect.top) / h);
    ray.setFromCamera(pointer, cafe);
    const hit = ray.intersectObjects(tags)[0];
    if (hit) preview.openModal(hit.object.userData.modal);
  }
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
  w = Math.max(1, container.clientWidth);
  h = Math.max(1, container.clientHeight);
  if (gpu) gpu.setSize(w, h, false);
  renderNext();
}
setupGpu();
window.addEventListener("resize", resize);
resize();
select(mode);

