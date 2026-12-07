import { CameraTracker } from '../../input/camera';
import type { HandMeasurement } from '../../input/landmarks';
import type { ControlConfig } from '../../xynova/controller';
import { fingers } from '../hands/rig';
import recording from '../recordings/teleop-demo.json';
import type { Angles, HandStateSource } from './types';

export class PresetSource implements HandStateSource {
  readonly kind: HandStateSource['kind'] = 'preset';
  private listeners = new Set<(j: Angles, t: number) => void>();
  constructor(readonly cfg: ControlConfig) {}
  subscribe(cb: (j: Angles, t: number) => void) {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }
  emit(j: Angles, t: number) {
    for (const listener of this.listeners) listener(j, t);
  }
  blend(a: string, b: string, amount: number, t: number) {
    const joints: Angles = {};
    for (const [name, start] of Object.entries(this.cfg.presets[a]))
      joints[name] = start + (this.cfg.presets[b][name] - start) * amount;
    this.emit(joints, t);
  }
}
export class ReplaySource extends PresetSource {
  override readonly kind = 'replay';
  tick(t: number) {
    const phase = (t % recording.durationMs) / recording.intervalMs;
    const i = Math.floor(phase),
      a = recording.frames[i],
      b = recording.frames[(i + 1) % recording.frames.length];
    const joints: Angles = {};
    recording.channels.forEach((name, k) => {
      joints[name] = a[k] + (b[k] - a[k]) * (phase - i);
    });
    this.emit(joints, t);
  }
}
export class WebcamSource extends PresetSource {
  override readonly kind = 'webcam';
  private tracker = new CameraTracker();
  private stopped = false;
  async start(onReady: () => void) {
    // Permission may be granted after the presenter has already changed shots.
    // Release a late-arriving stream as soon as the video receives its metadata.
    this.tracker.video.addEventListener(
      'loadedmetadata',
      () => {
        if (this.stopped) this.tracker.stop();
      },
      { once: true },
    );
    await this.tracker.start().catch((err) => {
      this.tracker.stop();
      throw err;
    });
    if (this.stopped) {
      this.tracker.stop();
      return;
    }
    this.tracker.onFrame = () => {
      const m = this.tracker.measurement;
      if (this.tracker.present && m) {
        onReady();
        this.emit(this.map(m), performance.now());
      }
    };
  }
  map(m: HandMeasurement) {
    const { pose } = m;
    const joints: Angles = { ...this.cfg.presets.neutral };
    fingers.forEach((finger, i) => {
      for (const key of Object.keys(joints))
        if (key.startsWith(finger)) joints[key] = this.cfg.presets.curl[key] * pose.curl[i];
      if (i > 0) joints[finger + '4'] = pose.abd[i];
    });
    joints.TH4 = pose.thumbOpp * this.cfg.presets.curl.TH4;
    joints.TH3 = pose.flex[0] * 0.5;
    joints.LF5 = pose.curl[4] * 0.14;
    joints.WR1 = Math.max(-0.18, Math.min(0.18, m.F.x * 0.22));
    joints.WR2 = Math.max(-0.18, Math.min(0.18, m.F.z * 0.22));
    return joints;
  }
  stop() {
    this.stopped = true;
    this.tracker.onFrame = undefined;
    this.tracker.stop();
  }
}
