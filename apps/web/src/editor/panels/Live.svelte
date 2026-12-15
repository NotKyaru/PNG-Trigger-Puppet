<script lang="ts">
  import { onMount } from 'svelte';
  import { app, copyObsLink, OBS_URL } from '../store.svelte';
  import { keyName } from '../keys';
  import { fieldNumber } from '../rules';

  const actions = $derived(Object.entries(app.profile?.keys ?? {}));

  // mouse meter: peaks on movement, falls back smoothly
  let level = $state(0);
  let peak = 0, lastX: number | null = null, lastY = 0;
  $effect(() => {
    const { x, y } = app.input;
    if (lastX !== null) peak = Math.max(peak, Math.min(1, Math.hypot(x - lastX, y - lastY) / 60));
    lastX = x;
    lastY = y;
  });
  onMount(() => {
    let raf = requestAnimationFrame(function tick() {
      level = peak;
      peak *= 0.9;
      raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  });

  const copy = () => copyObsLink('OBS link copied');
</script>

<section>
  <h2>Live</h2>
  <div class="meters">
    {#each actions as [action, vk] (action)}
      <div class="meter">
        <small>{action}</small>
        <span class="led" class:on={app.input.held.includes(action)}></span>
        <span class="key">{keyName(vk)}</span>
      </div>
    {/each}
    <div class="meter">
      <small>Mouse</small>
      <div class="bar"><i style:width="{level * 100}%"></i></div>
      <span class="key">{Math.round(level * 100)}</span>
    </div>
  </div>
  {#if app.profile && app.model}
    <div class="mic">
      <label class="check-inline"><input type="checkbox" bind:checked={app.profile.mic.on} /> Microphone</label>
      {#if app.profile.mic.on}
        <div class="bar mic-bar" title="Your voice; the line is where talking starts">
          <i class:talking={(app.input.mic ?? 0) > 0 && (app.input.mic ?? 0) >= app.profile.mic.threshold} style:width="{app.input.mic ?? 0}%"></i>
          <b style:left="{app.profile.mic.threshold}%"></b>
        </div>
        <select value={app.profile.mic.device ?? ''} onchange={e => { if (e.currentTarget.value) app.profile!.mic.device = e.currentTarget.value; else delete app.profile!.mic.device; }} aria-label="Which microphone">
          <option value="">Windows default</option>
          {#each [...new Set([...(app.library.mics ?? []), ...(app.profile.mic.device ? [app.profile.mic.device] : [])])] as d (d)}<option value={d}>{d}{app.library.micMissing && d === app.profile.mic.device && !app.library.mics?.includes(d) ? ' (not found: using the Windows default)' : ''}</option>{/each}
        </select>
        <input type="range" min="1" max="100" bind:value={app.profile.mic.threshold} aria-label="Talking starts at this level" title="Talking starts at this level" />
      {/if}
    </div>
    {#if app.profile.mic.on}
      <label class="field"><span>Hop on talking</span><span class="pair"><input type="number" min="0" max="500" step="5" value={app.model.motion.talkBounce} onchange={e => (app.model!.motion.talkBounce = fieldNumber(e.currentTarget, app.model!.motion.talkBounce, 0, 500))} /><span class="dim">px, when you start (this model)</span></span></label>
      <p class="hint">Parts set to show only while talking (Rig, Visibility) follow your voice. Save once to switch the microphone on or off; nothing is recorded.</p>
    {/if}
    <label class="field" title="Glances of a head that turns, breathing, how far talking mouths open with your voice, how far the body lags the head. 0 = calm: the plain motion"><span>Liveliness</span><span class="pair"><input type="range" min="0" max="2" step="0.1" bind:value={app.model.motion.lively} /><span class="dim">{app.model.motion.lively.toFixed(1)} (this model)</span></span></label>
    <label class="check-inline" title="Open eyes squash shut before the closed ones show"><input type="checkbox" bind:checked={app.model.motion.softBlink} /> Soft blink</label>
  {/if}
  <div class="readout">
    <span>Current pose</span>
    <span class="pose-now">
      {app.live.pose || '—'}{#if app.live.state && app.live.state !== app.live.pose}<small> · {app.live.state}</small>{/if}
    </span>
  </div>
  <div class="readout">
    <span class="link">{OBS_URL}</span>
    <button onclick={copy}>Copy OBS link</button>
  </div>
  <p class="hint">In OBS add a Browser Source with this link. It updates by itself when you save.</p>
</section>
