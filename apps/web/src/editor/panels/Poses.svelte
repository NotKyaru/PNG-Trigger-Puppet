<script lang="ts">
  import { app, imageUrl, pickImage, upload } from '../store.svelte';

  const model = $derived(app.model!);
  let over = $state('');

  const spritesOf = (pose: string) => model.sprites.filter(s => s.show.includes(pose));
  /** A pose drawn by one image of its own: that image can simply be replaced here. */
  const single = (pose: string) => {
    const own = spritesOf(pose);
    return own.length === 1 && own[0].show.length === 1 ? own[0] : null;
  };

  function replace(pose: string, src: string | null) {
    const s = single(pose);
    if (s && src) s.images[0].src = src;
  }

  async function dropped(e: DragEvent, pose: string) {
    e.preventDefault();
    over = '';
    const file = e.dataTransfer?.files[0];
    if (file && single(pose)) replace(pose, await upload(file));
  }
</script>

<section>
  <h2>Poses</h2>
  <div class="poses">
    {#each model.poses as pose (pose)}
      {@const one = single(pose)}
      {@const count = spritesOf(pose).length}
      <div
        class="card"
        class:drop={over === pose}
        role="group"
        aria-label="{pose} pose"
        ondragover={e => { if (one) { e.preventDefault(); over = pose; } }}
        ondragleave={() => (over = '')}
        ondrop={e => dropped(e, pose)}
      >
        <h3>{pose}</h3>
        {#if one}
          <img class="thumb" src={imageUrl(one.images[0].src)} alt="{pose} pose" />
          <div class="file" title={one.images[0].src}>{one.images[0].src}</div>
          <button onclick={async () => replace(pose, await pickImage())}>Replace…</button>
        {:else}
          <div class="file">{count} sprite{count === 1 ? '' : 's'}, rigged</div>
          <button onclick={() => (app.view = 'rig')}>Edit in RIG</button>
        {/if}
      </div>
    {/each}
  </div>
  <label class="check"><input type="checkbox" bind:checked={app.model!.mirror} /> Mirror the art left/right</label>
  <p class="hint">Drop an image on a pose, or click Replace. Rigged poses (several parts) are edited in RIG.</p>
</section>
