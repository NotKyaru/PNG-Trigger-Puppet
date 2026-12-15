// Turns a PNGTuber Plus model (.save: JSON, one entry per sprite, images inside as base64 PNG) into a model
// of ours, so an existing PNGTuber model gets the keyboard and mouse tracking on top.
//   - its parent tree, z order, drag, wobble, rotational drag, squash, ignore bounce and clipping carry over
//   - "show while talking / quiet" and "show while blinking / not" become talk and eyes visibility
//   - costumes 1..10 become poses with costume keys (unbound: picked in the Keys menu)
// PNGTuber Plus counts motion per frame at 60 fps; it's converted to seconds here, so it's close, not exact.
// Pure and unit-tested; editor/pngtuberImport.ts cuts sprite sheets into drawings and packs the .puppet.
import { MODEL_FORMAT, MODEL_VERSION, newSprite, type Model, type Sprite, type State } from './format';
import { MAX_LAYERS, MAX_SIDE, slug, unique } from './psd';

export interface PngtuberPart {
  id: string;
  png: Uint8Array;
  /** A horizontal sprite sheet of this many frames: cut into drawings `files` before saving. */
  frames: number;
  files: string[];
}

export interface PngtuberPlan {
  model: Model;
  parts: PngtuberPart[];
  warnings: string[];
}

