// Tripo models (assets/models/*.glb, made with tools/tripo_generate.py + tools/blender/prep_prop.py)
// swapped in over the procedural stand-ins that cafe.js builds. The café runs complete without them:
// each swap only hides the procedural meshes once its model has loaded. Moving parts that the
// simulation animates or reads (the grinder burr, the syrup pump heads, the QA ring light, the
// machine's screen) stay procedural; the stations keep their poses, so the arm's targets are unchanged.

import * as THREE from 'three';
import { loadModel, fit, dress } from './assets.js';

const NAMES = ['espresso', 'grinder', 'steamer', 'icetower', 'syrup', 'beanjar', 'bistro', 'pendant', 'plant', 'croissants'];

/**
 * Put `m` in `parent` sized by `size`, its base at local y = `y`, centred on (x, z); or, given `front`,
 * with its front face (+z) there: a station's cup point must sit over its drip tray, under the spout.
 */
function place(parent, m, size, { x = 0, y = 0, z = 0, yaw = 0, front } = {}) {
  m.rotation.y = yaw;
  fit(m, size);
  m.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(m);
  m.position.set(x - (b.min.x + b.max.x) / 2, y - b.min.y, front != null ? front - b.max.z : z - (b.min.z + b.max.z) / 2);
  parent.add(m);
  return m;
}

const hide = (list) => list.forEach((o) => { o.visible = false; });
/**
 * Station models are closed shells (no real recess), so a machine's front stops just behind the
 * cup (cup points are 0.25-0.26 out, cup radius 0.043), and the procedural working parts that stick
 * out past it stay: group head and spouts, hot-water arm, steam wand, ice chute and tap, drip trays.
 */
const FRONT = 0.21;
const working = (c) => c.position.z >= 0.19;

export async function loadCafeModels(game) {
  const got = Object.fromEntries((await Promise.all(NAMES.map(loadModel))).map((m, i) => [NAMES[i], m]));
  const cafe = game.cafe, S = cafe.stations, D = cafe.decor, env = game.scene.environmentIntensity ?? 1;
  const used = [];
  const use = (name) => { const m = got[name]; if (m) { used.push(name); dress(m, env); } return m; };
  const copy = (m) => { const c = m.clone(); c.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); return c; };

  // stations: a station group's local +z faces the arm, its origin on the counter top
  if (use('espresso')) {
    const g = S.espresso.group;
    hide(g.children.filter((c) => c !== D.grinder && !working(c)));
    place(g, got.espresso, { h: 0.46 }, { front: FRONT });
  }
  if (use('grinder')) {
    hide(D.grinder.children);
    place(D.grinder, got.grinder, { h: 0.5 }, { yaw: -Math.PI / 2 });
  }
  if (use('steamer')) {
    hide(S.milk.group.children.filter((c) => !working(c)));
    place(S.milk.group, got.steamer, { h: 0.5 }, { front: FRONT });
  }
  if (use('icetower')) {
    hide(S.ice.group.children.filter((c) => !working(c)));
    place(S.ice.group, got.icetower, { h: 0.55 }, { front: FRONT });
  }
  if (use('syrup')) {
    for (const [id, sy] of Object.entries(D.syrups)) {
      hide(sy.parts);
      S[id].head.visible = false;
      const m = place(sy.group, copy(got.syrup), { h: 0.36 });
      // tint the bottle's glass toward the syrup colour; the label and pump keep theirs
      m.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.color.lerp(new THREE.Color(sy.colour), 0.45); } });
    }
  }

  // decor
  if (use('beanjar')) for (const j of D.jars) { hide(j.parts); place(j.group || game.scene, copy(got.beanjar), { h: 0.24 }, { x: j.at.x, y: j.at.y - 0.02, z: j.at.z }); }
  const tableTops = [];
  if (use('bistro')) {
    for (const [i, t] of D.tables.entries()) {
      hide(t.parts);
      const m = place(game.scene, copy(got.bistro), { h: 0.88 }, { x: t.at.x, z: t.at.z, yaw: 0.4 + i * 1.3 });
      // the real table-top height, for whatever sits on it
      m.updateMatrixWorld(true);
      const hit = new THREE.Raycaster(new THREE.Vector3(t.at.x, 2, t.at.z), new THREE.Vector3(0, -1, 0)).intersectObject(m, true)[0];
      tableTops[i] = hit ? hit.point.y : 0.755;
    }
  }
  if (use('pendant')) for (const s of D.shades) { hide(s.parts); place(game.scene, copy(got.pendant), { h: 0.3 }, { x: s.at.x, y: s.at.y - 0.22, z: s.at.z }); }
  if (use('plant')) for (const [i, p] of D.plants.entries()) { hide(p.parts); place(game.scene, copy(got.plant), { h: 1.1 + (i % 2) * 0.2 }, { x: p.at.x, z: p.at.z, yaw: i * 1.7 }); }
  if (use('croissants') && D.tables[0]) {
    const t = D.tables[0].at;
    place(game.scene, got.croissants, { w: 0.24 }, { x: t.x + 0.06, y: tableTops[0] ?? 0.755, z: t.z - 0.04, yaw: 0.6 });
  }
  console.info('[cafe] models', used.join(', '));
  return used;
}
