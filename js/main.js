// Boot: stage, game, toolbar and keys.
//
// URL params: ?auto (attract mode: slow orbit + camera tour), ?mono (force 2D), ?depth=0..2,
// ?quality=high|medium|low, ?seed=n, ?skip=sec (fast-forward), ?nocustomers, ?cam=orbit|arm|vision|customer,
// ?labels=full|compact|off (person data labels)

import { Stage } from './stage.js';
import { Game } from './game.js';
import { Audio } from './audio.js';
import { CAM_MODES, CAM_NAMES } from './camera.js';
import { loadCafeModels } from './models.js';

const P = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);

const stage = new Stage($('scene'));
const audio = new Audio();
const quality = P.get('quality') || localStorage.getItem('cafe.quality') || 'high';
const game = new Game(stage, audio, {
  quality,
  seed: P.has('seed') ? parseInt(P.get('seed'), 10) : 7,
  autoCustomers: !P.has('nocustomers'),
});
window.cafe = { game, stage, audio };
// Tripo models replace the procedural stand-ins once loaded (?nomodels keeps the procedural café)
game.ready = P.has('nomodels') ? Promise.resolve([]) : loadCafeModels(game);

game.order = (id) => {
  game.youCount = (game.youCount || 0) + 1;
  const p = game.crowd.spawn({ drink: id, you: true, shirt: 0xff7a2f, name: game.youCount > 1 ? `You ${game.youCount}` : 'You' });
  game.hud.toast(`🙋 You ordered a ${game.menu[id].name}: watch the kiosk`, 'good');
  return p;
};

// ── toolbar ──
const SPEEDS = [1, 2, 4];
const actions = {
  sensors() { game.setSensorView(!game.sensorView); $('b-sensors').classList.toggle('on', game.sensorView); game.hud.toast(game.sensorView ? '👁 Sensor view on: detections, LiDAR, camera frustum' : 'Sensor view off'); },
  cam() { const n = game.camera.cycle(); $('b-cam').textContent = '🎥 ' + n; },
  speed() { game.timeScale = SPEEDS[(SPEEDS.indexOf(game.timeScale) + 1) % SPEEDS.length]; $('b-speed').textContent = '⏩ ' + game.timeScale + '×'; },
  safety() { game.crowd.intrude(); },
  labels() { const m = game.tracker.cycle(); $('b-labels').textContent = '🏷 Labels: ' + m; $('b-labels').classList.toggle('on', m !== 'off'); game.hud.toast(m === 'off' ? 'Person data labels off' : `🏷 Person data labels: ${m}`); },
  auto() { game.autoCustomers = !game.autoCustomers; $('b-auto').classList.toggle('on', game.autoCustomers); game.hud.toast(game.autoCustomers ? 'Walk-in customers on' : 'Walk-in customers off: order from the menu'); },
  hud() { document.body.classList.toggle('nohud'); },
  async stereo() { const ok = await stage.setStereo(!stage.stereo); if (!ok) game.hud.toast('3D needs the DisplayXR browser and a 3D display', 'warn'); },
  pause() { game.paused = !game.paused; game.hud.toast(game.paused ? '⏸ Paused' : '▶ Running'); },
};
$('b-sensors').onclick = actions.sensors;
$('b-cam').onclick = actions.cam;
$('b-speed').onclick = actions.speed;
$('b-safety').onclick = actions.safety;
$('b-labels').onclick = actions.labels;
$('b-auto').onclick = actions.auto;
$('b-3d').onclick = actions.stereo;
$('b-hud').onclick = actions.hud;
$('rng-depth').oninput = (e) => stage.setDepth(parseFloat(e.target.value));
$('sel-quality').value = quality;
$('sel-quality').onchange = (e) => { localStorage.setItem('cafe.quality', e.target.value); location.reload(); };
$('b-start').onclick = () => { audio.start(); $('intro').classList.add('hidden'); };
addEventListener('pointerdown', () => audio.start(), { once: true });
addEventListener('keydown', (e) => {
  audio.start();
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  const k = e.key.toLowerCase();
  if (k === 'v') actions.sensors();
  else if (k === 'c') actions.cam();
  else if (k === 'f') actions.speed();
  else if (k === 's') actions.safety();
  else if (k === 'l') actions.labels();
  else if (k === 'h') actions.hud();
  else if (k === ' ') { e.preventDefault(); actions.pause(); }
  else if (k === 'enter' || k === 'escape') $('intro').classList.add('hidden');
  else if (/^[1-8]$/.test(k)) game.order(game.menuIds[+k - 1]);
});

// ── attract mode: camera tour ──
if (P.has('auto')) {
  $('intro').classList.add('hidden');
  game.camera.autoOrbit = true;
  let i = 0;
  setInterval(() => {
    if (game.camera.userT < 20) return;
    i = (i + 1) % CAM_MODES.length;
    game.camera.setMode(CAM_MODES[i]);
    $('b-cam').textContent = '🎥 ' + CAM_NAMES[CAM_MODES[i]];
  }, 16000);
}
if (P.has('cam')) game.camera.setMode(P.get('cam'));
if (P.has('labels')) { game.tracker.setMode(P.get('labels')); $('b-labels').textContent = '🏷 Labels: ' + game.tracker.mode; }
if (P.has('depth')) stage.setDepth(parseFloat(P.get('depth')));
if (P.has('skip')) game.simulate(parseFloat(P.get('skip')));

stage.onTick = (dt) => game.update(dt);

(async () => {
  if (P.has('mono')) stage.monoLoop();
  else {
    const r = await stage.start();
    $('mode').textContent = r.woven ? '3D' : '2D';
    stage.onModeChange = (on) => { $('mode').textContent = on ? '3D' : '2D'; };
    r.firstWoven?.then?.((w) => console.info('[cafe] firstWoven', JSON.stringify(w)));
  }
  $('loading').classList.add('hidden');
})().catch((e) => {
  console.error(e);
  $('loading').textContent = 'Failed to start: ' + e.message;
});
