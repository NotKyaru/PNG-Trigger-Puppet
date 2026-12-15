# Contributing

## Setup

Windows only: the host uses WinForms, WebView2 and Win32 input. You need:

- the **.NET 10 SDK** (the exact line is pinned in `global.json`)
- **Node.js 22.12 or newer** (`engines` in `apps/web/package.json`)

```powershell
git clone https://github.com/NotKyaru/PNG-Trigger-Puppet.git
cd PNG-Trigger-Puppet/apps/web
npm ci                # exact versions from the lockfile; don't use npm install
npm run build         # the host bakes apps/web/dist into the .exe: build the pages first
```

## Run

Two terminals:

```powershell
# terminal 1, in apps/web: rebuilds the pages on every change (into apps/web/dist)
npm run dev
```

```powershell
# terminal 2, in the repo root: the app, serving those pages, with DevTools enabled
dotnet run --project apps/host -- --web apps/web/dist --data $env:TEMP\puppet-dev
```

- `--data <folder>` keeps all data in that folder. It starts empty, like a fresh install, so your real models in
  `%APPDATA%\PNGTriggerPuppet` stay untouched. Without it, the dev build uses your real data.
- Only one copy runs at a time (port 8765). If the app is already open in the tray, `dotnet run` just brings that
  window forward and exits: quit the tray copy first.
- Debug views: `editor.html?debug` exposes the Rig canvas's last frame as `window.rigFrame`; `/?debug` shows the
  overlay's state and input.
- A fresh clone has no model (`models/` is gitignored: artwork belongs to its artists). Import one through the app.

## Test

| What | Command | Where |
|---|---|---|
| Page unit tests (vitest) | `npm test` | `apps/web` |
| Type check (svelte-check) | `npm run check` | `apps/web` |
| Host build | `dotnet build apps/host -c Release` | repo root |
| Host unit tests (xUnit) | `dotnet test --project tests/host` | repo root |
| End to end | `.\tests\smoke.ps1`, against a running test copy: `.\PNGTriggerPuppet.exe --data <empty folder>` | repo root |
| Everything + the .exe | `.\build.ps1` | repo root |
| The zip to send | `.\release.ps1` | repo root |

The smoke test imports, renames and deletes models (to the Recycle Bin), presses F13 and moves the mouse 40 px and
back. Never run it against your real data.

CI (`.github/workflows/ci.yml`) runs the page tests, type check, page build and `npm audit` on Linux, and the host
build, host tests and a vulnerable-package check on Windows, for every push and pull request.

## Branches and commits

