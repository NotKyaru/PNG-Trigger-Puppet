// The simple screens speak in plain words: what an action is called, how a part shows, and the few
// choices they offer. Pure functions on the model, unit-tested; every choice maps to the model's own fields.
import { FIRE_ACTION, type Model, type Sprite } from '../../model/format';
import { applyPreset, detectPreset, maxAmount, PRESETS, type PresetName } from '../rig/presets';

const NAMES: Record<string, string> = { reload: 'Reload', aim: 'Aim', [FIRE_ACTION]: 'Shoot' };

/** An action as a person would say it. */
export function actionName(model: Model | null, a: string) {
  if (NAMES[a]) return NAMES[a];
  const costume = model?.states.find(s => s.action === a && s.mode === 'switch');
  if (costume) return `Wear "${costume.pose}"`;
  const part = model?.sprites.find(s => s.toggle === a);
  if (model && part) return `Show/hide ${partName(model, part.id)}`;
  return a.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase());
}

/** The pose a part's id starts with ("reload-hair" -> "reload"), '' if none: a PSD's parts are named after their pose group. */
export const poseOf = (model: Model, id: string) => [...model.poses].sort((a, b) => b.length - a.length).find(p => id.startsWith(p + '-')) ?? '';

/** A part's id as a name to show: no pose or number in front ("idle-07-back_hair" -> "Back hair"). */
export function partName(model: Model, id: string) {
  const pose = poseOf(model, id);
  const name = (pose ? id.slice(pose.length + 1) : id).replace(/^\d+[-_]/, '').replace(/[-_]+/g, ' ').trim();
  return name ? name[0].toUpperCase() + name.slice(1) : id;
}

/** The same part in the model's other poses (a multi-pose PSD: idle-hair, reload-hair, aim-hair). */
export function twinsOf(model: Model, id: string) {
  const pose = poseOf(model, id), rest = id.slice(pose.length + 1);
  if (!pose) return [];
  return model.sprites.filter(x => { const p = poseOf(model, x.id); return p && p !== pose && x.id.slice(p.length + 1) === rest; });
}

/** Whether you hold the key down for it, or just press it. */
export const isHeld = (model: Model | null, a: string) =>
  a === FIRE_ACTION || !!model?.states.some(s => s.action === a && s.mode === 'hold') || !!model?.sprites.some(s => s.while === a);

/** Every action the model reacts to, for the Try it buttons. */
export function tryActions(model: Model) {
  const all = [
    ...model.states.flatMap(s => (s.action ? [s.action] : [])),
    ...(model.states.some(s => s.recoil) ? [FIRE_ACTION] : []),
    ...model.sprites.flatMap(s => [s.while, s.toggle].filter((a): a is string => !!a)),
  ];
  return [...new Set(all)].map(action => ({ action, hold: isHeld(model, action) }));
}

export type ShowWhen = 'always' | 'talking' | 'quiet' | 'open' | 'closed' | 'shooting' | 'other';

/** When a part shows, as one choice ('other' = a mix set up in Advanced). */
export function showWhen(s: Sprite): ShowWhen {
  const set = [s.talk, s.eyes, s.while].filter(Boolean);
  if (!set.length) return 'always';
  if (set.length > 1) return 'other';
  if (s.talk) return s.talk;
  if (s.eyes) return s.eyes;
  return s.while === FIRE_ACTION ? 'shooting' : 'other';
}

export function setShowWhen(s: Sprite, w: Exclude<ShowWhen, 'other'>) {
  delete s.talk;
  delete s.eyes;
  delete s.while;
  if (w === 'talking' || w === 'quiet') s.talk = w;
  else if (w === 'open' || w === 'closed') s.eyes = w;
  else if (w === 'shooting') s.while = FIRE_ACTION;
}

/** What a part is, as the Guide asks it: how it moves, or (for mouths, eyes, flashes) when it shows, or a face part. */
export type PartType = PresetName | 'head' | 'pupils' | 'brows' | 'talking' | 'quiet' | 'open' | 'closed' | 'shooting';
/** Types that swing from a point, so the Guide asks where they hang from. */
export const HANGS: readonly PartType[] = ['hair', 'tail', 'chain', 'cloth'];

