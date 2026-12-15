<script lang="ts">
  // Animate mode, under the canvas: play, scrub, step frames or jump between keys, and one track of keys per
  // animated part. Click a key to go there; Shift+click picks several; drag picked keys along the track to
  // move them in time (together); Delete removes the picked ones. Keys: , and . step a frame, Shift jumps keys.
  import { onMount } from 'svelte';
  import { app } from '../store.svelte';
  import { clipLength } from '../../engine/engine';
  import { moveKeys, removeKey } from './tree';

  let { clip, time = $bindable(), speed, onion = $bindable() }: { clip: string; time: number; speed: number; onion: boolean } = $props();

  const FRAME = 1000 / 30;
  const st = $derived(app.model?.states.find(s => s.id === clip));
  const length = $derived(st ? clipLength(st) : 0);
  const tracks = $derived([...new Set([...(st?.keys ? Object.keys(st.keys) : []), ...(app.sprite ? [app.sprite] : [])])]);
  const keyTimes = $derived([...new Set(Object.values(st?.keys ?? {}).flatMap(l => l.map(k => k.t)))].sort((a, b) => a - b));
  let playing = $state(false);
  let picks = $state<{ id: string; t: number }[]>([]);
  $effect(() => { if (clip) picks = []; }); // another animation: nothing picked

  onMount(() => {
    let raf = 0, last = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (playing && length > 0) time = Math.round((time + (last ? (t - last) * speed : 0)) % length);
      last = t;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });
  const at = (ms: number) => `${(ms / (length || 1)) * 100}%`;
  const picked = (id: string, t: number) => picks.some(p => p.id === id && p.t === t);

  function stepFrame(dir: number) {
    playing = false;
    time = Math.max(0, Math.min(length, Math.round((Math.round(time / FRAME) + dir) * FRAME)));
  }
  function jumpKey(dir: number) {
    playing = false;
    const t = dir < 0 ? keyTimes.filter(k => k < time).at(-1) : keyTimes.find(k => k > time);
    if (t !== undefined) time = t;
  }
  function removePicked() {
    if (!st) return;
    for (const p of picks) removeKey(st, p.id, p.t);
    picks = [];
  }

  // dragging keys in time
  let drag: { x: number; width: number; length: number; keys: string; from: { id: string; t: number }[]; id: string; t: number; moved: boolean } | null = null;
  function keyDown(e: PointerEvent, id: string, t: number) {
    if (!st) return;
    e.preventDefault();
    if (e.shiftKey) {
      picks = picked(id, t) ? picks.filter(p => !(p.id === id && p.t === t)) : [...picks, { id, t }];
      return;
    }
    if (!picked(id, t)) picks = [{ id, t }];
    const line = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
    drag = { x: e.clientX, width: line.width || 1, length: length || 1, keys: JSON.stringify(st.keys), from: picks.map(p => ({ ...p })), id, t, moved: false };
  }
  function keyMove(e: PointerEvent) {
    if (!drag || !st) return;
    if (!e.buttons) { drag = null; return; } // let go outside the window
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 4) return;
    drag.moved = true;
    playing = false;
    const dt = Math.round((dx / drag.width) * drag.length / 10) * 10; // 10 ms steps, at the length the drag began with: it grows as the last key moves out
    st.keys = JSON.parse(drag.keys); // from where they were, so the move never piles up
    picks = moveKeys(st, drag.from, dt);
    time = Math.max(0, drag.t + dt);
  }
  function keyUp() {
    if (drag && !drag.moved) { app.sprite = drag.id; time = drag.t; playing = false; }
    drag = null;
  }

  function onkeydown(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (app.binding) return; // the key is being bound, not meant for the timeline
    if (!st || e.ctrlKey || e.altKey || t.closest('input, select, textarea')) return;
    if (e.key === ',' || e.key === '<') { jumpOrStep(-1, e); }
    else if (e.key === '.' || e.key === '>') { jumpOrStep(1, e); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && picks.length) { e.preventDefault(); removePicked(); }
  }
  function jumpOrStep(dir: number, e: KeyboardEvent) {
    e.preventDefault();
    if (e.shiftKey) jumpKey(dir); else stepFrame(dir);
  }
</script>

<!-- moves are followed on the window: the key's own button is redrawn as it moves -->
<svelte:window {onkeydown} onpointermove={keyMove} onpointerup={keyUp} onpointercancel={() => (drag = null)} />

<section class="timeline" aria-label="Timeline">
  {#if st}
    <div class="timeline-head">
      <button aria-pressed={playing} onclick={() => (playing = !playing)}>{playing ? '❚❚ Pause' : '▶ Play'}</button>
      <div class="tools" role="group" aria-label="Step">
        <button class="icon" onclick={() => jumpKey(-1)} title="Previous key (Shift+,)" aria-label="Previous key">⏮</button>
        <button class="icon" onclick={() => stepFrame(-1)} title="Back one frame, 1/30 s (,)" aria-label="Back one frame">◀</button>
        <button class="icon" onclick={() => stepFrame(1)} title="Forward one frame (.)" aria-label="Forward one frame">▶</button>
        <button class="icon" onclick={() => jumpKey(1)} title="Next key (Shift+.)" aria-label="Next key">⏭</button>
      </div>
      <input class="scrub" type="range" min="0" max={length || 1} step="10" bind:value={time} aria-label="Time in the animation" oninput={() => (playing = false)} />
      <span class="clock">{(time / 1000).toFixed(2)} s</span>
      <label class="check-inline" title="Show the model faintly at the keys before (red) and after (green) the playhead"><input type="checkbox" bind:checked={onion} /> Onion skin</label>
      {#if picks.length > 1}<button onclick={removePicked}>Delete {picks.length} keys</button>{/if}
    </div>
    <div class="tracks">
      {#each tracks as id (id)}
        <div class="track" class:selected={id === app.sprite}>
          <button class="track-name" onclick={() => (app.sprite = id)}>{id}</button>
          <div class="track-line">
            <span class="playhead" style="left: {at(time)}"></span>
            {#each st.keys?.[id] ?? [] as k (k.t)}
              <button class="key" class:here={k.t === Math.round(time)} class:picked={picked(id, k.t)} class:eased={!!k.ease} style="left: {at(k.t)}"
                aria-label="Key at {k.t} ms{k.ease ? `, ${k.ease}` : ''}" title="{k.t} ms{k.ease ? ` · ${k.ease}` : ''} · drag to move, Shift+click to pick more"
                onpointerdown={e => keyDown(e, id, k.t)}></button>
            {/each}
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <p class="hint">Pick an animation on the right.</p>
  {/if}
</section>
