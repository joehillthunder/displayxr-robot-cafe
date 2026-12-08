// Person tracking: the perception stack's view of each customer, drawn as data labels in the room.
//
// For every person the tracker keeps a track (stable ID, velocity, heading, dwell time, zone, range to
// the gripper, pose) and draws, on layer 1 so it shows in Sensor view and on the wall monitor:
//  • a data card floating above the head (leader line down to the head), bordered by risk colour;
//  • a pose skeleton (17-ish keypoints from the jointed model) with keypoint dots;
//  • a gaze ray from the head, a floor ring with the track ID, the last few seconds of trajectory
//    and a short predicted path from the current velocity.
// Card detail cycles full → compact → off (key L). Cards are redrawn only when their text changes.

import * as THREE from 'three';
import { clamp } from './util.js';
import { CUBBIES } from './cafe.js';

const RISK = { clear: 0x3dff9a, near: 0xffb340, danger: 0xff3344 };
const STATE = {
  enter: 'arriving', ordering: 'ordering at kiosk', waiting: 'waiting', toCubby: 'walking to pickup',
  reach: 'picking up', retract: 'picking up', leave: 'leaving', intrude: 'REACHING INTO WORK AREA', unintrude: 'withdrawing',
};
const TRAIL = 48; // samples (~0.1 s apart)
const BONES = [[0, 1], [1, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5, 7], [1, 8], [8, 9], [8, 10], [9, 11], [10, 12], [11, 13], [12, 14]];
const NK = 15;
const hex = (c) => '#' + c.toString(16).padStart(6, '0');

function zoneOf(p) {
  const { x, z } = p.group.position;
  if (Math.hypot(x - 2.1, z - 2.3) < 0.75) return 'kiosk';
  if (x > 3.2) return 'entrance';
  for (const cb of CUBBIES) if (Math.hypot(x - cb.stand.x, z - cb.stand.z) < 0.45) return `pickup ${cb.i + 1}`;
  if (z < 1.6 && Math.abs(x) < 1.6) return 'counter edge';
  if (x < -1.1) return 'waiting area';
  return 'floor';
}

function makeCard() {
  const c = document.createElement('canvas'); c.width = 560; c.height = 330;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, toneMapped: false }));
  s.center.set(0.5, 0);
  s.renderOrder = 22;
  s.userData = { c, tex, key: '', hf: 1 };
  return s;
}

function drawCard(s, d, mode) {
  const key = mode + '|' + JSON.stringify(d);
  if (s.userData.key === key) return;
  s.userData.key = key;
  const { c, tex } = s.userData, g = c.getContext('2d');
  const col = hex(d.risk);
  const rows = mode === 'full' ? d.rows : d.rows.slice(0, 1);
  const H = 64 + rows.length * 38 + (mode === 'full' ? 34 : 14);
  g.clearRect(0, 0, c.width, c.height);
  // panel
  g.fillStyle = 'rgba(6,9,14,0.86)'; g.fillRect(2, 2, c.width - 4, H - 4);
  g.strokeStyle = col; g.lineWidth = 4; g.strokeRect(2, 2, c.width - 4, H - 4);
  // header strip
  g.fillStyle = col; g.fillRect(2, 2, c.width - 4, 52);
  g.fillStyle = '#05070a'; g.textBaseline = 'middle';
  g.font = '800 32px Consolas, monospace';
  g.fillText(d.id, 14, 29);
  const idw = g.measureText(d.id).width;
  g.font = '700 32px Segoe UI, sans-serif';
  g.fillText(d.name, 30 + idw, 29);
  g.font = '700 26px Consolas, monospace';
  g.textAlign = 'right'; g.fillText(d.conf, c.width - 14, 29); g.textAlign = 'left';
  // rows: label  value
  let y = 54 + 26;
  for (const [k, v, warn] of rows) {
    g.font = '600 25px Consolas, monospace'; g.fillStyle = '#7f8b96'; g.fillText(k, 14, y);
    let fs = 27;
    do g.font = `600 ${fs--}px Consolas, monospace`; while (fs > 17 && g.measureText(v).width > c.width - 134);
    g.fillStyle = warn ? '#ff6a7a' : '#e9eef2'; g.fillText(v, 120, y, c.width - 134);
    y += 38;
  }
  if (mode === 'full') {
    // proximity bar: full = touching the gripper
    const f = clamp(1 - (d.range - 0.3) / 2.2, 0, 1);
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(14, y - 12, c.width - 28, 12);
    g.fillStyle = col; g.fillRect(14, y - 12, (c.width - 28) * f, 12);
  }
  tex.needsUpdate = true;
  s.userData.hf = H / c.height;
}

