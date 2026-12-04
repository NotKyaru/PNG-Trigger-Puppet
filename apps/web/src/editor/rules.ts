// Poses and pose rules as the panel's "Poses & rules" section edits them. Pure functions on the model, unit-tested.
import { addCostume, isId, type Model, type State } from '../model/format';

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
  const gone = model.states.filter(s => s.pose === pose).map(s => s.id);
  model.states = model.states.filter(s => s.pose !== pose);
  dropCostumeRefs(model, gone);
  for (const st of model.states) for (const c of Object.keys(st.costumes ?? {})) if (st.costumes![c] === pose) delete st.costumes![c];
  dropCostumeRefs(model, []);
  model.poses = model.poses.filter(p => p !== pose);
  for (const s of model.sprites) s.show = s.show.filter(p => p !== pose);
  return null;
}

export const isCostume = (model: Model, pose: string) => model.states.some(s => s.mode === 'switch' && s.pose === pose);

/** Makes a pose a costume, or stops it being one (the default look's costume goes once no other is left). */
export function setCostume(model: Model, pose: string, on: boolean) {
  if (on) return addCostume(model, pose);
  const drop = (ids: string[]) => { model.states = model.states.filter(s => !ids.includes(s.id)); dropCostumeRefs(model, ids); };
  drop(model.states.filter(s => s.mode === 'switch' && s.pose === pose).map(s => s.id));
  if (!costumesOf(model).length) drop(model.states.filter(s => s.mode === 'switch').map(s => s.id));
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

export function removeState(model: Model, id: string): string | null {
  const st = model.states.find(s => s.id === id);
  if (!st) return null;
  if (kindOf(st) === 'fallback' && model.states.filter(s => kindOf(s) === 'fallback').length < 2) return 'This is the rule for when nothing else is going on: a model needs one';
  model.states = model.states.filter(s => s.id !== id);
  dropCostumeRefs(model, [id]);
  return null;
}

/** Changes what kind of rule it is, filling in what the new kind needs. */
export function setKind(model: Model, st: State, kind: Kind) {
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
  if (kind !== 'costume') dropCostumeRefs(model, [st.id]);
  else delete st.costumes;
}
