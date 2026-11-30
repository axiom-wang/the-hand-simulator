import * as THREE from 'three';
import { clamp, clamp01 } from '../core/math';

/**
 * Mouse / keyboard / touch fallback driver.
 *  pointer        → hand position in a camera-facing plane
 *  wheel          → fine grip
 *  LMB / Space    → close (hold)       RMB / Z → open (hold)
 *  1–5            → curl a single finger (thumb..pinky)
 *  X              → pinch with thumb and index (hold)
 *  W / S          → push hand away / toward you
 *  Q / E          → roll wrist,  A / D → yaw
 */
export class MouseDriver {
  ndc = new THREE.Vector2(0, 0);
  grip = 0;
  pinch = 0;
  depth = 0;
  roll = 0;
  yaw = 0;
  pitch = 0;
  fingers = new Float32Array(5);
  fingerHold: Float32Array | null = null;
  private keys = new Set<string>();
  private closing = false;
  private opening = false;
  active = false;
  lastMove = 0;
  /** touch: externally driven grip (slider) */
  touchGrip: number | null = null;

  constructor(private el: HTMLElement) {
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointerup', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.closing = this.opening = false;
    });
  }

  private onMove = (e: PointerEvent) => {
    const r = this.el.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.lastMove = performance.now();
  };
  private onDown = (e: PointerEvent) => {
    if (!this.active) return;
    this.onMove(e);
    if (e.pointerType === 'touch') return;
    if (e.button === 0) this.closing = true;
    if (e.button === 2) this.opening = true;
  };
  private onUp = (e: PointerEvent) => {
    if (e.button === 0) this.closing = false;
    if (e.button === 2) this.opening = false;
  };
  private onWheel = (e: WheelEvent) => {
    if (!this.active) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : 1;
    // scrolling "down" closes the hand; shift = fine control
    this.grip = clamp01(this.grip + e.deltaY * unit * (e.shiftKey ? 0.00012 : 0.0005));
  };
  private onKey = (e: KeyboardEvent) => {
    if (!this.active) return;
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    this.keys.add(e.code);
    if (e.code === 'Space') e.preventDefault();
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  update(dt: number) {
    if (!this.active) return;
    const k = this.keys;
    const closing = this.closing || k.has('Space');
    const opening = this.opening || k.has('KeyZ');
    if (closing) this.grip = clamp01(this.grip + dt * 0.85);
    if (opening) this.grip = clamp01(this.grip - dt * 1.6);
    if (this.touchGrip !== null) this.grip = this.touchGrip;
    const pinchTarget = k.has('KeyX') ? 1 : 0;
    const pinchRate = pinchTarget > this.pinch ? 2.5 : 4;
    this.pinch += clamp(pinchTarget - this.pinch, -pinchRate * dt, pinchRate * dt);
    if (this.fingerHold !== null) {
      this.fingers.set(this.fingerHold);
    } else {
      const digit = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'];
      for (let i = 0; i < 5; i++) {
        const target = k.has(digit[i]) ? 1 : 0;
        const rate = target > this.fingers[i] ? 9 : 5;
        this.fingers[i] += clamp(target - this.fingers[i], -rate * dt, rate * dt);
      }
    }
    if (k.has('KeyW')) this.depth = clamp(this.depth - dt * 0.6, -1, 1);
    if (k.has('KeyS')) this.depth = clamp(this.depth + dt * 0.6, -1, 1);
    if (k.has('KeyQ')) this.roll = clamp(this.roll + dt * 1.6, -1.2, 1.2);
    if (k.has('KeyE')) this.roll = clamp(this.roll - dt * 1.6, -1.2, 1.2);
    if (k.has('KeyA')) this.yaw = clamp(this.yaw + dt * 1.4, -1, 1);
    if (k.has('KeyD')) this.yaw = clamp(this.yaw - dt * 1.4, -1, 1);
    if (k.has('ArrowUp')) this.pitch = clamp(this.pitch + dt * 1.4, -1, 1);
    if (k.has('ArrowDown')) this.pitch = clamp(this.pitch - dt * 1.4, -1, 1);
  }

  reset() {
    this.grip = 0;
    this.pinch = 0;
    this.depth = 0;
    this.roll = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.fingers.fill(0);
  }
}
