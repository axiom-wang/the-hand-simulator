type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | EventListener | undefined | null>;

/** Tiny hyperscript helper: h('div.class#id', {attrs}, ...children) */
export function h<K extends keyof HTMLElementTagNameMap>(sel: K | string, attrs?: Attrs | Child, ...children: Child[]): HTMLElement {
  const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(sel as string);
  const tag = (m?.[1] ?? 'div') as K;
  const el = document.createElement(tag);
  const rest = m?.[2] ?? '';
  for (const part of rest.match(/[.#][\w-]+/g) ?? []) {
    if (part[0] === '.') el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  if (attrs && typeof attrs === 'object' && !(attrs instanceof Node)) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'html') el.innerHTML = String(v);
      else if (k === 'style') el.setAttribute('style', String(v));
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  } else if (attrs !== undefined) children.unshift(attrs as Child);
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export const icon = {
  pause: '<svg viewBox="0 0 14 14"><path d="M4 2v10M10 2v10"/></svg>',
  rec: '<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="4.2"/></svg>',
  sound: '<svg viewBox="0 0 14 14"><path d="M2 5h2.5L8 2v10L4.5 9H2z"/><path d="M10.2 4.6a3.4 3.4 0 0 1 0 4.8"/></svg>',
  mute: '<svg viewBox="0 0 14 14"><path d="M2 5h2.5L8 2v10L4.5 9H2z"/><path d="M10 5l3 4M13 5l-3 4"/></svg>',
  share: '<svg viewBox="0 0 14 14"><path d="M7 9V1.5M4 4.2 7 1.3l3 2.9"/><path d="M2.5 7v5h9V7"/></svg>',
  center: '<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="2"/><path d="M7 0v3M7 11v3M0 7h3M11 7h3"/></svg>',
};

/** Show a screen element with a fade (adds .in on next frame). */
export function mount(parent: HTMLElement, el: HTMLElement) {
  parent.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  return el;
}

export function unmount(el: HTMLElement | null, delay = 450) {
  if (!el) return;
  el.classList.remove('in');
  el.querySelectorAll<HTMLElement>('.hit').forEach((n) => n.classList.remove('hit'));
  setTimeout(() => el.remove(), delay);
}
