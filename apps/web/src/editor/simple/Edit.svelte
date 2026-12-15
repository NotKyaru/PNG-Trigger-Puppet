<script lang="ts">
  // The simple Edit model screen: click a part on the model and a card asks what it is in plain choices
  // (how it moves, when it shows, front or back, where on the head). The parts list shows every part with an eye per pose.
  // Moving, rotating, animating and the fine physics live in Advanced (the Rig editor).
  import { app, problems, setAdvanced } from '../store.svelte';
  import type { Input } from '../../engine/engine';
  import type { Sprite } from '../../model/format';
  import { canLeave, fitFace, headFor, makeHead, placeOf, setPlace, within, type Place } from '../../model/depth';
  import RigCanvas from '../rig/RigCanvas.svelte';
  import { rows } from '../rig/tree';
  import { applyPreset, BEND, canBend, detectPreset, maxAmount, PRESETS, type PresetName } from '../rig/presets';
  import { MOVES, SHOWS, typeIcon, typeLabel } from './types';
  import Choice from './Choice.svelte';
  import Tip from './Tip.svelte';
  import TryIt from './TryIt.svelte';
  import { partName, pickOf, plainProblem, setPartType, setShowWhen, showWhen, strengths, toFront } from './words';

  let pose = $state(app.model?.poses.includes(app.live.pose) ? app.live.pose : app.model?.poses[0] ?? '');
  let trying = $state(false);
  let live = $state(false);
  let placing = $state(false);
  let shakes = $state(0);
  let fake = $state<Input>({ x: 0, y: 0, held: [], n: {} });
  let partBox = $state<{ l: number; t: number; r: number; b: number } | null>(null);
  let width = $state(0), height = $state(0);
  let sizes = $state<Record<string, [number, number]>>({});

  // the part's card sits beside the part (right, else left); with no room, it docks on the right
  const CARD_W = 330, PARTS_RIGHT = 292;
  const cardAt = $derived.by(() => {
    if (!partBox || !width || height < 600) return ''; // short window (small laptop): docked, full height
    let x = partBox.r + 24;
    if (x + CARD_W > width - 16) x = partBox.l - 24 - CARD_W;
    if (x < PARTS_RIGHT) return '';
    const top = Math.round(Math.max(80, Math.min(partBox.t - 40, height - 520))); // room for the whole card
    return `left: ${Math.round(x)}px; right: auto; top: ${top}px; bottom: auto; max-height: ${height - top - 90}px`;
  });

  const model = $derived(app.model!);
  const list = $derived(rows(model));
  const s = $derived(model.sprites.find(x => x.id === app.sprite));
  const preset = $derived(s ? detectPreset(s) : null);
  const when = $derived(s ? showWhen(s) : 'always');
  const head = $derived(s && headFor(model, s));
  const PLACE_OPTIONS: { id: Place; label: string }[] = [{ id: 'back', label: 'Behind' }, { id: 'level', label: 'Level' }, { id: 'face', label: 'Face' }, { id: 'front', label: 'In front' }];

  const toggleShow = (x: Sprite) => (x.show = x.show.includes(pose) ? x.show.filter(p => p !== pose) : [...x.show, pose]);
  function setMove(name: PresetName) {
    if (s) applyPreset(s, name, Math.min(preset && preset.name !== 'none' ? preset.amount : 1, maxAmount(name)));
  }
  /** Pupils look around, brows lift; fitted to the art when first picked. */
  function setFace(x: Sprite, v: 'none' | 'pupils' | 'brows') {
    if (v === 'none') { delete x.look; delete x.brow; return; }
    const fresh = !x.look && x.brow === undefined;
    setPartType(x, v);
    if (fresh) fitFace(model, x, sizes);
  }
  function startTrying(on: boolean) {
    trying = on;
    placing = false;
    fake = { x: 0, y: 0, held: [], n: {} };
  }
</script>

