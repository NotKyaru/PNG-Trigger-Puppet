<script lang="ts" generics="T extends string">
  // A row of big buttons, one of them picked: the simple screens' stand-in for sliders.
  // value '' = none picked (a value fine-tuned in Advanced).
  let { label, options, value, onpick }: { label: string; options: { id: T; label: string }[]; value: T | ''; onpick: (v: T) => void } = $props();
</script>

<div class="choice" role="radiogroup" aria-label={label}>
  {#each options as o (o.id)}
    <button role="radio" aria-checked={value === o.id} class:on={value === o.id} onclick={() => onpick(o.id)}>{o.label}</button>
  {/each}
</div>
