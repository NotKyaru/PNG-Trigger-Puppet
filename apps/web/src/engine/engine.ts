// The animation engine: turns live input (actions + mouse movement) into which pose to show and where
// every sprite is. Pure logic, no browser APIs: the renderer draws what update() returns, and the tests
// drive it with scripted input.
//
// Space: everything is in canvas pixels (the art's own size), y down. The renderer only fits the canvas
// on screen and mirrors it; motion amounts that feel like screen sizes (lean, kicks) are divided by the
// on-screen scale it reports, so they look the same at any art resolution.
import { FIRE_ACTION, type Key, type Model, type Profile, type Sprite, type State } from '../model/format';

/**
 * What the host streams: accumulated mouse movement, actions held now, press counters per action, and the
 * microphone level (0..100, 0 while it is off).
 */
export interface Input {
  x: number;
  y: number;
  held: string[];
  n: Record<string, number>;
  mic?: number;
}

export interface Transform {
  tx: number;
  ty: number;
  rot: number;
}

/** 2D affine matrix [a, b, c, d, tx, ty]: x' = a·x + c·y + tx, y' = b·x + d·y + ty (Pixi's layout). */
export type Mat = [number, number, number, number, number, number];

export interface SpriteFrame {
  visible: boolean;
  /** Pixels of the drawing shown (top-left 0,0) to canvas pixels, motion included. */
  m: Mat;
  /** Which of the sprite's drawings to show. */
  frame: number;
  /** Opacity from the state's animation. */
  alpha: number;
}

export interface Frame {
  /** Active state id (null when no state matches and the first pose is shown). */
  state: string | null;
  /** ms into the animation of the state that drives the motion. */
  clip: number;
  pose: string;
  /** The microphone says you are talking. */
  talking: boolean;
  /** Whole-model motion in screen px / degrees (lean, breathing, bob, recoil, pop). */
  body: Transform & { sx: number; sy: number };
  sprites: Record<string, SpriteFrame>;
}

/** What the renderer learned from the images: art size and each sprite's frame size. */
export interface Art {
  canvas?: { w: number; h: number };
  sizes: Record<string, [number, number]>;
}

const clamp = (v: number, lim = 1) => Math.max(-lim, Math.min(lim, v));
const RAD = Math.PI / 180;
const STEP = 1 / 120; // physics sub-step: the same motion at any frame rate

// ---------- matrices ----------
const ID: Mat = [1, 0, 0, 1, 0, 0];
export function mul(A: Mat, B: Mat): Mat { // A after B
  return [
    A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1],
    A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5],
  ];
}
export const apply = (M: Mat, x: number, y: number): [number, number] => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y];
const rotate = (deg: number): Mat => { const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD); return [c, s, -s, c, 0, 0]; };
const scale = (sx: number, sy: number): Mat => [sx, 0, 0, sy, 0, 0];
/** M applied around point (x, y). */
const about = (x: number, y: number, M: Mat) => mul(translate(x, y), mul(M, translate(-x, -y)));
export function invert(M: Mat): Mat {
  const det = M[0] * M[3] - M[1] * M[2];
  const a = M[3] / det, b = -M[1] / det, c = -M[2] / det, d = M[0] / det;
  return [a, b, c, d, -(a * M[4] + c * M[5]), -(b * M[4] + d * M[5])];
}

/**
 * A turn in 3D as a flat matrix for the layer at depth z (canvas px toward the viewer): the layers are cards
 * stacked in depth, turned yaw/pitch degrees around pivot p and seen in perspective (focal length f), so front
 * cards slide one way and back cards the other. Linear around the pivot; no motion at 0°, where the art is as drawn.
 */
export function turnAt(p: [number, number], z: number, yaw: number, pitch: number, f: number): Mat {
  const cy = Math.cos(yaw * RAD), sy = Math.sin(yaw * RAD), cp = Math.cos(pitch * RAD), sp = Math.sin(pitch * RAD);
  const proj = (x: number, y: number): [number, number] => {
    const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
    const y1 = y * cp + z1 * sp, z2 = -y * sp + z1 * cp;
    const k = (f - z) / Math.max(f - z2, f * 0.1);
    return [p[0] + x1 * k, p[1] + y1 * k];
  };
  const o = proj(0, 0), ex = proj(1, 0), ey = proj(0, 1);
  const a = ex[0] - o[0], b = ex[1] - o[1], c = ey[0] - o[0], d = ey[1] - o[1];
  return [a, b, c, d, o[0] - a * p[0] - c * p[1], o[1] - b * p[0] - d * p[1]];
}

