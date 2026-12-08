// Customers: jointed low-poly people who walk in, order at the kiosk, wait, pick their drink up
// from a cubby (their hand crosses the light curtain, which the safety system sees) and leave.
//
// Each person is a small state machine driven by Crowd.update; the barista calls person.ready(cb)
// when their cup is in a cubby. Model faces local +z; yaw follows the (sin, cos) convention.

import * as THREE from 'three';
import { clamp, lerp, angleDiff, rng } from './util.js';
import { CUBBIES, drawKiosk } from './cafe.js';

const NAMES = ['Maya', 'Leo', 'Aiko', 'Omar', 'Sofia', 'Ravi', 'Zoe', 'Kai', 'Nina', 'Theo', 'Ana', 'Jun', 'Ezra', 'Lena', 'Malik', 'Iris', 'Hugo', 'Priya', 'Sam', 'Yara'];
const SHIRTS = [0x2f6db5, 0xc2453d, 0x3f8f5b, 0xe0a43a, 0x6b4fa0, 0x1f9aa0, 0xd06a9a, 0x3c3c44, 0xe8e2d4, 0x8a5a3a];
const SKINS = [0xf1c7a5, 0xe0ac86, 0xc68a62, 0x9a6544, 0x6e4630, 0xf5d3b8];
const HAIRS = [0x1d1612, 0x4a2e1c, 0x8a5a2b, 0xd9b26a, 0x2b2b2b, 0xa33f22, 0xcfcfcf];

const DOOR = new THREE.Vector3(4.6, 0, 3.6);
const EXIT = new THREE.Vector3(4.6, 0, 3.0);
const KIOSK = new THREE.Vector3(2.1, 0, 2.3);
const WAIT = [[-1.95, 1.35], [-2.25, 2.0], [-1.75, 2.55], [-2.7, 1.55], [-2.65, 2.7], [-1.35, 3.0]];

let counter = 0;

export class Person {
  constructor(scene, r, opts = {}) {
    this.id = ++counter;
    this.name = opts.name || r.pick(NAMES);
    this.you = !!opts.you;
    this.drink = opts.drink;
    const h = (this.height = r.range(0.92, 1.08));
    const mat = (c, rough = 0.7) => new THREE.MeshStandardMaterial({ color: c, roughness: rough });
    const shirt = mat(opts.shirt ?? r.pick(SHIRTS)), pants = mat(r.pick([0x2a2f3a, 0x3b3b3b, 0x5a4a3a, 0x24324a])), skin = mat(r.pick(SKINS), 0.6), hair = mat(r.pick(HAIRS), 0.8);
    const add = (p, geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; p.add(o); return o; };
    this.group = new THREE.Group();
    this.body = new THREE.Group(); this.body.scale.setScalar(h); this.group.add(this.body);
    this.legs = [];
    for (const s of [-1, 1]) {
      const p = new THREE.Group(); p.position.set(s * 0.09, 0.88, 0); this.body.add(p);
      add(p, new THREE.CapsuleGeometry(0.06, 0.72, 4, 10), pants, 0, -0.42, 0);
      add(p, new THREE.BoxGeometry(0.1, 0.06, 0.2), mat(0x1a1a1a), 0, -0.85, 0.04);
      this.legs.push(p);
    }
    this.torso = add(this.body, new THREE.CapsuleGeometry(0.17, 0.4, 4, 14), shirt, 0, 1.18, 0);
    this.torso.scale.z = 0.68;
    add(this.body, new THREE.CylinderGeometry(0.05, 0.05, 0.08, 10), skin, 0, 1.5, 0);
    this.head = new THREE.Group(); this.head.position.set(0, 1.62, 0); this.body.add(this.head);
    add(this.head, new THREE.SphereGeometry(0.11, 18, 14), skin, 0, 0, 0).scale.set(0.92, 1.05, 1);
    const hr = add(this.head, new THREE.SphereGeometry(0.115, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 0.012, -0.012);
    hr.rotation.x = -0.25;
    for (const s of [-1, 1]) add(this.head, new THREE.SphereGeometry(0.013, 8, 6), mat(0x111111), s * 0.038, 0.015, 0.095);
    this.arms = [];
    for (const s of [-1, 1]) {
      const p = new THREE.Group(); p.position.set(s * 0.23, 1.42, 0); this.body.add(p);
      add(p, new THREE.CapsuleGeometry(0.045, 0.5, 4, 10), shirt, 0, -0.3, 0);
      const hand = add(p, new THREE.SphereGeometry(0.045, 12, 10), skin, 0, -0.6, 0);
      this.arms.push({ p, hand, s });
    }
    this.hand = this.arms[1].hand; // right hand (x+ in local space)
    this.group.position.copy(DOOR);
    this.yaw = -Math.PI / 2;
    this.walkPhase = r() * 6;
    this.speed = r.range(1.0, 1.25);
    this.reach = 0;
    this.lean = 0;
    this.path = [];
    this.state = 'enter';
    this.timer = 0;
    this.cup = null;
    this.order = null;
    this.handPos = new THREE.Vector3();
    this.nearCurtain = false;
    scene.add(this.group);
  }

  walkTo(...pts) { this.path = pts.map((p) => p.clone()); }

  get moving() { return this.path.length > 0; }

  update(dt) {
    let walking = false;
    if (this.path.length) {
      const p = this.group.position, t = this.path[0];
      const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz);
      if (d < 0.05) this.path.shift();
      else {
        const step = Math.min(d, this.speed * dt);
        p.x += (dx / d) * step; p.z += (dz / d) * step;
        this.yaw += angleDiff(this.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 8);
        walking = true;
      }
    } else if (this.faceYaw != null) {
      this.yaw += angleDiff(this.yaw, this.faceYaw) * Math.min(1, dt * 5);
    }
    this.group.rotation.y = this.yaw;
    this.walkPhase += dt * (walking ? this.speed * 7.5 : 0);
    const sw = walking ? Math.sin(this.walkPhase) : 0;
    this.walkAmp = lerp(this.walkAmp || 0, walking ? 1 : 0, Math.min(1, dt * 8));
    this.legs[0].rotation.x = sw * 0.5 * this.walkAmp;
    this.legs[1].rotation.x = -sw * 0.5 * this.walkAmp;
    this.arms[0].p.rotation.x = -sw * 0.4 * this.walkAmp;
    // the right arm reaches forward/down into a cubby, or holds the cup up while walking
    const hold = this.cup ? 0.55 : 0;
    this.arms[1].p.rotation.x = lerp(sw * 0.4 * this.walkAmp - hold, -0.8, this.reach);
    this.body.rotation.x = this.lean * 0.18;
    this.body.position.y = walking ? Math.abs(Math.cos(this.walkPhase)) * 0.025 : 0;
    this.head.rotation.y = this.lookYaw != null ? clamp(angleDiff(this.yaw, this.lookYaw), -0.9, 0.9) : 0;
    this.hand.getWorldPosition(this.handPos);
  }
}

