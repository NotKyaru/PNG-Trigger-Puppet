<script lang="ts">
  // The Rig editor, in three modes so each shows only what it needs:
  //   Build:   parts list, canvas (drag places parts at rest), the selected part's settings
  //   Animate: parts list, canvas (drag sets keys at the playhead), timeline, the key's values
  //   Test:    the canvas alone, with Reload / Aim / Fire and live input
  // Same edits and Save as the control panel; RIG in the header switches back and forth.
  import { app, problems } from '../store.svelte';
  import type { Input } from '../../engine/engine';
  import { keyName } from '../keys';
  import SpriteTree from './SpriteTree.svelte';
  import RigCanvas, { type Tool } from './RigCanvas.svelte';
  import Inspector from './Inspector.svelte';
  import Timeline from './Timeline.svelte';
  import KeyPanel from './KeyPanel.svelte';

  type Mode = 'build' | 'animate' | 'test';
  let mode = $state<Mode>('build');
  let pose = $state(app.model?.poses.includes(app.live.pose) ? app.live.pose : app.model?.poses[0] ?? '');
  let tool = $state<Tool>('move');
  let speed = $state(1);
  let shakes = $state(0);
  let live = $state(false);
  let fake = $state<Input>({ x: 0, y: 0, held: [], n: {} });
  /** Animate: the state whose animation is edited, and the playhead (ms). */
  let clip = $state('');
  let time = $state(0);
  let onion = $state(false);
  let canvas: RigCanvas;
  let sizes = $state<Record<string, [number, number]>>({});
  const hotkeys = $derived([...new Set([...app.model?.sprites.flatMap(s => (s.toggle ? [s.toggle] : [])) ?? [], ...app.model?.states.flatMap(s => (s.mode === 'switch' && s.action ? [s.action] : [])) ?? []])]);

  const TOOLS: { id: Tool; key: string; label: string; hint: string }[] = [
    { id: 'move', key: 'V', label: 'Move', hint: 'Drag a part to move it (Shift: one axis). Drag empty space to pan.' },
    { id: 'rotate', key: 'R', label: 'Rotate', hint: 'Drag anywhere to turn the selected part around its pivot (Shift: 15° steps).' },
    { id: 'scale', key: 'S', label: 'Scale', hint: 'Drag away from the pivot to grow, toward it to shrink (Shift: 0.1 steps).' },
    { id: 'pivot', key: 'P', label: 'Pivot', hint: 'Click or drag to place the point the selected part turns around.' },
  ];
  const tools = $derived(mode === 'animate' ? TOOLS.filter(t => t.id === 'move' || t.id === 'rotate') : TOOLS);

  function setMode(m: Mode) {
    mode = m;
    if (m === 'animate') {
      const states = app.model?.states ?? [];
      if (!states.some(s => s.id === clip)) clip = firstClip();
      const st = states.find(s => s.id === clip);
      if (st) pose = st.pose;
      if (tool !== 'move' && tool !== 'rotate') tool = 'move';
    }
  }

  /** The animation to open: one with keys, else one that plays once, else the first rule. */
  function firstClip() {
    const states = app.model?.states ?? [];
    return (states.find(s => s.keys) ?? states.find(s => s.mode === 'press') ?? states[0])?.id ?? '';
  }
  // an undo or a deleted pose or rule can take away the one on screen: fall back to one that exists
  $effect(() => {
    const m = app.model;
    if (!m) return;
    if (!m.poses.includes(pose)) pose = m.poses[0] ?? '';
    if (clip && !m.states.some(s => s.id === clip)) clip = firstClip();
  });

  const tap = (a: string) => (fake = { ...fake, n: { ...fake.n, [a]: (fake.n[a] ?? 0) + 1 } });
  const hold = (a: string, on: boolean) =>
    (fake = on ? { ...fake, held: [...fake.held, a], n: { ...fake.n, [a]: (fake.n[a] ?? 0) + 1 } } : { ...fake, held: fake.held.filter(h => h !== a) });
  const holding = (a: string) => fake.held.includes(a);
  const toggleIn = (list: 'locked' | 'hidden', id: string) =>
    (app[list] = app[list].includes(id) ? app[list].filter(x => x !== id) : [...app[list], id]);

  function onkeydown(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (app.binding) return; // the key is being bound to an action, not meant for the tools
    if (e.ctrlKey || e.altKey || e.metaKey || t.closest('input, select, textarea')) return;
    const k = e.key.toLowerCase();
    const found = tools.find(x => x.key.toLowerCase() === k);
    if (found && mode !== 'test') { tool = found.id; e.preventDefault(); }
    else if (k === 'h' && app.sprite) toggleIn('hidden', app.sprite);
    else if (k === 'l' && app.sprite) toggleIn('locked', app.sprite);
  }
