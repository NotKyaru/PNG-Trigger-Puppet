<script lang="ts" module>
  // which folded sections are open, kept while you click from part to part
  const open = $state({ physics: false, placement: false, visibility: false, reacts: false, turn: false, image: false });
</script>

<script lang="ts">
  // Build mode, on the right: the selected part. Name, what it follows and how it moves are always shown;
  // everything else is folded away in sections.
  import { untrack } from 'svelte';
  import { app, imageUrl, listenKey, pickImage, toast } from '../store.svelte';
  import { keyName } from '../keys';
  import type { Sprite } from '../../model/format';
  import { absorbPart, isWithin, removeDrawing, renameSprite, setParent } from './tree';
  import { applyPreset, detectPreset, maxAmount, PRESETS, type PresetName } from './presets';
  import { fieldNumber, keyClash } from '../rules';

  /** Size of each part's first drawing, once the art has loaded. */
  let { sizes = {} }: { sizes?: Record<string, [number, number]> } = $props();

  const model = $derived(app.model!);
  const s = $derived(model.sprites.find(x => x.id === app.sprite));
  const parents = $derived(s ? model.sprites.filter(x => !isWithin(model, x.id, s.id)).map(x => x.id) : []);
  const actions = $derived([...new Set([...Object.keys(app.profile?.keys ?? {}), ...model.states.flatMap(x => (x.action ? [x.action] : []))])].sort());
  const preset = $derived(s ? detectPreset(s) : null);
  /** Inside a part that turns in 3D, so its depth counts. */
  const carried = $derived(!!s && model.sprites.some(t => t.turn && t.id !== s.id && isWithin(model, s.id, t.id)));
  /** The head it is on (or is), in canvas px: how far depth, looking and lifting reach on the sliders. */
  const head = $derived(s ? model.sprites.find(t => t.turn && isWithin(model, s.id, t.id)) : undefined);
  const headPx = $derived(head && sizes[head.id] ? ((sizes[head.id][0] + sizes[head.id][1]) / 2) * head.scale : 0);
  const depthEnd = $derived(Math.min(10000, Math.max(600, Math.ceil(headPx / 100) * 100)));
  const faceEnd = $derived(Math.min(1000, Math.max(100, Math.ceil(headPx / 100) * 10)));
  // slider ends also reach the part's own value (from a file or the simple screens); read untracked, so dragging
  // to an end never moves that end away under the pointer
  const lo = (end: number, p: Sprite, v: (p: Sprite) => number) => Math.min(end, untrack(() => v(p)));
  const hi = (end: number, p: Sprite, v: (p: Sprite) => number) => Math.max(end, untrack(() => v(p)));

  type Field = { label: string; get: (s: Sprite) => number; set: (s: Sprite, v: number) => void; min: number; max: number; step: number; unit?: string; hint?: string };
  const physics: Field[] = [
    { label: 'Follow-through', get: s => s.drag, set: (s, v) => (s.drag = v), min: 0, max: 1, step: 0.05, hint: 'Trails behind its parent and catches up' },
    { label: 'Springiness', get: s => s.spring, set: (s, v) => (s.spring = v), min: 0, max: 1, step: 0.05, hint: 'Overshoots and bounces back (needs follow-through)' },
    { label: 'Tilt from trailing', get: s => s.rotDrag, set: (s, v) => (s.rotDrag = v), min: -10, max: 10, step: 0.5, unit: '°', hint: 'Degrees per 10 px it trails (needs follow-through)' },
    { label: 'Tilt from up/down', get: s => s.rotDragY, set: (s, v) => (s.rotDragY = v), min: -10, max: 10, step: 0.5, unit: '°', hint: 'Degrees per 10 px it trails up or down: swings on the talk hop and bobs (needs follow-through)' },
    { label: 'Tilt limit', get: s => s.rotLimit, set: (s, v) => (s.rotLimit = v), min: 0, max: 180, step: 1, unit: '°' },
    { label: 'Squash', get: s => s.squash, set: (s, v) => (s.squash = v), min: 0, max: 1, step: 0.05, hint: 'Stretches when moving up and down' },
    { label: 'Wobble sideways', get: s => s.wobble.x, set: (s, v) => (s.wobble.x = v), min: -60, max: 60, step: 1, unit: ' px' },
    { label: 'Wobble up/down', get: s => s.wobble.y, set: (s, v) => (s.wobble.y = v), min: -60, max: 60, step: 1, unit: ' px' },
    { label: 'Wobble tilt', get: s => s.wobble.rot, set: (s, v) => (s.wobble.rot = v), min: 0, max: 20, step: 0.5, unit: '°' },
    { label: 'Wobble speed', get: s => s.wobble.speed, set: (s, v) => (s.wobble.speed = v), min: 0, max: 4, step: 0.05, unit: ' Hz' },
  ];
  const reacts: Field[] = [
    { label: 'Extra mouse lean', get: s => s.lean, set: (s, v) => (s.lean = v), min: -1, max: 1, step: 0.05, hint: 'On top of the whole model; negative drags behind' },
    { label: 'Extra recoil', get: s => s.recoil, set: (s, v) => (s.recoil = v), min: -2, max: 2, step: 0.1, hint: 'Kicks when firing, on top of the whole model' },
  ];
  const show = (f: Field, s: Sprite) => { const v = f.get(s); return (f.step < 1 ? v.toFixed(2).replace(/\.?0+$/, '') : String(v)) + (f.unit ?? ''); };

  function rename(e: Event & { currentTarget: HTMLInputElement }) {
    const to = e.currentTarget.value.trim(), from = s?.id;
    if (!s || !renameSprite(model, s.id, to)) { e.currentTarget.value = s?.id ?? ''; return toast('Use a new name with letters, digits, - and _ only'); }
    // hidden and locked (editor only, not in the file) keep the part under its new name
    app.hidden = app.hidden.map(x => (x === from ? to : x));
    app.locked = app.locked.map(x => (x === from ? to : x));
    app.sprite = to;
  }

  function choosePreset(name: string) {
    if (!s) return;
    if (name === 'custom') { open.physics = true; return; }
    applyPreset(s, name as PresetName, Math.min(preset?.amount ?? 1, maxAmount(name as PresetName))); // past its max it would read as Custom
  }

  async function replace(j: number) {
    const src = await pickImage();
    if (s && src) s.images[j].src = src;
  }
  async function addDrawing() {
    const src = await pickImage();
    if (s && src) s.images.push({ src, dx: 0, dy: 0 });
  }
  function take(e: Event & { currentTarget: HTMLSelectElement }) {
    const from = e.currentTarget.value;
    e.currentTarget.value = '';
    if (s && from && confirm(`Make part "${from}" drawing ${s.images.length + 1} of "${s.id}"? "${from}" stops being a part of its own (its children move up, its keys go).`))
      if (!absorbPart(model, s.id, from)) toast(`"${from}" is a different size, turned, or shows in poses "${s.id}" doesn't: that would be lost. Match its Scale, Rotation and pose ticks first.`);
  }

  async function bindKey() {
    const part = s; // the selection may change while waiting
    if (!part || !app.profile) return;
    const vk = await listenKey('#toggle');
    if (!vk) return;
    const action = part.toggle ?? `toggle-${part.id}`.slice(0, 40);
    app.profile.keys[action] = vk;
    part.toggle = action;
    const clash = keyClash(model, app.profile.keys, action);
    if (clash) toast(clash);
  }

  function clearKey() {
    if (!s?.toggle || !app.profile) return;
    const action = s.toggle;
    delete s.toggle;
    if (action.startsWith('toggle-') && !model.sprites.some(x => x.toggle === action)) delete app.profile.keys[action];
  }
