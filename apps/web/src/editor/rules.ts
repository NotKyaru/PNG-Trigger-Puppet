// Poses and pose rules as the panel's "Poses & rules" section edits them, keybinds, and the number fields the
// Advanced panels share. Pure functions on the model, unit-tested.
import { addCostume, FIRE_ACTION, isId, type Model, type State } from '../model/format';
import { keyName } from './keys';
import { actionName } from './simple/words';

export type Kind = 'hold' | 'press' | 'costume' | 'extra' | 'fallback';

export const kindOf = (s: State): Kind =>
  s.mode === 'switch' ? 'costume' : s.action ? s.mode : s.every ? 'extra' : 'fallback';

/** The costume that is the default look (the fallback's pose): picking it means "no costume". */
export const isDefaultCostume = (model: Model, s: State) =>
  s.mode === 'switch' && s.pose === model.states.find(x => !x.action && !x.every)?.pose;

/** Costumes a rule can have its own pose in (all but the default look). */
export const costumesOf = (model: Model) => model.states.filter(s => s.mode === 'switch' && !isDefaultCostume(model, s));

const dropCostumeRefs = (model: Model, costumeIds: string[]) => {
  for (const st of model.states) {
    if (!st.costumes) continue;
    for (const c of costumeIds) delete st.costumes[c];
    if (!Object.keys(st.costumes).length) delete st.costumes;
  }
};

/** The default look's costume alone has nothing to switch to: once the last other costume goes, it goes too. Call only after removing a costume. */
const dropLoneCostume = (model: Model) => {
  if (costumesOf(model).length) return;
  const ids = model.states.filter(s => s.mode === 'switch').map(s => s.id);
  model.states = model.states.filter(s => !ids.includes(s.id));
  dropCostumeRefs(model, ids);
};

/** Renames a pose everywhere it is used. False if the name is taken or not allowed. */
export function renamePose(model: Model, from: string, to: string) {
  if (from === to) return true;
  if (!isId(to) || model.poses.includes(to) || !model.poses.includes(from)) return false;
  model.poses = model.poses.map(p => (p === from ? to : p));
  for (const s of model.sprites) s.show = s.show.map(p => (p === from ? to : p));
  for (const st of model.states) {
    if (st.pose === from) st.pose = to;
    for (const c of Object.keys(st.costumes ?? {})) if (st.costumes![c] === from) st.costumes![c] = to;
  }
  return true;
}

/** Deletes a pose and the rules that show it. Refused for the last pose and the fallback's pose. */
export function removePose(model: Model, pose: string): string | null {
  if (model.poses.length < 2) return 'A model needs at least one pose';
  if (model.states.some(s => !s.action && !s.every && s.pose === pose)) return `"${pose}" is the pose shown when nothing else is going on: pick another one for that rule first`;
  if (model.states.every(s => s.pose === pose)) return `Every rule shows "${pose}": a model needs at least one rule, so give one another pose first`;
  const gone = model.states.filter(s => s.pose === pose).map(s => s.id);
  const costumeGone = model.states.some(s => s.pose === pose && s.mode === 'switch');
  model.states = model.states.filter(s => s.pose !== pose);
  dropCostumeRefs(model, gone);
  for (const st of model.states) for (const c of Object.keys(st.costumes ?? {})) if (st.costumes![c] === pose) delete st.costumes![c];
  dropCostumeRefs(model, []);
  model.poses = model.poses.filter(p => p !== pose);
  for (const s of model.sprites) s.show = s.show.filter(p => p !== pose);
  if (costumeGone) dropLoneCostume(model);
  return null;
}

export const isCostume = (model: Model, pose: string) => model.states.some(s => s.mode === 'switch' && s.pose === pose);

/** Makes a pose a costume, or stops it being one (the default look's costume goes once no other is left). */
export function setCostume(model: Model, pose: string, on: boolean) {
  if (on) return addCostume(model, pose);
  const ids = model.states.filter(s => s.mode === 'switch' && s.pose === pose).map(s => s.id);
  model.states = model.states.filter(s => !ids.includes(s.id));
  dropCostumeRefs(model, ids);
  dropLoneCostume(model);
}

