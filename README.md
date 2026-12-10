# PNG-Trigger Puppet

[![CI](https://github.com/NotKyaru/PNG-Trigger-Puppet/actions/workflows/ci.yml/badge.svg)](https://github.com/NotKyaru/PNG-Trigger-Puppet/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/NotKyaru/PNG-Trigger-Puppet)](https://github.com/NotKyaru/PNG-Trigger-Puppet/releases/latest)

A PNGTuber-style avatar for Windows that reacts to what you do in game, not just to your voice. Reload and the
model reloads, aim and it raises its gun, fire and it recoils. It shows in OBS as a Browser Source with a
transparent background.

PNGTuber tools usually react to your microphone. This one also reacts to your keyboard and mouse, so the model
follows the game you're playing.

## Features

- **Game input**: reload, aim and fire by default, plus any poses you add. The model leans with your mouse.
  Input is read while the game has focus.
- **Microphone**: mouth while talking, a hop when you start, blinking.
- **Physics**: hair, tails, chains and cloth swing and settle.
- **Costumes**: a key switches the whole model to another outfit. Reload and aim still play on top.
- **Imports**: layered PSDs, PNGTuber Plus saves and loose PNGs.
- **Editor**: simple screens for setting up a model, and a full rig editor with keyframe animation for
  everything else.
- **One file**: no installer, no account. Nothing leaves your PC.

## Getting started

You need Windows 10 or 11 (64-bit) with the Microsoft Edge WebView2 Runtime. It comes with Windows 11 and is
on almost every updated Windows 10 PC.

1. Download `PNGTriggerPuppet-<version>.zip` from [Releases](https://github.com/NotKyaru/PNG-Trigger-Puppet/releases/latest).
   Unzip it and put `PNGTriggerPuppet.exe` in a folder it can stay in.
2. Run it. The exe isn't code-signed, so Windows SmartScreen will warn you the first time: choose
   **More info → Run anyway**.
3. Open a model: a `.psd`, a few `.png` files, a PNGTuber Plus `.save` or a `.puppet`. For a new model, the Guide
   walks you through each part.
4. In OBS, add a **Browser** source with the URL `http://localhost:8765/`. Changes show up in OBS when you save.

Default keys are **R** to reload, **right mouse** to aim and **left mouse** to fire. Change them under **Keys**.
The microphone is off until you turn it on under **Mic**.

Closing the window keeps the app running in the tray, so OBS keeps showing the model. Right-click the tray icon
and choose **Quit** to stop it.

**Updating:** quit the old version from the tray, then replace the exe. Models and settings are kept.

## Making a model

**From a PSD.** Each top-level group becomes a pose; name them `idle`, `reload` and `aim` to get the usual
behaviour. Each layer becomes a part, cropped and placed where it is in the file. The importer warns you about
anything it can't draw: layer effects, blend modes other than Normal, clipping and layer masks, adjustment layers.
Merge or apply those before importing. When the artist sends a new version of the PSD, **Update art from PSD**
swaps in the new pixels and keeps your rigging. A layer named `head` turns in 3D, carrying the face and hair
drawn on it; layers named like `eyes closed`, `mouth open`, `pupils` and `brows` are picked up for blinking, talking, looking
around and lifting. For the
artist: **Model** → **Get a template for your artist**, and [docs/artists.md](docs/artists.md).

**From a PNGTuber Plus save.** The `.save` has to include its images, as recent versions save them. Parts, hierarchy, physics, talking/blinking and costumes carry over. The physics are
converted, so motion is close to the original but not identical. Add `reload` and `aim` poses afterwards.

**From loose PNGs.** Each image becomes a part. File names like `mouth_open`, `mouth_closed` and `eyes_closed` are
picked up for talking and blinking.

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
- PSD import supports 8-bit color and files up to 8000×8000 px.

## Your data

Everything is in `%APPDATA%\PNGTriggerPuppet` (tray menu → **Open models folder**):

| Path | Contents |
|---|---|
| `models\<id>\` | a model: `model.json` and its images. Export it as one `.puppet` file to share it. |
| `profiles\<id>.json` | keybinds, mouse sensitivity, fire rate, microphone |
| `settings.json` | the active model and profile, light or dark theme |
| `host.log` | errors, useful for bug reports |

## Building from source

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, tests and project layout. The model and profile formats are
documented in [docs/file-format.md](docs/file-format.md).

Built with .NET 10, WebView2, Svelte, PixiJS and [ag-psd](https://github.com/Agamnentzar/ag-psd).

## License

[MIT](LICENSE). The license covers the code only. Models you make or import belong to whoever drew them.
