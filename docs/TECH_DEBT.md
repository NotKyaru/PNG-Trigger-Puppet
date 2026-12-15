# Tech debt

Known limits, kept on purpose until they matter. Each has a trigger: when it happens, fix it.

## Marked in the code (`shortcut:` comments)

| Where | Limit | Fix when |
|---|---|---|
| `apps/web/src/editor/rig/tree.ts:102` (`absorbPart`) | The absorbed part's physics, keys and other settings are dropped: it moves like the part it joins | Parts with their own motion get merged |
| `apps/web/src/engine/engine.ts:649` | A bendy part bends on a grid the size of its first drawing: its other drawings, if sized differently, bend a little off | A bendy part's drawings differ in size (not stated in the comment) |
| `apps/web/src/model/pngtuber.ts:108` | PNGTuber Plus wobble at different x/y speeds becomes the faster one | Imported models need per-axis speeds |
| `apps/web/src/model/psd.ts:138` | A hidden PSD layer forgets which pose group it was in | A multi-pose PSD has hidden alternates per pose |

## Open

| Item | Why it waits |
|---|---|
| Textures load at full size (≈121 MB of GPU memory for MeddyV2 in an 800×600 view) (audit #9) | Shrinking them at load would blur the art when the OBS source is made bigger. Fix if a weak GPU runs out of memory |
| The microphone level jitters in silence, so the live stream sends ≈20 messages/s while the mic is on (audit #10) | Pages decide "talking" from the exact level; rounding it changes behavior. Cheap as it is |

## Dependencies

| Item | Why it waits |
|---|---|
| TypeScript stays on 6.x (7.0 is out) | svelte-check supports TypeScript 5–6 only. 6.0 still gets security fixes |
| `npm audit` and `dotnet list package --vulnerable`: clean on 2026-12-04 | — |

## Looked at for a 2.x cleanup, kept (2026-12-15)

| Item | Why it stays |
|---|---|
| Bending on the CPU (`rig.ts`), not in a shader | ≈100 points per bendy part a frame: microseconds. A shader would also need a CPU copy for masked parts (`fit`) |
| The hand-written HTTP server (`Server.cs`) | Its own parsing is ≈40 lines; the rest is app logic any server would need. ASP.NET Core adds size, HttpListener can refuse `127.0.0.1` without admin rights |
| No automated tests for raw input, the mic and the panel's screens | They need a real desktop, mouse and microphone, which CI doesn't have. Checked by hand at each release |
| Pictures at full size, mic jitter | See Open: their triggers haven't happened |

## Cleared in the 2.x cleanup

- Springs are solved exactly each frame (the damped-spring formula) instead of in 1/120 s steps. They move the same at any
  frame rate, no longer need the stiffness cap of 80 that stopped them blowing up, and do one calculation a frame instead of
  2 (at 60 fps) to 12. On Meddy's parts the swing differs from 2.0 by at most ≈1 px of overshoot on a 100 px jump.
- A save no longer makes OBS load every picture again: the live stream counts picture changes (`i`: an upload, another
  model) apart from saves (`v`), and OBS reloads the art only when that count moved. For Meddy a settings save used to
  re-read 13 MB of PNGs and re-send ≈121 MB of textures to the graphics card.
- The import of shared `.puppet` files has a host test (bad zips refused, a good one flattened into the model folder).

## Cleared on 2026-12-15

- A game run as administrator no longer leaves the puppet silently frozen: on a normal account Windows hides its keys and mouse from us (tested: 300 moves sent, none seen). The app now checks the program in front every 0.5 s; the panel badge says "Can't see <game>" with the fix, and the tray shows a tip once. A copy run as administrator never warns.
- A fast mouse no longer costs a slice of a core: raw input has a thread of its own that waits for input, lets a few ms of it gather and reads it in one batch (GetRawInputBuffer), instead of waking the UI thread for every message (audit #10). Measured with injected 1 px moves: at 1000/s 5.4% → 0.8% of one core; at ≈3300/s (the most injection sends) 16% → 0.8%, ≈180 → ≈9 Kcycles a message. Input reaches the stream at most a frame later.
- A key released during a UAC prompt or Ctrl+Alt+Del no longer stays "held": the app forgets held keys when Windows switches to its secure desktop (checked every 0.5 s), as it already did on Win+L (audit #11).
- Models saved by 2.0 are a test fixture (apps/web/src/test/meddy-2.0.model.json): later versions must open them and keep every setting.

## Cleared on 2026-12-11

- Model format 4: a 1.x app refuses a 2.0 model instead of dropping its head turns, pupils, brows and bend. Version 3
  still opens; a newer version asks to update the app.
- Saves name the model and profile they were loaded from, and which save of the file: a window whose model was
  switched or saved elsewhere is refused (409) instead of writing over it.
- Two saves at once no longer fight over one temp file, and a save waits a moment while OBS is reading the file.
- The app window stops drawing while it's hidden in the tray (≈16% of a core all stream long).
- OBS loads a saved model in place, keeps the costume and hotkey parts, and tries again when the app restarts.
- Textures are destroyed with their GPU copy on every rebuild; a missing image leaves out its part, not the model.
- An unplugged microphone no longer holds the mouth open and is picked up again when it's back (renumbered too).
- Left/right Shift, Ctrl and Alt (160–165) in a profile fire: raw input only reported 16–18.
- PSD import: clipping and layer masks drawn, folder names in part ids, poses only from pose-named groups, hidden
  layers and the paper come in hidden, hidden folders go first past 200 layers.
- **Update art from PSD** refuses when same-name layers changed in number, instead of writing art onto other parts.
- `absorbPart` refuses a part with its own scale, rotation or poses instead of dropping them.
- Springs too stiff for the sub-step are capped (gone in the 2.x cleanup: springs are now exact), a spring gone NaN restarts, a one-frame jump no longer flashes a squash.
- A close from another program (Stream Deck, AutoHotkey) only hides the window; a crashed panel window is replaced.
- Windows device names (`con.png`...) are refused or renamed; error messages no longer show folder paths; other sites
  can't frame the pages (`frame-ancestors 'self'`).

## Cleared on 2026-12-04

- The live stream rebuilt the same message ≈64 times a second per page; now only when input, the mic level or
  the model changes. App idle: ≈5–7 → ≈2 Mcycles/s.
- Locking the PC (Win+L) no longer leaves keys "held".
- PixiJS's own pointer handling is off (the pages use DOM events); it ran an extra timer every display frame.
  Measured gain: ≈1% of the overlay's CPU.
- Model and profile names are read by one helper (`Storage.NameOf`) instead of three copies.
- `settings.json` is written with temp-and-swap, like the model and profile files (`Storage.WriteSafely`).
- `host.log` moves to `host.old.log` past 1 MB.
- Export no longer copies the zip in memory a second time. (Import already held only one copy.)
- Textures have mipmaps (audit #9): art shrunk far below its file size no longer breaks into dotted lines.
  Measured (MeddyV2, 800×600, idle): GPU 3D ≈7.5% → ≈4.4%; Edge GPU memory unchanged by Windows' counter
  (≈209 MB).
