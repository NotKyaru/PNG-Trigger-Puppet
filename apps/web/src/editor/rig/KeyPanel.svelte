<script lang="ts">
  // Animate mode, on the right: which animation, its length, and the selected part's key at the playhead.
  import { app, toast } from '../store.svelte';
  import { clipLength, drawingAt, sampleKeys } from '../../engine/engine';
  import type { Ease, Key } from '../../model/format';
  import { removeKey, setKey } from './tree';
  import { fieldNumber, removeState } from '../rules';

  let { clip = $bindable(), time = $bindable(), pose = $bindable() }: { clip: string; time: number; pose: string } = $props();

  const model = $derived(app.model!);
  const st = $derived(model.states.find(s => s.id === clip));
  const length = $derived(st ? clipLength(st) : 0);
  const now = $derived(st && app.sprite ? sampleKeys(st.keys?.[app.sprite], time, length) : null);
  const here = $derived(st?.keys?.[app.sprite]?.find(k => k.t === Math.round(time)));
  const onKey = $derived(!!here);
  const sprite = $derived(model.sprites.find(x => x.id === app.sprite));
  const drawing = $derived((st && drawingAt(st.keys?.[app.sprite], time)) ?? 0);
  function setDrawing(v: string) {
    if (v !== '') edit({ img: Number(v) });
    else if (here) delete here.img;
  }

  function pick(id: string) {
    clip = id;
    const s = model.states.find(x => x.id === id);
    if (s) { pose = s.pose; time = Math.min(time, clipLength(s)); }
  }
  /** A new idle extra (glance, fidget) for the fallback's pose, just above the fallback. */
  function addExtra() {
    const fallback = model.states.find(s => !s.action && !s.every);
    let n = 1;
    while (model.states.some(s => s.id === `idle-extra-${n}`)) n++;
    const id = `idle-extra-${n}`;
    model.states.splice(fallback ? model.states.indexOf(fallback) : model.states.length, 0, {
      id, pose: fallback?.pose ?? model.poses[0], mode: 'press', every: 10, durationMs: 1500, lingerMs: 0, recoil: false, bob: false, lean: fallback?.lean ?? 0.35,
    });
    pick(id);
  }
  function removeExtra() {
    if (!st?.every || !confirm(`Delete the idle extra "${st.id}" and its keys?`)) return;
    const refused = removeState(model, st.id);
    if (refused) return toast(refused);
    pick(model.states.find(s => s.keys)?.id ?? model.states[0]?.id ?? '');
  }
  function edit(patch: Partial<Key>) {
    if (st && app.sprite && now) setKey(st, app.sprite, time, patch, now);
  }
  const fields: { label: string; get: (k: Key) => number; set: (v: number) => Partial<Key>; step: number; min?: number; max?: number }[] = [
    { label: 'X', get: k => k.x, set: v => ({ x: v }), step: 1 },
    { label: 'Y', get: k => k.y, set: v => ({ y: v }), step: 1 },
    { label: 'Rotation', get: k => k.rot, set: v => ({ rot: v }), step: 0.5 },
    { label: 'Opacity', get: k => k.a, set: v => ({ a: v }), step: 0.05, min: 0, max: 1 },
  ];
  const round = (v: number, step: number) => Math.round(Math.round(v / step) * step * 1000) / 1000;
</script>

<section class="inspector-panel" aria-label="Animation">
  <div class="field">
    <label for="clip-state">Animation</label>
    <select id="clip-state" value={clip} onchange={e => pick(e.currentTarget.value)}>
      {#each model.states as s (s.id)}<option value={s.id}>{s.id} · {s.every ? 'now and then' : s.mode === 'press' ? 'plays once' : s.mode === 'switch' ? 'costume, loops' : 'loops'}</option>{/each}
    </select>
  </div>
  <div class="tools">
    <button onclick={addExtra} title="A glance or fidget the model plays by itself every so often while idle">+ Idle extra</button>
    {#if st?.every}<button onclick={removeExtra}>Delete it</button>{/if}
  </div>
  {#if st}
    <div class="field">
      <label for="clip-length">Length</label>
      <div class="pair"><input id="clip-length" type="number" min="0" step="50" value={st.durationMs} onchange={e => (st.durationMs = fieldNumber(e.currentTarget, st.durationMs, 0))} title="Press states also stay on this long" /><span class="dim">ms</span></div>
    </div>
    {#if st.every}
      <div class="field">
        <label for="clip-every">Plays every</label>
        <div class="pair"><input id="clip-every" type="number" min="1" max="3600" step="1" value={st.every} onchange={e => (st.every = fieldNumber(e.currentTarget, st.every ?? 10, 1, 3600))} title="On average; the real wait varies so it doesn't look mechanical" /><span class="dim">s, about</span></div>
      </div>
      <p class="hint">Plays by itself while idle (never during reload, aim or fire), then goes back to idle. Key the parts below.</p>
    {/if}
    {#if app.sprite && now}
      <h2>{app.sprite} at {(time / 1000).toFixed(2)} s</h2>
      {#each fields as f (f.label)}
        <div class="field">
          <label for="key-{f.label}">{f.label}</label>
          <input id="key-{f.label}" type="number" step={f.step} value={round(f.get(now), f.step)} onchange={e => { const was = round(f.get(now!), f.step), v = fieldNumber(e.currentTarget, was, f.min, f.max); if (v !== was) edit(f.set(v)); }} />
        </div>
      {/each}
      {#if sprite && sprite.images.length > 1}
        <div class="field">
          <label for="key-img">Drawing</label>
          <select id="key-img" value={here?.img ?? ''} onchange={e => setDrawing(e.currentTarget.value)} title="Switches to this drawing from here on">
            <option value="">{here ? 'no switch here' : `keeps ${drawing + 1}`}</option>
            {#each sprite.images as d, j (j)}<option value={j}>switch to {j + 1} · {d.src}</option>{/each}
          </select>
        </div>
      {/if}
      {#if here}
        <div class="field">
          <label for="key-ease">To next key</label>
          <select id="key-ease" value={here.ease ?? ''} onchange={e => { const v = e.currentTarget.value; if (v) here.ease = v as Ease; else delete here.ease; }} title="How it moves from this key to the next one">
            <option value="">smooth</option>
            <option value="linear">linear (even speed)</option>
            <option value="in">speeds up</option>
            <option value="out">slows down</option>
            <option value="step">holds, then jumps</option>
          </select>
        </div>
      {/if}
      {#if onKey}<button onclick={() => removeKey(st, app.sprite, Math.round(time))}>Delete this key</button>
      {:else}<button onclick={() => edit({})}>+ Key here</button>{/if}
      <p class="hint">Dragging or turning a part on the canvas sets a key at the playhead. Parts ease between keys and start and end at rest unless keyed there.</p>
    {:else}
      <p class="hint">Click a part on the canvas or in the list to key it.</p>
    {/if}
  {/if}
</section>