/** Spawns customers and runs their visits. */
export class Crowd {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.r = rng(game.seed);
    this.timer = 2;
    this.max = 6;
    this.kioskQueue = [];
  }

  spawn(opts = {}) {
    const p = new Person(this.game.scene, this.r, opts);
    p.born = this.game.clock;
    if (!p.drink) p.drink = this.r.pick(this.game.menuIds);
    this.list.push(p);
    this.kioskQueue.push(p);
    p.walkTo(new THREE.Vector3(3.6, 0, 3.2), this.kioskSpot(this.kioskQueue.length - 1));
    this.game.hud?.toast(`${p.you ? '🙋' : '🚶'} ${p.name} walks in`, 'info');
    return p;
  }

  kioskSpot(i) { return KIOSK.clone().add(new THREE.Vector3(0.25 * i, 0, 0.62 * i)); }

  freeWaitSpot(p) {
    const taken = new Set(this.list.filter((q) => q !== p && q.waitIdx != null).map((q) => q.waitIdx));
    for (let i = 0; i < WAIT.length; i++) if (!taken.has(i)) return i;
    return WAIT.length - 1;
  }

  update(dt) {
    const g = this.game;
    this.timer -= dt;
    if (g.autoCustomers && this.timer <= 0 && this.list.length < this.max && g.barista.backlog < 3) {
      this.spawn();
      this.timer = this.r.range(18, 30);
    }
    for (let qi = 0; qi < this.kioskQueue.length; qi++) {
      const p = this.kioskQueue[qi];
      if (qi > 0 && !p.moving && p.state === 'enter') p.faceYaw = Math.PI;
      if (qi === 0 && p.state === 'enter' && !p.moving) {
        if (p.group.position.distanceTo(KIOSK) > 0.1) { p.walkTo(KIOSK); continue; }
        p.state = 'ordering'; p.timer = 2.6; p.faceYaw = Math.PI;
        drawKiosk(g.cafe.kiosk, p.name, g.menu[p.drink].name);
        g.sensors.event(`Face + voice: ${p.name} → ${g.menu[p.drink].name}`);
        g.audio.blip(660);
      }
    }
    for (const p of [...this.list]) {
      p.update(dt);
      p.timer -= dt;
      p.lookYaw = null;
      if (p.state === 'ordering' && p.timer <= 0) {
        p.order = g.barista.addOrder(p);
        this.kioskQueue.shift();
        this.kioskQueue.forEach((q, i) => { if (q.state === 'enter') q.walkTo(this.kioskSpot(i)); });
        drawKiosk(g.cafe.kiosk, null);
        p.waitIdx = this.freeWaitSpot(p);
        const [wx, wz] = WAIT[p.waitIdx];
        p.walkTo(new THREE.Vector3(wx, 0, wz));
        p.state = 'waiting';
        p.faceYaw = Math.PI;
      } else if (p.state === 'waiting') {
        // watch the robot work
        const t = g.arm.toolPos;
        p.lookYaw = Math.atan2(t.x - p.group.position.x, t.z - p.group.position.z);
        if (!p.moving) p.faceYaw = p.lookYaw;
      } else if (p.state === 'toCubby' && !p.moving) {
        p.state = 'reach'; p.timer = 0; p.faceYaw = p.cubby.face;
      } else if (p.state === 'reach') {
        if (Math.abs(angleDiff(p.yaw, p.faceYaw)) < 0.2 || p.timer < -1) {
          p.reach = Math.min(1, p.reach + dt * 0.9);
          p.lean = p.reach;
        }
        if (p.reach >= 1 && !p.cup) {
          const cb = p.cubby;
          p.cup = cb.cup;
          p.hand.attach(p.cup.group);
          p.cup.group.position.set(0, -0.04, 0.03);
          p.cup.group.rotation.set(0, 0, 0);
          g.barista.pickedUp(cb, p);
          p.state = 'retract';
        }
      } else if (p.state === 'retract') {
        p.reach = Math.max(0, p.reach - dt * 1.1);
        p.lean = p.reach;
        // keep the cup upright in the hand while the arm swings
        if (p.cup) p.cup.group.quaternion.copy(p.hand.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(new THREE.Quaternion()));
        if (p.reach <= 0) {
          p.state = 'leave';
          p.walkTo(new THREE.Vector3(p.group.position.x, 0, 2.0), new THREE.Vector3(3.4, 0, 3.0), EXIT, DOOR.clone().add(new THREE.Vector3(0.6, 0, 0)));
          g.audio.blip(880);
        }
      } else if (p.state === 'leave') {
        if (p.cup) p.cup.group.quaternion.copy(p.hand.getWorldQuaternion(new THREE.Quaternion()).invert());
        if (!p.moving) this.remove(p);
      } else if (p.state === 'intrude') {
        // the safety test: step up to the counter and reach over it
        if (!p.moving) {
          p.faceYaw = Math.PI;
          p.reach = Math.min(1, p.reach + dt * 0.8); p.lean = p.reach;
          p.intrudeT = (p.intrudeT || 0) + dt;
          if (p.intrudeT > 3.2) { p.state = 'unintrude'; }
        }
      } else if (p.state === 'unintrude') {
        p.reach = Math.max(0, p.reach - dt); p.lean = p.reach;
        if (p.reach <= 0) {
          p.intrudeT = 0; p.state = p.prevState;
          if (p.state === 'waiting') { const [wx, wz] = WAIT[p.waitIdx]; p.walkTo(new THREE.Vector3(wx, 0, wz)); }
          else if (p.state === 'toCubby') p.walkTo(p.standAt);
        }
      }
    }
  }

  /** Called by the barista when the order's cup is in a cubby. */
  ready(p, cb) {
    if (!this.list.includes(p)) return;
    p.cubby = cb;
    p.waitIdx = null;
    // stand so the reaching hand (local +x, 0.23 m out) lines up with the cubby
    const f = cb.face, o = 0.23 * p.height;
    const s = cb.stand.clone().sub(new THREE.Vector3(Math.cos(f) * o, 0, -Math.sin(f) * o));
    p.standAt = s;
    if (p.state === 'intrude' || p.state === 'unintrude') { p.prevState = 'toCubby'; return; }
    p.state = 'toCubby';
    p.walkTo(new THREE.Vector3(s.x, 0, Math.max(s.z, 1.6)), s);
  }

  /** Safety demo: a waiting customer reaches over the counter toward the arm. */
  intrude() {
    const p = this.list.find((q) => q.state === 'waiting' && !q.moving) || this.list.find((q) => q.state === 'waiting');
    if (!p) { this.game.hud.toast('No one is waiting — order a drink first', 'warn'); return false; }
    p.prevState = 'waiting';
    p.state = 'intrude';
    const t = this.game.arm.toolPos;
    p.walkTo(new THREE.Vector3(clamp(t.x, -1.1, 1.1), 0, 1.28));
    this.game.hud.toast(`🖐 ${p.name} reaches toward the robot…`, 'warn');
    return true;
  }

  remove(p) {
    if (p.cup) { p.cup.dispose(); p.cup = null; }
    p.group.parent?.remove(p.group);
    this.list = this.list.filter((q) => q !== p);
    this.kioskQueue = this.kioskQueue.filter((q) => q !== p);
  }
}

export { CUBBIES };
