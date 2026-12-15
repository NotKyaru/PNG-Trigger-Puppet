// The PNG-Trigger Puppet file formats: a model (art + rig + pose rules, shareable as a .puppet zip) and a
// profile (keybinds and per-game settings). Both carry a format marker and a version number.
// loadModel/loadProfile validate and fill defaults, so the rest of the app can trust what it gets.

export const MODEL_FORMAT = 'png-trigger-puppet/model';
export const PROFILE_FORMAT = 'png-trigger-puppet/profile';
/** 4 since 2.0, so a 1.x app (it reads 3 only) refuses a 2.0 model instead of dropping its head turns, depth, pupils, brows and bend. */
export const MODEL_VERSION = 4;
/** Model versions this app reads: 3 is 4 without the 2.0 fields, which all have defaults. */
const MODEL_VERSIONS = [3, MODEL_VERSION];
export const PROFILE_VERSION = 1;
/** Most parts a model can have. */
export const MAX_SPRITES = 1000;
/** Most a pupil looks around or a brow lifts, in px. */
export const MAX_FACE_MOVE = 1000;
/** Firing kicks recoil in states that allow it; this action name means "shoot". */
export const FIRE_ACTION = 'fire';

export interface Wobble {
  /** Sway amplitudes: px, px, degrees. */
  x: number;
  y: number;
  rot: number;
  /** Cycles per second. */
  speed: number;
}

/** One drawing of a part: an image file in the model folder, placed dx/dy image px from the first drawing. */
export interface Drawing {
  src: string;
  dx: number;
  dy: number;
}

/**
 * One part of the rig. Positions are in canvas pixels (the art's own size), so changing a sprite's
 * parent never moves its art: the parent only decides whose motion it follows.
 */
export interface Sprite {
  id: string;
  /** Its drawings. The first shows unless a key or fps picks another. */
  images: Drawing[];
  parent?: string;
  /** Top-left corner of the image, in canvas px. */
  at: [number, number];
  /** Point it rotates around, in px of the image. Default: its center. */
  origin?: [number, number];
  /** Resting rotation in degrees. */
  rot: number;
  /** Image size multiplier (an image drawn smaller or larger than the canvas). Grows from the top-left corner. */
  scale: number;
  /** Stack order: higher draws in front. Independent of the parent. */
  z: number;
  /** Poses it shows in. */
  show: string[];
  /** Only shows while this action is held (muzzle flash while firing). */
  while?: string;
  /** Only shows while you talk, or only while you are quiet (microphone). */
  talk?: 'talking' | 'quiet';
  /** Only shows while the eyes are open, or only while they blink shut (the whole model blinks at once). */
  eyes?: 'open' | 'closed';
  /** Pressing this action shows or hides it (a hotkey, bound in the profile). */
  toggle?: string;
  /** Clips its children to its own shape. */
  mask: boolean;
  /** Cycles through its drawings this many times a second (0 = only keys switch them). */
  fps: number;
  /** Blinks now and then: runs through its other drawings (closing eyes) and back to the first. */
  blink: boolean;
  /** Follow-through: 0 moves rigidly with its parent, 1 trails far behind. */
  drag: number;
  /** Springiness of the follow-through: 0 settles smoothly, 1 bounces. */
  spring: number;
  /** Degrees of tilt per 10 px it trails behind sideways; limited to ±rotLimit. */
  rotDrag: number;
  /** The same for trailing up or down (the talk hop, a reload bob): degrees per 10 px. */
  rotDragY: number;
  rotLimit: number;
  /** Stretch and squash with vertical movement (0..1). */
  squash: number;
  wobble: Wobble;
  /** Extra lean toward mouse movement, on top of the whole model's (negative drags behind). */
  lean: number;
  /** Extra kick when firing. */
  recoil: number;
  /** Stays still when the whole model bobs (reload bounce, breathing). */
  ignoreBounce: boolean;
  /** Follow-through only tilts it: the pivot stays attached (chains, hair). */
  pin: boolean;
  /**
   * Turns in 3D, like a head: at full mouse lean up to x degrees left/right and y degrees up/down, plus a slow
   * sway of its own. The parts it carries slide by their depth. curve (0..1): it turns as a round shape, not a flat
   * card: its middle moves more than its edges, and so do the parts on it.
   */
  turn?: { x: number; y: number; curve?: number };
  /** Inside a part that turns: how far in front of it (negative: behind), in canvas px. */
  depth?: number;
  /** Pupils: how far they look around (where the head looks, glances, small darts), in px each way. */
  look?: { x: number; y: number };
  /** Brows: how far they lift with your voice, in px (they dip a little while an action is on). */
  brow?: number;
  /** A part that swings (follow-through, wobble): 0 = swings stiffly, 1 = bends along its length from the hang point. */
  bend?: number;
}

