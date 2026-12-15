# File formats

Both files are JSON and carry `"format"` and `"version"`. The app validates them on load and reads only the versions
below; see `apps/web/src/model/format.ts`, which is the source of truth for everything below.

## Model (`png-trigger-puppet/model`, version 4)

A model is a folder with `model.json` and its images. A `.puppet` file is that folder zipped.

Saves write version 4. Version 3 files (made before 2.0) still open: version 3 is version 4 without the 2.0 fields,
which then take their defaults. A higher version is refused with a message to update the app.

| Field | Meaning |
|---|---|
| `name` | the name shown in the app |
| `canvas` | art size `{w, h}`; without it, the first image's size |
| `poses` | pose names, in the order the preview buttons show them |
| `sprites` | the parts, below (1 to 1000) |
| `states` | pose rules, below; the first active one wins |
| `motion` | `lean` amounts `{x, y, rot}`; `aimReturn`, how fast the lean drifts back; `smooth`, seconds the lean lags the mouse; `talkBounce`, the hop in px when you start talking; `lively`, 0 (calm: the plain motion) to 2, how much it glances, breathes, opens its mouth with your voice, lets the body lag the head, moves pupils and brows on their own and fades parts a hotkey or a held action shows (default 1); `softBlink`, open eyes close smoothly |
| `mirror` | flip the model horizontally |

### Sprite

| Field | Meaning |
|---|---|
| `id`, `parent` | the part and the part it follows |
| `images` | drawings: `[{src, dx, dy}]`, offsets from the first drawing in image px |
| `at` | top-left of the first drawing, in canvas px |
| `origin`, `rot`, `scale` | pivot, rotation, scale |
| `z` | stack order, higher in front |
| `show` | poses it shows in |
| `while`, `toggle` | only while an action is held; shown/hidden by a hotkey |
| `talk`, `eyes` | only while `talking`/`quiet`; only while the eyes are `open`/`closed` |
| `mask` | clips its children to its shape |
| `fps`, `blink` | cycle the drawings; blink now and then |
| `drag`, `spring`, `rotDrag`, `rotDragY`, `rotLimit`, `squash`, `wobble` | physics |
| `lean`, `recoil`, `ignoreBounce`, `pin` | reactions; stay attached at the pivot |
| `bend` | 0 (swings stiffly) to 1: a swinging part bends along its length from its pivot instead, the tip trailing |
| `turn` | turns in 3D like a head: `{x, y}`, degrees left/right and up/down at full mouse lean; it also sways a little by itself. Optional `curve`, 0 (a flat card) to 1: it turns as a round shape, its middle moving more than its edges, and the parts on it (not those behind it) follow the curve |
| `depth` | inside a part with `turn`: canvas px in front of it (negative: behind), so it slides when the head turns |
| `look` | pupils: `{x, y}`, px each way they look: where the head looks (or the mouse leans), glances and small darts |
| `brow` | brows: px they lift at the loudest voice; they also lift when you start talking and dip a little while an action is on |

### State (pose rule)

| Field | Meaning |
|---|---|
| `id`, `pose` | the rule, and the pose it shows |
| `action` | the action that triggers it. Without one it's always active, so put it last as the fallback |
| `mode` | `hold` (while held), `press` (plays for `durationMs`) or `switch` (a costume that stays on until another costume's key) |
| `durationMs`, `lingerMs` | length; for `hold`, how long it stays after release |
| `recoil`, `bob`, `lean` | firing kicks recoil; bounce (reloading); how much the body leans with the mouse, 0–1 |
| `costumes` | costume id → pose shown instead |
| `keys` | animation: sprite id → `[{t, x, y, rot, a, img?, ease?}]`, offsets from rest at `t` ms. `ease` is `linear`, `in`, `out` or `step` (default: smooth); `img` switches the drawing |
| `every` | seconds between plays, for an idle extra with no action |

## Profile (`png-trigger-puppet/profile`, version 1)

| Field | Meaning |
|---|---|
| `keys` | action → Windows virtual-key code. The action named `fire` shoots. Shift, Ctrl and Alt (16–18, what pressing them to bind gives) work on either side; 160–165 (left/right Shift, Ctrl, Alt) on one side only. |
| `mouseSens` | mouse lean sensitivity |
| `fireIntervalMs` | time between shots while fire is held |
| `mic` | `on`; `device` (name, none for the Windows default); `threshold` 0–100 = −60–0 dB |