/** How long a state's animation runs: its duration, or up to its last key if that's later. */
export function clipLength(state: State) {
  const last = Math.max(0, ...Object.values(state.keys ?? {}).flatMap(l => l.map(k => k.t)));
  return Math.max(state.durationMs, last);
}

const REST: Key = { t: 0, x: 0, y: 0, rot: 0, a: 1 };
const CHANNELS = ['x', 'y', 'rot', 'a'] as const;
/**
 * A sprite's animation at time t (ms): a smooth curve through the keys (it keeps moving through a key when
 * the motion goes on the same way, instead of stopping at each), easing in from the first and out to the
 * last, never past a key. At rest before the first and after the last unless keyed there.
 */
export function sampleKeys(keys: Key[] | undefined, t: number, length: number): Key {
  if (!keys?.length) return { ...REST, t };
  const list = [...(keys[0].t > 0 ? [REST] : []), ...keys, ...(keys[keys.length - 1].t < length ? [{ ...REST, t: length }] : [])];
  if (t <= list[0].t) return { t, x: list[0].x, y: list[0].y, rot: list[0].rot, a: list[0].a };
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i];
    if (t > b.t) continue;
    const span = b.t - a.t, u = span > 0 ? (t - a.t) / span : 1;
    // monotone cubic (Fritsch-Carlson): slopes from the neighbours, flat at the ends, at holds and where the
    // motion turns around, so it never overshoots a key
    const slope = (j: number, c: (typeof CHANNELS)[number]) => {
      if (j <= 0 || j >= list.length - 1) return 0;
      const d0 = (list[j][c] - list[j - 1][c]) / (list[j].t - list[j - 1].t || 1);
      const d1 = (list[j + 1][c] - list[j][c]) / (list[j + 1].t - list[j].t || 1);
      if (d0 * d1 <= 0) return 0;
      const m = (list[j + 1][c] - list[j - 1][c]) / (list[j + 1].t - list[j - 1].t || 1);
      return Math.sign(m) * Math.min(Math.abs(m), 3 * Math.abs(d0), 3 * Math.abs(d1)) * span;
    };
    if (a.ease === 'step') return { t, x: a.x, y: a.y, rot: a.rot, a: a.a };
    if (a.ease) {
      const w = a.ease === 'linear' ? u : a.ease === 'in' ? u ** 3 : 1 - (1 - u) ** 3;
      const out = { t } as Key;
      for (const c of CHANNELS) out[c] = a[c] + (b[c] - a[c]) * w;
      return out;
    }
    const h00 = 2 * u ** 3 - 3 * u ** 2 + 1, h10 = u ** 3 - 2 * u ** 2 + u, h01 = 3 * u ** 2 - 2 * u ** 3, h11 = u ** 3 - u ** 2;
    const out = { t } as Key;
    for (const c of CHANNELS) out[c] = h00 * a[c] + h10 * slope(i - 1, c) + h01 * b[c] + h11 * slope(i, c);
    out.a = Math.max(0, Math.min(1, out.a));
    return out;
  }
  const end = list[list.length - 1];
  return { t, x: end.x, y: end.y, rot: end.rot, a: end.a };
}

/** The drawing keys pick at time t: the last key at or before t that sets one (undefined = none does). */
export function drawingAt(keys: Key[] | undefined, t: number) {
  let img: number | undefined;
  for (const k of keys ?? []) {
    if (k.t > t) break;
    if (k.img !== undefined) img = k.img;
  }
  return img;
}

interface Body { p: [number, number]; v: [number, number]; last: [number, number] | null }

