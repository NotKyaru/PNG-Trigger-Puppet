# Tech debt

Known limits, kept on purpose until they matter. Each has a trigger: when it happens, fix it.

## Marked in the code (`shortcut:` comments)

| Where | Limit | Fix when |
|---|---|---|
| `apps/web/src/editor/rig/tree.ts:100` (`absorbPart`) | The absorbed part's own scale and rotation are dropped | Parts drawn at another scale or angle get merged |
| `apps/web/src/model/pngtuber.ts:108` | PNGTuber Plus wobble at different x/y speeds becomes the faster one | Imported models need per-axis speeds |
| `apps/web/src/model/psd.ts:85` | A hidden PSD layer forgets which pose group it was in | A multi-pose PSD has hidden alternates per pose |

## From the audit (AUDIT.md), not done

| # | Item | Why it waits |
|---|---|---|
| 9 | Textures at full size, no mipmaps (≈121 MB for MeddyV2) | Not approved for STEP 3; GPU gain not measured |
| 10 | Host polling: `/events` serializes per client ≈64×/s, mic sends ≈20 msgs/s in silence, ≈40 µs per raw-input message | Not approved for STEP 3; small today (≈5 Mcycles/s per page) |
| 11 | A key can stay "held" after a missed key-up (Win+L, Ctrl+Alt+Del) | Not reproduced |
| 12 | Model-name reading exists 3 times (`Server.cs`, `Storage.cs`); `Activate` parses JSON by hand | Lean-up, no bug; fits STEP 4's split |
| — | `host.log` never rotates; `settings.json` is written without temp-and-swap; import/export hold the file in memory twice | Small; fix if a log grows large or a save is lost |
| — | The overlay seems to run two animation loops (289 callbacks/s for 144 draws), likely PixiJS's shared ticker | Measure after the frame cap |

## Dependencies

| Item | Why it waits |
|---|---|
| TypeScript stays on 6.x (7.0 is out) | svelte-check supports TypeScript 5–6 only. 6.0 still gets security fixes |
| `npm audit` and `dotnet list package --vulnerable`: clean on 2026-12-04 | — |
