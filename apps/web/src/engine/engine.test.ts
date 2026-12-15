import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { meddy } from '../test/meddy';
import { loadModel, loadProfile, newSprite, type Key, type Model, type Profile, type Sprite } from '../model/format';
import { maxAmount, presetPhysics, PRESETS, type PresetName } from '../editor/rig/presets';
import { apply, Engine, fit, GRID, mul, sampleKeys, streamView, turnAt, type Frame, type Input, type Mat } from './engine';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

// Scripted input: hold/release/press actions and move the mouse, then step time forward.
class Script {
  input: Input = { x: 0, y: 0, held: [], n: {} };
  now = 0;
  constructor(public engine: Engine) {}
  private set(patch: Partial<Input>) { this.input = { ...this.input, ...patch }; }
  hold(a: string) { this.set({ held: [...this.input.held, a], n: { ...this.input.n, [a]: (this.input.n[a] ?? 0) + 1 } }); return this; }
  release(a: string) { this.set({ held: this.input.held.filter(h => h !== a) }); return this; }
  /** A click faster than one stream update: only the press counter moves. */
  tap(a: string) { this.set({ n: { ...this.input.n, [a]: (this.input.n[a] ?? 0) + 1 } }); return this; }
  move(dx: number, dy = 0) { this.set({ x: this.input.x + dx, y: this.input.y + dy }); return this; }
  step(ms = 16, forced: string | null = null) { this.now += ms; return this.engine.update(this.now, this.input, forced); }
  run(ms: number) { let f = this.step(0); for (let t = 0; t < ms; t += 16) f = this.step(16); return f; }
}

let model: Model, profile: Profile, s: Script;
beforeEach(() => {
  model = loadModel(meddy());
  profile = loadProfile(read('../../../../profiles/default.json'));
  s = new Script(new Engine(model, profile, () => 0.5));
  s.step(); // first frame
});

describe('pose rules', () => {
  it('starts idle', () => {
    expect(s.step()).toMatchObject({ state: 'idle', pose: 'idle' });
  });

  it('aims while the aim action is held', () => {
    s.hold('aim');
    expect(s.step().pose).toBe('aim');
    s.release('aim');
    expect(s.step().pose).toBe('idle');
  });

  it('plays reload for its duration and it beats aiming', () => {
    s.hold('aim').step();
    s.tap('reload');
    expect(s.step().state).toBe('reload');
    expect(s.run(1400).state).toBe('reload');
    expect(s.run(200).state).toBe('aim'); // done after 1500 ms, aim still held
  });

  it('pressing reload again while reloading does not restart it', () => {
    s.tap('reload').step();
    s.run(1000);
    s.tap('reload');
    expect(s.run(600).state).toBe('idle');
  });

  it('a click too quick to see as "held" still hip-fires, then lingers', () => {
    s.tap('fire');
    expect(s.step()).toMatchObject({ state: 'hipfire', pose: 'aim' });
    expect(s.run(400).state).toBe('hipfire');
    expect(s.run(200).state).toBe('idle'); // linger is 500 ms
  });

  it('custom states work without code: a crouch pose on its own action', () => {
    model.poses.push('crouch');
    model.sprites.push(newSprite('crouch', 'crouch.png', ['crouch']));
    model.states.splice(1, 0, { id: 'crouch', pose: 'crouch', action: 'crouch', mode: 'hold', durationMs: 0, lingerMs: 0, recoil: false, bob: false, lean: 0.2 });
    s.engine.setModel(model, profile);
    s.hold('crouch');
    expect(s.step().pose).toBe('crouch');
    s.hold('aim');
    expect(s.step().pose).toBe('crouch'); // listed above aim, so it wins
  });

  it('after a stream restart, the first counters are a baseline, not presses', () => {
    s.engine.resetInput();
    s.input = { ...s.input, n: { reload: 5, fire: 3 } }; // whatever the restarted host reports first
    expect(s.step().state).toBe('idle');
    expect(s.step().state).toBe('idle');
    s.tap('reload');
    expect(s.step().state).toBe('reload'); // real presses after that still count
  });

  it('after a stream restart, the first mouse position is a baseline too: no lurch', () => {
    model.motion.lively = 0;
    s = new Script(new Engine(model, profile, () => 0.5)); s.step();
    s.engine.resetInput(); // the overlay calls this on the new stream's first input
    s.input = { ...s.input, x: -250000, y: 40000 }; // the restarted host counts from zero, far from the old stream's last
    expect(Math.abs(s.step().body.tx)).toBeLessThan(1);
    expect(Math.abs(s.run(300).body.tx)).toBeLessThan(1);
  });

  it('shows a forced pose for the preview buttons', () => {
    expect(s.step(16, 'reload').pose).toBe('reload');
  });
});

describe('motion', () => {
  it('fire kicks recoil, and keeps kicking at the fire rate while held', () => {
    s.hold('fire');
    let last = s.step().body.ty, kicks = 1;
    for (let t = 0; t < 320; t += 16) { // 110 ms fire interval: shots at 0, 110, 220, 330
      const ty = s.step().body.ty;
      if (ty < last - 6) kicks++; // a kick jumps up far more than breathing moves in one frame
      last = ty;
    }
    expect(kicks).toBe(3);
  });

  it('no recoil while reloading', () => {
    s.tap('reload').step();
    s.run(100);
    const calm = s.step().body.ty;
    s.hold('fire');
    expect(s.step().body.ty).toBeGreaterThan(calm - 10);
  });

  it('leans with mouse movement while aiming, and drifts back', () => {
    model.motion.smooth = 0; // the lean itself, not its smoothing
    model.motion.lively = 0; // nor the body's lag behind the head
    s = new Script(new Engine(model, profile, () => 0.5)); s.step();
    s.hold('aim').step();
    s.move(300);
    const leaning = s.step().body;
    expect(leaning.tx).toBeGreaterThan(20);
    expect(leaning.rot).toBeGreaterThan(1);
    expect(Math.abs(s.run(2000).body.tx)).toBeLessThan(1);
  });

  it('leans less when not aiming (idle lean 0.35 vs aim 1)', () => {
    model.motion.lively = 0; // the lean alone, without the lively weight shift
    const idle = new Script(new Engine(model, profile, () => 0.5)); idle.step();
    const aim = new Script(new Engine(model, profile, () => 0.5)); aim.hold('aim').step();
    const idleTx = idle.move(300).step().body.tx, aimTx = aim.move(300).step().body.tx;
    expect(idleTx / aimTx).toBeCloseTo(0.35, 2);
  });
});