</script>

<svelte:window {onkeydown} />

<div class="rig" class:testing={mode === 'test'}>
  {#if problems().length}
    <section class="problems rig-problems">
      <h2>Problems · fix these to save</h2>
      <ul>{#each problems() as p, i (i)}<li>{p}</li>{/each}</ul>
    </section>
  {/if}
  {#if mode !== 'test'}<SpriteTree bind:pose />{/if}
  <div class="rig-center">
    <div class="rig-bar">
      <div class="mode-switch" role="group" aria-label="Editor mode">
        <button aria-pressed={mode === 'build'} onclick={() => setMode('build')} title="Place parts and set how they move">Build</button>
        <button aria-pressed={mode === 'animate'} onclick={() => setMode('animate')} title="Key the reload and other animations">Animate</button>
        <button aria-pressed={mode === 'test'} onclick={() => setMode('test')} title="Try it with Reload, Aim, Fire and the mouse">Test</button>
      </div>
      {#if mode !== 'test'}
        <div class="tool-switch" role="group" aria-label="Tool">
          {#each tools as t (t.id)}
            <button aria-pressed={tool === t.id} onclick={() => (tool = t.id)} title="{t.label} ({t.key}): {t.hint}">{t.label}</button>
          {/each}
        </div>
      {/if}
      <span class="spacer"></span>
      {#if mode !== 'animate'}<button onclick={() => shakes++} title="Jolt the model to see the physics settle">Shake</button>{/if}
      <label class="dim speed">Speed
        <select bind:value={speed} aria-label="Playback speed">
          <option value={1}>1×</option><option value={0.5}>½×</option><option value={0.25}>¼×</option>
        </select>
      </label>
      <button onclick={() => canvas.resetView()} title="Fit the model in view">Fit</button>
    </div>
    {#if mode === 'build'}
      <div class="rig-bar sub">
        <span class="dim hint-line">Editing <b>{pose}</b> (pick the pose above the parts list). {TOOLS.find(t => t.id === tool)?.hint} Alt+click picks the part behind; middle-drag pans.</span>
      </div>
    {/if}
    <RigCanvas bind:this={canvas} {pose} testing={mode === 'test'} {live} bind:fake {tool} {speed} {shakes} bind:sizes
      clip={mode === 'animate' ? clip : ''} {time} animate={mode === 'animate'} onion={mode === 'animate' && onion} />
    {#if mode === 'animate'}
      <Timeline {clip} bind:time {speed} bind:onion />
    {:else if mode === 'test'}
      <div class="rig-bar test-bar">
        <label class="check-inline"><input type="checkbox" bind:checked={live} /> Live keyboard and mouse</label>
        {#if !live}
          <button onclick={() => tap('reload')}>Reload</button>
          <button aria-pressed={holding('aim')} onclick={() => hold('aim', !holding('aim'))}>Hold aim</button>
          <button aria-pressed={!!fake.mic} onpointerdown={() => (fake = { ...fake, mic: 100 })} onpointerup={() => (fake = { ...fake, mic: 0 })} onpointerleave={() => fake.mic && (fake = { ...fake, mic: 0 })} title="As if you were talking into the microphone">Talk (hold)</button>
          <button aria-pressed={holding('fire')} onpointerdown={() => hold('fire', true)} onpointerup={() => hold('fire', false)} onpointerleave={() => holding('fire') && hold('fire', false)}>Fire (hold)</button>
          {#each hotkeys as a (a)}
            <button onclick={() => tap(a)}>{app.profile?.keys[a] ? keyName(app.profile.keys[a]) : a}</button>
          {/each}
          <span class="dim">Drag on the canvas to move the "mouse".</span>
        {/if}
      </div>
    {/if}
  </div>
  {#if mode === 'build'}<Inspector {sizes} />{:else if mode === 'animate'}<KeyPanel bind:clip bind:time bind:pose />{/if}
</div>
