// Turns a layered PSD (from Photoshop, Clip Studio, Krita, Procreate, Photopea...) into a model. When a top-level
// group is named after a pose ("idle", "reload", "aim"), each top-level group is a pose; otherwise the whole file is
// one "idle" pose and its groups are plain folders (Hair, Face, a hidden Sketch...). Each layer becomes a sprite shown
// in its pose, cropped to the layer and placed where it is in the file, stacked bottom to top. Hidden layers and
// what hidden folders hold (closed eyes, an open mouth: alternates artists keep hidden) come in too, shown in no pose
// until someone sets them up. A layer clipped to the one below it (a clipping mask) is drawn into that one.
// This file only plans the import (pure, unit-tested); editor/psdImport.ts draws the pixels.
import type { Layer as PsdLayer, Psd } from 'ag-psd';
import { applyPreset } from '../editor/rig/presets'; // pure: physics values only
import { fitFace, makeHead, type Sizes } from './depth';
import { addStandardStates, MODEL_FORMAT, MODEL_VERSION, newSprite, STANDARD_STATES, type Model, type Sprite, type State } from './format';
import { guessVisibility, HAIR, pairAlternates } from './pngs';

export const MAX_SIDE = 8000; // px, canvas and each layer
export const MAX_LAYERS = 200;
/** Top-level groups are poses when one of them has one of these names. */
const POSES = ['idle', 'reload', 'aim'];
const HEAD = /^\s*(head|face)\s*$/i;

export interface PsdPart {
  file: string;
  /** The file name imports before 2.0 gave this layer (no folders in it), so models made then still match. */
  legacy: string;
  /** What file and legacy are numbered from: layers that share a name are base, base-2, base-3... */
  base: string;
  legacyBase: string;
  pose: string;
  layer: PsdLayer;
  /** Layers clipped to this one (clipping masks), bottom to top: drawn into it, inside its pixels. */
  clipped: PsdLayer[];
  /** Layer opacity times the opacity of the groups around it. */
  opacity: number;
}

export interface PsdPlan {
  model: Model;
  parts: PsdPart[];
  /** Layers that took a name (and its number) but are no part: drawn into the layer they clip to, or left out. */
  noPart?: Pick<PsdPart, 'file' | 'legacy' | 'base' | 'legacyBase'>[];
  /** Things the import can't reproduce; shown before importing. */
  warnings: string[];
}

export const slug = (s: string | undefined) =>
  (s ?? '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/** The nth id made from one base: base, base-2, base-3..., cut to fit the 40 characters an id can have. */
export const numbered = (base: string, n: number) => (n < 2 ? base.slice(0, 40) : `${base.slice(0, 39 - String(n).length)}-${n}`);

/** base, or the first of base-2, base-3... that isn't taken yet; it is taken from then on. */
export function unique(base: string, taken: Set<string>) {
  let n = 1;
  while (taken.has(numbered(base, n))) n++;
  taken.add(numbered(base, n));
  return numbered(base, n);
}

/** The first few of a list, for a message: "a", "b", "c" and 4 more. */
const some = (names: string[]) => names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '');

function hasEffects(layer: PsdLayer) {
  const fx = layer.effects;
  if (!fx || fx.disabled) return false;
  return Object.entries(fx).some(([k, v]) =>
    k !== 'disabled' && k !== 'scale' && (Array.isArray(v) ? v.some(e => e?.enabled !== false) : !!v && typeof v === 'object' && (v as { enabled?: boolean }).enabled !== false));
}

/**
 * Plans the import. opaque: whether a layer's pixels have no see-through spot (it needs the pixels, which the caller
 * has): a flat file's bottom layer that fills the canvas and is opaque is the paper behind the drawing.
 */
