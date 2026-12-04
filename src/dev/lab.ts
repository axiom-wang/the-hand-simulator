import { loadXynovaHands } from '../hands/xynova';
import * as THREE from 'three';
import { Stage } from '../render/stage';
import { getMaterials } from '../render/materials';
import { RobotHand } from '../hands/RobotHand';
import { HAND_SPECS } from '../hands/specs';
import { HAND_ORDER, createHumanPose } from '../hands/types';

const stage = new Stage(document.getElementById('c') as HTMLCanvasElement);
const mats = getMaterials();
const params = new URLSearchParams(location.search);
const only = params.get('hand');
const view = params.get('view') ?? 'front';
const hands: RobotHand[] = [];
await loadXynovaHands();
const ids = only ? HAND_ORDER.filter(id => id === only) : HAND_ORDER;
ids.forEach((id, i) => {
  const h = new RobotHand(HAND_SPECS[id], mats);
  h.setChirality(params.get('left') ? -1 : 1);
  const x = (i - (ids.length - 1) / 2) * 0.17;
  h.root.position.set(x, 0.09, 0);
  if (HAND_SPECS[id].form === 'claw') h.root.rotation.set(-Math.PI / 2, 0, 0), h.root.position.y = 0.16;
  stage.scene.add(h.root);
  hands.push(h);
});
const yaw = view === 'side' ? Math.PI / 2 : view === 'back' ? Math.PI : view === 'q' ? 0.6 : 0;
stage.setShot({ target: new THREE.Vector3(0, 0.13, 0), distance: only ? 0.5 : 1.05, yaw, pitch: 0.25, fov: 30 }, true);
stage.focusShadow(new THREE.Vector3(0, 0, 0), 0.5);
const pose = createHumanPose();
let t = 0;
let last = performance.now();
const fixed = params.get('c');
function loop(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  t += dt;
  const c = fixed !== null ? parseFloat(fixed) : 0.5 - 0.5 * Math.cos(t * 1.2);
  for (let f = 0; f < 5; f++) {
    pose.curl[f] = c;
    pose.flex[f * 3] = c * 1.3; pose.flex[f * 3 + 1] = c * 1.5; pose.flex[f * 3 + 2] = c * 1.0;
  }
  pose.thumbOpp = params.get('opp') ? parseFloat(params.get('opp')!) : c;
  pose.grip = c;
  pose.pinchDist = 0.1 - c * 0.08;
  for (const h of hands) {
    h.retarget(pose);
    h.stepActuators(dt);
    for (let j = 0; j < h.joints.length; j++) h.setJoint(j, h.qTarget[j]);
    for (const fn of h.onVisualUpdate) fn(dt, h);
  }
  stage.update(dt);
  stage.render(dt);
  (document.getElementById('info') as HTMLElement).textContent = `c=${c.toFixed(2)} ${stage.quality}`;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
(window as any).__stage = stage;