export class Engine {
  private prev: Input | null = null;
  private last: number | null = null;
  private acc = 0;
  private aimX = 0;
  private aimY = 0;
  private recoil = 0;
  private popStart = -Infinity;
  private bobAmp = 0;
  private leanX = 0;
  private leanY = 0;
  /** The body's lean, lagging the head's (leanX/Y) in lively models. */
  private bodyX = 0;
  private bodyY = 0;
  /** How loud you talk above the talking line, 0..1, smoothed: how far talking mouths open. */
  private voice = 0;
  /** The current glance of a head that turns: when it starts and stops holding, where it looks (-1..1), when the next starts. */
  private glanceAt: { start: number; end: number; x: number; y: number; next: number } | null = null;
  /** Glances fade out while an action is on, and back in after. */
  private glanceAmp = 1;
  /** Where the eyes dart to between glances, and when next. */
  private dart = { x: 0, y: 0, tx: 0, ty: 0, next: 0 };
  /** When you last started talking (brows lift for a moment), and how focused the face is (an action is on), 0..1. */
  private talkStart = -Infinity;
  private focus = 0;
  /** Opacity of parts that fade in and out (shown by a hotkey or while an action is held), 0..1. */
  private fades = new Map<string, number>();
  private looks = false;
  private nextShot = 0;
  private shownPose: string | null = null;
  /** Per state id: active until this time (press duration or hold linger). */
  private until = new Map<string, number>();
  /** The costume ("switch" state) picked last; none = the states below the costumes decide. */
  private costume: string | null = null;
  /** Talking: when the microphone was last above the threshold, and when the hop on starting to talk began. */
  private loudAt = -Infinity;
  private talking = false;
  private hopStart = -Infinity;
  /** Spring state per sprite id. */
  private bodies = new Map<string, Body>();
  /** Visibility of sprites with a hotkey, per action. */
  private toggles = new Map<string, boolean>();
  /** Per idle-extra state id: when it plays next. */
  private nextExtra = new Map<string, number>();
  /** The model's blink (all eyes together): when the current one started, when the next starts, if it is double. */
  private blinkAt: { start: number; next: number; twice: boolean } | null = null;
  private order: Sprite[] = [];
  private byId = new Map<string, Sprite>();
  /** Per sprite id: the part turning in 3D that carries it (itself, or the nearest parent with `turn`). */
  private turnRoot = new Map<string, Sprite>();
  private wasStill = false;
  private art: Art = { sizes: {} };
  /** The state whose animation plays, and when it started. */
  private clipState: string | null = null;
  private clipStart = 0;

  constructor(private model: Model, private profile: Profile, private random: () => number = Math.random) {
    this.setModel(model, profile);
  }

  /** Swap in edited settings without resetting the motion that's in progress. */
  setModel(model: Model, profile: Profile) {
    this.model = model;
    this.profile = profile;
    // parents before children, so each sprite can build on its parent's motion
    const byId = new Map(model.sprites.map(s => [s.id, s]));
    const depth = (s: Sprite, n = 0): number => (s.parent && byId.has(s.parent) && n < 64 ? depth(byId.get(s.parent)!, n + 1) : n);
    this.order = [...model.sprites].sort((a, b) => depth(a) - depth(b));
    this.byId = byId;
    this.turnRoot = new Map();
    for (const s of this.order) {
      const r = s.turn ? s : s.parent ? this.turnRoot.get(s.parent) : undefined;
      if (r) this.turnRoot.set(s.id, r);
    }
    for (const id of [...this.bodies.keys()]) if (!byId.has(id)) this.bodies.delete(id);
    this.looks = model.sprites.some(s => s.look);
  }

  /** Image sizes, once the renderer has loaded them (default origins are image centers). */
  setArt(art: Art) {
    this.art = art;
  }

  /** Pushes every part with follow-through off its place by (dx, dy) canvas px; the springs bring it back. */
  shove(dx: number, dy: number) {
    for (const b of this.bodies.values()) { b.p[0] += dx; b.p[1] += dy; }
  }

  /**
   * How shut the eyes are at `now` (0 open .. 1 shut, -1 not blinking): every 2 to 6 s they close and open
   * again in 150 ms, sometimes twice in a row.
   */
  private blink(now: number, soft: boolean) {
    const CLOSE = soft ? 220 : 150, GAP = 90;
    let b = this.blinkAt;
    if (!b) b = this.blinkAt = { start: -Infinity, next: now + 1000 + 3000 * this.random(), twice: false };
    if (now >= b.next) { b.start = now; b.next = now + 2000 + 4000 * this.random(); b.twice = this.random() < 0.15; }
    const age = now - b.start;
    const u = age < CLOSE ? age / CLOSE : b.twice && age >= CLOSE + GAP && age < 2 * CLOSE + GAP ? (age - CLOSE - GAP) / CLOSE : -1;
    return u < 0 ? -1 : u < 0.5 ? u * 2 : (1 - u) * 2; // 0 -> 1 -> 0
  }

