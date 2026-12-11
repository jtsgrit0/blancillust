import * as THREE from "three";
import { RGBELoader } from "./assets/vendor/RGBELoader.js";

const container = document.getElementById("room-viewer");
const preview = window.previewRoom;
const photos = {
  dress: { file: "./assets/BLANCILLUST-Dress-Room.webp", aspect: 1672 / 941 },
  studio: { file: "./assets/BLANCILLUST-Painters-Studio.webp", aspect: 1536 / 1024 }
};
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function mount() {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);
  const photoScene = new THREE.Scene();
  const photoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  photoCamera.position.z = 5;
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  photoScene.add(plane);
  const cafeScene = new THREE.Scene();
  const cafeCamera = new THREE.PerspectiveCamera(72, 1, 0.1, 60);
  const canvasPointer = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();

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
    cafeScene.add(sprite);
    return sprite;
  }
  const tags = [
    cafeTag("\uC637\uAC78\uC774 \uBCF4\uAE30", "#00ff83", -2.1, -.29, "wardrobeBackdrop"),
    cafeTag("\uCEA0\uBC84\uC2A4 \uBCF4\uAE30", "#ff3d9a", -1.38, .05, "canvasBackdrop")
  ];
  let mode = preview.current(), drag = null, width = 1, height = 1;
  let px = 0, py = 0, zoom = 1, yaw = 2.03, pitch = -.08;
  let cafeLoading = false, cafeFailed = false, cafeTexture = null, frame = 0;
  const renderNext = () => { if (!frame) frame = requestAnimationFrame(draw); };

  function draw() {
    frame = 0;
    if (mode === "cafe") {
      if (!cafeTexture) return;
      cafeCamera.rotation.set(pitch, yaw, 0, "YXZ");
      renderer.render(cafeScene, cafeCamera);
    } else {
      const photo = photos[mode];
      if (!photo.texture?.image) return;
      const view = width / height;
      const overscan = reducedMotion.matches ? 1 : 1.035;
      const sx = Math.max(1, photo.aspect / view) * zoom * overscan;
      const sy = Math.max(1, view / photo.aspect) * zoom * overscan;
      plane.scale.set(sx, sy, 1);
      const mobileBias = width < 560 ? -.44 : 0;
      plane.position.set(THREE.MathUtils.clamp(mobileBias + px, -1, 1) * (sx - 1), THREE.MathUtils.clamp(py, -1, 1) * (sy - 1), 0);
      if (material.map !== photo.texture) {
        material.map = photo.texture;
        material.needsUpdate = true;
      }
      renderer.render(photoScene, photoCamera);
    }
    container.dataset.ready = "true";
    preview.showAlert("");
  }

  function select(id) {
    mode = id;
    px = py = 0;
    zoom = 1;
    drag = null;
    if (id === "cafe" && !cafeLoading && !cafeFailed && !cafeTexture) {
      cafeLoading = true;
      new RGBELoader().load("./assets/comfy_cafe_4k.hdr", (texture) => {
        cafeLoading = false;
        texture.mapping = THREE.EquirectangularReflectionMapping;
        cafeScene.background = cafeTexture = texture;
        if (mode === "cafe") renderNext();
      }, undefined, () => {
        cafeLoading = false;
        cafeFailed = true;
        if (mode === "cafe") preview.showAlert("\uCE74\uD398 \uC774\uBBF8\uC9C0\uB97C \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC5B4\uC694.");
      });
    }
    if (id === "cafe" && cafeFailed) preview.showAlert("\uCE74\uD398 \uC774\uBBF8\uC9C0\uB97C \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC5B4\uC694.");
    renderNext();
  }

  function resize() {
    width = Math.max(1, container.clientWidth);
    height = Math.max(1, container.clientHeight);
    cafeCamera.aspect = width / height;
    cafeCamera.fov = width < 560 ? 84 : 72;
    cafeCamera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    renderNext();
  }

  const loader = new THREE.TextureLoader();
  for (const [name, photo] of Object.entries(photos)) loader.load(photo.file, (texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    photo.texture = texture;
    if (mode === name) renderNext();
  }, undefined, () => console.warn("Photo texture failed:", photo.file));

  document.addEventListener("preview-room-change", (event) => select(event.detail));
  window.addEventListener("resize", resize);
  container.addEventListener("pointerdown", (e) => {
    if (drag || !e.isPrimary || e.button !== 0) return;
    container.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, total: 0, id: e.pointerId };
  });
  container.addEventListener("pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.total += Math.abs(dx) + Math.abs(dy);
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (mode === "cafe") {
      yaw -= dx * .004;
      pitch = THREE.MathUtils.clamp(pitch - dy * .003, -1.52, 1.52);
    } else {
      px = THREE.MathUtils.clamp(px + dx / width * 2.8, -1, 1);
      py = THREE.MathUtils.clamp(py - dy / height * 2.8, -1, 1);
    }
    renderNext();
  });
  container.addEventListener("pointerup", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    if (mode === "cafe" && cafeTexture && drag.total < 5) {
      const rect = container.getBoundingClientRect();
      canvasPointer.set((e.clientX - rect.left) / width * 2 - 1, 1 - (e.clientY - rect.top) / height * 2);
      raycaster.setFromCamera(canvasPointer, cafeCamera);
      const hit = raycaster.intersectObjects(tags)[0];
      if (hit) preview.openModal(hit.object.userData.modal);
    }
    drag = null;
  });
  container.addEventListener("pointercancel", () => { drag = null; });
  container.addEventListener("lostpointercapture", () => { drag = null; });
  container.addEventListener("wheel", (e) => {
    if (mode === "cafe") {
      cafeCamera.fov = THREE.MathUtils.clamp(cafeCamera.fov + e.deltaY * .025, 48, 88);
      cafeCamera.updateProjectionMatrix();
    } else {
      zoom = THREE.MathUtils.clamp(zoom - e.deltaY * .001, 1, 1.45);
    }
    renderNext();
  }, { passive: true });
  resize();
  select(mode);
}

try {
  mount();
} catch (error) {
  console.warn("WebGL preview is unavailable.", error);
  const fallback = () => {
    if (preview.current() === "cafe") preview.showAlert("WebGL\uC744 \uC9C0\uC6D0\uD558\uB294 \uBE0C\uB77C\uC6B0\uC800\uC5D0\uC11C 360\uB3C4 \uCE74\uD398\uB97C \uBCFC \uC218 \uC788\uC5B4\uC694.");
  };
  document.addEventListener("preview-room-change", fallback);
  fallback();
}
