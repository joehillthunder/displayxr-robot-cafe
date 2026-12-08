# Robot Café 3D

A robotic coffee bar for glasses-free 3D (DisplayXR inline-3D SDK) that also runs in 2D in any browser.
A six-axis collaborative arm makes and serves coffee while a **sensory-AI stack** watches the room.

**Open:** https://joehillthunder.github.io/displayxr-robot-cafe/ · **Attract mode:** add `?auto`

- **The arm** fetches a cup from the dispenser, pulls espresso (grind → shot), adds hot water, steamed milk
  with a latte-art wiggle, syrups or ice + cold brew, checks the drink under the **vision QA** ring light,
  and places it in one of three pickup cubbies with the customer's name lit up.
- **Customers** walk in, order at the face + voice kiosk, wait, then pick up their drink. Order yourself
  from the menu (keys 1–8): you are the orange customer.
- **Sensory AI**, shown in the room and on the HUD:
  - Vision: a gantry RGB-D camera. Its live feed (RGB + detections | turbo depth map) plays on the wall
    monitor, and the same detections float in 3D as labelled boxes around people, hands, cups and the gripper.
  - LiDAR: two pucks on the front corners; hits on people glow orange.
  - Person tracking: every customer gets a track (`TRK-007`) with a floating data card: state, range to the
    gripper and zone, speed and heading or dwell time, pose and gaze, and their order with an ETA. A pose
    skeleton, gaze ray, floor ring (green → amber → red with proximity), trajectory trail and predicted
    path are drawn around them, and the HUD lists the live tracks. `L` cycles full / compact / off.
  - Force/torque: the wrist sensor reads the cup's weight as it fills; grip force; flow and temperature.
  - Safety: speed-and-separation monitoring. The arm slows as people come close, slows to 20% when a hand
    enters the work area or breaks a cubby's light curtain, and does a protective stop when a hand is near the
    gripper. The counter ring and the arm's LEDs go green → amber → red.
- Cameras: orbit, gripper close-up, the robot's vision camera, a customer's view.

Everything is original and procedural: no model, texture or audio files. "SENSE·BREW" is a made-up name.

## Controls

| | |
|---|---|
| 1–8 / menu | Order a drink |
| V | Sensor view on/off (3D detections, LiDAR, camera frustum) |
| C | Camera: orbit → gripper → robot vision → customer |
| S | Safety test: a waiting customer reaches over the counter |
| L | Person data labels: full → compact → off |
| F | Speed 1× / 2× / 4× |
| Space | Pause · H hide HUD · drag / wheel / pinch to orbit |

URL params: `?auto`, `?mono`, `?depth=0..2`, `?quality=high|medium|low`, `?cam=orbit|arm|vision|customer`,
`?labels=full|compact|off`, `?skip=sec` (fast-forward), `?nocustomers`, `?seed=n`.