export function planPsd(psd: Psd, name: string, opaque: (layer: PsdLayer) => boolean = () => false): PsdPlan {
  if (psd.width > MAX_SIDE || psd.height > MAX_SIDE) throw new Error(`The canvas is ${psd.width}×${psd.height}: the most is ${MAX_SIDE}×${MAX_SIDE} px`);
  if ((psd.bitsPerChannel ?? 8) > 8) throw new Error('This PSD uses 16 or 32 bits per channel: save it as 8 bits (Image → Mode → 8 Bits/Channel)');

  const warnings: string[] = [];
  const noted = new Map<string, string[]>(); // something the import can't reproduce -> the layers it concerns
  const note = (what: string, label: string) => noted.set(what, [...(noted.get(what) ?? []), label]);
  let parts: PsdPart[] = [], sprites: Sprite[] = [], noPart: PsdPlan['noPart'] = []; // side by side: parts[i] is drawn into sprites[i]
  const poses: string[] = [];
  const poseNames = new Set<string>(), ids = new Set<string>(), legacyIds = new Set<string>(), sizes: Sizes = {};
  const folded = new Set<PsdPart>(); // in a hidden folder: left out first when there are too many layers

  const top = psd.children ?? [];
  const groups = top.filter(l => l.children);
  // groups are poses only when one is named like a pose; otherwise they are folders of the one pose
  const posed = groups.some(g => POSES.includes(slug(g.name)));
  const loose = posed ? top.filter(l => !l.children && !l.hidden) : [];
  if (loose.length) warnings.push(`Layers outside a pose group are skipped: ${some(loose.map(l => `"${l.name}"`))}`);
  // the white paper under a flat drawing: hidden, or it would cover the stream behind the character
  const b = top[0];
  const paper = !posed && top.length > 1 && b && !b.children && !b.hidden && (/^\s*(background|paper)\s*$/i.test(b.name ?? '')
    || ((b.left ?? 0) <= 0 && (b.top ?? 0) <= 0 && (b.right ?? 0) >= psd.width && (b.bottom ?? 0) >= psd.height && opaque(b))) ? b : undefined;
  if (paper) warnings.push(`"${paper.name}" looks like the paper behind the drawing: it comes in hidden (show it in Edit model if it is part of the character)`);

  // Top-level groups are imported even when hidden: artists often hide the poses they aren't drawing.
  const sources = posed ? groups : [{ name: 'idle', opacity: 1, children: top }];
  for (const group of sources) {
    const pose = unique(posed ? slug(group.name) || 'pose' : 'idle', poseNames);
    let count = 0;
    const walk = (children: PsdLayer[], opacity: number, where: string, folders: string[], hiddenAbove: boolean) => {
      let base: PsdPart | undefined; // the last layer that clipped layers above it clip to
      for (const layer of children) {
        const label = `"${where}${layer.name ?? ''}"`;
        const off = hiddenAbove || !!layer.hidden || layer === paper;
        const clip = layer.clipping ? base : undefined;
        if (!layer.clipping) base = undefined;
        if (layer.children) { walk(layer.children, opacity * (layer.opacity ?? 1), `${where}${layer.name}/`, [...folders, slug(layer.name)], off); continue; }
        if (layer.adjustment) { note('Adjustment layers are skipped', label); continue; }
        const w = (layer.right ?? 0) - (layer.left ?? 0), h = (layer.bottom ?? 0) - (layer.top ?? 0);
        if (w <= 0 || h <= 0) continue; // empty layer
        if (w > MAX_SIDE || h > MAX_SIDE) { note(`Layers bigger than ${MAX_SIDE} px are skipped`, label); continue; }
        if (layer.blendMode && layer.blendMode !== 'normal') note('Blend modes other than Normal are drawn as Normal', label);
        if (hasEffects(layer)) note('Layer effects (shadow, stroke, glow…) are not drawn: merge them into the layer first', label);
        // eyes and mouths named so ("eyes closed", "mouth open") show when they should, even if hidden in the file
        const seen: Partial<Sprite> = guessVisibility(layer.name ?? '');
        const pupils = /\b(pupils?|iris(es)?)\b/i.test(layer.name ?? '');
        if (pupils) Object.assign(seen, { eyes: 'open', look: { x: 0, y: 0 } }); // fitted below
        else if (/\b(eye)?brows?\b/i.test(layer.name ?? '')) seen.brow = 0;
        // the name imports before 2.0 gave it, numbered as they did, so "Update art from PSD" still finds older parts
        const legacyBase = `${pose}-${slug(layer.name) || 'layer'}`.slice(0, 36), legacy = unique(legacyBase, legacyIds) + '.png';
        // the folders it is in tell apart layers that share a name (Left/hair, Right/hair): the innermost ones that fit
        const leaf = slug(layer.name) || `layer-${crc32(new TextEncoder().encode(layer.name ?? '')).toString(36)}`, inner: string[] = [];
        for (const f of folders.filter(Boolean).reverse()) if ([pose, f, ...inner, leaf].join('-').length <= 40) inner.unshift(f); else break;
        const partBase = [pose, ...inner, leaf].join('-');
        // numbered even when it becomes no part, as its legacy name is: the two count alike for "Update art"
        const id = unique(partBase, ids), file = id + '.png';
        // a clipped layer is drawn into the one it clips to, unless it has a job of its own (pupils, a mouth...)
        if (clip && !layer.hidden && !Object.keys(seen).length) { clip.clipped.push(layer); noPart.push({ file, legacy, base: partBase, legacyBase }); continue; }
        // pupils stay a part, inside the layer they clip to, which then clips them as the PSD did (not the head's)
        const into = clip && pupils && !HEAD.test(clip.layer.name ?? '') ? sprites[parts.indexOf(clip)] : undefined;
        if (layer.clipping && !into) note('Clipping masks on these are not drawn: each is a part of its own', label);
        const part: PsdPart = { file, legacy, base: partBase, legacyBase, pose, layer, clipped: [], opacity: opacity * (layer.opacity ?? 1) };
        parts.push(part);
        if (hiddenAbove) folded.add(part);
        if (!layer.clipping) base = part;
        // cropped to the layer, placed where it is in the file; later layers draw in front
        // shortcut: a hidden layer forgets which pose group it was in; fine for one-group PSDs, store it if multi-pose alternates appear
        const shown = !off || !!(seen.talk || seen.eyes);
        const sprite: Sprite = { ...newSprite(id, file, shown ? [pose] : []), ...seen, at: [layer.left ?? 0, layer.top ?? 0], z: sprites.length };
        if (into) { sprite.parent = into.id; into.mask = true; }
        // hair swings, named so or in a folder named so ("Hair/left"); not a head or a face part kept in there
        if (HAIR.test([...folders, layer.name].join('/')) && !Object.keys(seen).length && !HEAD.test(layer.name ?? '')) applyPreset(sprite, 'hair', 1);
        sprites.push(sprite);
        sizes[id] = [w, h];
        if (!off) count++;
      }
    };
    walk(group.children ?? [], group.opacity ?? 1, posed ? `${group.name}/` : '', [], false);
    if (count) poses.push(pose);
    else warnings.push(`Pose "${pose}" has no visible layers: skipped`);
  }
  for (const s of sprites) s.show = s.show.filter(p => poses.includes(p)); // the skipped poses' named alternates

  if (parts.length > MAX_LAYERS && folded.size) {
    warnings.push(`The PSD has more than ${MAX_LAYERS} layers: the ${folded.size} in hidden folders are left out`);
    const kept = (_: unknown, i: number) => !folded.has(parts[i]);
    noPart.push(...[...folded].map(({ file, legacy, base, legacyBase }) => ({ file, legacy, base, legacyBase })));
    sprites = sprites.filter(kept);
    parts = parts.filter(kept);
  }
  if (!poses.length) throw new Error('This PSD has no visible layers to import');
  if (parts.length > MAX_LAYERS) throw new Error(`This PSD has ${parts.length} layers: the most is ${MAX_LAYERS}`);
  for (const [what, labels] of noted) warnings.push(`${what} (${labels.length} layer${labels.length === 1 ? '' : 's'}): ${some(labels)}`);
  const hidden = sprites.filter((s, i) => !s.show.length && parts[i].layer !== paper).length;
  if (hidden) warnings.push(`${hidden} hidden layer${hidden === 1 ? ' comes' : 's come'} in hidden: the Guide asks what each is (closed eyes, an open mouth…)`);

  // reload and aim are extras (a plain character, the template): only a file without an idle pose needs telling
  const missing = POSES.filter(p => !poses.includes(p));
  if (!poses.includes('idle')) warnings.push(`No group named ${missing.map(p => `"${p}"`).join(', ')}: name the top-level groups idle, reload and aim to get the usual poses`);

  const fallback = poses.includes('idle') ? 'idle' : poses[0];
  const states: State[] = [
    ...STANDARD_STATES.filter(s => poses.includes(s.pose)).map(s => ({ ...s })),
    { id: 'idle', pose: fallback, mode: 'hold', durationMs: 0, lingerMs: 0, recoil: false, bob: false, lean: 0.35 },
  ];

  const model: Model = {
    format: MODEL_FORMAT,
    version: MODEL_VERSION,
    name: name.slice(0, 60) || 'Imported PSD',
    mirror: false,
    canvas: { w: psd.width, h: psd.height },
    poses,
    sprites,
    states,
    motion: { aimReturn: 4, smooth: 0.12, talkBounce: 0, lean: { x: 40, y: 25, rot: 3 }, lively: 1, softBlink: false },
  };
  // a plain "eyes" or "mouth" next to a named "eyes closed" or "mouth open" is the other half of the pair, per pose
  for (const pose of poses) pairAlternates(sprites.flatMap((s, i) => (parts[i].pose === pose ? [{ s, name: parts[i].layer.name ?? '' }] : [])));
  // a layer named "head" (or "face") turns in 3D, carrying the parts drawn on it: the template's layers do this
  sprites.forEach((s, i) => HEAD.test(parts[i].layer.name ?? '') && s.show.length && makeHead(model, s, sizes));
  // and layers named "pupils" look around inside an eye that clips them (none: they stay put), "brows" lift with the voice
  for (const s of sprites) if ((s.look || s.brow !== undefined) && !fitFace(model, s, sizes)) delete s.look;
  return { model, parts, noPart, warnings };
}