/**
 * A moment of a state's animation for one sprite: an offset from where it rests (canvas px, degrees
 * around its pivot) and its opacity. Between keys it eases; it starts and ends at rest unless keyed there.
 */
export interface Key {
  /** ms since the state started. */
  t: number;
  x: number;
  y: number;
  rot: number;
  /** Opacity 0..1. */
  a: number;
  /** Switches to this drawing (index into the sprite's images) from here on. */
  img?: number;
  /** How it moves on to the next key: smooth (default), linear, in (speeds up), out (slows down), step (jumps). */
  ease?: Ease;
}

export type Ease = 'linear' | 'in' | 'out' | 'step';
export const EASES: readonly Ease[] = ['linear', 'in', 'out', 'step'];

export type Mode = 'hold' | 'press' | 'switch';

/** A pose rule. The first state in the list that is active wins. */
export interface State {
  id: string;
  pose: string;
  /** Action that triggers it. Without one, the state is always active (use it last, as the fallback). */
  action?: string;
  /**
   * hold: active while the action is held. press: plays for durationMs after a press.
   * switch: a costume. A press makes it the one that stays on until another costume's key is pressed.
   */
  mode: Mode;
  durationMs: number;
  /** hold: stays active this long after release. */
  lingerMs: number;
  /** Firing kicks recoil in this state. */
  recoil: boolean;
  /** Bouncing motion (reloading). */
  bob: boolean;
  /** How much the body leans with mouse movement (0..1). */
  lean: number;
  /**
   * Animation per sprite id while this state is on. It lasts durationMs (or until its last key);
   * in hold states it loops.
   */
  keys?: Record<string, Key[]>;
  /**
   * An idle extra (a glance, a fidget): without an action, it plays its animation about every this many
   * seconds, while no state with an action is on. Place it above the fallback.
   */
  every?: number;
  /** The pose it shows instead while a costume is on: costume state id -> pose (a maid reload in the maid costume). */
  costumes?: Record<string, string>;
}

export interface Model {
  format: typeof MODEL_FORMAT;
  version: typeof MODEL_VERSION;
  name: string;
  mirror: boolean;
  /** Art size in px. Without it, the size of the first sprite's image is used. */
  canvas?: { w: number; h: number };
  /** Pose names, in the order the preview buttons show them. */
  poses: string[];
  sprites: Sprite[];
  states: State[];
  /** aimReturn: how fast the lean drifts back (per s). smooth: seconds the lean lags the mouse (0 = none). */
  /** talkBounce: how high (screen px) the model hops when you start talking (0 = not). */
  /**
   * lively: how alive it looks when nothing happens, 0 (calm: the plain motion) to 2. It scales the glances of a
   * head that turns, the breathing, how far the mouth opens with your voice and how far the body lags the head.
   * softBlink: open eyes close smoothly before the closed ones show, instead of swapping at once.
   */
  motion: { aimReturn: number; smooth: number; talkBounce: number; lean: { x: number; y: number; rot: number }; lively: number; softBlink: boolean };
}

export interface Profile {
  format: typeof PROFILE_FORMAT;
  version: typeof PROFILE_VERSION;
  name: string;
  /** action name -> Windows virtual-key code (1 = left mouse, 2 = right mouse, 82 = R ...) */
  keys: Record<string, number>;
  mouseSens: number;
  fireIntervalMs: number;
  /** Microphone: on, which one (a device name; none = the Windows default), the loudness (0..100 = -60..0 dB) that counts as talking. */
  mic: { on: boolean; device?: string; threshold: number };
}

