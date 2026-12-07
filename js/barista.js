// The barista brain: the order queue, recipes, and the step sequencer that drives the arm.
//
// An order becomes a flat list of steps (move, grip, dispense, scan, release...). One step runs at
// a time and reports done; nothing uses timers or promises, so the whole café can be fast-forwarded
// deterministically with game.simulate(). Each step carries a stage index for the HUD timeline
// (Cup → ingredients → Vision QA → Hand-off).

import * as THREE from 'three';
import { clamp, lerp } from './util.js';
import { C, STATIONS, CUBBIES, GRIP_H, polar, drawCubbySign } from './cafe.js';
import { Cup, CUP_H } from './cup.js';

export const MENU = {
  latte: { name: 'Latte', price: 4.6, desc: 'espresso + steamed milk · latte art', recipe: [['espresso', 40], ['milk', 230]], foam: 0.3, art: true },
  cappuccino: { name: 'Cappuccino', price: 4.4, desc: 'espresso + deep milk foam', recipe: [['espresso', 40], ['milk', 150]], foam: 0.95 },
  americano: { name: 'Americano', price: 3.8, desc: 'espresso + hot water', recipe: [['espresso', 40], ['water', 200]] },
  espresso: { name: 'Espresso', price: 3.2, desc: 'double shot · 40 ml', recipe: [['espresso', 40]] },
  mocha: { name: 'Mocha', price: 4.9, desc: 'chocolate + espresso + milk', recipe: [['choc', 25], ['espresso', 40], ['milk', 190]], foam: 0.25 },
  caramel: { name: 'Caramel Latte', price: 5.1, desc: 'caramel + espresso + milk · art', recipe: [['caramel', 20], ['espresso', 40], ['milk', 210]], foam: 0.3, art: true },
  vanilla: { name: 'Vanilla Latte', price: 5.1, desc: 'vanilla + espresso + milk', recipe: [['vanilla', 20], ['espresso', 40], ['milk', 210]], foam: 0.35 },
  coldbrew: { name: 'Iced Cold Brew', price: 4.5, desc: 'ice + 18-hour cold brew', recipe: [['ice', 0], ['coldbrew', 230]] },
};

export const ING = {
  espresso: { station: 'espresso', label: 'Espresso', stream: 0x4a230f, mix: [0.23, 0.11, 0.05], strength: 3, temp: 93, rate: 9, r: 0.0035, grind: 1.4 },
  water: { station: 'espresso', label: 'Hot water', stream: 0xd6ecff, mix: [0.3, 0.17, 0.09], strength: 0.5, temp: 92, rate: 45, r: 0.0045 },
  milk: { station: 'milk', label: 'Steamed milk', stream: 0xf6f1e7, mix: [0.93, 0.89, 0.82], strength: 1, temp: 63, rate: 42, r: 0.0055, steam: true },
  choc: { station: 'choc', label: 'Chocolate', stream: 0x3a1a0c, mix: [0.18, 0.08, 0.04], strength: 2, temp: 22, rate: 14, r: 0.003, pump: true },
  caramel: { station: 'caramel', label: 'Caramel', stream: 0xb8681f, mix: [0.72, 0.42, 0.15], strength: 1.5, temp: 22, rate: 14, r: 0.003, pump: true },
  vanilla: { station: 'vanilla', label: 'Vanilla', stream: 0xead9a2, mix: [0.9, 0.82, 0.6], strength: 0.6, temp: 22, rate: 14, r: 0.003, pump: true },
  ice: { station: 'ice', label: 'Ice', ice: 9, temp: -2 },
  coldbrew: { station: 'ice', label: 'Cold brew', stream: 0x2a1308, mix: [0.16, 0.08, 0.04], strength: 1, temp: 4, rate: 40, r: 0.0045 },
};

const approach = (p, dr, dy = 0) => ({ yaw: p.yaw, r: p.r + dr, y: p.y + dy });

