import { describe, expect, it } from 'vitest';
import { loadModel, type Model } from '../../model/format';
import { meddy } from '../../test/meddy';
import { absorbPart, freeFileName, freeId, isWithin, removeDrawing, removeKey, removeSprite, moveKeys, renameSprite, rows, setKey, setParent } from './tree';

const model = (): Model => loadModel({
  format: 'png-trigger-puppet/model', version: 3, poses: ['idle'], states: [{ id: 'idle', pose: 'idle' }],
  sprites: [
    { id: 'body', images: [{ src: 'body.png' }], z: 0 },
    { id: 'head', images: [{ src: 'head.png' }], parent: 'body', z: 3 },
    { id: 'tail', images: [{ src: 'tail.png' }], parent: 'body', z: -2 },
    { id: 'hat', images: [{ src: 'hat.png' }], parent: 'head', z: 4 },
    { id: 'bg', images: [{ src: 'bg.png' }], z: -5 },
  ],
});
const tree = (m: Model) => rows(m).map(r => '  '.repeat(r.depth) + r.sprite.id);

describe('sprite tree', () => {
  it('lists parents before children, front-most first', () => {
    expect(tree(model())).toEqual(['body', '  head', '    hat', '  tail', 'bg']);
  });

  it('reparents, but never into a loop', () => {
    const m = model();
    expect(setParent(m, 'body', 'hat')).toBe(false); // hat is inside body
    expect(setParent(m, 'tail', 'head')).toBe(true);
    expect(setParent(m, 'hat', '')).toBe(true);
    expect(tree(m)).toEqual(['hat', 'body', '  head', '    tail', 'bg']);
    expect(isWithin(m, 'tail', 'body')).toBe(true);
  });

  it('removing a sprite moves its children up', () => {
    const m = model();
    removeSprite(m, 'head');
    expect(tree(m)).toEqual(['body', '  hat', '  tail', 'bg']);
    expect(() => loadModel(JSON.parse(JSON.stringify(m)))).not.toThrow();
  });

  it('renames a sprite and its children follow', () => {
    const m = model();
    expect(renameSprite(m, 'head', 'tail')).toBe(false); // taken
    expect(renameSprite(m, 'head', 'has space')).toBe(false);
    expect(renameSprite(m, 'head', 'face')).toBe(true);
    expect(m.sprites.find(s => s.id === 'hat')!.parent).toBe('face');
  });

  it('edits keys, and keys follow renames and removals', () => {
    const m = model(), st = m.states[0], base = { t: 0, x: 0, y: 0, rot: 0, a: 1 };
    setKey(st, 'head', 300, { x: 5 }, base);
    setKey(st, 'head', 100, { rot: 2 }, base);
    setKey(st, 'head', 300, { y: 7 }, base); // same time: updates that key
    expect(st.keys!.head).toEqual([{ ...base, t: 100, rot: 2 }, { ...base, t: 300, x: 5, y: 7 }]);
    renameSprite(m, 'head', 'face');
    expect(Object.keys(st.keys!)).toEqual(['face']);
    expect(() => loadModel(JSON.parse(JSON.stringify(m)))).not.toThrow();
    removeKey(st, 'face', 100);
    expect(st.keys!.face.map(k => k.t)).toEqual([300]);
    removeSprite(m, 'face');
    expect(st.keys).toEqual({});
    removeKey(st, 'face', 300); // nothing left: no error
    expect(() => loadModel({ ...JSON.parse(JSON.stringify(m)), states: [{ ...st, keys: { ghost: [base] } }] })).toThrow(/ghost/);
  });

  it('makes free ids from file names', () => {
    const m = model();
    expect(freeId(m, 'Hair Front.png')).toBe('hair-front');
    expect(freeId(m, 'head.png')).toBe('head-2');
  });

  it('gives an upload a file name no drawing uses, ignoring case', () => {
    const m = model();
    m.sprites[0].images[0].src = 'eye.png';
    m.sprites[1].images[0].src = 'Eye-2.png';
    expect(freeFileName(m, 'mouth.png')).toBe('mouth.png');
    expect(freeFileName(m, 'EYE.png')).toBe('EYE-3.png');
  });
});

