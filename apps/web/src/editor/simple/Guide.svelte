<script lang="ts">
  // The Guide: sets up a model one part at a time. Each part is highlighted on the model with a picture of
  // it, and one question: "what is this?". Swinging parts get a second one: "where does it hang from?".
  // It ends with Try it and Save. Parts already set up come pre-picked, so it also works as a check-up.
  // Picking Head takes the parts drawn on it onto it, which reorders the list: the Guide skips parts it showed.
  // A multi-pose PSD has each part once per pose (idle-hair, aim-hair): an answer goes to the copies not shown yet.
  import { app, imageUrl, isDirty, problems, save, setAdvanced } from '../store.svelte';
  import type { Input } from '../../engine/engine';
  import type { Sprite } from '../../model/format';
  import { fitFace, makeHead } from '../../model/depth';
  import RigCanvas from '../rig/RigCanvas.svelte';
  import { rows } from '../rig/tree';
  import { TYPES } from './types';
  import TryIt from './TryIt.svelte';
  import { HANGS, partName, partType, plainProblem, poseOf, setPartType, twinsOf, type PartType } from './words';

  type Step = 'start' | 'part' | 'hang' | 'end';
  let step = $state<Step>('start');
  let i = $state(0);
  let placed = $state(false);
  let fake = $state<Input>({ x: 0, y: 0, held: [], n: {} });
  let sizes = $state<Record<string, [number, number]>>({});
  let seen = $state<string[]>([]); // parts shown so far, in order
  let copied = $state<string[]>([]); // parts that got the answer of the same part in another pose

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

  function setUp(x: Sprite, t: PartType, inPose: string) {
    const fresh = !x.look && x.brow === undefined;
    setPartType(x, t);
    if (fresh && (t === 'pupils' || t === 'brows')) fitFace(model, x, sizes); // pupils may move into the eyes
    if (t === 'head') makeHead(model, x, sizes);
    if (!x.show.length) x.show = [inPose]; // hidden in the PSD (a closed eye, an open mouth): now it has a job
  }
  // the same part in the other poses, not shown yet: it gets the same answers
  const twins = () => (s ? twinsOf(model, s.id).filter(x => !seen.includes(x.id)) : []);
  function pick(t: PartType) {
    if (!s) return;
    const id = s.id, more = twins();
    setUp(s, t, pose);
    for (const x of more) setUp(x, t, poseOf(model, x.id));
    copied = [...new Set([...copied, ...more.map(x => x.id)])];
    i = order.indexOf(id); // a head or pupils can move in the list
    if (HANGS.includes(t)) { step = 'hang'; placed = false; } else next();
  }
  function next() {
    // only a point placed now goes to the other poses' copies: "Keep it where it is" keeps theirs too
    if (step === 'hang' && placed && s?.origin) for (const x of twins()) x.origin = [...s.origin];
    const skip = (id: string) => seen.includes(id) || copied.includes(id);
    const after = order.findIndex((id, k) => k > i && !skip(id)), k = after >= 0 ? after : order.findIndex(id => !skip(id));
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
    copied = [];
    go(0);
  }
  const at = $derived(Math.max(0, seen.indexOf(order[i])));
  const total = $derived(order.length - copied.filter(id => !seen.includes(id)).length); // the parts it asks about
  async function finish() {
    await save();
    if (!isDirty()) app.view = 'panel'; // a failed save keeps the edits here, with its message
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
      <p class="note">{order.length} {order.length === 1 ? 'part' : 'parts'}, a couple of minutes. Parts that are already set up come pre-picked: just press <b>Keep as it is</b>.</p>
      <button class="cta wide" onclick={begin}>Start</button>

    {:else if step === 'end'}
      <h3>{order.length === 1 ? 'The part is set up!' : `All ${order.length} parts are set up!`}</h3>
      <p>Try it below to see the model move. Press <b>Save</b> to keep everything.</p>
      <button class="cta wide" onclick={finish}>Save and finish</button>
      <div class="row-buttons">
        <button onclick={() => { step = 'part'; go(order.indexOf(seen[seen.length - 1])); }}>← Back</button>
        <button onclick={() => (app.view = 'rig')}>Fine-tune in Edit model</button>
      </div>

    {:else if s}
      <div class="progress" aria-label="Part {at + 1} of {total}"><i style:width="{((at + (step === 'hang' ? 0.5 : 0)) / total) * 100}%"></i></div>
      <p class="dim step-count">Part {at + 1} of {total}</p>
      <div class="part-preview"><img src={imageUrl(s.images[0].src)} alt="" /></div>
      <h3>{partName(model, s.id)}</h3>

      {#if step === 'part'}
        <h4>What is this?</h4>
        <div class="type-grid">
          {#each TYPES as t (t.id)}
            <button class="type" class:on={type === t.id} aria-pressed={type === t.id} title={t.hint} onclick={() => pick(t.id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{@html t.icon}</svg><span>{t.label}</span>
            </button>
          {/each}
        </div>
        {#if !type}<p class="note">This part was fine-tuned in Advanced. Picking a type starts it over; <b>Keep as it is</b> leaves it so.</p>
        {:else}<p class="note">{TYPES.find(t => t.id === type)?.hint}.</p>{/if}
        {#if !s.show.length}<p class="note warn">This part was hidden in the PSD, often a closed eye or an open mouth. Pick what it is and it starts showing; <b>Keep as it is</b> leaves it hidden.</p>{/if}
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
      <b>Something in this model needs fixing in Advanced:</b>
      <ul>{#each problems() as p, i (i)}<li>{plainProblem(p)}</li>{/each}</ul>
      <button onclick={() => { setAdvanced(true); app.view = 'rig'; }}>Open Advanced to fix it</button>
    </div>
  {/if}

  {#if step === 'end'}<TryIt bind:input={fake} />{/if}
</div>
