<script lang="ts">
  import { onMount } from 'svelte';
  import { app, connect, isDirty, problems, redo, refreshLibrary, reload, save, setAdvanced, setTheme, undo, watchHistory } from './store.svelte';
  import Stage from './Stage.svelte';
  import Live from './panels/Live.svelte';
  import Library from './panels/Library.svelte';
  import Poses from './panels/Poses.svelte';
  import Keys from './panels/Keys.svelte';
  import Rules from './panels/Rules.svelte';
  import Rig from './rig/Rig.svelte';
  import Stream from './simple/Stream.svelte';
  import Edit from './simple/Edit.svelte';
  import Guide from './simple/Guide.svelte';
  import Help from './Help.svelte';

  onMount(() => {
    reload();
    connect();
    return watchHistory();
  });

  // number fields change the model when left (Enter, Tab, a click elsewhere): while one has focus, Save stays clickable
  let numberFocus = $state(false);
  const onfocusin = (e: FocusEvent) => (numberFocus = e.target instanceof HTMLInputElement && e.target.type === 'number');
  const onfocusout = () => (numberFocus = false);

  function onkeydown(e: KeyboardEvent) {
    if (app.binding) return; // the key is being bound, not used as a shortcut
    const k = e.key.toLowerCase();
    if (e.ctrlKey && k === 's') {
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur(); // a number being typed commits first
      if (isDirty()) save();
    }
    // text boxes keep their own undo
    const typing = e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type === 'text');
    if (e.ctrlKey && !typing && (k === 'z' || k === 'y')) {
      e.preventDefault();
      if (k === 'y' || e.shiftKey) redo();
      else undo();
    }
  }
  function onbeforeunload(e: BeforeUnloadEvent) {
    if (isDirty()) e.preventDefault();
  }
  const blind = $derived(app.connected && app.input.blind); // a game run as administrator: we see nothing of it
</script>

<svelte:window {onkeydown} {onbeforeunload} {onfocusin} {onfocusout} onfocus={refreshLibrary} /> <!-- back in the window: models may have changed (F5 is off in the app) -->

<div class="app">
  <header>
    <div class="brand">PNG-TRIGGER <b>PUPPET</b></div>
    {#if app.advanced}
      <button class="rig-toggle" aria-pressed={app.view === 'rig'} disabled={!app.model} onclick={() => (app.view = app.view === 'rig' ? 'panel' : 'rig')}
        title={app.view === 'rig' ? 'Back to the control panel' : 'Edit the parts of the model: layers, physics, poses'}>{app.view === 'rig' ? '← PANEL' : 'RIG'}</button>
      <button class="rig-toggle" aria-pressed={app.view === 'help'} onclick={() => (app.view = app.view === 'help' ? 'panel' : 'help')}
        title="Setting the app up, step by step, and answers for when something goes wrong">{app.view === 'help' ? '← BACK' : 'HELP'}</button>
      {#if app.view === 'guide'}<button class="rig-toggle" onclick={() => (app.view = 'panel')} title="Back to the control panel">← PANEL</button>{/if}
    {:else if app.view === 'panel'}
      <button class="edit-toggle cta" disabled={!app.model} onclick={() => (app.view = 'rig')} title="Tell each part of the model what it is">Edit model</button>
      <button class="edit-toggle" disabled={!app.model} onclick={() => (app.view = 'guide')} title="Set up the model step by step, one part at a time">Guide</button>
      <button class="edit-toggle" onclick={() => (app.view = 'help')} title="Setting the app up, step by step, and answers for when something goes wrong">Help</button>
    {:else}
      <button class="edit-toggle" onclick={() => (app.view = 'panel')} title="Back to the main screen">← Done</button>
    {/if}
    <div class="spacer"></div>
    <div class="status" title={!app.connected ? 'Not connected to PNG-Trigger Puppet' : blind
      ? `${blind} runs as administrator, so Windows hides its keys and mouse. Quit PNG-Trigger Puppet (tray icon → Quit), then right-click PNGTriggerPuppet.exe → Run as administrator.`
      : 'Tracking your keyboard and mouse'}>
      <span class="led" class:on={app.connected && !blind} class:bad={!app.connected || blind}></span>
      <span class="status-text">{!app.connected ? 'Not connected' : blind ? `Can't see ${blind}` : 'Tracking'}</span>
    </div>
    <div class="tools" role="group" aria-label="Undo and redo">
      <button class="icon" disabled={!app.canUndo} onclick={undo} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
      <button class="icon" disabled={!app.canRedo} onclick={redo} title="Redo (Ctrl+Y)" aria-label="Redo">↷</button>
    </div>
    {#if isDirty()}<span class="dirty">● unsaved</span>{/if}
    <button id="save" class="primary" disabled={!isDirty() && !numberFocus} onclick={() => isDirty() && save()}>Save</button> <!-- #save: Quit (tray) asks while it is enabled -->
    <button class="icon theme-toggle" onclick={() => setTheme(app.theme === 'dark' ? 'light' : 'dark')}
      aria-label={app.theme === 'dark' ? 'Light mode' : 'Dark mode'} title={app.theme === 'dark' ? 'Light mode' : 'Dark mode'}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{#if app.theme === 'dark'}<circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />{:else}<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />{/if}</svg>
    </button>
    <label class="adv-switch" title="Every tool: layers, animation, pose rules and exact numbers">
      <input type="checkbox" class="switch" checked={app.advanced} onchange={e => setAdvanced(e.currentTarget.checked)} /> Advanced
    </label>
  </header>

  {#if app.view === 'help'}
    <Help />
  {:else if app.view === 'guide' && app.model && app.profile}
    <Guide />
  {:else if app.view === 'rig' && app.model && app.profile}
    {#if app.advanced}<Rig />{:else}<Edit />{/if}
  {:else if !app.advanced}
    <Stream />
  {:else}
  <main>
    <Stage />
    <div class="panels">
      {#if app.loadError}
        <section class="wide problems">
          <h2>Can't open this model</h2>
          <pre>{app.loadError}</pre>
          <p class="hint">Pick another model below, or fix model.json in the models folder (tray icon → Open models folder).</p>
        </section>
      {/if}
      {#if problems().length}
        <section class="wide problems">
          <h2>Problems · fix these to save</h2>
          <ul>{#each problems() as p, i (i)}<li>{p}</li>{/each}</ul>
        </section>
      {/if}
      <Live />
      <Library />
      {#if app.model && app.profile}<Keys /><Poses /><Rules />{/if}
    </div>
  </main>
  {/if}

  {#if app.toast}<div class="toast" role="status">{app.toast}</div>{/if}
</div>
