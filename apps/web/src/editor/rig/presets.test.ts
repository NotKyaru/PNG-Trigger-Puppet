import { describe, expect, it } from 'vitest';
import { newSprite } from '../../model/format';
import { applyPreset, detectPreset, maxAmount, PRESETS, presetPhysics, type PresetName } from './presets';

describe('moves-like presets', () => {
  it('a new sprite moves like nothing', () => {
    expect(detectPreset(newSprite('a', 'a.png', ['idle']))).toEqual({ name: 'none', amount: 1 });
  });

  it('applies and recognises a preset at any amount', () => {
    const s = newSprite('tail', 't.png', ['idle']);
    applyPreset(s, 'tail', 0.6);
    expect(s.drag).toBeCloseTo(0.51);
    expect(s.spring).toBe(0.25); // springiness doesn't scale
    expect(detectPreset(s)).toEqual({ name: 'tail', amount: 0.6 });
    applyPreset(s, 'hair', 1);
    expect(s.pin).toBe(true);
    expect(detectPreset(s)).toEqual({ name: 'hair', amount: 1 });
  });

  it('a newly picked hair, tail or cloth bends; a new amount keeps the bend; still parts never bend', () => {
    const s = newSprite('x', 'x.png', ['idle']);
    applyPreset(s, 'hair', 1);
    expect(s.bend).toBe(1);
    s.bend = 0.3; // set by hand
    applyPreset(s, 'hair', 0.5);
    expect(s.bend).toBe(0.3);
    applyPreset(s, 'chain', 1);
    expect(s.bend).toBeUndefined();
    applyPreset(s, 'cloth', 1);
    expect([s.bend, detectPreset(s)?.name]).toEqual([0.6, 'cloth']); // bend isn't part of what a preset is recognised by
    applyPreset(s, 'none', 1);
    expect(s.bend).toBeUndefined();
  });

  it('hand-tuned physics read as custom', () => {
    const s = newSprite('x', 'x.png', ['idle']);
    applyPreset(s, 'chain', 1);
    s.spring = 0.9;
    expect(detectPreset(s)).toBeNull();
  });

  it('follow-through never goes past 1', () => {
    expect(presetPhysics('tail', 2).drag).toBe(1);
  });

  it('every preset is recognised at every amount the slider offers', () => {
    for (const name of Object.keys(PRESETS) as PresetName[]) {
      if (name === 'none') continue;
      for (let a = 0.05; a <= maxAmount(name) + 1e-9; a += 0.05) {
        const s = newSprite('x', 'x.png', ['idle']);
        const amount = Math.round(a * 20) / 20;
        applyPreset(s, name, amount);
        expect(detectPreset(s), `${name} at ${amount}`).toEqual({ name, amount });
      }
    }
  });
});
