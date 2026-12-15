// The model as OBS shows it (Browser Source: http://localhost:8765/). Also embedded in the control
// panel as the live preview (?preview), where the panel sends unsaved edits by postMessage.
//   ?debug  shows the current state and input
import { Engine, type Input } from '../engine/engine';
import { FormatError, loadModel, loadProfile, type Model, type Profile } from '../model/format';
import { createRig, type Rig } from '../render/rig';
import './overlay.css';

const params = new URLSearchParams(location.search);
const preview = params.has('preview');
const debug = params.has('debug');
const stage = document.getElementById('rig')!;
const msg = document.getElementById('msg')!;
// Inside the (light) control panel, match its color scheme: a mismatch makes the browser paint the
// preview with an opaque background. OBS keeps the default, so its background stays transparent.
if (preview) document.documentElement.style.colorScheme = 'light';

let rig: Rig | null = null;
let model: Model | null = null;
let engine: Engine | null = null;
let forced: string | null = null;
let input: Input = { x: 0, y: 0, held: [], n: {} };
let fake: Input | null = null; // the panel's Try it buttons, on top of the live input (preview only)
let seenVersion: number | undefined;
let imageVersion = 0; // bumped when the panel re-uploads an image under the same name, and when a picture changed (OBS)
let shownImages: number | undefined; // the app's picture count (i) the pictures on screen were loaded at (OBS)
let postedState: string | null | undefined;
let panelSent = false; // the panel sent its edits (preview): they win over the saved model, even mid-load
let loads = 0; // the latest load from the app: an older one that answers late must not replace it
let retry: ReturnType<typeof setTimeout> | undefined;
let missing = 0; // loads in a row that found no model while one is on screen

function say(text: string) {
  msg.hidden = !text;
  msg.textContent = text;
}

function describe(e: unknown) {
  return e instanceof FormatError ? 'This model has problems:\n• ' + e.problems.join('\n• ') : 'Could not load the model: ' + (e as Error).message;
}

let applies = 0; // the latest model to show: an older one whose images load late must not replace it
let shownId: string | null | undefined; // the saved model on screen (X-Model): another model starts a fresh engine

async function apply(m: Model, p: Profile, id?: string | null) {
  const mine = ++applies;
  const art = await rig!.setModel(m, imageVersion);
  if (mine !== applies) return;
  // the new art first, then its places: never the old drawings moved to the new model's places
  if (engine && id === shownId) engine.setModel(m, p); // the same model saved: springs, costume and hotkey parts stay
  else engine = new Engine(m, p);
  shownId = id;
  engine.setArt(art);
  model = m;
  // like other problems: in the panel's preview and with ?debug, never on stream
  say(art.missing?.length && (preview || debug) ? 'Missing drawing, left out: ' + art.missing.join(', ') : '');
}

async function loadFromServer() {
  const mine = ++loads;
  clearTimeout(retry);
  try {
    const get = (url: string) => fetch(url, { cache: 'no-store' }).then(r => (r.ok ? r : Promise.reject(Object.assign(new Error(`${url}: ${r.status}`), { status: r.status }))));
    const [mr, pr] = await Promise.all([get('/model/model.json'), get('/profile.json')]);
    const [m, p] = await Promise.all([mr.json(), pr.json()]);
    if ((preview && panelSent) || mine !== loads) return; // the panel sent its (possibly unsaved) version; or a newer load
    missing = 0;
    await apply(loadModel(m), loadProfile(p), mr.headers.get('X-Model'));
  } catch (e) {
    // 404: no model yet (a fresh install): nothing to say. Problems show in the panel's preview and with ?debug; on
    // stream never, there the last good model keeps drawing (or nothing does)
    const none = (e as { status?: number }).status === 404;
    if (none && model && mine === loads) {
      // the model was deleted (the last one): clear the stream. Looked at twice: a save swaps the file in for a moment
      if (++missing > 1) location.reload();
      else retry = setTimeout(loadFromServer, 1000);
      return;
    }
    if (!none) console.warn(describe(e));
    say(none || !(preview || debug) ? '' : describe(e));
    // the app restarting tries again, so OBS mends itself without a save; a broken model waits for the next save
    if (!none && !(e instanceof FormatError || e instanceof SyntaxError) && mine === loads) retry = setTimeout(loadFromServer, 3000);
  }
}

