import * as T from 'three';
import { config } from '../config';
import { flex, numberOf, demo } from '../facts';
import { fingers, type HandRig } from '../hands/rig';
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
export function rod(a: T.Vector3, b: T.Vector3, r: number, color: number | string) {
  const d = b.clone().sub(a);
  const mesh = new T.Mesh(
    new T.CylinderGeometry(r, r, d.length(), 16),
    new T.MeshStandardMaterial({ color, metalness: 0.6, roughness: 0.38 }),
  );
  mesh.position.copy(a).lerp(b, 0.5);
  mesh.quaternion.setFromUnitVectors(v(0, 1), d.normalize());
  return mesh;
}
export function lines(points: T.Vector3[], color: number | string = 0xffffff, opacity = 0.55) {
  return new T.LineSegments(
    new T.BufferGeometry().setFromPoints(points),
    new T.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
  );
}
export function sensor(hand: HandRig, tof: boolean) {
  const group = new T.Group();
  const near = tof ? 0.002 : numberOf(flex.depth) / 100,
    far = tof ? 0.083 : 0.122;
  const field = (
    tof ? [numberOf(flex.tofField), numberOf(flex.tofField)] : flex.field.value.split('×').map(parseFloat)
  ).map((x) => Math.tan((x * Math.PI) / 360));
  const corner = (z: number, x: number, y: number) => v(x * z * field[0], y * z * field[1], z);
  const signs = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const edges: T.Vector3[] = [],
    faces: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = signs[i],
      [a, b] = signs[(i + 1) % 4];
    const n = corner(near, x, y),
      f = corner(far, x, y),
      nn = corner(near, a, b),
      ff = corner(far, a, b);
    edges.push(n, f, f, ff, n, nn);
    for (const p of [n, f, ff, n, ff, nn]) faces.push(...p.toArray());
  }
  const geom = new T.BufferGeometry();
  geom.setAttribute('position', new T.Float32BufferAttribute(faces, 3));
  group.add(
    lines(edges),
    new T.Mesh(
      geom,
      new T.MeshBasicMaterial({
        color: 0xc3c7c9,
        side: T.DoubleSide,
        transparent: true,
        opacity: 0.075,
        depthWrite: false,
      }),
    ),
  );
  const zones = numberOf(flex.zones);
  const cells: T.Mesh[] = [];
  const target = new T.Mesh(
    new T.SphereGeometry(0.009, 20, 12),
    new T.MeshStandardMaterial({ color: 0xb5b6b6, roughness: 0.4, metalness: 0.56 }),
  );
  if (tof) {
    for (let y = 0; y < zones; y++)
      for (let x = 0; x < zones; x++) {
        const cell = new T.Mesh(
          new T.PlaneGeometry(((2 * far * field[0]) / zones) * 0.92, ((2 * far * field[1]) / zones) * 0.92),
          new T.MeshBasicMaterial({
            color: 0xcdd0d1,
            side: T.DoubleSide,
            transparent: true,
            opacity: 0.1,
            depthWrite: false,
          }),
        );
        cell.position.copy(corner(far, ((x + 0.5) * 2) / zones - 1, ((y + 0.5) * 2) / zones - 1));
        group.add(cell);
        cells.push(cell);
      }
    group.add(target);
  }
  const link = tof ? 'Proximity_Sensor_Link' : 'Wrist_Camera_Link';
  group.position.copy(hand.localAnchor(link));
  // Wrist looks forward beyond the palm. The proximity array faces out from it.
  group.quaternion.setFromUnitVectors(v(0, 0, 1), tof ? v(1, 0, 0) : v(0.35, 1, 0).normalize());
  return {
    group,
    tick(t: number) {
      const d = (Math.sin(t * 1.2) + 1) / 2;
      target.position.set(Math.sin(t) * 0.028, Math.cos(t * 0.7) * 0.022, 0.023 + d * 0.052);
      for (const cell of cells) {
        const distance = Math.hypot(cell.position.x - target.position.x, cell.position.y - target.position.y);
        (cell.material as T.MeshBasicMaterial).opacity =
          0.035 + (0.6 - 0.38 * d) * Math.exp((-distance * distance) / 0.0007);
      }
    },
  };
}
export function tendons(hand: HandRig) {
  const group = new T.Group();
  const channels = fingers.map((finger, i) => {
    const x = ((i % 2) - 0.5) * 0.016,
      z = (i - 2) * 0.01;
    group.add(rod(v(x, 0.034, z), v(x, 0.11, z), 0.0058, 0x94979b));
    const piston = rod(v(x, 0.104, z), v(x, 0.145, z), 0.0026, 0xc6c9cd);
    group.add(piston);
    const root = hand.localAnchor(finger + (finger === 'LF' ? '5' : '4') + '_Link');
    const curve = new T.CatmullRomCurve3([v(x, 0.135, z), v(x, 0.168, z), v(x * 0.55, 0.19, z * 0.55), root]);
    group.add(
      new T.Mesh(
        new T.TubeGeometry(curve, 30, 0.0009, 6, false),
        new T.MeshStandardMaterial({ color: 0xaaaeb0, metalness: 0.7 }),
      ),
    );
    const pulse = new T.Mesh(
      new T.SphereGeometry(0.0024, 12, 8),
      new T.MeshBasicMaterial({ color: config.accent }),
    );
    group.add(pulse);
    return { finger, piston, curve, pulse };
  });
  return {
    group,
    tick(t: number) {
      for (const { finger, piston, curve, pulse } of channels) {
        const q = hand.control.values[finger + '2'];
        piston.position.y = 0.122 + 0.016 * q;
        pulse.position.copy(curve.getPointAt((t * 0.55) % 1));
        pulse.visible = q > 0.08;
      }
    },
  };
}
export function inertia() {
  const g = new T.Group(),
    elbow = v(-0.1, -0.04),
    wrist = v(0.31, -0.04);
  g.add(rod(v(-0.27, -0.22), elbow, 0.02, 0x74787a), rod(elbow, wrist, 0.015, 0xacafb2));
  for (const point of [elbow, wrist, v(-0.27, -0.22)]) {
    const joint = rod(point.clone().add(v(0, 0, -0.024)), point.clone().add(v(0, 0, 0.024)), 0.031, 0x999a9c);
    g.add(joint);
  }
  const ratio = (numberOf(demo.far) / numberOf(demo.near)) ** 2;
  for (const [x, height] of [
    [elbow.x + 0.41 / 4, 0.23 / ratio],
    [wrist.x, 0.23],
  ]) {
    g.add(rod(v(x, -0.02), v(x, -0.02 + height), 0.011, 0xd5d6d7));
    g.add(rod(v(x, -0.045, 0.024), v(x, -0.022, 0.024), 0.019, 0xa9abac));
  }
  return g;
}
