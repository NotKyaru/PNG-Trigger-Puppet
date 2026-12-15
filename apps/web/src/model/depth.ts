// A head that turns in 3D, as the simple screens and the PSD import set it up: which parts ride on the head and
// where on it each one is (behind, level with it, on the face, sticking out in front), stored as the parts' depth;
// and how far pupils look and brows lift, fitted to the art. Pure, unit-tested.
import { MAX_FACE_MOVE, type Model, type Sprite } from './format';

/** Size of each part's first drawing, in px of the image. */
export type Sizes = Record<string, [number, number]>;
export type Place = 'off' | 'back' | 'level' | 'face' | 'front';
/** How far in front of the head each place is, in head sizes (the mean of the head drawing's sides). */
export const PLACES = { back: -0.3, level: 0, face: 0.15, front: 0.3 } as const;
type OnHead = keyof typeof PLACES;

/** The head a part is on, else a head in one of its poses (each pose can have its own). */
export const headFor = (model: Model, s: Sprite) =>
  model.sprites.find(h => h.turn && within(model, s.id, h.id)) ?? model.sprites.find(h => h.turn && h.show.some(p => s.show.includes(p)));

export function within(model: Model, id: string, ancestor: string) {
  const byId = new Map(model.sprites.map(s => [s.id, s]));
  for (let s = byId.get(id), n = 0; s && n < 256; s = s.parent ? byId.get(s.parent) : undefined, n++) if (s.id === ancestor) return true;
  return false;
}

const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
const headSize = (head: Sprite, sizes: Sizes) => ((sizes[head.id]?.[0] ?? 0) + (sizes[head.id]?.[1] ?? 0)) / 2 * head.scale;
/** Where a part's first drawing is on the canvas (rotation left out). */
function boxOf(s: Sprite, sizes: Sizes) {
  const [w, h] = sizes[s.id] ?? [0, 0];
  return { l: s.at[0], t: s.at[1], r: s.at[0] + w * s.scale, b: s.at[1] + h * s.scale };
}
/** Parts that never come onto the head by themselves, even when drawn over it. */
const NOT_HEAD = /\b(body|torso|chest|shoulders?|arms?|hands?|legs?|neck|gun|weapon)\b/;

/** Where a part on the head most likely is: from its name, what it is, and whether it is drawn in front of the head. */
export function guessPlace(s: Sprite, head: Sprite): OnHead {
  const w = words(s.id);
  if (/\b(bangs?|fringe|nose|front ?hair)\b/.test(w)) return 'front';
  if (/\b(back|behind|ponytails?|pony|buns?|twin ?tails?|tails?)\b/.test(w)) return 'back';
  if (/\b(ears?|side ?hair)\b/.test(w)) return 'level';
  if (s.eyes || s.talk || /\b(eyes?|pupils?|iris|brows?|eyebrows?|lash(es)?|mouth|blush|cheeks?|tears?|freckles?)\b/.test(w)) return 'face';
  return s.z < head.z ? 'back' : 'face';
}

/** Where a part is on the head ('off' = not on it, '' = a depth fine-tuned in Advanced). */
export function placeOf(model: Model, s: Sprite, head: Sprite, sizes: Sizes): Place | '' {
  if (!within(model, s.id, head.id)) return 'off';
  const R = headSize(head, sizes), d = (s.depth ?? 0) / (R || 1);
  return (Object.keys(PLACES) as OnHead[]).find(k => Math.abs(PLACES[k] - d) < 0.02) ?? '';
}

/** Whether a part can be taken off the head here (a part on another part, like a pupil, goes with that part). */
export const canLeave = (model: Model, s: Sprite, head: Sprite) => s.parent === head.id || !within(model, s.id, head.id);

/** Puts a part on the head at a place, moving it onto the head if needed, or off it. Its art doesn't move. */
export function setPlace(model: Model, s: Sprite, head: Sprite, p: Place, sizes: Sizes) {
  if (s === head || within(model, head.id, s.id)) return;
  if (p === 'off') {
    if (s.parent !== head.id) return;
    if (head.parent) s.parent = head.parent;
    else delete s.parent;
    delete s.depth;
    return;
  }
  if (!within(model, s.id, head.id)) s.parent = head.id;
  const d = Math.round(PLACES[p] * headSize(head, sizes));
  if (d) s.depth = d;
  else delete s.depth;
}

