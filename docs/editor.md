# Editor guide

The app opens on the simple screens. The **Advanced** switch in the header shows every tool instead: the
Advanced panel and the Rig editor. Both work on the same model, with one Save and one undo history
(**↶ ↷**, Ctrl+Z / Ctrl+Y). With the panel open twice (the app's window and a browser tab), Save refuses when the
other one has since switched to another model or profile, or saved the same one: reload to see what it did.

For a step-by-step setup and answers to common problems, open **Help** inside the app (**HELP** in the header with
Advanced on).

## Simple screens

- **Main screen**: the model as OBS shows it, menus on the left (Model, Keys, Mic, Moves, OBS) and **Try it**
  buttons to test reload, aim, fire and talking without a game. **Keys** lists only the keys this model uses; a key
  that also does something else gets a warning, as one press does all of them. **Moves** has **How alive it
  looks**: Calm keeps the plain motion; Normal and Lively add deeper breathing, glances (for a head that turns in
  3D), a mouth that opens with your voice, a body that follows the head a moment later, pupils and brows that move
  on their own and parts shown by a hotkey that fade in and out. **Blinking** (for models with open and closed eyes)
  picks a quick swap or a soft close.
- **Edit model**: click a part to choose how it moves, when it shows (mouths, eyes, muzzle flash) and whether it
  sits in front or behind. Swinging parts can be **Stiff** or **Bendy** (bending along their length; Hair, Tail
  and Cloth start bendy). One part can be the **head**, which turns in 3D with the mouse, as a **Flat** card or a
  **Round** shape (new heads start round: the face moves more than the outline): making it the head
  brings the parts drawn on it along, and each of them gets **Where on the head is it?** (Not on it, Behind, Level,
  Face, In front), guessed from its name and whether it is drawn in front of the head. **Face part** makes a part
  **Pupils** (they look where the head looks, a step ahead of it, and dart around; picked inside the open eyes drawn
  around them, which then clip them) or **Brows** (they lift with a louder voice and dip while you aim or reload).
- **Guide**: one part at a time: what it is (including **Head**, **Pupils** and **Brows**) and where swinging parts
  hang from. Strength, Stiff/Bendy, Flat/Round, where on the head and front/back are in **Edit model**. It opens
  by itself after importing a PSD or making a model from pictures.
- **Model** → **Get a template for your artist** saves a layered PSD with the layers the import understands; see
  [artists.md](artists.md).

## Advanced panel

- Live input and the microphone: on/off, which device, the level that counts as talking and how high the model
  hops when you start. Nothing is recorded.
- The OBS link, the model library and keybinds. A key the model doesn't use has a ✕ to remove it; one that shares
  its key with other actions gets the same warning as in **Keys**.
- **Poses & rules**: rename or delete poses, or turn one into a costume. Rules are checked top to bottom and the
  first active one wins (drag ⠿ or use ↑↓ to reorder). Each rule has a trigger (a held key, a key that plays it
  once, a costume key, a timer, or "nothing else going on"), a length or linger time, recoil, bob and lean, and
  the pose it shows in each costume, so a costume can have its own reload. **+ Rule** adds one.

## Rig editor

**RIG** in the header switches the window to the Rig editor. It has three modes, picked above the canvas.

### Build

**Parts** (left) lists every image part as a tree; children follow their parent.

- Tick the poses a part shows in. The header picks the pose you're editing.
- Drag a row onto another to reparent it.
- The number is the stack order: higher draws in front, regardless of the parent.
- The eye hides a part and the lock stops it being grabbed. Both only apply while editing.
- **+ Part** adds an image. **+ Pose** copies the current pose. `reload` and `aim` get their usual rule; any
  other name becomes a costume, switched with the `costume-<pose>` key under Keybinds.
- **Update art from PSD…** takes a newer version of the PSD the model came from. Layers are matched to parts by
  group, folder and layer name and get the new pixels and position; pivots stay on the same spot. New layers become
  parts in front, parts missing from the PSD are left alone. The model is saved. If layers that share a name are
  more or fewer than when the model was made, it changes nothing and names them: give each a name of its own.

**Canvas**: click a part to select it. See-through pixels and locked or hidden parts are skipped; Alt+click picks
the part behind. The round handle rotates and the square one scales, whatever the tool. **Shake** pushes the
springy parts so you can watch them settle; **Speed** slows everything to ½× or ¼×.

**Settings** (right): the part's name, what it follows, and **Moves like** (None, Hair, Chain, Tail, Cloth,
Bouncy, Wobble) with an amount. Presets only fill in the physics fields, so a part shows as "custom" once you
fine-tune it. Below that:

- **Fine-tune physics**: follow-through, springiness, tilt when trailing sideways or up/down (the talk hop) and
  its limit, squash, wobble, staying attached at the pivot, and **Bend** (from swinging stiffly to bending along
  its length).
- **Placement**: position, rotation, scale, stack order, pivot.
- **Visibility**: a hotkey; only while an action is held; only while talking or quiet; only while the eyes are
  open or closed (the whole model blinks together); mask its children.
