<script lang="ts">
  // A first-time tip: shows until "Got it", then never again on this PC.
  import type { Snippet } from 'svelte';

  let { id, place = '', children }: { id: string; place?: string; children: Snippet } = $props();
  let closed = $state(false);
  const seen = $derived(closed || localStorage.getItem('puppet.tip.' + id) === '1');
  function close() {
    closed = true;
    localStorage.setItem('puppet.tip.' + id, '1');
  }
</script>

{#if !seen}
  <div class="tip float {place}" role="status">
    <div>{@render children()}</div>
    <button class="cta small" onclick={close}>Got it</button>
  </div>
{/if}
