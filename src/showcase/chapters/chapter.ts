import type { Studio } from '../stage/studio';
import type { View } from '../ui/view';
import type { Session } from '../state';
import * as T from 'three';

export interface Context {
  stage: Studio;
  ui: View;
  session: Session;
  go: (id: number) => void;
}
export interface Chapter {
  enter(last?: boolean): void;
  exit(): void;
  update(dt: number): void;
  next(): boolean;
  prev(): boolean;
  setAutoplay(on: boolean): void;
}
export abstract class Shots implements Chapter {
  step = 0;
  time = 0;
  auto = false;
  protected cleanup: (() => void)[] = [];
  constructor(
    readonly ctx: Context,
    readonly durations: number[],
  ) {}
  get s() {
    return this.ctx.stage;
  }
  get ui() {
    return this.ctx.ui;
  }
  enter(last = false) {
    this.open(last ? this.durations.length - 1 : 0);
  }
  open(step: number) {
    this.clear();
    this.step = step;
    this.time = 0;
    this.s.reset();
    document.body.dataset.step = String(step);
    this.shot();
  }
  abstract shot(): void;
  animate(_dt: number) {}
  afterPose(_dt: number) {}
  clear() {
    for (const fn of this.cleanup.splice(0)) fn();
  }
  exit() {
    this.clear();
    this.s.reset();
    this.auto = false;
  }
  next() {
    if (this.step + 1 >= this.durations.length) return false;
    this.open(this.step + 1);
    return true;
  }
  prev() {
    if (this.step === 0) return false;
    this.open(this.step - 1);
    return true;
  }
  setAutoplay(on: boolean) {
    this.auto = on;
  }
  update(dt: number) {
    this.time += dt;
    this.animate(dt);
    if (this.auto && this.time >= this.durations[this.step])
      this.open((this.step + 1) % this.durations.length);
  }
  // Chapter-owned annotations can be attached to moving links or to the studio.
  own<TObj extends T.Object3D>(obj: TObj, parent: T.Object3D = this.s.props) {
    parent.add(obj);
    this.cleanup.push(() => {
      obj.removeFromParent();
      obj.traverse((n) => {
        if (n instanceof T.Mesh || n instanceof T.Line || n instanceof T.Points) {
          n.geometry.dispose();
          for (const m of Array.isArray(n.material) ? n.material : [n.material]) m.dispose();
        }
      });
    });
    return obj;
  }
  key(_key: string) {
    return false;
  }
}
