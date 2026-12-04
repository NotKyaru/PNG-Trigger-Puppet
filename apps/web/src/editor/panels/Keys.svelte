<script lang="ts">
  import { app, listenKey } from '../store.svelte';
  import { keyName } from '../keys';
  import { FIRE_ACTION, unboundActions } from '../../model/format';

  const profile = $derived(app.profile!);
  const missing = $derived(app.model ? unboundActions(app.model, profile) : []);

  async function bind(action: string) {
    const vk = await listenKey(action);
    if (vk) profile.keys[action] = vk;
  }
</script>

<section>
  <h2>Keybinds</h2>
  {#each [...Object.keys(profile.keys), ...missing] as action (action)}
    {@const vk = profile.keys[action]}
    <div class="bind" class:warn={!vk}>
      <span>{action}</span>
      <button class:listening={app.binding === action} onclick={() => bind(action)}>
        {app.binding === action ? 'Press a key or button…' : vk ? keyName(vk) : 'No key yet: click to bind'}
      </button>
    </div>
  {/each}
  <p class="hint">
    Click, then press any key or mouse button (works with the game focused). Esc cancels. Save to keep it.
    "{FIRE_ACTION}" shoots.
  </p>
</section>
