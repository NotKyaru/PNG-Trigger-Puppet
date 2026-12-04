# PNG-Trigger Puppet

An animated PNG model for streamers of shooter games. It reacts to your keyboard and mouse while you play
(reload, aim, fire, mouse lean, plus any poses you define), to your microphone like a PNGTuber (mouth while
talking, a hop when you start, blinking, costumes) and shows in OBS as a Browser Source.

## Use

Run `PNGTriggerPuppet.exe`. The control panel opens in its own window; closing it keeps the model running in the
tray (double-click the tray icon to reopen, Quit in its menu to exit). `--minimized` starts in the tray only.

In OBS add a Browser Source with `http://localhost:8765/`. It updates by itself when you save.

A fresh install starts with no model: the main screen offers to open one (a layered .psd, pictures, a .puppet or
a PNGTuber Plus .save). The window opens on the simple screens:

- **Main screen**: the model as OBS shows it, menus on the left (Model, Keys, Mic, Moves, OBS) and **Try it** buttons.
- **Edit model**: click a part to say how it moves, when it shows (mouths, eyes, muzzle flash) and front or back.
- **Guide**: the same, one part at a time with a picture of each, including where swinging parts hang from.
  It opens by itself after importing a PSD or making a model from pictures.

The **Advanced** switch in the header shows every tool instead: the panel below and the Rig editor.

The Advanced panel shows live input, the microphone (on/off, which one, the level that counts as talking, and how high the
model hops when you start talking; Save switches it on, nothing is recorded), the OBS link, the model library, keybinds and an image per pose.
**RIG** in the header switches the same window to the Rig editor (same edits, same Save):

It has three modes (the switch above the canvas):

- **Build**: place parts and say how they move.
  - **Parts** (left): every image part as a tree, since children follow their parent. Tick the poses each part
    shows in (the header picks the pose you edit); drag a row onto another to reparent it. The number is the
    stack order (higher draws in front), independent of the parent. The eye hides a part and the lock stops it
    being grabbed, while editing only (H and L). **+ Part** adds an image, **+ Pose** copies the current pose
    (`reload`/`aim` get their usual rule; any other name becomes a costume: bind `costume-<pose>` under Keybinds,
    pressing it switches to that pose until another costume key, and reload/aim/fire still play over it). **Update art from PSD…** takes a newer version of the PSD the model
    came from: layers match parts by their group and layer names, get the new pixels and the position in the file
    (pivots stay on the same spot), new layers become parts in front, parts not in the PSD stay. It saves.
  - **Canvas**: click a part to select it (see-through, locked and hidden parts don't count; Alt+click picks
    the one behind). Tools: **Move** (V, Shift = one axis), **Rotate** (R, drag anywhere, Shift = 15° steps),
    **Scale** (S, around the pivot, Shift = 0.1 steps), **Pivot** (P). The round handle rotates and the square
    one scales with any tool. Arrows nudge, the wheel zooms, drag empty space or middle-drag to pan.
    **Shake** pushes the springy parts so you can watch them settle; **Speed** slows everything to ½× or ¼×.
  - **Settings** (right): name, what it follows, and **Moves like**: None, Hair, Chain, Tail, Cloth, Bouncy or
    Wobble, with an **Amount**. These fill in the physics fields; the file has no preset of its own, so a part
    reads as "custom" once fine-tuned. Folded below: **Fine-tune physics** (follow-through, springiness, tilt
    from trailing sideways and up/down (the talk hop) and its limit, squash, wobble, stay attached at the pivot), **Placement** (position, rotation, scale, stack
    order, pivot), **Visibility** (hotkey, only while an action is held, only while talking or quiet, only while
    the eyes are open or blinking: the whole model blinks at once, mask its children), **Reacts to**
    (extra lean and recoil, ignore the bounce) and **Drawings**: the images a part can switch between (open and
    closed hand, blink). Add one from a file, or turn another part (a layer drawn separately in the PSD) into a
    drawing where it is now; **Blinks now and then** closes it every 2 to 6 s (drawing 1 open, the others the
    eye closing, in order), **Cycle** flips through them on its own.
