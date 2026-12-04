# Tech debt

Known limits, kept on purpose until they matter. Each has a trigger: when it happens, fix it.

## Marked in the code (`shortcut:` comments)

| Where | Limit | Fix when |
|---|---|---|
| `apps/web/src/editor/rig/tree.ts:100` (`absorbPart`) | The absorbed part's own scale and rotation are dropped | Parts drawn at another scale or angle get merged |
| `apps/web/src/model/pngtuber.ts:108` | PNGTuber Plus wobble at different x/y speeds becomes the faster one | Imported models need per-axis speeds |
| `apps/web/src/model/psd.ts:85` | A hidden PSD layer forgets which pose group it was in | A multi-pose PSD has hidden alternates per pose |

## Open

| Item | Why it waits |
|---|---|
| Textures load at full size (≈121 MB of GPU memory for MeddyV2 in an 800×600 view) (audit #9) | Shrinking them at load would blur the art when the OBS source is made bigger. Fix if a weak GPU runs out of memory |
| Each mouse or key message costs the app ≈130–160 Kcycles (≈35–40 µs), measured 2026-12-04. Reusing the raw-input buffer didn't help: the cost is the WinForms message dispatch. At 1000 Hz that's ≈4% of one core; at 8000 Hz ≈30% (audit #10) | Fix (raw input on its own thread with a bare message loop) when someone with a 1000+ Hz mouse sees the CPU |
| The microphone level jitters in silence, so the live stream sends ≈20 messages/s while the mic is on (audit #10) | Pages decide "talking" from the exact level; rounding it changes behavior. Cheap as it is |
| A key-up lost some other way than locking the PC (a UAC prompt, Ctrl+Alt+Del → Task Manager) leaves that key "held" until it's pressed again (audit #11) | Not reproduced; locking is handled |

## Dependencies

| Item | Why it waits |
|---|---|
| TypeScript stays on 6.x (7.0 is out) | svelte-check supports TypeScript 5–6 only. 6.0 still gets security fixes |
| `npm audit` and `dotnet list package --vulnerable`: clean on 2026-12-04 | — |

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
