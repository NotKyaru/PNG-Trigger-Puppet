<script lang="ts">
  import { app, isDirty, switchTo } from '../store.svelte';
  import { fromImages, importFile } from '../modelFiles';

  function choose(e: Event & { currentTarget: HTMLSelectElement }, kind: 'model' | 'profile') {
    const select = e.currentTarget;
    switchTo({ [kind]: select.value }).then(ok => {
      if (!ok) select.value = app.library.active[kind]; // kept the unsaved changes: undo the pick
    });
  }

</script>

<section>
  <h2>Model</h2>
  <label class="field">
    <span>Model</span>
    <select value={app.library.active.model} onchange={e => choose(e, 'model')}>
      {#each app.library.models as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
    </select>
  </label>
  <div class="tools spaced">
    <button onclick={importFile} disabled={app.importing}>Import model…</button>
    <button onclick={fromImages} disabled={app.importing} title="Pick several images (Ctrl+A in the folder): each one becomes a part">New from PNGs…</button>
    <a class="button" href="/api/export" download>Export model</a>
  </div>
  <p class="hint">
    A model is one shareable .puppet file with its art and rig. Import also takes a layered .psd (name its top-level
    groups idle, reload and aim) and a PNGTuber Plus .save. {#if isDirty()}<strong>Export uses the last saved version.</strong>{/if}
  </p>
</section>
