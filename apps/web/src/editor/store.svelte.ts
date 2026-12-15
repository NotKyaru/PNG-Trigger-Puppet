// Shared state of the control panel: the model and profile being edited, what's saved, the library,
// live input, and the actions that change them.
import type { Input } from '../engine/engine';
import { FormatError, loadModel, loadProfile, type Model, type Profile } from '../model/format';
import * as api from './api';
import { History } from './history';
import { freeFileName } from './rig/tree';

export const app = $state({
  model: null as Model | null,
  profile: null as Profile | null,
  saved: { model: '', profile: '' },
  loadError: '',
  library: { active: { model: '', profile: '' }, models: [], profiles: [] } as api.Library,
  /** Pose the preview is held on ('' = follow live input). */
  force: '',
  /** The main screen, the model editor (Rig or Edit model), the Guide, or Help: same window, same edits. */
  view: 'panel' as 'panel' | 'rig' | 'guide' | 'help',
  /** Every tool (the old panel and Rig editor) instead of the simple screens. Remembered on this PC. */
  advanced: localStorage.getItem('puppet.advanced') === '1',
  /** Light or dark: the user's pick on this PC, else what Windows uses. */
  theme: (localStorage.getItem('puppet.theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) as 'light' | 'dark',
  /** Try it buttons: pretend keys and voice, added to the live input in the preview. */
  fake: { x: 0, y: 0, held: [], n: {} } as Input,
  /** The key button waiting for a press (listenKey), '' = none. */
  binding: '',
  /** Sprite selected in the Rig editor. */
  sprite: '',
  /** Rig editor only, not saved: parts you can't grab on the canvas, and parts hidden while editing. */
  locked: [] as string[],
  hidden: [] as string[],
  canUndo: false,
  canRedo: false,
  live: { state: '', pose: '' },
  connected: false,
  input: { x: 0, y: 0, held: [], n: {} } as Input,
  /** Bumped after image uploads so previews and thumbnails reload files with the same name. */
  imageVersion: 0,
  /** An import is running (modelFiles): its buttons are off, so a second one can't start. */
  importing: false,
  toast: '',
});

// undo/redo: the edits are snapshotted a few times a second; quick bursts (a drag) become one step
const history = new History();
const snapshot = () => JSON.stringify({ model: app.model, profile: app.profile });
export function watchHistory() {
  const timer = setInterval(() => {
    if (!app.model || !app.profile) return;
    history.observe(snapshot(), performance.now());
    app.canUndo = history.canUndo;
    app.canRedo = history.canRedo;
  }, 150);
  return () => clearInterval(timer);
}
function restore(state: string | null) {
  if (!state) return;
  const { model, profile } = JSON.parse(state);
  app.model = model;
  app.profile = profile;
  app.canUndo = history.canUndo;
  app.canRedo = history.canRedo;
}
export const undo = () => restore(history.undo(performance.now()));
export const redo = () => restore(history.redo());

/**
 * Waits for the next key or mouse button pressed anywhere (works with the game focused). `what` names the
 * button that asked (app.binding, for its "Press a key…" look). Esc, 15 s or a lost connection: null.
 */
export async function listenKey(what: string): Promise<number | null> {
  if (app.binding) return null;
  app.binding = what;
  (document.activeElement as HTMLElement | null)?.blur(); // else Space or Enter, released, clicks the key button again
  try {
    const { vk } = await api.bind();
    if (!vk) toast("That key didn't reach the app. Try another key (one key, no combos).");
    return vk && vk !== 27 ? vk : null; // 27 = Esc cancels
  } catch {
    toast('Lost connection to PNG-Trigger Puppet');
    return null;
  } finally {
    app.binding = '';
  }
}

document.documentElement.dataset.theme = app.theme; // before the first paint: no flash of the other theme

export function setTheme(theme: 'light' | 'dark') {
  app.theme = theme;
  localStorage.setItem('puppet.theme', theme);
  document.documentElement.dataset.theme = theme;
  api.setTheme(theme).catch(() => {}); // only the window's opening color depends on it
}

export function setAdvanced(on: boolean) {
  app.advanced = on;
  localStorage.setItem('puppet.advanced', on ? '1' : '0');
  if (!on) { app.force = ''; app.hidden = []; app.locked = []; } // Advanced-only holds: the simple screens can't undo them
}

export const isDirty = () =>
  !!app.model && !!app.profile && (JSON.stringify(app.model) !== app.saved.model || JSON.stringify(app.profile) !== app.saved.profile);

/** Validation problems in the current edits (empty = fine to save). */
export function problems(): string[] {
  if (!app.model || !app.profile) return [];
  try {
    loadModel($state.snapshot(app.model));
    loadProfile($state.snapshot(app.profile));
    return [];
  } catch (e) {
    return e instanceof FormatError ? e.problems : [String(e)];
  }
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string) {
  app.toast = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (app.toast = ''), Math.max(2800, text.length * 70)); // long errors stay long enough to read
}

/** (Re)loads the library and the active model + profile from the host. */
export async function reload() {
  app.force = '';
  app.imageVersion++; // a different model may use the same file names
  try {
    app.library = await api.getLibrary();
    if (!app.library.models.length) { // a fresh install: the main screen offers to open a model
      app.model = app.profile = null;
      app.view = 'panel';
      app.loadError = 'No model yet: import one (Import model… below).';
      return;
    }
    const [m, p] = await Promise.all([api.getModel(), api.getProfile()]);
    app.model = loadModel(m);
    app.profile = loadProfile(p);
    app.saved = { model: JSON.stringify(app.model), profile: JSON.stringify(app.profile) };
    app.loadError = '';
    app.locked = [];
    app.hidden = [];
    history.reset(snapshot());
    app.canUndo = app.canRedo = false;
  } catch (e) {
    app.model = null;
    app.profile = null;
    app.loadError = e instanceof FormatError ? e.problems.join('\n') : (e as Error).message;
  }
}

/** Re-reads the models list (models added or removed outside the app, a mic plugged in). The model on screen and its edits stay. */
export async function refreshLibrary() {
  const before = app.library;
  try {
    const lib = await api.getLibrary();
    if (app.library !== before) return; // a switch or import changed it meanwhile: this answer is older
    if (!app.model && lib.models.length) return reload(); // nothing on screen to lose: open the model
    app.library = lib;
  } catch { /* not connected: the header says so */ }
}

let saving = false; // a second Ctrl+S mid-save would write the same files twice at once
export async function save() {
  if (saving) return;
  const found = problems();
  if (found.length) return toast('Fix the problems listed at the top first.');
  saving = true;
  try {
    const model = JSON.stringify(app.model), profile = JSON.stringify(app.profile);
    if (profile !== app.saved.profile) await api.put('/profile.json', JSON.stringify(app.profile, null, 2) + '\n');
    if (model !== app.saved.model) await api.put('/model/model.json', JSON.stringify(app.model, null, 2) + '\n');
    app.saved = { model, profile };
    const lib = await api.getLibrary(); // the model's name may have changed
    app.library = lib;
    toast('Saved. OBS updates by itself.');
  } catch (e) {
    const err = e as Error & { status?: number };
    // another window switched or saved first: the way out is loading what's there now (F5 is off in the app)
    if (err.status === 409 && confirm(err.message + '\n\nReload now? Unsaved changes in this window are lost.')) reload();
    else toast('Save failed: ' + err.message);
  } finally {
    saving = false;
  }
}

/** Renames a model (only the name people see). */
export async function renameModel(id: string, name: string) {
  try {
    app.library = await api.renameModel(id, name);
    if (id === app.library.active.model && app.model) {
      // the active model's name changed on disk too: keep unsaved edits, and keep "saved" in step
      app.model.name = name;
      if (app.saved.model) { // empty after a failed Update art save: still unsaved, nothing to keep in step
        const saved = JSON.parse(app.saved.model);
        saved.name = name;
        app.saved.model = JSON.stringify(saved);
      }
    }
  } catch (e) {
    toast('Could not rename: ' + (e as Error).message);
  }
}

export async function duplicateModel(id: string) {
  try {
    await api.duplicateModel(id);
    app.library = await api.getLibrary();
    toast('Copy made. It is in your models list.');
  } catch (e) {
    toast('Could not copy: ' + (e as Error).message);
  }
}

/** Sends a model to the Recycle Bin; a model on screen with unsaved changes asks first. */
export async function deleteModel(id: string, name: string) {
  const onScreen = id === app.library.active.model;
  const unsaved = onScreen && isDirty() ? ' Your unsaved changes to it are lost too.' : '';
  if (!confirm(`Delete "${name}"? It goes to the Recycle Bin, so you can get it back from there.${unsaved}`)) return;
  try {
    app.library = await api.deleteModel(id);
    toast(`"${name}" is in the Recycle Bin.`);
    if (onScreen) await reload();
  } catch (e) {
    toast('Could not delete: ' + (e as Error).message);
  }
}

/** Switch model and/or profile. Returns false if the user kept their unsaved changes instead. */
export async function switchTo(sel: { model?: string; profile?: string }) {
  if (isDirty() && !confirm('You have unsaved changes. Switch anyway and lose them?')) return false;
  try {
    await api.activate(sel);
    await reload();
    return true;
  } catch (e) {
    toast('Could not switch: ' + (e as Error).message);
    return false;
  }
}

export function connect() {
  const events = new EventSource('/events');
  events.onopen = () => (app.connected = true);
  events.onerror = () => (app.connected = false);
  events.onmessage = e => (app.input = JSON.parse(e.data));
}

/** The image files a model can use (file pickers). */
export const IMAGE_TYPES = '.png,.jpg,.jpeg,.webp,.gif';

/** The link OBS shows the model from (a Browser source). */
export const OBS_URL = location.origin + '/';
export const copyObsLink = (message: string) =>
  navigator.clipboard.writeText(OBS_URL).then(() => toast(message), () => toast('Copy this link into OBS: ' + OBS_URL));

/** Lets the user pick an image file and uploads it into the model folder. */
export function pickImage(): Promise<string | null> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = IMAGE_TYPES;
    input.onchange = async () => resolve(input.files?.[0] ? await upload(input.files[0]) : null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function upload(file: File) {
  if (!/\.(png|jpe?g|webp|gif)$/i.test(file.name)) {
    toast('Use a .png, .jpg, .webp or .gif image');
    return null;
  }
  try {
    const name = await api.uploadImage(file, n => (app.model ? freeFileName(app.model, n) : n));
    app.imageVersion++;
    return name;
  } catch (e) {
    toast('Upload failed: ' + (e as Error).message);
    return null;
  }
}

export const imageUrl = (src: string) => `/model/${encodeURIComponent(src)}?v=${app.imageVersion}`;

/** Size of each part's first drawing, for the parts whose pivot is the default (its center). */
function centerPivotSizes(m: Model) {
  const sizes: Record<string, [number, number]> = {};
  return Promise.all(m.sprites.filter(s => !s.origin).map(s => new Promise<void>(done => {
    const img = new Image();
    img.onload = () => { sizes[s.id] = [img.naturalWidth, img.naturalHeight]; done(); };
    img.onerror = () => done();
    img.src = imageUrl(s.images[0].src);
  }))).then(() => sizes);
}

/** Lets the user pick a newer version of the model's PSD and swaps its layers in; the rig stays. Saves. */
export function updateArt() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.psd';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file || !app.model) return;
    if (problems().length) return toast('Fix the problems listed at the top first.');
    try {
      toast('Reading the PSD…');
      const { psdUpdate } = await import('./psdImport'); // the PSD reader loads only when needed
      await new Promise(requestAnimationFrame); // show the message before reading blocks the page
      const current = $state.snapshot(app.model) as Model;
      const { merge, warnings, draw } = await psdUpdate(file, current, await centerPivotSizes(current));
      if (!merge.updated) return toast('No layer of this PSD matches this model: import it as a new model instead.');
      const lines = [`${merge.updated} drawing${merge.updated === 1 ? '' : 's'} get the new art and the position from the PSD. Pivots, physics, poses and animations stay.`];
      if (merge.added.length) lines.push(`New layers become parts in front: ${merge.added.join(', ')}`);
      if (merge.missing.length) lines.push(`Not in this PSD, left as they are: ${merge.missing.join(', ')}`);
      if (!confirm(`Update the art from ${file.name}?\n\n• ${[...lines, ...warnings].join('\n• ')}\n\nThe images are replaced in the model folder and the model is saved.`)) return;
      const files = await draw((done, total) => toast(`Converting the PSD: layer ${done + 1} of ${total}…`));
      for (const f of files) await api.put('/model/' + encodeURIComponent(f.name), new Blob([f.data as Uint8Array<ArrayBuffer>], { type: 'image/png' }));
      app.model = merge.model;
      app.imageVersion++;
      app.saved.model = ''; // save model.json even if the layout is unchanged: only that makes OBS load the new images
      await save();
    } catch (e) {
      toast('Update failed: ' + (e as Error).message);
    }
  };
  input.click();
}
