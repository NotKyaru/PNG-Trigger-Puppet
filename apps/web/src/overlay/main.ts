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
let imageVersion = 0; // bumped when the panel re-uploads an image under the same name
let postedState: string | null | undefined;

function say(text: string) {
  msg.hidden = !text;
  msg.textContent = text;
}

function describe(e: unknown) {
  return e instanceof FormatError ? 'This model has problems:\n• ' + e.problems.join('\n• ') : 'Could not load the model: ' + (e as Error).message;
}

async function apply(m: Model, p: Profile) {
  if (engine) engine.setModel(m, p);
  else engine = new Engine(m, p);
  const e = engine;
  e.setArt(await rig!.setModel(m, imageVersion));
  model = m;
}

async function loadFromServer() {
  try {
    const get = (url: string) => fetch(url, { cache: 'no-store' }).then(r => (r.ok ? r.json() : Promise.reject(Object.assign(new Error(`${url}: ${r.status}`), { status: r.status }))));
    const [m, p] = await Promise.all([get('/model/model.json'), get('/profile.json')]);
    if (preview && model) return; // the panel already sent its (possibly unsaved) version
    await apply(loadModel(m), loadProfile(p));
    say('');
  } catch (e) {
    // 404: no model yet (a fresh install). OBS then shows nothing rather than an error on stream.
    say((e as { status?: number }).status === 404 ? '' : describe(e));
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
      await apply(loadModel(e.data.model), loadProfile(e.data.profile));
      say('');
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
  const f = engine.update(now, fake ? withFake(input, fake) : input, forced, rig.view);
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
  events.onopen = () => engine?.resetInput();
  events.onmessage = e => {
    input = JSON.parse(e.data);
    const version = (input as Input & { v?: number }).v;
    if (!preview && seenVersion !== undefined && version !== seenVersion) location.reload(); // saved or switched model
    seenVersion = version;
  };
  loadFromServer();
  if (preview) parent.postMessage({ ready: true }, location.origin); // the panel resends its edits now that we can draw
  requestAnimationFrame(frame);
}
