// Draws a model with WebGL (PixiJS): the OBS page, the panel's preview and the Rig editor all use it.
// It only places images: the engine decides every sprite's matrix, visibility and drawing.
import { Application, Container, Matrix, MeshPlane, Sprite as PixiSprite, Texture, type PlaneGeometry } from 'pixi.js';
import { GRID, streamView, type Art, type Frame } from '../engine/engine';
import type { Model } from '../model/format';

export interface Camera {
  /** 1 = the art fits the view. */
  zoom: number;
  /** Screen px. */
  panX: number;
  panY: number;
}

export interface Rig {
  readonly canvas: HTMLCanvasElement;
  /**
   * What the engine sizes lean and kicks by: screen px per canvas px of this model in the 1000x1200 OBS source the app asks for,
   * not as drawn here, so every view moves alike at its own size.
   */
  readonly stream: number;
  /** Loads the model's images (only when they changed) and tells the engine their sizes. */
  setModel(model: Model, imageVersion: number): Promise<Art>;
  update(frame: Frame): void;
  setCamera(camera: Camera): void;
  /** Screen (client) px to canvas px, and back. */
  toArt(x: number, y: number): [number, number];
  toScreen(x: number, y: number): [number, number];
  /** Faint copies of the model at other moments, under it (onion skin): red before, green after; null = none there. */
  ghosts(frames: (Frame | null)[]): void;
  /** Whether the drawing a sprite shows now is visible (not transparent) at its px (u, v), for clicking parts. */
  opaque(id: string, u: number, v: number): boolean;
  destroy(): void;
}

/** A part as drawn: a flat sprite, or a mesh for parts that bend or sit on a curved head. */
type Piece = PixiSprite | MeshPlane;
interface Drawn { sprite: Piece; frames: Texture[]; images: HTMLImageElement[]; shown: number; mask?: PixiSprite }

/** Whether a part can bend or curve: it bends, or a part it follows turns as a round shape. */
function bends(m: Model, id: string) {
  const byId = new Map(m.sprites.map(s => [s.id, s]));
  const s = byId.get(id);
  if (s?.bend) return true;
  for (let p = s, n = 0; p && n < 256; p = p.parent ? byId.get(p.parent) : undefined, n++) if (p.turn?.curve) return true;
  return false;
}
const piece = (texture: Texture, mesh: boolean): Piece => (mesh ? new MeshPlane({ texture, verticesX: GRID, verticesY: GRID }) : new PixiSprite(texture));
const bent = new WeakSet<Piece>();
/** A mesh's grid: bent or curved, or back to flat as drawn. */
function shape(p: Piece, pts: number[] | undefined) {
  if (!(p instanceof MeshPlane)) return;
  if (pts) { p.geometry.positions = new Float32Array(pts); bent.add(p); }
  else if (bent.delete(p)) (p.geometry as PlaneGeometry).build({});
}