- Work on a branch, never on `main` directly: `feat/…`, `fix/…`, `chore/…`, `docs/…`.
- One concern per commit, in [Conventional Commits](https://www.conventionalcommits.org/) style:
  `feat:`, `fix:`, `refactor:`, `perf:`, `test:`, `docs:`, `chore:`.
- Before committing: `npm test` and `npm run check` in `apps/web`, `dotnet build` + `dotnet test`; after a host
  change, the smoke test against a test copy.
- Version: `<Version>` in `apps/host/PNGTriggerPuppet.Host.csproj` (semantic versioning), the same in
  `apps/web/package.json`; tag releases `vX.Y.Z`. `release.ps1` refuses uncommitted changes and a version whose zip
  is already in `release\`.

## Conventions already in the code

- **Comments say why, not what**: a short header comment per file says what it is for; one-line comments explain
  the non-obvious reason. `/** */` doc comments on exported functions and fields, in TypeScript and C# alike.
- **Pure logic is separate and unit-tested**: the engine (`engine/`), file formats (`model/`), and editor rules
  (`editor/rules.ts`, `editor/rig/tree.ts`, `editor/simple/words.ts`) have no browser or Svelte dependencies; Svelte
  components stay thin and call them.
- **Validation at the boundaries**: `loadModel` / `loadProfile` (`model/format.ts`) check every file the pages read;
  the host checks names, origins and formats on every write (`Server.cs`).
- **Files carry a format and a version** (`png-trigger-puppet/model`, version 4). Saves write 4; version 3 is read
  too, being version 4 without the 2.0 fields (they all have defaults). Anything else is refused: change the format
  by converting existing files, not with upgrade code.
- **Writes are atomic** in the host (`WriteFile`: write a temp file, then swap).
- **Deletes go to the Recycle Bin**, never permanent.
- **Plain-words UI**: the basic screens use choices, not numbers; exact controls live in Advanced.
- **Shortcuts with a known limit** are marked `shortcut: <the limit>, <when to upgrade>`.
- TypeScript: 2-space indent, single quotes, semicolons. C#: 4-space indent, file-scoped namespaces. See
  `.editorconfig`.

## How to add…

### A new import format

1. `apps/web/src/model/<format>.ts`: a pure `plan<Format>(…)` that returns `{ model, parts, warnings }`, like
   `psd.ts` / `pngtuber.ts`, plus `<format>.test.ts` next to it.
2. `apps/web/src/editor/<format>Import.ts`: reads the file, draws the pixels, returns a `.puppet` blob, like
   `psdImport.ts`.
3. `apps/web/src/editor/modelFiles.ts`: add the extension to `accept` and a branch in `importFile()`.
4. Docs: README ("Making a model"), `docs/editor.md` and the Help page (`editor/Help.svelte`).

### A new action or pose rule

1. Default key: `profiles/default.json` (`keys`, Windows virtual-key codes).
2. Usual rule for a pose: `STANDARD_STATES` in `apps/web/src/model/format.ts`; the engine (`engine/engine.ts`)
   needs no change for hold / press / switch rules.
3. Plain-words name for the basic screens: `NAMES` in `apps/web/src/editor/simple/words.ts`.
4. Tests: `model/format.test.ts` (rules), `engine/engine.test.ts` (behaviour).

### A new physics preset

1. `apps/web/src/editor/rig/presets.ts`: add it to `PRESETS` (label, hint, physics). `detectPreset` recognises it.
2. Basic screens: an entry with an icon in `MOVES` (`editor/simple/types.ts`); if it swings from a point, add it to
   `HANGS` in `editor/simple/words.ts` so the Guide asks where it hangs from.
3. Tests: `rig/presets.test.ts`, `simple/words.test.ts`.

### A new API endpoint

1. `apps/host/Server.cs`: the route in `Serve` (writes go in the `PUT`/`POST` block, which already checks the
   Origin), its handler, and a line in the route list at the top of the file.
2. Validate every input (`Field`, `IsPlainName`, `Storage.ModelExists`) and answer errors with `Fail`.
3. `apps/web/src/editor/api.ts`: the call the pages use.
4. Tests: `tests/host` for pure helpers, `tests/smoke.ps1` for the endpoint itself.

## Layout

| Path | What |
|---|---|
| `apps/host` | .NET 10 app: tray, app window (WebView2), raw keyboard/mouse input, microphone level, key → action mapping, local server, storage |
| `apps/web/src/engine` | the animation engine: pose rules and all motion. Pure TypeScript, unit-tested |
| `apps/web/src/model` | file formats: types, validation, PSD / PNGTuber Plus / PNG conversion. Unit-tested |
| `apps/web/src/render` | draws a model with WebGL (PixiJS): used by the OBS page, the preview and the Rig editor |
| `apps/web/src/overlay` | the model page OBS shows (also the panel's live preview) |
| `apps/web/src/editor` | the control panel (Svelte): `editor/simple` the basic screens (main screen, Edit model, Guide), `editor/panels` the Advanced panel, `editor/rig` the Rig editor, `Help.svelte` the Help page |
| `apps/web/src/test` | test data: a real model's rig (`meddy.model.json`, no artwork) the unit tests read |
| `models/` | your own model files, kept out of the repository |
| `profiles/default.json` | default keybinds, baked into the .exe |
| `tests/host` | host unit tests (xUnit) |
| `tests/smoke.ps1` | end-to-end checks against a running test copy |

Pages only receive actions, mouse movement and the microphone level, never raw keystrokes or sound. The one
exception is rebinding, which asks the host for a single key press.
