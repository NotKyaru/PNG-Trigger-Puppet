import { describe, expect, it } from 'vitest';
import { meddy } from '../../test/meddy';
import { addCostume, loadModel } from '../../model/format';
import { applyPreset, detectPreset, PRESETS, type PresetName } from '../rig/presets';
import { actionName, calibrate, HOP, leanAmount, leanOf, partName, partType, pickOf, plainProblem, LEAN, setPartType, setShowWhen, showWhen, strengths, toFront, tryActions, twinsOf } from './words';
import type { Model } from '../../model/format';

describe('part types (the Guide)', () => {
  it('sets a part to each type and reads it back, keeping the file valid', () => {
    const m = demo();
    const s = m.sprites[0];
    for (const t of ['none', 'hair', 'tail', 'chain', 'cloth', 'bouncy', 'wobble', 'talking', 'quiet', 'open', 'closed', 'shooting'] as const) {
      setPartType(s, t);
      expect(partType(s)).toBe(t);
    }
    valid(m);
  });

  it('a mouth stops swinging; a mover stops being a mouth; strength is kept', () => {
    const s = demo().sprites[0];
    applyPreset(s, 'hair', 1.5);
    setPartType(s, 'talking');
    expect([s.talk, s.drag, s.pin]).toEqual(['talking', 0, false]);
    setPartType(s, 'hair');
    expect(s.talk).toBeUndefined();
    applyPreset(s, 'hair', 0.5);
    setPartType(s, 'hair');
    expect(s.drag).toBeCloseTo(0.35);
  });

  it("doesn't name parts that were fine-tuned or mixed", () => {
    const s = demo().sprites[0];
    s.drag = 0.123;
    expect(partType(s)).toBe('');
    setPartType(s, 'bouncy');
    s.talk = 'talking';
    expect(partType(s)).toBe('');
  });
});

const demo = () => loadModel(meddy());
const valid = (m: ReturnType<typeof demo>) => expect(loadModel(JSON.parse(JSON.stringify(m)))).toEqual(m);

describe('simple screen words', () => {
  it('names actions in plain words', () => {
    const m = demo();
    addCostume(m, 'aim');
    expect(actionName(m, 'fire')).toBe('Shoot');
    expect(actionName(m, 'costume-aim')).toBe('Wear "aim"');
    expect(actionName(m, 'big_wave')).toBe('Big wave');
  });

  it('offers a Try it button per action, held ones as held', () => {
    const t = tryActions(demo());
    expect(t).toContainEqual({ action: 'reload', hold: false });
    expect(t).toContainEqual({ action: 'aim', hold: true });
    expect(t).toContainEqual({ action: 'fire', hold: true });
    expect(new Set(t.map(x => x.action)).size).toBe(t.length);
  });

  it('sets when a part shows as one choice, clearing the others', () => {
    const m = demo();
    const s = m.sprites[0];
    expect(showWhen(s)).toBe('always');
    setShowWhen(s, 'talking');
    expect([s.talk, showWhen(s)]).toEqual(['talking', 'talking']);
    setShowWhen(s, 'closed');
    expect([s.talk, s.eyes, showWhen(s)]).toEqual([undefined, 'closed', 'closed']);
    setShowWhen(s, 'shooting');
    expect([s.eyes, s.while, showWhen(s)]).toEqual([undefined, 'fire', 'shooting']);
    s.talk = 'quiet';
    expect(showWhen(s)).toBe('other');
    setShowWhen(s, 'always');
    expect([s.talk, s.eyes, s.while]).toEqual([undefined, undefined, undefined]);
    valid(m);
  });

  it('brings a part to the front or the back', () => {
    const m = demo();
    const id = m.sprites[0].id;
    toFront(m, id, true);
    expect(m.sprites.every(s => s.id === id || s.z < m.sprites[0].z)).toBe(true);
    toFront(m, id, false);
    expect(m.sprites.every(s => s.id === id || s.z > m.sprites[0].z)).toBe(true);
    valid(m);
  });

  it('recognises the lean choices and leaves hand-tuned values unpicked', () => {
    expect(pickOf(LEAN, leanAmount({ x: 40, y: 25, rot: 3 }))).toBe('normal');
    expect(pickOf(LEAN, leanAmount(leanOf(LEAN.lot)))).toBe('lot');
    expect(pickOf(LEAN, leanAmount({ x: 40, y: 10, rot: 3 }))).toBe('');
  });

  it('lights the strength just picked, even where Strong is capped (hair, tail)', () => {
    for (const name of Object.keys(PRESETS) as PresetName[]) {
      if (name === 'none') continue;
      const choices = strengths(name);
      for (const v of ['gentle', 'normal', 'strong'] as const) {
        const s = demo().sprites[0];
        applyPreset(s, name, choices[v]);
        expect(pickOf(choices, detectPreset(s)!.amount, 0.03), `${name} ${v}`).toBe(v);
      }
    }
  });

  it("picks imported models' hop, and says parts, not sprites", () => {
    expect(pickOf(HOP, 30)).toBe('lot');
    expect(plainProblem('sprite 2: another sprite already has this id; sprites map')).toBe('part 2: another part already has this id; parts map');
  });
});

