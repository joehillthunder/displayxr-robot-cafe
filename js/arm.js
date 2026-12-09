// The robot barista: a six-axis collaborative arm built from primitives, with analytic IK.
//
// Joints: J1 base yaw, J2 shoulder, J3 elbow, J4 wrist pitch, J5 wrist roll, J6 gripper. The tool
// always points radially outward and stays level, so a cup in the gripper stays upright. That
// reduces IK to a yaw plus a planar two-link problem (shoulder + elbow), with the wrist pitch
// cancelling the sum. Poses are { yaw, r, y }: tool yaw, horizontal reach from the base axis, and
// world height of the grip point. Moves interpolate in those cylindrical coordinates, so the arm
// swings around its base (never through it), with a lift arc and an ease-in/ease-out profile.
// A wrist camera and a force/torque sensor ring sit between the wrist and the gripper.

import * as THREE from 'three';
import { clamp, lerp, smooth, angleDiff } from './util.js';
import { C } from './cafe.js';

export const L0 = 0.36, L1 = 0.46, L2 = 0.42, L3 = 0.19;
const GRIP_OPEN = 0.06, GRIP_CLOSED = 0.048; // finger half-gap

export class Arm {
  constructor(scene) {
    const white = new THREE.MeshStandardMaterial({ color: 0xf4f5f7, roughness: 0.32, metalness: 0.05 });
    const grey = new THREE.MeshStandardMaterial({ color: 0x4a4e55, roughness: 0.45, metalness: 0.5 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.5, metalness: 0.4 });
    this.ledMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0x39d7ff, emissiveIntensity: 2.4 });
    this.ftMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0x3dff9a, emissiveIntensity: 2 });
    const add = (parent, geo, mat, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
      parent.add(m); return m;
    };
    const cylX = (r, h, seg = 32) => new THREE.CylinderGeometry(r, r, h, seg).rotateZ(Math.PI / 2);
    const cylZ = (r1, r2, h, seg = 32) => new THREE.CylinderGeometry(r1, r2, h, seg).rotateX(Math.PI / 2);
    const ledRing = (parent, r, x = 0) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.005, 6, 40).rotateY(Math.PI / 2), this.ledMat);
      m.position.x = x; parent.add(m); return m;
    };

    this.root = new THREE.Group();
    this.root.position.set(0, C, 0);
    scene.add(this.root);
    add(this.root, new THREE.CylinderGeometry(0.13, 0.15, 0.03, 40), grey, 0, 0.015, 0);
    add(this.root, new THREE.CylinderGeometry(0.09, 0.11, 0.18, 40), white, 0, 0.12, 0);
    const baseLed = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.006, 6, 48).rotateX(Math.PI / 2), this.ledMat);
    baseLed.position.y = 0.04; this.root.add(baseLed);

    // J1 yaw
    this.j1 = new THREE.Group(); this.j1.position.y = 0.21; this.root.add(this.j1);
    add(this.j1, new THREE.CylinderGeometry(0.085, 0.09, 0.12, 40), white, 0, 0.06, 0);
    add(this.j1, new THREE.CylinderGeometry(0.086, 0.086, 0.012, 40), dark, 0, 0.005, 0);
    // J2 shoulder (pitch about local x)
    this.j2 = new THREE.Group(); this.j2.position.y = L0 - 0.21; this.j1.add(this.j2);
    add(this.j2, cylX(0.075, 0.2), white, 0, 0, 0);
    add(this.j2, cylX(0.06, 0.205), dark, 0, 0, 0).scale.set(1, 0.6, 0.6);
    ledRing(this.j2, 0.072, 0.102); ledRing(this.j2, 0.072, -0.102);
    add(this.j2, cylZ(0.058, 0.05, L1 - 0.06), white, 0.0, 0, L1 / 2);
    add(this.j2, cylZ(0.059, 0.059, 0.012), grey, 0, 0, 0.09);
    // J3 elbow
    this.j3 = new THREE.Group(); this.j3.position.z = L1; this.j2.add(this.j3);
    add(this.j3, cylX(0.062, 0.16), white);
    ledRing(this.j3, 0.06, 0.082); ledRing(this.j3, 0.06, -0.082);
    add(this.j3, cylZ(0.045, 0.038, L2 - 0.05), white, 0, 0, L2 / 2);
    add(this.j3, cylZ(0.046, 0.046, 0.012), grey, 0, 0, L2 - 0.08);
    // J4 wrist pitch
    this.j4 = new THREE.Group(); this.j4.position.z = L2; this.j3.add(this.j4);
    add(this.j4, cylX(0.045, 0.12), white);
    ledRing(this.j4, 0.044, 0.062);
    // J5 wrist roll (about the tool axis)
    this.j5 = new THREE.Group(); this.j4.add(this.j5);
    add(this.j5, cylZ(0.04, 0.04, 0.06), white, 0, 0, 0.05);
    // force/torque sensor ring
    this.ft = add(this.j5, cylZ(0.042, 0.042, 0.014), this.ftMat, 0, 0, 0.087);
    add(this.j5, cylZ(0.038, 0.038, 0.02), dark, 0, 0, 0.104);
    // wrist camera on top
    const wc = new THREE.Group(); wc.position.set(0, 0.048, 0.08); this.j5.add(wc);
    add(wc, new THREE.BoxGeometry(0.05, 0.026, 0.04), dark);
    add(wc, cylZ(0.009, 0.009, 0.01), new THREE.MeshStandardMaterial({ color: 0x050510, metalness: 1, roughness: 0.05 }), 0, 0, 0.022);
    this.wristCam = wc;
    // gripper palm + fingers
    add(this.j5, new THREE.BoxGeometry(0.13, 0.05, 0.035), grey, 0, 0, 0.125);
    this.fingers = [];
    for (const s of [-1, 1]) {
      const f = new THREE.Group(); f.position.set(s * GRIP_OPEN, 0, 0.125); this.j5.add(f);
      add(f, new THREE.BoxGeometry(0.014, 0.05, 0.03), grey, 0, 0, 0.02);
      add(f, new THREE.BoxGeometry(0.01, 0.085, 0.06), dark, -s * 0.004, -0.01, 0.06);
      add(f, new THREE.BoxGeometry(0.003, 0.07, 0.04), new THREE.MeshStandardMaterial({ color: 0x223040, roughness: 0.9 }), -s * 0.01, -0.01, 0.065);
      this.fingers.push({ g: f, s });
    }
    // the grip point (cups attach here)
    this.tool = new THREE.Group(); this.tool.position.z = L3; this.j5.add(this.tool);

    this.pose = { yaw: 0, r: 0.42, y: C + 0.55 };
    this.from = { ...this.pose };
    this.to = { ...this.pose };
    this.t = 1; this.dur = 1; this.lift = 0;
    this.done = true;
    this.grip = 0; this.gripTarget = 0; // 0 open .. 1 closed
    this.roll = 0;
    this.speedScale = 1;
    this.joints = [0, 0, 0, 0, 0, 0];
    this.prevJoints = [0, 0, 0, 0, 0, 0];
    this.jointSpeed = 0; // rad/s, for audio + HUD
    this.toolSpeed = 0;
    this.toolPos = new THREE.Vector3();
    this.prevTool = new THREE.Vector3();
    this.tracking = null;
    this.solve(this.pose);
  }

  /** Start a move to `to` ({yaw, r, y}); lift = extra height at mid-move. */
  moveTo(to, { lift = 0.06, speed = 1 } = {}) {
    this.from = { ...this.pose };
    this.to = { ...to };
    const dy = Math.abs(angleDiff(this.from.yaw, to.yaw)) * 0.55;
    const d = dy + Math.abs(to.r - this.from.r) + Math.abs(to.y - this.from.y);
    // a swing between stations first pulls the cup straight back out of the machine's recess, swings
    // at a shorter reach (clear of every station's front), then pushes it in: like a barista would
    this.retract = Math.abs(angleDiff(this.from.yaw, to.yaw)) > 0.14 ? Math.max(0, Math.min(this.from.r, to.r) - Math.max(0.36, Math.min(this.from.r, to.r) - 0.17)) : 0;
    this.dur = (0.45 + d / 0.62 + (this.retract ? 0.7 : 0)) / speed;
    this.lift = lift;
    this.t = 0;
    this.done = false;
    this.tracking = null;
  }

  /** Follow a target pose smoothly (idle: watch a customer). */
  track(to) { this.tracking = to; this.done = true; }

  update(dt) {
    const k = dt * this.speedScale;
    if (!this.done) {
      this.t = Math.min(1, this.t + k / this.dur);
      const e = smooth(smooth(this.t));
      const a = this.from, b = this.to;
      if (this.retract) {
        const tt = this.t, ph = (t0, t1) => smooth(clamp((tt - t0) / (t1 - t0), 0, 1));
        const rIn = Math.min(a.r, b.r) - this.retract;
        // lift off the drip tray, pull back, swing, push in, then set down: the cup clears each tray lip
        const L = Math.max(this.lift, 0.05);
        this.pose.yaw = a.yaw + angleDiff(a.yaw, b.yaw) * ph(0.3, 0.7);
        this.pose.r = tt < 0.5 ? lerp(a.r, rIn, ph(0.1, 0.35)) : lerp(rIn, b.r, ph(0.65, 0.9));
        this.pose.y = lerp(a.y, b.y, ph(0.3, 0.7)) + L * (tt < 0.5 ? ph(0, 0.12) : 1 - ph(0.9, 1));
      } else {
        this.pose.yaw = a.yaw + angleDiff(a.yaw, b.yaw) * e;
        this.pose.r = lerp(a.r, b.r, e);
        this.pose.y = lerp(a.y, b.y, e) + Math.sin(Math.PI * e) * this.lift;
      }
      if (this.t >= 1) this.done = true;
    } else if (this.tracking) {
      const f = 1 - Math.exp(-k * 1.6);
      this.pose.yaw += angleDiff(this.pose.yaw, this.tracking.yaw) * f;
      this.pose.r = lerp(this.pose.r, this.tracking.r, f);
      this.pose.y = lerp(this.pose.y, this.tracking.y, f);
    }
    this.grip += clamp(this.gripTarget - this.grip, -k * 3, k * 3);
    for (const f of this.fingers) f.g.position.x = f.s * lerp(GRIP_OPEN, GRIP_CLOSED, this.grip);
    this.j5.rotation.z = this.roll;
    this.solve(this.pose);

    let js = 0;
    for (let i = 0; i < 6; i++) { js += Math.abs(this.joints[i] - this.prevJoints[i]); this.prevJoints[i] = this.joints[i]; }
    this.jointSpeed = dt > 0 ? lerp(this.jointSpeed, js / dt, 0.3) : 0;
    this.tool.getWorldPosition(this.toolPos);
    this.toolSpeed = dt > 0 ? lerp(this.toolSpeed, this.toolPos.distanceTo(this.prevTool) / dt, 0.3) : 0;
    this.prevTool.copy(this.toolPos);
  }

  /** Analytic IK for a level, radial tool at pose {yaw, r, y}. */
  solve(p) {
    const wr = p.r - L3;
    const wy = p.y - (C + L0);
    const d = clamp(Math.hypot(wr, wy), 0.06, L1 + L2 - 0.002);
    const q2 = Math.acos(clamp((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1));
    const a1 = Math.atan2(wy, wr) + Math.atan2(L2 * Math.sin(q2), L1 + L2 * Math.cos(q2));
    const a2 = a1 - q2;
    this.j1.rotation.y = p.yaw;
    this.j2.rotation.x = -a1;
    this.j3.rotation.x = q2;
    this.j4.rotation.x = a2;
    this.joints[0] = p.yaw; this.joints[1] = a1; this.joints[2] = q2; this.joints[3] = a2;
    this.joints[4] = this.roll; this.joints[5] = this.grip;
  }

  setLed(hex) { this.ledMat.emissive.setHex(hex); }
}
