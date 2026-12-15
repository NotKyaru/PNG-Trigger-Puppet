import { describe, expect, it } from 'vitest';
import { meddy } from '../test/meddy';
import { addCostume, loadModel } from '../model/format';
import { addRule, costumesOf, fieldNumber, keyClash, kindOf, moveState, removePose, removeState, renamePose, setCostume, setKind, unusedActions } from './rules';

const demo = () => loadModel(meddy());
const valid = (m: ReturnType<typeof demo>) => expect(loadModel(JSON.parse(JSON.stringify(m)))).toEqual(m);

describe('poses & rules', () => {
  it('renames a pose in parts, rules and costume picks', () => {
    const m = demo();
    m.states.find(s => s.id === 'aim')!.costumes = {};
    addCostume(m, 'reload');
    m.states.find(s => s.id === 'aim')!.costumes = { 'costume-reload': 'reload' };
    expect(renamePose(m, 'reload', 'reloading')).toBe(true);
    expect(m.poses).toContain('reloading');
    expect(m.states.find(s => s.id === 'reload')!.pose).toBe('reloading');
    expect(m.states.find(s => s.id === 'aim')!.costumes).toEqual({ 'costume-reload': 'reloading' });
    expect(m.sprites.some(s => s.show.includes('reloading'))).toBe(true);
    expect(renamePose(m, 'aim', 'idle')).toBe(false); // taken
    valid(m);
  });

  it('deletes a pose with its rules, but never the fallback pose or the last one', () => {
    const m = demo();
    expect(removePose(m, 'idle')).toMatch(/nothing else/);
    expect(removePose(m, 'aim')).toBeNull();
    expect(m.states.map(s => s.id)).toEqual(['reload', 'idle']);
    expect(m.sprites.every(s => !s.show.includes('aim'))).toBe(true);
    valid(m);
  });

  it('turns costumes on and off; the default look goes with the last one', () => {
    const m = demo();
    setCostume(m, 'aim', true);
    expect(costumesOf(m).map(s => s.pose)).toEqual(['aim']);
    expect(m.states.filter(s => kindOf(s) === 'costume').length).toBe(2);
    m.states.find(s => s.id === 'reload')!.costumes = { [costumesOf(m)[0].id]: 'aim' };
    setCostume(m, 'aim', false);
    expect(m.states.some(s => s.mode === 'switch')).toBe(false);
    expect(m.states.find(s => s.id === 'reload')!.costumes).toBeUndefined();
    valid(m);
  });

  it('adds, moves, retypes and deletes rules', () => {
    const m = demo();
    const r = addRule(m, 'aim');
    expect(m.states.map(s => s.id)).toEqual(['reload', 'aim', 'hipfire', r.id, 'idle']);
    moveState(m, r.id, 0);
    expect(m.states[0].id).toBe(r.id);
    setKind(m, r, 'extra');
    expect(r).toMatchObject({ mode: 'press', every: 10 });
    expect(r.action).toBeUndefined();
    setKind(m, r, 'costume');
    expect(r).toMatchObject({ mode: 'switch', action: r.id });
    expect(r.every).toBeUndefined();
    valid(m);
    expect(removeState(m, 'idle')).toMatch(/needs one/);
    expect(removeState(m, r.id)).toBeNull();
    valid(m);
  });

  it('never leaves a model without its fallback or without rules', () => {
    const m = demo();
    const idle = m.states.find(s => s.id === 'idle')!;
    expect(setKind(m, idle, 'hold')).toMatch(/needs one/);
    expect(kindOf(idle)).toBe('fallback');
    for (const id of ['reload', 'aim', 'hipfire']) expect(removeState(m, id)).toBeNull();
    expect(removeState(m, 'idle')).toMatch(/needs one/);
    m.states = [{ ...m.states[0], id: 'only', action: 'only' }]; // a model without a fallback
    expect(removeState(m, 'only')).toMatch(/at least one rule/);
    expect(removePose(m, 'idle')).toMatch(/at least one rule/);
    expect(m.states.length).toBe(1);
  });

  it('a costume left alone goes, with the default look\'s', () => {
    for (const drop of [(m: ReturnType<typeof demo>) => removePose(m, 'aim'), (m: ReturnType<typeof demo>) => removeState(m, costumesOf(m)[0].id)]) {
      const m = demo();
      setCostume(m, 'aim', true);
      m.states.find(s => s.id === 'reload')!.costumes = { [costumesOf(m)[0].id]: 'aim' };
      expect(drop(m)).toBeNull();
      expect(m.states.some(s => s.mode === 'switch')).toBe(false);
      valid(m);
    }
    const m = demo();
    setCostume(m, 'aim', true);
    const aim = costumesOf(m)[0];
    setKind(m, aim, 'hold');
    expect(m.states.some(s => s.mode === 'switch')).toBe(false);
    // and back: the default look's costume returns, so the model can switch back to it
    setKind(m, aim, 'costume');
    expect(m.states.filter(s => s.mode === 'switch').map(s => s.pose).sort()).toEqual(['aim', 'idle']);
    valid(m);
  });

  it('an edit that removes no costume leaves costumes alone', () => {
    const m = demo();
    const rule = addRule(m, 'idle'); // a costume showing the default look, nothing else yet
    setKind(m, rule, 'costume');
    expect(removeState(m, 'reload')).toBeNull();
    expect(m.states.some(s => s.id === rule.id)).toBe(true);
  });
});

describe('keybinds', () => {
  it('finds keys nothing in the model uses; fire always counts', () => {
    const m = demo();
    expect(unusedActions(m, { reload: 82, aim: 2, fire: 1, old: 70 })).toEqual(['old']);
    m.sprites[0].toggle = 'old';
    expect(unusedActions(m, { fire: 1, old: 70 })).toEqual([]);
  });

  it('warns when a key also does other actions', () => {
    const m = demo();
    expect(keyClash(m, { reload: 82, aim: 2, fire: 2 }, 'aim')).toBe('Right click also does: Shoot. One press does all of them.');
    expect(keyClash(m, { reload: 82, aim: 2 }, 'aim')).toBe('');
  });
});

describe('number fields', () => {
  it('keeps the old value for an empty field and clamps to the range', () => {
    const f = (value: string) => ({ value });
    const empty = f('');
    expect(fieldNumber(empty, 7, 0)).toBe(7);
    expect(empty.value).toBe('7');
    expect(fieldNumber(f('-5'), 7, 0)).toBe(0);
    expect(fieldNumber(f('5000'), 7, 1, 3600)).toBe(3600);
    expect(fieldNumber(f('2.5'), 7)).toBe(2.5);
    expect(fieldNumber(f('abc'), 7)).toBe(7);
  });
});