export class FormatError extends Error {
  constructor(public problems: string[]) {
    super(problems.join('\n'));
    this.name = 'FormatError';
  }
}

const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPair = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(isNum);
/** File names inside a model folder: no paths, nothing hidden. */
export const isPlainFileName = (s: unknown): s is string =>
  typeof s === 'string' && /^[\w\-. ()]{1,199}$/.test(s) && !s.startsWith('.');
export const isId = (s: unknown): s is string => typeof s === 'string' && /^[\w-]{1,40}$/.test(s);

// Only the versions listed are read: anything else is refused with a clear message.
function checkHeader(doc: unknown, format: string, versions: readonly number[], what: string): any {
  if (!isObj(doc) || doc.format !== format) throw new FormatError([`Not a PNG-Trigger Puppet ${what} ("format" must be "${format}")`]);
  const v = doc.version, newest = Math.max(...versions);
  if (!isNum(v)) throw new FormatError([`This ${what}'s format "version" must be a number, like ${newest}`]);
  if (v > newest) throw new FormatError([`This ${what} was made with a newer PNG-Trigger Puppet: update the app to open it`]);
  if (!versions.includes(v)) throw new FormatError([`This ${what} is format version ${v}: this PNG-Trigger Puppet reads version ${versions.join(' and ')}`]);
  return doc;
}

