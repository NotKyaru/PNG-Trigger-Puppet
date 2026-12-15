<script lang="ts">
  // Poses & rules: the poses (rename, delete, costume or not) and the pose rules, top to bottom, first match
  // wins: what starts each one, its key, how it moves, and the pose it shows in each costume.
  import { app, listenKey, toast } from '../store.svelte';
  import { keyName } from '../keys';
  import { isId, type State } from '../../model/format';
  import { addRule, costumesOf, fieldNumber, isCostume, keyClash, kindOf, moveState, removePose, removeState, renamePose, setCostume, setKind, type Kind } from '../rules';

  const model = $derived(app.model!);
  const profile = $derived(app.profile!);
  const costumes = $derived(costumesOf(model));
  let dragging = $state('');
  let over = $state('');

  const KINDS: { id: Kind; label: string }[] = [
    { id: 'hold', label: 'while a key is held' },
    { id: 'press', label: 'plays once on a key' },
    { id: 'costume', label: 'costume: a key switches to it' },
    { id: 'extra', label: 'idle extra: now and then' },
    { id: 'fallback', label: 'when nothing else is on' },
  ];

  function rename(e: Event & { currentTarget: HTMLInputElement }, pose: string) {
    const to = e.currentTarget.value.trim();
    if (!renamePose(model, pose, to)) { e.currentTarget.value = pose; toast('Use a new name with letters, digits, - and _ only'); }
    else if (app.force === pose) app.force = to;
  }
  function remove(pose: string) {
    const rules = model.states.filter(s => s.pose === pose).map(s => s.id);
    if (!confirm(`Delete the pose "${pose}"${rules.length ? ` and its rules (${rules.join(', ')})` : ''}? Its parts stay, in their other poses.`)) return;
    const refused = removePose(model, pose);
    if (refused) toast(refused);
    else if (app.force === pose) app.force = ''; // the preview was held on it
  }
  function costume(pose: string, on: boolean) {
    setCostume(model, pose, on);
    if (on) toast(`"${pose}" is a costume: bind its key below.`);
  }

  /** Renames a rule's action and moves its key along, unless something else still uses the old name. */
  function setAction(st: State, e: Event & { currentTarget: HTMLInputElement }) {
    const to = e.currentTarget.value.trim(), from = st.action;
    if (!isId(to)) { e.currentTarget.value = from ?? ''; return toast('Use letters, digits, - and _ only'); }
    st.action = to;
    const used = model.states.some(s => s.action === from) || model.sprites.some(s => s.while === from || s.toggle === from);
    if (from && profile.keys[from] && !(to in profile.keys)) {
      profile.keys[to] = profile.keys[from];
      if (!used) delete profile.keys[from];
    }
  }
  async function bind(action: string) {
    const vk = await listenKey(action);
    if (!vk) return;
    profile.keys[action] = vk;
    const clash = keyClash(model, profile.keys, action);
    if (clash) toast(clash);
  }
  function retype(st: State, e: Event & { currentTarget: HTMLSelectElement }) {
    const refused = setKind(model, st, e.currentTarget.value as Kind);
    if (refused) { e.currentTarget.value = kindOf(st); toast(refused); }
  }
  function dropRule(target: string) {
    over = '';
    if (dragging && dragging !== target) moveState(model, dragging, model.states.findIndex(s => s.id === target));
    dragging = '';
  }
  function setCostumePose(st: State, c: string, pose: string) {
    if (pose) st.costumes = { ...st.costumes, [c]: pose };
    else if (st.costumes) { delete st.costumes[c]; if (!Object.keys(st.costumes).length) delete st.costumes; }
  }
  function del(st: State) {
    if (!confirm(`Delete the rule "${st.id}"${st.keys ? ' and its animation' : ''}?`)) return;
    const refused = removeState(model, st.id);
    if (refused) toast(refused);
  }
</script>