export interface PsdMerge {
  model: Model;
  /** Layers to write, under the file names the model uses for them. */
  parts: PsdPart[];
  updated: number;
  /** Ids of the parts made for new layers, and of the parts no layer matched (left as they were). */
  added: string[];
  missing: string[];
}

/**
 * A newer version of a PSD, into a model made from it: layers match drawings by file name (from the PSD's
 * group, folder and layer names). Matched drawings get the new pixels and the layer's position in the file, with the
 * pivot kept where it was on the canvas; new layers become parts in front; the rest of the rig stays.
 * sizes: the current size of each part's first drawing, to keep a default (center) pivot in place.
 * Throws when layers that share a name changed in number: their art could land on other parts' drawings.
 */
export function mergePsd(current: Model, plan: PsdPlan, sizes: Record<string, [number, number]>): PsdMerge {
  const model: Model = structuredClone(current);
  const r = (v: number) => Math.round(v * 100) / 100;
  const where = new Map<string, { s: Sprite; j: number }>();
  for (const s of model.sprites) s.images.forEach((d, j) => where.set(d.src, { s, j }));
  // the drawing each layer updates: named after it, or as imports before 2.0 named it (without its folders). Layers
  // that match one drawing go first, so one layer's new name can't take the drawing another one had under the old.
  const srcOf = new Map<PsdPart, string>(), used = new Set<string>();
  for (const pass of [1, 2]) for (const p of plan.parts) {
    const can = [...new Set([p.file, p.legacy])].filter(f => where.has(f) && !used.has(f));
    if (srcOf.has(p) || !can.length || (pass === 1 && can.length > 1)) continue;
    srcOf.set(p, can[0]);
    used.add(can[0]);
  }
  // Layers that share a name are told apart by their number only (hair, hair-2): if there are more or fewer of them
  // than when the model was made, the numbers point at other layers' drawings. Art written to disk can't be undone.
  const all = [...plan.parts, ...(plan.noPart ?? [])]; // with the layers that are no part: they took numbers too
  const named = new Set(all.flatMap(p => [p.file, p.legacy])), shifted = new Set<string>();
  const noDrawing = new Set((plan.noPart ?? []).flatMap(p => [p.file, p.legacy])); // never had a drawing of its own
  for (const [key, file] of [['base', 'file'], ['legacyBase', 'legacy']] as const) {
    const count = new Map<string, number>();
    for (const p of all) count.set(p[key], (count.get(p[key]) ?? 0) + 1);
    for (const p of plan.parts) {
      if (srcOf.get(p) !== p[file]) continue;
      const base = p[key], k = count.get(base)!, next = numbered(base, k + 1) + '.png';
      if ((where.has(next) && !named.has(next)) || (k > 1 && !where.has(numbered(base, k) + '.png') && !noDrawing.has(numbered(base, k) + '.png'))) shifted.add(`"${p.layer.name ?? ''}"`);
    }
  }
  if (shifted.size) throw new Error(`Some layers share a name, and there are more or fewer of them than when the model was made: ${some([...shifted])}. `
    + 'Their art could land on the wrong parts, so nothing was changed. Give each of them a name of its own in the PSD and try again.');

  const layerAt = (p: PsdPart): [number, number] => [p.layer.left ?? 0, p.layer.top ?? 0];
  const parts: PsdPart[] = [], added: string[] = [];
  const idOf = new Map<string, string>(); // the PSD's part ids (its file names) -> the model's, for new parts' parents
  let updated = 0;

  // first drawings first: they place the part, the other drawings are placed from them
  for (const p of plan.parts) {
    const src = srcOf.get(p), hit = src ? where.get(src) : undefined;
    if (hit?.j !== 0) continue;
    const { s } = hit, [x, y] = layerAt(p);
    const dx = (s.at[0] - x) / s.scale, dy = (s.at[1] - y) / s.scale;
    const o = s.origin ?? (sizes[s.id] && [sizes[s.id][0] / 2, sizes[s.id][1] / 2]);
    if (o) s.origin = [r(o[0] + dx), r(o[1] + dy)];
    for (const d of s.images.slice(1)) { d.dx = r(d.dx + dx); d.dy = r(d.dy + dy); }
    s.at = [x, y];
    idOf.set(p.file.replace(/\.png$/, ''), s.id);
    parts.push({ ...p, file: src! });
    updated++;
  }
  const ids = new Set(model.sprites.map(s => s.id));
  let z = Math.max(0, ...model.sprites.map(s => s.z));
  for (const p of plan.parts) {
    const src = srcOf.get(p), hit = src ? where.get(src) : undefined, [x, y] = layerAt(p);
    if (hit?.j === 0) continue;
    if (hit) {
      const d = hit.s.images[hit.j];
      d.dx = r((x - hit.s.at[0]) / hit.s.scale);
      d.dy = r((y - hit.s.at[1]) / hit.s.scale);
      parts.push({ ...p, file: src! });
      updated++;
      continue;
    }
    const made = plan.model.sprites.find(s => s.images[0].src === p.file)!;
    const id = unique(made.id, ids), file = id + '.png';
    if (!model.poses.includes(p.pose)) { model.poses.push(p.pose); addStandardStates(model, p.pose); }
    model.sprites.push({ ...made, id, images: [{ src: file, dx: 0, dy: 0 }], z: ++z });
    idOf.set(made.id, id);
    parts.push({ ...p, file });
    added.push(id);
  }
  // a new part on a head (the PSD's "head" layer) goes on that head, whatever the model calls it
  for (const s of model.sprites)
    if (added.includes(s.id) && s.parent) {
      const to = idOf.get(s.parent);
      if (to) s.parent = to;
      else { delete s.parent; delete s.depth; }
    }
  const files = new Set(srcOf.values());
  const missing = model.sprites.filter(s => !added.includes(s.id) && !s.images.some(d => files.has(d.src))).map(s => s.id);
  model.canvas = plan.model.canvas;
  return { model, parts, updated, added, missing };
}

