// The sensory-AI stack: what the robot bar "perceives", drawn so a viewer can see it.
//
//  • Vision: a stereo RGB-D camera on the gantry. Its feed renders into the wall monitor (RGB with
//    detections | a turbo-coloured depth map), and the same detections float in the room as 3D
//    boxes with labels (layer 1), so on a 3D display they sit around the real objects.
//  • LiDAR: two pucks on the front corners scan a plane at hip height; hits on people glow orange
//    (layer 2 with the camera frustum).
//  • Safety: speed-and-separation monitoring. The distance from any person (body or hand) to the
//    gripper scales the arm's speed; a hand inside the work area or a light curtain slows it to a
//    crawl, and a hand close to the gripper is a protective stop. The counter ring, the arm's LEDs
//    and the curtains show the state.
//  • Force/torque: the wrist sensor reads the cup's weight as it fills (barista.js sets the load).

import * as THREE from 'three';
import { clamp, lerp } from './util.js';
import { C, ISLAND, ROOM, CUBBIES } from './cafe.js';

const DepthShader = {
  uniforms: { uNear: { value: 0.9 }, uFar: { value: 6.5 } },
  vertexShader: /* glsl */`
varying float vZ;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}`,
  fragmentShader: /* glsl */`
uniform float uNear, uFar;
varying float vZ;
vec3 turbo(float x) {
  const vec4 kR = vec4(0.13572138, 4.61539260, -42.66032258, 132.13108234);
  const vec4 kG = vec4(0.09140261, 2.19418839, 4.84296658, -14.18503333);
  const vec4 kB = vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771);
  const vec2 kR2 = vec2(-152.94239396, 59.28637943);
  const vec2 kG2 = vec2(4.27729857, 2.82956604);
  const vec2 kB2 = vec2(-89.90310912, 27.34824973);
  x = clamp(x, 0.0, 1.0);
  vec4 v4 = vec4(1.0, x, x * x, x * x * x);
  vec2 v2 = v4.zw * v4.z;
  return vec3(dot(v4, kR) + dot(v2, kR2), dot(v4, kG) + dot(v2, kG2), dot(v4, kB) + dot(v2, kB2));
}
void main() {
  float t = clamp((vZ - uNear) / (uFar - uNear), 0.0, 1.0);
  vec3 c = turbo(1.0 - t);
  c *= 0.75 + 0.25 * step(0.07, fract(vZ * 6.0));
  gl_FragColor = vec4(pow(clamp(c, 0.0, 1.0), vec3(2.2)), 1.0);
}`,
};

const CLASS = {
  person: 0xffa23d, hand: 0xff3355, cup: 0x39d7ff, gripper: 0xd66bff,
};

function makeLabel() {
  const c = document.createElement('canvas'); c.width = 768; c.height = 80;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, toneMapped: false }));
  s.center.set(0, 0);
  s.scale.set(0.36, 0.056, 1);
  s.renderOrder = 21;
  s.layers.set(1);
  s.userData = { c, tex, text: '', wf: 1 };
  return s;
}
function drawLabel(s, text, hex) {
  if (s.userData.text === text) return;
  s.userData.text = text;
  const { c, tex } = s.userData, g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.font = '600 38px Consolas, monospace';
  const w = Math.min(c.width, g.measureText(text).width + 24);
  const col = '#' + hex.toString(16).padStart(6, '0');
  g.fillStyle = col; g.fillRect(0, 8, w, 64);
  g.fillStyle = '#05070a'; g.textBaseline = 'middle'; g.fillText(text, 12, 42);
  tex.needsUpdate = true;
  s.userData.wf = w / 768;
}

