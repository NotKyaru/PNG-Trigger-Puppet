<script lang="ts">
  // Try it: a button per action the model reacts to, plus Talk. Pretend presses go into `input`;
  // held actions stay on while the button is held down.
  import type { Snippet } from 'svelte';
  import type { Input } from '../../engine/engine';
  import { app } from '../store.svelte';
  import { actionName, tryActions } from './words';

  let { input = $bindable(), children }: { input: Input; children?: Snippet } = $props();

  const actions = $derived(app.model ? tryActions(app.model) : []);
  const talks = $derived(!!app.model && (app.model.motion.talkBounce > 0 || app.model.sprites.some(s => s.talk)));
  const count = (a: string) => ({ ...input.n, [a]: (input.n[a] ?? 0) + 1 });
  const tap = (a: string) => (input = { ...input, n: count(a) });
  function hold(a: string, on: boolean) {
    if (on === input.held.includes(a)) return;
    input = on ? { ...input, held: [...input.held, a], n: count(a) } : { ...input, held: input.held.filter(h => h !== a) };
  }
  const talk = (on: boolean) => (input = { ...input, mic: on ? 100 : 0 });
</script>

<div class="tryit float" role="group" aria-label="Try it">
  <span class="tryit-label">Try it</span>
  {#each actions as { action, hold: held } (action)}
    {#if held}
      <button class="pill" aria-pressed={input.held.includes(action)} title="Hold the button down"
        onpointerdown={() => hold(action, true)} onpointerup={() => hold(action, false)} onpointerleave={() => hold(action, false)}
        onkeydown={e => { if (e.key === ' ' || e.key === 'Enter') hold(action, true); }} onkeyup={() => hold(action, false)}>{actionName(app.model, action)}</button>
    {:else}
      <button class="pill" onclick={() => tap(action)}>{actionName(app.model, action)}</button>
    {/if}
  {/each}
  {#if talks}
    <button class="pill" aria-pressed={!!input.mic} title="Hold the button down, as if you were talking"
      onpointerdown={() => talk(true)} onpointerup={() => talk(false)} onpointerleave={() => input.mic && talk(false)}
      onkeydown={e => { if (e.key === ' ' || e.key === 'Enter') talk(true); }} onkeyup={() => talk(false)}>Talk</button>
  {/if}
  {@render children?.()}
</div>