// A small rig: a body with a head, a tail and a few special sprites, on a 1000×1000 canvas, not mirrored. Calm (lively 0):
// the plain motion, without glances, body lag or the voice opening mouths; the liveliness tests turn it up.
function rig(extra: Partial<Record<string, Partial<Sprite>>> = {}) {
  const sp = (id: string, at: [number, number], more: Partial<Sprite> = {}): Sprite =>
    ({ ...newSprite(id, id + '.png', ['idle', 'aim', 'reload']), at, ...more, ...extra[id] });
  const m = loadModel({
    format: 'png-trigger-puppet/model', version: 3, canvas: { w: 1000, h: 1000 }, poses: ['idle', 'aim', 'reload'], motion: { lively: 0 },
    sprites: [
      sp('body', [400, 300]),
      sp('head', [450, 150], { parent: 'body', lean: 0.5 }),
      sp('hat', [470, 100], { parent: 'head' }),
      sp('tail', [600, 500], { parent: 'body' }),
      sp('flash', [700, 400], { show: ['aim'], while: 'fire' }),
      sp('stickers', [420, 420], { toggle: 'stickers' }),
      sp('sheet', [0, 0], { images: [0, 1, 2, 3].map(i => ({ src: `s${i}.png`, dx: 0, dy: 0 })), fps: 10 }),
    ],
    states: [
      { id: 'reload', pose: 'reload', action: 'reload', mode: 'press', durationMs: 1500, bob: true, lean: 0.35 },
      { id: 'aim', pose: 'aim', action: 'aim', mode: 'hold', recoil: true, lean: 1 },
      { id: 'idle', pose: 'idle', lean: 0.35 },
    ],
  });
  const e = new Engine(m, profile, () => 0.5);
  e.setArt({ sizes: Object.fromEntries(m.sprites.map(s => [s.id, [100, 100]])) });
  const script = new Script(e);
  script.step();
  return script;
}
/** Where a sprite's pivot (image center, 50,50) is drawn. */
const pivot = (f: Frame, id: string) => apply(f.sprites[id].m, 50, 50);
/** Inverse of a sprite's resting placement: turns its drawn matrix back into pure motion. */
function invertRest(e: Engine, id: string): Mat {
  const M = e.rest((e as unknown as { model: Model }).model.sprites.find(s => s.id === id)!);
  const det = M[0] * M[3] - M[1] * M[2], a = M[3] / det, b = -M[1] / det, c = -M[2] / det, d = M[0] / det;
  return [a, b, c, d, -(a * M[4] + c * M[5]), -(b * M[4] + d * M[5])];
}
const angle = (f: Frame, id: string) => Math.atan2(f.sprites[id].m[1], f.sprites[id].m[0]) * 180 / Math.PI;