describe('drawings', () => {
  it('a new key switches drawings only when asked to', () => {
    const m = model();
    setKey(m.states[0], 'body', 100, { x: 5 }, { t: 0, x: 0, y: 0, rot: 0, a: 1, img: 1 });
    expect(m.states[0].keys!.body[0]).toEqual({ t: 100, x: 5, y: 0, rot: 0, a: 1 });
  });

  it('removing a drawing fixes the keys that switch drawings', () => {
    const m = model();
    m.sprites[0].images.push({ src: 'b.png', dx: 0, dy: 0 }, { src: 'c.png', dx: 0, dy: 0 });
    m.states[0].keys = { body: [{ t: 0, x: 0, y: 0, rot: 0, a: 1, img: 1 }, { t: 9, x: 0, y: 0, rot: 0, a: 1, img: 2 }] };
    removeDrawing(m, 'body', 1);
    expect(m.sprites[0].images.map(d => d.src)).toEqual(['body.png', 'c.png']);
    expect(m.states[0].keys.body.map(k => k.img)).toEqual([undefined, 1]);
  });

  it('a part can become another part\'s drawing, staying where it is', () => {
    const m = model();
    m.sprites.find(s => s.id === 'head')!.at = [30, 40];
    expect(absorbPart(m, 'tail', 'head')).toBe(true);
    const tail = m.sprites.find(s => s.id === 'tail')!;
    expect(tail.images[1]).toEqual({ src: 'head.png', dx: 30, dy: 40 });
    expect(m.sprites.find(s => s.id === 'hat')!.parent).toBe('body'); // head's child moved up
    expect(absorbPart(m, 'tail', 'tail')).toBe(false);
  });

  it('a part with its own size or poses is not merged: they would be lost', () => {
    const m = loadModel(meddy());
    const before = JSON.stringify(m);
    expect(absorbPart(m, 'body', 'aim-sketch')).toBe(false); // scale 2.09 vs 1, and shows in aim where body doesn't
    expect(JSON.stringify(m)).toBe(before);
    const sketch = m.sprites.find(s => s.id === 'aim-sketch')!;
    sketch.scale = 1;
    expect(absorbPart(m, 'body', 'aim-sketch')).toBe(false); // still the aim pose
    m.sprites.find(s => s.id === 'body')!.show.push('aim');
    expect(absorbPart(m, 'body', 'aim-sketch')).toBe(true);
  });
});

describe('moveKeys', () => {
  it('moves picked keys together; a moved key replaces one at its new time; nothing goes below 0', () => {
    const st = { id: 's', pose: 'idle', mode: 'hold' as const, durationMs: 1000, lingerMs: 0, recoil: false, bob: false, lean: 0,
      keys: { a: [0, 200, 400].map(t => ({ t, x: t, y: 0, rot: 0, a: 1 })), b: [{ t: 200, x: 9, y: 0, rot: 0, a: 1 }] } };
    const picks = moveKeys(st, [{ id: 'a', t: 200 }, { id: 'b', t: 200 }], 200);
    expect(picks).toEqual([{ id: 'a', t: 400 }, { id: 'b', t: 400 }]);
    expect(st.keys.a.map(k => [k.t, k.x])).toEqual([[0, 0], [400, 200]]);
    expect(st.keys.b.map(k => k.t)).toEqual([400]);
    moveKeys(st, [{ id: 'a', t: 400 }, { id: 'b', t: 400 }], -1000);
    expect(st.keys.a.map(k => k.t)).toEqual([0]); // the one at 0 was replaced
    expect(st.keys.b.map(k => k.t)).toEqual([0]);
  });
});
