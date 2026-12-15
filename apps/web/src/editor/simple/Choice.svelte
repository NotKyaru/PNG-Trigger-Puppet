<script lang="ts" generics="T extends string">
  // A row of big buttons, one of them picked: the simple screens' stand-in for sliders.
  // value '' = none picked (a value fine-tuned in Advanced).
  let { label, options, value, onpick, between = 'In between these right now. Pick one to change it.' }:
    { label: string; options: { id: T; label: string }[]; value: T | ''; onpick: (v: T) => void; between?: string } = $props();
</script>

<div class="choice" role="group" aria-label={label}>
  {#each options as o (o.id)}
    <button aria-pressed={value === o.id} class:on={value === o.id} onclick={() => onpick(o.id)}>{o.label}</button>
  {/each}
</div>
{#if value === ''}<p class="note">{between}</p>{/if}
