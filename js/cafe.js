// The café room and the robot bar's stations, all procedural (canvas textures, primitives).
//
// Layout (metres, y up, customers on +z): the robot arm stands at the origin on a central island
// whose top is at C = 0.9. Every station sits on a circle around the arm, so the arm reaches each
// one with a radial tool (see arm.js). A station's "pose" is where the gripper holds the cup:
// { yaw, r, y } with yaw measured from +z toward +x. The pickup shelf is a fan of three cubbies on
// the front edge, facing the customers, each with a safety light curtain.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { rng } from './util.js';

export const C = 0.9; // counter top height
export const ISLAND = { x0: -1.45, x1: 1.45, z0: -1.05, z1: 1.0 };
export const ROOM = { x0: -5, x1: 5, z0: -2.2, z1: 5.2 };
export const GRIP_H = 0.065; // grip height above the cup's base

const D = Math.PI / 180;
export const polar = (yawDeg, r, y = 0) => new THREE.Vector3(Math.sin(yawDeg * D) * r, y, Math.cos(yawDeg * D) * r);
export const pose = (yawDeg, r, y) => ({ yaw: yawDeg * D, r, y });

// ── stations: where the gripper holds the cup ───────────────────────────────────────────────
export const STATIONS = {
  home: { name: 'Ready', pose: pose(0, 0.42, C + 0.55) },
  cups: { name: 'Cup dispenser', yaw: -140, r: 0.6, pose: pose(-140, 0.6, C + GRIP_H) },
  ice: { name: 'Ice + cold brew', yaw: -100, r: 0.6, pose: pose(-100, 0.6, C + 0.1 + GRIP_H) },
  espresso: { name: 'Espresso', yaw: 180, r: 0.62, pose: pose(180, 0.62, C + 0.035 + GRIP_H) },
  milk: { name: 'Milk steamer', yaw: 142, r: 0.6, pose: pose(142, 0.6, C + 0.05 + GRIP_H) },
  choc: { name: 'Chocolate', yaw: 96, r: 0.6, pose: pose(96, 0.6, C + 0.04 + GRIP_H) },
  caramel: { name: 'Caramel', yaw: 110, r: 0.6, pose: pose(110, 0.6, C + 0.04 + GRIP_H) },
  vanilla: { name: 'Vanilla', yaw: 124, r: 0.6, pose: pose(124, 0.6, C + 0.04 + GRIP_H) },
  qa: { name: 'Vision QA', yaw: 58, r: 0.5, pose: pose(58, 0.5, C + 0.3 + GRIP_H) },
};
export const CUBBIES = [-30, 0, 30].map((yaw, i) => ({
  i, yaw, r: 0.8, pose: pose(yaw, 0.8, C + 0.012 + GRIP_H),
  // where the customer stands to pick up, facing the arm
  stand: polar(yaw, 1.42), face: (yaw + 180) * D,
  order: null, cup: null,
}));

// ── canvas textures ─────────────────────────────────────────────────────────────────────────
export function canvasTex(w, h, draw, { repeat, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.canvas = c; t.ctx = g;
  return t;
}

function woodTex(seed, base = [120, 78, 46]) {
  const r = rng(seed);
  return canvasTex(512, 512, (g, w, h) => {
    const planks = 6;
    for (let p = 0; p < planks; p++) {
      const y0 = (p * h) / planks;
      const k = 0.82 + r() * 0.3;
      g.fillStyle = `rgb(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0})`;
      g.fillRect(0, y0, w, h / planks);
      for (let i = 0; i < 70; i++) {
        const yy = y0 + r() * (h / planks);
        g.strokeStyle = `rgba(40,20,8,${0.05 + r() * 0.1})`;
        g.lineWidth = 0.5 + r() * 1.5;
        g.beginPath(); g.moveTo(0, yy);
        for (let x = 0; x <= w; x += 32) g.lineTo(x, yy + Math.sin(x * 0.02 + i) * 2);
        g.stroke();
      }
      g.fillStyle = 'rgba(0,0,0,.45)';
      g.fillRect(0, y0, w, 2);
      const cut = r() * w;
      g.fillRect(cut, y0, 2, h / planks);
    }
  }, { repeat: [3, 3] });
}

function marbleTex() {
  const r = rng(11);
  return canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#eeebe6'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = `rgba(120,115,110,${0.05 + r() * 0.14})`;
      g.lineWidth = 0.6 + r() * 2.2;
      g.beginPath();
      let x = r() * w, y = r() * h;
      g.moveTo(x, y);
      for (let s = 0; s < 40; s++) { x += 12 + r() * 20; y += (r() - 0.5) * 26; g.lineTo(x, y); }
      g.stroke();
    }
  });
}

