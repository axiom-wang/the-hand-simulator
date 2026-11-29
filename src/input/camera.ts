import type { HandLandmarker as HL } from '@mediapipe/tasks-vision';
import { measure, MeasurementFilter, type HandMeasurement, type LM } from './landmarks';

export type CameraState = 'idle' | 'requesting' | 'loading' | 'running' | 'denied' | 'error';

/**
 * Webcam + MediaPipe HandLandmarker. Runs detection on every new video frame,
 * produces filtered HandMeasurements and keeps the latest 2D landmarks for the preview.
 */
export class CameraTracker {
  readonly video: HTMLVideoElement;
  state: CameraState = 'idle';
  error = '';
  private landmarker: HL | null = null;
  private stream: MediaStream | null = null;
  private lastVideoTime = -1;
  private lastStamp = 0;
  private raf = 0;
  readonly filter = new MeasurementFilter();
  /** latest filtered measurement, valid when `present` */
  measurement: HandMeasurement | null = null;
  present = false;
  /** time (s) since the hand was last seen */
  lostFor = 99;
  /** latest raw 2D landmarks, mirrored, normalised */
  landmarks2D: { x: number; y: number }[] = [];
  fps = 0;
  private frames = 0;
  private fpsT = 0;
  detectMs = 0;
  onFrame?: () => void;

  constructor() {
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.autoplay = true;
  }

  async start(): Promise<void> {
    if (this.state === 'running') return;
    try {
      this.state = 'requesting';
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 60 } },
      });
    } catch (e) {
      this.state = 'denied';
      this.error = (e as Error)?.name ?? 'denied';
      throw e;
    }
    this.video.srcObject = this.stream;
    await this.video.play().catch(() => undefined);
    this.state = 'loading';
    try {
      const vision = await import('@mediapipe/tasks-vision');
      const base = new URL('./', document.baseURI).href;
      const fileset = await vision.FilesetResolver.forVisionTasks(base + 'mediapipe/wasm');
      const make = (delegate: 'GPU' | 'CPU') =>
        vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: base + 'models/hand_landmarker.task', delegate },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.5,
        });
      try {
        this.landmarker = await make('GPU');
      } catch {
        this.landmarker = await make('CPU');
      }
    } catch (e) {
      this.state = 'error';
      this.error = String((e as Error)?.message ?? e);
      throw e;
    }
    this.state = 'running';
    this.lastStamp = performance.now();
    this.loop();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const lm = this.landmarker;
    const video = this.video;
    if (!lm || video.readyState < 2) return;
    if (video.currentTime === this.lastVideoTime) return;
    const now = performance.now();
    // cap detection at ~30 Hz: enough for control, leaves headroom for rendering
    if (now - this.lastStamp < 30) return;
    this.lastVideoTime = video.currentTime;
    const dt = Math.min(0.1, Math.max(0.001, (now - this.lastStamp) / 1000));
    this.lastStamp = now;
    const t0 = performance.now();
    let res;
    try {
      res = lm.detectForVideo(video, now);
    } catch {
      return;
    }
    this.detectMs = this.detectMs * 0.9 + (performance.now() - t0) * 0.1;
    this.frames++;
    if (now - this.fpsT > 1000) {
      this.fps = (this.frames * 1000) / (now - this.fpsT);
      this.frames = 0;
      this.fpsT = now;
    }
    if (res.landmarks.length && res.worldLandmarks.length) {
      const image = res.landmarks[0] as LM[];
      const world = res.worldLandmarks[0] as LM[];
      const label = res.handedness?.[0]?.[0]?.categoryName ?? 'Right';
      const aspect = (video.videoWidth || 640) / (video.videoHeight || 480);
      if (!this.present && this.lostFor > 0.5) this.filter.reset();
      const raw = measure(world, image, label, aspect);
      this.measurement = this.filter.apply(raw, dt);
      this.landmarks2D = image.map((p) => ({ x: 1 - p.x, y: p.y }));
      this.present = true;
      this.lostFor = 0;
    } else {
      this.lostFor += dt;
      if (this.lostFor > 0.25) this.present = false;
    }
    this.onFrame?.();
  };

  stop() {
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.landmarker?.close();
    this.landmarker = null;
    this.state = 'idle';
    this.present = false;
  }
}