// the control panel sends unsaved edits and "show this pose"
addEventListener('message', async e => {
  if (e.origin !== location.origin || !e.data || typeof e.data !== 'object' || !rig) return;
  if ('force' in e.data) forced = e.data.force;
  if (preview && 'fake' in e.data) fake = e.data.fake;
  if (e.data.model && e.data.profile) {
    if (typeof e.data.imageVersion === 'number') imageVersion = e.data.imageVersion;
    try {
      const m = loadModel(e.data.model), p = loadProfile(e.data.profile);
      panelSent = true; // now, not once its images load: the saved model may arrive meanwhile
      await apply(m, p);
    } catch (err) {
      say(describe(err)); // keep showing the last good version
    }
  }
});

/** Live input plus pretend presses: held together, press counts added, the louder voice. */
const withFake = (a: Input, b: Input): Input => ({
  x: a.x + b.x,
  y: a.y + b.y,
  held: [...new Set([...a.held, ...b.held])],
  n: Object.fromEntries([...new Set([...Object.keys(a.n), ...Object.keys(b.n)])].map(k => [k, (a.n[k] ?? 0) + (b.n[k] ?? 0)])),
  mic: Math.max(a.mic ?? 0, b.mic ?? 0),
});

// At most 60 frames a second: a 144 Hz screen would otherwise draw 2.4x as often for the same motion (the engine
// runs on elapsed time). The leftover time carries over, so a 144 Hz screen alternates 2 and 3 frames: 60 on average.
const FRAME_MS = 1000 / 60;
let lastFrame = -Infinity;

function frame(now: number) {
  requestAnimationFrame(frame);
  if (!engine || !model || !rig) return;
  if (now - lastFrame < FRAME_MS - 1) return; // -1 ms: on a 60 Hz screen every frame still draws
  lastFrame = Math.max(lastFrame + FRAME_MS, now - FRAME_MS);
  const f = engine.update(now, fake ? withFake(input, fake) : input, forced, rig.stream);
  rig.update(f);
  if (preview && f.state !== postedState) {
    parent.postMessage({ state: f.state, pose: f.pose }, location.origin);
    postedState = f.state;
  }
  if (debug) {
    msg.hidden = false;
    msg.className = 'debug';
    msg.textContent = `state ${f.state}\npose  ${f.pose}\nheld  ${input.held.join(' ')}\nmouse ${input.x} ${input.y}`;
  }
}

try {
  rig = await createRig(stage, (src, v) => `/model/${encodeURIComponent(src)}?v=${v}`);
} catch (e) {
  say('This page needs WebGL to draw the model: ' + (e as Error).message);
}
if (rig) {
  const events = new EventSource('/events');
  let reopened = false;
  events.onopen = () => (reopened = true);
  events.onmessage = e => {
    input = JSON.parse(e.data);
    // a (re)started app counts from zero: its first input is the baseline, not a jump from the old stream's last
    // (a restarted app's count starts again: whatever it is, the next load takes the pictures fresh)
    if (reopened) { engine?.resetInput(); reopened = false; shownImages = -1; }
    const { v: version, i: images } = input as Input & { v?: number; i?: number };
    // saved or switched model: load it in place. The old one keeps drawing until the new one is built; a save of the
    // same model keeps its costume and hotkey parts. Pictures load again (new URLs) only if one changed or the model
    // did: a save of settings alone would send all the art to the graphics card again, a stutter on stream.
    if (!preview && seenVersion !== undefined && version !== seenVersion) {
      if (images !== shownImages) imageVersion++;
      loadFromServer();
    }
    if (version !== seenVersion) shownImages = images;
    seenVersion = version;
  };
  loadFromServer();
  if (preview) parent.postMessage({ ready: true }, location.origin); // the panel resends its edits now that we can draw
  requestAnimationFrame(frame);
}
