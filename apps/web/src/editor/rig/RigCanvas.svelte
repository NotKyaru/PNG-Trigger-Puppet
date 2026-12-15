<script lang="ts" module>
  /** select: click picks a part and nothing else (the simple Edit screen). */
  export type Tool = 'move' | 'rotate' | 'scale' | 'pivot' | 'select';
</script>

<script lang="ts">
  // The Rig editor's canvas: the real renderer and engine, drawn at rest while you place things.
  // Click picks the front-most part under the pointer (Alt+click: the one behind it); locked and hidden parts
  // are skipped. What a drag does depends on the tool: move, rotate, scale, or place the pivot. Shift snaps.
  // The round handle rotates and the square one scales with any tool. Drag empty space to pan, wheel zooms.
  // In Animate, moves and turns set keys at the playhead. While testing, dragging fakes mouse movement.
  // Shake runs the physics for a few seconds with a jolt of fake mouse movement; speed slows time down.
  import { onMount } from 'svelte';
  import { app, toast } from '../store.svelte';
  import { apply, clipLength, Engine, invert, mul, sampleKeys, type Frame, type Input, type Mat } from '../../engine/engine';
  import { loadModel, loadProfile, type Key, type Model, type Sprite } from '../../model/format';
  import { createRig, type Camera, type Rig } from '../../render/rig';
  import { setKey } from './tree';

  let { pose, testing, live, fake = $bindable(), clip, time, animate, tool, speed, shakes, onion = false, handles = true, partBox = $bindable(null), sizes = $bindable({}) }: {
    pose: string; testing: boolean; live: boolean; fake: Input; clip: string; time: number; animate: boolean;
    tool: Tool; speed: number; shakes: number; onion?: boolean; handles?: boolean;
    /** Where the selected part is drawn, in px of this canvas (for a card placed next to it). */
    partBox?: { l: number; t: number; r: number; b: number } | null;
    /** Size of each part's first drawing, once the art has loaded. */
    sizes?: Record<string, [number, number]>;
  } = $props();

  let host: HTMLDivElement;
  let rig: Rig | null = null;
  let engine: Engine | null = null;
  let ghost: Engine | null = null; // poses the onion-skin copies, so the real engine's motion isn't touched
  let valid: Model | null = null; // the last edit that passed validation (the banner explains the others)
  let frame: Frame | null = null; // the last drawn frame: what you see is what you click
  let ready = $state(false);
  let error = $state('');
  let camera: Camera = { zoom: 1, panX: 0, panY: 0 };
  let box = $state<{ points: string; ox: number; oy: number; hx: number; hy: number; tx: number; ty: number; sx: number; sy: number } | null>(null);
  const still: Input = { x: 0, y: 0, held: [], n: {} };
  const debug = new URLSearchParams(location.search).has('debug');

  // the engine's clock runs at `speed`; a shake runs the physics for SHAKE_MS of that clock
  const SHAKE_MS = 3000;
  let sim = 0, lastReal = 0, shakeFrom = -Infinity, shoves = 0;
  const shaking = () => sim - shakeFrom < SHAKE_MS;
  function shakeInput(): Input {
    const t = (sim - shakeFrom) / 1000;
    const jolt = t < 1.2 ? Math.sin(t * 2 * Math.PI / 0.4) * Math.exp(-t / 0.3) : 0; // a quick sway of the body, fading
    return { x: jolt * 500, y: jolt * -150, held: [], n: {} };
  }
  // the parts themselves get pushed right, then left: the springs show how they settle
  const SHOVES = [{ at: 30, x: 70, y: -25 }, { at: 260, x: -90, y: 20 }];
  $effect(() => { if (shakes > 0) { shakeFrom = sim; shoves = 0; } });

  onMount(() => {
    let raf = 0, gone = false;
    createRig(host, (src, v) => `/model/${encodeURIComponent(src)}?v=${v}`, 0.04)
      .then(r => { if (gone) r.destroy(); else { rig = r; ready = true; raf = requestAnimationFrame(loop); } })
      .catch(e => (error = 'This editor needs WebGL: ' + (e as Error).message));
    return () => { gone = true; cancelAnimationFrame(raf); rig?.destroy(); rig = null; };

    function loop(now: number) {
      raf = requestAnimationFrame(loop);
      sim += (lastReal ? now - lastReal : 0) * speed;
      lastReal = now;
      if (!rig || !engine || !valid) return;
      const moving = testing || shaking();
      const input = testing ? (live ? app.input : fake) : shaking() ? shakeInput() : still;
      const f = engine.update(sim, input, testing ? null : pose, rig.stream, !moving, !testing && clip ? time : null, !testing && clip ? clip : null);
      if (shaking()) while (shoves < SHOVES.length && sim - shakeFrom >= SHOVES[shoves].at) {
        const sh = SHOVES[shoves++];
        engine.shove(sh.x / rig.stream, sh.y / rig.stream); // px of the stream, so it is the same push at any zoom
      }
      const st = onion && clip ? valid.states.find(s => s.id === clip) : undefined;
      if (st && ghost) {
        // the keys just before and after the playhead, as faint copies
        const times = [...new Set(Object.values(st.keys ?? {}).flatMap(l => l.map(k => k.t)))].sort((a, b) => a - b);
        const around = [times.filter(t => t < time - 1).at(-1), times.find(t => t > time + 1)];
        rig.ghosts(around.map(t => (t === undefined ? null : ghost!.update(sim, still, pose, rig!.stream, true, t, clip))));
      } else rig.ghosts([]);
      if (app.hidden.length && !testing) for (const id of app.hidden) if (f.sprites[id]) f.sprites[id] = { ...f.sprites[id], visible: false };
      // a talking mouth or closed eyes are hidden at rest: show the selected one, so it can be placed
      const sel = !testing && valid.sprites.find(x => x.id === app.sprite);
      if (sel && (sel.talk || sel.eyes) && sel.show.includes(pose) && !app.hidden.includes(sel.id)) f.sprites[sel.id] = { ...f.sprites[sel.id], visible: true };
      rig.update(f);
      frame = f;
      if (debug) (window as unknown as { rigFrame: unknown }).rigFrame = f; // editor.html?debug: for checking motion
      const s = valid.sprites.find(x => x.id === app.sprite), size = s && sizes[s.id];
      if (!s || !size || !f.sprites[s.id] || testing) { box = null; if (partBox) partBox = null; return; }
      const m = f.sprites[s.id].m, r = host.getBoundingClientRect();
      const local = (p: [number, number]) => { const [x, y] = rig!.toScreen(...apply(m, p[0], p[1])); return [x - r.left, y - r.top]; };
      const [w, h] = size;
      const c = [local([0, 0]), local([w, 0]), local([w, h]), local([0, h])];
      const xs = c.map(p => p[0]), ys = c.map(p => p[1]);
      const pb = { l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) };
      // only real moves: the card next to the part shouldn't jiggle with the breathing
      if (!partBox || Math.abs(pb.l - partBox.l) + Math.abs(pb.t - partBox.t) + Math.abs(pb.r - partBox.r) > 12) partBox = pb;
      const [ox, oy] = local(s.origin ?? [w / 2, h / 2]);
      const [tx, ty] = local([w / 2, 0]);
      const len = Math.hypot(tx - ox, ty - oy) || 1; // the rotate handle sits beyond the top edge, away from the pivot
      box = { points: c.map(p => p.join(',')).join(' '), ox, oy, tx, ty, hx: tx + ((tx - ox) / len) * 26, hy: ty + ((ty - oy) / len) * 26, sx: c[2][0], sy: c[2][1] };
    }
  });

  // every edit goes straight to the engine and renderer
  $effect(() => {
    const snap = $state.snapshot(app.model), prof = $state.snapshot(app.profile), version = app.imageVersion;
    if (!ready || !snap || !prof) return;
    let m: Model;
    try { m = loadModel(snap); } catch { return; }
    const p = loadProfile(prof);
    if (engine) engine.setModel(m, p); else engine = new Engine(m, p);
    if (ghost) ghost.setModel(m, p); else ghost = new Engine(m, p);
    valid = m;
    rig!.setModel(m, version).then(art => { sizes = art.sizes; engine!.setArt(art); ghost!.setArt(art); error = art.missing?.length ? `Missing drawing, left out: ${art.missing.join(', ')}. Pick the part in Advanced (RIG) and use Replace… under Drawings, or remove the part.` : ''; }).catch(e => (error = (e as Error).message));
  });

  const editable = (id: string) => app.model?.sprites.find(s => s.id === id);
  /** Image px to canvas px as drawn now (keys included), or at rest before the first frame. */
  const drawn = (s: Sprite): Mat => frame?.sprites[s.id]?.m ?? engine!.rest(s);

  /** Parts of this pose under a canvas point, front-most first. Locked and hidden ones don't count. */
  function hits(x: number, y: number): Sprite[] {
    if (!valid || !engine) return [];
    return [...valid.sprites]
      .filter(s => s.show.includes(pose) && (frame?.sprites[s.id]?.alpha ?? 1) > 0 && (!(s.talk || s.eyes) || frame?.sprites[s.id]?.visible !== false) && !app.locked.includes(s.id) && !app.hidden.includes(s.id))
      .sort((a, b) => b.z - a.z)
      .filter(s => {
        const size = sizes[s.id];
        if (!size) return false;
        const [u, v] = apply(invert(drawn(s)), x, y);
        return u >= 0 && v >= 0 && u < size[0] && v < size[1] && rig!.opaque(s.id, u, v) && unclipped(s, x, y); // see-through pixels don't count
      });
  }
  /** False where a masking parent clips the part away: what isn't drawn can't be clicked. */
  function unclipped(s: Sprite, x: number, y: number) {
    const p = s.parent ? valid!.sprites.find(q => q.id === s.parent) : undefined;
    if (!p?.mask || !frame?.sprites[p.id]) return true;
    const [u, v] = apply(invert(frame.sprites[p.id].m), x, y);
    return rig!.opaque(p.id, u, v);
  }

  type Drag =
    | { kind: 'move'; s: Sprite; x: number; y: number; at: [number, number] }
    | { kind: 'origin'; s: Sprite; corner: [number, number] }
    | { kind: 'rotate'; s: Sprite; angle: number; rot: number; turned: number }
    | { kind: 'scale'; s: Sprite; dist: number; scale: number; pivot: [number, number]; rest: [number, number] }
    | { kind: 'pan'; x: number; y: number; panX: number; panY: number }
    | { kind: 'mouse'; x: number; y: number };
  let drag: Drag | null = null;

  const restOf = (s: Sprite): Mat => engine!.rest(s); // reads the live (just edited) values
  const imageOrigin = (s: Sprite): [number, number] => {
    const size = sizes[s.id] ?? [0, 0];
    return s.origin ?? [size[0] / 2, size[1] / 2];
  };
  const pivotOf = (s: Sprite) => apply(drawn(s), ...imageOrigin(s));
  const angleAt = (s: Sprite, x: number, y: number) => { const [ox, oy] = pivotOf(s); return Math.atan2(y - oy, x - ox) * 180 / Math.PI; };

  // keying: the state being animated, and the selected part's key values at the playhead
  const clipState = () => (animate && clip ? app.model?.states.find(s => s.id === clip) : undefined);
  const keyNow = (s: Sprite): Key | null => {
    const st = clipState();
    return st ? sampleKeys(st.keys?.[s.id], time, clipLength(st)) : null;
  };
  /** A canvas-space shift as the sprite's own offset: its parent may be turned by its own keys. */
  function localShift(s: Sprite, dx: number, dy: number): [number, number] {
    const p = s.parent && valid?.sprites.find(x => x.id === s.parent);
    if (!p || !frame?.sprites[p.id]) return [dx, dy];
    const W = invert(mul(frame.sprites[p.id].m, invert(engine!.rest(p))));
    return [W[0] * dx + W[2] * dy, W[1] * dx + W[3] * dy];
  }

  function startRotate(s: Sprite, x: number, y: number) {
    drag = { kind: 'rotate', s, angle: angleAt(s, x, y), rot: keyNow(s)?.rot ?? s.rot, turned: 0 };
  }
  function startScale(s: Sprite, x: number, y: number) {
    const [px, py] = pivotOf(s);
    drag = { kind: 'scale', s, dist: Math.hypot(x - px, y - py) || 1, scale: s.scale, pivot: [px, py], rest: engine!.origin(s) };
  }

  function down(e: PointerEvent) {
    if (!rig || !engine || (e.button !== 0 && e.button !== 1)) return;
    host.setPointerCapture(e.pointerId);
    host.focus();
    if (e.button === 1) { e.preventDefault(); drag = { kind: 'pan', x: e.clientX, y: e.clientY, panX: camera.panX, panY: camera.panY }; return; }
    if (testing) { drag = { kind: 'mouse', x: e.clientX, y: e.clientY }; return; }
    const [x, y] = rig.toArt(e.clientX, e.clientY);
    const selected = editable(app.sprite);
    const target = e.target as Element;
    if (selected && target.closest('.rotate-handle')) return startRotate(selected, x, y);
    if (selected && target.closest('.scale-handle')) return startScale(selected, x, y);
    if (tool === 'pivot' && selected && !e.altKey) { drag = { kind: 'origin', s: selected, corner: apply(restOf(selected), 0, 0) }; moveOrigin(drag, x, y); return; }
    const under = hits(x, y);
    // Alt+click: the part behind the selected one (cycles through everything under the pointer)
    if (e.altKey && under.length) {
      const i = under.findIndex(s => s.id === app.sprite);
      app.sprite = under[(i + 1) % under.length].id;
      return;
    }
    // Rotate and Scale work on the selected part wherever you drag, unless you grab another part
    const s = (under[0] && editable(under[0].id)) || (tool === 'rotate' || (tool === 'scale' && !animate) ? selected : undefined);
    if (!s) { drag = { kind: 'pan', x: e.clientX, y: e.clientY, panX: camera.panX, panY: camera.panY }; return; }
    app.sprite = s.id;
    if (tool === 'select') return;
    if (tool === 'rotate') return startRotate(s, x, y);
    if (tool === 'scale' && !animate) return startScale(s, x, y);
    const k = keyNow(s);
    drag = { kind: 'move', s, x, y, at: k ? [k.x, k.y] : [...s.at] };
  }

  function moveOrigin(d: { s: Sprite; corner: [number, number] }, x: number, y: number) {
    const s = d.s;
    const [u, v] = apply(invert(drawn(s)), x, y); // where you clicked on the art as it's drawn
    s.origin = [Math.round(u), Math.round(v)];
    // a rotated sprite would swing around its new pivot: shift it so the art stays where it was when the drag
    // began (measured from there each time, so the rounding never adds up)
    const after = apply(restOf(s), 0, 0);
    s.at = [Math.round(s.at[0] + d.corner[0] - after[0]), Math.round(s.at[1] + d.corner[1] - after[1])];
  }

  function move(e: PointerEvent) {
    if (!drag || !rig) return;
    if (!e.buttons) { drag = null; return; } // let go outside the window
    if (drag.kind === 'mouse') {
      fake = { ...fake, x: fake.x + (e.clientX - drag.x) * 3, y: fake.y + (e.clientY - drag.y) * 3 };
      drag = { ...drag, x: e.clientX, y: e.clientY };
      return;
    }
    if (drag.kind === 'pan') {
      camera = { ...camera, panX: drag.panX + e.clientX - drag.x, panY: drag.panY + e.clientY - drag.y };
      rig.setCamera(camera);
      return;
    }
    const [x, y] = rig.toArt(e.clientX, e.clientY);
    const st = clipState(), k = keyNow(drag.s);
    if (drag.kind === 'move') {
      let dx = x - drag.x, dy = y - drag.y;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } // one axis
      [dx, dy] = st ? localShift(drag.s, dx, dy) : [dx, dy];
      const to: [number, number] = [Math.round(drag.at[0] + dx), Math.round(drag.at[1] + dy)];
      if (st && k) setKey(st, drag.s.id, time, { x: to[0], y: to[1] }, k);
      else drag.s.at = to;
    } else if (drag.kind === 'origin') moveOrigin(drag, x, y);
    else if (drag.kind === 'rotate') {
      const angle = angleAt(drag.s, x, y);
      const turned = drag.turned + ((angle - drag.angle + 540) % 360) - 180; // measured step by step: the pivot can move with keys
      let rot = drag.rot + turned;
      rot = e.shiftKey ? Math.round(rot / 15) * 15 : Math.round(rot * 10) / 10;
      if (st && k) setKey(st, drag.s.id, time, { rot }, k);
      else drag.s.rot = rot;
      drag = { ...drag, angle, turned };
    } else if (drag.kind === 'scale') {
      const [px, py] = drag.pivot;
      let scale = drag.scale * Math.hypot(x - px, y - py) / drag.dist;
      scale = Math.max(0.01, Math.min(100, e.shiftKey ? Math.round(scale * 10) / 10 || 0.1 : Math.round(scale * 1000) / 1000));
      // grow around the pivot: it stays where it was when the drag began (so the rounding never adds up)
      const [ox, oy] = imageOrigin(drag.s), [cx, cy] = drag.rest;
      drag.s.scale = scale;
      drag.s.at = [Math.round(cx - ox * scale), Math.round(cy - oy * scale)];
    }
  }

  function wheel(e: WheelEvent) {
    if (!rig) return;
    e.preventDefault();
    camera = { ...camera, zoom: Math.max(0.2, Math.min(8, camera.zoom * Math.exp(-e.deltaY * 0.0015))) };
    rig.setCamera(camera);
  }

  function key(e: KeyboardEvent) {
    const s = editable(app.sprite);
    const step = e.shiftKey ? 10 : 1;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (!s || !d[e.key] || testing || tool === 'select') return;
    e.preventDefault();
    const st = clipState(), k = keyNow(s);
    if (st && k) setKey(st, s.id, time, { x: k.x + d[e.key][0], y: k.y + d[e.key][1] }, k);
    else s.at = [s.at[0] + d[e.key][0], s.at[1] + d[e.key][1]];
  }

  export function resetView() {
    camera = { zoom: 1, panX: 0, panY: 0 };
    rig?.setCamera(camera);
  }
