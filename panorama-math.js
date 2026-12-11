export const TAU = 2 * Math.PI;
export const DEG = Math.PI / 180;
export const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
export const wrap = (n, size) => ((n % size) + size) % size;

export function basis(yaw, pitch) {
  const a = wrap(yaw, TAU);
  const cy = Math.cos(a), sy = Math.sin(a);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  return [cy * cp, sp, sy * cp, -sy, cy, -sp * cy, cp, -sp * sy];
}

export function sphericalUv(x, y, z) {
  return [wrap(Math.atan2(z, x) / TAU + 0.5, 1),
    0.5 - Math.atan2(y, Math.hypot(x, z)) / Math.PI];
}

export function samplePanorama(frame, sw, sh, pixels, w, h, yaw, pitch, fov) {
  const [fx, fy, fz, rx, rz, ux, uy, uz] = basis(yaw, pitch);
  const ts = Math.tan(fov / 2);
  const step = 2 * ts / h;
  let dest = 0;
  for (let row = 0; row < h; row++) {
    const v = ts - (row + 0.5) * step;
    const bx = fx + v * ux, by = fy + v * uy, bz = fz + v * uz;
    for (let col = 0; col < w; col++) {
      const u = (col + 0.5 - w / 2) * step;
      const x = bx + u * rx, z = bz + u * rz;
      const su = (Math.atan2(z, x) / TAU + 0.5) * sw - 0.5;
      const sv = clamp((0.5 - Math.atan2(by, Math.sqrt(x * x + z * z)) / Math.PI) * sh - 0.5, 0, sh - 1);
      const x0 = Math.floor(su), y0 = Math.floor(sv);
      const sx = (x0 + sw) % sw, sx1 = (sx + 1) % sw;
      const sy1 = Math.min(y0 + 1, sh - 1);
      const a = (y0 * sw + sx) * 4, b = (y0 * sw + sx1) * 4;
      const c = (sy1 * sw + sx) * 4, d = (sy1 * sw + sx1) * 4;
      const tx = su - x0, ty = sv - y0;
      for (let ch = 0; ch < 3; ch++) {
        const upper = pixels[a + ch] + (pixels[b + ch] - pixels[a + ch]) * tx;
        const lower = pixels[c + ch] + (pixels[d + ch] - pixels[c + ch]) * tx;
        frame[dest++] = upper + (lower - upper) * ty;
      }
      frame[dest++] = 255;
    }
  }
}
