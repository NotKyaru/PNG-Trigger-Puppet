import { describe, expect, it } from 'vitest';
import { History } from './history';

describe('undo history', () => {
  it('a burst of changes is one step; undo and redo walk the steps', () => {
    const h = new History(400);
    h.reset('a');
    h.observe('a1', 0); h.observe('a2', 50); h.observe('b', 100); // one drag
    h.observe('b', 600); // settled
    h.observe('c', 1000); h.observe('c', 1500);
    expect(h.undo(2000)).toBe('b');
    expect(h.undo(2000)).toBe('a');
    expect(h.undo(2000)).toBeNull();
    expect(h.redo()).toBe('b');
    expect(h.redo()).toBe('c');
    expect(h.redo()).toBeNull();
  });

  it('undo right after a change takes it back, even before it settled', () => {
    const h = new History(400);
    h.reset('a');
    h.observe('b', 0);
    expect(h.canUndo).toBe(true);
    expect(h.undo(10)).toBe('a');
    expect(h.redo()).toBe('b');
  });

  it('a new change after undo drops the redo steps', () => {
    const h = new History(400);
    h.reset('a');
    h.observe('b', 0); h.observe('b', 500);
    h.undo(600);
    h.observe('x', 700); h.observe('x', 1200);
    expect(h.canRedo).toBe(false);
    expect(h.undo(1300)).toBe('a');
  });

  it('reset forgets everything', () => {
    const h = new History(400);
    h.reset('a');
    h.observe('b', 0); h.observe('b', 500);
    h.reset('z');
    expect(h.canUndo).toBe(false);
    expect(h.undo(600)).toBeNull();
  });
});
