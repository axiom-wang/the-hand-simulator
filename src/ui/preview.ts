import type { CameraTracker } from '../input/camera';

const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

/** Draws the mirrored webcam image (desaturated) with a minimal landmark skeleton. */
export function drawPreview(canvas: HTMLCanvasElement, cam: CameraTracker, opts: { dim?: number } = {}) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(canvas.clientWidth * dpr);
  const hh = Math.round(canvas.clientHeight * dpr);
  if (!w || !hh) return;
  if (canvas.width !== w || canvas.height !== hh) {
    canvas.width = w;
    canvas.height = hh;
  }
  const g = canvas.getContext('2d')!;
  const v = cam.video;
  g.save();
  g.fillStyle = '#1b1b1b';
  g.fillRect(0, 0, w, hh);
  if (v.readyState >= 2) {
    // cover-fit, mirrored
    const vr = v.videoWidth / v.videoHeight;
    const cr = w / hh;
    let dw = w, dh = hh;
    if (vr > cr) dw = hh * vr;
    else dh = w / vr;
    g.filter = 'grayscale(1) contrast(1.05) brightness(0.92)';
    g.translate(w, 0);
    g.scale(-1, 1);
    g.drawImage(v, (w - dw) / 2, (hh - dh) / 2, dw, dh);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.filter = 'none';
    g.fillStyle = `rgba(20,20,20,${opts.dim ?? 0.25})`;
    g.fillRect(0, 0, w, hh);
    if (cam.present && cam.landmarks2D.length === 21) {
      const map = (p: { x: number; y: number }) => {
        // landmarks are in mirrored video space → same cover-fit transform
        return [(w - dw) / 2 + p.x * dw, (hh - dh) / 2 + p.y * dh] as const;
      };
      g.lineWidth = 1.2 * dpr;
      g.strokeStyle = 'rgba(243,241,236,0.85)';
      g.beginPath();
      for (const [a, b] of BONES) {
        const pa = map(cam.landmarks2D[a]);
        const pb = map(cam.landmarks2D[b]);
        g.moveTo(pa[0], pa[1]);
        g.lineTo(pb[0], pb[1]);
      }
      g.stroke();
      for (let i = 0; i < 21; i++) {
        const [x, y] = map(cam.landmarks2D[i]);
        const tip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
        g.fillStyle = tip ? '#FF4F1A' : '#F3F1EC';
        g.beginPath();
        g.arc(x, y, (tip ? 2.6 : 1.7) * dpr, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  g.restore();
}
