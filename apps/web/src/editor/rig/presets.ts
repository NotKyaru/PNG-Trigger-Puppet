// "Moves like" presets: ready-made physics for common parts, scaled by an amount. They only fill in the
// sprite's ordinary physics fields, so files stay the same; a sprite's preset is recognised from its values.
import type { Sprite } from '../../model/format';

type Physics = Pick<Sprite, 'drag' | 'spring' | 'rotDrag' | 'rotLimit' | 'squash' | 'pin' | 'wobble'>;

const still: Physics = { drag: 0, spring: 0, rotDrag: 0, rotLimit: 30, squash: 0, pin: false, wobble: { x: 0, y: 0, rot: 0, speed: 1 } };
const p = (patch: Partial<Physics>): Physics => ({ ...still, ...patch, wobble: { ...still.wobble, ...patch.wobble } });

export const PRESETS = {
  none: { label: 'None', hint: 'Moves only with what it follows', physics: still },
  hair: { label: 'Hair', hint: 'Swings from its root and settles softly', physics: p({ drag: 0.7, spring: 0.25, rotDrag: -3, rotLimit: 12, pin: true, wobble: { x: 0, y: 0, rot: 2, speed: 0.35 } }) },
  chain: { label: 'Chain', hint: 'Hangs and sways, a little heavy', physics: p({ drag: 0.6, spring: 0.3, rotDrag: -2.5, rotLimit: 7, pin: true, wobble: { x: 0, y: 0, rot: 0.8, speed: 0.4 } }) },
  tail: { label: 'Tail', hint: 'Trails behind and swings back', physics: p({ drag: 0.85, spring: 0.25, rotDrag: 3, rotLimit: 22, wobble: { x: 0, y: 0, rot: 3, speed: 0.45 } }) },
  cloth: { label: 'Cloth', hint: 'Light sway with a small lag', physics: p({ drag: 0.35, spring: 0.25, rotDrag: -1.5, rotLimit: 4, squash: 0.15, pin: true }) },
  bouncy: { label: 'Bouncy', hint: 'Jiggles and bounces back', physics: p({ drag: 0.28, spring: 0.55, squash: 0.25 }) },
  wobble: { label: 'Wobble', hint: 'Sways on its own, gently', physics: p({ wobble: { x: 0, y: 3, rot: 2, speed: 0.5 } }) },
} as const;
export type PresetName = keyof typeof PRESETS;

const r = (v: number, step: number) => Math.round(Math.round(v / step) * step * 1000) / 1000;

/** The preset's physics at an amount (1 = as designed): strength scales, springiness and limits don't. */
export function presetPhysics(name: PresetName, amount: number): Physics {
  const b = PRESETS[name].physics;
  return {
    drag: Math.min(1, r(b.drag * amount, 0.01)),
    spring: b.spring,
    rotDrag: r(b.rotDrag * amount, 0.05),
    rotLimit: b.rotLimit,
    squash: Math.min(1, r(b.squash * amount, 0.01)),
    pin: b.pin,
    wobble: { x: r(b.wobble.x * amount, 0.1), y: r(b.wobble.y * amount, 0.1), rot: r(b.wobble.rot * amount, 0.05), speed: b.wobble.speed },
  };
}

/** The largest amount before follow-through would hit its limit (1) and the preset stops scaling evenly. */
export const maxAmount = (name: PresetName) => {
  const d = PRESETS[name].physics.drag;
  return d ? Math.min(2, Math.floor(20 / d) / 20) : 2;
};

/** How much a part bends along its length when first given each preset; the others swing stiffly. */
export const BEND: Partial<Record<PresetName, number>> = { hair: 1, tail: 0.8, cloth: 0.6 };
/** The presets a bend shows on: the ones that swing. */
export const canBend = (name: PresetName) => name !== 'none' && name !== 'bouncy';

/** Gives a part a preset at an amount; a newly picked preset also brings its bend (a new amount keeps the bend). */
export function applyPreset(s: Sprite, name: PresetName, amount: number) {
  const was = detectPreset(s)?.name;
  const ph = presetPhysics(name, amount);
  Object.assign(s, { ...ph, wobble: { ...ph.wobble } });
  if (was !== name) { if (BEND[name]) s.bend = BEND[name]; else delete s.bend; }
}

const same = (a: Physics, b: Physics) => {
  const close = (x: number, y: number) => Math.abs(x - y) < 0.011;
  return close(a.drag, b.drag) && close(a.spring, b.spring) && close(a.rotDrag, b.rotDrag) && close(a.rotLimit, b.rotLimit)
    && close(a.squash, b.squash) && a.pin === b.pin && close(a.wobble.x, b.wobble.x) && close(a.wobble.y, b.wobble.y)
    && close(a.wobble.rot, b.wobble.rot) && close(a.wobble.speed, b.wobble.speed);
};

/** Which preset (and amount) a sprite's physics match, or null when they were fine-tuned by hand. */
export function detectPreset(s: Sprite): { name: PresetName; amount: number } | null {
  for (const name of Object.keys(PRESETS) as PresetName[]) {
    const b = PRESETS[name].physics;
    // the amount, from the first strength the preset has
    const ref = b.drag ? ['drag', s.drag / b.drag] : b.wobble.rot ? ['rot', s.wobble.rot / b.wobble.rot] : ['none', 1];
    const amount = Math.round((ref[1] as number) * 20) / 20; // 5% steps, like the slider
    if (amount > 0 && same(s, presetPhysics(name, amount))) return { name, amount };
  }
  return null;
}
