# STEP 0 audit: PNG-Trigger Puppet (2026-12-04)

Historical: the state of 1.0.0. What is still open is in TECH_DEBT.md.

Baseline: `main` at 6c6bd28 (1.0.0). Two read-only passes: a performance measurement of a test copy, and a code,
version and security audit (`/ponytail-audit`, `npm audit`, `dotnet list package`). Nothing was changed.

**Verdict.** The code is small and healthy, with 0 known vulnerabilities. Four bugs need fixing, two of which lose
user data silently. One runtime is out of support (.NET 8). Almost all CPU and GPU cost is the overlay drawing at
the monitor's refresh rate. The host app itself is cheap.

## 1. Performance

**Method**
- **Machine:** Ryzen 7 3700X (16 logical cores), RTX 3060, 1920×1080 at 144 Hz, Windows 10 LTSC 19045.
- **App:** a test copy of `PNGTriggerPuppet.exe`, started with `--data <scratch>`, with MeddyV2 loaded.
- **Overlay:** opened in a separate Edge app window (800×600) as a stand-in for OBS's browser source, which also runs
  on Chromium. Edge at 144 Hz is the worst case; OBS usually renders browser sources at 30–60 fps.
- **CPU:** exact per-process and per-thread CPU cycle counts. "% of one core" ≈ Mcycles/s ÷ 40.
- **GPU:** `\GPU Engine(*)\Utilization Percentage` per process.
- **Phases:** 30 s each. Input was simulated with F13/F14 key presses and mouse moves that add up to zero.
- **Caveat:** the PC was in use during the runs, so Edge figures vary by about ±30% between runs.

| Phase | App (Mcycles/s) | Edge renderer | Edge GPU process | GPU 3D | App private memory |
|---|---|---|---|---|---|
| Idle, overlay open | 5–12 (≈0.2% of one core) | 210–250 (≈6%) | 430–630 (≈11–16%) | 17–18% | 83 MB |
| Keys + mouse | 37 (≈0.9%) | 316 (≈8%) | 689 (≈17%) | 17.7% | 86 MB |
| Mic on, silent | 16 (≈0.4%) | 229 (≈6%) | 437 (≈11%) | 17.2% | 106 MB |

**Idle total (app + overlay):** about 17–25% of one core, which is about 1.1–1.6% of the whole CPU, plus 17–18% of the
GPU's 3D engine. About 98% of that is the overlay.

**Frame-cap test** (a cap injected into the running page, idle):

| Cap | Frames/s | Edge GPU process | Edge renderer | GPU 3D |
|---|---|---|---|---|
| None (as shipped) | 144.7 | 445 | 224 | 17.8% |
| 60 fps | 60.1 | 218 (−51%) | 146 (−35%) | 14.3% (−20%) |
| 30 fps | 30.1 | 135 (−70%) | 106 (−53%) | 7.8% (−56%) |

**"No redraws when nothing moves":**
- The model is never fully still by design: breathing, wobble and blinking animate it all the time.
- The only time nothing can change is when no model is loaded, and then the overlay already skips the frame.
- Workable definitions:
  - the redraw rate is capped, and
  - no redraws while there is no model, or while the page is hidden.

**Not measured:**
- Real OBS
- Talking (a real voice)
- A 1000 or 8000 Hz mouse
- The control panel's preview
- A long memory test

## 2. Versions and security

| Component | In use | Status | Action |
|---|---|---|---|
| .NET (target + runtime bundled in the exe) | net8.0-windows | **Out of support since 2026-11-10** | STEP 1: net10.0-windows (LTS to 2028-11). A test retarget builds with 0 warnings. |
| SDK | 10.0.404 used (no `global.json`); 8.0.428 also installed | OK | Add `global.json` pinning 10.0.x |
| Microsoft.Web.WebView2 | 1.0.4370.26 | Latest stable | None |
| Node | 26.12 local; the repo declares none | LTS | Declare `engines` (vitest needs ≥ 22.12) |
| vite | 8.3.8 | 8.3 gets security fixes only | Minor update to 8.4.1 |
| svelte, vite-plugin-svelte, svelte-check, @types/node | one patch/minor behind | Supported | Minor updates |
| typescript | 6.0.3 | Maintenance (security fixes) | Stay on 6: svelte-check doesn't support 7 yet |
| pixi.js, ag-psd, vitest, nunito font | latest | Supported | None |