export class Barista {
  constructor(game) {
    this.game = game;
    this.queue = [];
    this.done = [];
    this.current = null;
    this.steps = [];
    this.si = 0;
    this.cups = [];
    this.cup = null;
    this.served = 0;
    this.makeTimes = [];
    this.flow = 0; this.liquidTemp = null; this.load = 0; this.gripForce = 0;
    this.stepLabel = 'Idle · watching for customers';
    this.targetCubby = null;
    this.nextOrderId = 101;

    // the stream (a thin cylinder hanging from the spout to the liquid surface)
    this.stream = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.8, 1, 10, 1, true).translate(0, -0.5, 0),
      new THREE.MeshStandardMaterial({ color: 0x4a230f, roughness: 0.15, transparent: true, opacity: 0.92 }));
    this.stream.visible = false;
    game.scene.add(this.stream);
    // steam puffs + falling ice
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), grd = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grd.addColorStop(0, 'rgba(255,255,255,.9)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    const puffTex = new THREE.CanvasTexture(c);
    this.puffs = [];
    for (let i = 0; i < 40; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, opacity: 0, depthWrite: false }));
      s.visible = false; game.scene.add(s);
      this.puffs.push({ s, life: 0, v: new THREE.Vector3() });
    }
    this.falling = [];
    this.iceGeo = new THREE.BoxGeometry(0.018, 0.016, 0.018);
    this.iceMat = new THREE.MeshStandardMaterial({ color: 0xe8f6ff, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.8 });
    this.tmp = new THREE.Vector3();
  }

  get backlog() { return this.queue.length + (this.current ? 1 : 0); }

  addOrder(p) {
    const o = { id: this.nextOrderId++, person: p, drink: p.drink, status: 'queued', t0: this.game.clock };
    this.queue.push(o);
    this.game.hud.toast(`🧾 #${o.id} ${MENU[o.drink].name} for ${p.name}`, 'info');
    this.game.sensors.event(`Order #${o.id} queued: ${MENU[o.drink].name}`);
    return o;
  }

  // ── recipe → steps ──
  build(o) {
    const m = MENU[o.drink], S = STATIONS, cb = o.cubby;
    const stages = ['Cup'];
    const st = [];
    st.push({ t: 'move', to: approach(S.cups.pose, -0.15, 0.03), label: 'Fetching a cup', stage: 0 });
    st.push({ t: 'dropCup', label: 'Dispensing a cup', stage: 0 });
    st.push({ t: 'move', to: S.cups.pose, lift: 0, label: 'Aligning gripper (wrist camera)', stage: 0 });
    st.push({ t: 'grip', close: true, label: 'Gripping cup · 8 N', stage: 0 });
    st.push({ t: 'move', to: approach(S.cups.pose, -0.06, 0.1), lift: 0, label: 'Lifting', stage: 0 });
    let prev = null;
    for (const [ing, ml] of m.recipe) {
      const I = ING[ing];
      if (I.station !== prev) stages.push(I.label);
      const k = stages.length - 1;
      if (I.station !== prev) st.push({ t: 'move', to: S[I.station].pose, lift: 0.08, label: `To ${S[I.station].name}`, stage: k });
      st.push({ t: 'dispense', ing, ml, label: I.label, stage: k });
      prev = I.station;
    }
    stages.push('Vision QA');
    st.push({ t: 'move', to: S.qa.pose, lift: 0.08, label: 'To vision QA', stage: stages.length - 1 });
    st.push({ t: 'scan', label: 'Vision QA: fill, temp, spills', stage: stages.length - 1 });
    stages.push('Hand-off');
    const k = stages.length - 1;
    st.push({ t: 'move', to: approach(cb.pose, -0.16, 0.035), lift: 0.08, label: `To pickup ${cb.i + 1}`, stage: k });
    st.push({ t: 'move', to: cb.pose, lift: 0, label: 'Placing in cubby', stage: k });
    st.push({ t: 'grip', close: false, label: 'Releasing', stage: k });
    st.push({ t: 'release', label: 'Released', stage: k });
    st.push({ t: 'move', to: approach(cb.pose, -0.2, 0.06), lift: 0, label: 'Backing out', stage: k });
    st.push({ t: 'finish', label: 'Done', stage: k });
    o.stages = stages;
    return st;
  }

  start(o, cb) {
    o.cubby = cb;
    cb.order = o;
    this.targetCubby = cb;
    drawCubbySign(cb, `${o.person.name} · making`, 'busy');
    o.status = 'making';
    o.tStart = this.game.clock;
    this.current = o;
    this.steps = this.build(o);
    this.si = -1;
    this.next();
    this.game.sensors.event(`▶ Making #${o.id} ${MENU[o.drink].name}`);
  }

  next() {
    this.si++;
    const s = this.steps[this.si];
    if (!s) return;
    this.stepLabel = s.label;
    this.stepT = 0;
    this.enter(s);
  }

  enter(s) {
    const g = this.game, arm = g.arm;
    if (s.t === 'move') arm.moveTo(s.to, { lift: s.lift ?? 0.05 });
    else if (s.t === 'grip') arm.gripTarget = s.close ? 1 : 0;
    else if (s.t === 'dropCup') {
      const cup = (this.cup = new Cup(g.scene));
      cup.drink = this.current.drink;
      cup.group.position.copy(g.cafe.stations.cups.dropFrom);
      this.cups.push(cup);
      g.audio.thunk();
    } else if (s.t === 'dispense') {
      const I = ING[s.ing];
      s.poured = 0;
      s.grind = I.grind || 0;
      if (s.grind) { g.audio.grind(s.grind); g.sensors.event('Grinder: 18 g · dose verified by scale'); }
    } else if (s.t === 'scan') {
      s.dur = 2.4;
    }
  }

  update(dt) {
    const g = this.game, arm = g.arm;
    this.cups = this.cups.filter((c) => c.group.parent);
    this.flow = lerp(this.flow, 0, Math.min(1, dt * 4));
    // load on the wrist: the cup's mass when held
    const held = this.cup && this.cup.group.parent === arm.tool;
    const targetLoad = held ? (0.012 + this.cup.ml * 0.00101 + this.cup.ice.length * 0.003) * 9.81 : 0;
    this.load = lerp(this.load, targetLoad, Math.min(1, dt * 8));
    this.gripForce = lerp(this.gripForce, arm.grip > 0.9 && held ? 8 + this.load * 2 : 0, Math.min(1, dt * 6));
    arm.ftMat.emissive.setHex(this.load > 0.05 ? 0xffb340 : 0x3dff9a);
    this.updateFx(dt);

    if (!this.current) {
      const o = this.queue[0];
      const cb = CUBBIES.find((c) => !c.order);
      if (o && cb) { this.queue.shift(); this.start(o, cb); }
      else this.idle(dt);
      return;
    }
    const s = this.steps[this.si];
    if (!s) return;
    this.stepT += dt;
    if (this.run(s, dt)) this.next();
  }

  /** Run one step; true when it is finished. */
  run(s, dt) {
    const g = this.game, arm = g.arm, cup = this.cup, spd = arm.speedScale;
    switch (s.t) {
      case 'move': return arm.done;
      case 'grip': {
        if (s.close && arm.grip > 0.95 && cup.group.parent !== arm.tool) {
          arm.tool.attach(cup.group);
          cup.group.position.set(0, -GRIP_H, 0);
          g.audio.click();
        }
        return s.close ? arm.grip > 0.98 : arm.grip < 0.03;
      }
      case 'dropCup': {
        // the cup slides out of the tube and settles on the platform
        const p = cup.group.position, floor = C + 0.012;
        s.v = (s.v || 0) - 9.8 * dt;
        p.y += s.v * dt;
        if (p.y < floor) { p.y = floor; s.v = -s.v * 0.25; if (Math.abs(s.v) < 0.12) s.v = 0; }
        return this.stepT > 0.7;
      }
      case 'dispense': return this.dispense(s, dt);
      case 'scan': {
        const qa = g.cafe.stations.qa;
        qa.ringLight.material.emissiveIntensity = 1.6 + Math.sin(this.stepT * 18) * 0.8;
        if (!s.scanned && this.stepT > 1.2) {
          s.scanned = true;
          const m = MENU[cup.drink];
          const ok = `✓ ${m.name} · fill ${Math.min(cup.fillPct, 99)}% · ${Math.round(cup.temp)}°C${m.art ? ' · art ✓' : ''} · no spills`;
          this.qaText = ok;
          g.sensors.event(`QA ${ok}`);
        }
        if (this.stepT > s.dur) { qa.ringLight.material.emissiveIntensity = 1.6; return true; }
        return false;
      }
      case 'release': {
        g.scene.attach(cup.group);
        cup.group.position.y = C + 0.006 + 0.006;
        cup.group.rotation.set(0, cup.group.rotation.y, 0);
        const cb = this.current.cubby;
        cb.cup = cup;
        this.cup = null;
        this.current.status = 'ready';
        drawCubbySign(cb, `${this.current.person.name} ✓`, 'ready');
        g.audio.chime();
        g.hud.toast(`✅ ${MENU[this.current.drink].name} ready for ${this.current.person.name} · pickup ${cb.i + 1}`, 'good');
        g.sensors.event(`Ready: #${this.current.id} in pickup ${cb.i + 1}`);
        g.crowd.ready(this.current.person, cb);
        return true;
      }
      case 'finish': {
        const o = this.current;
        this.makeTimes.push(g.clock - o.tStart);
        if (this.makeTimes.length > 20) this.makeTimes.shift();
        this.done.unshift(o);
        this.done.length = Math.min(this.done.length, 6);
        this.current = null;
        this.targetCubby = null;
        this.stepLabel = 'Idle · watching for customers';
        return false;
      }
    }
    return true;
  }

  dispense(s, dt) {
    const g = this.game, I = ING[s.ing], cup = this.cup;
    if (s.grind > 0) {
      s.grind -= dt;
      g.cafe.stations.espresso.burr.rotation.y += dt * 40;
      this.stepLabel = 'Grinding 18 g · tamping';
      return false;
    }
    if (I.ice) {
      s.dropT = (s.dropT || 0) - dt;
      if (s.poured < I.ice && s.dropT <= 0) {
        s.dropT = 0.16; s.poured++;
        const m = new THREE.Mesh(this.iceGeo, this.iceMat);
        const f = g.cafe.stations.ice.iceFrom;
        const cp = cup.group.getWorldPosition(this.tmp);
        m.position.set(cp.x + (Math.random() - 0.5) * 0.02, f.y, cp.z + (Math.random() - 0.5) * 0.02);
        m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
        g.scene.add(m);
        this.falling.push({ m, v: 0, cup });
        g.audio.ice();
      }
      this.stepLabel = `Ice · ${s.poured}/${I.ice} cubes`;
      this.liquidTemp = I.temp;
      return s.poured >= I.ice && !this.falling.length;
    }
    // pour
    const amount = Math.min(s.ml - s.poured, I.rate * dt * (0.85 + Math.random() * 0.3));
    if (amount > 0) {
      cup.pour(I, amount);
      s.poured += amount;
      this.flow = I.rate * (0.9 + Math.random() * 0.2);
      this.liquidTemp = I.temp;
      const cp = cup.group.getWorldPosition(this.tmp);
      const top = g.cafe.stations[I.station === 'ice' ? 'ice' : I.station];
      const fromY = (I.station === 'ice' ? top.tapFrom : top.from).y;
      const surf = cp.y + cup.fillH;
      const st = this.stream;
      st.visible = true;
      st.material.color.setHex(I.stream);
      st.position.set(cp.x, fromY, cp.z);
      st.scale.set(I.r * (0.9 + Math.random() * 0.2), Math.max(0.01, fromY - surf), I.r * (0.9 + Math.random() * 0.2));
      if (I.steam && Math.random() < dt * 20) this.puff(cp.x, surf + 0.01, cp.z);
      if (I.pump) {
        const head = g.cafe.stations[s.ing].head;
        head.position.y = 0.3 - Math.abs(Math.sin(this.stepT * 6)) * 0.025;
      }
      // a gentle wrist wiggle while milk pours: the latte-art motion
      if (s.ing === 'milk') g.arm.roll = Math.sin(this.stepT * 9) * 0.05 * (MENU[cup.drink].art ? 1 : 0.3);
      if (s.grindDone !== true && s.ing === 'espresso') { s.grindDone = true; g.audio.pump(s.ml / I.rate); }
      if (s.ing === 'milk' && !s.sfx) { s.sfx = true; g.audio.steam(s.ml / I.rate); }
      if ((s.ing === 'water' || s.ing === 'coldbrew') && !s.sfx) { s.sfx = true; g.audio.pour(s.ml / I.rate); }
      const pct = Math.round((s.poured / s.ml) * 100);
      this.stepLabel = `${I.label} · ${Math.round(s.poured)}/${s.ml} ml · ${pct}%`;
      return false;
    }
    this.stream.visible = false;
    g.arm.roll = 0;
    if (s.ing === 'milk') {
      const m = MENU[cup.drink];
      cup.foam = m.foam || 0;
      cup.art = !!m.art;
      cup.refresh();
    }
    if (I.pump) g.cafe.stations[s.ing].head.position.y = 0.3;
    s.drip = (s.drip || 0) + dt;
    return s.drip > 0.35;
  }

  puff(x, y, z) {
    const p = this.puffs.find((q) => q.life <= 0);
    if (!p) return;
    p.life = 1.4;
    p.s.visible = true;
    p.s.position.set(x + (Math.random() - 0.5) * 0.03, y, z + (Math.random() - 0.5) * 0.03);
    p.v.set((Math.random() - 0.5) * 0.04, 0.12 + Math.random() * 0.08, (Math.random() - 0.5) * 0.04);
  }

  updateFx(dt) {
    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.s.position.addScaledVector(p.v, dt);
      const a = p.life / 1.4;
      p.s.material.opacity = 0.35 * a * (1 - a) * 4 * 0.5;
      p.s.scale.setScalar(0.03 + (1 - a) * 0.09);
      if (p.life <= 0) p.s.visible = false;
    }
    for (const f of [...this.falling]) {
      f.v -= 9.8 * dt;
      f.m.position.y += f.v * dt;
      f.m.rotation.x += dt * 6;
      const cp = f.cup.group.getWorldPosition(this.tmp);
      if (f.m.position.y < cp.y + CUP_H * 0.6) {
        f.m.parent?.remove(f.m);
        f.cup.addIce(1);
        this.falling.splice(this.falling.indexOf(f), 1);
      }
    }
  }

  /** No order: face whoever is ordering or waiting, with a little breathing motion. */
  idle(dt) {
    const g = this.game, arm = g.arm;
    const ps = g.crowd.list;
    const target = ps.find((p) => p.state === 'ordering') || ps.find((p) => p.state === 'toCubby' || p.state === 'reach') || ps.find((p) => p.state === 'waiting') || ps.find((p) => p.state === 'enter');
    const t = g.clock;
    let yaw = Math.sin(t * 0.25) * 0.5;
    if (target) yaw = Math.atan2(target.group.position.x, target.group.position.z);
    yaw = clamp(yaw, -1.2, 1.2);
    if (arm.done || arm.tracking) arm.track({ yaw, r: 0.42, y: C + 0.55 + Math.sin(t * 1.3) * 0.015 });
    // greet the person at the kiosk with a small wrist wave
    arm.roll = target?.state === 'ordering' ? Math.sin(t * 7) * 0.35 : lerp(arm.roll, 0, Math.min(1, dt * 4));
    this.stepLabel = target ? `Idle · tracking ${target.name} (${target.state === 'ordering' ? 'greeting' : 'watching'})` : 'Idle · watching for customers';
  }

  /** A customer took their cup. */
  pickedUp(cb, p) {
    cb.cup = null;
    cb.order = null;
    drawCubbySign(cb, '', 'idle');
    this.served++;
    this.game.sensors.event(`Picked up by ${p.name} (face match ✓)`);
    this.game.hud.toast(`☕ ${p.name} picked up their ${MENU[p.drink].name}`, 'info');
  }

  get avgTime() { return this.makeTimes.length ? this.makeTimes.reduce((a, b) => a + b, 0) / this.makeTimes.length : 0; }
}

export { polar };
