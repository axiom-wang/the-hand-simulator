import * as T from 'three';
import { flex, demo, numberOf } from '../facts';
import { region } from '../hands/rig';
import type { Studio } from '../stage/studio';
import type { Contact, TactileSource, TactileFrame, Triple } from './types';
export class PointerTactileSource implements TactileSource {
  readonly kind = 'pointer';
  private observers = new Set<(frame: TactileFrame) => void>();
  private events = new AbortController();
  private contact?: Contact;
  private pointer: number | null = null;
  private held = 0;
  private releaseForce = 0;
  private tail = 0;
  private start = new T.Vector2();
  constructor(private stage: Studio) {
    const canvas = stage.canvas,
      opts = { signal: this.events.signal };
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (this.pointer !== null) return;
        const hit = stage.hit(e.clientX, e.clientY, stage.flex.surfaces);
        if (!hit?.face) return;
        const link = hit.object.userData.link,
          node = stage.flex.node(link);
        const normal = hit.face.normal
          .clone()
          .transformDirection(hit.object.matrixWorld)
          .transformDirection(node.matrixWorld.clone().invert());
        this.begin(link, node.worldToLocal(hit.point.clone()).toArray(), normal.toArray());
        this.pointer = e.pointerId;
        this.start.set(e.clientX, e.clientY);
        canvas.setPointerCapture(e.pointerId);
      },
      opts,
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== this.pointer || !this.contact || region(this.contact.link) === '指腹') return;
        const drag = new T.Vector3(
          (e.clientX - this.start.x) / innerHeight,
          (this.start.y - e.clientY) / innerHeight,
          0,
        );
        const n = this.stage.flex.node(this.contact.link).getWorldQuaternion(new T.Quaternion());
        drag.applyQuaternion(n.invert()).multiplyScalar(5).clampLength(0, 1);
        drag.projectOnPlane(new T.Vector3(...this.contact.normal));
        this.contact.tangent = drag.toArray();
      },
      opts,
    );
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      canvas.addEventListener(
        name,
        (e) => {
          if (e.pointerId === this.pointer) this.release();
        },
        opts,
      );
  }
  begin(link: string, local: Triple, normal: Triple) {
    this.contact = { link, local, normal, normalForce: numberOf(flex.touch) };
    this.held = 0;
    this.tail = 0;
  }
  release() {
    this.pointer = null;
    this.tail = 0.3;
    this.releaseForce = this.contact?.normalForce ?? 0;
  }
  subscribe(cb: (f: TactileFrame) => void) {
    this.observers.add(cb);
    return () => {
      this.observers.delete(cb);
    };
  }
  tick(dt: number, t: number) {
    const c = this.contact;
    if (c) {
      if (this.tail > 0) {
        this.tail = Math.max(0, this.tail - dt);
        c.normalForce = (this.releaseForce * this.tail) / 0.3;
        if (this.tail === 0) this.contact = undefined;
      } else {
        this.held += dt;
        const step = numberOf(flex.resolution);
        c.normalForce = Math.min(
          numberOf(demo.maxPress),
          numberOf(flex.touch) + Math.floor((this.held * 1.15) / step) * step,
        );
      }
    }
    for (const cb of this.observers) cb({ contacts: this.contact ? [this.contact] : [], tMs: t });
  }
  dispose() {
    this.events.abort();
    this.observers.clear();
    this.pointer = null;
  }
}