export function loadModel(doc: unknown): Model {
  const m = checkHeader(doc, MODEL_FORMAT, MODEL_VERSIONS, 'model');
  const problems: string[] = [];
  const num = (v: unknown, fallback: number, where: string, min = -Infinity, max = Infinity) => {
    if (v === undefined) return fallback;
    if (!isNum(v) || v < min || v > max) {
      problems.push(`${where} must be a number${min > -Infinity ? ` from ${min}` : ''}${max < Infinity ? ` to ${max}` : ''}`);
      return fallback;
    }
    return v;
  };
  const optId = (v: unknown, where: string) => {
    if (v === undefined || v === '') return undefined;
    if (!isId(v)) { problems.push(`${where} may use letters, digits, - and _`); return undefined; }
    return v;
  };

  const poses: string[] = [];
  if (!Array.isArray(m.poses) || m.poses.length === 0) problems.push('The model needs at least one pose');
  else for (const p of m.poses) {
    if (!isId(p)) problems.push(`pose "${p}": names may use letters, digits, - and _`);
    else if (poses.includes(p)) problems.push(`pose "${p}" is listed twice`);
    else poses.push(p);
  }

  const sprites: Sprite[] = [];
  const ids = new Set<string>();
  if (!Array.isArray(m.sprites) || m.sprites.length === 0) problems.push('The model needs at least one sprite (image)');
  // also keeps the parent-loop check below quick: each part walks up its parents
  else if (m.sprites.length > MAX_SPRITES) problems.push(`The model has ${m.sprites.length} parts: the most is ${MAX_SPRITES}`);
  else m.sprites.forEach((s: any, i: number) => {
    const where = `sprite ${i + 1}${isObj(s) && typeof s.id === 'string' ? ` "${s.id}"` : ''}`;
    if (!isObj(s)) { problems.push(`${where} is not an object`); return; }
    if (!isId(s.id)) problems.push(`${where}: "id" may use letters, digits, - and _`);
    else if (ids.has(s.id)) problems.push(`${where}: another sprite already has this id`);
    ids.add(s.id);
    const images: Drawing[] = Array.isArray(s.images) ? s.images.filter((d: any) => isObj(d) && isPlainFileName(d.src)).map((d: any, j: number) => ({
      src: d.src, dx: num(d.dx, 0, `${where}: drawing ${j + 1} "dx"`), dy: num(d.dy, 0, `${where}: drawing ${j + 1} "dy"`),
    })) : [];
    if (!images.length || images.length !== s.images.length || images.length > 64)
      problems.push(`${where}: "images" must list 1 to 64 drawings, each {src: an image file in the model folder}`);
    if (s.at !== undefined && !isPair(s.at)) problems.push(`${where}: "at" must be [x, y]`);
    if (s.origin !== undefined && !isPair(s.origin)) problems.push(`${where}: "origin" must be [x, y]`);
    let show: string[] = [...poses];
    if (s.show !== undefined) {
      if (!Array.isArray(s.show)) problems.push(`${where}: "show" must be a list of pose names`);
      else {
        show = s.show.filter((p: unknown) => typeof p === 'string');
        for (const p of show) if (!poses.includes(p)) problems.push(`${where}: shows in pose "${p}", which doesn't exist`);
      }
    }
    const w = isObj(s.wobble) ? s.wobble : {};
    if (s.wobble !== undefined && !isObj(s.wobble)) problems.push(`${where}: "wobble" must be {x, y, rot, speed}`);
    const sprite: Sprite = {
      id: s.id,
      images,
      at: isPair(s.at) ? [s.at[0], s.at[1]] : [0, 0],
      rot: num(s.rot, 0, `${where}: "rot"`),
      scale: num(s.scale, 1, `${where}: "scale"`, 0.01, 100),
      z: num(s.z, 0, `${where}: "z"`),
      show,
      mask: s.mask === true,
      fps: num(s.fps, 0, `${where}: "fps"`, 0, 120),
      blink: s.blink === true,
      drag: num(s.drag, 0, `${where}: "drag"`, 0, 1),
      spring: num(s.spring, 0, `${where}: "spring"`, 0, 1),
      rotDrag: num(s.rotDrag, 0, `${where}: "rotDrag"`),
      rotDragY: num(s.rotDragY, 0, `${where}: "rotDragY"`),
      rotLimit: num(s.rotLimit, 30, `${where}: "rotLimit"`, 0, 180),
      squash: num(s.squash, 0, `${where}: "squash"`, 0, 1),
      wobble: {
        x: num(w.x, 0, `${where}: wobble "x"`),
        y: num(w.y, 0, `${where}: wobble "y"`),
        rot: num(w.rot, 0, `${where}: wobble "rot"`),
        speed: num(w.speed, 1, `${where}: wobble "speed"`, 0, 20),
      },
      lean: num(s.lean, 0, `${where}: "lean"`),
      recoil: num(s.recoil, 0, `${where}: "recoil"`),
      ignoreBounce: s.ignoreBounce === true,
      pin: s.pin === true,
    };
    const parent = optId(s.parent, `${where}: "parent"`);
    if (parent) sprite.parent = parent;
    if (isPair(s.origin)) sprite.origin = [s.origin[0], s.origin[1]];
    const wh = optId(s.while, `${where}: "while"`);
    if (wh) sprite.while = wh;
    if (s.talk === 'talking' || s.talk === 'quiet') sprite.talk = s.talk;
    else if (s.talk !== undefined) problems.push(`${where}: "talk" must be "talking" or "quiet"`);
    if (s.eyes === 'open' || s.eyes === 'closed') sprite.eyes = s.eyes;
    else if (s.eyes !== undefined) problems.push(`${where}: "eyes" must be "open" or "closed"`);
    const toggle = optId(s.toggle, `${where}: "toggle"`);
    if (toggle) sprite.toggle = toggle;
    if (isObj(s.turn)) {
      sprite.turn = { x: num(s.turn.x, 15, `${where}: turn "x"`, 0, 60), y: num(s.turn.y, 8, `${where}: turn "y"`, 0, 60) };
      if (s.turn.curve !== undefined) sprite.turn.curve = num(s.turn.curve, 0, `${where}: turn "curve"`, 0, 1);
    }
    else if (s.turn !== undefined) problems.push(`${where}: "turn" must be {x, y} in degrees`);
    if (s.depth !== undefined) sprite.depth = num(s.depth, 0, `${where}: "depth"`, -10000, 10000);
    if (isObj(s.look)) sprite.look = { x: num(s.look.x, 8, `${where}: look "x"`, 0, MAX_FACE_MOVE), y: num(s.look.y, 4, `${where}: look "y"`, 0, MAX_FACE_MOVE) };
    else if (s.look !== undefined) problems.push(`${where}: "look" must be {x, y} in px`);
    if (s.brow !== undefined) sprite.brow = num(s.brow, 12, `${where}: "brow"`, 0, MAX_FACE_MOVE);
    if (s.bend !== undefined) sprite.bend = num(s.bend, 0, `${where}: "bend"`, 0, 1);
    sprites.push(sprite);
  });
  const byId = new Map(sprites.map(s => [s.id, s]));
  for (const s of sprites) {
    if (!s.parent) continue;
    if (s.parent === s.id) { problems.push(`sprite "${s.id}" can't be its own parent`); continue; }
    if (!byId.has(s.parent)) { problems.push(`sprite "${s.id}": parent "${s.parent}" doesn't exist`); continue; }
    const seen = new Set([s.id]);
    for (let p = byId.get(s.parent); p; p = p.parent ? byId.get(p.parent) : undefined) {
      if (seen.has(p.id)) { problems.push(`sprite "${s.id}": its parents loop back to it`); break; }
      seen.add(p.id);
    }
  }

  const states: State[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(m.states) || m.states.length === 0) problems.push('The model needs at least one state (pose rule)');
  else m.states.forEach((s: any, i: number) => {
    const where = `state ${i + 1}${isObj(s) && typeof s.id === 'string' ? ` "${s.id}"` : ''}`;
    if (!isObj(s)) { problems.push(`${where} is not an object`); return; }
    if (!isId(s.id)) problems.push(`${where}: "id" may use letters, digits, - and _`);
    else if (seen.has(s.id)) problems.push(`${where}: another state already has this id`);
    seen.add(s.id);
    if (typeof s.pose !== 'string' || !poses.includes(s.pose)) problems.push(`${where}: pose "${s.pose}" doesn't exist`);
    if (s.action !== undefined && !isId(s.action)) problems.push(`${where}: "action" may use letters, digits, - and _`);
    if (s.mode !== undefined && s.mode !== 'hold' && s.mode !== 'press' && s.mode !== 'switch') problems.push(`${where}: "mode" must be "hold", "press" or "switch"`);
    if (s.mode === 'switch' && !s.action) problems.push(`${where}: a costume ("switch") needs an "action" (its key)`);
    if (s.every !== undefined && s.action) problems.push(`${where}: an idle extra ("every") plays by itself, so it can't have an "action"`);
    let keys: Record<string, Key[]> | undefined;
    if (s.keys !== undefined) {
      if (!isObj(s.keys)) problems.push(`${where}: "keys" must map sprite ids to lists of keys`);
      else {
        keys = {};
        for (const [id, list] of Object.entries(s.keys)) {
          if (!ids.has(id)) { problems.push(`${where}: animates sprite "${id}", which doesn't exist`); continue; }
          if (!Array.isArray(list)) { problems.push(`${where}: keys of "${id}" must be a list`); continue; }
          const at = `${where}: a key of "${id}"`;
          const drawings = sprites.find(x => x.id === id)?.images.length ?? 1;
          keys[id] = list.filter(isObj).map((k: any) => {
            const key: Key = {
              t: num(k.t, 0, `${at}: "t"`, 0, 600000),
              x: num(k.x, 0, `${at}: "x"`),
              y: num(k.y, 0, `${at}: "y"`),
              rot: num(k.rot, 0, `${at}: "rot"`),
              a: num(k.a, 1, `${at}: "a"`, 0, 1),
            };
            if (EASES.includes(k.ease)) key.ease = k.ease;
            else if (k.ease !== undefined) problems.push(`${at}: "ease" must be one of ${EASES.join(", ")} (or left out: smooth)`);
            if (k.img !== undefined) {
              if (Number.isInteger(k.img) && k.img >= 0 && k.img < drawings) key.img = k.img;
              else problems.push(`${at}: "img" must be a drawing number from 0 to ${drawings - 1}`);
            }
            return key;
          }).sort((a, b) => a.t - b.t);
          if (keys[id].length === 0) delete keys[id];
        }
      }
    }
    states.push({
      id: s.id,
      pose: s.pose,
      ...(s.action ? { action: s.action } : {}),
      mode: s.mode === 'press' || s.mode === 'switch' ? s.mode : 'hold',
      durationMs: num(s.durationMs, 1000, `${where}: "durationMs"`, 0),
      lingerMs: num(s.lingerMs, 0, `${where}: "lingerMs"`, 0),
      recoil: s.recoil === true,
      bob: s.bob === true,
      lean: num(s.lean, 0, `${where}: "lean"`),
      ...(keys && Object.keys(keys).length ? { keys } : {}),
      ...(s.every !== undefined ? { every: num(s.every, 10, `${where}: "every"`, 1, 3600) } : {}),
      ...(isObj(s.costumes) && Object.keys(s.costumes).length ? { costumes: { ...s.costumes } } : {}),
    });
    if (s.costumes !== undefined && !isObj(s.costumes)) problems.push(`${where}: "costumes" must map costume ids to poses`);
  });
  // costume overrides name a costume state and an existing pose
  for (const st of states) for (const [c, p] of Object.entries(st.costumes ?? {})) {
    if (!states.some(x => x.id === c && x.mode === 'switch')) problems.push(`state "${st.id}": costume "${c}" doesn't exist`);
    if (typeof p !== 'string' || !poses.includes(p)) problems.push(`state "${st.id}": pose "${p}" for costume "${c}" doesn't exist`);
  }

  const motion = isObj(m.motion) ? m.motion : {};
  const lean = isObj(motion.lean) ? motion.lean : {};
  const model: Model = {
    format: MODEL_FORMAT,
    version: MODEL_VERSION,
    name: typeof m.name === 'string' && m.name.trim() ? m.name : 'Untitled model',
    mirror: m.mirror === true,
    poses,
    sprites,
    states,
    motion: {
      aimReturn: num(motion.aimReturn, 4, 'motion "aimReturn"', 0),
      smooth: num(motion.smooth, 0, 'motion "smooth"', 0, 2),
      talkBounce: num(motion.talkBounce, 0, 'motion "talkBounce"', 0, 500),
      lean: { x: num(lean.x, 40, 'motion lean "x"'), y: num(lean.y, 25, 'motion lean "y"'), rot: num(lean.rot, 3, 'motion lean "rot"') },
      lively: num(motion.lively, 1, 'motion "lively"', 0, 2),
      softBlink: motion.softBlink === true,
    },
  };
  if (m.canvas !== undefined) {
    if (isObj(m.canvas) && isNum(m.canvas.w) && isNum(m.canvas.h) && m.canvas.w > 0 && m.canvas.h > 0) model.canvas = { w: m.canvas.w, h: m.canvas.h };
    else problems.push('"canvas" must be {w, h} in px');
  }
  if (problems.length) throw new FormatError(problems);
  return model;
}

