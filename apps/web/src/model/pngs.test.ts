import { describe, expect, it } from 'vitest';
import { loadModel } from './format';
import { detectPreset } from '../editor/rig/presets';
import { guessVisibility, HAIR, planPngs } from './pngs';
import { planPsd } from './psd';

describe('hair', () => {
  it('is guessed from names with hair words, even joined by _ or -, and swings', () => {
    for (const n of ['hair_front', 'Back Hair', 'bangs', 'fringe-left', 'ponytail2', 'Twintails', 'braid', 'ahoge', 'L_pigtail']) expect(HAIR.test(n)).toBe(true);
    for (const n of ['hairclip', 'chair', 'brows', 'body']) expect(HAIR.test(n)).toBe(false);
    const { model, guesses } = planPngs([{ name: 'hair_front.png', w: 5, h: 5 }, { name: 'body.png', w: 5, h: 5 }], 'x');
    expect(model.sprites.map(s => detectPreset(s)?.name)).toEqual(['none', 'hair']);
    expect(guesses).toContain('hair_front.png: swings like hair');
    const psd = planPsd({ width: 100, height: 100, children: [{ name: 'idle', children: [
      { name: 'Hair', children: [{ name: 'left', left: 0, top: 0, right: 10, bottom: 10 }] },
      { name: 'head', left: 0, top: 0, right: 10, bottom: 10 }, { name: 'bangs', left: 0, top: 0, right: 10, bottom: 10 },
    ] }] }, 'x');
    expect(psd.model.sprites.map(s => [s.id, detectPreset(s)?.name])).toEqual([['idle-hair-left', 'hair'], ['idle-head', 'none'], ['idle-bangs', 'hair']]);
  });
});

describe('planPngs', () => {
  it('stacks same-size layers as they are, in natural file-name order, and guesses mouths and eyes', () => {
    const img = (name: string) => ({ name, w: 800, h: 1000 });
    const { model, files, guesses, warnings } = planPngs([img('10 hair front.png'), img('2 body.png'), img('3 Mouth_Open.png'), img('4 mouth closed.png'), img('5 eyes.png'), img('6 blink.png')], 'Kit');
    expect(warnings).toEqual([]);
    expect(model.sprites.map(s => s.id)).toEqual(['2-body', '3-mouth_open', '4-mouth-closed', '5-eyes', '6-blink', '10-hair-front']);
    expect(model.sprites.map(s => s.z)).toEqual([0, 1, 2, 3, 4, 5]); // first = back
    expect(model.sprites.every(s => s.at[0] === 0 && s.at[1] === 0)).toBe(true);
    expect(files[0]).toBe('10-hair-front.png'); // in input order
    const by = Object.fromEntries(model.sprites.map(s => [s.id, s]));
    expect([by['3-mouth_open'].talk, by['4-mouth-closed'].talk, by['6-blink'].eyes, by['5-eyes'].eyes]).toEqual(['talking', 'quiet', 'closed', 'open']);
    expect(model.motion.talkBounce).toBe(30);
    expect(guesses.length).toBe(6); // and 10 hair front swings like hair
    expect(model.canvas).toEqual({ w: 800, h: 1000 });
    expect(loadModel(JSON.parse(JSON.stringify(model)))).toEqual(model);
  });

  it('centres images of different sizes and says so; refuses empty or huge input', () => {
    const { model, warnings } = planPngs([{ name: 'a.png', w: 100, h: 100 }, { name: 'b.webp', w: 300, h: 200 }], 'x');
    expect(model.sprites[0].at).toEqual([100, 50]);
    expect(model.sprites[1].images[0].src).toBe('b.webp');
    expect(warnings[0]).toMatch(/different sizes/);
    expect(model.motion.talkBounce).toBe(0);
    expect(() => planPngs([], 'x')).toThrow();
    expect(() => planPngs([{ name: 'a.png', w: 9000, h: 10 }], 'x')).toThrow(/9000/);
  });

  it('guesses only from clear names', () => {
    expect(guessVisibility('stalker.png')).toEqual({});
    expect(guessVisibility('eyes_closed.png')).toEqual({ eyes: 'closed' });
    expect(guessVisibility('MouthOpen.png')).toEqual({ talk: 'talking' });
    expect(guessVisibility('open-eyes.png')).toEqual({ eyes: 'open' });
  });

  it('pairs the classic two pictures: idle (or closed, or mouth) is the quiet one next to a talking one', () => {
    const { model, guesses } = planPngs([{ name: 'idle.png', w: 5, h: 5 }, { name: 'talking.png', w: 5, h: 5 }], 'x');
    expect(model.sprites.map(s => [s.id, s.talk])).toEqual([['idle', 'quiet'], ['talking', 'talking']]);
    expect(guesses).toContain('idle: shows only while quiet');
    expect(guesses.at(-1)).toMatch(/Mic menu: Hop when I start talking/);
  });

  it('stacks Photoshop\'s "Export Layers to Files" pictures as the layers were (it numbers the top one 0000)', () => {
    const names = ['Kyaru_0000_bangs.png', 'Kyaru_0001_face.png', 'Kyaru_0002_body.png'];
    const { model, files } = planPngs(names.map(name => ({ name, w: 9, h: 9 })), 'x');
    expect(model.sprites.map(s => [s.id, s.z])).toEqual([['body', 0], ['face', 1], ['bangs', 2]]);
    expect(files).toEqual(['bangs.png', 'face.png', 'body.png']);
  });

  it('keeps ids to 40 characters and gives names with no letters their place in the stack', () => {
    const long = (end: string) => ({ name: `Kyaru vtuber model 2026 commission final_${end}.png`, w: 5, h: 5 });
    const { model } = planPngs([long('mouth open'), long('mouth closed'), long('eyes')], 'x');
    expect(model.sprites.every(s => s.id.length <= 40)).toBe(true);
    expect(() => loadModel(JSON.parse(JSON.stringify(model)))).not.toThrow();
    expect(planPngs([{ name: '目.png', w: 5, h: 5 }, { name: '口.png', w: 5, h: 5 }], 'x').files.sort()).toEqual(['part-1.png', 'part-2.png']);
  });
});