/** Every part on the head without a depth gets a guessed one. */
export function fillDepths(model: Model, head: Sprite, sizes: Sizes) {
  for (const s of model.sprites)
    if (s !== head && s.depth === undefined && within(model, s.id, head.id)) setPlace(model, s, head, guessPlace(s, head), sizes);
}

/**
 * Makes a part the head that turns in 3D. The parts next to it in the tree that are drawn on it (eyes, bangs) or
 * mostly over it (back hair) come onto it, and the parts on it get a guessed depth. Their art doesn't move.
 */
export function makeHead(model: Model, head: Sprite, sizes: Sizes) {
  head.turn ??= { x: 15, y: 8, curve: 1 };
  const box = (s: Sprite) => boxOf(s, sizes);
  const H = box(head), mx = (H.r - H.l) * 0.1, my = (H.b - H.t) * 0.1;
  for (const s of model.sprites) {
    if (s === head || s.turn || s.parent !== head.parent || !sizes[s.id] || NOT_HEAD.test(words(s.id))) continue;
    if (s.show.length && !s.show.some(p => head.show.includes(p))) continue; // another pose's part
    const b = box(s), cx = (b.l + b.r) / 2, cy = (b.t + b.b) / 2;
    const over = Math.max(0, Math.min(b.r, H.r) - Math.max(b.l, H.l)) * Math.max(0, Math.min(b.b, H.b) - Math.max(b.t, H.t));
    const centered = cx > H.l - mx && cx < H.r + mx && cy > H.t - my && cy < H.b + my;
    if (centered || over >= 0.6 * (b.r - b.l) * (b.b - b.t)) s.parent = head.id;
  }
  fillDepths(model, head, sizes);
}

/**
 * Fits pupils and brows to the art: pupils go inside the open eyes drawn around them (in the same pose), which then
 * clip them, and look about a sixth of the eye's height sideways (a quarter of their own height with no eye); brows
 * lift by 3% of the head (15 px with no head). Returns the eye that clips the pupils, if any.
 */
export function fitFace(model: Model, s: Sprite, sizes: Sizes) {
  const px = (v: number, least: number) => Math.min(MAX_FACE_MOVE, Math.max(least, Math.round(v)));
  let eye: Sprite | undefined;
  if (s.look) {
    const b = boxOf(s, sizes);
    const around = (e: Sprite) => { const o = boxOf(e, sizes); return o.l <= b.l && o.t <= b.t && o.r >= b.r && o.b >= b.b; };
    // the part a PSD clipping mask already put it in (eye-sized: not a whole head that clips its children), else an
    // open eye around it
    eye = model.sprites.find(e => e.id === s.parent && e.mask && sizes[e.id] && around(e) && boxOf(e, sizes).b - boxOf(e, sizes).t <= 3 * (b.b - b.t))
      ?? model.sprites.find(e => e !== s && e.eyes === 'open' && !e.look && sizes[e.id] && e.show.some(p => s.show.includes(p)) && !within(model, e.id, s.id) && around(e));
    // from the eye (a pupil is about 5/8 of its height): a stray pixel in the pupils' layer can't make them swing far
    const h = eye ? (sizes[eye.id]?.[1] ?? 0) * eye.scale * 0.625 : (sizes[s.id]?.[1] ?? 0) * s.scale;
    s.look = { x: px(0.25 * h, 2), y: px(0.12 * h, 1) };
    if (eye && !within(model, s.id, eye.id)) {
      s.parent = eye.id;
      eye.mask = true;
      if (eye.depth !== undefined) s.depth = eye.depth;
      else delete s.depth;
    }
  }
  if (s.brow !== undefined) {
    const head = headFor(model, s);
    s.brow = Math.min(MAX_FACE_MOVE, Math.round(head ? 0.03 * headSize(head, sizes) : 15) || 15);
  }
  return eye;
}
