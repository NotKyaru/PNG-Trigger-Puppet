import { describe, expect, it } from 'vitest';
import { loadModel } from './format';
import { planPngtuber } from './pngtuber';

// just enough of a PNG for its size: signature + IHDR width/height
const png = (w: number, h: number) => {
  const b = Buffer.alloc(33);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]).copy(b);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b.toString('base64');
};
const sprite = (id: number, path: string, more: Record<string, unknown> = {}) => ({
  type: 'sprite', identification: id, parentId: null, path: `user://avatar/${path}`, imageData: png(100, 50),
  pos: 'Vector2(0, 0)', offset: 'Vector2(0, 0)', zindex: 0, drag: 1, xFrq: 0, xAmp: 0, yFrq: 0, yAmp: 0, rotDrag: 0,
  showTalk: 0, showBlink: 0, rLimitMin: -180, rLimitMax: 180, costumeLayers: '[1, 1, 1, 1, 1, 1, 1, 1, 1, 1]',
  stretchAmount: 0, ignoreBounce: false, frames: 1, animSpeed: 0, clipped: false, toggle: 'null', ...more,
});

describe('planPngtuber', () => {
  it('turns a PNGTuber Plus save into a valid model: tree, places, talk and eyes, physics', () => {
    const { model, parts, warnings } = planPngtuber({
      0: sprite(11, 'body.png', { pos: 'Vector2(10, 20)', zindex: 0, drag: 5, xFrq: 0.1, xAmp: 6 }),
      1: sprite(22, 'head.png', { parentId: 11, pos: 'Vector2(0, -40)', offset: 'Vector2(5, 0)', zindex: 1, rotDrag: 0.5, rLimitMin: -20, rLimitMax: 10 }),
      2: sprite(33, 'mouth1.png', { parentId: 22, zindex: 2, showTalk: 1 }),
      3: sprite(44, 'mouth2.png', { parentId: 22, zindex: 2, showTalk: 2 }),
      4: sprite(55, 'eye-shut.png', { parentId: 22, zindex: 3, showBlink: 2, ignoreBounce: true, clipped: true }),
    }, 'Creature');
    expect(warnings).toEqual([]);
    expect(loadModel(JSON.parse(JSON.stringify(model)))).toEqual(model); // valid as saved
    expect(model.poses).toEqual(['idle']);
    expect(model.motion.talkBounce).toBe(30);
    const by = Object.fromEntries(model.sprites.map(s => [s.id, s]));
    expect(by.head.parent).toBe('body');
    expect(by['mouth1'].parent).toBe('head');
    // head node at (10, -20); its image is centred there, shifted by its offset
    const dx = by.head.at[0] - by.body.at[0], dy = by.head.at[1] - by.body.at[1];
    expect([dx, dy]).toEqual([5, -40]);
    expect(by.head.origin).toEqual([45, 25]);
    expect(by.body.at).toEqual([60, 100]); // 60 px of room around the art
    expect(model.canvas).toEqual({ w: 105 + 120, h: 90 + 120 });
    expect([by.mouth1.talk, by.mouth2.talk, by['eye-shut'].eyes]).toEqual(['quiet', 'talking', 'closed']);
    expect(by['eye-shut']).toMatchObject({ ignoreBounce: true, mask: true });
    expect(by.body.drag).toBeCloseTo(0.3, 1); // 1/5 of the way per frame: settles in ~75 ms
    expect(by.body.wobble.speed).toBeCloseTo(0.95, 2); // 0.1 rad per frame at 60 fps
    expect(by.head).toMatchObject({ rotDrag: 5, rotLimit: 20 });
    expect(model.sprites.map(s => s.z)).toEqual([0, 1, 2, 3, 4]);
    expect(parts.map(p => p.files)).toEqual([['body.png'], ['head.png'], ['mouth1.png'], ['mouth2.png'], ['eye-shut.png']]);
  });

  it('makes costumes poses with keys, cuts sprite sheets into drawings, and warns about what it leaves out', () => {
    const { model, parts, warnings } = planPngtuber({
      0: sprite(1, 'body.png'),
      1: sprite(2, 'hat.png', { parentId: 1, costumeLayers: '[0, 1, 1, 1, 1, 1, 1, 1, 1, 1]' }),
      2: sprite(3, 'fire.png', { frames: 4, animSpeed: 60, imageData: png(400, 50), toggle: 'F' }),
      3: sprite(4, 'old.png', { imageData: undefined }),
      4: sprite(5, 'on-old.png', { parentId: 4 }),
    }, 'Hats');
    expect(model.poses).toEqual(['idle', 'costume-2']); // costumes 3..10 look like 2
    expect(model.states.map(s => [s.id, s.mode, s.action])).toEqual([['costume-1', 'switch', 'costume-1'], ['costume-2', 'switch', 'costume-2'], ['idle', 'hold', undefined]]);
    const by = Object.fromEntries(model.sprites.map(s => [s.id, s]));
    expect(by.hat.show).toEqual(['costume-2']);
    expect(by.fire.images.map(d => d.src)).toEqual(['fire-1.png', 'fire-2.png', 'fire-3.png', 'fire-4.png']);
    expect(by.fire.fps).toBe(10);
    expect(by.fire.toggle).toBe('toggle-fire');
    expect(parts.find(p => p.id === 'fire')?.frames).toBe(4);
    expect(by['on-old'].parent).toBeUndefined(); // its parent was left out
    expect(warnings.join('\n')).toMatch(/old\.png.*left out/);
    // in the simple screens' words: the Keys menu, where costumes read Wear "<pose>"
    expect(warnings).toContain('Costumes become poses: pick a key for each in Keys (Wear "idle", Wear "costume-2"; PNGTuber Plus used the keys 1 to 0)');
    expect(warnings).toContain('fire showed and hid with "F": pick its key in Keys (Show/hide fire)');
    expect(loadModel(JSON.parse(JSON.stringify(model)))).toEqual(model);
  });

  it('keeps a wide sprite sheet whose frames fit, and ids to 40 characters', () => {
    const sheet = planPngtuber({ 0: sprite(1, 'body.png'), 1: sprite(2, 'blink.png', { frames: 10, imageData: png(10000, 1000), animSpeed: 30 }) }, 'x');
    expect(sheet.model.sprites.map(s => s.id)).toEqual(['body', 'blink']);
    const long = 'my_character_hair_front_strand_left_side_final.png';
    const twins = planPngtuber({ 0: sprite(1, 'a/' + long), 1: sprite(2, 'b/' + long), 2: sprite(3, '目.png') }, 'x');
    expect(twins.model.sprites.map(s => s.id.length <= 40)).toEqual([true, true, true]);
    expect(twins.model.sprites[2].id).toBe('part-3'); // no letters: its place in the file
    expect(() => loadModel(JSON.parse(JSON.stringify(twins.model)))).not.toThrow();
  });

  it('refuses files that are not PNGTuber Plus models', () => {
    expect(() => planPngtuber([], 'x')).toThrow(/Not a PNGTuber Plus model/);
    expect(() => planPngtuber({ a: 1 }, 'x')).toThrow(/no sprites/);
  });
});
