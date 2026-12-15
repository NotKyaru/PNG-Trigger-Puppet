<script lang="ts">
  // The simple main screen: the model fills the window; an icon dock on the left opens one menu at a time
  // (model, keys, microphone, moves, OBS), Try it at the bottom. Advanced (header) has every tool.
  import { onDestroy } from 'svelte';
  import { app, copyObsLink, deleteModel, duplicateModel, isDirty, listenKey, OBS_URL, problems, refreshLibrary, renameModel, setAdvanced, switchTo, toast } from '../store.svelte';
  import { keyName } from '../keys';
  import { keyClash } from '../rules';
  import { fromImages, getTemplate, importFile } from '../modelFiles';
  import Stage from '../Stage.svelte';
  import Choice from './Choice.svelte';
  import Tip from './Tip.svelte';
  import TryIt from './TryIt.svelte';
  import { actionName, calibrate, isHeld, HOP, LEAN, leanAmount, leanOf, LIVELY, pickOf, plainProblem, ROOM, tryActions } from './words';

  type Menu = 'model' | 'keys' | 'mic' | 'moves' | 'obs';
  const MENUS: { id: Menu; label: string; icon: string }[] = [
    { id: 'model', label: 'Model', icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>' },
    { id: 'keys', label: 'Keys', icon: '<rect x="2" y="6" width="20" height="12" rx="3"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>' },
    { id: 'mic', label: 'Mic', icon: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>' },
    { id: 'moves', label: 'Moves', icon: '<path d="M3 12c3-6 6-6 9 0s6 6 9 0"/>' },
    { id: 'obs', label: 'OBS', icon: '<circle cx="12" cy="12" r="2"/><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.5 5.5a9 9 0 0 0 0 13M18.5 5.5a9 9 0 0 1 0 13"/>' },
  ];

  let menu = $state<Menu | null>(null);
  let obsView = $state(localStorage.getItem('puppet.obsView') === '1');
  let managing = $state(''); // the model whose Rename / Copy / Delete row is open

  // a model that can't be opened opens the Model menu, once per error: closing it stays closed
  let shownError = '';
  $effect(() => {
    const error = app.library.models.length ? app.loadError : '';
    if (error && error !== shownError) menu = 'model';
    shownError = error;
  });

  const model = $derived(app.model);
  const profile = $derived(app.profile);
  // only the keys this model reacts to: bound ones in the profile's order, then the ones still to pick
  const actions = $derived.by(() => {
    if (!model || !profile) return [];
    const used = tryActions(model).map(a => a.action);
    return [...Object.keys(profile.keys).filter(a => used.includes(a)), ...used.filter(a => !(a in profile.keys)).sort()];
  });
  const SAVE_FIRST = 'Press Save first: the copy is made from the saved model.';
  // what the app uses until Save: the saved profile
  const saved = $derived(app.saved.profile ? JSON.parse(app.saved.profile) : null);
  const micSaved = $derived(saved?.mic?.on === true);
  const keysSaved = $derived(!profile || JSON.stringify(profile.keys) === JSON.stringify(saved?.keys));
  const level = $derived(app.input.mic ?? 0);
  const talking = $derived(!!profile && micSaved && level > 0 && level >= profile.mic.threshold);

  // A mic that is on but hears nothing at all for a while: most often Windows' privacy switch blocks it.
  let lastHeard = $state(performance.now()), now = $state(performance.now());
  $effect(() => { if (level > 0 || !micSaved || menu !== 'mic') lastHeard = performance.now(); });
  $effect(() => {
    if (menu !== 'mic') return;
    const tick = setInterval(() => (now = performance.now()), 1000);
    return () => clearInterval(tick);
  });
  const deaf = $derived(micSaved && now - lastHeard > 6000);

  onDestroy(() => (app.fake = { x: 0, y: 0, held: [], n: {} }));

  function open(m: Menu) {
    menu = menu === m ? null : m;
    if (menu === 'model') refreshLibrary(); // models added or removed outside the app
  }
  function setObsView(on: boolean) {
    obsView = on;
    localStorage.setItem('puppet.obsView', on ? '1' : '0');
  }
  async function bind(action: string) {
    const vk = await listenKey(action);
    if (!vk || !profile) return;
    profile.keys[action] = vk;
    // only this model's keys: the others in the profile are for other models
    const clash = model ? keyClash(model, Object.fromEntries(Object.entries(profile.keys).filter(([a]) => actions.includes(a))), action) : '';
    if (clash) toast(clash);
  }
  // Microphone setup: 3 s of quiet, 4 s of talking, sampled from the live level; then the line is placed.
  let setup = $state<{ step: 'idle' | 'quiet' | 'talk' | 'ok' | 'fail'; done: number }>({ step: 'idle', done: 0 });
  let setupTimer: ReturnType<typeof setInterval> | undefined;
  onDestroy(() => clearInterval(setupTimer));
  function setUpMic() {
    const heard = { quiet: [] as number[], talk: [] as number[] };
    const QUIET_MS = 3000, TALK_MS = 4000, start = performance.now();
    setup = { step: 'quiet', done: 0 };
    clearInterval(setupTimer);
    setupTimer = setInterval(() => {
      const t = performance.now() - start;
      if (t < QUIET_MS) { heard.quiet.push(level); setup = { step: 'quiet', done: t / QUIET_MS }; return; }
      if (t < QUIET_MS + TALK_MS) { heard.talk.push(level); setup = { step: 'talk', done: (t - QUIET_MS) / TALK_MS }; return; }
      clearInterval(setupTimer);
      const line = calibrate(heard.quiet, heard.talk);
      if (line !== null && profile) profile.mic.threshold = line;
      setup = { step: line === null ? 'fail' : 'ok', done: 1 };
    }, 50);
  }
  const copy = () => copyObsLink('Link copied. Paste it in OBS.');
</script>

<div class="simple" class:obs-view={obsView}>
  <Stage bar={false} />

  <nav class="dock float" aria-label="Menus">
    {#each MENUS as m (m.id)}
      <button class:on={menu === m.id} aria-pressed={menu === m.id} onclick={() => open(m.id)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">{@html m.icon}</svg>
        <span>{m.label}</span>
      </button>
    {/each}
  </nav>

  {#if menu}
    <aside class="sheet float" aria-label="{MENUS.find(m => m.id === menu)?.label} menu">
      <button class="close" aria-label="Close menu" onclick={() => (menu = null)}>✕</button>

      {#if menu === 'model'}
        <h3>Your models</h3>
        {#if app.loadError && app.library.models.length}<p class="bad-note">This model can't be opened: {plainProblem(app.loadError)}</p>{/if}
        <div class="tiles">
          {#each app.library.models as m (m.id)}
            <div class="tile-row">
              <button class="tile" class:on={m.id === app.library.active.model} onclick={() => m.id !== app.library.active.model && switchTo({ model: m.id })}>
                <span class="tile-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></svg></span>
                <span><b>{m.name}</b>{#if m.id === app.library.active.model}<small>On screen now</small>{/if}</span>
              </button>
              <button class="more" aria-expanded={managing === m.id} aria-label="More for {m.name}" title="Rename, copy or delete"
                onclick={() => (managing = managing === m.id ? '' : m.id)}>⋯</button>
            </div>
            {#if managing === m.id}
              <div class="row-buttons manage">
                <button onclick={() => { const to = prompt('New name:', m.name)?.trim(); if (to && to !== m.name) renameModel(m.id, to); managing = ''; }}>Rename</button>
                <button onclick={() => { if (m.id === app.library.active.model && isDirty()) toast(SAVE_FIRST); else duplicateModel(m.id); managing = ''; }}>Make a copy</button>
                <button class="danger" onclick={() => { deleteModel(m.id, m.name); managing = ''; }}>Delete</button>
              </div>
            {/if}
          {/each}
        </div>
        <h3>Add a model</h3>
        <div class="stack">
          <button class="big" disabled={app.importing} onclick={importFile}>Open a model file…<small>.puppet, a layered .psd, or a PNGTuber Plus .save</small></button>
          <button class="big" disabled={app.importing} onclick={fromImages}>Make one from pictures…<small>Pick a few .png files: each becomes a part</small></button>
          {#if app.library.models.length}
            <a class="big button" href="/api/export" download onclick={e => { if (isDirty()) { e.preventDefault(); toast(SAVE_FIRST); } }}>Save a copy to share<small>One .puppet file with the art and the setup</small></a>
          {/if}
          <button class="big" onclick={() => getTemplate().then(() => toast('Template saved to your Downloads folder.'), e => toast('Could not make the template: ' + e.message))}>Get a template for your artist<small>A layered .psd to draw on: its head turns in 3D once opened here</small></button>
        </div>
        {#if model}
          <label class="switch-row"><span>Flip left/right</span><input type="checkbox" class="switch" bind:checked={model.mirror} /></label>
        {/if}

      {:else if menu === 'keys' && profile && model}
        <h3>Your keys</h3>
        <p class="note">Click a key, then press the one you use in the game. It works even while the game is open. Esc cancels.</p>
        {#if !keysSaved}<p class="note warn">Press <b>Save</b> (top right) to use the new keys.</p>{/if}
        {#each actions as action (action)}
          {@const vk = profile.keys[action]}
          <div class="keyrow">
            <span class="dim">{isHeld(model, action) ? 'While I hold' : 'When I press'}</span>
            <button class="keycap" class:listening={app.binding === action} class:missing={!vk} onclick={() => bind(action)}>
              {app.binding === action ? 'Press a key…' : vk ? keyName(vk) : 'Pick a key'}
            </button>
            <span class="arrow">→ <b>{actionName(model, action)}</b></span>
          </div>
        {/each}
        {#if !actions.length}<p class="note">This model doesn't react to any keys.</p>{/if}

      {:else if menu === 'mic' && profile && model}
        <h3>Microphone</h3>
        <label class="switch-row"><span>Use my microphone</span><input type="checkbox" class="switch" bind:checked={profile.mic.on} /></label>
        {#if profile.mic.on !== micSaved}<p class="note warn">Press <b>Save</b> (top right) to turn it {profile.mic.on ? 'on' : 'off'}.</p>{/if}
        {#if profile.mic.on}
          <p class="note">Say something: the bar should go past the line when you talk, and stay below it when you're quiet.</p>
          <div class="voice-meter" title="Your voice; the line is where talking starts">
            <i class:talking style:width="{level}%"></i>
            <b style:left="{profile.mic.threshold}%"></b>
          </div>
          {#if deaf}
            <p class="note warn">Hearing nothing at all? In Windows, open <b>Settings › Privacy</b> (Windows 11: <b>Privacy &amp; security</b>)
              <b>› Microphone</b> and turn on <b>"Let desktop apps access your microphone"</b>. Also check "Which microphone" below.</p>
          {/if}
          {#if setup.step === 'quiet' || setup.step === 'talk'}
            <div class="mic-setup">
              <b>{setup.step === 'quiet' ? 'Stay quiet…' : 'Now talk: count from one to ten'}</b>
              <div class="progress"><i style:width="{setup.done * 100}%"></i></div>
            </div>
          {:else}
            <button class="cta wide" disabled={!micSaved} onclick={setUpMic} title={micSaved ? '' : 'Press Save first to turn the microphone on'}>Set it up for me</button>
            {#if setup.step === 'ok'}<p class="note">Done: the line is set for your room and voice. Press <b>Save</b> to keep it.</p>
            {:else if setup.step === 'fail'}<p class="note warn">I couldn't hear a difference between quiet and talking. Check "Which microphone" below and try again.</p>{/if}
          {/if}
          <h4>Or pick it yourself: my room is</h4>
          <Choice label="How loud the room is" between="Set by the microphone setup. Pick one only if it misses words or hears noise." value={pickOf(ROOM, profile.mic.threshold)} onpick={v => (profile.mic.threshold = ROOM[v])}
            options={[{ id: 'quiet', label: 'Quiet' }, { id: 'normal', label: 'Normal' }, { id: 'noisy', label: 'Noisy' }]} />
          <h4>Which microphone</h4>
          <select class="wide-select" value={profile.mic.device ?? ''} onchange={e => { if (e.currentTarget.value) profile.mic.device = e.currentTarget.value; else delete profile.mic.device; }} aria-label="Which microphone">
            <option value="">The Windows default</option>
            {#each [...new Set([...(app.library.mics ?? []), ...(profile.mic.device ? [profile.mic.device] : [])])] as d (d)}<option value={d}>{d}{app.library.micMissing && micSaved && d === saved?.mic?.device ? ' (not found: using the Windows default)' : ''}</option>{/each}
          </select>
          <h4>Hop when I start talking</h4>
          <Choice label="Hop when I start talking" value={pickOf(HOP, model.motion.talkBounce)} onpick={v => (model.motion.talkBounce = HOP[v])}
            options={[{ id: 'off', label: 'No' }, { id: 'little', label: 'A little' }, { id: 'lot', label: 'A lot' }]} />
          <p class="note">Mouths and other talking parts are chosen in Edit model. Nothing is recorded.</p>
        {/if}

      {:else if menu === 'moves' && model}
        <h3>How the model moves</h3>
        <h4>Leans with my mouse</h4>
        <Choice label="Leans with my mouse" value={pickOf(LEAN, leanAmount(model.motion.lean))} onpick={v => (model.motion.lean = leanOf(LEAN[v]))}
          options={[{ id: 'off', label: 'No' }, { id: 'little', label: 'A little' }, { id: 'normal', label: 'Normal' }, { id: 'lot', label: 'A lot' }]} />
        <p class="note">A head that turns in 3D still looks toward the mouse.</p>
        <h4>How alive it looks</h4>
        <Choice label="How alive it looks" value={pickOf(LIVELY, model.motion.lively)} onpick={v => (model.motion.lively = LIVELY[v])}
          options={[{ id: 'calm', label: 'Calm' }, { id: 'normal', label: 'Normal' }, { id: 'lively', label: 'Lively' }]} />
        <p class="note">Normal and Lively add glances, deeper breathing, a mouth that opens with your voice and a body that follows the head. Calm keeps the plain motion.</p>
        {#if model.sprites.some(s => s.eyes === 'open')}
          <h4>Blinking</h4>
          <Choice label="Blinking" value={model.motion.softBlink ? 'soft' : 'quick'} onpick={v => (model.motion.softBlink = v === 'soft')}
            options={[{ id: 'quick', label: 'Quick' }, { id: 'soft', label: 'Soft' }]} />
        {/if}
        <p class="note">How hair, tails and other parts swing is set per part in <b>Edit model</b>.</p>

      {:else if menu === 'obs'}
        <h3>Show the model in OBS</h3>
        <button class="cta wide" onclick={copy}>Copy the link for OBS</button>
        <p class="note obs-link">{OBS_URL}</p>
        <ol class="steps">
          <li>In OBS, add a <b>Browser</b> source.</li>
          <li>Paste the link as its URL, set Width to 1000 and Height to 1200, then press OK. To make it bigger later, raise Width and Height here, not by stretching it.</li>
          <li>That's it. When you press Save here, OBS updates by itself.</li>
        </ol>
        <p class="note">Open this app before OBS. If OBS shows nothing, press <b>Refresh cache of current page</b> in the source's properties.</p>
        <p class="note">OBS shows only the model, with a see-through background: no green screen needed.</p>
        <label class="switch-row"><span>Show what OBS sees</span><input type="checkbox" class="switch" checked={obsView} onchange={e => setObsView(e.currentTarget.checked)} /></label>
        <p class="note">The checkerboard stands for "see-through": check that the edges of the art look clean.</p>

      {:else}
        <p class="note">Pick or add a model first in the <b>Model</b> menu.</p>
      {/if}
    </aside>
  {/if}

  {#if problems().length}
    <div class="problems-card float" role="alert">
      <b>Something in this model needs fixing in Advanced:</b>
      <ul>{#each problems() as p, i (i)}<li>{plainProblem(p)}</li>{/each}</ul>
      <button onclick={() => setAdvanced(true)}>Open Advanced to fix it</button>
    </div>
  {/if}

  {#if model}<TryIt bind:input={app.fake} />{/if}

  {#if micSaved}
    <div class="mic-bubble float" class:talking>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
      {talking ? 'Talking' : 'Quiet'}
    </div>
  {/if}

  <!-- loadError is set once the library has loaded: until then the welcome would flash at every start.
       An open menu hides it: the Model menu has the same buttons and more. -->
  {#if !menu && app.loadError && !app.library.models.length && app.connected}
    <div class="welcome float">
      <h3>Welcome! Let's add your model</h3>
      <p>Open a layered <b>.psd</b> of your character (or a few .png pictures) and the Guide will help you set up each part.</p>
      <div class="stack">
        <button class="cta wide" disabled={app.importing} onclick={importFile}>Open a model file…</button>
        <button class="big" disabled={app.importing} onclick={fromImages}>Make one from pictures…<small>Pick a few .png files: each becomes a part</small></button>
      </div>
    </div>
  {:else if !menu}
    <Tip id="stream" place="tip-stream">
      <b>Hi! This is what OBS shows.</b><br />
      Use the buttons on the left to pick your model, keys and microphone. <b>Try it</b> at the bottom shows how the model moves.
      <b>Edit model</b> (top left) is where you tell each part what it is; <b>Guide</b> walks you through it.
    </Tip>
  {/if}
</div>
