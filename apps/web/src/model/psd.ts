// Turns a layered PSD (from Photoshop, Clip Studio, Krita, Procreate, Photopea...) into a model:
// each top-level group is a pose ("idle", "reload", "aim"), each layer inside it a sprite shown in that
// pose, cropped to the layer and placed where it is in the file, stacked bottom to top. Hidden layers (closed
// eyes, an open mouth: alternates artists keep hidden) come in too, shown in no pose until someone sets them up.
// A file without groups becomes a single "idle" pose.
// This file only plans the import (pure, unit-tested); editor/psdImport.ts draws the pixels.
import type { Layer as PsdLayer, Psd } from 'ag-psd';
import { fitFace, makeHead, type Sizes } from './depth';
import { addStandardStates, MODEL_FORMAT, MODEL_VERSION, newSprite, STANDARD_STATES, type Model, type Sprite, type State } from './format';
import { guessVisibility } from './pngs';

export const MAX_SIDE = 8000; // px, canvas and each layer
export const MAX_LAYERS = 200;

export interface PsdPart {
  file: string;
  pose: string;
  layer: PsdLayer;
  /** Layer opacity times the opacity of the groups around it. */
  opacity: number;
}

export interface PsdPlan {
  model: Model;
  parts: PsdPart[];
  /** Things the import can't reproduce; shown before importing. */
  warnings: string[];
}

export const slug = (s: string | undefined) =>
  (s ?? '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export function unique(base: string, taken: Set<string>, suffix = '') {
  let name = base + suffix, n = 2;
  while (taken.has(name)) name = `${base}-${n++}${suffix}`;
  taken.add(name);
  return name;
}

function hasEffects(layer: PsdLayer) {
  const fx = layer.effects;
  if (!fx || fx.disabled) return false;
  return Object.entries(fx).some(([k, v]) =>
    k !== 'disabled' && k !== 'scale' && (Array.isArray(v) ? v.some(e => e?.enabled !== false) : !!v && typeof v === 'object' && (v as { enabled?: boolean }).enabled !== false));
}


export function planPsd(psd: Psd, name: string): PsdPlan {
  if (psd.width > MAX_SIDE || psd.height > MAX_SIDE) throw new Error(`The canvas is ${psd.width}×${psd.height}: the most is ${MAX_SIDE}×${MAX_SIDE} px`);
  if ((psd.bitsPerChannel ?? 8) > 8) throw new Error('This PSD uses 16 or 32 bits per channel: save it as 8 bits (Image → Mode → 8 Bits/Channel)');

  const warnings: string[] = [];
  const parts: PsdPart[] = [];
  const poses: string[] = [];
  const sprites: Sprite[] = [];
  const poseNames = new Set<string>(), ids = new Set<string>(), sizes: Sizes = {};
  let hidden = 0;

  const top = psd.children ?? [];
  const groups = top.filter(l => l.children);
  const loose = top.filter(l => !l.children && !l.hidden);
  if (groups.length && loose.length) warnings.push(`Layers outside a pose group are skipped: ${loose.map(l => `"${l.name}"`).join(', ')}`);

  // Top-level groups are imported even when hidden: artists often hide the poses they aren't drawing.
  const sources = groups.length ? groups : [{ name: 'idle', children: top }];
  // A single group that isn't named after another pose is the character itself ("Folder 1"): idle.
  const loneIdle = groups.length === 1 && !['reload', 'aim'].includes(slug(groups[0].name));
  for (const group of sources) {
    const pose = unique(loneIdle ? 'idle' : slug(group.name) || 'pose', poseNames);
    let count = 0;
    const walk = (children: PsdLayer[], opacity: number, where: string, hiddenAbove: boolean) => {
      for (const layer of children) {
        const label = `"${where}${layer.name ?? ''}"`;
        const off = hiddenAbove || !!layer.hidden;
        if (layer.children) { walk(layer.children, opacity * (layer.opacity ?? 1), `${where}${layer.name}/`, off); continue; }
        if (layer.adjustment) { warnings.push(`${label} is an adjustment layer: skipped`); continue; }
        const w = (layer.right ?? 0) - (layer.left ?? 0), h = (layer.bottom ?? 0) - (layer.top ?? 0);
        if (w <= 0 || h <= 0) continue; // empty layer
        if (w > MAX_SIDE || h > MAX_SIDE) { warnings.push(`${label} is ${w}×${h} px, bigger than ${MAX_SIDE}: skipped`); continue; }
        if (layer.blendMode && layer.blendMode !== 'normal') warnings.push(`${label} uses blend mode "${layer.blendMode}": drawn as Normal`);
        if (hasEffects(layer)) warnings.push(`${label} has layer effects (shadow, stroke, glow…): they are not drawn, merge them into the layer first`);
        if (layer.clipping) warnings.push(`${label} is a clipping mask: drawn unclipped`);
        if (layer.mask && !layer.mask.disabled) warnings.push(`${label} has a layer mask: ignored, apply it first`);
        const id = unique(`${pose}-${slug(layer.name) || 'layer'}`.slice(0, 36), ids), file = id + '.png';
        parts.push({ file, pose, layer, opacity: opacity * (layer.opacity ?? 1) });
        // cropped to the layer, placed where it is in the file; later layers draw in front
        // shortcut: a hidden layer forgets which pose group it was in; fine for one-group PSDs, store it if multi-pose alternates appear
        // eyes and mouths named so ("eyes closed", "mouth open") show when they should, even if hidden in the file
        const seen: Partial<Sprite> = guessVisibility(layer.name ?? '');
        if (/\b(pupils?|iris(es)?)\b/i.test(layer.name ?? '')) Object.assign(seen, { eyes: 'open', look: { x: 0, y: 0 } }); // fitted below
        else if (/\b(eye)?brows?\b/i.test(layer.name ?? '')) seen.brow = 0;
        const shown = !off || !!(seen.talk || seen.eyes);
        sprites.push({ ...newSprite(id, file, shown ? [pose] : []), ...seen, at: [layer.left ?? 0, layer.top ?? 0], z: sprites.length });
        sizes[id] = [w, h];
        if (!shown) hidden++;
        if (!off) count++;
      }
    };
    walk(group.children ?? [], group.opacity ?? 1, groups.length ? `${group.name}/` : '', false);
    if (count) poses.push(pose);
    else warnings.push(`Pose "${pose}" has no visible layers: skipped`);
  }

  if (!poses.length) throw new Error('This PSD has no visible layers to import');
  if (parts.length > MAX_LAYERS) throw new Error(`This PSD has ${parts.length} layers: the most is ${MAX_LAYERS}`);
  if (hidden) warnings.push(`${hidden} hidden layer${hidden === 1 ? ' comes' : 's come'} in hidden: the Guide asks what each is (closed eyes, an open mouth…)`);

  const missing = ['idle', 'reload', 'aim'].filter(p => !poses.includes(p));
  if (missing.length) warnings.push(`No group named ${missing.map(p => `"${p}"`).join(', ')}: name the top-level groups idle, reload and aim to get the usual poses`);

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
  // a layer named "head" (or "face") turns in 3D, carrying the parts drawn on it: the template's layers do this
  sprites.forEach((s, i) => /^\s*(head|face)\s*$/i.test(parts[i].layer.name ?? '') && s.show.length && makeHead(model, s, sizes));
  // and layers named "pupils" look around inside the eyes, "brows" lift with the voice
  for (const s of sprites) if (s.look || s.brow !== undefined) fitFace(model, s, sizes);
  return { model, parts, warnings };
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
 * group and layer names). Matched drawings get the new pixels and the layer's position in the file, with the
 * pivot kept where it was on the canvas; new layers become parts in front; the rest of the rig stays.
 * sizes: the current size of each part's first drawing, to keep a default (center) pivot in place.
 */