function textSign(text, { w = 1024, h = 256, font = '700 150px Segoe UI', color = '#fff', glow = '#ff7a2f', bg = null } = {}) {
  return canvasTex(w, h, (g) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = glow; g.shadowBlur = 30; g.fillStyle = color;
    g.fillText(text, w / 2, h / 2 + 6);
    g.shadowBlur = 10; g.fillText(text, w / 2, h / 2 + 6);
  });
}

function menuBoardTex(drinks) {
  return canvasTex(768, 1024, (g, w, h) => {
    g.fillStyle = '#1d1f1c'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c9a46a'; g.lineWidth = 8; g.strokeRect(18, 18, w - 36, h - 36);
    g.fillStyle = '#f3e7cf'; g.textAlign = 'center';
    g.font = '700 66px Georgia'; g.fillText('MENU', w / 2, 110);
    g.font = 'italic 28px Georgia'; g.fillStyle = '#c9a46a'; g.fillText('made to order by robot hands', w / 2, 156);
    let y = 240;
    for (const d of drinks) {
      g.textAlign = 'left'; g.fillStyle = '#f3e7cf'; g.font = '600 40px Georgia'; g.fillText(d.name, 70, y);
      g.textAlign = 'right'; g.fillStyle = '#c9a46a'; g.fillText('$' + d.price.toFixed(2), w - 70, y);
      g.textAlign = 'left'; g.fillStyle = '#9b9384'; g.font = '24px Segoe UI'; g.fillText(d.desc, 70, y + 34);
      y += 108;
    }
  });
}

// ── builders ────────────────────────────────────────────────────────────────────────────────
const M = (o) => new THREE.MeshStandardMaterial(o);
function box(w, h, d, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
  parent?.add(m);
  return m;
}
function cyl(rt, rb, h, mat, x = 0, y = 0, z = 0, parent, seg = 28) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
  parent?.add(m);
  return m;
}
/** A group on the circle around the arm, its local +z pointing at the arm. */
function stationGroup(scene, yawDeg, R) {
  const g = new THREE.Group();
  g.position.copy(polar(yawDeg, R, C));
  g.rotation.y = yawDeg * D + Math.PI;
  scene.add(g);
  return g;
}

export const MATS = {};