- **Reacts to**: extra lean and recoil, or ignoring the model's bounce (breathing, the reload bob, the talk hop).
- **3D turn and face**: **Turns in 3D (a head)** makes a part a head: it turns with the mouse (as much as the pose
  leans) and sways a little by itself; **Left/right** and **Up/down** set how far, and **Round** turns it as a round
  shape instead of a flat card. The parts that follow it get a **Depth**: front hair far forward, eyes a little,
  back hair behind (negative). Front parts slide toward the turn and back parts away, so the head looks like it
  turns. **Looks around (pupils)** and **Lifts with the voice (brows)** make a part pupils or brows.
- **Drawings**: images a part can switch between, such as an open and a closed hand. Add one from a file, or turn
  another part (a layer drawn separately in the PSD) into a drawing. **Blinks now and then** closes it every 2–6 s
  (drawing 1 is open, the rest are the eye closing, in order). **Cycle** flips through them continuously.

### Animate

Pick a state on the right and its length. `reload` plays once; hold states loop.

- Play or scrub under the canvas. Click a key to jump to it, Shift+click to pick several, drag picked keys along
  the track to move them in time, Delete to remove them.
- Dragging, rotating or nudging a part sets a key at the playhead. The fields on the right set exact offsets and
  opacity, and **Drawing** switches the drawing from that key on.
- Parts ease between keys and start and end at rest unless keyed. **To next key** makes a move linear, speed up,
  slow down, or hold then jump. Children follow their parent's keys.
- **Onion skin** shows the model faintly at the keys before (red) and after (green) the playhead.
- **+ Idle extra** adds an animation, such as a glance or a fidget, that plays by itself every N seconds while
  the model is idle. It never plays during reload, aim or fire.

### Test

The canvas alone, with buttons for reload, aim, talk, fire, costumes and hotkeys (drag the canvas to fake mouse
movement), or your live keyboard and mouse.

### Shortcuts

| Key | Action |
|---|---|
| V | Move tool (Shift: one axis) |
| R | Rotate tool (Shift: 15° steps) |
| S | Scale tool, around the pivot (Shift: 0.1 steps) |
| P | Pivot tool |
| H / L | Hide / lock the selected part |
| Arrows | Nudge |
| Wheel | Zoom |
| Drag empty space, middle-drag | Pan |
| Alt+click | Select the part behind |
| , / . | Previous / next frame (Animate) |
| Shift+, / Shift+. | Previous / next key (Animate) |
| Delete | Remove the picked keys (Animate) |
| Ctrl+Z / Ctrl+Y | Undo / redo |

## Imports in detail

### PSD

Photoshop, Clip Studio, Krita, Procreate and Photopea files all work.

- When a top-level group is named `idle`, `reload` or `aim`, each top-level group becomes a pose (hidden ones too)
  with the usual rules, and layers outside them are skipped. Otherwise the whole file is one `idle` pose and its
  groups are plain folders.
- Each layer becomes a part shown in its pose, cropped and placed where it is in the file, stacked bottom to top.
  Folders are flattened and their opacity is kept. A part's name includes the folders it is in, so `Left/hair` and
  `Right/hair` stay apart.
- Hidden layers, and everything in a hidden folder, come in hidden: shown in no pose until the Guide asks what each
  is. Ones named like `eyes closed` or `mouth open` show for the blink and talking.
- In a one-pose file, the bottom layer comes in hidden when it is the paper behind the drawing: named `Background`
  or `Paper`, or filling the whole canvas with no see-through spot. Show it in **Edit model** if it belongs to the
  character.
- Clipping masks and layer masks are drawn into the layer they clip, as in the PSD. Pupils clipped to the eye whites
  stay pupils, which look around inside them.
- Layers or folders named like `hair`, `bangs`, `fringe`, `ponytail`, `pigtail`, `twintail`, `braid` or `ahoge` swing
  like hair right after importing.
- Not drawn, with a warning before importing: layer effects, blend modes other than Normal, adjustment layers, and
  the clipping of a clipped layer that is hidden or named for a job of its own (other than pupils): it stays a part.
- Limits: 8-bit color, files up to 8000×8000 px and up to 200 layers. Over 200, the layers in hidden folders are
  left out first, with a warning.

The conversion runs in the editor (`apps/web/src/model/psd.ts`, `apps/web/src/editor/psdImport.ts`) and hands the
app an ordinary `.puppet`.

### PNGTuber Plus

The `.save` must contain its images, as recent versions save them. Parts, parents, positions, stack order,
drag, wobble, rotational drag, squash, ignore bounce, clipping, sprite sheets (cut into drawings), show while
talking or blinking, and costumes 1–10 carry over. The costumes become poses `costume-N`, with keys of the same
name to bind. Motion is converted from PNGTuber Plus's per-frame numbers, so it's close but not identical.
Add `reload` or `aim` with **+ Pose**.

### Loose PNGs

**New from PNGs…** takes several images (Ctrl+A in the folder). Each becomes a part, stacked in file-name order
with the first at the back. PNGs from Photoshop's **Export Layers to Files** keep the layer order instead. Images
that are all the same size are treated as full-canvas layers and stay where they're drawn; others are centered for
you to drag into place. Names like `mouth_open`, `mouth_closed`, `blink` and `eyes_closed` make parts that follow
the microphone and the blink, and names like `hair`, `bangs` or `ponytail` swing like hair. The guesses are listed
before the model is made.
