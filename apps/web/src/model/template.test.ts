import { readPsd, writePsd } from 'ag-psd';
import { describe, expect, it } from 'vitest';
import { PLACES, placeOf, setPlace, type Sizes } from './depth';
import { loadModel } from './format';
import { mergePsd, planPsd } from './psd';
import { templatePsd } from './template';

// The template, written and read back as a real PSD, then imported: the head already turns.
const imported = () => {
  const psd = readPsd(writePsd(templatePsd(), { generateThumbnail: false }), { useRawData: true, skipCompositeImageData: true, skipThumbnail: true });
  const plan = planPsd(psd, 'Template');
  const sizes: Sizes = {};
  plan.parts.forEach((p, i) => (sizes[plan.model.sprites[i].id] = [(p.layer.right ?? 0) - (p.layer.left ?? 0), (p.layer.bottom ?? 0) - (p.layer.top ?? 0)]));
  return { ...plan, sizes, get: (id: string) => plan.model.sprites.find(s => s.id === `idle-${id}`)! };
};

describe('the artist template', () => {
  it('imports with a head that turns, the face and hair on it at their depths, eyes and mouths set up', () => {
    const { model, sizes, get, warnings } = imported();
    const head = get('head');
    expect(head.turn).toEqual({ x: 15, y: 8, curve: 1 });
    const place = (id: string) => placeOf(model, get(id), head, sizes);
    expect(['back-hair', 'ears', 'blush', 'eyes-open', 'pupils', 'eyes-closed', 'mouth-closed', 'mouth-open', 'brows', 'bangs'].map(id => [id, place(id)])).toEqual([
      ['back-hair', 'back'], ['ears', 'level'], ['blush', 'face'], ['eyes-open', 'face'], ['pupils', 'face'], ['eyes-closed', 'face'],
      ['mouth-closed', 'face'], ['mouth-open', 'face'], ['brows', 'face'], ['bangs', 'front'],
    ]);
    expect(get('body').parent).toBeUndefined();
    expect([get('eyes-open').eyes, get('eyes-closed').eyes, get('mouth-open').talk, get('mouth-closed').talk]).toEqual(['open', 'closed', 'talking', 'quiet']);
    expect(get('eyes-closed').show).toEqual(['idle']); // hidden in the file, shown for the blink
    // pupils look around inside the eye whites, which clip them; brows lift by 3% of the head
    expect([get('pupils').parent, get('pupils').eyes, get('eyes-open').mask, get('pupils').look]).toEqual(['idle-eyes-open', 'open', true, { x: 26, y: 12 }]);
    expect(get('brows').brow).toBe(Math.round(0.03 * (sizes[head.id][0] + sizes[head.id][1]) / 2));
    expect(warnings).toEqual([]); // imported as it is, nothing to confirm
    expect(loadModel(JSON.parse(JSON.stringify(model)))).toEqual(model);
  });

  it('carries a flattened picture for file previews: the visible layers on white', () => {
    const { imageData } = templatePsd(), at = (x: number, y: number) => [...imageData!.data.slice((y * 2000 + x) * 4, (y * 2000 + x) * 4 + 4)];
    expect([imageData!.width, imageData!.height]).toEqual([2000, 2000]);
    expect(at(5, 5)).toEqual([255, 255, 255, 255]); // paper
    expect(at(1000, 950)).toEqual([0xf3, 0xd2, 0xbf, 255]); // the face's skin, between the blushes
    expect(at(1000, 1060)).toEqual(at(1000, 950)); // the open mouth is hidden: not in the picture
  });

  it('copied into idle, reload and aim groups, each pose\'s pupils go into its own eyes', () => {
    const t = templatePsd(), idle = t.children![0];
    const copy = (name: string) => ({ ...idle, name, children: idle.children!.map(l => ({ ...l })) });
    const psd = readPsd(writePsd({ ...t, children: [idle, copy('reload'), copy('aim')] }, { generateThumbnail: false }), { useRawData: true, skipCompositeImageData: true, skipThumbnail: true });
    const { model } = planPsd(psd, 'x');
    for (const pose of ['idle', 'reload', 'aim']) expect(model.sprites.find(s => s.id === `${pose}-pupils`)!.parent).toBe(`${pose}-eyes-open`);
    expect(() => loadModel(JSON.parse(JSON.stringify(model)))).not.toThrow();
  });
});

describe('where on the head', () => {
  it('moves parts on and off the head without moving their art, and reads fine-tuned depths as none', () => {
    const { model, sizes, get } = imported();
    const head = get('head'), body = get('body'), blush = get('blush');
    setPlace(model, blush, head, 'off', sizes);
    expect([blush.parent, blush.depth, placeOf(model, blush, head, sizes)]).toEqual([undefined, undefined, 'off']);
    const at = [...blush.at];
    setPlace(model, blush, head, 'front', sizes);
    expect([blush.parent, blush.at, placeOf(model, blush, head, sizes)]).toEqual([head.id, at, 'front']);
    expect(blush.depth).toBeCloseTo(PLACES.front * (sizes[head.id][0] + sizes[head.id][1]) / 2, -1);
    setPlace(model, body, head, 'face', sizes); // the body isn't on the head: it can go on it
    expect(body.parent).toBe(head.id);
    blush.depth = 40;
    expect(placeOf(model, blush, head, sizes)).toBe('');
  });
});

describe('a newer PSD', () => {
  it('puts new parts on the head the model already has, whatever it is called', () => {
    const { model, sizes, parts, warnings } = imported();
    const old = structuredClone(model);
    old.sprites = old.sprites.filter(s => s.id !== 'idle-eyes-open');
    for (const s of old.sprites) { if (s.id === 'idle-head') s.id = 'my-head'; if (s.parent === 'idle-head') s.parent = 'my-head'; }
    const merged = mergePsd(old, { model, parts, warnings }, sizes);
    expect(merged.added).toEqual(['idle-eyes-open']);
    expect(merged.model.sprites.find(s => s.id === 'idle-eyes-open')!.parent).toBe('my-head');
    expect(() => loadModel(JSON.parse(JSON.stringify(merged.model)))).not.toThrow();
  });
});