describe('sprites', () => {
  it('draws each image at its place at rest', () => {
    const r = rig({ tail: { rot: 90, origin: [0, 0] } });
    const f = r.engine.update(r.now, r.input, null, 1, true); // still: no motion at all
    expect(apply(f.sprites.body.m, 0, 0)).toEqual([400, 300]);
    expect(apply(f.sprites.tail.m, 0, 0).map(Math.round)).toEqual([600, 500]); // rotates around its origin
    expect(apply(f.sprites.tail.m, 10, 0).map(Math.round)).toEqual([600, 510]);
  });

  it('scales an image from its top-left corner, and its pivot with it', () => {
    const r = rig({ tail: { scale: 2 }, head: { scale: 0.5, rot: 90 } });
    const f = r.engine.update(r.now, r.input, null, 1, true);
    expect(apply(f.sprites.tail.m, 0, 0)).toEqual([600, 500]);
    expect(apply(f.sprites.tail.m, 100, 100)).toEqual([800, 700]); // a 100 px image covers 200 px
    expect(pivot(f, 'tail')).toEqual([700, 600]);
    // rotated around its (scaled) center: 450 + 25, 150 + 25
    expect(pivot(f, 'head').map(Math.round)).toEqual([475, 175]);
    expect(apply(f.sprites.head.m, 50, 100).map(Math.round)).toEqual([450, 175]);
  });

  it('children follow their parent; extra lean adds up down the tree', () => {
    const r = rig();
    r.hold('aim').step();
    r.move(300);
    const f = r.step();
    const shift = (id: string, at: [number, number]) => pivot(f, id)[0] - (at[0] + 50);
    expect(shift('body', [400, 300])).toBeGreaterThan(5); // whole model leans right
    expect(shift('head', [450, 150])).toBeGreaterThan(shift('body', [400, 300]) + 5); // head leans extra
    // the hat rides on the head: it moves exactly as the head's motion moves the point where it sits
    const headMotion = mul(f.sprites.head.m, invertRest(r.engine, 'head'));
    expect(pivot(f, 'hat').map(Math.round)).toEqual(apply(headMotion, 520, 150).map(Math.round));
  });

  it('follow-through trails behind, then settles where a rigid part is', () => {
    const r = rig({ tail: { drag: 0.5 } });
    r.hold('aim').step();
    r.move(300);
    const rigidX = (f: Frame) => pivot(f, 'body')[0] + 200; // the tail's pivot is 200 px right of the body's
    let f = r.step();
    expect(pivot(f, 'tail')[0]).toBeLessThan(rigidX(f) - 1); // still behind
    f = r.run(3000);
    expect(pivot(f, 'tail')[0]).toBeCloseTo(rigidX(f), 0);
  });

  it('tilt from trailing stays within its limit', () => {
    const r = rig({ tail: { drag: 1, rotDrag: 50, rotLimit: 10 } });
    r.hold('aim').step();
    let most = 0;
    for (let i = 0; i < 30; i++) { r.move(400); most = Math.max(most, Math.abs(angle(r.step(), 'tail') - angle(r.step(0), 'body'))); }
    expect(most).toBeGreaterThan(5);
    expect(most).toBeLessThanOrEqual(10.01);
  });

  it('moves the same at 30 and 144 frames per second', () => {
    const at = (ms: number) => {
      const r = rig({ tail: { drag: 0.6, spring: 0.5 } });
      r.hold('aim').step(ms);
      r.move(300);
      let f = r.step(ms);
      const end = r.now + 500;
      while (r.now + ms < end) f = r.step(ms);
      f = r.step(end - r.now); // both runs end at the same moment
      return pivot(f, 'tail')[0] - pivot(f, 'body')[0];
    };
    expect(Math.abs(at(1000 / 30) - at(1000 / 144))).toBeLessThan(3);
  });

  it('settles at every preset amount, 5% up: no spring rings itself apart or flips at its limit', () => {
    const swinging = (Object.keys(PRESETS) as PresetName[]).filter(n => PRESETS[n].physics.drag);
    for (const name of swinging) for (let a = 0.05; a <= maxAmount(name) + 1e-9; a += 0.05) {
      const r = rig({ tail: { ...presetPhysics(name, a), wobble: { x: 0, y: 0, rot: 0, speed: 1 } } });
      r.hold('aim').step();
      r.move(300);
      const f = r.run(3000);
      expect(Object.values(f.sprites).every(sp => sp.m.every(Number.isFinite)), `${name} ${a}`).toBe(true);
      expect(Math.abs(angle(f, 'tail') - angle(f, 'body')), `${name} ${a}`).toBeLessThan(0.5);
    }
  });

  it('the stiffest springs keep up instead of ringing apart, even at a slow frame rate', () => {
    for (const spring of [0, 1]) {
      const r = rig({ tail: { drag: 0.01, spring } });
      r.hold('aim').step(100);
      r.move(300);
      let worst = 0;
      for (let i = 0; i < 20; i++) {
        const f = r.step(100);
        expect(f.sprites.tail.m.every(Number.isFinite)).toBe(true);
        worst = Math.max(worst, Math.abs(pivot(f, 'tail')[0] - pivot(f, 'body')[0] - 200));
      }
      expect(worst, `spring ${spring}`).toBeLessThan(5);
    }
  });

  it('a spring knocked to NaN starts again where its part is, instead of vanishing', () => {
    const r = rig({ tail: { drag: 0.5 } });
    r.run(100);
    r.engine.shove(NaN, 0);
    const f = r.run(50);
    expect(f.sprites.tail.m.every(Number.isFinite)).toBe(true);
    expect(pivot(f, 'tail')[0]).toBeCloseTo(pivot(f, 'body')[0] + 200, 0);
  });

  it('a stretchy part keeps its shape across a shot at any frame rate: the kick jumps in one frame, no stretch flashes', () => {
    for (const ms of [1000 / 60, 1000 / 144]) {
      const r = rig({ head: { squash: 0.25 } });
      r.hold('aim').run(500);
      r.hold('fire');
      let most = 0;
      for (let t = 0; t < 300; t += ms) {
        const m = r.step(ms).sprites.head.m;
        most = Math.max(most, Math.abs(Math.hypot(m[2], m[3]) / Math.hypot(m[0], m[1]) - 1)); // height / width
      }
      expect(most).toBeLessThan(0.06); // a raw one-frame speed made it 1.15 at 60 fps, 1.36 at 144
    }
  });

  it('hiding a part hides the parts that follow it (a hat\'s feather, an open mouth\'s tongue); poses stay per part', () => {
    const hat = rig({ hat: { toggle: 'hat' }, tail: { parent: 'hat' } }); // the tail as the hat's feather
    hat.tap('hat');
    expect(hat.step().sprites.tail.visible).toBe(false);
    const mouth = rig({ head: { talk: 'talking' } }); // the hat as the open mouth's tongue
    expect(mouth.step().sprites.hat.visible).toBe(false);
    mouth.input = { ...mouth.input, mic: 80 };
    expect(mouth.step().sprites.hat.visible).toBe(true);
    const pose = rig({ head: { show: ['aim'] } });
    expect(pose.step().sprites.hat.visible).toBe(true);
  });

  it('moves for the stream, not the view: every view passes the scale of the 1000x1200 source the app asks for', () => {
    const fitAt = (px: number, w = 1000, h = 1000) => Math.min((px / 1.2) * 0.9 / w, (px * 0.9) / h); // the overlay's fit in a 1000x1200-shaped source, 5% margin
    expect(streamView({ w: 1000, h: 1000 })).toBeCloseTo(fitAt(1200), 12); // OBS at that size moves exactly as before
    expect(streamView({ w: 3181, h: 4189 })).toBeCloseTo(fitAt(1200, 3181, 4189), 12); // Meddy too
    // a 300 px preview passes the same: the same canvas motion, drawn smaller (it used to swing 3.6x as far)
    const swing = (view: number) => {
      const r = rig({ tail: { drag: 0.6, rotDrag: 3, rotLimit: 30 } });
      r.hold('aim').step();
      r.move(300);
      let f = r.step();
      for (let i = 0; i < 10; i++) f = r.engine.update((r.now += 16), r.input, null, view);
      return angle(f, 'tail') - angle(f, 'body');
    };
    expect(swing(streamView({ w: 1000, h: 1000 }))).toBeCloseTo(swing(fitAt(1200)), 9);
    expect(Math.abs(swing(fitAt(300)))).toBeGreaterThan(Math.abs(swing(fitAt(1200))) * 2);
  });

  it('shows sprites by pose, while an action is held, and by hotkey', () => {
    const r = rig();
    let f = r.step();
    expect([f.sprites.body.visible, f.sprites.flash.visible, f.sprites.stickers.visible]).toEqual([true, false, true]);
    r.hold('aim').step();
    expect(r.step().sprites.flash.visible).toBe(false); // aim pose, but not firing
    r.hold('fire');
    expect(r.step().sprites.flash.visible).toBe(true);
    r.tap('stickers');
    expect(r.step().sprites.stickers.visible).toBe(false);
    r.tap('stickers');
    expect(r.step().sprites.stickers.visible).toBe(true);
  });

  it('a sprite can ignore the reload bounce', () => {
    const r = rig({ tail: { ignoreBounce: true } });
    r.tap('reload').step();
    const ys = { body: [] as number[], tail: [] as number[] };
    for (let i = 0; i < 40; i++) { const f = r.step(); ys.body.push(pivot(f, 'body')[1]); ys.tail.push(pivot(f, 'tail')[1]); }
    const range = (a: number[]) => Math.max(...a) - Math.min(...a);
    expect(range(ys.body)).toBeGreaterThan(5);
    expect(range(ys.tail)).toBeLessThan(1);
  });

  it('mirrored models lean the art the other way (so the screen leans the same way)', () => {
    const lean = (mirror: boolean) => {
      const r = rig();
      (r.engine as unknown as { model: Model }).model.mirror = mirror;
      r.hold('aim').step();
      r.move(300);
      return pivot(r.step(), 'body')[0];
    };
    expect(lean(false)).toBeGreaterThan(450);
    expect(lean(true)).toBeLessThan(450);
  });

  it('cycles through drawings at fps', () => {
    const r = rig();
    const frames = new Set<number>();
    for (let i = 0; i < 30; i++) frames.add(r.step(16).sprites.sheet.frame);
    expect([...frames].sort()).toEqual([0, 1, 2, 3]);
    expect(r.step().sprites.body.frame).toBe(0);
  });
});