export function loadProfile(doc: unknown): Profile {
  const p = checkHeader(doc, PROFILE_FORMAT, [PROFILE_VERSION], 'profile');
  const problems: string[] = [];
  const keys: Record<string, number> = {};
  if (!isObj(p.keys)) problems.push('The profile needs "keys"');
  else for (const [action, vk] of Object.entries(p.keys)) {
    if (!isId(action)) problems.push(`key "${action}": action names may use letters, digits, - and _`);
    else if (!Number.isInteger(vk) || (vk as number) < 1 || (vk as number) > 254) problems.push(`key "${action}" must be a key code from 1 to 254`);
    else keys[action] = vk as number;
  }
  const mouseSens = isNum(p.mouseSens) && p.mouseSens > 0 ? p.mouseSens : (p.mouseSens === undefined ? 0.003 : (problems.push('"mouseSens" must be a number above 0'), 0.003));
  const fireIntervalMs = isNum(p.fireIntervalMs) && p.fireIntervalMs >= 10 ? p.fireIntervalMs : (p.fireIntervalMs === undefined ? 110 : (problems.push('"fireIntervalMs" must be at least 10'), 110));
  const mic = isObj(p.mic) ? p.mic : {};
  if (p.mic !== undefined && !isObj(p.mic)) problems.push('"mic" must be {on, threshold}');
  const threshold = mic.threshold === undefined ? 50 : isNum(mic.threshold) && mic.threshold >= 0 && mic.threshold <= 100 ? mic.threshold : (problems.push('mic "threshold" must be a number from 0 to 100'), 50);
  if (problems.length) throw new FormatError(problems);
  return {
    format: PROFILE_FORMAT,
    version: PROFILE_VERSION,
    name: typeof p.name === 'string' && p.name.trim() ? p.name : 'Profile',
    keys,
    mouseSens,
    fireIntervalMs,
    mic: { on: mic.on === true, ...(typeof mic.device === 'string' && mic.device ? { device: mic.device.slice(0, 64) } : {}), threshold },
  };
}