export class Sensors {
  constructor(game) {
    this.game = game;
    const { scene } = game;
    this.events = [];

    // ── vision camera (on the gantry crossbar, looking out over the bar at the customers) ──
    const camPos = new THREE.Vector3(0, C + 1.5, -0.82);
    this.visionCam = new THREE.PerspectiveCamera(72, 4 / 3, 0.1, 14);
    this.visionCam.position.copy(camPos);
    this.visionCam.lookAt(0, 0.55, 1.7);
    scene.add(this.visionCam);
    const dev = game.cafe.overheadCam;
    dev.position.set(0, C + 1.49, -0.82);
    dev.rotation.x = -0.95;
    this.rt = new THREE.WebGLRenderTarget(1024, 384, { samples: 4 });
    game.cafe.screen.material.map = this.rt.texture;
    game.cafe.screen.material.toneMapped = true;
    game.cafe.screen.material.needsUpdate = true;
    this.depthMat = new THREE.ShaderMaterial(DepthShader);
    this.frame = 0;

    // ── frustum gizmo (layer 2) ──
    {
      const fr = new THREE.Group();
      const d = 3.2, cam = this.visionCam;
      const h = Math.tan((cam.fov * Math.PI) / 360) * d, w = h * cam.aspect;
      const corners = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => new THREE.Vector3(x, y, -d));
      const pts = [];
      for (const c of corners) pts.push(new THREE.Vector3(), c);
      for (let i = 0; i < 4; i++) pts.push(corners[i], corners[(i + 1) % 4]);
      const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x39d7ff, transparent: true, opacity: 0.55, toneMapped: false }));
      const faceGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), corners[0], corners[1], new THREE.Vector3(), corners[1], corners[2], new THREE.Vector3(), corners[2], corners[3], new THREE.Vector3(), corners[3], corners[0]]);
      const faces = new THREE.Mesh(faceGeo, new THREE.MeshBasicMaterial({ color: 0x39d7ff, transparent: true, opacity: 0.045, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      fr.add(lines, faces);
      fr.position.copy(cam.position); fr.quaternion.copy(cam.quaternion);
      fr.traverse((o) => o.layers.set(2));
      scene.add(fr);
      this.frustum = fr;
    }

    // ── detections (layer 1) ──
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.boxMats = {};
    for (const k in CLASS) this.boxMats[k] = new THREE.LineBasicMaterial({ color: CLASS[k], depthTest: false, transparent: true, opacity: 0.95, toneMapped: false });
    this.pool = [];
    for (let i = 0; i < 24; i++) {
      const b = new THREE.LineSegments(edges, this.boxMats.cup);
      b.renderOrder = 20; b.layers.set(1); b.visible = false;
      const l = makeLabel(); l.visible = false;
      scene.add(b, l);
      this.pool.push({ b, l });
    }

    // ── lidar (layer 2) ──
    this.rays = 220;
    const n = this.rays * game.cafe.lidars.length;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.cloud = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.03, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }));
    this.cloud.frustumCulled = false;
    this.cloud.layers.set(2);
    scene.add(this.cloud);
    // scan fans: a faint disc sector per lidar
    for (const ld of game.cafe.lidars) {
      const fan = new THREE.Mesh(new THREE.CircleGeometry(0.9, 32, 0, 0.35).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff9a3d, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
      fan.position.copy(ld.pos); fan.layers.set(2);
      scene.add(fan);
      ld.fan = fan;
    }

    this.safety = { state: 'CLEAR', scale: 1, dMin: 9, reason: '' };
    this.read = { objects: 0, ms: 9, people: 0, nearest: 9, points: 0 };
    this.tmp = new THREE.Vector3();
    this.lastState = 'CLEAR';
  }

  event(text) {
    const t = this.game.clock;
    const mm = String(Math.floor(t / 60)).padStart(2, '0'), ss = String(Math.floor(t % 60)).padStart(2, '0');
    this.events.unshift(`${mm}:${ss}  ${text}`);
    this.events.length = Math.min(this.events.length, 7);
  }

  update(dt) {
    const g = this.game;
    this.frame++;
    this.updateSafety(dt);
    if (this.frame % 3 === 0) this.updateDetections();
    this.updateLidar();
    if (this.frame % 2 === 0) this.renderVision();
    for (const ld of g.cafe.lidars) { ld.head.rotation.y += dt * 12; ld.fan.rotation.y = ld.head.rotation.y; }
  }

  // ── safety: speed & separation monitoring ──
  updateSafety(dt) {
    const g = this.game, tool = g.arm.toolPos;
    let dMin = 9, inArea = false, curtain = null, who = null;
    for (const p of g.crowd.list) {
      const pp = p.group.position;
      const body = Math.hypot(pp.x - tool.x, pp.z - tool.z) - 0.22;
      const hand = p.handPos.distanceTo(tool);
      const d = Math.min(body, hand);
      if (d < dMin) { dMin = d; who = p; }
      const h = p.handPos;
      const insideCounter = h.x > ISLAND.x0 && h.x < ISLAND.x1 && h.z < ISLAND.z1 - 0.02 && h.y < C + 0.6;
      if (insideCounter) {
        let inCubby = null;
        for (const cb of CUBBIES) {
          const l = cb.group.worldToLocal(this.tmp.copy(h));
          if (Math.abs(l.x) < 0.1 && l.z > -0.2 && l.z < 0.16 && l.y < 0.26) inCubby = cb;
        }
        if (inCubby) curtain = inCubby; else inArea = true;
      }
    }
    let scale = clamp((dMin - 0.3) / 0.6, 0.2, 1), state = scale < 1 ? 'SLOW' : 'CLEAR', reason = scale < 1 ? `${who?.name} ${dMin.toFixed(2)} m from gripper` : 'no one near the arm';
    if (curtain) {
      // a hand in a cubby: the arm may keep working elsewhere, but slowly, and never at that cubby
      scale = Math.min(scale, 0.35); state = 'SLOW'; reason = `light curtain ${curtain.i + 1} broken`;
    }
    if (inArea) { scale = Math.min(scale, 0.2); state = 'SLOW'; reason = 'hand in the robot work area'; }
    if (inArea && dMin < 0.7) { scale = 0; state = 'STOP'; reason = 'protective stop: hand in work area near gripper'; }
    if (dMin < 0.3 || (curtain && g.barista.targetCubby === curtain && dMin < 0.55)) { scale = 0; state = 'STOP'; reason = 'protective stop: hand near gripper'; }
    this.safety.dMin = dMin;
    this.safety.state = state;
    this.safety.reason = reason;
    // ramp down fast, back up gently
    const k = scale < this.safety.scale ? 12 : 1.5;
    this.safety.scale += (scale - this.safety.scale) * Math.min(1, dt * k);
    g.arm.speedScale = this.safety.scale;
    if (state !== this.lastState) {
      if (state === 'STOP') { this.event('⛔ Protective stop: hand near gripper'); g.audio.alarm(); }
      else if (state === 'SLOW' && this.lastState === 'CLEAR') this.event(`⚠ Slowing: ${reason}`);
      else if (state === 'CLEAR') this.event('✓ Zone clear: full speed');
      this.lastState = state;
    }
    const col = state === 'STOP' ? 0xff3344 : state === 'SLOW' ? 0xffb340 : 0x3dff9a;
    g.cafe.ring.material.color.setHex(col);
    g.arm.setLed(state === 'STOP' ? 0xff3344 : state === 'SLOW' ? 0xffb340 : 0x39d7ff);
    for (const cb of CUBBIES) {
      const on = curtain === cb;
      cb.curtain.material.opacity = lerp(cb.curtain.material.opacity, on ? 0.35 : 0.0, Math.min(1, dt * 10));
    }
  }

  // ── detections: boxes + labels around people, hands, cups and the gripper ──
  updateDetections() {
    const g = this.game, list = [];
    const conf = (id, base = 0.93) => (base + 0.05 * Math.sin(this.frame * 0.05 + id * 1.7)).toFixed(2);
    for (const p of g.crowd.list) {
      const pp = p.group.position, h = 1.78 * p.height;
      const doing = { enter: 'arriving', ordering: 'ordering', waiting: 'waiting', toCubby: 'to pickup', reach: 'picking up', retract: 'picking up', leave: 'leaving', intrude: 'REACHING IN', unintrude: 'reaching' }[p.state] || p.state;
      // with tracker cards on, the card is the person's label; the box keeps none
      list.push({ cls: 'person', c: [pp.x, h / 2, pp.z], s: [0.56, h, 0.5], text: g.tracker?.mode !== 'off' ? '' : `person ${conf(p.id, 0.94)} · ${p.name} · ${doing}` });
      if (p.reach > 0.25) {
        const hp = p.handPos;
        list.push({ cls: 'hand', c: [hp.x, hp.y, hp.z], s: [0.14, 0.14, 0.14], text: `hand ${conf(p.id + 50, 0.9)}` });
      }
    }
    for (const cup of g.barista.cups) {
      const wp = cup.group.getWorldPosition(this.tmp);
      const pct = cup.fillPct;
      const name = cup.drink ? g.menu[cup.drink].name : 'cup';
      list.push({ cls: 'cup', c: [wp.x, wp.y + 0.06, wp.z], s: [0.11, 0.13, 0.11], text: `cup ${conf(cup.id + 100, 0.96)} · ${name}${cup.ml > 1 ? ` · ${clamp(pct, 0, 100)}%` : ''}` });
    }
    const t = g.arm.toolPos;
    list.push({ cls: 'gripper', c: [t.x, t.y, t.z], s: [0.2, 0.15, 0.2], text: `gripper · ${g.arm.grip > 0.5 ? 'holding' : 'open'} · ${g.arm.toolSpeed.toFixed(2)} m/s` });
    this.pool.forEach((o, i) => {
      const d = list[i];
      o.b.visible = o.l.visible = !!d;
      if (!d) return;
      o.l.visible = !!d.text;
      o.b.material = this.boxMats[d.cls];
      o.b.position.set(...d.c);
      o.b.scale.set(...d.s);
      // cups label under their box, everything else above, so a held cup and the gripper don't collide
      const ly = d.cls === 'cup' ? d.c[1] - d.s[1] / 2 - 0.045 : d.c[1] + d.s[1] / 2 + 0.01;
      o.l.position.set(d.c[0] - d.s[0] / 2, ly, d.c[2]);
      const sc = d.cls === 'person' ? 1 : 0.62;
      drawLabel(o.l, d.text, CLASS[d.cls]);
      // labels are textured to their text width; small objects get smaller labels
      o.l.scale.set(0.54 * o.l.userData.wf * sc, 0.056 * sc, 1);
    });
    this.read.objects = list.length;
    this.read.people = g.crowd.list.length;
    this.read.ms = 7.5 + list.length * 0.6 + Math.sin(this.frame * 0.13) * 0.8;
  }

  // ── lidar: analytic 2D ray casts against people, furniture and walls ──
  updateLidar() {
    const g = this.game;
    const pos = this.cloud.geometry.attributes.position, col = this.cloud.geometry.attributes.color;
    const circles = g.crowd.list.map((p) => [p.group.position.x, p.group.position.z, 0.19 * p.height, 1]);
    circles.push([2.1, 1.75, 0.06, 0], [-3.0, 2.4, 0.38, 0], [-3.4, 4.0, 0.38, 0], [3.6, 3.9, 0.38, 0]);
    let k = 0, nearest = 9;
    for (const ld of g.cafe.lidars) {
      const ox = ld.pos.x, oz = ld.pos.z, side = Math.sign(ox);
      for (let i = 0; i < this.rays; i++) {
        // a 210° fan facing the customers
        const a = side * (-Math.PI / 2 + 0.25) + -side * ((i / (this.rays - 1)) * Math.PI * 1.15);
        const dx = Math.sin(a), dz = Math.cos(a);
        let t = 20, human = 0;
        if (dx > 0) t = Math.min(t, (ROOM.x1 - ox) / dx); else if (dx < 0) t = Math.min(t, (ROOM.x0 - ox) / dx);
        if (dz > 0) t = Math.min(t, (ROOM.z1 - oz) / dz); else if (dz < 0) t = Math.min(t, (ROOM.z0 - oz) / dz);
        for (const [cx, cz, r, hm] of circles) {
          const fx = ox - cx, fz = oz - cz;
          const b = fx * dx + fz * dz, c = fx * fx + fz * fz - r * r;
          const disc = b * b - c;
          if (disc < 0) continue;
          const tt = -b - Math.sqrt(disc);
          if (tt > 0.05 && tt < t) { t = tt; human = hm; }
        }
        if (human) nearest = Math.min(nearest, t);
        const j = (Math.random() - 0.5) * 0.015;
        pos.setXYZ(k, ox + dx * (t + j), ld.pos.y, oz + dz * (t + j));
        if (human) col.setXYZ(k, 1, 0.55, 0.12);
        else { const f = clamp(1 - t / 9, 0.25, 1); col.setXYZ(k, 0.15 * f, 0.75 * f, 1 * f); }
        k++;
      }
    }
    pos.needsUpdate = col.needsUpdate = true;
    this.read.points = k;
    this.read.nearest = nearest;
  }

  // ── the wall monitor: RGB + detections | depth + detections ──
  renderVision() {
    const g = this.game, r = g.stage.renderer, scene = g.scene, cam = this.visionCam;
    const bg = scene.background;
    r.setRenderTarget(this.rt);
    r.setScissorTest(true);
    for (let half = 0; half < 2; half++) {
      r.setViewport(half * 512, 0, 512, 384);
      r.setScissor(half * 512, 0, 512, 384);
      cam.layers.set(0);
      if (half === 1) { scene.background = this.black || (this.black = new THREE.Color(0x020306)); scene.overrideMaterial = this.depthMat; }
      r.render(scene, cam);
      scene.overrideMaterial = null;
      scene.background = null;
      cam.layers.set(1);
      r.render(scene, cam);
      scene.background = bg;
    }
    r.setScissorTest(false);
    r.setRenderTarget(null);
  }
}