</script>

<section class="inspector-panel" aria-label="Part settings">
  {#if !s}
    <p class="hint">Click a part on the canvas or in the list to edit it.</p>
  {:else}
    <div class="field"><label for="sprite-id">Name</label><input id="sprite-id" type="text" value={s.id} onchange={rename} /></div>
    <div class="field">
      <label for="sprite-parent">Follows</label>
      <select id="sprite-parent" value={s.parent ?? ''} onchange={e => setParent(model, s.id, e.currentTarget.value)}>
        <option value="">(nothing: the whole model)</option>
        {#each parents as p (p)}<option value={p}>{p}</option>{/each}
      </select>
    </div>
    <div class="field">
      <label for="sprite-preset">Moves like</label>
      <select id="sprite-preset" value={preset?.name ?? 'custom'} onchange={e => choosePreset(e.currentTarget.value)}>
        {#each Object.entries(PRESETS) as [id, p] (id)}<option value={id}>{p.label}</option>{/each}
        <option value="custom" disabled={!!preset}>Custom (fine-tuned)</option>
      </select>
    </div>
    {#if preset && preset.name !== 'none'}
      <label class="row" title="How strongly it moves: 100% is the preset as designed">
        <span>Amount</span>
        <input type="range" min="0.05" max={maxAmount(preset.name)} step="0.05" value={preset.amount} oninput={e => applyPreset(s, preset.name, Number(e.currentTarget.value))} />
        <output>{Math.round(preset.amount * 100)}%</output>
      </label>
    {/if}
    <p class="hint preset-hint">{preset ? PRESETS[preset.name].hint : 'Fine-tuned by hand: pick a preset to start over from one.'}</p>

    <details bind:open={open.physics}>
      <summary>Fine-tune physics</summary>
      {#each physics as f (f.label)}
        <label class="row" title={f.hint}>
          <span>{f.label}</span>
          <input type="range" min={lo(f.min, s, f.get)} max={hi(f.max, s, f.get)} step={f.step} value={f.get(s)} oninput={e => f.set(s, Number(e.currentTarget.value))} />
          <output>{show(f, s)}</output>
        </label>
      {/each}
      <label class="check" title="Chains, hair, tails: follow-through tilts it instead of pulling it off the pivot"><input type="checkbox" bind:checked={s.pin} /> Stay attached at the pivot (swing only)</label>
      <label class="row" title="0: swings stiffly. 1: bends along its length from where it hangs, the tip trailing">
        <span>Bend</span>
        <input type="range" min="0" max="1" step="0.05" value={s.bend ?? 0} oninput={e => { const v = Number(e.currentTarget.value); if (v) s.bend = v; else delete s.bend; }} />
        <output>{Math.round((s.bend ?? 0) * 100)}%</output>
      </label>
    </details>

    <details bind:open={open.placement}>
      <summary>Placement</summary>
      <div class="field">
        <span>Position</span>
        <div class="pair"><input type="number" value={s.at[0]} onchange={e => (s.at[0] = fieldNumber(e.currentTarget, s.at[0]))} aria-label="X" /><input type="number" value={s.at[1]} onchange={e => (s.at[1] = fieldNumber(e.currentTarget, s.at[1]))} aria-label="Y" /></div>
      </div>
      <div class="field"><label for="sprite-rot">Rotation</label><input id="sprite-rot" type="number" step="0.5" value={s.rot} onchange={e => (s.rot = fieldNumber(e.currentTarget, s.rot))} /></div>
      <div class="field"><label for="sprite-scale">Scale</label><input id="sprite-scale" type="number" min="0.01" max="100" step="0.05" value={s.scale} onchange={e => (s.scale = fieldNumber(e.currentTarget, s.scale, 0.01, 100))} title="Size of the image: 2 = twice as big, for art drawn at half size" /></div>
      <div class="field"><label for="sprite-z">Stack order</label><input id="sprite-z" type="number" value={s.z} onchange={e => (s.z = fieldNumber(e.currentTarget, s.z))} title="Higher draws in front" /></div>
      <div class="field">
        <span>Pivot</span>
        <div class="pair">
          {#if s.origin}
            <input type="number" value={s.origin[0]} onchange={e => (s.origin![0] = fieldNumber(e.currentTarget, s.origin![0]))} aria-label="Pivot X" /><input type="number" value={s.origin[1]} onchange={e => (s.origin![1] = fieldNumber(e.currentTarget, s.origin![1]))} aria-label="Pivot Y" />
            <button onclick={() => delete s.origin}>Center</button>
          {:else}<span class="dim">center · Pivot tool (P) to move</span>{/if}
        </div>
      </div>
    </details>

    <details bind:open={open.visibility}>
      <summary>Visibility</summary>
      <div class="field">
        <span>Hotkey</span>
        <div class="pair">
          <button class:listening={app.binding === '#toggle'} onclick={bindKey} title="One key or mouse button, no combos (Ctrl+R binds only Ctrl)">{app.binding === '#toggle' ? 'Press one key…' : s.toggle && app.profile?.keys[s.toggle] ? keyName(app.profile.keys[s.toggle]) : 'None · click to bind'}</button>
          {#if s.toggle}<button class="icon" aria-label="Remove hotkey" onclick={clearKey}>✕</button>{/if}
        </div>
      </div>
      <div class="field">
        <label for="sprite-while">Only while</label>
        <select id="sprite-while" value={s.while ?? ''} onchange={e => { if (e.currentTarget.value) s.while = e.currentTarget.value; else delete s.while; }}>
          <option value="">(always, in its poses)</option>
          {#each actions as a (a)}<option value={a}>{a} is held</option>{/each}
        </select>
      </div>
      <div class="field">
        <label for="sprite-talk">Microphone</label>
        <select id="sprite-talk" value={s.talk ?? ''} onchange={e => { const v = e.currentTarget.value; if (v === 'talking' || v === 'quiet') s.talk = v; else delete s.talk; }} title="Open mouth: only while talking. Closed mouth: only while quiet.">
          <option value="">(shows either way)</option>
          <option value="talking">only while talking</option>
          <option value="quiet">only while quiet</option>
        </select>
      </div>
      <div class="field">
        <label for="sprite-eyes">Eyes</label>
        <select id="sprite-eyes" value={s.eyes ?? ''} onchange={e => { const v = e.currentTarget.value; if (v === 'open' || v === 'closed') s.eyes = v; else delete s.eyes; }} title="Separate open and closed eye parts: the model blinks every few seconds, all eyes together">
          <option value="">(shows either way)</option>
          <option value="open">only while open</option>
          <option value="closed">only while blinking</option>
        </select>
      </div>
      <label class="check"><input type="checkbox" bind:checked={s.mask} /> Mask its children to its shape</label>
    </details>

    <details bind:open={open.reacts}>
      <summary>Reacts to</summary>
      {#each reacts as f (f.label)}
        <label class="row" title={f.hint}>
          <span>{f.label}</span>
          <input type="range" min={lo(f.min, s, f.get)} max={hi(f.max, s, f.get)} step={f.step} value={f.get(s)} oninput={e => f.set(s, Number(e.currentTarget.value))} />
          <output>{show(f, s)}</output>
        </label>
      {/each}
      <label class="check"><input type="checkbox" bind:checked={s.ignoreBounce} /> Ignore the model's bounce (breathing, reload bob, pop)</label>
    </details>

    <details bind:open={open.turn}>
      <summary>3D turn and face</summary>
      <label class="check" title="A head: it turns with the mouse and sways a little by itself; the parts that follow it slide by their depth">
        <input type="checkbox" checked={!!s.turn} onchange={e => { if (e.currentTarget.checked) s.turn = { x: 15, y: 8, curve: 1 }; else delete s.turn; }} /> Turns in 3D (a head)
      </label>
      {#if s.turn}
        <label class="row" title="Degrees at full mouse lean">
          <span>Left/right</span>
          <input type="range" min="0" max="60" step="1" bind:value={s.turn.x} />
          <output>{s.turn.x}°</output>
        </label>
        <label class="row" title="Degrees at full mouse lean">
          <span>Up/down</span>
          <input type="range" min="0" max="60" step="1" bind:value={s.turn.y} />
          <output>{s.turn.y}°</output>
        </label>
        <label class="row" title="0: turns as a flat card. 1: as a round head, its middle moving more than its edges, and the parts on it with it">
          <span>Round</span>
          <input type="range" min="0" max="1" step="0.05" value={s.turn.curve ?? 0} oninput={e => { const v = Number(e.currentTarget.value); if (v) s.turn!.curve = v; else delete s.turn!.curve; }} />
          <output>{Math.round((s.turn.curve ?? 0) * 100)}%</output>
        </label>
      {/if}
      {#if carried}
        <label class="row" title="Canvas px in front of the turning part (negative: behind). Front hair far forward, eyes a little, back hair behind">
          <span>Depth</span>
          <input type="range" min={lo(-depthEnd, s, p => p.depth ?? 0)} max={hi(depthEnd, s, p => p.depth ?? 0)} step="5" value={s.depth ?? 0} oninput={e => { const v = Number(e.currentTarget.value); if (v) s.depth = v; else delete s.depth; }} />
          <output>{s.depth ?? 0}</output>
        </label>
      {:else if !s.turn}
        <p class="hint">Depth works on parts that follow a part that turns in 3D.</p>
      {/if}
      <label class="check" title="Pupils: they look where the head looks (or the mouse leans), glance and dart around">
        <input type="checkbox" checked={!!s.look} onchange={e => { if (e.currentTarget.checked) s.look = { x: 8, y: 4 }; else delete s.look; }} /> Looks around (pupils)
      </label>
      {#if s.look}
        <label class="row" title="px each way"><span>Look x</span><input type="range" min="0" max={hi(faceEnd, s, p => p.look?.x ?? 0)} step="1" bind:value={s.look.x} /><output>{s.look.x}</output></label>
        <label class="row" title="px each way"><span>Look y</span><input type="range" min="0" max={hi(faceEnd, s, p => p.look?.y ?? 0)} step="1" bind:value={s.look.y} /><output>{s.look.y}</output></label>
      {/if}
      <label class="check" title="Brows: they lift with a louder voice and for a moment when you start talking, and dip a little while an action is on">
        <input type="checkbox" checked={s.brow !== undefined} onchange={e => { if (e.currentTarget.checked) s.brow = 12; else delete s.brow; }} /> Lifts with the voice (brows)
      </label>
      {#if s.brow !== undefined}
        <label class="row" title="px at the loudest"><span>Lift</span><input type="range" min="0" max={hi(faceEnd, s, p => p.brow ?? 0)} step="1" bind:value={s.brow} /><output>{s.brow}</output></label>
      {/if}
    </details>

    <details bind:open={open.image}>
      <summary>Drawings ({s.images.length})</summary>
      {#each s.images as d, j (j)}
        <div class="drawing">
          <img src={imageUrl(d.src)} alt="" />
          <span class="file" title={d.src}>{j + 1}. {d.src}</span>
          <button onclick={() => replace(j)}>Replace…</button>
          {#if s.images.length > 1}<button onclick={() => removeDrawing(model, s.id, j)} aria-label="Remove drawing {j + 1}" title="Remove this drawing (the file stays in the model folder)">✕</button>{/if}
        </div>
      {/each}
      <div class="tools">
        <button onclick={addDrawing} title="Another image this part can switch to (shares the first one's top-left corner)">+ Drawing…</button>
        <select value="" onchange={take} aria-label="Use another part as a drawing" title="A part drawn as its own layer in the PSD (closed hand…) becomes a drawing of this one, where it is now">
          <option value="">Use a part as a drawing…</option>
          {#each model.sprites.filter(x => x.id !== s.id) as x (x.id)}<option value={x.id}>{x.id}</option>{/each}
        </select>
      </div>
      {#if s.images.length > 1}
        <label class="check" title="Every few seconds it runs through its other drawings and back, in 0.15 s"><input type="checkbox" bind:checked={s.blink} /> Blinks now and then (drawing 1 open, the others closing)</label>
        <div class="field">
          <label for="sprite-fps">Cycle</label>
          <div class="pair"><input id="sprite-fps" type="number" min="0" max="120" value={s.fps} onchange={e => (s.fps = fieldNumber(e.currentTarget, s.fps, 0, 120))} /><span class="dim">per s, 0 = only keys switch</span></div>
        </div>
        <p class="hint">In Animate, the Drawing field of a key switches drawings from that moment on.</p>
      {/if}
    </details>
  {/if}
</section>
