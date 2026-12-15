# PNG-Trigger Puppet

[![CI](https://github.com/NotKyaru/PNG-Trigger-Puppet/actions/workflows/ci.yml/badge.svg)](https://github.com/NotKyaru/PNG-Trigger-Puppet/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/NotKyaru/PNG-Trigger-Puppet)](https://github.com/NotKyaru/PNG-Trigger-Puppet/releases/latest)

A PNGTuber-style avatar for Windows that reacts to what you do in game, not just to your voice. Reload and the
model reloads, aim and it raises its gun, fire and it recoils. It shows in OBS as a Browser Source with a
transparent background.

PNGTuber tools usually react to your microphone. This one also reacts to your keyboard and mouse, so the model
follows the game you're playing.

## What's new in 2.0

- Heads that turn in 3D with your mouse, flat or round.
- Pupils that look around, brows that lift with your voice, a soft blink.
- Bendy hair, tails and cloth.
- **Moves** → **How alive it looks**: glances, deeper breathing, a mouth that opens with your voice, a body that
  follows the head. It's on for older models too: pick **Calm** to keep the old motion.
- **Model** → **Get a template for your artist**.
- **Start with Windows** in the tray menu.

## Features

- **Game input**: reload, aim and fire by default, plus any poses you add. The model leans with your mouse.
  Input is read whichever window is in front, so typing your reload key in chat also plays the reload, and every
  left click fires.
- **Head turns**: a head turns in 3D with your mouse, carrying the face and hair drawn on it.
- **Microphone**: mouth while talking, a hop when you start, blinking.
- **Physics**: hair, tails, chains and cloth swing, bend and settle.
- **Costumes**: a key switches the whole model to another outfit. Reload and aim still play on top.
- **Imports**: layered PSDs, PNGTuber Plus saves and loose PNGs.
- **Editor**: simple screens for setting up a model, and a full rig editor with keyframe animation for
  everything else.
- **One file**: no installer, no account. Nothing leaves your PC.

## Getting started

You need Windows 10 or 11 (64-bit) with the Microsoft Edge WebView2 Runtime. It comes with Windows 11 and is
on almost every updated Windows 10 PC.

1. Download `PNGTriggerPuppet-<version>.zip` from [Releases](https://github.com/NotKyaru/PNG-Trigger-Puppet/releases/latest).
   Unzip it (right-click → **Extract All…**) and put `PNGTriggerPuppet.exe` in a folder it can stay in.
2. Run it. The exe isn't code-signed, so Windows SmartScreen will warn you the first time: choose
   **More info → Run anyway**.
   - On Windows 11, Smart App Control can block it with no **Run anyway** button. That can't be bypassed while
     Smart App Control is on.
   - If the exe disappears after unzipping, Windows Security removed it as a false alarm: open **Windows Security**
     → **Virus & threat protection** → **Protection history**, pick it and choose **Allow on device**.
3. Add a model from the **Model** menu: **Open a model file…** for a `.psd`, a `.puppet` or a PNGTuber Plus
   `.save`, or **Make one from pictures…** for a few `.png` files. For a new model, the Guide walks you through
   each part.
4. Open PNG-Trigger Puppet before OBS. In OBS, add a **Browser** source with the URL `http://localhost:8765/`,
   Width 1000 and Height 1200. To make it bigger, raise Width and Height in the source instead of stretching it
   (stretching blurs). Changes show up in OBS when you save. If OBS was opened first and shows nothing, open the
   source's properties and press **Refresh cache of current page**.

Default keys are **R** to reload, **right mouse** to aim and **left mouse** to fire. Change them under **Keys**.
The microphone is off until you turn it on under **Mic** and press **Save**. If the microphone you picked is
unplugged, the list shows "(not found: using the Windows default)" and the Windows default one listens until yours
is back.

Closing the window keeps the app running in the tray, so OBS keeps showing the model. Right-click the tray icon
(a round **P**) for **Copy OBS link** (a note says when it's copied), **Open models folder**, **Start with Windows**
and **Quit**, which stops it.

**Start with Windows:** tick it in the tray menu. The app then starts in the tray each time you sign in to Windows,
so it's already running when you open OBS. If you move the exe, tick it again.

**Updating:** quit the old version from the tray, then replace the exe. Models and settings are kept.

## Making a model

**From a PSD.** Each layer becomes a part, cropped and placed where it is in the file. Name the top-level groups
`idle`, `reload` and `aim` to get those poses; without a group named like that, the whole file is one pose and its
groups are just folders. Hidden layers come in hidden, and so does such a one-pose file's background (paper) layer.
Clipping masks and layer masks are drawn into the layer they clip. The importer warns you about anything it can't
draw: layer effects, blend modes other than Normal, adjustment layers. Merge or apply those before importing. When
the artist sends a new version of the PSD, **Advanced** → **RIG** → **Update art from PSD…** swaps in the new pixels
and keeps your rigging (give layers names of their own, or it may refuse). A layer named `head` turns in 3D, carrying the face and hair drawn on it; layers named like `eyes closed`,
`mouth open`, `pupils` and `brows` are picked up for blinking, talking, looking around and lifting, and `hair`,
`bangs` or `ponytail` swing like hair. For the artist: **Model** → **Get a template for your artist**, and
[docs/artists.md](docs/artists.md).

**From a PNGTuber Plus save.** The `.save` has to include its images, as recent versions save them. Parts, hierarchy, physics, talking/blinking and costumes carry over. The physics are
converted, so motion is close to the original but not identical. Add `reload` and `aim` poses afterwards.

**From loose PNGs.** Each image becomes a part. File names like `mouth_open`, `mouth_closed` and `eyes_closed` are
picked up for talking and blinking, and `hair` or `bangs` for swinging hair.

The rig editor and animation tools are under **Advanced**. See [docs/editor.md](docs/editor.md).

## Privacy

The app reads your keyboard and mouse to drive the model, so here is exactly what happens to that input.

- Keys are turned into actions (`reload`, `aim`, ...) inside the app. The OBS page and the editor only ever see
  those actions and mouse movement, never which keys you press. The one exception is rebinding a key, which
  asks for a single key press.
- The microphone is turned into a loudness level. No audio is recorded or stored.
- The local server only accepts connections from this PC (`127.0.0.1:8765`) and only lets the editor change
  things. The app makes no network requests of its own.
- Nothing hooks into or reads from your games. Input comes from Windows Raw Input, a standard Windows API
  for reading devices.

## Limitations

- Windows only. The app uses WinForms, WebView2 and Windows Raw Input.
- Port 8765 is fixed. If another program uses it, the app tells you and closes.
- Only one copy runs at a time.
- The exe isn't signed, so SmartScreen and some antivirus tools warn about it.
- Games that run as administrator hide their key presses from normal apps. For those, run PNGTriggerPuppet.exe as
  administrator too (right-click → **Run as administrator**).
- PSD import supports 8-bit color, files up to 8000×8000 px and up to 200 layers.

## Your data

Everything is in `%APPDATA%\PNGTriggerPuppet`. The tray menu's **Open models folder** opens its `models` folder;
the rest is one folder up.

| Path | Contents |
|---|---|
| `models\<id>\` | a model: `model.json` and its images. Export it as one `.puppet` file to share it. |
| `profiles\<id>.json` | keybinds, mouse sensitivity, fire rate, microphone |
| `settings.json` | the active model and profile, light or dark theme |
| `window.json` | where the app window was |
| `WebView2\` | the app window's browser cache |
| `host.log`, `host.old.log` | errors, useful for bug reports (`host.old.log` is the older part) |

**Uninstall:** untick **Start with Windows** and quit it, then delete `PNGTriggerPuppet.exe`,
`%APPDATA%\PNGTriggerPuppet` and `%TEMP%\.net\PNGTriggerPuppet`.

## Building from source

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, tests and project layout. The model and profile formats are
documented in [docs/file-format.md](docs/file-format.md).

Built with .NET 10, WebView2, Svelte, PixiJS and [ag-psd](https://github.com/Agamnentzar/ag-psd).

## License

[MIT](LICENSE). The license covers the code only. Models you make or import belong to whoever drew them.