/** Moves a rule to another place in the list (first match wins). */
export function moveState(model: Model, id: string, to: number) {
  const from = model.states.findIndex(s => s.id === id);
  if (from < 0) return;
  const [s] = model.states.splice(from, 1);
  model.states.splice(Math.max(0, Math.min(model.states.length, to)), 0, s);
}

/** A new rule: hold an action to show a pose. Placed above the rules without a key. */
export function addRule(model: Model, pose: string): State {
  let n = 1;
  while (model.states.some(s => s.id === `rule-${n}` || s.action === `rule-${n}`)) n++;
  const st: State = { id: `rule-${n}`, pose, action: `rule-${n}`, mode: 'hold', durationMs: 0, lingerMs: 0, recoil: false, bob: false, lean: 0.35 };
  const at = model.states.findIndex(s => !s.action);
  model.states.splice(at === -1 ? model.states.length : at, 0, st);
  return st;
}

/** Deletes a rule. Refused for the last rule and the last one for when nothing else is going on. */
export function removeState(model: Model, id: string): string | null {
  const st = model.states.find(s => s.id === id);
  if (!st) return null;
  if (isLastFallback(model, st)) return LAST_FALLBACK;
  if (model.states.length < 2) return 'A model needs at least one rule';
  model.states = model.states.filter(s => s.id !== id);
  dropCostumeRefs(model, [id]);
  if (st.mode === 'switch') dropLoneCostume(model);
  return null;
}

const isLastFallback = (model: Model, st: State) => kindOf(st) === 'fallback' && model.states.filter(s => kindOf(s) === 'fallback').length < 2;
const LAST_FALLBACK = 'This is the rule for when nothing else is going on: a model needs one';

/** Changes what kind of rule it is, filling in what the new kind needs. Refused for the last fallback. */
export function setKind(model: Model, st: State, kind: Kind): string | null {
  if (kind !== 'fallback' && isLastFallback(model, st)) return LAST_FALLBACK;
  const wasCostume = st.mode === 'switch';
  if (kind === 'fallback' || kind === 'extra') {
    delete st.action;
    st.mode = kind === 'extra' ? 'press' : 'hold';
    if (kind === 'extra') { st.every ??= 10; if (!st.durationMs) st.durationMs = 1500; } else delete st.every;
  } else {
    delete st.every;
    st.action ??= st.id;
    st.mode = kind === 'costume' ? 'switch' : kind;
    if (kind === 'press' && !st.durationMs) st.durationMs = 1000;
  }
  if (kind !== 'costume') { dropCostumeRefs(model, [st.id]); if (wasCostume) dropLoneCostume(model); }
  else { delete st.costumes; addCostume(model, st.pose); } // back to a costume: the default look's may have gone with it
  return null;
}

/** Actions this model doesn't use (no rule, part or costume), so their keys can go. Fire always counts: it shoots. */
export const unusedActions = (model: Model, keys: Record<string, number>) =>
  Object.keys(keys).filter(a => a !== FIRE_ACTION && !model.states.some(s => s.action === a) && !model.sprites.some(s => s.while === a || s.toggle === a));

/** A warning when `action`'s key also runs other actions (one press runs them all), else ''. */
export function keyClash(model: Model, keys: Record<string, number>, action: string) {
  const also = Object.keys(keys).filter(a => a !== action && keys[a] === keys[action]);
  return also.length ? `${keyName(keys[action])} also does: ${also.map(a => actionName(model, a)).join(', ')}. One press does all of them.` : '';
}

/**
 * Commits a number field (on change, not while typing): clamped to the file's range. Empty or not a number keeps
 * `was` and puts it back in the field. Returns the number to use.
 */
export function fieldNumber(input: { value: string }, was: number, min = -Infinity, max = Infinity): number {
  const v = input.value.trim() === '' ? NaN : Number(input.value);
  const n = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : was;
  if (n !== v) input.value = String(n); // the field may not redraw when the model's value doesn't change
  return n;
}