**Security:** `npm audit` 0, `dotnet list package --vulnerable --include-transitive` 0, nothing deprecated. The
real exposure is the bundled .NET 8 runtime, which stopped getting security patches; package audits don't report it.

## 3. Findings, ranked by impact vs. risk

Every fix below changes behaviour, so each needs your approval.

| # | Finding | Impact | Fix (size) | Risk |
|---|---|---|---|---|
| 1 | **Tray → Quit throws away unsaved edits without asking.** `PanelForm.cs:83` looks for `#save`; no element has that id. Verified. | Silent data loss | Add `id="save"` to the Save button (`App.svelte:67`) (1 line) | Very low |
| 2 | **Adding an image whose file name the model already uses overwrites that part's art on disk**, before Save; Undo can't restore it. `store.svelte.ts:241`, `api.ts:40`. Verified. | Silent data loss | Make the name unique (`-2`, `-3`…) on upload (≈3 lines) | Low |
| 3 | **.NET 8 out of support** (exe ships an unpatched runtime) | Security | STEP 1 | Low–medium (needs a runtime check of input, mic, WebView2) |
| 4 | **Overlay draws every display refresh** (`overlay/main.ts:84`). 98% of the cost. | ≈−50% overlay CPU at 60 fps (measured) | Cap the frame rate, e.g. 60 fps; the engine is time-based, so motion stays the same (≈5 lines) | Low |
| 5 | **One key bound to two actions fires only one** (`Config.cs:16`: key → single action). The panel creates this case itself when renaming an action. Verified. | A part or rule silently dead | Key → list of actions (≈6 lines, 2 files; same wire format) | Low |
| 6 | **Any unexpected error while serving a request kills the app, OBS overlay included** (`Server.cs:123` catches `IOException` only) | Crash mid-stream | Catch and log everything else (1 line) | Very low |
| 7 | **No CI; smoke test fails on a fresh test copy** (no model; `smoke.ps1` assumes one) | Unchecked changes | STEP 2; smoke imports a tiny generated model first | Low |
| 8 | **New-dev trip-ups:** README says .NET 8 and `npm install` (should be `npm ci`); Node version undeclared; the host is Windows-only (not stated); a dev run silently hands over to an installed copy already running, and uses real `%APPDATA%` data | Onboarding | STEP 6 docs, `engines`, `global.json` | None |
| 9 | **Textures at full size, no mipmaps:** 121 MB of textures for an 800×600 view (`rig.ts:86`) | GPU memory; some GPU time (not measured) | Mipmaps, or downscale at load (≈5 lines) | Medium–low |
| 10 | **Host polling:** `/events` re-serializes the same snapshot ≈64×/s per page (`Server.cs:372`); the mic sends ≈20 messages/s in silence (`Mic.cs:79`); raw input costs ≈40 µs per message (`Input.cs:55`) | Small today (≈5 Mcycles/s per page); grows with fast mice | Send on change only; mic event callback; reuse the input buffer | Low–medium |
| 11 | **A key can stay "held"** after a missed key-up (Win+L, Ctrl+Alt+Del) (`Input.cs:47`). Not reproduced. | Model stuck in aim | Clear held keys when focus or the session changes | Low |
| 12 | **Lean:** the model-name reading code exists 3 times (`Server.cs:267,330`, `Storage.cs:107`); `Activate` parses JSON by hand | −10 lines | Use the existing helpers | Very low |
| 13 | **Quit can fail if WebView2 crashed** (`Program.cs:84`, `async void` without a catch) | App won't quit | try/catch (2 lines) | Very low |

Smaller items left out: `host.log` never rotates, `settings.json` is written without temp-and-swap, and import/export
hold the file in memory twice.

## 4. Decisions needed

1. **Bug fixes 1, 2, 5, 6, 13**: as separate `fix:` commits before STEP 1? (Recommended: yes. All are tiny, and two
   stop silent data loss.)
2. **STEP 3 hot spots**: #4 the frame cap (recommended, at 60 fps); #9 mipmaps (optional); #10 host polling (optional).
3. **X for "idle CPU"**, measured with the same method (Edge stand-in, 144 Hz screen, MeddyV2):
   - Today: ≈1.1–1.6% of the whole CPU.
   - With a 60 fps cap: ≈0.6% (≈9% of one core).
   - Suggested target: **X = 0.75% of total CPU** (≈12% of one core) for app + overlay, idle.
4. **"No redraws when nothing moves"**: accept the definition in section 1 (capped rate; none while no model or
   the page is hidden), or turn idle animation off when the model is still?