  /**
   * Where a head that turns (and pupils) glance at `now` (-1..1 each way): every few seconds (sooner when livelier)
   * it looks somewhere quickly, holds it for a moment and comes back; the eyes get there first. None start while an
   * action is on. Returns the head's [x, y] and the eyes' [x, y].
   */
  private glance(now: number, lively: number, busy: boolean): [number, number, number, number] {
    const IN = 200, OUT = 350, EYES = 70;
    const wait = () => (2500 + 5000 * this.random()) / lively;
    let g = this.glanceAt;
    if (!g) g = this.glanceAt = { start: -Infinity, end: -Infinity, x: 0, y: 0, next: now + wait() };
    if (now >= g.next && !busy) {
      const size = Math.min(lively, 1.5);
      g.start = now;
      g.end = now + IN + 500 + 1000 * this.random();
      g.x = (this.random() < 0.5 ? -1 : 1) * (0.35 + 0.35 * this.random()) * size;
      g.y = (this.random() - 0.5) * 0.4 * size;
      g.next = g.end + OUT + wait();
    }
    const ease = (u: number) => u * u * (3 - 2 * u);
    const at = (rise: number, fall: number) =>
      now < g.start ? 0 : now < g.start + rise ? ease((now - g.start) / rise) : now < g.end ? 1 : now < g.end + fall ? 1 - ease((now - g.end) / fall) : 0;
    const e = at(IN, OUT), eye = at(EYES, OUT * 0.6);
    return [g.x * e, g.y * e, g.x * eye, g.y * eye];
  }

  /** Small quick darts of the eyes between glances (-1..1 each way), every half second to two, when livelier more often. */
  private darts(now: number, dt: number, lively: number) {
    const d = this.dart;
    if (now >= d.next) {
      d.tx = (this.random() - 0.5) * 0.3;
      d.ty = (this.random() - 0.5) * 0.2;
      d.next = now + (500 + 1500 * this.random()) / lively;
    }
    const k = 1 - Math.exp(-dt / 0.03);
    d.x += (d.tx - d.x) * k;
    d.y += (d.ty - d.y) * k;
    return [d.x, d.y];
  }

  /** Call when the input stream restarts (its counters start again from zero). */
  resetInput() {
    this.prev = null;
  }

  canvas() {
    return this.model.canvas ?? this.art.canvas ?? { w: 1000, h: 1000 };
  }

  /** Pivot of a sprite in canvas px, at rest. */
  origin(s: Sprite): [number, number] {
    const size = this.art.sizes[s.id];
    const o = s.origin ?? (size ? [size[0] / 2, size[1] / 2] : [0, 0]);
    return [s.at[0] + o[0] * s.scale, s.at[1] + o[1] * s.scale];
  }

  /** Image px to canvas px for a sprite at rest (no motion). */
  rest(s: Sprite): Mat {
    const [ox, oy] = this.origin(s);
    return mul(translate(ox, oy), mul(rotate(s.rot), mul(translate(s.at[0] - ox, s.at[1] - oy), scale(s.scale, s.scale))));
  }