export function buildCafe(stage, drinks, quality) {
  const { scene, renderer } = stage;
  scene.background = new THREE.Color(0x15100c);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  Object.assign(MATS, {
    steel: M({ color: 0xd8dade, metalness: 0.92, roughness: 0.28 }),
    darkSteel: M({ color: 0x3a3d42, metalness: 0.8, roughness: 0.4 }),
    black: M({ color: 0x18191b, metalness: 0.3, roughness: 0.5 }),
    white: M({ color: 0xf2f2f0, roughness: 0.35 }),
    walnut: M({ map: woodTex(3, [92, 58, 34]), roughness: 0.55 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xdfefff, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false }),
    led: M({ color: 0x111111, emissive: 0x39d7ff, emissiveIntensity: 2.2 }),
    warm: M({ color: 0x222222, emissive: 0xffb36b, emissiveIntensity: 3 }),
  });

  // ── lights ──
  scene.add(new THREE.HemisphereLight(0xfff0dc, 0x2e2016, 0.55));
  const sun = new THREE.DirectionalLight(0xffe2bf, 1.5);
  sun.position.set(2.5, 6, 4.5);
  sun.target.position.set(0, C, 0.4);
  sun.castShadow = quality !== 'low';
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -4.5, right: 4.5, top: 4.5, bottom: -4.5, near: 1, far: 16 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  for (const x of [-0.9, 0.9]) {
    const p = new THREE.PointLight(0xffb978, 1.2, 6, 2);
    p.position.set(x, 2.15, 0.1);
    scene.add(p);
  }
  const front = new THREE.PointLight(0xffc89a, 1.6, 7, 2);
  front.position.set(0, 2.4, 2.6);
  scene.add(front);

  // procedural pieces that js/models.js can swap for Tripo models (each list holds what to hide)
  const decor = { jars: [], tables: [], plants: [], shades: [], syrups: {} };

  // ── room ──
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.x1 - ROOM.x0, ROOM.z1 - ROOM.z0), M({ map: woodTex(7), roughness: 0.62 }));
  floor.material.map.repeat.set(5, 4);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, (ROOM.z0 + ROOM.z1) / 2);
  floor.receiveShadow = true;
  scene.add(floor);
  const plaster = M({ color: 0xcdb79a, roughness: 0.9 });
  const H = 3.2;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.x1 - ROOM.x0, H), plaster);
  back.position.set(0, H / 2, ROOM.z0); back.receiveShadow = true;
  const left = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.z1 - ROOM.z0, H), plaster);
  left.rotation.y = Math.PI / 2; left.position.set(ROOM.x0, H / 2, (ROOM.z0 + ROOM.z1) / 2); left.receiveShadow = true;
  const right = left.clone(); right.rotation.y = -Math.PI / 2; right.position.x = ROOM.x1;
  scene.add(back, left, right);
  // dark wainscot + wood slats behind the bar
  box(ROOM.x1 - ROOM.x0, 1.0, 0.03, M({ color: 0x2d2622, roughness: 0.7 }), 0, 0.5, ROOM.z0 + 0.016, scene);
  const slat = M({ map: woodTex(5, [150, 100, 60]), roughness: 0.6 });
  for (let i = 0; i < 26; i++) box(0.07, 2.0, 0.04, slat, -2.6 + i * 0.208, 2.05, ROOM.z0 + 0.03, scene).castShadow = false;
  // shelves with jars of beans
  const jarMat = MATS.glass, beanMat = M({ color: 0x3b2314, roughness: 0.8 });
  for (const [sx, sy] of [[-3.6, 1.55], [-3.6, 2.05], [3.6, 1.55], [3.6, 2.05]]) {
    box(1.1, 0.04, 0.24, MATS.walnut, sx, sy, ROOM.z0 + 0.13, scene);
    for (let j = 0; j < 4; j++) {
      const x = sx - 0.39 + j * 0.26;
      const beans = cyl(0.065, 0.065, 0.16, beanMat, x, sy + 0.08, ROOM.z0 + 0.13, scene, 16); beans.scale.y = 0.6 + (j % 3) * 0.15;
      const jar = cyl(0.075, 0.075, 0.2, jarMat, x, sy + 0.12, ROOM.z0 + 0.13, scene, 16); jar.castShadow = false;
      const lid = cyl(0.078, 0.078, 0.03, MATS.walnut, x, sy + 0.235, ROOM.z0 + 0.13, scene, 16);
      decor.jars.push({ at: new THREE.Vector3(x, sy + 0.02, ROOM.z0 + 0.13), parts: [beans, jar, lid] });
    }
  }
  // neon brand sign (original name)
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), new THREE.MeshBasicMaterial({
    map: textSign('SENSE · BREW', { font: '800 150px Segoe UI', glow: '#ff8a3d', color: '#ffe2c4' }), transparent: true, toneMapped: false,
  }));
  neon.position.set(0, 2.72, ROOM.z0 + 0.06);
  scene.add(neon);
  const sub = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.22), new THREE.MeshBasicMaterial({
    map: textSign('robotic café · sensory AI bar', { h: 128, font: '500 64px Segoe UI', glow: '#39d7ff', color: '#c8f4ff' }), transparent: true, toneMapped: false,
  }));
  sub.position.set(0, 2.33, ROOM.z0 + 0.06);
  scene.add(sub);
  // menu board
  const menu = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.2), M({ map: menuBoardTex(drinks), roughness: 0.8 }));
  menu.position.set(2.35, 1.85, ROOM.z0 + 0.05);
  scene.add(menu);
  box(0.96, 1.26, 0.04, MATS.walnut, 2.35, 1.85, ROOM.z0 + 0.02, scene);

  // ── the island ──
  const W = ISLAND.x1 - ISLAND.x0, Dp = ISLAND.z1 - ISLAND.z0, cz = (ISLAND.z0 + ISLAND.z1) / 2;
  box(W - 0.06, C - 0.04, Dp - 0.06, MATS.walnut, 0, (C - 0.04) / 2, cz, scene);
  const top = box(W, 0.04, Dp, M({ map: marbleTex(), color: 0xb9b4ad, roughness: 0.3, metalness: 0 }), 0, C - 0.02, cz, scene);
  top.castShadow = false;
  box(W - 0.1, 0.012, 0.012, MATS.warm, 0, 0.1, ISLAND.z1 - 0.02, scene).castShadow = false; // toe-kick glow
  // safety envelope marking on the counter (recoloured by sensors.js)
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.025, 96), new THREE.MeshBasicMaterial({ color: 0x3dff9a, transparent: true, opacity: 0.75, toneMapped: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = C + 0.001;
  scene.add(ring);

  // ── stations ──
  const S = {};
  // cup dispenser: a clear tube of nested cups over a little drop platform
  {
    const g = stationGroup(scene, -140, 0.6);
    cyl(0.07, 0.07, 0.012, MATS.darkSteel, 0, 0.006, 0, g);
    const tube = cyl(0.058, 0.058, 0.42, MATS.glass, 0, 0.42, 0, g, 24); tube.castShadow = false;
    cyl(0.064, 0.064, 0.03, MATS.steel, 0, 0.2, 0, g);
    cyl(0.064, 0.064, 0.03, MATS.steel, 0, 0.64, 0, g);
    const cupMat = M({ color: 0xfafafa, roughness: 0.5 });
    for (let i = 0; i < 9; i++) cyl(0.045, 0.031, 0.1, cupMat, 0, 0.27 + i * 0.035, 0, g, 18).castShadow = false;
    box(0.04, 0.66, 0.04, MATS.darkSteel, 0, 0.33, -0.1, g);
    S.cups = { group: g, dropFrom: polar(-140, 0.6, C + 0.18) };
  }
  // ice + cold brew tower
  {
    const g = stationGroup(scene, -100, 0.86);
    box(0.34, 0.62, 0.32, M({ color: 0x2b4152, metalness: 0.4, roughness: 0.35 }), 0, 0.31, 0, g);
    box(0.3, 0.08, 0.06, MATS.black, 0, 0.42, 0.18, g);
    box(0.18, 0.03, 0.01, MATS.led, 0, 0.5, 0.161, g).castShadow = false;
    const chute = box(0.07, 0.05, 0.16, MATS.steel, -0.05, 0.36, 0.2, g);
    chute.rotation.x = 0.3;
    cyl(0.012, 0.012, 0.06, MATS.steel, 0.06, 0.33, 0.26, g);
    box(0.3, 0.012, 0.2, MATS.darkSteel, 0, 0.006, 0.24, g);
    S.ice = { group: g, iceFrom: polar(-100 - 3, 0.6, C + 0.33), tapFrom: polar(-100 + 4, 0.6, C + 0.3) };
  }
  // espresso machine + grinder
  {
    const g = stationGroup(scene, 180, 0.88);
    box(0.62, 0.44, 0.34, MATS.steel, 0, 0.22, 0, g);
    box(0.62, 0.03, 0.36, MATS.black, 0, 0.455, 0, g);
    box(0.5, 0.1, 0.01, MATS.black, 0, 0.36, 0.171, g);
    const scr = box(0.14, 0.06, 0.005, M({ color: 0, emissive: 0xffa040, emissiveIntensity: 1.8 }), 0.14, 0.36, 0.177, g);
    scr.castShadow = false;
    const gauge = cyl(0.04, 0.04, 0.01, MATS.white, -0.15, 0.36, 0.178, g); gauge.rotation.x = Math.PI / 2;
    cyl(0.045, 0.04, 0.06, MATS.darkSteel, 0, 0.29, 0.22, g); // group head
    cyl(0.03, 0.03, 0.03, MATS.black, 0, 0.25, 0.25, g);
    cyl(0.008, 0.004, 0.03, MATS.steel, -0.012, 0.225, 0.255, g, 8);
    cyl(0.008, 0.004, 0.03, MATS.steel, 0.012, 0.225, 0.255, g, 8);
    cyl(0.006, 0.006, 0.12, MATS.steel, 0.16, 0.25, 0.22, g, 8); // hot-water arm
    box(0.36, 0.02, 0.18, MATS.darkSteel, 0, 0.01, 0.26, g);  // drip tray
    for (let i = 0; i < 4; i++) cyl(0.035, 0.03, 0.06, MATS.white, -0.21 + i * 0.14, 0.5, 0, g, 16); // warm cups on top
    // grinder
    const gr = new THREE.Group(); gr.position.set(-0.48, 0, 0.02); g.add(gr);
    decor.grinder = gr;
    box(0.16, 0.34, 0.2, MATS.black, 0, 0.17, 0, gr);
    const hop = cyl(0.09, 0.04, 0.2, MATS.glass, 0, 0.44, 0, gr, 20); hop.castShadow = false;
    cyl(0.07, 0.035, 0.12, M({ color: 0x3b2314, roughness: 0.9 }), 0, 0.4, 0, gr, 20);
    const burr = cyl(0.03, 0.03, 0.02, MATS.steel, 0, 0.35, 0, gr, 12);
    S.espresso = {
      group: g, screen: scr, burr,
      from: polar(180, 0.62, C + 0.235), waterFrom: polar(180 - 14, 0.64, C + 0.19),
    };
  }
  // milk steamer
  {
    const g = stationGroup(scene, 142, 0.85);
    box(0.32, 0.5, 0.3, MATS.white, 0, 0.25, 0, g);
    const win = box(0.12, 0.26, 0.01, M({ color: 0xf6f3ea, emissive: 0x9fd8ff, emissiveIntensity: 0.25 }), -0.07, 0.27, 0.152, g);
    win.castShadow = false;
    box(0.06, 0.03, 0.005, MATS.led, 0.08, 0.4, 0.152, g).castShadow = false;
    box(0.08, 0.04, 0.2, MATS.steel, 0, 0.34, 0.2, g);
    cyl(0.012, 0.008, 0.06, MATS.steel, 0, 0.3, 0.27, g, 10);
    box(0.26, 0.012, 0.18, MATS.darkSteel, 0, 0.006, 0.24, g);
    S.milk = { group: g, from: polar(142, 0.6, C + 0.27) };
  }
  // syrup pumps
  const SYR = { choc: 0x3a1a0c, caramel: 0xb8681f, vanilla: 0xead9a2 };
  for (const id of ['choc', 'caramel', 'vanilla']) {
    const st = STATIONS[id];
    const g = stationGroup(scene, st.yaw, 0.76);
    const bottle = cyl(0.045, 0.045, 0.24, new THREE.MeshStandardMaterial({ color: SYR[id], roughness: 0.15 }), 0, 0.12, 0, g, 20);
    bottle.castShadow = true;
    cyl(0.02, 0.025, 0.04, MATS.black, 0, 0.26, 0, g, 12);
    const head = new THREE.Group(); head.position.set(0, 0.3, 0); g.add(head);
    cyl(0.012, 0.012, 0.06, MATS.black, 0, 0, 0, head, 10);
    box(0.03, 0.02, 0.18, MATS.black, 0, 0.03, 0.08, head);
    cyl(0.006, 0.006, 0.03, MATS.black, 0, 0.01, 0.165, head, 8);
    const lab = box(0.06, 0.08, 0.002, M({ color: 0xffffff, roughness: 0.6 }), 0, 0.12, 0.046, g); lab.castShadow = false;
    decor.syrups[id] = { group: g, parts: [bottle, lab], colour: SYR[id] };
    S[id] = { group: g, head, from: polar(st.yaw, 0.6, C + 0.31) };
  }
  // vision QA station: ring light on a mast with a downward camera
  {
    const g = stationGroup(scene, 58, 0.78);
    box(0.06, 0.72, 0.06, MATS.darkSteel, 0, 0.36, 0, g);
    cyl(0.1, 0.1, 0.012, MATS.darkSteel, 0, 0.006, 0, g, 20);
    const arm = box(0.04, 0.04, 0.32, MATS.darkSteel, 0, 0.7, 0.16, g);
    const ringLight = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.012, 10, 40), M({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 1.6 }));
    ringLight.rotation.x = Math.PI / 2; ringLight.position.set(0, 0.68, 0.28); g.add(ringLight);
    const cam = box(0.05, 0.06, 0.05, MATS.black, 0, 0.72, 0.28, g);
    const lens = cyl(0.016, 0.016, 0.02, M({ color: 0x0a0a20, metalness: 1, roughness: 0.05 }), 0, 0.685, 0.28, g, 16);
    S.qa = { group: g, ringLight, camPos: polar(58, 0.5, C + 0.68), arm, cam, lens };
  }
  // pickup cubbies: a fan of pass-through boxes facing the customers
  const cubMat = M({ color: 0x2a2523, roughness: 0.5 });
  for (const cb of CUBBIES) {
    const g = new THREE.Group();
    g.position.copy(polar(cb.yaw, 0.82, C));
    g.rotation.y = cb.yaw * D;
    scene.add(g);
    const w = 0.2, h = 0.24, d = 0.34;
    box(0.015, h, d, cubMat, -w / 2, h / 2, 0, g);
    box(0.015, h, d, cubMat, w / 2, h / 2, 0, g);
    box(w + 0.015, 0.015, d, cubMat, 0, h, 0, g);
    box(w, 0.006, d, MATS.darkSteel, 0, 0.003, 0, g).castShadow = false;
    // name strip on the customer face
    const tex = canvasTex(256, 64, () => {});
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.05), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    sign.position.set(0, h + 0.035, d / 2 - 0.005);
    g.add(sign);
    box(w + 0.015, 0.06, 0.012, MATS.black, 0, h + 0.035, d / 2 - 0.012, g);
    // light curtain emitters at the customer opening
    cyl(0.006, 0.006, h, MATS.led, -w / 2 + 0.01, h / 2, d / 2 - 0.02, g, 6).castShadow = false;
    cyl(0.006, 0.006, h, MATS.led, w / 2 - 0.01, h / 2, d / 2 - 0.02, g, 6).castShadow = false;
    const curtain = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.02, h - 0.02), new THREE.MeshBasicMaterial({
      color: 0xff3344, transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    curtain.position.set(0, h / 2, d / 2 - 0.02);
    g.add(curtain);
    Object.assign(cb, { group: g, sign, signTex: tex, curtain, front: polar(cb.yaw, 0.82 + d / 2 - 0.02, C) });
    drawCubbySign(cb, '', 'idle');
  }

  // ── overhead sensor gantry ──
  const gantry = new THREE.Group(); scene.add(gantry);
  for (const x of [-1.35, 1.35]) box(0.06, 1.55, 0.06, MATS.darkSteel, x, C + 0.775, -0.9, gantry);
  box(2.76, 0.07, 0.07, MATS.darkSteel, 0, C + 1.55, -0.9, gantry);
  box(0.07, 0.07, 1.4, MATS.darkSteel, 0, C + 1.55, -0.2, gantry);
  const camUnit = (x, y, z) => {
    const g = new THREE.Group(); g.position.set(x, y, z); gantry.add(g);
    box(0.16, 0.06, 0.08, MATS.black, 0, 0, 0, g);
    for (const lx of [-0.045, 0.045]) cyl(0.014, 0.014, 0.012, M({ color: 0x050510, metalness: 1, roughness: 0.05 }), lx, -0.034, 0, g, 14);
    box(0.012, 0.004, 0.012, M({ color: 0, emissive: 0xff2030, emissiveIntensity: 3 }), 0, -0.033, 0.03, g).castShadow = false;
    return g;
  };
  const overheadCam = camUnit(0, C + 1.49, 0.45);
  // lidar pucks at the front corners
  const lidars = [];
  for (const x of [ISLAND.x0 + 0.08, ISLAND.x1 - 0.08]) {
    const g = new THREE.Group(); g.position.set(x, C, ISLAND.z1 - 0.08); scene.add(g);
    cyl(0.05, 0.055, 0.06, MATS.black, 0, 0.03, 0, g, 24);
    const head = cyl(0.045, 0.045, 0.035, M({ color: 0x111, metalness: 0.6, roughness: 0.2 }), 0, 0.08, 0, g, 24);
    box(0.02, 0.018, 0.01, M({ color: 0, emissive: 0x39d7ff, emissiveIntensity: 2 }), 0, 0.08, 0.045, head).castShadow = false;
    lidars.push({ group: g, head, pos: new THREE.Vector3(x, C + 0.08, ISLAND.z1 - 0.08) });
  }

  // ── vision monitor on the back wall (layer 3: the vision camera must not see itself) ──
  const monitor = new THREE.Group();
  monitor.position.set(-2.45, 1.85, ROOM.z0 + 0.05);
  scene.add(monitor);
  box(1.36, 0.58, 0.04, MATS.black, 0, 0, 0, monitor);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.4875), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  screen.position.set(0, 0.02, 0.022);
  screen.layers.set(3);
  monitor.add(screen);
  const cap = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.05), new THREE.MeshBasicMaterial({
    map: canvasTex(1024, 40, (g, w, h) => {
      g.fillStyle = '#0b0d10'; g.fillRect(0, 0, w, h);
      g.font = '600 24px Consolas'; g.fillStyle = '#39d7ff'; g.textBaseline = 'middle';
      g.fillText('● LIVE  VISION · RGB + DETECTIONS', 12, h / 2);
      g.textAlign = 'right'; g.fillStyle = '#ff9a3d'; g.fillText('DEPTH · STEREO TOF', w - 12, h / 2);
    }), toneMapped: false,
  }));
  cap.position.set(0, -0.255, 0.022);
  monitor.add(cap);

  // ── front of house: kiosk, waiting tables, plants, door ──
  const kiosk = new THREE.Group(); kiosk.position.set(2.1, 0, 1.75); scene.add(kiosk);
  box(0.36, 0.03, 0.3, MATS.darkSteel, 0, 0.015, 0, kiosk);
  box(0.08, 1.05, 0.08, MATS.darkSteel, 0, 0.55, 0, kiosk);
  const kscr = new THREE.Group(); kscr.position.set(0, 1.22, 0.04); kscr.rotation.x = -0.35; kiosk.add(kscr);
  box(0.42, 0.6, 0.04, MATS.black, 0, 0, 0, kscr);
  const kTex = canvasTex(256, 384, () => {});
  const kMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.56), new THREE.MeshBasicMaterial({ map: kTex, toneMapped: false }));
  kMesh.position.z = 0.021; kscr.add(kMesh);
  box(0.05, 0.02, 0.02, M({ color: 0, emissive: 0x39d7ff, emissiveIntensity: 2 }), 0, 0.33, 0.01, kscr); // face camera

  const tableMat = M({ color: 0xece6dc, roughness: 0.4 }), seatMat = M({ color: 0x8c5a3c, roughness: 0.6 });
  for (const [tx, tz] of [[-3.0, 2.4], [-3.4, 4.0], [3.6, 3.9]]) {
    const parts = [cyl(0.38, 0.38, 0.03, tableMat, tx, 0.74, tz, scene, 32), cyl(0.03, 0.03, 0.72, MATS.darkSteel, tx, 0.37, tz, scene, 10), cyl(0.2, 0.22, 0.02, MATS.darkSteel, tx, 0.01, tz, scene, 20)];
    for (let k = 0; k < 2; k++) {
      const a = k * Math.PI + 0.4;
      const sx = tx + Math.sin(a) * 0.62, sz = tz + Math.cos(a) * 0.62;
      parts.push(cyl(0.17, 0.17, 0.05, seatMat, sx, 0.46, sz, scene, 20), cyl(0.025, 0.025, 0.44, MATS.darkSteel, sx, 0.22, sz, scene, 8));
    }
    decor.tables.push({ at: new THREE.Vector3(tx, 0, tz), parts });
  }
  const potMat = M({ color: 0xc4b6a4, roughness: 0.8 }), leafMat = M({ color: 0x3d7a3a, roughness: 0.7 });
  const r = rng(4);
  for (const [px, pz] of [[-4.6, -1.8], [4.6, -1.8], [-4.6, 4.8], [-1.9, -1.9], [1.9, -1.9]]) {
    const parts = [cyl(0.2, 0.15, 0.4, potMat, px, 0.2, pz, scene, 18)];
    decor.plants.push({ at: new THREE.Vector3(px, 0, pz), parts });
    for (let i = 0; i < 9; i++) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), leafMat);
      leaf.position.set(px + (r() - 0.5) * 0.3, 0.55 + r() * 0.5, pz + (r() - 0.5) * 0.3);
      leaf.scale.set(1, 1.4, 0.5); leaf.rotation.set(r() * 3, r() * 3, r() * 3);
      leaf.castShadow = true; scene.add(leaf); parts.push(leaf);
    }
  }
  // door frame on the right wall
  box(0.08, 2.3, 1.2, MATS.black, ROOM.x1 - 0.04, 1.15, 3.6, scene);
  const doorGlass = box(0.02, 2.1, 1.0, M({ color: 0x9fc4d8, emissive: 0x6b93b0, emissiveIntensity: 0.6, roughness: 0.1 }), ROOM.x1 - 0.05, 1.08, 3.6, scene);
  doorGlass.castShadow = false;
  const open = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.16), new THREE.MeshBasicMaterial({
    map: textSign('OPEN', { w: 256, h: 80, font: '800 60px Segoe UI', glow: '#ff3060', color: '#ffd0da' }), transparent: true, toneMapped: false,
  }));
  open.rotation.y = -Math.PI / 2; open.position.set(ROOM.x1 - 0.07, 2.45, 3.6);
  scene.add(open);
  // pendant lamps over the bar
  for (const x of [-0.9, 0.9]) {
    cyl(0.004, 0.004, 1.0, MATS.black, x, 2.7, 0.1, scene, 4);
    const shade = cyl(0.05, 0.16, 0.16, M({ color: 0x1d1d1d, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide }), x, 2.2, 0.1, scene, 24);
    shade.castShadow = false;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), M({ color: 0, emissive: 0xffc88a, emissiveIntensity: 5 }));
    bulb.position.set(x, 2.14, 0.1); scene.add(bulb);
    decor.shades.push({ at: new THREE.Vector3(x, 2.28, 0.1), parts: [shade] });
  }

  return { stations: S, ring, monitor, screen, overheadCam, lidars, kiosk: { group: kiosk, tex: kTex }, neon, decor };
}