// A .puppet is a zip. PNGs are already compressed, so entries are stored as they are (method 0).
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(data: Uint8Array) {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Minimal zip writer: stored entries, ASCII names, files under 4 GB. */
export function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const local: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, name.length, true);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    local.push(new Uint8Array(lh.buffer), name, f.data);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + size;
  }
  const dirSize = central.reduce((n, a) => n + a.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, dirSize, true); end.setUint32(16, offset, true);
  const chunks = [...local, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(chunks.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/**
 * Minimal zip reader: the first file called name (in any folder, as the app's import takes it), stored or deflated;
 * null if there is none or the zip is one it can't walk (zip64...).
 */
export async function zipEntry(zip: Uint8Array, name: string): Promise<Uint8Array | null> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength), u16 = (i: number) => v.getUint16(i, true), u32 = (i: number) => v.getUint32(i, true);
  let end = zip.length - 22;
  while (end >= Math.max(0, zip.length - 65557) && u32(end) !== 0x06054b50) end--; // after it: a comment of up to 64 KB
  if (end < 0 || u32(end) !== 0x06054b50) return null;
  for (let at = u32(end + 16), k = u16(end + 10); k > 0 && at + 46 <= zip.length && u32(at) === 0x02014b50; k--) {
    const method = u16(at + 10), size = u32(at + 20), local = u32(at + 42), nameLength = u16(at + 28);
    const entry = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + u16(at + 30) + u16(at + 32);
    if (entry.split(/[\\/]/).pop() !== name || local + 30 > zip.length) continue;
    if (size === 0xffffffff || local === 0xffffffff) return null; // zip64: sizes elsewhere, not read here
    const start = local + 30 + u16(local + 26) + u16(local + 28), data = zip.slice(start, start + size);
    if (method === 0) return data;
    if (method !== 8) return null;
    return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  }
  return null;
}