describe('keyframes', () => {
  const k = (t: number, x = 0, y = 0, rot = 0, a = 1): Key => ({ t, x, y, rot, a });

  it('eases between keys and starts and ends at rest', () => {
    const keys = [k(500, 100, 0, 10, 0)];
    expect(sampleKeys(keys, 0, 1000)).toEqual(k(0));
    expect(sampleKeys(keys, 500, 1000)).toEqual(k(500, 100, 0, 10, 0));
    expect(sampleKeys(keys, 250, 1000).x).toBeCloseTo(50); // halfway, eased: still half
    expect(sampleKeys(keys, 100, 1000).x).toBeLessThan(20); // eases in: slower than linear (20)
    expect(sampleKeys(keys, 1000, 1000)).toEqual(k(1000));
    expect(sampleKeys([k(0, 5), k(300, 5)], 900, 300).x).toBe(5); // keyed at both ends: holds
  });

  it('keeps moving through a key in the middle instead of stopping there', () => {
    const keys = [k(500, 100), k(1000, 200)];
    const speed = sampleKeys(keys, 510, 1000).x - sampleKeys(keys, 490, 1000).x;
    expect(speed).toBeGreaterThan(2); // about 4 per 20 ms here; a stop at the key would be ~0
    expect(sampleKeys([k(300, 0, 0, 0, 0), k(600, 0, 0, 0, 1)], 450, 900).a).toBeLessThanOrEqual(1);
  });

  it('never swings past a key: holds stay put and turns don\'t overshoot', () => {
    const keys = [k(150), k(450, 0, 300), k(1000)]; // waits, drops, comes back to rest
    for (let t = 0; t <= 1500; t += 10) {
      const y = sampleKeys(keys, t, 1500).y;
      expect(y).toBeGreaterThanOrEqual(-1e-9);
      expect(y).toBeLessThanOrEqual(300 + 1e-9);
    }
    expect(sampleKeys(keys, 100, 1500).y).toBe(0);
  });

  it('a press state plays its animation from the press, then returns to rest', () => {
    const r = rig();
    const model = (r.engine as unknown as { model: Model }).model;
    model.states[0].keys = { tail: [k(500, 0, 200, 0, 0.5)] };
    const rest = pivot(r.step(), 'tail')[1] - pivot(r.step(0), 'body')[1];
    r.run(1000); // nothing plays before the press
    r.tap('reload');
    let f = r.step(0);
    for (let i = 0; i < 25; i++) f = r.step(20); // 500 ms in
    expect(f.clip).toBeCloseTo(500, -1);
    expect(pivot(f, 'tail')[1] - pivot(f, 'body')[1] - rest).toBeCloseTo(200, -1);
    expect(f.sprites.tail.alpha).toBeCloseTo(0.5, 1);
    f = r.run(1500);
    expect(f.state).toBe('idle');
    expect(f.sprites.tail.alpha).toBe(1);
  });

  it('a press lasts until its last key, even one past its length, instead of being cut off', () => {
    const r = rig();
    (r.engine as unknown as { model: Model }).model.states[0].keys = { tail: [k(1800, 0, 100)] }; // reload: 1500 ms long
    r.tap('reload');
    expect(r.run(1700).state).toBe('reload');
    expect(r.run(200).state).toBe('idle');
  });

  it('the editor can show any moment while everything else holds still', () => {
    const r = rig();
    (r.engine as unknown as { model: Model }).model.states[0].keys = { tail: [k(400, 30, 0, 90)] };
    const f = r.engine.update((r.now += 16), r.input, 'reload', 1, true, 400, 'reload');
    expect(apply(f.sprites.body.m, 0, 0)).toEqual([400, 300]);
    expect(pivot(f, 'tail').map(Math.round)).toEqual([680, 550]);
    expect(Math.round(angle(f, 'tail'))).toBe(90);
  });

  it('keys switch drawings from that moment on, each drawing in its own place', () => {
    const r = rig({ sheet: { fps: 0 } });
    const m = (r.engine as unknown as { model: Model }).model;
    m.sprites.find(x => x.id === 'sheet')!.images[2].dx = 10;
    m.states[0].keys = { sheet: [{ ...k(200), img: 2 }, k(300, 0, 5), { ...k(600), img: 0 }] };
    const at = (t: number) => r.engine.update((r.now += 16), r.input, 'reload', 1, true, t, 'reload').sprites.sheet;
    expect(at(100).frame).toBe(0);
    expect(at(200).frame).toBe(2);
    expect(at(450).frame).toBe(2); // a key that switches nothing keeps the drawing before it
    expect(at(700).frame).toBe(0);
    expect(apply(at(250).m, 0, 0)[0] - apply(at(100).m, 0, 0)[0]).toBeCloseTo(10);
  });

  it('a pinned part swings without leaving its pivot', () => {
    const r = rig({ tail: { drag: 0.8, rotDrag: 5, pin: true } });
    r.hold('aim').step();
    r.move(300);
    const f = r.step();
    const rigid = apply(mul(f.sprites.body.m, invertRest(r.engine, 'body')), 650, 550); // where a rigid tail's pivot is
    expect(pivot(f, 'tail')[0]).toBeCloseTo(rigid[0], 3);
    expect(Math.abs(angle(f, 'tail') - angle(f, 'body'))).toBeGreaterThan(1);
  });
});

describe('shove', () => {
  it('pushes springy parts off their place and they settle back; rigid parts stay', () => {
    const r = rig({ tail: { drag: 0.6, spring: 0.4 } });
    r.run(200);
    const restTail = pivot(r.step(), 'tail'), restHead = pivot(r.step(0), 'head');
    r.engine.shove(80, 0);
    const f = r.step();
    expect(pivot(f, 'tail')[0] - restTail[0]).toBeGreaterThan(40);
    expect(pivot(f, 'head')[0]).toBeCloseTo(restHead[0], 0);
    const later = r.run(4000);
    expect(pivot(later, 'tail')[0]).toBeCloseTo(pivot(later, 'body')[0] + 200, 0);
  });
});