<div class="simple edit-simple" bind:clientWidth={width} bind:clientHeight={height}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="edit-canvas" onpointerup={() => (placing = false)}>
    <RigCanvas {pose} testing={trying} {live} bind:fake tool={placing ? 'pivot' : 'select'} handles={false} speed={1} {shakes} clip="" time={0} animate={false} bind:partBox bind:sizes />
  </div>

  {#if !trying}
  <div class="pose-pill float" role="group" aria-label="Pose to edit">
    <span class="tryit-label">Pose</span>
    {#each model.poses as p (p)}
      <button class="pill" aria-pressed={p === pose} onclick={() => (pose = p)}>{p}</button>
    {/each}
  </div>
  {/if}

  {#if !trying}
    <aside class="parts float" aria-label="Parts">
      <h3>Parts <small class="dim">in "{pose}"</small></h3>
      <div class="part-rows">
        {#each list as { sprite: x, depth } (x.id)}
          <div class="part-row" class:on={x.id === app.sprite} class:hidden={!x.show.includes(pose)}>
            <button class="part-pick" style="padding-left: {8 + depth * 12}px" onclick={() => (app.sprite = x.id)}>
              <span class="part-icon"><svg viewBox="0 0 24 24" aria-hidden="true">{@html typeIcon(x)}</svg></span>
              <span class="part-name"><b>{partName(model, x.id)}</b><small>{typeLabel(x)}</small></span>
            </button>
            <button class="eye" aria-pressed={x.show.includes(pose)} aria-label="Show {partName(model, x.id)} in {pose}" title={x.show.includes(pose) ? `Shown in "${pose}": click to hide it in this pose` : `Hidden in "${pose}": click to show it`} onclick={() => toggleShow(x)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="3" />{#if !x.show.includes(pose)}<line x1="4" y1="20" x2="20" y2="4" />{/if}</svg>
            </button>
          </div>
        {/each}
      </div>
    </aside>
  {/if}

  {#if s && !trying}
    <aside class="part-card float" style={cardAt} aria-label="Part {partName(model, s.id)}">
      <button class="close" aria-label="Close" onclick={() => (app.sprite = '')}>✕</button>
      <h3>{partName(model, s.id)}</h3>

      <h4>How does it move?</h4>
      <div class="type-grid">
        {#each MOVES as m (m.id)}
          <button class="type" class:on={preset?.name === m.id} aria-pressed={preset?.name === m.id} title={PRESETS[m.id].hint} onclick={() => setMove(m.id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">{@html m.icon}</svg><span>{m.label}</span>
          </button>
        {/each}
      </div>
      {#if !preset}
        <p class="note">Fine-tuned in Advanced. Picking one here starts it over.</p>
      {:else if preset.name !== 'none'}
        {@const strength = strengths(preset.name)}
        <p class="note">{PRESETS[preset.name].hint}.</p>
        <p class="choice-label">How much it moves</p>
        <Choice label="How much it moves" value={pickOf(strength, preset.amount, 0.03)} onpick={v => applyPreset(s, preset.name, strength[v])}
          options={[{ id: 'gentle', label: 'Gentle' }, { id: 'normal', label: 'Normal' }, { id: 'strong', label: 'Strong' }]} />
        {#if canBend(preset.name)}
          <p class="choice-label">Bends along its length</p>
          <Choice label="Bends along its length" value={s.bend ? 'bendy' : 'stiff'} onpick={v => { if (v === 'bendy') s.bend = BEND[preset.name] ?? 0.8; else delete s.bend; }}
            options={[{ id: 'stiff', label: 'Stiff' }, { id: 'bendy', label: 'Bendy' }]} />
        {/if}
        <div class="row-buttons">
          <button class:on={placing} aria-pressed={placing} onclick={() => (placing = !placing)}>{placing ? 'Now click where it hangs from' : 'Set where it hangs from'}</button>
          {#if s.origin}<button onclick={() => delete s.origin} title="It hangs from the middle of the part again">Back to the middle</button>{/if}
        </div>
      {/if}

      <h4>When does it show?</h4>
      <div class="type-grid">
        {#each SHOWS as o (o.id)}
          <button class="type" class:on={when === o.id} aria-pressed={when === o.id} title={o.hint} onclick={() => setShowWhen(s, o.id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">{@html o.icon}</svg><span>{o.label}</span>
          </button>
        {/each}
      </div>
      {#if when === 'other'}<p class="note">A mix set up in Advanced. Picking one here replaces it.</p>
      {:else}<p class="note">{SHOWS.find(o => o.id === when)?.hint}.</p>{/if}

      {#if s.turn}
        <h4>Turns in 3D</h4>
        <p class="note">This is the head: it turns with your mouse and looks around now and then. The parts on it slide by where they are on it.</p>
        <p class="choice-label">Head shape</p>
        <Choice label="Head shape" value={s.turn.curve ? 'round' : 'flat'} onpick={v => { if (v === 'round') s.turn!.curve = 1; else delete s.turn!.curve; }}
          options={[{ id: 'flat', label: 'Flat' }, { id: 'round', label: 'Round' }]} />
        <p class="note">Round: the face moves more than the outline as it turns, like a real head.</p>
        <div class="row-buttons"><button onclick={() => delete s.turn}>It isn't the head</button></div>
      {:else if !head}
        <h4>Turns in 3D</h4>
        <div class="row-buttons"><button onclick={() => makeHead(model, s, sizes)}>This is the head</button></div>
        <p class="note">The head turns with your mouse; the eyes, mouth and hair drawn on it come along.</p>
      {:else if !within(model, head.id, s.id)}
        <h4>Where on the head is it?</h4>
        <Choice label="Where on the head is it?" value={placeOf(model, s, head, sizes)} onpick={v => setPlace(model, s, head, v, sizes)}
          options={canLeave(model, s, head) ? [{ id: 'off', label: 'Not on it' }, ...PLACE_OPTIONS] : PLACE_OPTIONS} />
        <p class="note">Behind: back hair. Level: ears. Face: eyes, mouth, brows. In front: bangs, a nose. The further from the head, the more it slides as the head turns.</p>
      {/if}

      {#if !s.turn && (!head || within(model, s.id, head.id))}
        <h4>Face part</h4>
        <Choice label="Face part" value={s.look ? 'pupils' : s.brow !== undefined ? 'brows' : 'none'} onpick={v => setFace(s, v)}
          options={[{ id: 'none', label: 'Neither' }, { id: 'pupils', label: 'Pupils' }, { id: 'brows', label: 'Brows' }]} />
        {#if s.look}<p class="note">They look where the head looks, a step ahead of it, dart around a little and close with the eyes.</p>
        {:else if s.brow !== undefined}<p class="note">They lift when you talk louder and dip a little while you aim or reload.</p>{/if}
      {/if}

      <h4>Front or back</h4>
      <div class="row-buttons">
        <button onclick={() => toFront(model, s.id, true)}>Bring to front</button>
        <button onclick={() => toFront(model, s.id, false)}>Send to back</button>
      </div>
    </aside>
  {/if}

  {#if problems().length}
    <div class="problems-card float" role="alert">
      <b>Something in this model needs fixing in Advanced:</b>
      <ul>{#each problems() as p, i (i)}<li>{plainProblem(p)}</li>{/each}</ul>
      <button onclick={() => setAdvanced(true)}>Open Advanced to fix it</button>
    </div>
  {/if}

  {#if trying}
    <TryIt bind:input={fake}>
      <label class="check-inline"><input type="checkbox" bind:checked={live} /> My keyboard and mouse</label>
      <button class="pill" onclick={() => startTrying(false)}>Done</button>
    </TryIt>
  {:else}
    <div class="tryit float" role="group" aria-label="Test">
      <button class="pill" onclick={() => shakes++} title="Jolt the model to see hair and tails swing">Shake it</button>
      <button class="pill cta" onclick={() => startTrying(true)}>Try it ▸</button>
    </div>
  {/if}

  {#if !s && !trying}
    <Tip id="edit" place="tip-edit">
      <b>Click a part of the model</b> to say what it is: hair and tails swing, mouths open when you talk, eyes blink.<br />
      The eye in the parts list hides a part in this pose. Press <b>Save</b> when you like it.
    </Tip>
  {/if}
</div>
