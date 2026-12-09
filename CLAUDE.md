# CLAUDE.md

Robot Café 3D: a robotic coffee bar with a sensory-AI stack, for glasses-free 3D (DisplayXR inline-3D SDK);
also runs 2D. Live at https://joehillthunder.github.io/displayxr-robot-cafe/.

## Ground rules

- **Original names only.** The user asked for a demo "mimicking a sensory AI set-up"; the brand on screen is
  the made-up "SENSE·BREW". Don't add real company names, logos or products. The repo is public.
- **No build step.** Plain ES modules; three 0.161 (+ `three/addons/`) and `@displayxr/inline3d` 1.45.1 from
  jsDelivr via the import map in `index.html`. No asset files: everything is procedural.
- **Deploy = push to `main`** (Pages from the main root, `.nojekyll`; the gh token lacks `workflow` scope).
- **No `transmission` materials:** they add a full extra scene pass per eye and reset the viewport inside the
  vision render target (the monitor's RGB half went black).
- Style: 2-space indent, single quotes, `// ── name ───` banners, a header comment per module explaining why.

## Layout

| File | Role |
|---|---|
| `js/main.js` | Boot, toolbar, keys, URL params, attract-mode camera tour |
| `js/game.js` | `Game`: tick order (crowd → safety → barista → arm), `simulate(sec)`, `status()` |
| `js/cafe.js` | Room, island (counter top `C` = 0.9), stations + `STATIONS` poses, `CUBBIES`, gantry, lidars, monitor, kiosk |
| `js/arm.js` | Six-axis arm model + analytic IK (level radial tool), cylindrical moves, idle tracking |
| `js/barista.js` | `MENU`, `ING`, order queue, recipe → step list, dispensing (streams, steam, ice), QA scan, hand-off |
| `js/cup.js` | Paper cup, liquid surface disc, colour mixing, ice, foam + latte art |
| `js/people.js` | `Person` (jointed, walk/reach) and `Crowd` (spawn, kiosk queue, wait spots, pickup, safety intrusion) |
| `js/sensors.js` | Vision camera → wall monitor RT (RGB + depth), 3D detection boxes/labels, LiDAR, safety SSM |
| `js/tracker.js` | Person tracking: per-person data cards (track ID, state, range, motion, pose/gaze, order ETA), skeleton, gaze ray, trail, floor ring; HUD track list. Modes full/compact/off (L) |
| `js/camera.js` | Orbit / gripper / vision / customer cameras; sets `stage.focusDist` |
| `js/hud.js` | Sensor readouts, joints, event log, menu, queue, stage timeline, toasts |
| `js/audio.js` | Web Audio synth: servo, grinder, pump, steam, pours, chime, alarm |
| `js/stage.js` | DisplayXR stage (attach-pattern camera rig, per-eye bloom), from Sunset Shores |

## Conventions

- Poses are `{ yaw, r, y }`: yaw from +z toward +x, `r` horizontal reach from the arm axis, `y` world height
  of the grip point. Customers are on +z.
- Layers: 0 world, 1 AI overlays (boxes, labels), 2 sensor gizmos (LiDAR, frustum), 3 the wall monitor
  (the vision camera never renders it). `stage.setLayers()` toggles 1/2 for Sensor view.
- Steps never use timers or promises, so `simulate()` is deterministic.

## Testing

Serve the folder and drive headless Chrome over CDP (portable Node; see the shot.mjs recipe in
the Sunset Shores repo notes). Software GL is slow, so drive logic with `cafe.game.simulate(sec)` and read
`cafe.game.status()`.

- Soak: `?auto&quality=low`, `simulate(60)` × 6 → about 2 drinks a minute, queue ≤ 3, no exceptions.
- Safety: `cafe.game.crowd.intrude()` then `simulate(0.2)` × 40 → `SLOW` (or `STOP` near the gripper), then `CLEAR`.
- Tracking: `simulate(90).tracks` lists `TRK-nnn name range state` for every person; cycle `cafe.game.tracker.cycle()`.
- Monitor: orbit target `(-2.45, 1.85, -2.15)`, both halves (RGB, depth) must be non-black.

## Performance (measured on the Leia panel, DisplayXR Browser)

- **No CSS `backdrop-filter`** on HUD panels: blurring over the full woven canvas held the panel at ~27 fps.
  Without it: 60 fps woven, labels on full. Use an opaque-enough `--glass` (.86) instead.