describe('smoothness', () => {
  it('motion.smooth makes the lean trail the mouse, then catch up', () => {
    const lean = (smooth: number) => {
      const r = rig();
      (r.engine as unknown as { model: Model }).model.motion.smooth = smooth;
      r.hold('aim').step();
      r.move(300);
      return [r.step().body.tx, r.run(400).body.tx];
    };
    const [sharp, sharpLater] = lean(0), [soft, softLater] = lean(0.15);
    expect(soft).toBeLessThan(sharp * 0.3); // first frame: barely moved yet
    expect(softLater).toBeGreaterThan(sharpLater * 0.6); // then it follows
  });

  it('the reload bob fades in instead of starting mid-bounce', () => {
    const r = rig();
    r.run(500);
    const before = r.step().body.ty;
    r.tap('reload');
    const first = r.step().body.ty;
    expect(Math.abs(first - before)).toBeLessThan(2);
    let most = 0;
    for (let i = 0; i < 40; i++) most = Math.max(most, Math.abs(r.step().body.ty - before));
    expect(most).toBeGreaterThan(4); // and then it does bob
  });
});

describe('editor still mode', () => {
  it('starts the springs fresh when the test begins, so nothing jumps', () => {
    const r = rig({ tail: { drag: 0.8, rotDrag: 5 } });
    r.hold('aim').move(300);
    for (let i = 0; i < 5; i++) r.engine.update((r.now += 16), r.input, null, 1, true); // editing: at rest
    const f = r.step(); // first test frame: the body leans at once
    expect(Math.abs(angle(f, 'tail') - angle(f, 'body'))).toBeLessThan(0.5);
  });
});

