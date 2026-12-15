<script lang="ts">
  import { app, listenKey, toast } from '../store.svelte';
  import { keyName } from '../keys';
  import { FIRE_ACTION, unboundActions } from '../../model/format';
  import { keyClash, unusedActions } from '../rules';

  const profile = $derived(app.profile!);
  const missing = $derived(app.model ? unboundActions(app.model, profile) : []);
  const unused = $derived(app.model ? unusedActions(app.model, profile.keys) : []);

  async function bind(action: string) {
    const vk = await listenKey(action);
    if (!vk) return;
    profile.keys[action] = vk;
    const clash = app.model ? keyClash(app.model, profile.keys, action) : '';
    if (clash) toast(clash);
  }
</script>

<section>
  <h2>Keybinds</h2>
  {#each [...Object.keys(profile.keys), ...missing] as action (action)}
    {@const vk = profile.keys[action]}
    {@const gone = unused.includes(action)}
    <div class="bind" class:warn={!vk} style:grid-template-columns={gone ? 'minmax(70px, 130px) minmax(0, 1fr) auto' : null}>
      <span>{action}</span>
      <button class:listening={app.binding === action} onclick={() => bind(action)}>
        {app.binding === action ? 'Press one key or button…' : vk ? keyName(vk) : 'No key yet: click to bind'}
      </button>
      {#if gone}<button class="icon" onclick={() => delete profile.keys[action]} aria-label="Remove the key for {action}" title="This model doesn't use it. Other models share these keys: remove it only if none of them use it either">✕</button>{/if}
    </div>
  {/each}
  <p class="hint">
    Click, then press one key or mouse button: no combos (Ctrl+R binds only Ctrl). Works with the game focused.
    Esc cancels. Save to keep it. "{FIRE_ACTION}" shoots.
  </p>
</section>