describe('part names (multi-pose PSDs, numbered pictures)', () => {
  const model = (ids: string[], poses = ['idle', 'reload', 'aim', 'aim-2']) => ({ poses, sprites: ids.map(id => ({ id })) }) as unknown as Model;

  it('shows a part without its pose or number in front', () => {
    const m = model([]);
    expect(['idle-head', '07-hair', '06-mouth_closed', 'aim-ponytail', 'aim-2-back-hair', 'idle', 'Body'].map(id => partName(m, id)))
      .toEqual(['Head', 'Hair', 'Mouth closed', 'Ponytail', 'Back hair', 'Idle', 'Body']);
  });

  it('finds the same part in the other poses only', () => {
    const m = model(['idle-ponytail', 'reload-ponytail', 'aim-ponytail', 'idle-ponytail-2', 'aim-2-ponytail', 'ponytail', 'idle-hair']);
    expect(twinsOf(m, 'idle-ponytail').map(s => s.id)).toEqual(['reload-ponytail', 'aim-ponytail', 'aim-2-ponytail']);
    expect(twinsOf(m, 'idle-hair')).toEqual([]);
    expect(twinsOf(m, 'ponytail')).toEqual([]);
  });
});

describe('microphone setup', () => {
  it('puts the line between the room and the voice, nearer the room', () => {
    const quiet = Array.from({ length: 60 }, (_, i) => 10 + (i % 10)); // 10..19
    const talk = [...Array(20).fill(5), ...Array.from({ length: 60 }, (_, i) => 60 + (i % 10))]; // pauses + 60..69
    const line = calibrate(quiet, talk)!;
    expect(line).toBeGreaterThan(19);
    expect(line).toBeLessThan(45);
  });

  it('gives up when talking is no louder than the room', () => {
    expect(calibrate([30, 32, 31], [33, 34, 30])).toBeNull();
    expect(calibrate([10], [])).toBeNull();
  });
});

describe('the head (Guide)', () => {
  it('pupils close with the eyes and look around; brows show always and lift; other types drop both', () => {
    const s = demo().sprites[0];
    setPartType(s, 'pupils');
    expect([partType(s), s.eyes, s.look]).toEqual(['pupils', 'open', { x: 8, y: 4 }]);
    setPartType(s, 'brows');
    expect([partType(s), s.eyes, s.look, s.brow]).toEqual(['brows', undefined, undefined, 12]);
    setPartType(s, 'open');
    expect([partType(s), s.brow]).toEqual(['open', undefined]);
  });

  it('is a still part that turns; any other type stops it turning', () => {
    const s = demo().sprites[0];
    setPartType(s, 'head');
    expect([partType(s), s.turn, s.drag]).toEqual(['head', { x: 15, y: 8, curve: 1 }, 0]);
    setPartType(s, 'hair');
    expect([partType(s), s.turn]).toEqual(['hair', undefined]);
  });
});