describe('alive while idle', () => {
  it('a lively body shifts its weight a little while nothing moves; a calm one stays put', () => {
    const sway = (lively: number) => {
      const r = rig();
      (r.engine as unknown as { model: Model }).model.motion.lively = lively;
      const xs: number[] = [];
      for (let t = 0; t < 8000; t += 16) xs.push(r.step(16).body.tx);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(sway(0)).toBe(0);
    expect(sway(1)).toBeGreaterThan(2);
    expect(sway(1)).toBeLessThan(20); // a shift of weight, not a dance
  });


  it('a blinking part closes its eyes for a moment every few seconds, then opens them', () => {
    const r = rig({ sheet: { blink: true } }); // 4 drawings: open, closing, closing, shut
    const seen: number[] = [];
    for (let t = 0; t < 6000; t += 16) seen.push(r.step(16).sprites.sheet.frame);
    const shut = seen.filter(f => f !== 0).length;
    expect(shut).toBeGreaterThan(4); // one blink in these 6 s (the first comes after 1 to 4 s)...
    expect(shut).toBeLessThan(13); // ...that lasts about 150 ms
    expect(new Set(seen)).toEqual(new Set([0, 1, 2, 3])); // runs through the drawings and back
    expect(seen.at(-1)).toBe(0);
  });

  it('an idle extra plays now and then, never over another action, then idle is back', () => {
    const r = rig();
    const model = (r.engine as unknown as { model: Model }).model;
    model.states.splice(2, 0, { id: 'glance', pose: 'idle', mode: 'press', every: 5, durationMs: 1000, lingerMs: 0, recoil: false, bob: false, lean: 0.35 });
    const states = (ms: number) => { const out = new Set<string | null>(); for (let t = 0; t < ms; t += 16) out.add(r.step(16).state); return out; };
    expect(states(4500)).toEqual(new Set(['idle'])); // the wait is 3 to 7 s (5 s with this random)
    expect(states(1000)).toContain('glance');
    expect(states(2000)).toEqual(new Set(['glance', 'idle']));
    r.hold('aim');
    expect(states(8000)).toEqual(new Set(['aim'])); // it waits while aiming
  });

  it('an idle extra with no length never flashes its pose', () => {
    const r = rig();
    const model = (r.engine as unknown as { model: Model }).model;
    model.states.splice(2, 0, { id: 'yawn', pose: 'reload', mode: 'press', every: 2, durationMs: 0, lingerMs: 0, recoil: false, bob: false, lean: 0.35 });
    const poses = new Set<string>();
    for (let t = 0; t < 8000; t += 16) poses.add(r.step(16).pose);
    expect(poses).toEqual(new Set(['idle']));
  });
});

describe('PNGTuber-style: microphone, eyes, costumes', () => {
  it('talking parts show while the mic is above the threshold (and a moment after), quiet ones otherwise', () => {
    const r = rig({ tail: { talk: 'talking' }, stickers: { talk: 'quiet' } }); // side by side: a part hidden hides its children too
    const vis = () => { const f = r.step(16); return [f.sprites.tail.visible, f.sprites.stickers.visible, f.talking]; };
    expect(vis()).toEqual([false, true, false]);
    r.input = { ...r.input, mic: 80 }; // threshold 50
    expect(vis()).toEqual([true, false, true]);
    r.input = { ...r.input, mic: 20 };
    expect(vis()).toEqual([true, false, true]); // still talking right after a word
    r.run(300);
    expect(vis()).toEqual([false, true, false]);
  });

  it('hops once when you start talking, if the model has a talk bounce', () => {
    const r = rig();
    (r.engine as unknown as { model: Model }).model.motion.talkBounce = 30;
    r.run(200);
    const rest = r.step(16).body.ty;
    r.input = { ...r.input, mic: 90 };
    let top = 0;
    for (let t = 0; t < 250; t += 16) top = Math.min(top, r.step(16).body.ty - rest);
    expect(top).toBeLessThan(-20); // about 30 px up at the top of the arc
    r.run(400);
    expect(Math.abs(r.step(16).body.ty - rest)).toBeLessThan(8); // down again (breathing aside), while still talking
  });

  it('open and closed eyes swap together when the model blinks', () => {
    const r = rig({ tail: { eyes: 'open' }, stickers: { eyes: 'closed' } });
    const seen = new Set<string>();
    for (let t = 0; t < 6000; t += 16) { const f = r.step(16); seen.add(`${f.sprites.tail.visible}${f.sprites.stickers.visible}`); }
    expect(seen).toEqual(new Set(['truefalse', 'falsetrue'])); // never both, never neither
  });

  it('a costume key switches the base pose until another costume key; actions still win while held', () => {
    const r = rig();
    const model = (r.engine as unknown as { model: Model }).model;
    const costume = (id: string, pose: string) => ({ id, pose, action: id, mode: 'switch' as const, durationMs: 0, lingerMs: 0, recoil: false, bob: false, lean: 0.35 });
    model.states.splice(model.states.length - 1, 0, costume('costume-2', 'reload'), costume('costume-1', 'idle'));
    expect(r.step().pose).toBe('idle');
    r.tap('costume-2');
    expect(r.step().pose).toBe('reload');
    expect(r.run(3000).pose).toBe('reload'); // it stays
    r.hold('aim');
    expect(r.step().pose).toBe('aim');
    r.release('aim');
    expect(r.step().pose).toBe('reload');
    r.tap('costume-1');
    expect(r.step().pose).toBe('idle');
  });

  it('a saved model keeps the costume and hotkey parts as they are; ones it lost start over', () => {
    const r = rig();
    const model = (r.engine as unknown as { model: Model }).model;
    model.states.splice(model.states.length - 1, 0, { id: 'maid', pose: 'reload', action: 'maid', mode: 'switch', durationMs: 0, lingerMs: 0, recoil: false, bob: false, lean: 0.35 });
    r.tap('maid').tap('stickers');
    expect(r.step()).toMatchObject({ pose: 'reload', sprites: { stickers: { visible: false } } });
    const saved = structuredClone(model);
    r.engine.setModel(saved, profile); // the overlay, after a save on stream
    expect(r.step()).toMatchObject({ pose: 'reload', sprites: { stickers: { visible: false } } });
    const lost = structuredClone(saved);
    lost.states = lost.states.filter(s => s.id !== 'maid');
    delete lost.sprites.find(s => s.id === 'stickers')!.toggle;
    r.engine.setModel(lost, profile);
    r.step();
    r.engine.setModel(saved, profile); // back again: as new, not as left
    expect(r.step()).toMatchObject({ pose: 'idle', sprites: { stickers: { visible: true } } });
  });

  it('an action can show its own pose in a costume', () => {
    const r = rig();
    const model = (r.engine as unknown as { model: Model }).model;
    model.states.splice(model.states.length - 1, 0, { id: 'maid', pose: 'reload', action: 'maid', mode: 'switch', durationMs: 0, lingerMs: 0, recoil: false, bob: false, lean: 0.35 });
    model.states.find(s => s.id === 'aim')!.costumes = { maid: 'idle' };
    r.hold('aim');
    expect(r.step().pose).toBe('aim');
    r.tap('maid');
    expect(r.step().pose).toBe('idle'); // aiming in the maid costume uses its pose
    r.release('aim');
    expect(r.run(100).pose).toBe('reload');
  });
});

describe('swing on up/down movement', () => {
  const hopTilt = (more: Partial<Sprite>) => {
    const r = rig({ tail: { drag: 0.6, ...more } });
    (r.engine as unknown as { model: Model }).model.motion.talkBounce = 30;
    r.run(500);
    r.input = { ...r.input, mic: 90 };
    let most = 0;
    for (let t = 0; t < 500; t += 16) { const f = r.step(16); most = Math.max(most, Math.abs(angle(f, 'tail') - angle(f, 'body'))); }
    return most;
  };
  it('a part with up/down tilt swings on the talk hop; without it, it does not (opt-in)', () => {
    expect(hopTilt({ rotDragY: 6, rotLimit: 30 })).toBeGreaterThan(3);
    expect(hopTilt({})).toBeLessThan(0.5);
  });
});

describe('key easing', () => {
  const keys = (ease?: Key['ease']): Key[] => [{ t: 0, x: 0, y: 0, rot: 0, a: 1, ease }, { t: 1000, x: 100, y: 0, rot: 0, a: 1 }];
  it('linear, in, out and step move differently to the next key; default stays smooth', () => {
    expect(sampleKeys(keys('linear'), 250, 1000).x).toBeCloseTo(25);
    expect(sampleKeys(keys('in'), 250, 1000).x).toBeLessThan(5);
    expect(sampleKeys(keys('out'), 250, 1000).x).toBeGreaterThan(50);
    expect(sampleKeys(keys('step'), 999, 1000).x).toBe(0);
    expect(sampleKeys(keys(), 500, 1000).x).toBeCloseTo(50);
    expect(sampleKeys(keys('linear'), 1000, 1000).x).toBe(100);
  });
});

describe('3D turn', () => {
  // the head turns; the hat sits in front of it, the tail (as back hair) behind
  const turned = { head: { turn: { x: 20, y: 10 } }, hat: { depth: 50 }, tail: { parent: 'head', depth: -50 } };
  /** Where the hat (front) and the tail (back) are drawn relative to the head, minus where they are at rest. */
  function look(dx: number, dy: number, mirror = false) {
    const r = rig(turned);
    (r.engine as unknown as { model: Model }).model.mirror = mirror;
    const rest = r.engine.update(r.now, r.input, null, 1, true);
    r.hold('aim').step();
    r.move(dx, dy);
    const f = r.step();
    const rel = (id: string) => [0, 1].map(c => pivot(f, id)[c] - pivot(f, 'head')[c] - (pivot(rest, id)[c] - pivot(rest, 'head')[c]));
    return { front: rel('hat'), back: rel('tail') };
  }

  it('turns toward the mouse: front parts slide that way, back parts the other', () => {
    const right = look(300, 0), left = look(-300, 0), down = look(0, 300);
    expect(right.front[0]).toBeGreaterThan(5);
    expect(right.back[0]).toBeLessThan(-5);
    expect(left.front[0]).toBeLessThan(-5);
    expect(left.back[0]).toBeGreaterThan(5);
    expect(down.front[1]).toBeGreaterThan(3);
    expect(down.back[1]).toBeLessThan(-3);
    expect(look(300, 0, true).front[0]).toBeLessThan(-5); // mirrored art turns the other way, so the screen turns the same
  });

  it('is no motion at 0°, holds still in the editor, and depth alone does nothing', () => {
    turnAt([10, 20], 50, 0, 0, 1000).forEach((v, i) => expect(v).toBeCloseTo([1, 0, 0, 1, 0, 0][i]));
    const plain = rig(), r = rig(turned), depthOnly = rig({ hat: { depth: 50 } });
    const still = (x: Script) => x.engine.update(x.now, x.input, null, 1, true);
    expect(still(r).sprites.hat.m).toEqual(still(plain).sprites.hat.m);
    for (const x of [plain, depthOnly]) { x.hold('aim').step(); x.move(300); }
    expect(depthOnly.step().sprites.hat.m).toEqual(plain.step().sprites.hat.m);
  });

  it('a depth at or past the focal length neither shrinks a part to a point nor flips it', () => {
    for (const z of [450, 600, 5000, -5000]) {
      const M = turnAt([0, 0], z, 20, 10, 450), det = M[0] * M[3] - M[1] * M[2];
      expect(det, `depth ${z}`).toBeGreaterThan(0.5);
      expect(det, `depth ${z}`).toBeLessThan(2);
    }
  });

  it('a head that turns still moves with the body, and so do the parts on it', () => {
    const lean = (head: Partial<Sprite>) => {
      const r = rig({ head, hat: { depth: 50 } });
      r.hold('aim').step();
      r.move(300);
      const f = r.step();
      return [pivot(f, 'head'), pivot(f, 'hat')];
    };
    const [head, hat] = lean({}), [head2, hat2] = lean({ turn: { x: 0.001, y: 0.001 } }); // all but no turn
    for (const c of [0, 1]) { expect(head2[c]).toBeCloseTo(head[c], 1); expect(hat2[c]).toBeCloseTo(hat[c], 1); }
  });

  it('sways a little on its own while nothing moves', () => {
    const r = rig(turned), xs: number[] = [];
    for (let i = 0; i < 300; i++) { const f = r.step(16); xs.push(pivot(f, 'hat')[0] - pivot(f, 'head')[0]); }
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1); // calm: the smallest sway
  });
});

