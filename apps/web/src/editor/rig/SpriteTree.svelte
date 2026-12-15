<script lang="ts">
  // Every sprite, as a tree (children follow their parent), with a tick per pose for where it shows.
  // Drag a row onto another to make it a child; drop it on the header to make it top-level.
  import { app, pickImage, toast, updateArt } from '../store.svelte';
  import { addCostume, addStandardStates, isId, newSprite, type Sprite } from '../../model/format';
  import { keyName } from '../keys';
  import { freeId, removeSprite, rows, setParent } from './tree';
  import { detectPreset, PRESETS } from './presets';

  let { pose = $bindable() }: { pose: string } = $props();

  const model = $derived(app.model!);
  const list = $derived(rows(model));
  let dragging = '';
  let over = $state('');

  const movesLike = (s: Sprite) => { const p = detectPreset(s); return p ? (p.name === 'none' ? '' : PRESETS[p.name].label.toLowerCase()) : 'custom'; };
  const toggleIn = (list: 'locked' | 'hidden', id: string) =>
    (app[list] = app[list].includes(id) ? app[list].filter(x => x !== id) : [...app[list], id]);

  function tick(s: Sprite, p: string, on: boolean) {
    s.show = on ? [...s.show, p] : s.show.filter(x => x !== p);
  }

  function drop(e: DragEvent, parent: string) {
    e.preventDefault();
    over = '';
    if (!dragging || dragging === parent) { dragging = ''; return; }
    if (!setParent(model, dragging, parent)) toast(`"${parent}" is inside "${dragging}": that would make a loop`);
    dragging = '';
  }

  async function addSprite() {
    const src = await pickImage();
    if (!src) return;
    const id = freeId(model, src);
    const top = Math.max(0, ...model.sprites.map(s => s.z)) + 1;
    const c = model.canvas;
    model.sprites.push({ ...newSprite(id, src, [pose]), z: top, at: c ? [Math.round(c.w / 3), Math.round(c.h / 3)] : [0, 0] });
    app.sprite = id;
    toast(`Added "${id}" in front. Drag it into place.`);
  }

  function addPose() {
    const name = prompt(`Name for the new pose (letters, digits, - and _). It starts as a copy of "${pose}":`)?.trim();
    if (!name) return;
    if (!isId(name) || model.poses.includes(name)) return toast('Use a new name with letters, digits, - and _ only');
    model.poses.push(name);
    for (const s of model.sprites) if (s.show.includes(pose)) s.show = [...s.show, name];
    addStandardStates(model, name);
    const usual = name === 'reload' || name === 'aim';
    if (!usual) addCostume(model, name);
    pose = name;
    toast(usual ? `Pose "${name}" added with its usual rule.` : `Pose "${name}" added as a costume: to switch to it, give it a key in Keybinds (← PANEL).`);
  }

  function remove() {
    const s = model.sprites.find(x => x.id === app.sprite);
    if (!s) return toast('Select a sprite first');
    if (model.sprites.length < 2) return toast('A model needs at least one sprite');
    const keyed = model.states.some(st => st.keys?.[s.id]);
    if (!confirm(`Remove "${s.id}"${keyed ? ' and its animation keys' : ''}? Its image file stays in the model folder; its children move up a level.`)) return;
    removeSprite(model, s.id);
    app.sprite = '';
  }
</script>

<section class="tree" aria-label="Sprites">
  <div class="tree-head" class:drop={over === '(top)'} role="row" tabindex="-1"
    ondragover={e => { e.preventDefault(); over = '(top)'; }} ondragleave={() => (over = '')} ondrop={e => drop(e, '')}>
    <span class="tree-title">Parts</span>
    {#each model.poses as p (p)}
      <button class="pose-col" aria-pressed={p === pose} onclick={() => (pose = p)} title="Edit the {p} pose">{p}</button>
    {/each}
  </div>
  <div class="tree-rows">
    {#each list as { sprite: s, depth } (s.id)}
      <div
        class="tree-row"
        class:selected={s.id === app.sprite}
        class:drop={over === s.id}
        role="row"
        tabindex="-1"
        draggable="true"
        ondragstart={e => { dragging = s.id; e.dataTransfer?.setData('text/plain', s.id); }}
        ondragend={() => { dragging = ''; over = ''; }}
        ondragover={e => { e.preventDefault(); over = s.id; }}
        ondragleave={() => (over = '')}
        ondrop={e => drop(e, s.id)}
      >
        <button class="row-icon" class:on={app.hidden.includes(s.id)} onclick={() => toggleIn('hidden', s.id)}
          aria-pressed={app.hidden.includes(s.id)} aria-label="Hide {s.id} while editing" title="Hide while editing (H). Not saved; OBS still shows it.">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="3" />{#if app.hidden.includes(s.id)}<line x1="4" y1="20" x2="20" y2="4" />{/if}</svg>
        </button>
        <button class="row-icon" class:on={app.locked.includes(s.id)} onclick={() => toggleIn('locked', s.id)}
          aria-pressed={app.locked.includes(s.id)} aria-label="Lock {s.id}" title="Lock (L): can't be grabbed on the canvas">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d={app.locked.includes(s.id) ? 'M8 11V8a4 4 0 0 1 8 0v3' : 'M8 11V8a4 4 0 0 1 7.5-2'} /></svg>
        </button>
        <button class="tree-name" class:faded={app.hidden.includes(s.id)} style="padding-left: {6 + depth * 14}px" onclick={() => (app.sprite = s.id)}>
          {#if depth}<span class="branch" aria-hidden="true">└</span>{/if}
          <span class="id">{s.id}</span>
          {#if movesLike(s)}<span class="tag spring" title="Moves like">{movesLike(s)}</span>{/if}
          {#if s.images.length > 1}<span class="tag anim" title="Drawings it can switch between">{s.images.length} drawings</span>{/if}
          {#if s.mask}<span class="tag mask">mask</span>{/if}
          {#if s.toggle}<span class="tag key" title="Hotkey shows or hides it">key {app.profile?.keys[s.toggle] ? keyName(app.profile.keys[s.toggle]) : '?'}</span>{/if}
          {#if s.while}<span class="tag anim" title="Only while this action is held">{s.while}</span>{/if}
          <span class="z" title="Stack order">{s.z}</span>
        </button>
        {#each model.poses as p (p)}
          <label class="pose-cell" class:current={p === pose}>
            <input type="checkbox" checked={s.show.includes(p)} onchange={e => tick(s, p, e.currentTarget.checked)} aria-label="{s.id} shows in {p}" />
          </label>
        {/each}
      </div>
    {/each}
  </div>
  <div class="tools spaced">
    <button onclick={addSprite}>+ Part</button>
    <button onclick={addPose}>+ Pose</button>
    <button onclick={remove} disabled={!app.sprite}>Remove</button>
    <button onclick={updateArt} title="Swap in the images of a newer PSD; the rig, poses and animations stay">Update art from PSD…</button>
  </div>
  <p class="hint">Drag a row onto another to make it follow that one. Ticks: the poses it shows in. Number: stack order.</p>
</section>
