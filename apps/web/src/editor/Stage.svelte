<script lang="ts">
  // The live preview: the real OBS page in an iframe, fed the unsaved edits and the Try it buttons.
  import { app } from './store.svelte';

  /** bar: the pose buttons above the preview (the simple screen has its Try it buttons instead). */
  let { bar = true }: { bar?: boolean } = $props();

  let frame: HTMLIFrameElement;
  let loaded = $state(false);
  const poses = $derived(app.model ? app.model.poses : []);

  $effect(() => {
    const message = {
      model: $state.snapshot(app.model),
      profile: $state.snapshot(app.profile),
      force: app.force || null,
      imageVersion: app.imageVersion,
    };
    if (loaded && message.model && message.profile) frame.contentWindow?.postMessage(message, location.origin);
  });
  // on its own: a Try it press must not reload the model
  $effect(() => {
    const fake = $state.snapshot(app.fake);
    if (loaded) frame.contentWindow?.postMessage({ fake }, location.origin);
  });

  function onmessage(e: MessageEvent) {
    if (e.origin !== location.origin || !e.data || typeof e.data !== 'object') return;
    if (e.data.ready) loaded = true; // the preview can draw now: the effect above sends the edits
    if ('pose' in e.data) app.live = { state: e.data.state ?? '', pose: e.data.pose };
  }
</script>

<svelte:window {onmessage} />

<div class="stage">
  {#if bar}
    <div class="force" role="group" aria-label="Preview pose">
      <span>Preview</span>
      <button aria-pressed={app.force === ''} onclick={() => (app.force = '')}>LIVE</button>
      {#each poses as pose (pose)}
        <button aria-pressed={app.force === pose} onclick={() => (app.force = pose)}>{pose.toUpperCase()}</button>
      {/each}
    </div>
  {/if}
  <iframe bind:this={frame} src="/?preview" title="Model preview"></iframe>
</div>