/** Actions a model reacts to that the profile has no key for (shown as warnings in the panel). */
export function unboundActions(model: Model, profile: Profile): string[] {
  const used = new Set([
    ...model.states.flatMap(s => (s.action ? [s.action] : [])),
    ...model.sprites.flatMap(s => [s.while, s.toggle].filter((a): a is string => !!a)),
  ]);
  return [...used].filter(a => !(a in profile.keys)).sort();
}

/** A sprite with every setting at its default. */
export function newSprite(id: string, src: string, show: string[]): Sprite {
  return {
    id, images: [{ src, dx: 0, dy: 0 }], at: [0, 0], rot: 0, scale: 1, z: 0, show, mask: false, fps: 0, blink: false,
    drag: 0, spring: 0, rotDrag: 0, rotDragY: 0, rotLimit: 30, squash: 0,
    wobble: { x: 0, y: 0, rot: 0, speed: 1 }, lean: 0, recoil: 0, ignoreBounce: false, pin: false,
  };
}

/** The usual rules for the usual poses (reload beats aim; firing aims too), as in the demo model. */
export const STANDARD_STATES: readonly State[] = [
  { id: 'reload', pose: 'reload', action: 'reload', mode: 'press', durationMs: 1500, lingerMs: 0, recoil: false, bob: true, lean: 0.35 },
  { id: 'aim', pose: 'aim', action: 'aim', mode: 'hold', durationMs: 0, lingerMs: 0, recoil: true, bob: false, lean: 1 },
  { id: 'hipfire', pose: 'aim', action: FIRE_ACTION, mode: 'hold', durationMs: 0, lingerMs: 500, recoil: true, bob: false, lean: 1 },
];