- **Animate**: pick a state on the right (`reload` plays once, hold states loop) and its length; play or
  scrub under the canvas, step a frame (, and .) or jump between keys (Shift+, and Shift+.). Click a key to go
  there, Shift+click picks several, drag picked keys along the track to move them in time, Delete removes them.
  **Onion skin** shows the model faintly at the keys before (red) and after (green) the playhead. Dragging, rotating and nudging a part sets a key at the playhead; the fields on the
  right set exact offsets and opacity, and **Drawing** switches a part with several drawings from that key on.
  Parts ease between keys and start and end at rest unless keyed there; **To next key** on a key makes the move
  linear, speed up, slow down or hold then jump.
  Children follow their parent's keys. **+ Idle extra** adds an animation (a glance, a fidget) the model plays by
  itself about every N seconds while idle, never during reload, aim or fire.
- **Test**: the canvas alone, with Reload / Hold aim / Talk / Fire and the costume and hotkey buttons (drag to fake mouse movement) or your live
  keyboard and mouse.

**↶ ↷** in the header (Ctrl+Z, Ctrl+Y) undo and redo any edit, in the panel too.

**Poses & rules** (in the panel): rename, delete or make a pose a costume; the rules top to bottom (the first one
that is on wins, drag ⠿ or ↑↓ to reorder): what starts each one (a held key, a key that plays it once, a costume
key, now and then, or nothing else going on), its action and key, length or linger, recoil, bob, lean, and which pose
it shows in each costume (a maid reload while the maid costume is on). **+ Rule** adds one.

Data lives in `%APPDATA%\PNGTriggerPuppet` (tray menu → Open models folder):

