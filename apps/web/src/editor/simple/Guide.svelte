<script lang="ts">
  // The Guide: sets up a model one part at a time. Each part is highlighted on the model with a picture of
  // it, and one question: "what is this?". Swinging parts get a second one: "where does it hang from?".
  // It ends with Try it and Save. Parts already set up come pre-picked, so it also works as a check-up.
  // Picking Head takes the parts drawn on it onto it, which reorders the list: the Guide skips parts it showed.
  import { app, imageUrl, problems, save, setAdvanced } from '../store.svelte';
  import type { Input } from '../../engine/engine';
  import { fitFace, makeHead } from '../../model/depth';
  import RigCanvas from '../rig/RigCanvas.svelte';
  import { rows } from '../rig/tree';
  import { TYPES } from './types';
  import TryIt from './TryIt.svelte';
  import { HANGS, partType, setPartType, type PartType } from './words';

  type Step = 'start' | 'part' | 'hang' | 'end';
  let step = $state<Step>('start');
  let i = $state(0);
  let placed = $state(false);
  let fake = $state<Input>({ x: 0, y: 0, held: [], n: {} });
  let sizes = $state<Record<string, [number, number]>>({});
  let seen = $state<string[]>([]); // parts shown so far, in order

  const model = $derived(app.model!);
  // the parts list order: front-most first, children under their parent (same as Edit model)
  const order = $derived(rows(model).map(r => r.sprite.id));
  const s = $derived(model.sprites.find(x => x.id === order[i]));
  const type = $derived(s ? partType(s) : '');
  let pose = $state(app.model?.poses[0] ?? '');
  app.sprite = ""; // start with nothing highlighted

  // show the part in a pose it is in, and keep the canvas selection on it
  function go(k: number) {
    i = Math.max(0, Math.min(order.length - 1, k));
    placed = false;
    const x = model.sprites.find(p => p.id === order[i]);
    app.sprite = x?.id ?? '';
    if (x && !seen.includes(x.id)) seen.push(x.id);
    if (x && !x.show.includes(pose)) pose = x.show[0] ?? model.poses[0];
  }
  // clicking another part on the model jumps to it
  $effect(() => {
    const k = order.indexOf(app.sprite);
    if (step === 'part' && k >= 0 && k !== i) go(k);
  });

  function pick(t: PartType) {
    if (!s) return;
    const fresh = !s.look && s.brow === undefined;
    setPartType(s, t);
    if (fresh && (t === 'pupils' || t === 'brows')) { const id = s.id; fitFace(model, s, sizes); i = order.indexOf(id); } // pupils may move into the eyes
    if (t === 'head') { const id = s.id; makeHead(model, s, sizes); i = order.indexOf(id); }
    if (!s.show.length) s.show = [pose]; // hidden in the PSD (a closed eye, an open mouth): now it has a job
    if (HANGS.includes(t)) { step = 'hang'; placed = false; } else next();
  }
  function next() {
    const after = order.findIndex((id, k) => k > i && !seen.includes(id)), k = after >= 0 ? after : order.findIndex(id => !seen.includes(id));
    if (k >= 0) { step = 'part'; go(k); }
    else { step = 'end'; app.sprite = ''; fake = { x: 0, y: 0, held: [], n: {} }; }
  }
  function back() {
    const j = seen.indexOf(order[i]);
    if (step === 'hang') step = 'part';
    else if (j > 0) go(order.indexOf(seen[j - 1]));
    else step = 'start';
  }
  function begin() {
    step = 'part';
    seen = [];
    go(0);
  }
  const at = $derived(Math.max(0, seen.indexOf(order[i])));
  async function finish() {
    await save();
    if (!problems().length) app.view = 'panel';
  }
  const HANG_HINT: Partial<Record<PartType, string>> = {
    hair: 'the roots, where the hair meets the head',
    tail: 'where the tail joins the body',
    chain: 'the point the chain hangs from',
    cloth: 'the top edge, where it is attached',
  };
</script>

<div class="simple edit-simple guide-screen">
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="edit-canvas" onpointerup={() => step === 'hang' && (placed = true)}>
    <RigCanvas {pose} testing={step === 'end'} live={false} bind:fake tool={step === 'hang' ? 'pivot' : 'select'} handles={false} speed={1} shakes={0} clip="" time={0} animate={false} bind:sizes />
  </div>

  <aside class="guide-card float" aria-label="Guide">
    {#if step === 'start'}
      <h3>Let's set up {model.name}</h3>
      <p>I'll show you each part of the model, one at a time. You tell me what it is: hair, a tail, a mouth, eyes…</p>
      <p class="note">{order.length} parts, a couple of minutes. Parts that are already set up come pre-picked: just press <b>Keep</b>.</p>
      <button class="cta wide" onclick={begin}>Start</button>

    {:else if step === 'end'}
      <h3>All {order.length} parts are set up!</h3>
      <p>Try it below to see the model move. Press <b>Save</b> to keep everything.</p>
      <button class="cta wide" onclick={finish}>Save and finish</button>
      <div class="row-buttons">
        <button onclick={() => { step = 'part'; go(order.indexOf(seen[seen.length - 1])); }}>← Back</button>
        <button onclick={() => (app.view = 'rig')}>Fine-tune in Edit model</button>
      </div>

    {:else if s}
      <div class="progress" aria-label="Part {at + 1} of {order.length}"><i style:width="{((at + (step === 'hang' ? 0.5 : 0)) / order.length) * 100}%"></i></div>
      <p class="dim step-count">Part {at + 1} of {order.length}</p>
      <div class="part-preview"><img src={imageUrl(s.images[0].src)} alt="" /></div>
      <h3>{s.id}</h3>

      {#if step === 'part'}
        <h4>What is this?</h4>
        <div class="type-grid">
          {#each TYPES as t (t.id)}
            <button class="type" class:on={type === t.id} aria-pressed={type === t.id} title={t.hint} onclick={() => pick(t.id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{@html t.icon}</svg><span>{t.label}</span>
            </button>
          {/each}
        </div>
        {#if !type}<p class="note">This part was fine-tuned in Advanced. Picking a type starts it over; <b>Keep</b> leaves it as it is.</p>
        {:else}<p class="note">{TYPES.find(t => t.id === type)?.hint}.</p>{/if}
        {#if !s.show.length}<p class="note warn">This part was hidden in the PSD, often a closed eye or an open mouth. Pick what it is and it starts showing; <b>Keep</b> leaves it hidden.</p>{/if}
        <div class="row-buttons">
          <button onclick={back}>← Back</button>
          <button onclick={next}>Keep as it is ▸</button>
        </div>

      {:else}
        <h4>Where does it hang from?</h4>
        <p>Click on the model at {HANG_HINT[type as PartType] ?? 'the point it swings from'}. The circle marks the point.</p>
        <div class="row-buttons">
          <button onclick={back}>← Back</button>
          <button class:cta={placed} onclick={next}>{placed ? 'Next ▸' : s.origin ? 'Keep it where it is ▸' : 'Skip, keep the middle ▸'}</button>
        </div>
      {/if}
    {/if}
  </aside>

  {#if problems().length}
    <div class="problems-card float problems-left" role="alert">
      <b>Can't save yet:</b>
      <ul>{#each problems() as p (p)}<li>{p}</li>{/each}</ul>
      <button onclick={() => setAdvanced(true)}>Open Advanced to fix it</button>
    </div>
  {/if}

  {#if step === 'end'}<TryIt bind:input={fake} />{/if}
</div>
