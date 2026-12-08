// The café simulation: owns the scene pieces and steps them in a fixed order each tick.
// Vision, the person tracker (tracker.js: per-person data labels) and the monitor run per frame.
// Order per tick: customers move (hands update) → safety reads them and sets the arm's speed →
// the barista advances its step → the arm moves. Vision, lidar and the monitor run once per
// rendered frame. simulate(sec) fast-forwards deterministically (used by tests and ?skip=).

import { buildCafe, drawKiosk, CUBBIES } from './cafe.js';
import { Arm } from './arm.js';
import { Barista, MENU } from './barista.js';
import { Crowd } from './people.js';
import { Sensors } from './sensors.js';
import { Tracker } from './tracker.js';
import { CameraRig } from './camera.js';
import { Hud } from './hud.js';

export class Game {
  constructor(stage, audio, opts) {
    this.stage = stage;
    this.scene = stage.scene;
    this.audio = audio;
    this.opts = opts;
    this.seed = opts.seed;
    this.clock = 0;
    this.timeScale = 1;
    this.paused = false;
    this.autoCustomers = opts.autoCustomers;
    this.menu = MENU;
    this.menuIds = Object.keys(MENU);
    this.cafe = buildCafe(stage, Object.values(MENU), opts.quality);
    drawKiosk(this.cafe.kiosk, null);
    this.arm = new Arm(this.scene);
    this.hud = new Hud(this);
    this.barista = new Barista(this);
    this.crowd = new Crowd(this);
    this.sensors = new Sensors(this);
    this.tracker = new Tracker(this);
    this.camera = new CameraRig(this, stage.canvas);
    this.sensorView = true;
    this.setPost(opts.quality);
  }

  setPost(q) {
    this.stage.post = q === 'low' ? null : { enabled: true, samples: q === 'high' ? 4 : 0, strength: 0.3, radius: 0.45, threshold: 1.1, grade: q === 'high' };
    this.stage.maxEyeW = q === 'low' ? 1600 : q === 'medium' ? 2048 : 2560;
    this.stage.sizeToCanvas();
  }

  setSensorView(on) {
    this.sensorView = on;
    this.stage.setLayers({ overlay: on, gizmo: on });
  }

  update(dt) {
    if (!this.paused) {
      const sdt = dt * this.timeScale;
      const n = Math.max(1, Math.ceil(sdt / (1 / 30)));
      for (let i = 0; i < n; i++) this.tick(sdt / n);
      this.sensors.update(dt);
      this.tracker.update(dt);
    }
    this.camera.update(dt);
    this.audio.update(this.arm.jointSpeed, this.arm.speedScale);
    this.hud.update(dt);
  }

  tick(dt) {
    this.clock += dt;
    this.crowd.update(dt);
    this.sensors.updateSafety(dt);
    this.barista.update(dt);
    this.arm.update(dt);
  }

  /** Fast-forward `sec` seconds of café time (tests, ?skip=). */
  simulate(sec, step = 1 / 30) {
    for (let t = 0; t < sec; t += step) this.tick(step);
    this.sensors.update(step);
    this.tracker.update(step);
    this.hud.update(1);
    return this.status();
  }

  /** A compact state summary (tests over CDP). */
  status() {
    const b = this.barista;
    return {
      clock: +this.clock.toFixed(1),
      served: b.served,
      current: b.current ? `${b.current.id} ${b.current.drink} step ${b.si}/${b.steps.length} ${b.stepLabel}` : null,
      queue: b.queue.map((o) => o.id + ':' + o.drink),
      people: this.crowd.list.map((p) => `${p.name}:${p.state}`),
      tracks: this.tracker.list().map((t) => `${t.id} ${t.name} ${t.range.toFixed(2)}m ${t.state}`),
      safety: `${this.sensors.safety.state} ${this.sensors.safety.scale.toFixed(2)} ${this.sensors.safety.reason}`,
      tool: this.arm.toolPos.toArray().map((v) => +v.toFixed(3)),
      cubbies: CUBBIES.map((c) => (c.order ? `${c.order.id}${c.cup ? '*' : ''}` : '-')).join(' '),
    };
  }
}