| Path | What |
|---|---|
| `models\<id>\` | a model: `model.json` + its images. Export/import as one `.puppet` file. |
| `profiles\<id>.json` | keybinds, mouse sensitivity, fire rate |
| `settings.json` | which model and profile are active, and the light or dark theme |
| `host.log` | errors, for bug reports |

### A new model from loose PNGs

**New from PNGs…** takes several images (Ctrl+A in the folder): each becomes a part, stacked in file-name order
(the first is at the back). Images all the same size are full-canvas layers and stay where they are drawn; others
are centred to drag into place. Names like `mouth_open`, `mouth_closed`, `blink`, `eyes_closed` make parts
that follow the microphone and the blink; what it guessed is listed before the model is made.

### Importing a PNGTuber Plus model

**Import model…** also takes a PNGTuber Plus `.save` (one saved with its images inside, as recent versions do).
The parts, their parents, places and stack order, drag, wobble, rotational drag, squash, ignore bounce, clipping,
sprite sheets (cut into drawings), "show while talking / blinking" and the costumes 1 to 10 (poses `costume-N`
with keys `costume-N` to bind) carry over, then the keyboard and mouse tracking works on top: add a `reload` or
`aim` pose with **+ Pose**. Motion is converted from PNGTuber Plus's per-frame numbers, so it is close, not
identical; parts swing with the hop as there, and with the sideways lean too.

### Importing a PSD

**Import model…** also takes a layered `.psd` (Photoshop, Clip Studio, Krita, Procreate, Photopea):

- Each top-level group becomes a pose. Name them `idle`, `reload` and `aim` to get the usual pose rules.
  A file without groups becomes a single `idle` pose.
- Each layer inside a group becomes a sprite shown in that pose, cropped to the layer and placed where it is
  in the file, stacked bottom to top (sub-groups are flattened; opacity is kept). Hidden layers are skipped;
  hidden pose groups are still imported. A single group named anything else (`Folder 1`) becomes `idle`.
- Not drawn, with a warning before importing: layer effects (merge them first), blend modes other than Normal,
  clipping masks, layer masks (apply them first), adjustment layers. 8 bits per channel only, up to 8000×8000 px.

The conversion runs inside the panel (`apps/web/src/model/psd.ts`, `apps/web/src/editor/psdImport.ts`) and
hands the host an ordinary `.puppet`.

## File formats

Both files carry `"format"` and `"version"`; the app validates them and reads the current version only
(`apps/web/src/model/format.ts`).

- **Model** (`png-trigger-puppet/model`, version 3): `canvas` (art size), `poses` (names), `sprites` (`id`, `images` =
  drawings `[{src, dx, dy}]` (offset from the first, in image px), `parent`, `at` = first drawing's top-left in canvas
  px, `origin` = pivot, `rot`, `scale`, `z`, `show` = poses, `while`, `toggle`, `mask`, `fps` = cycle drawings, `blink`, `talk` (`talking`/`quiet`), `eyes` (`open`/`closed`), physics `drag`/`spring`/`rotDrag`/`rotDragY`/`rotLimit`/`squash`/`wobble`, `lean`, `recoil`,
  `ignoreBounce`, `pin`), `states` (pose rules, first active wins: `action`, `mode` hold/press/switch (switch = a costume), `durationMs`, `lingerMs`, `recoil`, `bob`, `lean`,
  `costumes` (costume id → pose shown instead), and `keys`: sprite id → `[{t ms, x, y, rot, a, img?, ease?}]` offsets
  from rest, eased (`ease`: linear/in/out/step, else smooth); `img` switches the drawing; `every` = seconds, for an idle extra without an action),
  `motion` (lean amounts, `talkBounce` = hop in px when you start talking), `mirror`.
- **Profile** (`png-trigger-puppet/profile`): `keys` (action → Windows key code), `mouseSens`, `fireIntervalMs`,
  `mic` (`on`, `device` = name, none for the Windows default, `threshold` 0..100 = -60..0 dB).
  The action named `fire` shoots.

## Develop

Needs the .NET 8 SDK and Node.js.

```powershell
cd apps/web; npm install; npm run dev     # rebuilds the pages on every change (into apps/web/dist)
# editor.html?debug exposes the Rig canvas's last frame as window.rigFrame; /?debug shows state and input
dotnet run --project apps/host -- --web apps/web/dist   # app serving those pages; DevTools enabled
cd apps/web; npm test; npm run check      # unit tests, type check
.\build.ps1                               # everything: tests, check, pages, PNGTriggerPuppet.exe (here)
.\release.ps1                             # build.ps1, then release\PNGTriggerPuppet-<version>.zip (exe + "Read me first.txt") to send
.\PNGTriggerPuppet.exe --data <empty folder>      # a test copy with its own data (empty = a fresh install)
.\tests\smoke.ps1                         # end-to-end checks against the running app (use a test copy: it imports and deletes models)
```

## Layout

| Path | What |
|---|---|
| `apps/host` | .NET 8 app: tray, app window (WebView2), raw keyboard/mouse input, microphone level, key → action mapping, local server, storage |
| `apps/web/src/engine` | the animation engine: pose rules and all motion. Pure TypeScript, unit-tested |
| `apps/web/src/model` | file formats: types, validation, PSD / PNGTuber Plus / PNG conversion. Unit-tested |
| `apps/web/src/render` | draws a model with WebGL (PixiJS): used by the OBS page, the preview and the Rig editor |
| `apps/web/src/overlay` | the model page OBS shows (also the panel's live preview) |
| `apps/web/src/editor` | the control panel (Svelte): `editor/simple` the basic screens (main screen, Edit model, Guide), `editor/panels` the Advanced panel, `editor/rig` the Rig editor, `Help.svelte` the Advanced guide |
| `apps/web/src/test` | test data: a real model's rig (`meddy.model.json`, no artwork) the unit tests read |
| `models/` | your own model files, kept out of the repository (artwork belongs to its artists); a fresh install starts with no model |
| `profiles/default.json` | default keybinds, baked into the .exe |
| `tests/smoke.ps1` | end-to-end checks |

Pages only receive actions, mouse movement and the microphone level, never raw keystrokes or sound. The one exception is rebinding,
which asks the host for a single key press.
