// The HTML overlay: live sensor readouts (left), the menu and order queue (right), the current
// drink's stage timeline (bottom) and toasts. Text refreshes ~8 times a second; toasts at once.

import { MENU } from './barista.js';

const $ = (id) => document.getElementById(id);
const deg = (r) => Math.round((r * 180) / Math.PI);

export class Hud {
  constructor(game) {
    this.game = game;
    this.t = 0;
    const menu = $('menu');
    for (const [id, m] of Object.entries(MENU)) {
      const b = document.createElement('button');
      b.className = 'drink';
      b.innerHTML = `<b>${m.name}</b><span>$${m.price.toFixed(2)}</span><small>${m.desc}</small>`;
      b.onclick = () => { game.audio.start(); game.order(id); };
      menu.appendChild(b);
    }
    this.joints = $('r-joints');
    this.joints.innerHTML = ['J1 base', 'J2 shoulder', 'J3 elbow', 'J4 wrist', 'J5 roll', 'J6 grip'].map((n, i) =>
      `<div class="j"><span>${n}</span><div class="bar"><i id="j${i}"></i></div><em id="jv${i}"></em></div>`).join('');
  }

  toast(text, kind = 'info') {
    const box = $('toasts');
    const d = document.createElement('div');
    d.className = 'toast ' + kind;
    d.textContent = text;
    box.prepend(d);
    while (box.children.length > 4) box.lastChild.remove();
    setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 500); }, 4200);
  }

  update(dt) {
    this.t += dt;
    if (this.t < 0.12) return;
    this.t = 0;
    const g = this.game, s = g.sensors, b = g.barista, a = g.arm, R = s.read;
    $('r-vision').textContent = `${R.objects} objects · ${R.ms.toFixed(1)} ms · 30 fps`;
    $('r-lidar').textContent = `${R.points} pts · ${R.people} people${R.nearest < 9 ? ` · nearest ${R.nearest.toFixed(2)} m` : ''}`;
    $('r-ft').textContent = `Fz ${b.load.toFixed(2)} N · grip ${b.gripForce.toFixed(1)} N`;
    $('ft-bar').style.width = Math.min(100, (b.load / 4) * 100) + '%';
    $('r-flow').textContent = b.flow > 0.5 ? `${b.flow.toFixed(1)} ml/s` : '—';
    $('r-temp').textContent = b.liquidTemp != null && b.cup ? `${Math.round(b.cup.temp)}°C in cup` : '—';
    const sf = s.safety;
    const badge = $('r-safety');
    badge.textContent = sf.state;
    badge.className = 'badge ' + sf.state.toLowerCase();
    $('r-reason').textContent = sf.reason;
    $('r-speed').style.width = Math.round(sf.scale * 100) + '%';
    $('r-speedv').textContent = Math.round(sf.scale * 100) + '%';
    const J = a.joints;
    const vals = [J[0], J[1], J[2], J[3], a.roll, a.grip];
    vals.forEach((v, i) => {
      const pct = i === 5 ? v * 100 : 50 + (deg(v) / 180) * 50;
      $('j' + i).style.width = Math.max(2, Math.min(100, pct)) + '%';
      $('jv' + i).textContent = i === 5 ? (v > 0.5 ? 'closed' : 'open') : deg(v) + '°';
    });
    $('log').innerHTML = s.events.map((e) => `<li>${e}</li>`).join('');
    const tr = g.tracker.list();
    $('tracks').innerHTML = tr.map((t) => `<li><i style="background:#${t.riskC.toString(16).padStart(6, '0')}"></i><b>${t.id}</b><span>${t.name} · ${t.state}</span><em>${t.range.toFixed(2)} m</em></li>`).join('') || '<li class="empty">No one in view</li>';

    // order + timeline
    const o = b.current;
    if (o) {
      $('order-title').textContent = `#${o.id} · ${MENU[o.drink].name} for ${o.person.name}`;
      const st = b.steps[b.si]?.stage ?? 0;
      $('stages').innerHTML = o.stages.map((n, i) => `<span class="${i < st ? 'done' : i === st ? 'now' : ''}">${i < st ? '✓ ' : ''}${n}</span>`).join('<i>›</i>');
    } else {
      $('order-title').textContent = 'Waiting for an order';
      $('stages').innerHTML = '';
    }
    $('step').textContent = b.stepLabel + (sf.scale < 0.98 ? `  ·  ${sf.state === 'STOP' ? 'paused for safety' : `slowed to ${Math.round(sf.scale * 100)}%`}` : '');
    // queue
    const rows = [];
    if (o) rows.push(`<li class="making">#${o.id} ${MENU[o.drink].name} · ${o.person.name}<em>making</em></li>`);
    for (const q of b.queue) rows.push(`<li>#${q.id} ${MENU[q.drink].name} · ${q.person.name}<em>queued</em></li>`);
    for (const p of g.crowd.list) if (p.order?.status === 'ready' && p.state !== 'leave') rows.push(`<li class="ready">#${p.order.id} ${MENU[p.drink].name} · ${p.name}<em>ready · pickup ${p.cubby.i + 1}</em></li>`);
    for (const p of g.crowd.kioskQueue) rows.push(`<li class="kiosk">${p.name}<em>${p.state === 'ordering' ? 'ordering…' : 'in line'}</em></li>`);
    $('queue').innerHTML = rows.join('') || '<li class="empty">No orders yet — pick a drink above</li>';
    $('stats').textContent = `${b.served} served · avg ${b.avgTime ? Math.round(b.avgTime) + ' s' : '—'} per drink · ${g.timeScale}× speed`;
  }
}