export function mergePsd(current: Model, plan: PsdPlan, sizes: Record<string, [number, number]>): PsdMerge {
  const model: Model = structuredClone(current);
  const r = (v: number) => Math.round(v * 100) / 100;
  const where = new Map<string, { s: Sprite; j: number }>();
  for (const s of model.sprites) s.images.forEach((d, j) => where.set(d.src, { s, j }));
  const layerAt = (p: PsdPart): [number, number] => [p.layer.left ?? 0, p.layer.top ?? 0];
  const parts: PsdPart[] = [], added: string[] = [];
  const idOf = new Map<string, string>(); // the PSD's part ids (its file names) -> the model's, for new parts' parents
  let updated = 0;

  // first drawings first: they place the part, the other drawings are placed from them
  for (const p of plan.parts) {
    const hit = where.get(p.file);
    if (hit?.j !== 0) continue;
    const { s } = hit, [x, y] = layerAt(p);
    const dx = (s.at[0] - x) / s.scale, dy = (s.at[1] - y) / s.scale;
    const o = s.origin ?? (sizes[s.id] && [sizes[s.id][0] / 2, sizes[s.id][1] / 2]);
    if (o) s.origin = [r(o[0] + dx), r(o[1] + dy)];
    for (const d of s.images.slice(1)) { d.dx = r(d.dx + dx); d.dy = r(d.dy + dy); }
    s.at = [x, y];
    idOf.set(p.file.replace(/\.png$/, ''), s.id);
    parts.push(p);
    updated++;
  }
  const ids = new Set(model.sprites.map(s => s.id));
  let z = Math.max(0, ...model.sprites.map(s => s.z));
  for (const p of plan.parts) {
    const hit = where.get(p.file), [x, y] = layerAt(p);
    if (hit?.j === 0) continue;
    if (hit) {
      const d = hit.s.images[hit.j];
      d.dx = r((x - hit.s.at[0]) / hit.s.scale);
      d.dy = r((y - hit.s.at[1]) / hit.s.scale);
      parts.push(p);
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
  const files = new Set(plan.parts.map(p => p.file));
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
