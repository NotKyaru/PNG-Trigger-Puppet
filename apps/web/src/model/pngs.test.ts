import { describe, expect, it } from 'vitest';
import { loadModel } from './format';
import { guessVisibility, planPngs } from './pngs';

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
    expect(guesses.length).toBe(5);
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
});
