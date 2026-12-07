// Camera modes: orbit the bar (drag / wheel / pinch), a close-up that follows the gripper, the
// robot's own vision camera, and a customer's eye view from the waiting area. Each mode sets
// stage.focusDist to the distance of what it frames, so that thing sits on the 3D display's glass.

import * as THREE from 'three';
import { clamp, lerp } from './util.js';
import { C } from './cafe.js';

export const CAM_MODES = ['orbit', 'arm', 'vision', 'customer'];
export const CAM_NAMES = { orbit: 'Orbit', arm: 'Gripper close-up', vision: 'Robot vision camera', customer: 'Customer view' };

export class CameraRig {
  constructor(game, canvas) {
    this.game = game;
    this.mode = 'orbit';
    this.yaw = 0.12; this.pitch = 0.6; this.dist = 3.7;
    this.target = new THREE.Vector3(0, C + 0.2, 0.35);
    this.armTarget = new THREE.Vector3();
    this.autoOrbit = false;
    this.userT = 99;
    let drag = null;
    const pts = new Map();
    canvas.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, [e.clientX, e.clientY]); drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointerup', (e) => { pts.delete(e.pointerId); drag = null; });
    canvas.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); drag = null; });
    canvas.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d0 = Math.hypot(a[0] - b[0], a[1] - b[1]);
        pts.set(e.pointerId, [e.clientX, e.clientY]);
        const [c, d] = [...pts.values()];
        const d1 = Math.hypot(c[0] - d[0], c[1] - d[1]);
        if (d0 > 0) this.dist = clamp(this.dist * (d0 / d1), 1.2, 7);
        return;
      }
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (!drag) return;
      const dx = e.clientX - drag[0], dy = e.clientY - drag[1];
      drag = [e.clientX, e.clientY];
      if (this.mode !== 'orbit') this.setMode('orbit');
      this.yaw -= dx * 0.005;
      this.pitch = clamp(this.pitch + dy * 0.004, 0.05, 1.2);
      this.userT = 0;
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.mode !== 'orbit') this.setMode('orbit');
      this.dist = clamp(this.dist * Math.exp(e.deltaY * 0.001), 1.2, 7);
      this.userT = 0;
    }, { passive: false });
  }

  setMode(m) {
    this.mode = m;
    const cam = this.game.stage.cam;
    cam.fov = m === 'vision' ? this.game.sensors.visionCam.fov : m === 'arm' ? 42 : 50;
    cam.updateProjectionMatrix();
  }

  cycle() {
    this.setMode(CAM_MODES[(CAM_MODES.indexOf(this.mode) + 1) % CAM_MODES.length]);
    return CAM_NAMES[this.mode];
  }

  update(dt) {
    const g = this.game, cam = g.stage.cam;
    this.userT += dt;
    if (this.autoOrbit && this.userT > 6 && this.mode === 'orbit') this.yaw += dt * 0.06 * Math.cos(g.clock * 0.05);
    if (this.mode === 'orbit') {
      const p = this.target;
      cam.position.set(p.x + Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist, p.y + Math.sin(this.pitch) * this.dist, p.z + Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist);
      cam.lookAt(p);
      g.stage.focusDist = this.dist;
    } else if (this.mode === 'arm') {
      if (this.armTarget.distanceTo(g.arm.toolPos) > 0.8) this.armTarget.copy(g.arm.toolPos);
      this.armTarget.lerp(g.arm.toolPos, Math.min(1, dt * 3));
      const t = this.armTarget;
      // a three-quarter side view of the gripper, swinging with the arm's yaw but lagging it
      this.armYaw = this.armYaw == null ? g.arm.pose.yaw : this.armYaw + Math.atan2(Math.sin(g.arm.pose.yaw - this.armYaw), Math.cos(g.arm.pose.yaw - this.armYaw)) * Math.min(1, dt * 1.5);
      const a = this.armYaw + 1.25, R = 0.34;
      const want = new THREE.Vector3(Math.sin(a) * R, t.y + 0.6, Math.cos(a) * R);
      if (cam.position.distanceTo(want) > 1.5) cam.position.copy(want);
      cam.position.lerp(want, Math.min(1, dt * 2.5));
      cam.lookAt(t);
      g.stage.focusDist = cam.position.distanceTo(t);
    } else if (this.mode === 'vision') {
      const v = g.sensors.visionCam;
      cam.position.copy(v.position); cam.quaternion.copy(v.quaternion);
      g.stage.focusDist = 1.9;
    } else {
      cam.position.set(0.25, 1.62, 3.0);
      cam.lookAt(lerp(0, g.arm.toolPos.x, 0.5), C + 0.25, 0);
      g.stage.focusDist = 3.0;
    }
  }
}