</script>

<!-- A drawing surface: focusable, with keyboard nudging, so the pointer is not the only way to move parts. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="rig-canvas tool-{tool}"
  class:testing
  bind:this={host}
  tabindex="0"
  role="application"
  aria-label="Rig canvas: click a part to select it, Alt+click for the part behind, drag to use the tool, arrow keys nudge"
  onpointerdown={down}
  onpointermove={move}
  onpointerup={() => (drag = null)}
  onpointercancel={() => (drag = null)}
  onwheel={wheel}
  onkeydown={key}
>
  {#if box}
    <svg class="selection" aria-hidden="true">
      <polygon points={box.points} />
      <line x1={box.tx} y1={box.ty} x2={box.hx} y2={box.hy} />
      <circle class="origin" cx={box.ox} cy={box.oy} r="9" />
      <line class="origin" x1={box.ox - 14} y1={box.oy} x2={box.ox + 14} y2={box.oy} />
      <line class="origin" x1={box.ox} y1={box.oy - 14} x2={box.ox} y2={box.oy + 14} />
    </svg>
    {#if handles}<button class="rotate-handle" style="left: {box.hx}px; top: {box.hy}px" aria-label="Drag to rotate" onclick={() => toast('Drag the round handle to rotate')}></button>
    {#if !animate}<button class="scale-handle" style="left: {box.sx}px; top: {box.sy}px" aria-label="Drag to scale" onclick={() => toast('Drag the square handle to scale')}></button>{/if}{/if}
  {/if}
  {#if error}<p class="canvas-msg">{error}</p>{/if}
</div>