describe('liveliness', () => {
  const lively = (r: Script, v: number, soft = false) => Object.assign((r.engine as unknown as { model: Model }).model.motion, { lively: v, softBlink: soft });

  it('talking mouths open further the louder you talk, from their top edge; calm keeps them as drawn', () => {
    const mouth = (v: number, mic: number) => {
      const r = rig({ stickers: { talk: 'talking' } });
      lively(r, v);
      r.input = { ...r.input, mic };
      const m = r.run(300).sprites.stickers.m;
      return { top: apply(m, 50, 0)[1], height: apply(m, 50, 100)[1] - apply(m, 50, 0)[1] };
    };
    expect(mouth(1, 95).height).toBeGreaterThan(mouth(1, 55).height + 15);
    expect(Math.abs(mouth(1, 95).top - mouth(1, 55).top)).toBeLessThan(1);
    expect(mouth(0, 55).height).toBeCloseTo(mouth(0, 95).height, 5);
  });

  it('the head turns first and the body catches up; calm leans the body at once', () => {
    const flick = (v: number) => {
      const r = rig({ head: { turn: { x: 20, y: 10 } }, hat: { depth: 50 } });
      lively(r, v);
      r.hold('aim').step();
      r.move(300);
      const f = r.step();
      return { first: f.body.tx, turn: pivot(f, 'hat')[0] - pivot(f, 'head')[0], later: r.run(150).body.tx };
    };
    const calm = flick(0), live = flick(1);
    expect(live.first).toBeLessThan(calm.first * 0.5);
    expect(live.later).toBeGreaterThan(calm.later * 0.6);
    expect(Math.abs(live.turn - calm.turn)).toBeLessThan(calm.turn * 0.1); // the head turned as far right away
  });

  it('a head that turns glances around now and then while idle, never while aiming, and not when calm', () => {
    const most = (v: number, aim: boolean) => {
      const r = rig({ head: { turn: { x: 20, y: 10 } }, hat: { depth: 50 } });
      lively(r, v);
      if (aim) r.hold('aim');
      let m = 0;
      for (let i = 0; i < 1250; i++) { const f = r.step(16); m = Math.max(m, Math.abs(pivot(f, 'hat')[0] - pivot(f, 'head')[0] - 20)); } // 20 s
      return m;
    };
    expect(most(1, false)).toBeGreaterThan(most(1, true) + 4);
    expect(most(0, false)).toBeLessThan(most(1, true)); // calm: only a smaller sway
  });

  it('soft blink: open eyes squash shut before the closed ones show; off, they swap at once', () => {
    const blinks = (soft: boolean) => {
      const r = rig({ tail: { eyes: 'open' }, stickers: { eyes: 'closed' } });
      lively(r, 1, soft);
      let squashed = false, swapped = false, both = false;
      for (let i = 0; i < 500; i++) { // 8 s: a few blinks
        const f = r.step(16), open = f.sprites.tail;
        if (open.visible && apply(open.m, 0, 100)[1] - apply(open.m, 0, 0)[1] < 90) squashed = true;
        if (f.sprites.stickers.visible) { swapped = true; both ||= open.visible; }
      }
      return { squashed, swapped, both };
    };
    expect(blinks(true)).toEqual({ squashed: true, swapped: true, both: false });
    expect(blinks(false)).toEqual({ squashed: false, swapped: true, both: false });
  });
});

