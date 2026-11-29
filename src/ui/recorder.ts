/**
 * Records the 3D canvas (plus the player's camera as a picture-in-picture and a
 * small title block) into a shareable clip using MediaRecorder.
 */
export class Recorder {
  recording = false;
  ext = 'webm';
  private comp = document.createElement('canvas');
  private ctx = this.comp.getContext('2d')!;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private caption = '';
  private t0 = 0;

  constructor(private source: HTMLCanvasElement, private video: HTMLVideoElement) {}

  start(audio: MediaStream | null, caption: string): boolean {
    if (this.recording || typeof MediaRecorder === 'undefined' || !this.comp.captureStream) return false;
    const w = this.source.width;
    const h = this.source.height;
    const scale = Math.min(1, 1280 / Math.max(w, h));
    this.comp.width = Math.round((w * scale) / 2) * 2;
    this.comp.height = Math.round((h * scale) / 2) * 2;
    this.caption = caption;
    const stream = this.comp.captureStream(30);
    audio?.getAudioTracks().forEach((t) => stream.addTrack(t));
    const types = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    const type = types.find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return false;
    this.ext = type.startsWith('video/mp4') ? 'mp4' : 'webm';
    try {
      this.rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 });
    } catch {
      return false;
    }
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(250);
    this.recording = true;
    this.t0 = performance.now();
    return true;
  }

  stop(): Promise<string | null> {
    const rec = this.rec;
    if (!rec || !this.recording) return Promise.resolve(null);
    this.recording = false;
    return new Promise((resolve) => {
      rec.onstop = () => {
        const blob = new Blob(this.chunks, { type: rec.mimeType });
        this.rec = null;
        resolve(URL.createObjectURL(blob));
      };
      rec.stop();
    });
  }

  /** composite one frame; call right after the WebGL frame was rendered */
  frame() {
    if (!this.recording) return;
    const g = this.ctx;
    const W = this.comp.width;
    const H = this.comp.height;
    g.drawImage(this.source, 0, 0, W, H);
    const pad = Math.round(W * 0.025);
    // camera picture-in-picture
    if (this.video.readyState >= 2 && this.video.srcObject) {
      const pw = Math.round(W * 0.2);
      const ph = Math.round((pw * 3) / 4);
      const x = W - pw - pad;
      const y = H - ph - pad;
      g.save();
      g.beginPath();
      g.rect(x, y, pw, ph);
      g.clip();
      g.filter = 'grayscale(1)';
      g.translate(x + pw, y);
      g.scale(-1, 1);
      const vr = this.video.videoWidth / this.video.videoHeight;
      const dw = Math.max(pw, ph * vr);
      g.drawImage(this.video, (pw - dw) / 2, 0, dw, dw / vr);
      g.restore();
      g.strokeStyle = '#141414';
      g.lineWidth = 2;
      g.strokeRect(x, y, pw, ph);
      g.fillStyle = '#141414';
      g.fillRect(x, y - 22, 54, 22);
      g.fillStyle = '#F3F1EC';
      g.font = '500 12px "IBM Plex Mono", monospace';
      g.fillText('你 YOU', x + 7, y - 7);
    }
    // title block
    g.fillStyle = '#141414';
    g.font = `600 ${Math.round(W * 0.022)}px "IBM Plex Sans", "PingFang SC", sans-serif`;
    g.fillText('给你一只机械手', pad, H - pad - Math.round(W * 0.018));
    g.font = `500 ${Math.round(W * 0.011)}px "IBM Plex Mono", monospace`;
    g.fillStyle = '#4f4c47';
    g.fillText(`THE HAND SIMULATOR  ·  ${this.caption}`, pad, H - pad);
    // rec dot
    const blink = Math.floor((performance.now() - this.t0) / 500) % 2 === 0;
    if (blink) {
      g.fillStyle = '#FF4F1A';
      g.beginPath();
      g.arc(W - pad - 6, pad + 6, 6, 0, Math.PI * 2);
      g.fill();
    }
  }
}
