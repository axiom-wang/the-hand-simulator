import * as THREE from 'three';
import { h, svgEl } from './dom';

export interface CalloutSpec {
  anchor: () => THREE.Vector3 | null;
  text: string;
  sub?: string;
  /** label offset from anchor, px */
  dx: number;
  dy: number;
  live?: boolean;
}

interface Item {
  spec: CalloutSpec;
  el: HTMLElement;
  line: SVGPolylineElement;
  dot: SVGCircleElement;
  opacity: number;
}

const _v = new THREE.Vector3();

/** Technical-drawing style annotations anchored to 3D points. */
export class Callouts {
  readonly el: HTMLElement;
  private svg: SVGSVGElement;
  private items: Item[] = [];
  visible = true;

  constructor(private camera: THREE.Camera) {
    this.svg = svgEl('svg');
    this.el = h('div.callouts');
    this.el.append(this.svg);
  }

  set(specs: CalloutSpec[]) {
    this.clear();
    for (const spec of specs) {
      const el = h(`div.callout${spec.dx < 0 ? '.right' : ''}${spec.live ? '.live' : ''}`);
      this.setText(el, spec.text, spec.sub);
      const line = svgEl('polyline');
      const dot = svgEl('circle', { r: 2.6 });
      this.svg.append(line, dot);
      this.el.append(el);
      this.items.push({ spec, el, line, dot, opacity: 0 });
    }
  }

  private setText(el: HTMLElement, text: string, sub?: string) {
    el.textContent = text;
    if (sub) el.append(h('small', sub));
  }

  update(i: number, text: string, sub?: string, hot = false) {
    const it = this.items[i];
    if (!it) return;
    if (it.spec.text !== text || it.spec.sub !== sub) {
      it.spec.text = text;
      it.spec.sub = sub;
      this.setText(it.el, text, sub);
    }
    it.el.classList.toggle('hot', hot);
  }

  clear() {
    this.items = [];
    this.svg.replaceChildren();
    this.el.querySelectorAll('.callout').forEach((n) => n.remove());
  }

  frame() {
    const w = window.innerWidth;
    const hgt = window.innerHeight;
    for (const it of this.items) {
      const p = it.spec.anchor();
      let target = 0;
      let x = 0, y = 0;
      if (p && this.visible) {
        _v.copy(p).project(this.camera);
        if (_v.z < 1) {
          x = (_v.x * 0.5 + 0.5) * w;
          y = (-_v.y * 0.5 + 0.5) * hgt;
          target = 1;
        }
      }
      it.opacity += (target - it.opacity) * 0.15;
      const lx = x + it.spec.dx;
      const ly = y + it.spec.dy;
      const ex = lx + (it.spec.dx < 0 ? 6 : -6);
      const bendX = x + it.spec.dx * 0.35;
      it.line.setAttribute('points', `${x},${y} ${bendX},${ly} ${ex},${ly}`);
      it.line.style.opacity = String(0.55 * it.opacity);
      it.dot.setAttribute('cx', String(x));
      it.dot.setAttribute('cy', String(y));
      it.dot.style.opacity = String(it.opacity);
      it.el.style.left = `${lx}px`;
      it.el.style.top = `${ly}px`;
      it.el.style.opacity = String(it.opacity);
    }
  }
}
