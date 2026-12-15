import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { meddy, meddy2 } from '../test/meddy';
import { addCostume, addStandardStates, FormatError, loadModel, loadProfile, newSprite, unboundActions } from './format';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const demo = () => meddy();
const defaultProfile = () => read('../../../../profiles/default.json');
const problems = (fn: () => unknown) => {
  try { fn(); } catch (e) { if (e instanceof FormatError) return e.problems.join('\n'); throw e; }
  return '';
};
const v2 = (extra: Record<string, unknown> = {}) => ({
  format: 'png-trigger-puppet/model', version: 3, poses: ['idle', 'aim'],
  sprites: [{ id: 'body', images: [{ src: 'body.png' }] }, { id: 'head', images: [{ src: 'head.png' }], parent: 'body' }],
  states: [{ id: 'idle', pose: 'idle' }],
  ...extra,
});

describe('loadModel', () => {
  it('loads the Meddy test model', () => {
    const m = loadModel(demo());
    expect(m.version).toBe(4); // a version 3 file, saved as 4
    expect(m.name).toBe('Meddy rig test');
    expect(m.poses).toEqual(['idle', 'reload', 'aim']);
    expect(m.states.map(s => s.id)).toEqual(['reload', 'aim', 'hipfire', 'idle']);
    expect(m.states[0]).toMatchObject({ mode: 'press', durationMs: 1500, bob: true });
    expect(loadModel(JSON.parse(JSON.stringify(m)))).toEqual(m); // saving and loading again changes nothing
  });

  it('fills defaults for optional fields', () => {
    const m = loadModel(v2());
    expect(m.name).toBe('Untitled model');
    expect(m.mirror).toBe(false);
    expect(m.canvas).toBeUndefined();
    expect(m.sprites[0]).toEqual(newSprite('body', 'body.png', ['idle', 'aim'])); // no "show": every pose
    expect(m.sprites[1].parent).toBe('body');
    expect(m.states[0]).toEqual({ id: 'idle', pose: 'idle', mode: 'hold', durationMs: 1000, lingerMs: 0, recoil: false, bob: false, lean: 0 });
    expect(m.motion).toEqual({ aimReturn: 4, smooth: 0, talkBounce: 0, lean: { x: 40, y: 25, rot: 3 }, lively: 1, softBlink: false });
  });

  it('refuses files that are not models', () => {
    expect(problems(() => loadModel({ format: 'something-else' }))).toMatch(/Not a PNG-Trigger Puppet model/);
    expect(problems(() => loadModel(null))).toMatch(/Not a PNG-Trigger Puppet model/);
  });

  it('opens a model saved by 2.0, and saving it again keeps every setting', () => {
    // a later format may add settings, but must never drop or change what a 2.0 model says
    const saved = meddy2(), again = JSON.parse(JSON.stringify(loadModel(meddy2())));
    expect(again).toMatchObject({ ...saved, version: again.version });
  });

  it('reads versions 3 and 4, and refuses others with a clear message', () => {
    expect(loadModel({ ...demo(), version: 4 }).version).toBe(4);
    expect(problems(() => loadModel({ ...demo(), version: 5 }))).toBe('This model was made with a newer PNG-Trigger Puppet: update the app to open it');
    expect(problems(() => loadModel({ ...demo(), version: 2 }))).toMatch(/format version 2: this PNG-Trigger Puppet reads version 3 and 4/);
    expect(problems(() => loadModel({ ...demo(), version: '3' }))).toBe('This model\'s format "version" must be a number, like 4');
    expect(problems(() => loadModel({ ...demo(), version: undefined }))).toMatch(/"version" must be a number/);
    expect(problems(() => loadProfile({ ...defaultProfile(), version: 2 }))).toMatch(/newer PNG-Trigger Puppet/);
  });

  it('refuses more than 1000 parts before looking at each', () => {
    const sprites = Array.from({ length: 1001 }, (_, i) => ({ id: 's' + i, images: [{ src: 'a.png' }], ...(i ? { parent: 's' + (i - 1) } : {}) }));
    expect(problems(() => loadModel(v2({ sprites })))).toBe('The model has 1001 parts: the most is 1000');
    expect(() => loadModel(v2({ sprites: sprites.slice(0, 1000) }))).not.toThrow(); // a 1000-deep chain still loads
  });

  it('lists every problem with where it is', () => {
    const bad = demo();
    bad.states.push({ id: 'aim', pose: 'nope' });
    bad.sprites[0].images[0].src = '../../secret.png';
    bad.sprites[2].origin = [1];
    const p = problems(() => loadModel(bad));
    expect(p).toMatch(/another state already has this id/);
    expect(p).toMatch(/pose "nope" doesn't exist/);
    expect(p).toMatch(/sprite 1 "skirt-shadow": "images" must list 1 to 64 drawings/);
    expect(p).toMatch(/"origin" must be \[x, y\]/);
  });

  it('checks drawings and the drawing keys switch to', () => {
    const two = [{ id: 'hand', images: [{ src: 'open.png' }, { src: 'shut.png', dx: 4, dy: -2 }] }];
    const keyed = (img: unknown) => v2({ sprites: two, states: [{ id: 'idle', pose: 'idle', keys: { hand: [{ t: 100, img }] } }] });
    const m = loadModel(keyed(1));
    expect(m.sprites[0].images[1]).toEqual({ src: 'shut.png', dx: 4, dy: -2 });
    expect(m.states[0].keys!.hand[0]).toEqual({ t: 100, x: 0, y: 0, rot: 0, a: 1, img: 1 });
    expect(problems(() => loadModel(keyed(2)))).toMatch(/"img" must be a drawing number from 0 to 1/);
    expect(problems(() => loadModel(v2({ sprites: [{ id: 'a', images: [] }] })))).toMatch(/"images" must list/);
    expect(problems(() => loadModel(v2({ sprites: [{ id: 'a', images: ['a.png'] }] })))).toMatch(/"images" must list/);
  });

  it('reads blinking parts and idle extras', () => {
    const m = loadModel(v2({ sprites: [{ id: 'eyes', images: [{ src: 'open.png' }, { src: 'shut.png' }], blink: true }], states: [{ id: 'look', pose: 'idle', every: 8 }, { id: 'idle', pose: 'idle' }] }));
    expect(m.sprites[0].blink).toBe(true);
    expect(m.states[0].every).toBe(8);
    expect(m.states[1].every).toBeUndefined();
    expect(problems(() => loadModel(v2({ states: [{ id: 'x', pose: 'idle', action: 'aim', every: 8 }] })))).toMatch(/can't have an "action"/);
    expect(problems(() => loadModel(v2({ states: [{ id: 'x', pose: 'idle', every: 0 }] })))).toMatch(/"every" must be a number from 1/);
  });

  it('reads talk and eye visibility and costumes', () => {
    const m = loadModel(v2({
      sprites: [{ id: 'body', images: [{ src: 'body.png' }], talk: 'talking', eyes: 'closed' }],
      states: [{ id: 'c2', pose: 'aim', action: 'c2', mode: 'switch' }, { id: 'idle', pose: 'idle' }],
      motion: { talkBounce: 30 },
    }));
    expect(m.sprites[0]).toMatchObject({ talk: 'talking', eyes: 'closed' });
    expect(m.states[0].mode).toBe('switch');
    expect(m.motion.talkBounce).toBe(30);
    const bad = problems(() => loadModel(v2({
      sprites: [{ id: 'body', images: [{ src: 'body.png' }], talk: 'loud', eyes: 1 }],
      states: [{ id: 'c2', pose: 'aim', mode: 'switch' }],
    })));
    expect(bad).toContain('"talk" must be "talking" or "quiet"');
    expect(bad).toContain('"eyes" must be "open" or "closed"');
    expect(bad).toContain('a costume ("switch") needs an "action"');
  });

  it('reads 3D turns and depth, which are optional', () => {
    const m = loadModel(v2({ sprites: [{ id: 'head', images: [{ src: 'head.png' }], turn: { x: 12 } }, { id: 'eye', images: [{ src: 'eye.png' }], parent: 'head', depth: 40 }] }));
    expect(m.sprites[0].turn).toEqual({ x: 12, y: 8 });
    expect(m.sprites[1].depth).toBe(40);
    expect(loadModel(v2()).sprites[0]).not.toHaveProperty('turn');
    const bad = problems(() => loadModel(v2({ sprites: [{ id: 'a', images: [{ src: 'a.png' }], turn: 5, depth: 'far' }] })));
    expect(bad).toContain('"turn" must be {x, y} in degrees');
    expect(bad).toContain('"depth" must be a number');
  });

  it('reads pupils and brows, which are optional', () => {
    const m = loadModel(v2({ sprites: [{ id: 'eye', images: [{ src: 'e.png' }], look: { x: 6 } }, { id: 'brow', images: [{ src: 'b.png' }], brow: 9 }] }));
    expect([m.sprites[0].look, m.sprites[1].brow, m.sprites[0].brow, m.sprites[1].look]).toEqual([{ x: 6, y: 4 }, 9, undefined, undefined]);
    expect(problems(() => loadModel(v2({ sprites: [{ id: 'eye', images: [{ src: 'e.png' }], look: 5 }] })))).toContain('sprite 1 "eye": "look" must be {x, y} in px');
  });

  it('reads bends and round heads, which are optional', () => {
    const m = loadModel(v2({ sprites: [{ id: 'hair', images: [{ src: 'h.png' }], bend: 0.8 }, { id: 'head', images: [{ src: 'f.png' }], turn: { x: 20, curve: 0.5 } }] }));
    expect([m.sprites[0].bend, m.sprites[1].turn, m.sprites[1].bend, m.sprites[0].turn]).toEqual([0.8, { x: 20, y: 8, curve: 0.5 }, undefined, undefined]);
    expect(problems(() => loadModel(v2({ sprites: [{ id: 'hair', images: [{ src: 'h.png' }], bend: 2 }] })))).toContain('sprite 1 "hair": "bend" must be a number from 0 to 1');
  });

  it('reads liveliness and soft blink', () => {
    expect(loadModel(v2({ motion: { lively: 1.6, softBlink: true } })).motion).toMatchObject({ lively: 1.6, softBlink: true });
    expect(problems(() => loadModel(v2({ motion: { lively: 3 } })))).toContain('motion "lively" must be a number from 0 to 2');
  });

  it('checks the sprite tree', () => {
    const tree = (sprites: object[]) => problems(() => loadModel(v2({ sprites })));
    expect(tree([{ id: 'a', images: [{ src: 'a.png' }], parent: 'ghost' }])).toMatch(/parent "ghost" doesn't exist/);
    expect(tree([{ id: 'a', images: [{ src: 'a.png' }], parent: 'a' }])).toMatch(/can't be its own parent/);
    expect(tree([{ id: 'a', images: [{ src: 'a.png' }], parent: 'b' }, { id: 'b', images: [{ src: 'b.png' }], parent: 'a' }])).toMatch(/loop back/);
    expect(tree([{ id: 'a', images: [{ src: 'a.png' }] }, { id: 'a', images: [{ src: 'b.png' }] }])).toMatch(/another sprite already has this id/);
    expect(tree([{ id: 'a', images: [{ src: 'a.png' }], show: ['crouch'] }])).toMatch(/pose "crouch", which doesn't exist/);
    expect(tree([{ id: 'a', images: [{ src: 'a.png' }], drag: 2 }])).toMatch(/"drag" must be a number from 0 to 1/);
    expect(tree([{ id: 'a', images: [{ src: 'a.png' }], toggle: 'has space' }])).toMatch(/"toggle" may use letters/);
    expect(problems(() => loadModel(v2({ canvas: { w: 0, h: 10 } })))).toMatch(/"canvas" must be/);
  });
});

describe('loadProfile', () => {
  it('loads the default profile', () => {
    expect(loadProfile(defaultProfile()).keys).toEqual({ reload: 82, aim: 2, fire: 1 });
  });

  it('has the microphone off unless turned on, and checks its threshold', () => {
    expect(loadProfile(defaultProfile()).mic).toEqual({ on: false, threshold: 50 });
    expect(loadProfile({ ...defaultProfile(), mic: { on: true, threshold: 30 } }).mic).toEqual({ on: true, threshold: 30 });
    expect(problems(() => loadProfile({ ...defaultProfile(), mic: { on: true, threshold: 300 } }))).toContain('threshold');
  });

  it('refuses invalid key codes', () => {
    expect(problems(() => loadProfile({ ...defaultProfile(), keys: { fire: 999 } }))).toMatch(/key "fire" must be a key code/);
  });
});

describe('unboundActions', () => {
  it('finds actions the model uses that have no key, including sprite hotkeys', () => {
    const m = loadModel(demo());
    m.states.unshift({ id: 'crouch', pose: 'idle', action: 'crouch', mode: 'hold', durationMs: 0, lingerMs: 0, recoil: false, bob: false, lean: 0 });
    m.sprites[0].toggle = 'glasses';
    m.sprites[1].while = 'fire';
    expect(unboundActions(m, loadProfile(defaultProfile()))).toEqual(['crouch', 'glasses']);
  });
});

describe('addStandardStates', () => {
  it('adds the usual aim rules above the fallback, once', () => {
    const m = loadModel(v2());
    addStandardStates(m, 'aim');
    addStandardStates(m, 'aim');
    addStandardStates(m, 'crouch'); // not a usual pose: nothing
    expect(m.states.map(s => s.id)).toEqual(['aim', 'hipfire', 'idle']);
    expect(() => loadModel(JSON.parse(JSON.stringify(m)))).not.toThrow();
  });
});

describe('addCostume', () => {
  it('adds a costume key for the pose and one to switch back, above the idle extras, once', () => {
    const m = loadModel(demo());
    m.poses.push('maid');
    m.states.splice(m.states.length - 1, 0, { id: 'glance', pose: 'idle', mode: 'press', every: 10, durationMs: 1000, lingerMs: 0, recoil: false, bob: false, lean: 0.35 });
    addCostume(m, 'maid');
    addCostume(m, 'maid');
    expect(m.states.map(s => s.id)).toEqual(['reload', 'aim', 'hipfire', 'costume-idle', 'costume-maid', 'glance', 'idle']);
    expect(m.states[4]).toMatchObject({ pose: 'maid', action: 'costume-maid', mode: 'switch' });
    expect(loadModel(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });
});