export class Tracker {
  constructor(game) {
    this.game = game;
    this.mode = 'full';
    this.tracks = new Map(); // person → track
    this.root = new THREE.Group();
    game.scene.add(this.root);
    this.lineMat = new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.95, toneMapped: false });
    this.ptMat = new THREE.PointsMaterial({ size: 0.035, vertexColors: true, depthTest: false, transparent: true, toneMapped: false });
    this.ringGeo = new THREE.RingGeometry(0.3, 0.335, 40).rotateX(-Math.PI / 2);
    this.tmp = new THREE.Vector3();
    this.frame = 0;
  }

  setMode(m) {
    this.mode = m;
    for (const t of this.tracks.values()) t.card.visible = m !== 'off';
  }

  cycle() {
    const order = ['full', 'compact', 'off'];
    this.setMode(order[(order.indexOf(this.mode) + 1) % order.length]);
    return this.mode;
  }

  make(p) {
    const lineGeo = (n) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      return g;
    };
    const t = {
      p, id: `TRK-${String(p.id).padStart(3, '0')}`, born: p.born ?? this.game.clock,
      last: p.group.position.clone(), vel: new THREE.Vector3(), speed: 0, heading: 0,
      trail: [], trailT: 0, maxReach: 0,
      skel: new THREE.LineSegments(lineGeo(BONES.length * 2), this.lineMat),
      kp: new THREE.Points(lineGeo(NK), this.ptMat),
      misc: new THREE.LineSegments(lineGeo(2 + 2 + TRAIL * 2 + 2), this.lineMat), // leader, gaze, trail, predicted
      ring: new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: RISK.clear, transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide, toneMapped: false })),
      card: makeCard(),
    };
    t.card.visible = this.mode !== 'off'; // the leader line is the first misc segment, cut by draw range
    for (const o of [t.skel, t.kp, t.misc, t.ring, t.card]) {
      o.layers.set(1); o.frustumCulled = false; o.renderOrder = o.renderOrder || 19;
      this.root.add(o);
    }
    this.tracks.set(p, t);
    return t;
  }

  drop(t) {
    for (const o of [t.skel, t.kp, t.misc, t.ring, t.card]) {
      this.root.remove(o);
      o.geometry?.dispose();
    }
    t.ring.material.dispose();
    t.card.material.map.dispose(); t.card.material.dispose();
    this.tracks.delete(t.p);
    this.game.sensors.event(`${t.id} ${t.p.name} left · ${Math.round(this.game.clock - t.born)} s visit`);
  }

  /** Track bookkeeping; dt is real (rendered) time, the clock is café time. */
  update(dt) {
    const g = this.game;
    this.frame++;
    for (const t of [...this.tracks.values()]) if (!g.crowd.list.includes(t.p)) this.drop(t);
    for (const p of g.crowd.list) {
      const t = this.tracks.get(p) || this.make(p);
      // velocity from the position delta (café time), low-passed like a Kalman-ish filter
      const pos = p.group.position, sdt = Math.max(1e-3, g.clock - (t.lastClock ?? g.clock - 1e-3));
      t.lastClock = g.clock;
      const v = this.tmp.copy(pos).sub(t.last).divideScalar(sdt);
      if (v.length() < 5) t.vel.lerp(v, clamp(sdt * 6, 0, 1));
      t.last.copy(pos);
      t.speed = Math.hypot(t.vel.x, t.vel.z);
      if (t.speed > 0.15) t.heading = Math.atan2(t.vel.x, t.vel.z);
      t.trailT += sdt;
      if (t.trailT > 0.1) {
        t.trailT = 0;
        t.trail.push([pos.x, pos.z]);
        if (t.trail.length > TRAIL) t.trail.shift();
      }
      this.draw(t);
    }
  }

  keypoints(p) {
    const w = (o, x = 0, y = 0, z = 0) => o.localToWorld(new THREE.Vector3(x, y, z));
    const [L, R] = p.arms, [LL, RL] = p.legs;
    return [
      w(p.head, 0, 0.02, 0.02), // 0 nose/head
      w(p.body, 0, 1.47, 0), // 1 neck
      w(L.p), w(R.p), // 2,3 shoulders
      w(L.p, 0, -0.3, 0), w(R.p, 0, -0.3, 0), // 4,5 elbows
      L.hand.getWorldPosition(new THREE.Vector3()), R.hand.getWorldPosition(new THREE.Vector3()), // 6,7 wrists
      w(p.body, 0, 0.92, 0), // 8 pelvis
      w(LL), w(RL), // 9,10 hips
      w(LL, 0, -0.42, 0), w(RL, 0, -0.42, 0), // 11,12 knees
      w(LL, 0, -0.85, 0.04), w(RL, 0, -0.85, 0.04), // 13,14 ankles
    ];
  }

  draw(t) {
    const g = this.game, p = t.p, b = g.barista;
    const pos = p.group.position, tool = g.arm.toolPos;
    const range = Math.min(Math.hypot(pos.x - tool.x, pos.z - tool.z) - 0.22, p.handPos.distanceTo(tool));
    const riskC = p.state === 'intrude' || range < 0.6 ? RISK.danger : range < 1.2 ? RISK.near : RISK.clear;
    const cc = new THREE.Color(riskC);
    const h = 1.78 * p.height;
    p.group.updateMatrixWorld(true);

    // ── skeleton + keypoints ──
    const k = this.keypoints(p);
    const sp = t.skel.geometry.attributes.position, sc = t.skel.geometry.attributes.color;
    BONES.forEach(([a, c], i) => {
      sp.setXYZ(i * 2, k[a].x, k[a].y, k[a].z); sp.setXYZ(i * 2 + 1, k[c].x, k[c].y, k[c].z);
      const hot = (a >= 4 && a <= 7) || (c >= 4 && c <= 7);
      const col = hot && p.reach > 0.2 ? new THREE.Color(0xff3355) : new THREE.Color(0x9ff3ff);
      sc.setXYZ(i * 2, col.r, col.g, col.b); sc.setXYZ(i * 2 + 1, col.r, col.g, col.b);
    });
    sp.needsUpdate = sc.needsUpdate = true;
    const kp = t.kp.geometry.attributes.position, kc = t.kp.geometry.attributes.color;
    k.forEach((v, i) => { kp.setXYZ(i, v.x, v.y, v.z); kc.setXYZ(i, 1, i === 6 || i === 7 ? 0.35 : 0.85, i === 6 || i === 7 ? 0.4 : 0.3); });
    kp.needsUpdate = kc.needsUpdate = true;

    // ── card position: above the head, staggered so neighbours' cards don't stack ──
    const lift = 0.32 + (t.p.id % 2) * 0.34;
    const cardY = h + lift;
    t.card.position.set(pos.x, cardY, pos.z);
    t.card.scale.set(0.66, 0.66 * (330 / 560), 1);
    t.card.material.opacity = 1;

    // ── misc lines: leader, gaze, trail, predicted path ──
    const mp = t.misc.geometry.attributes.position, mc = t.misc.geometry.attributes.color;
    let n = 0;
    const seg = (ax, ay, az, bx, by, bz, c1, c2 = c1) => {
      mp.setXYZ(n, ax, ay, az); mc.setXYZ(n++, c1.r, c1.g, c1.b);
      mp.setXYZ(n, bx, by, bz); mc.setXYZ(n++, c2.r, c2.g, c2.b);
    };
    seg(k[0].x, k[0].y + 0.13, k[0].z, pos.x, cardY, pos.z, cc);
    const gy = p.yaw + p.head.rotation.y;
    const gaze = new THREE.Color(0xfff27a), dim = new THREE.Color(0x221f08);
    seg(k[0].x, k[0].y, k[0].z, k[0].x + Math.sin(gy) * 0.9, k[0].y - 0.18, k[0].z + Math.cos(gy) * 0.9, gaze, dim);
    const trc = new THREE.Color(0x39d7ff);
    for (let i = 1; i < TRAIL; i++) {
      const a = t.trail[i - 1], c = t.trail[i];
      if (!a || !c) { seg(0, 0, 0, 0, 0, 0, dim); continue; }
      const f = i / TRAIL;
      seg(a[0], 0.02, a[1], c[0], 0.02, c[1], trc.clone().multiplyScalar(f * 0.9), trc.clone().multiplyScalar(f));
    }
    const pc = new THREE.Color(0xffffff);
    seg(pos.x, 0.02, pos.z, pos.x + t.vel.x * 1.5, 0.02, pos.z + t.vel.z * 1.5, pc, cc);
    mp.needsUpdate = mc.needsUpdate = true;
    t.misc.geometry.setDrawRange(this.mode === 'off' ? 2 : 0, n - (this.mode === 'off' ? 2 : 0));

    t.ring.position.set(pos.x, 0.015, pos.z);
    t.ring.scale.setScalar(p.height);
    t.ring.material.color.setHex(riskC);

    const dwell = g.clock - t.born;
    const doing = STATE[p.state] || p.state;
    t.summary = { id: t.id, name: p.name, state: doing, range, dwell, riskC, speed: t.speed };

    // ── card text (a few times a second) ──
    if (this.mode === 'off' || this.frame % 4 !== 0) return;
    const conf = (0.93 + 0.05 * Math.sin(this.frame * 0.05 + p.id * 1.7)).toFixed(2);
    const pose = p.reach > 0.25 ? 'reaching (R hand)' : t.speed > 0.2 ? 'walking' : 'standing';
    const deg = Math.round(((t.heading * 180) / Math.PI + 360) % 360);
    const look = p.lookYaw != null ? 'robot arm' : p.state === 'ordering' ? 'kiosk' : t.speed > 0.2 ? 'path ahead' : 'counter';
    let order = 'not ordered';
    const o = p.order;
    if (p.state === 'ordering') order = `ordering ${g.menu[p.drink].name}`;
    else if (o) {
      const name = g.menu[o.drink].name;
      const avg = b.avgTime || 55;
      if (b.current === o) {
        const prog = b.steps.length ? b.si / b.steps.length : 0;
        order = `#${o.id} ${name} · making ~${Math.max(1, Math.round(avg * (1 - prog)))} s`;
      } else if (b.queue.includes(o)) {
        const i = b.queue.indexOf(o) + (b.current ? 1 : 0);
        order = `#${o.id} ${name} · #${i + 1} in line ~${Math.round(avg * (i + 0.5))} s`;
      } else if (o.status === 'ready' || p.cubby) order = `#${o.id} ${name} · ready, cubby ${p.cubby ? p.cubby.i + 1 : '?'}`;
      else order = `#${o.id} ${name} · picked up`;
    }
    const rows = [
      ['state', `${doing}`, p.state === 'intrude'],
      ['range', `${range.toFixed(2)} m to gripper · ${zoneOf(p)}`, range < 0.6],
      ['motion', t.speed > 0.08 ? `${t.speed.toFixed(2)} m/s → ${deg}°` : `still · dwell ${Math.floor(dwell)} s`],
      ['pose', `${pose} · gaze: ${look}`, p.reach > 0.25 && p.state !== 'reach' && p.state !== 'retract'],
      ['order', order],
    ];
    if (this.mode === 'compact') rows.unshift(['', `${doing} · ${range.toFixed(1)} m`, p.state === 'intrude']);
    drawCard(t.card, { id: t.id, name: p.you ? `${p.name} (you)` : p.name, conf, risk: riskC, range, rows: this.mode === 'compact' ? rows.slice(0, 1) : rows }, this.mode);
    t.card.scale.set(0.66, 0.66 * (330 / 560), 1);
    // keep the card's bottom at the leader end: the texture's used height is hf of the canvas
    t.card.center.set(0.5, 1 - t.card.userData.hf);
  }

  /** Rows for the HUD track list. */
  list() { return [...this.tracks.values()].map((t) => t.summary).filter(Boolean); }
}