/** Repaint a cubby's name strip: idle, busy (being made) or ready (green). */
export function drawCubbySign(cb, text, state) {
  const g = cb.signTex.ctx, w = 256, h = 64;
  g.fillStyle = '#07090b'; g.fillRect(0, 0, w, h);
  const col = state === 'ready' ? '#3dff9a' : state === 'busy' ? '#ffb340' : '#39d7ff';
  g.fillStyle = col; g.fillRect(0, h - 5, w, 5);
  g.font = '700 30px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = col; g.shadowBlur = 12; g.fillStyle = state === 'idle' ? '#5f7d8a' : '#fff';
  g.fillText(text || `PICKUP ${cb.i + 1}`, w / 2, h / 2 - 2);
  g.shadowBlur = 0;
  cb.signTex.needsUpdate = true;
}

/** Repaint the order kiosk. */
export function drawKiosk(k, who, drink) {
  const g = k.tex.ctx, w = 256, h = 384;
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#10202a'); grd.addColorStop(1, '#06090c');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  g.textAlign = 'center';
  g.fillStyle = '#39d7ff'; g.font = '700 22px Segoe UI'; g.fillText('SENSE · BREW', w / 2, 40);
  if (who) {
    g.fillStyle = '#9fb3bd'; g.font = '18px Segoe UI'; g.fillText('face + voice order', w / 2, 80);
    g.fillStyle = '#fff'; g.font = '700 30px Segoe UI'; g.fillText('Hi ' + who + '!', w / 2, 150);
    g.fillStyle = '#ffcf8a'; g.font = '600 26px Segoe UI'; g.fillText(drink, w / 2, 200);
    g.fillStyle = '#3dff9a'; g.font = '600 20px Segoe UI'; g.fillText('✓ order sent to robot', w / 2, 260);
  } else {
    g.fillStyle = '#fff'; g.font = '600 26px Segoe UI'; g.fillText('Order here', w / 2, 170);
    g.fillStyle = '#9fb3bd'; g.font = '18px Segoe UI'; g.fillText('look at the camera', w / 2, 205); g.fillText('and say your drink', w / 2, 230);
  }
  k.tex.needsUpdate = true;
}
