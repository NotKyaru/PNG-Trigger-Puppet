// The sprite tree as the Rig editor shows and edits it. Pure functions on the model, unit-tested.
import type { Key, Model, Sprite, State } from '../../model/format';

export interface Row { sprite: Sprite; depth: number }

/** Rows top to bottom: each parent followed by its children, front-most (highest z) first at each level. */
export function rows(model: Model): Row[] {
  const ids = new Set(model.sprites.map(s => s.id));
  const kids = new Map<string, Sprite[]>();
  for (const s of model.sprites) {
    const p = s.parent && ids.has(s.parent) ? s.parent : '';
    kids.set(p, [...(kids.get(p) ?? []), s]);
  }
  const out: Row[] = [], seen = new Set<string>();
  const walk = (parent: string, depth: number) => {
    for (const s of [...(kids.get(parent) ?? [])].sort((a, b) => b.z - a.z)) {
      if (seen.has(s.id)) continue; // a broken file with a loop: show each sprite once
      seen.add(s.id);
      out.push({ sprite: s, depth });
      walk(s.id, depth + 1);
    }
  };
  walk('', 0);
  for (const s of model.sprites) if (!seen.has(s.id)) out.push({ sprite: s, depth: 0 });
  return out;
}

/** True when `id` is `ancestor` itself or somewhere below it. */
export function isWithin(model: Model, id: string, ancestor: string) {
  const byId = new Map(model.sprites.map(s => [s.id, s]));
  for (let s = byId.get(id), n = 0; s && n < 256; s = s.parent ? byId.get(s.parent) : undefined, n++) if (s.id === ancestor) return true;
  return false;
}

/** Makes `id` follow `parent` ('' = nothing). Refuses moves that would make a loop. */
export function setParent(model: Model, id: string, parent: string) {
  const s = model.sprites.find(x => x.id === id);
  if (!s || (parent && isWithin(model, parent, id))) return false;
  if (parent) s.parent = parent;
  else delete s.parent;
  return true;
}

/** Removes a sprite; its children move up to its parent. */
export function removeSprite(model: Model, id: string) {
  const s = model.sprites.find(x => x.id === id);
  if (!s) return;
  for (const c of model.sprites) if (c.parent === id) { if (s.parent) c.parent = s.parent; else delete c.parent; }
  model.sprites.splice(model.sprites.indexOf(s), 1);
  for (const st of model.states) if (st.keys) delete st.keys[id];
}

/** Renames a sprite and everything that points at it. Returns false if the name is taken or invalid. */
export function renameSprite(model: Model, id: string, to: string) {
  if (to === id) return true;
  if (!/^[\w-]{1,40}$/.test(to) || model.sprites.some(s => s.id === to)) return false;
  for (const s of model.sprites) {
    if (s.id === id) s.id = to;
    if (s.parent === id) s.parent = to;
  }
  for (const st of model.states) if (st.keys?.[id]) { st.keys[to] = st.keys[id]; delete st.keys[id]; }
  return true;
}

/**
 * Sets a sprite's key at time t (ms) in a state, creating it from `base` (what the canvas shows there now).
 * Keys stay sorted by time.
 */
export function setKey(state: State, id: string, t: number, patch: Partial<Key>, base: Key) {
  t = Math.max(0, Math.round(t));
  state.keys ??= {};
  const list = (state.keys[id] ??= []);
  const k = list.find(x => x.t === t);
  if (k) Object.assign(k, patch);
  else {
    const { img: _, ease: __, ...pose } = base; // a new key switches drawings or eases only when asked to
    list.push({ ...pose, ...patch, t });
    list.sort((a, b) => a.t - b.t);
  }
}

/** Removes a sprite's drawing; keys that switched to it stop switching, later drawings move up one. */
export function removeDrawing(model: Model, id: string, j: number) {
  const s = model.sprites.find(x => x.id === id);
  if (!s || s.images.length < 2) return;
  s.images.splice(j, 1);
  for (const st of model.states) for (const k of st.keys?.[id] ?? []) {
    if (k.img === j) delete k.img;
    else if (k.img !== undefined && k.img > j) k.img--;
  }
}

/**
 * Makes part `from` the next drawing of part `into` (a layer drawn twice in the PSD: open and closed hand),
 * where it is on the canvas now. `from` goes away like removeSprite. Refused (false) when `from` would lose
 * something: a size or turn of its own, or a pose `into` doesn't show in.
 */
export function absorbPart(model: Model, into: string, from: string) {
  const a = model.sprites.find(x => x.id === into), b = model.sprites.find(x => x.id === from);
  if (!a || !b || a === b) return false;
  if (a.scale !== b.scale || a.rot !== b.rot || b.show.some(p => !a.show.includes(p))) return false;
  // shortcut: b's physics, keys and other settings go, it moves like a; fine for layers of one PSD, upgrade if parts with their own motion get merged
  a.images.push(...b.images.map(d => ({ src: d.src, dx: (b.at[0] - a.at[0]) / a.scale + d.dx, dy: (b.at[1] - a.at[1]) / a.scale + d.dy })));
  removeSprite(model, from);
  return true;
}

/**
 * Moves keys (picked as sprite id + time) by dt ms, all together. A moved key replaces one already at its new
 * time; none goes before 0. Returns the picks at their new times.
 */
export function moveKeys(state: State, picks: { id: string; t: number }[], dt: number) {
  dt = Math.round(Math.max(dt, -Math.min(...picks.map(p => p.t))));
  const out: { id: string; t: number }[] = [];
  for (const id of new Set(picks.map(p => p.id))) {
    const list = state.keys?.[id];
    if (!list) continue;
    const times = new Set(picks.filter(p => p.id === id).map(p => p.t));
    const moved = list.filter(k => times.has(k.t)).map(k => ({ ...k, t: k.t + dt }));
    const landing = new Set(moved.map(k => k.t));
    const kept = list.filter(k => !times.has(k.t) && !landing.has(k.t));
    list.splice(0, list.length, ...[...kept, ...moved].sort((a, b) => a.t - b.t));
    out.push(...moved.map(k => ({ id, t: k.t })));
  }
  return out;
}

export function removeKey(state: State, id: string, t: number) {
  const list = state.keys?.[id];
  if (!list) return;
  list.splice(0, list.length, ...list.filter(k => k.t !== t));
  if (!list.length) delete state.keys![id];
  if (!Object.keys(state.keys!).length) delete state.keys;
}

/** A file name no drawing of the model uses yet ("eye.png", else "eye-2.png"…), so an upload never replaces another part's art. */
export function freeFileName(model: Model, file: string) {
  const taken = new Set(model.sprites.flatMap(s => s.images.map(i => i.src.toLowerCase()))); // Windows file names ignore case
  const dot = file.lastIndexOf('.'), stem = dot > 0 ? file.slice(0, dot) : file, ext = dot > 0 ? file.slice(dot) : '';
  let name = file;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${stem}-${n}${ext}`;
  return name;
}

/** A sprite id from a file name that isn't taken yet. */
export function freeId(model: Model, file: string) {
  const base = (file.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'sprite').slice(0, 36);
  let id = base, n = 2;
  while (model.sprites.some(s => s.id === id)) id = `${base}-${n++}`;
  return id;
}