  /**
   * @param view screen px per canvas px, as drawn (keeps lean and kicks the same size on screen)
   * @param still no motion at all (the editor while you place things)
   * @param scrub show the animation at this ms instead of playing it (the editor's timeline; works when still)
   * @param clipOf play this state's animation instead of the active one's (the editor's timeline)
   */
  update(now: number, input: Input, forcedPose: string | null = null, view = 1, still = false, scrub: number | null = null, clipOf: string | null = null): Frame {
    const { model, profile } = this;
    const dt = this.last === null ? 0 : Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    const prev = this.prev;
    const held = (a: string) => input.held.includes(a);
    const pressed = (a: string) => prev !== null && (input.n[a] ?? 0) > (prev.n[a] ?? 0);

    // mouse movement -> lean, drifting back to center
    if (prev) {
      this.aimX = clamp(this.aimX + (input.x - prev.x) * profile.mouseSens);
      this.aimY = clamp(this.aimY + (input.y - prev.y) * profile.mouseSens);
    }
    const back = Math.exp(-model.motion.aimReturn * dt);
    this.aimX *= back;
    this.aimY *= back;
    // lean follows the aim through a low-pass, so twitchy mouse movement doesn't jerk the model
    const follow0 = model.motion.smooth > 0 ? 1 - Math.exp(-dt / model.motion.smooth) : 1;
    this.leanX += (this.aimX - this.leanX) * follow0;
    this.leanY += (this.aimY - this.leanY) * follow0;
    // the head turns with that lean; the body catches up a moment later, the livelier the later
    const lively = model.motion.lively, lag = 0.12 * lively;
    const follow1 = lag > 0 ? 1 - Math.exp(-dt / lag) : 1;
    this.bodyX += (this.leanX - this.bodyX) * follow1;
    this.bodyY += (this.leanY - this.bodyY) * follow1;
    const aimX = this.bodyX, aimY = this.bodyY;

    // the voice above the talking line opens talking mouths: quick to open, a little slower to close
    const loud = Math.max(0, Math.min(1, ((input.mic ?? 0) - profile.mic.threshold) / 25));
    this.voice += (loud - this.voice) * (1 - Math.exp(-dt / (loud > this.voice ? 0.04 : 0.12)));

    // talking: the microphone above the threshold, and a moment after (so the mouth doesn't flicker between words)
    if ((input.mic ?? 0) > 0 && (input.mic ?? 0) >= profile.mic.threshold) this.loudAt = now;
    const talking = now - this.loudAt < 250;
    const HOP_G = 1000; // px/s², so a 30 px hop takes half a second
    const hopT = model.motion.talkBounce > 0 ? 2 * Math.sqrt((2 * model.motion.talkBounce) / HOP_G) * 1000 : 0;
    if (talking && !this.talking && now - this.hopStart >= hopT) this.hopStart = now;
    if (talking && !this.talking) this.talkStart = now;
    this.talking = talking;

    // costumes first, so a press counts this frame wherever its state is in the list
    // (the costume of the fallback's pose is the default look: picking it lets idle extras play again)
    const base = model.states.find(s => !s.action && !s.every)?.pose;
    for (const s of model.states) if (s.mode === 'switch' && s.action && pressed(s.action)) this.costume = s.pose === base ? null : s.id;
    // pose rules: update each state's timer, then the first active state wins
    let busy = false; // a state with an action is on: idle extras wait
    const active = (s: State) => {
      if (!s.action && s.every) {
        // an idle extra: plays its animation now and then, only while nothing else is going on
        const wait = () => s.every! * 1000 * (0.6 + 0.8 * this.random());
        if (!this.nextExtra.has(s.id)) this.nextExtra.set(s.id, now + wait());
        if (busy) { this.until.delete(s.id); this.nextExtra.set(s.id, now + wait()); return false; }
        if (now < (this.until.get(s.id) ?? -Infinity)) return true;
        if (now < this.nextExtra.get(s.id)!) return false;
        this.until.set(s.id, now + Math.max(clipLength(s), 1));
        this.nextExtra.set(s.id, now + clipLength(s) + wait());
        return true;
      }
      if (!s.action) return true;
      if (s.mode === 'switch') return this.costume === s.id;
      const until = this.until.get(s.id) ?? -Infinity;
      if (s.mode === 'press') {
        if (pressed(s.action) && !(now < until)) this.until.set(s.id, now + s.durationMs);
        return now < (this.until.get(s.id) ?? -Infinity);
      }
      if (held(s.action) || pressed(s.action)) { this.until.set(s.id, now + s.lingerMs); return true; }
      return now < until;
    };
    // evaluate all (not just until the first hit) so timers of lower states keep running
    const states = model.states.filter(s => { const on = active(s); if (on && s.action && s.mode !== 'switch') busy = true; return on; });
    const current = states[0] ?? null;

    // firing: recoil kick on each press, and repeatedly at the fire rate while held
    if (current?.recoil && (pressed(FIRE_ACTION) || (held(FIRE_ACTION) && now >= this.nextShot))) {
      this.recoil = 1;
      this.nextShot = now + profile.fireIntervalMs;
    }

    // hotkeys: each press flips the sprites bound to that action
    for (const a of new Set(model.sprites.flatMap(s => (s.toggle ? [s.toggle] : []))))
      if (pressed(a)) this.toggles.set(a, !(this.toggles.get(a) ?? true));

    // a costume can give an action its own pose (reload in the maid outfit)
    const dressed = current && this.costume ? current.costumes?.[this.costume] : undefined;
    const pose = forcedPose && model.poses.includes(forcedPose) ? forcedPose : dressed ?? current?.pose ?? model.poses[0];
    // a forced pose (preview buttons) moves like the first state that uses it
    const look = forcedPose ? model.states.find(s => s.pose === pose) ?? current : current;
    if (pose !== this.shownPose) {
      if (this.shownPose !== null) this.popStart = now;
      this.shownPose = pose;
    }

    // the animation of the state in charge: from its start, looping in hold states
    const clip = (clipOf && model.states.find(s => s.id === clipOf)) || look;
    if ((clip?.id ?? null) !== this.clipState) { this.clipState = clip?.id ?? null; this.clipStart = now; }
    const length = clip ? clipLength(clip) : 0;
    let clipT = scrub ?? now - this.clipStart;
    if (scrub === null && clip?.mode !== 'press' && length > 0) clipT %= length;
    const animate = clip?.keys && (!still || scrub !== null) ? clip.keys : null;

    // whole body: breathing, lean, recoil kick, bob, pop on pose change (screen px)
    this.recoil *= Math.exp(-14 * dt);
    // the pop on a pose change swells and settles over 0.3 s instead of jumping
    const popAge = (now - this.popStart) / 300;
    const pop = popAge >= 0 && popAge < 1 ? Math.sin(Math.PI * popAge) : 0;
    // the bob fades in and out with its state instead of starting mid-bounce
    this.bobAmp += ((look?.bob ? 1 : 0) - this.bobAmp) * (1 - Math.exp(-8 * dt));
    const t = now / 1000;
    const breathe = Math.sin(t * 2.2);
    const lean = model.motion.lean;
    const follow = look?.lean ?? 0;
    let tx = aimX * lean.x * follow;
    let ty = aimY * lean.y * follow + breathe * 3;
    let rot = aimX * lean.rot * follow;
    let bounceY = breathe * 3, bounceRot = 0;
    if (this.bobAmp > 0.001) {
      const bob = Math.sin(t * 9) ** 2 * 8 * this.bobAmp; // a rounded bounce, no hard turn at the bottom
      const sway = Math.sin(t * 9) * 1.2 * this.bobAmp;
      ty -= bob;
      rot += sway;
      bounceY -= bob;
      bounceRot = sway;
    }
    const hop = hopT && now - this.hopStart < hopT ? (now - this.hopStart) / hopT : -1;
    if (hop >= 0) {
      const up = 4 * model.motion.talkBounce * hop * (1 - hop); // a thrown arc: up and back down
      ty -= up;
      bounceY -= up;
    }
    ty -= this.recoil * 14;
    rot -= this.recoil * 2.5;
    tx += (this.random() - 0.5) * this.recoil * 8;
    const s = 1 + pop * 0.03;
    const body = { tx, ty, rot, sx: s, sy: s + breathe * 0.006 * (1 + lively) };

    // the same body motion in canvas space (mirroring flips x and rotation back)
    const dir = model.mirror ? -1 : 1;
    const { w, h } = this.canvas();
    const k = 1 / view;
    const bodyMat = (bx: number, by: number, br: number, sx: number, sy: number) =>
      about(w / 2, h * 0.9, mul(translate(dir * bx * k, by * k), mul(rotate(dir * br), scale(sx, sy))));
    const B = still ? ID : bodyMat(tx, ty, rot, body.sx, body.sy);
    // for sprites that ignore the bounce: the body without breathing, bob and the pop on pose changes
    const unbounce = still ? ID : mul(bodyMat(tx, ty - bounceY, rot - bounceRot, 1, 1), invert(B));

    // leaving the editor's still mode: springs start where things are now, without a jump
    if (this.wasStill && !still) this.bodies.clear();
    this.wasStill = still;

    // physics sub-steps this frame (fixed size, so the motion doesn't depend on the frame rate)
    this.acc = Math.min(this.acc + dt, 0.25);
    const steps = Math.floor(this.acc / STEP);
    this.acc -= steps * STEP;

    const soft = model.motion.softBlink;
    const shut = still ? -1 : this.blink(now, soft);
    // soft blink: open eyes squash shut first, closed ones show only for the middle of the blink
    const shutNow = soft ? shut >= 0.6 : shut > 0;
    // 3D turns (-1..1): the head's lean, as much as the state leans, plus a slow sway and glances of their own
    const sway = 0.6 + 0.4 * lively;
    this.glanceAmp += ((busy ? 0 : 1) - this.glanceAmp) * (1 - Math.exp(-8 * dt));
    const [gx, gy, egx, egy] = (this.turnRoot.size || this.looks) && lively > 0 && !still ? this.glance(now, lively, busy) : [0, 0, 0, 0];
    // pupils: where the head looks, a step ahead of it, with small darts in between
    const [dx0, dy0] = this.looks && lively > 0 && !still ? this.darts(now, dt, lively) : [0, 0];
    const eyeX = clamp(this.leanX * follow + (egx + dx0) * this.glanceAmp), eyeY = clamp(this.leanY * follow + (egy + dy0) * this.glanceAmp);
    // brows: up with a louder voice and for a moment when you start talking, down a little while an action is on
    this.focus += ((busy ? 1 : 0) - this.focus) * (1 - Math.exp(-6 * dt));
    const onset = (now - this.talkStart) / 500, browUp = Math.min(lively, 1.5) * (0.5 * this.voice + (onset < 1 ? 0.5 * Math.sin(Math.PI * onset) : 0) - 0.35 * this.focus);
    // a part shown by a hotkey or while an action is held fades in and out (calm: at once; a muzzle flash: always at once)
    const fadeIn = still ? 0 : 0.18 * Math.min(lively, 1.5);
    const turnX = clamp(this.leanX * follow + sway * 0.3 * (0.7 * Math.sin(t * 0.53) + 0.3 * Math.sin(t * 1.31 + 1.7)) + gx * this.glanceAmp);
    const turnY = clamp(this.leanY * follow + sway * 0.25 * (0.7 * Math.sin(t * 0.41 + 0.6) + 0.3 * Math.sin(t * 1.13 + 2.9)) + gy * this.glanceAmp);
    /** Per turning part: its turn for a layer at depth z, in moved (world) space. */
    const turns = new Map<string, (z: number) => Mat>();
    const world = new Map<string, Mat>();
    const out: Record<string, SpriteFrame> = {};
    this.order.forEach((sp, i) => {
      let parent = (sp.parent && world.get(sp.parent)) || B;
      const turn = turns.get(this.turnRoot.get(sp.id)?.id ?? '');
      // carried by a turning part: the parent's world, turned at this part's depth instead of the parent's
      if (turn && sp.parent) parent = mul(turn(sp.depth ?? 0), mul(invert(turn(this.byId.get(sp.parent)?.depth ?? 0)), parent));
      const O = this.origin(sp);
      // the sprite's own motion around its pivot: extra lean, extra kick, wobble
      let lx = 0, ly = 0, lr = 0;
      if (!still) {
        const f = follow * sp.lean, r = this.recoil * sp.recoil;
        lx = dir * aimX * lean.x * f * k;
        ly = (aimY * lean.y * f - r * 14) * k;
        lr = dir * aimX * lean.rot * f - r * 4;
        const wob = sp.wobble, ph = 2 * Math.PI * wob.speed * t + i * 1.3;
        lx += wob.x * Math.sin(ph);
        ly += wob.y * Math.sin(ph + 1.6);
        lr += wob.rot * Math.sin(ph);
        if (sp.look) { lx += dir * eyeX * sp.look.x; ly += eyeY * sp.look.y; }
        if (sp.brow) ly -= browUp * sp.brow;
      }
      const key = animate?.[sp.id] ? sampleKeys(animate[sp.id], clipT, length) : REST;
      lx += key.x;
      ly += key.y;
      lr += key.rot;
      let W = mul(parent, about(O[0], O[1], mul(translate(lx, ly), rotate(lr))));
      if (sp.ignoreBounce) W = mul(unbounce, W);

      // follow-through: the pivot trails where the parent puts it, on a spring
      const target = apply(W, O[0], O[1]);
      let b = this.bodies.get(sp.id);
      if (!b || still) { b = { p: [...target], v: [0, 0], last: null }; this.bodies.set(sp.id, b); }
      if (sp.drag > 0 && !still) {
        const w0 = 4 / sp.drag, zeta = 1 - 0.85 * sp.spring;
        for (let n = 0; n < steps; n++) for (let c = 0; c < 2; c++) {
          b.v[c] += (w0 * w0 * (target[c] - b.p[c]) - 2 * zeta * w0 * b.v[c]) * STEP;
          b.p[c] += b.v[c] * STEP;
        }
      } else b.p = [...target];
      const vy = b.last && dt > 0 ? (target[1] - b.last[1]) / dt : 0;
      b.last = target;
      const dx = b.p[0] - target[0], dy = b.p[1] - target[1];
      const tilt = clamp((sp.rotDrag * dx + sp.rotDragY * dy) / 10, sp.rotLimit);
      const sq = 1 + clamp((-vy * sp.squash) / 3000, 0.3);
      if (sp.pin) W = mul(about(target[0], target[1], mul(rotate(tilt), scale(1 / sq, sq))), W);
      else if (dx || dy || tilt || sq !== 1)
        W = mul(about(b.p[0], b.p[1], mul(rotate(tilt), scale(1 / sq, sq))), mul(translate(dx, dy), W));

      if (sp.turn && !still) {
        // turn the resting art around its pivot, then move it as it moves now; perspective scales with its size
        const Wr = W, Wi = invert(W), size = this.art.sizes[sp.id] ?? [w, h];
        const f = 3 * Math.max(size[0], size[1]) * sp.scale, yaw = dir * sp.turn.x * turnX, pitch = sp.turn.y * turnY;
        const turnZ = (z: number) => mul(Wr, mul(turnAt(O, z, yaw, pitch, f), Wi));
        turns.set(sp.id, turnZ);
        W = turnZ(sp.depth ?? 0);
      }
      world.set(sp.id, W);
      const n = sp.images.length;
      const own = still || n < 2 ? 0 : sp.blink ? (shut > 0 ? Math.max(1, Math.ceil(shut * (n - 1))) : 0) : sp.fps > 0 ? Math.floor(t * sp.fps) % n : 0;
      const frame = Math.min(n - 1, drawingAt(animate?.[sp.id], clipT) ?? own);
      const d = sp.images[frame];
      // talking mouths open with the voice (from their top edge); with soft blink, open eyes shut toward their lower lid
      let sy = 1;
      if (sp.talk === 'talking' && !still) sy *= 1 - (1 - this.voice) * Math.min(0.6, 0.3 * lively);
      if (sp.eyes === 'open' && soft && shut > 0) sy *= 1 - 0.75 * Math.min(1, shut / 0.6);
      const size = this.art.sizes[sp.id] ?? [0, 0];
      const open = sy === 1 ? ID : about(size[0] / 2, sp.talk === 'talking' ? 0 : size[1] * 0.75, scale(1, sy));
      let fade = (!sp.while || held(sp.while)) && (!sp.toggle || (this.toggles.get(sp.toggle) ?? true)) ? 1 : 0;
      if ((sp.toggle || (sp.while && sp.while !== FIRE_ACTION)) && fadeIn > 0) {
        const was = this.fades.get(sp.id) ?? fade;
        fade = was + Math.max(-dt / fadeIn, Math.min(dt / fadeIn, fade - was));
      }
      this.fades.set(sp.id, fade);
      out[sp.id] = {
        visible: fade > 0 && sp.show.includes(pose) && (!sp.talk || (sp.talk === 'talking') === talking) && (!sp.eyes || (sp.eyes === 'closed') === shutNow),
        m: mul(W, mul(this.rest(sp), mul(translate(d.dx, d.dy), open))),
        frame,
        alpha: key.a * fade,
      };
    });

    this.prev = input;
    return { state: current?.id ?? null, clip: clipT, pose, talking, body, sprites: out };
  }
}