describe('pupils, brows and fades', () => {
  const lively = (r: Script, v: number) => ((r.engine as unknown as { model: Model }).model.motion.lively = v);
  const off = (f: Frame, id: string) => [pivot(f, id)[0] - pivot(f, 'head')[0], pivot(f, id)[1] - pivot(f, 'head')[1]];

  it('pupils look where the mouse leans, mirrored with the model', () => {
    const look = (mirror: boolean, look?: { x: number; y: number }) => {
      const r = rig({ hat: { look } });
      (r.engine as unknown as { model: Model }).model.mirror = mirror;
      r.hold('aim').step();
      r.move(300, 150);
      return off(r.run(100), 'hat');
    };
    const [x0, y0] = look(false), [x1, y1] = look(false, { x: 10, y: 5 }), [xm] = look(true, { x: 10, y: 5 }), [xm0] = look(true);
    expect(x1 - x0).toBeGreaterThan(3);
    expect(y1 - y0).toBeGreaterThan(1);
    expect(xm - xm0).toBeLessThan(-3);
  });

  it('pupils glance and dart on their own when lively, and stay put when calm', () => {
    const wander = (v: number) => {
      const r = rig({ hat: { look: { x: 10, y: 5 } } });
      lively(r, v);
      let n = 0;
      (r.engine as unknown as { random: () => number }).random = () => ((n = (n * 7 + 3) % 10) / 10); // a varied but repeatable sequence
      const xs = Array.from({ length: 625 }, () => off(r.step(16), 'hat')[0]); // 10 s
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(wander(1)).toBeGreaterThan(3);
    expect(wander(0)).toBeLessThan(0.01);
  });

  it('brows lift with a louder voice, dip while an action is on, and keep still when calm', () => {
    const brow = (v: number, mic: number, aim = false) => {
      const r = rig({ hat: { brow: 20 } });
      lively(r, v);
      if (aim) r.hold('aim');
      r.input = { ...r.input, mic };
      return off(r.run(1000), 'hat')[1];
    };
    const quiet = brow(1, 0);
    expect(brow(1, 95)).toBeLessThan(quiet - 5); // up: smaller y
    expect(brow(1, 0, true)).toBeGreaterThan(quiet + 3);
    expect(brow(0, 95)).toBeCloseTo(brow(0, 0), 5);
  });

  it('a part a hotkey shows fades in and out; calm swaps it at once, a muzzle flash always does', () => {
    const r = rig();
    lively(r, 1);
    r.tap('stickers');
    const going = r.step().sprites.stickers;
    expect(going.visible).toBe(true);
    expect(going.alpha).toBeGreaterThan(0);
    expect(going.alpha).toBeLessThan(1);
    expect(r.run(300).sprites.stickers.visible).toBe(false);
    r.tap('stickers');
    const coming = r.run(50).sprites.stickers;
    expect([coming.visible, coming.alpha > 0 && coming.alpha < 1]).toEqual([true, true]);
    r.hold('aim').hold('fire');
    expect(r.step().sprites.flash).toMatchObject({ visible: true, alpha: 1 });

    const calm = rig();
    calm.tap('stickers');
    expect(calm.step().sprites.stickers.visible).toBe(false);
  });
});

describe('bends and round heads', () => {
  /** Where grid point (i, j) of a part is drawn: its bent point, or the flat one. */
  const at = (f: Frame, id: string, i: number, j: number) => {
    const s = f.sprites[id], x = (i * 100) / (GRID - 1), y = (j * 100) / (GRID - 1);
    return s.pts ? apply(s.m, s.pts[2 * (j * GRID + i)], s.pts[2 * (j * GRID + i) + 1]) : apply(s.m, x, y);
  };
  const deg = (a: [number, number], b: [number, number]) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;
  const hair = { drag: 0.7, spring: 0.25, rotDrag: -3, rotLimit: 12, pin: true, origin: [50, 0] as [number, number] };

  it('a bendy part bends from where it hangs: the root keeps its angle, the tip swings', () => {
    const swing = (bend?: number) => {
      const r = rig({ tail: { ...hair, bend } });
      r.hold('aim').step();
      r.move(600);
      let f = r.step();
      for (let i = 0; i < 6; i++) f = r.step();
      return { root: deg(at(f, 'tail', 5, 0), at(f, 'tail', 5, 1)), tip: deg(at(f, 'tail', 5, 8), at(f, 'tail', 5, 9)), bent: !!f.sprites.tail.pts };
    };
    const stiff = swing(), bendy = swing(1);
    expect(stiff.bent).toBe(false);
    expect(Math.abs(stiff.tip - stiff.root)).toBeLessThan(0.01); // a card: one angle
    expect(Math.abs(stiff.root)).toBeGreaterThan(2); // it did swing
    expect(Math.abs(bendy.root)).toBeLessThan(Math.abs(stiff.root) / 2); // the root turns less
    expect(Math.abs(bendy.tip - bendy.root)).toBeGreaterThan(2); // the tip does
  });

  it('a bendy tip leans further from where it hangs than a stiff one: the bend adds life, it does not damp it', () => {
    const lean = (bend: number | undefined, dx: number) => {
      const r = rig({ tail: { ...hair, bend } });
      r.hold('aim').step();
      r.move(dx);
      let f = r.step();
      for (let i = 0; i < 6; i++) f = r.step();
      return deg(at(f, 'tail', 5, 0), at(f, 'tail', 5, 9)); // the hang point to the tip
    };
    const swing = (bend?: number) => Math.abs(lean(bend, 600) - lean(bend, 0));
    expect(swing(1)).toBeGreaterThan(swing() * 1.3);
  });

  it('a bendy part stays in one piece when the clock steps back', () => {
    const r = rig({ tail: { ...hair, bend: 1, wobble: { x: 0, y: 0, rot: 3, speed: 0.45 } } });
    r.hold('aim').step();
    r.run(6000);
    r.move(600).step();
    r.step(); // swinging
    r.now -= 5000; // a clock that jumps back
    let f = r.step();
    for (let i = 0; i < 20; i++) f = r.step();
    const p = f.sprites.tail.pts!, gap = 100 / (GRID - 1); // a runaway bend scrambles the grid: neighbours fly apart
    for (let j = 0; j + 1 < GRID; j++) for (let i = 0; i < GRID; i++) {
      const k = 2 * (j * GRID + i), n = k + 2 * GRID;
      expect(Math.hypot(p[n] - p[k], p[n + 1] - p[k + 1])).toBeLessThan(1.5 * gap);
    }
  });

  it('a bendy part is drawn as drawn in the editor still view', () => {
    const r = rig({ tail: { ...hair, bend: 1 } });
    r.move(600);
    expect(r.engine.update(r.now + 16, r.input, null, 1, true).sprites.tail.pts).toBeUndefined();
  });

  const round = (dx: number, curve?: number, mask = false) => {
    const r = rig({ head: { turn: { x: 30, y: 0, ...(curve ? { curve } : {}) }, mask }, hat: { depth: 20, at: [450, 150] } }); // the hat right on the face
    r.hold('aim').step();
    r.move(dx);
    let f = r.step();
    for (let i = 0; i < 10; i++) f = r.step();
    return f;
  };

  it('a round head turns its middle further than its edges, and the parts on it follow the dome', () => {
    const flat = round(300), curved = round(300, 1);
    const shift = (id: string, i: number) => at(curved, id, i, 4)[0] - at(flat, id, i, 4)[0];
    expect(Math.abs(shift('head', 0))).toBeLessThan(0.5); // the outline stays where the flat turn puts it
    expect(shift('head', 4)).toBeGreaterThan(2); // the middle moves further, the way it turns
    expect(shift('hat', 4)).toBeGreaterThan(2);
    expect(round(-300, 1).sprites.head.pts![2 * (4 * GRID + 4)]).toBeLessThan(curved.sprites.head.pts![2 * (4 * GRID + 4)]); // and the other way
  });

  it('a round head is the art as drawn in the editor still view', () => {
    const r = rig({ head: { turn: { x: 30, y: 0, curve: 1 } }, hat: { depth: 20 } });
    r.hold('aim').step();
    r.move(300);
    const f = r.engine.update(r.now + 16, r.input, null, 1, true);
    expect([f.sprites.head.pts, f.sprites.hat.pts]).toEqual([undefined, undefined]);
  });

  it('a part others are clipped to stays a flat sprite, fitted to the curve', () => {
    const f = round(300, 1, true), plain = round(300);
    expect(f.sprites.head.pts).toBeUndefined();
    expect(f.sprites.hat.pts).toBeDefined();
    expect(pivot(f, 'head')[0] - pivot(plain, 'head')[0]).toBeGreaterThan(1); // its middle still moves with the dome
  });

  it('fits the flat matrix closest to a grid, exactly when the grid is flat', () => {
    const A: Mat = [0.9, 0.2, -0.1, 1.1, 5, -7], pts: number[] = [];
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) pts.push(...apply(A, (i * 80) / (GRID - 1), (j * 40) / (GRID - 1)));
    fit(pts, 80, 40).forEach((v, k) => expect(v).toBeCloseTo(A[k], 6));
  });
});
