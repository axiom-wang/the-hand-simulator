/// <reference lib="webworker" />
// Runs MediaPipe Hand Landmarker off the main thread. Frames arrive as ImageBitmaps.
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

let lm: HandLandmarker | null = null;
const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = async (e: MessageEvent) => {
  const msg = e.data;
  if (msg.type === 'init') {
    try {
      // Module workers can't importScripts(); evaluate the wasm loader in global scope so it
      // defines `ModuleFactory` where MediaPipe expects it.
      const loader = await (await fetch(msg.base + 'mediapipe/wasm/vision_wasm_internal.js')).text();
      (0, eval)(loader);
      const fileset = await FilesetResolver.forVisionTasks(msg.base + 'mediapipe/wasm');
      const make = (delegate: 'GPU' | 'CPU') =>
        HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: msg.base + 'models/hand_landmarker.task', delegate },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.5,
        });
      try {
        lm = await make('GPU');
      } catch {
        lm = await make('CPU');
      }
      ctx.postMessage({ type: 'ready' });
    } catch (err) {
      ctx.postMessage({ type: 'error', error: String((err as Error)?.message ?? err) });
    }
    return;
  }
  if (msg.type === 'frame') {
    const bmp = msg.bitmap as ImageBitmap;
    if (!lm) {
      bmp.close();
      ctx.postMessage({ type: 'result', t: msg.t, ms: 0, landmarks: [], world: [], handedness: [] });
      return;
    }
    const t0 = performance.now();
    let res;
    try {
      res = lm.detectForVideo(bmp, msg.t);
    } catch (err) {
      bmp.close();
      ctx.postMessage({ type: 'result', t: msg.t, ms: 0, landmarks: [], world: [], handedness: [], error: String(err) });
      return;
    }
    bmp.close();
    ctx.postMessage({
      type: 'result',
      t: msg.t,
      ms: performance.now() - t0,
      landmarks: res.landmarks,
      world: res.worldLandmarks,
      handedness: res.handedness.map((h) => h.map((c) => ({ categoryName: c.categoryName, score: c.score }))),
    });
  }
};
