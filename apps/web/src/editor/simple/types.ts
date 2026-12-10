// What a part can be, as the simple screens show it: a label, a one-line hint and a small line icon
// (inner SVG of a 24×24 stroke icon). Edit model asks "how does it move" and "when does it show"
// separately; the Guide asks "what is this" with both in one grid.
import type { Sprite } from '../../model/format';
import { detectPreset, type PresetName } from '../rig/presets';
import { showWhen, type PartType, type ShowWhen } from './words';

export interface Look { label: string; hint: string; icon: string }

export const MOVES: ({ id: PresetName } & Look)[] = [
  { id: 'none', label: 'Still', hint: 'Moves only with the body', icon: '<rect x="6" y="6" width="12" height="12" rx="3"/>' },
  { id: 'hair', label: 'Hair', hint: 'Swings from its root and settles softly', icon: '<path d="M6 4c-1 6 0 11 3 16M11 4c-1 6 0 11 3 16M16 4c-1 6 0 11 3 16"/>' },
  { id: 'tail', label: 'Tail', hint: 'Trails behind and swings back', icon: '<path d="M4 19c6 0 8-4 8-8s3-6 8-6"/>' },
  { id: 'chain', label: 'Chain', hint: 'Hangs and sways, a little heavy', icon: '<circle cx="7" cy="7" r="3"/><circle cx="12" cy="12" r="3"/><circle cx="17" cy="17" r="3"/>' },
  { id: 'cloth', label: 'Cloth', hint: 'Light sway with a small lag', icon: '<path d="M4 5h16l-2 14c-4-2-8 2-12 0z"/>' },
  { id: 'bouncy', label: 'Bouncy', hint: 'Jiggles and bounces back', icon: '<circle cx="12" cy="9" r="5"/><path d="M6 20h12"/>' },
  { id: 'wobble', label: 'Wobbly', hint: 'Sways on its own, gently', icon: '<path d="M3 12c3-6 6-6 9 0s6 6 9 0"/>' },
];

export const SHOWS: ({ id: Exclude<ShowWhen, 'other'> } & Look)[] = [
  { id: 'always', label: 'Always', hint: 'Shows all the time in its poses', icon: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>' },
  { id: 'talking', label: 'Talking mouth', hint: 'Shows only while you talk', icon: '<ellipse cx="12" cy="12" rx="7" ry="5"/>' },
  { id: 'quiet', label: 'Quiet mouth', hint: 'Shows only while you are quiet', icon: '<path d="M5 12h14"/>' },
  { id: 'open', label: 'Open eyes', hint: 'Hides for a moment when the model blinks', icon: '<circle cx="8" cy="12" r="3"/><circle cx="16" cy="12" r="3"/>' },
  { id: 'closed', label: 'Blinking eyes', hint: 'Shows only for the blink', icon: '<path d="M5 11q3 3 6 0M13 11q3 3 6 0"/>' },
  { id: 'shooting', label: 'While shooting', hint: 'A muzzle flash: shows only while you shoot', icon: '<path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M6 18l3-3M15 9l3-3"/>' },
];

const HEAD: Look = { label: 'Head', hint: 'Turns in 3D with your mouse; the face and hair drawn on it come along', icon: '<circle cx="12" cy="12" r="8"/><ellipse cx="12" cy="12" rx="3.5" ry="8"/>' };

const PUPILS: Look = { label: 'Pupils', hint: 'Look around inside the eyes, a step ahead of the head; close with the eyes', icon: '<circle cx="12" cy="12" r="8"/><circle cx="14" cy="11" r="3"/>' };
const BROWS: Look = { label: 'Brows', hint: 'Lift when you talk louder, dip a little while you aim or reload', icon: '<path d="M4 10q4-4 7-1M13 9q3-3 7 1"/><path d="M6 15h12" opacity=".4"/>' };

/** The Guide's single "what is this?" grid. */
export const TYPES: ({ id: PartType } & Look)[] = [
  { ...MOVES[0], label: 'Still part', hint: 'Body, arms, the gun: moves only with the body' },
  { id: 'head', ...HEAD },
  { id: 'pupils', ...PUPILS },
  { id: 'brows', ...BROWS },
  ...MOVES.slice(1),
  ...SHOWS.slice(1).map(s => ({ ...s, id: s.id as PartType, label: s.id === 'shooting' ? 'Muzzle flash' : s.label })), // all but 'always'
];

const DOT = '<circle cx="12" cy="12" r="6"/>';

/** A part's type as a short label for lists. */
export function typeLabel(x: Sprite) {
  if (x.turn) return HEAD.label;
  if (x.look) return PUPILS.label;
  if (x.brow !== undefined) return BROWS.label;
  const w = showWhen(x);
  if (w === 'other') return 'Set in Advanced';
  if (w !== 'always') return SHOWS.find(o => o.id === w)!.label;
  const p = detectPreset(x);
  return p ? MOVES.find(m => m.id === p.name)!.label : 'Fine-tuned';
}

export function typeIcon(x: Sprite) {
  if (x.turn) return HEAD.icon;
  if (x.look) return PUPILS.icon;
  if (x.brow !== undefined) return BROWS.icon;
  const w = showWhen(x);
  if (w !== 'always' && w !== 'other') return SHOWS.find(o => o.id === w)!.icon;
  return MOVES.find(m => m.id === detectPreset(x)?.name)?.icon ?? DOT;
}