const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const n = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Godot's var_to_str of a Vector2: "Vector2(72, -89)". */
function vec(v: unknown): [number, number] {
  const m = typeof v === 'string' ? /^Vector2\(\s*(-?[\d.e+-]+)\s*,\s*(-?[\d.e+-]+)\s*\)$/.exec(v) : null;
  return m ? [n(Number(m[1])), n(Number(m[2]))] : [0, 0];
}
/** Width and height from a PNG's header. */
function pngSize(png: Uint8Array): [number, number] | null {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.length < 24 || sig.some((b, i) => png[i] !== b)) return null;
  const u32 = (i: number) => ((png[i] << 24) | (png[i + 1] << 16) | (png[i + 2] << 8) | png[i + 3]) >>> 0;
  return [u32(16), u32(20)];
}
function base64(s: string): Uint8Array | null {
  try {
    const bin = atob(s.replace(/\s+/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function planPngtuber(doc: unknown, name: string): PngtuberPlan {
  if (!isObj(doc)) throw new Error('Not a PNGTuber Plus model: expected a .save file');
  const items = Object.values(doc).filter(v => isObj(v) && v.type === 'sprite' && n(v.identification, NaN) === v.identification);
  if (!items.length) throw new Error('Not a PNGTuber Plus model: no sprites inside');
  if (items.length > MAX_LAYERS) throw new Error(`This model has ${items.length} sprites; at most ${MAX_LAYERS} are supported`);
  const warnings: string[] = [];
  const byGodotId = new Map(items.map(it => [it.identification as number, it]));
  const label = (it: Record<string, any>) => (typeof it.path === 'string' ? it.path.split(/[\\/]/).pop()! : `sprite ${it.identification}`);

  // where each sprite's node sits at rest: its pos is relative to its parent's sprite node
  const world = new Map<number, [number, number]>();
  const place = (it: Record<string, any>, depth = 0): [number, number] => {
    const known = world.get(it.identification);
    if (known) return known;
    const [x, y] = vec(it.pos);
    const parent = byGodotId.get(it.parentId);
    const [px, py] = parent && depth < 64 ? place(parent, depth + 1) : [0, 0];
    const p: [number, number] = [x + px, y + py];
    world.set(it.identification, p);
    return p;
  };

  // costumes: one pose per distinct set of visible sprites; costume 1 is the default look
  const layers = (it: Record<string, any>) => {
    let list: unknown = null;
    try { list = typeof it.costumeLayers === 'string' ? JSON.parse(it.costumeLayers) : null; } catch { /* old save: all on */ }
    const on = Array.isArray(list) ? list.map(v => v !== 0) : [];
    while (on.length < 10) on.push(true);
    return on;
  };
  const columns = Array.from({ length: 10 }, (_, j) => items.map(it => layers(it)[j]).join());
  const costumes: number[] = [];
  columns.forEach((col, j) => { if (!costumes.some(k => columns[k] === col)) costumes.push(j); });
  const poseOf = (j: number) => (j === 0 ? 'idle' : `costume-${j + 1}`);
  const poses = costumes.map(poseOf);

  const ids = new Set<string>(), parts: PngtuberPart[] = [], sprites: Sprite[] = [], spriteOf = new Map<number, Sprite>();
  for (const [index, it] of items.entries()) {
    const png = typeof it.imageData === 'string' ? base64(it.imageData) : null;
    const size = png && pngSize(png);
    if (!png || !size) { warnings.push(`${label(it)}: its image isn't inside the file (an older PNGTuber Plus save?), so it's left out`); continue; }
    const frames = clamp(Math.round(n(it.frames, 1)), 1, 64);
    const fw = size[0] / frames, h = size[1]; // a sprite sheet is cut into frames: each one counts, not the sheet
    if (fw > MAX_SIDE || h > MAX_SIDE) { warnings.push(`${label(it)} is larger than ${MAX_SIDE} px: left out`); continue; }
    const id = unique(slug(label(it).replace(/\.\w+$/, '')) || `part-${index + 1}`, ids);
    const files = frames > 1 ? Array.from({ length: frames }, (_, k) => `${id}-${k + 1}.png`) : [`${id}.png`];
    parts.push({ id, png, frames, files });

    const [wx, wy] = place(it), [ox, oy] = vec(it.offset);
    const sp = newSprite(id, files[0], costumes.filter(j => layers(it)[j]).map(poseOf));
    sp.images = files.map(src => ({ src, dx: 0, dy: 0 }));
    sp.at = [wx + ox - fw / 2, wy + oy - h / 2]; // the image is centred on its node, shifted by offset
    sp.origin = [fw / 2 - ox, h / 2 - oy]; // and turns around the node
    // drag: each frame it moves 1/drag of the way to where it should be; ours is a spring that settles in about drag/4 s
    const d = n(it.drag);
    sp.drag = d > 1 ? clamp(-4 / (60 * Math.log(1 - 1 / d)), 0, 1) : 0;
    // wobble: sin(frame * frq) * amp. Ours has one speed for both axes.
    // shortcut: x and y at different speeds become the faster one, add a speed per axis if models need it.
    const xa = n(it.xAmp), ya = n(it.yAmp);
    const frq = Math.max(xa ? Math.abs(n(it.xFrq)) : 0, ya ? Math.abs(n(it.yFrq)) : 0);
    sp.wobble = { x: xa, y: ya, rot: 0, speed: clamp((frq * 60) / (2 * Math.PI), 0, 20) };
    // rotational drag: it swings with up/down movement (the hop); ours is per 10 px. Sideways too, for the lean.
    sp.rotDragY = sp.rotDrag = n(it.rotDrag) * 10;
    sp.rotLimit = clamp(Math.max(Math.abs(n(it.rLimitMin, -180)), Math.abs(n(it.rLimitMax, 180))), 0, 180);
    sp.squash = clamp(n(it.stretchAmount), 0, 1);
    sp.ignoreBounce = it.ignoreBounce === true;
    sp.mask = it.clipped === true;
    // flips a frame every int(max(speed, 360) / speed) frames at 60 fps
    const speed = n(it.animSpeed);
    if (frames > 1 && speed > 0) sp.fps = clamp(60 / Math.floor(Math.max(speed, 360) / speed), 0, 120);
    if (it.showTalk === 1) sp.talk = 'quiet';
    if (it.showTalk === 2) sp.talk = 'talking';
    if (it.showBlink === 1) sp.eyes = 'open';
    if (it.showBlink === 2) sp.eyes = 'closed';
    if (typeof it.toggle === 'string' && it.toggle && it.toggle !== 'null') {
      sp.toggle = `toggle-${id}`.slice(0, 40);
      warnings.push(`${id} showed and hid with "${it.toggle}": pick its key in Keys (Show/hide ${id})`);
    }
    sprites.push(sp);
    spriteOf.set(it.identification, sp);
  }
  if (!sprites.length) throw new Error('None of the sprites in this file has its image inside');

  // parents: the nearest one that made it in (a left-out sprite's children move up to its parent)
  for (const it of items) {
    const sp = spriteOf.get(it.identification);
    let p = byGodotId.get(it.parentId);
    for (let k = 0; p && !spriteOf.has(p.identification) && k < 64; k++) p = byGodotId.get(p.parentId);
    if (sp && p && spriteOf.get(p.identification) !== sp) sp.parent = spriteOf.get(p.identification)!.id;
  }
  // its z_index is absolute; same z draws in file order
  const order = items.filter(it => spriteOf.has(it.identification)).map((it, i) => ({ sp: spriteOf.get(it.identification)!, z: n(it.zindex), i }));
  order.sort((a, b) => a.z - b.z || a.i - b.i).forEach((o, rank) => (o.sp.z = rank));

  // its (0, 0) is the middle of its window: move everything onto a canvas around the art, with room to move
  const PAD = 60;
  const sizes = new Map(parts.map(p => [p.id, pngSize(p.png)!]));
  const box = sprites.map(s => { const [w, h] = sizes.get(s.id)!; const fw = w / (s.images.length || 1); return [s.at[0], s.at[1], s.at[0] + fw, s.at[1] + h]; });
  const minX = Math.min(...box.map(b => b[0])) - PAD, minY = Math.min(...box.map(b => b[1])) - PAD;
  const maxX = Math.max(...box.map(b => b[2])) + PAD, maxY = Math.max(...box.map(b => b[3])) + PAD;
  for (const s of sprites) s.at = [Math.round(s.at[0] - minX), Math.round(s.at[1] - minY)];

  const base = { durationMs: 0, lingerMs: 0, recoil: false, bob: false, lean: 0.35 };
  const states: State[] = poses.length > 1 ? costumes.map(j => ({ id: `costume-${j + 1}`, pose: poseOf(j), action: `costume-${j + 1}`, mode: 'switch' as const, ...base })) : [];
  states.push({ id: 'idle', pose: 'idle', mode: 'hold', ...base });
  if (poses.length > 1) warnings.push(`Costumes become poses: pick a key for each in Keys (${poses.map(p => `Wear "${p}"`).join(', ')}; PNGTuber Plus used the keys 1 to 0)`);

  const model: Model = {
    format: MODEL_FORMAT,
    version: MODEL_VERSION,
    name: name.trim() || 'PNGTuber model',
    mirror: false,
    canvas: { w: Math.ceil(maxX - minX), h: Math.ceil(maxY - minY) },
    poses,
    sprites,
    states,
    // PNGTuber Plus hops when you start talking: 250 px/s up against 1000 px/s² gravity, about 30 px
    motion: { aimReturn: 4, smooth: 0.12, talkBounce: 30, lean: { x: 40, y: 25, rot: 3 }, lively: 1, softBlink: false },
  };
  return { model, parts, warnings };
}
