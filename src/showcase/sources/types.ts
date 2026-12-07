export type Angles = Record<string, number>;
export interface HandStateSource {
  kind: 'preset' | 'replay' | 'webcam' | 'live';
  subscribe(cb: (joints: Angles, tMs: number) => void): () => void;
}
export type Triple = [number, number, number];
export interface Contact {
  link: string;
  local: Triple;
  normal: Triple;
  normalForce: number;
  tangent?: Triple;
}
export interface TactileFrame {
  contacts: Contact[];
  tMs: number;
}
export interface TactileSource {
  kind: 'pointer' | 'replay' | 'live';
  subscribe(cb: (frame: TactileFrame) => void): () => void;
}
// Future adapter subscribes to joint and tactile topics over a read-only rosbridge
// WebSocket. It must never publish commands. No connection is made in the prototype.
export class RosBridgeSource implements HandStateSource {
  readonly kind = 'live';
  subscribe(_cb: (joints: Angles, tMs: number) => void) {
    return () => {};
  }
  readonly tactile: TactileSource = { kind: 'live', subscribe: () => () => {} };
}