/**
 * Makes a pose a costume (PNGTuber style): its key switches to it and it stays until another costume's key.
 * The fallback's pose becomes one too, so there is a key to switch back. Above the idle extras and the fallback.
 */
export function addCostume(model: Model, pose: string) {
  const fallback = model.states.find(s => !s.action && !s.every);
  for (const p of [fallback?.pose, pose]) {
    if (!p || model.states.some(s => s.mode === 'switch' && s.pose === p)) continue;
    let id = `costume-${p}`.slice(0, 40);
    for (let n = 2; model.states.some(s => s.id === id); n++) id = `costume-${p}`.slice(0, 36) + `-${n}`;
    const at = model.states.findIndex(s => !s.action);
    model.states.splice(at === -1 ? model.states.length : at, 0, { id, pose: p, action: id, mode: 'switch', durationMs: 0, lingerMs: 0, recoil: false, bob: false, lean: fallback?.lean ?? 0.35 });
  }
}

/** Adds the usual rules for a pose named reload or aim, above the fallback, if the model lacks them. */
export function addStandardStates(model: Model, pose: string) {
  for (const s of STANDARD_STATES) {
    if (s.pose !== pose || model.states.some(x => x.id === s.id)) continue;
    const fallback = model.states.findIndex(x => !x.action);
    model.states.splice(fallback === -1 ? model.states.length : fallback, 0, { ...s });
  }
}
