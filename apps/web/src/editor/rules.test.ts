import { describe, expect, it } from 'vitest';
import { meddy } from '../test/meddy';
import { addCostume, loadModel } from '../model/format';
import { addRule, costumesOf, kindOf, moveState, removePose, removeState, renamePose, setCostume, setKind } from './rules';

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
});