/** A part's type, or '' when it is something the Guide doesn't offer (fine-tuned or a mix). */
export function partType(s: Sprite): PartType | '' {
  const w = showWhen(s);
  const still = detectPreset(s)?.name === 'none';
  if (s.turn) return w === 'always' && still && !s.look && s.brow === undefined ? 'head' : '';
  if (s.look) return w === 'open' && still && s.brow === undefined ? 'pupils' : '';
  if (s.brow !== undefined) return w === 'always' && still ? 'brows' : '';
  if (w === 'other') return '';
  const p = detectPreset(s);
  if (w !== 'always') return p?.name === 'none' ? w : '';
  return p?.name ?? '';
}

/**
 * Makes a part that type: a mover shows always; a mouth, eye, flash or face part stays still. The Guide then fits a
 * head (makeHead) and pupils or brows (fitFace) to the art.
 */
export function setPartType(s: Sprite, t: PartType) {
  if (t !== 'head') delete s.turn;
  if (t !== 'pupils') delete s.look;
  if (t !== 'brows') delete s.brow;
  if (t === 'head' || t === 'pupils' || t === 'brows') {
    setShowWhen(s, t === 'pupils' ? 'open' : 'always'); // pupils close with the eyes
    applyPreset(s, 'none', 1);
    if (t === 'head') s.turn ??= { x: 15, y: 8, curve: 1 };
    if (t === 'pupils') s.look ??= { x: 8, y: 4 };
    if (t === 'brows') s.brow ??= 12;
    return;
  }
  if (t in PRESETS) {
    setShowWhen(s, 'always');
    const p = detectPreset(s);
    applyPreset(s, t as PresetName, p && p.name === t ? p.amount : 1); // keeps how strong it was
  } else {
    setShowWhen(s, t as Exclude<ShowWhen, 'always' | 'other'>);
    applyPreset(s, 'none', 1);
  }
}

/** Puts a part in front of (or behind) every other part. */
export function toFront(model: Model, id: string, front: boolean) {
  const s = model.sprites.find(x => x.id === id);
  const others = model.sprites.filter(x => x.id !== id).map(x => x.z);
  if (!s || !others.length) return;
  s.z = front ? Math.max(...others) + 1 : Math.min(...others) - 1;
}

/** A validation problem as the simple screens say it: parts, not sprites. */
export const plainProblem = (p: string) => p.replace(/\bsprite(s?)\b/g, 'part$1');

/** Which of a few fixed values a setting has now ('' = something in between, set in Advanced). */
export function pickOf<T extends string>(choices: Record<T, number>, value: number, close = 0.001): T | '' {
  return (Object.keys(choices) as T[]).find(k => Math.abs(choices[k] - value) < close) ?? '';
}

/** How much a part moves (Edit model): its preset's amount. Strong is capped where the preset can't go that far. */
export const strengths = (name: PresetName) => ({ gentle: 0.5, normal: 1, strong: Math.min(1.5, maxAmount(name)) });

/** Microphone: where talking starts (0..100 = -60..0 dB), by how loud the room is. */
export const ROOM = { quiet: 35, normal: 50, noisy: 65 }; // normal = the default profile
/** How high the model hops when you start talking (screen px). */
export const HOP = { off: 0, little: 15, lot: 30 }; // lot = what imported models get
/** How much the whole model leans with the mouse: the scale of the model's lean (default 40/25/3). */
export const LEAN = { off: 0, little: 0.5, normal: 1, lot: 1.75 };
/** How alive the model looks when nothing happens: model.motion.lively. Calm is the plain motion. */
export const LIVELY = { calm: 0, normal: 1, lively: 1.6 };
export const leanOf = (amount: number) => ({ x: 40 * amount, y: 25 * amount, rot: 3 * amount });
export const leanAmount = (lean: { x: number; y: number; rot: number }) => (Math.abs(lean.y - lean.x * 25 / 40) < 0.01 && Math.abs(lean.rot - lean.x * 3 / 40) < 0.01 ? lean.x / 40 : NaN);

/**
 * Microphone setup: where talking starts, from levels heard while quiet and while talking. The line goes
 * 40% of the way from the room's loudest moments to a typical spoken level. null = no clear difference.
 */
export function calibrate(quiet: number[], talk: number[]): number | null {
  const pct = (a: number[], p: number) => {
    const s = [...a].sort((x, y) => x - y);
    return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0;
  };
  const room = pct(quiet, 0.9), voice = pct(talk, 0.75); // talking has pauses: its upper quarter is the voice
  if (!talk.length || voice - room < 8) return null;
  return Math.round(Math.min(95, Math.max(1, room + (voice - room) * 0.4)));
}