function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${decodeURIComponent(url.split('?')[0].split('/').pop() ?? url)}`));
    img.src = url;
  });
}

export async function createRig(el: HTMLElement, imageUrl: (src: string, version: number) => string, inset = 0.05): Promise<Rig> {
  const app = new Application();
  // autoStart off: the caller renders right after updating, so there's no extra frame of delay
  await app.init({ backgroundAlpha: 0, resizeTo: el, antialias: true, autoDensity: true, resolution: devicePixelRatio || 1, preference: 'webgl', autoStart: false });
  el.append(app.canvas);
  // The pages handle the pointer with DOM events. PixiJS's own pointer handling would wake a timer every display frame.
  app.renderer.events.setTargetElement(null as unknown as HTMLCanvasElement);
  const fit = new Container(), art = new Container(), under = new Container();
  art.sortableChildren = under.sortableChildren = true;
  fit.addChild(under, art);
  const TINTS = [0xff7070, 0x70ffa0];
  let ghostSprites: Map<string, PixiSprite>[] = [];
  const clearGhosts = () => { for (const g of ghostSprites) for (const sp of g.values()) sp.destroy(); ghostSprites = []; under.removeChildren(); };
  app.stage.addChild(fit);

  let model: Model | null = null;
  let builtKey = '', generation = 0;
  let size = { w: 1000, h: 1000 }, mirror = false, scale = 1;
  let camera: Camera = { zoom: 1, panX: 0, panY: 0 };
  let drawn = new Map<string, Drawn>();
  let artInfo: Art = { sizes: {} };
  const probe = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;

  function layout() {
    const vw = app.screen.width, vh = app.screen.height;
    scale = Math.min((vw * (1 - 2 * inset)) / size.w, (vh * (1 - 2 * inset)) / size.h) * camera.zoom || 1;
    fit.scale.set(mirror ? -scale : scale, scale);
    fit.position.set((vw - size.w * scale) / 2 + (mirror ? size.w * scale : 0) + camera.panX, (vh - size.h * scale) / 2 + camera.panY);
  }
  app.renderer.on('resize', () => {
    // the page zoomed or moved to a screen of another density: draw at its pixels, not the first one's
    if (app.renderer.resolution !== (devicePixelRatio || 1)) app.renderer.resolution = devicePixelRatio || 1;
    layout();
    app.render();
  });
  // the box can change size without the window doing so (the Rig editor's modes change its layout)
  const watch = new ResizeObserver(() => app.resize());
  watch.observe(el);

  async function build(m: Model, version: number, key: string) {
    const mine = ++generation;
    // a missing or broken drawing leaves out its part, not the whole model
    const images = await Promise.all(m.sprites.map(s => Promise.all(s.images.map(d => loadImage(imageUrl(d.src, version))))
      .catch((e: Error) => { console.warn(`Left out "${s.id}": ${e.message}`); return null; })));
    if (mine !== generation) return; // a newer model arrived while these were loading
    clearGhosts();
    // with their GPU copies: each build loads its own images (skipCache), so no new part shares these
    for (const d of drawn.values()) { d.sprite.destroy(); d.mask?.destroy(); d.frames.forEach(t => t.destroy(true)); }
    art.removeChildren();
    drawn = new Map();
    const sizes: Art['sizes'] = {};
    m.sprites.forEach((s, i) => {
      const imgs = images[i];
      if (!imgs) return;
      // mipmaps: art drawn far smaller than its file (a PSD-sized model in an OBS corner) stays smooth instead of shimmering
      const frames = imgs.map(img => Texture.from({ resource: img, autoGenerateMipmaps: true }, true));
      sizes[s.id] = [frames[0].width, frames[0].height];
      const sprite = piece(frames[0], bends(m, s.id));
      art.addChild(sprite);
      drawn.set(s.id, { sprite, frames, images: imgs, shown: 0 });
    });
    // a parent with "mask" clips each child to its shape: a copy of the parent follows it as the child's mask
    for (const s of m.sprites) {
      const p = s.parent ? m.sprites.find(x => x.id === s.parent) : undefined;
      const pd = p?.mask && drawn.get(p.id), d = drawn.get(s.id);
      if (!pd || !d) continue;
      const mask = new PixiSprite(pd.frames[0]);
      art.addChild(mask);
      d.mask = mask;
      d.sprite.mask = mask;
    }
    const first = images[0]?.[0];
    const missing = m.sprites.filter((_, i) => !images[i]).map(s => s.id);
    artInfo = { canvas: m.canvas ?? (first ? { w: first.naturalWidth, h: first.naturalHeight } : undefined), sizes, missing };
    builtKey = key;
  }

  return {
    canvas: app.canvas,
    get stream() { return streamView(size); },
    async setModel(m, version) {
      model = m;
      const key = JSON.stringify([version, m.sprites.map(s => [s.id, s.images.map(d => d.src), s.mask, s.parent, bends(m, s.id)])]);
      if (key !== builtKey) await build(m, version, key);
      else generation++; // what's drawn is wanted again (a change undone): a build still loading for the change must not land
      if (m !== model) return artInfo; // a newer model came in while this one loaded: it sets the order and mirroring
      for (const s of m.sprites) { const d = drawn.get(s.id); if (d) d.sprite.zIndex = s.z; }
      size = artInfo.canvas ?? size;
      mirror = m.mirror;
      layout();
      return artInfo;
    },
    ghosts(frames) {
      if (!model) return;
      while (ghostSprites.length > frames.length) { for (const sp of ghostSprites.pop()!.values()) sp.destroy(); }
      frames.forEach((f, i) => {
        const g = (ghostSprites[i] ??= new Map());
        for (const [id, d] of drawn) {
          let sp = g.get(id);
          if (!sp) { sp = new PixiSprite(d.frames[0]); sp.tint = TINTS[i % TINTS.length]; sp.alpha = 0.3; under.addChild(sp); g.set(id, sp); }
          const s = f?.sprites[id];
          sp.visible = !!s && s.visible && s.alpha > 0;
          if (!s) continue;
          sp.zIndex = d.sprite.zIndex;
          sp.texture = d.frames[s.frame] ?? d.frames[0];
          sp.setFromMatrix(new Matrix(...s.m));
        }
      });
    },
    update(frame) {
      if (!model) return;
      const byId = new Map(model.sprites.map(s => [s.id, s]));
      for (const [id, d] of drawn) {
        const f = frame.sprites[id];
        if (!f) { d.sprite.visible = false; continue; }
        const m = new Matrix(...f.m);
        d.sprite.visible = f.visible && f.alpha > 0;
        d.sprite.alpha = f.alpha;
        d.sprite.setFromMatrix(m);
        d.shown = d.frames[f.frame] ? f.frame : 0;
        d.sprite.texture = d.frames[d.shown];
        shape(d.sprite, f.pts);
        if (d.mask) {
          const pid = byId.get(id)?.parent ?? '', p = frame.sprites[pid], pd = drawn.get(pid);
          if (p && pd) {
            d.mask.setFromMatrix(new Matrix(...p.m)); // a clip part comes flat: the engine fits its bend into m
            d.mask.texture = pd.frames[p.frame] ?? pd.frames[0]; // the drawing the parent shows now (a blink, a mouth)
          }
        }
      }
      app.render();
    },
    setCamera(c) {
      camera = c;
      layout();
    },
    toArt(x, y) {
      const r = app.canvas.getBoundingClientRect();
      const p = fit.toLocal({ x: x - r.left, y: y - r.top });
      return [p.x, p.y];
    },
    toScreen(x, y) {
      const r = app.canvas.getBoundingClientRect();
      const p = fit.toGlobal({ x, y });
      return [p.x + r.left, p.y + r.top];
    },
    opaque(id, u, v) {
      const d = drawn.get(id), img = d?.images[d.shown];
      if (!img) return false;
      probe.clearRect(0, 0, 1, 1);
      probe.drawImage(img, -Math.floor(u), -Math.floor(v));
      return probe.getImageData(0, 0, 1, 1).data[3] > 24;
    },
    destroy() {
      generation++;
      watch.disconnect();
      app.destroy(true, { children: true, texture: true });
    },
  };
}