<section class="wide rules">
  <h2>Poses &amp; rules</h2>
  <div class="pose-list">
    {#each model.poses as pose (pose)}
      <div class="pose-item">
        <input type="text" value={pose} onchange={e => rename(e, pose)} aria-label="Name of pose {pose}" />
        <label class="check-inline" title="A key switches the model to this pose until another costume's key"><input type="checkbox" checked={isCostume(model, pose)} onchange={e => costume(pose, e.currentTarget.checked)} /> costume</label>
        <button class="icon" onclick={() => remove(pose)} aria-label="Delete pose {pose}" title="Delete this pose">✕</button>
      </div>
    {/each}
  </div>
  <p class="hint">New poses are made in RIG (+ Pose copies the one you edit).</p>

  <h3 class="sub">Rules · the first one that is on wins, top to bottom (drag ⠿ to reorder)</h3>
  {#each model.states as st, i (st.id)}
    {@const kind = kindOf(st)}
    <div class="rule" class:over={over === st.id} class:dragging={dragging === st.id} role="listitem"
      ondragover={e => { e.preventDefault(); over = st.id; }} ondragleave={() => (over = '')} ondrop={e => { e.preventDefault(); dropRule(st.id); }}>
      <div class="rule-head">
        <span class="handle" draggable="true" role="button" tabindex="-1" aria-label="Drag to reorder" ondragstart={() => (dragging = st.id)} ondragend={() => { dragging = ''; over = ''; }}>⠿</span>
        <b class="rule-id" title="Rule id (animations are keyed under it)">{st.id}</b>
        <select value={kind} onchange={e => retype(st, e)} aria-label="When {st.id} is on">
          {#each KINDS as k (k.id)}<option value={k.id}>{k.label}</option>{/each}
        </select>
        <span class="dim">shows</span>
        <select bind:value={st.pose} aria-label="Pose of {st.id}">
          {#each model.poses as p (p)}<option value={p}>{p}</option>{/each}
        </select>
        <span class="spacer"></span>
        <button class="icon" disabled={i === 0} onclick={() => moveState(model, st.id, i - 1)} aria-label="Move {st.id} up">↑</button>
        <button class="icon" disabled={i === model.states.length - 1} onclick={() => moveState(model, st.id, i + 1)} aria-label="Move {st.id} down">↓</button>
        <button class="icon" onclick={() => del(st)} aria-label="Delete rule {st.id}">✕</button>
      </div>
      <div class="rule-body">
        {#if st.action}
          <label class="mini">Action <input type="text" value={st.action} onchange={e => setAction(st, e)} /></label>
          <button class="keybtn" class:listening={app.binding === st.action} class:warn={!profile.keys[st.action]} onclick={() => bind(st.action!)} title="One key or mouse button, no combos (Ctrl+R binds only Ctrl)">
            {app.binding === st.action ? 'Press one key…' : profile.keys[st.action] ? keyName(profile.keys[st.action]) : 'No key: click to bind'}
          </button>
        {/if}
        {#if kind === 'press' || kind === 'extra'}<label class="mini">Length <input type="number" min="0" step="50" value={st.durationMs} onchange={e => (st.durationMs = fieldNumber(e.currentTarget, st.durationMs, 0))} /> ms</label>{/if}
        {#if kind === 'hold'}<label class="mini" title="Stays on this long after you let go">Linger <input type="number" min="0" step="50" value={st.lingerMs} onchange={e => (st.lingerMs = fieldNumber(e.currentTarget, st.lingerMs, 0))} /> ms</label>{/if}
        {#if kind === 'extra'}<label class="mini">Every <input type="number" min="1" max="3600" value={st.every} onchange={e => (st.every = fieldNumber(e.currentTarget, st.every ?? 10, 1, 3600))} /> s, about</label>{/if}
        <label class="check-inline"><input type="checkbox" bind:checked={st.recoil} /> recoil on fire</label>
        <label class="check-inline"><input type="checkbox" bind:checked={st.bob} /> bob</label>
        <label class="mini" title="How much the body leans with the mouse">Lean <input type="range" min="0" max="1" step="0.05" bind:value={st.lean} /> {Math.round(st.lean * 100)}%</label>
      </div>
      {#if costumes.length && (kind === 'hold' || kind === 'press')}
        <div class="rule-body">
          <span class="dim">In costume:</span>
          {#each costumes as c (c.id)}
            <label class="mini">{c.pose}
              <select value={st.costumes?.[c.id] ?? ''} onchange={e => setCostumePose(st, c.id, e.currentTarget.value)}>
                <option value="">{st.pose} (same)</option>
                {#each model.poses as p (p)}<option value={p}>{p}</option>{/each}
              </select>
            </label>
          {/each}
        </div>
      {/if}
    </div>
  {/each}
  <div class="tools spaced">
    <button onclick={() => addRule(model, model.poses[0])}>+ Rule</button>
  </div>
  <p class="hint">"fire" shoots. Rules with an animation keep it under their id (RIG → Animate). Save to keep changes.</p>
</section>
