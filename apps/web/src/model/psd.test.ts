import { describe, expect, it } from 'vitest';
import { getLayerImageData, initializeCanvas, readPsd, writePsd, type Layer, type Psd } from 'ag-psd';
import { crc32, mergePsd, planPsd, zipEntry, zipStore } from './psd';
import { loadModel } from './format';

const px = (name: string, extra: Partial<Layer> = {}): Layer => ({ name, left: 0, top: 0, right: 10, bottom: 10, ...extra });
const doc = (children: Layer[], extra: Partial<Psd> = {}): Psd => ({ width: 100, height: 100, children, ...extra });

describe('planPsd', () => {
  it('turns top-level groups into poses, layers bottom to top, and the model validates', () => {
    const plan = planPsd(doc([
      { name: 'Idle', children: [px('body'), px('hair front')] },
      { name: 'reload', hidden: true, children: [px('body'), px('mag')] },
      { name: 'aim', children: [px('body')] },
    ]), 'My rig');
    expect(plan.model.poses).toEqual(['idle', 'reload', 'aim']); // hidden pose groups still count
    expect(plan.model.sprites.map(s => [s.id, s.images[0].src, s.show, s.z])).toEqual([
      ['idle-body', 'idle-body.png', ['idle'], 0], ['idle-hair-front', 'idle-hair-front.png', ['idle'], 1],
      ['reload-body', 'reload-body.png', ['reload'], 2], ['reload-mag', 'reload-mag.png', ['reload'], 3],
      ['aim-body', 'aim-body.png', ['aim'], 4],
    ]);
    expect(plan.model.canvas).toEqual({ w: 100, h: 100 });
    expect(plan.model.states.map(s => `${s.id}:${s.pose}`)).toEqual(['reload:reload', 'aim:aim', 'hipfire:aim', 'idle:idle']);
    expect(plan.warnings).toEqual([]);
    expect(() => loadModel(plan.model)).not.toThrow();
    expect(plan.model.name).toBe('My rig');
  });

  it('makes a flat file one idle pose and keeps only rules for poses it has', () => {
    const plan = planPsd(doc([px('a'), px('b')]), 'flat');
    expect(plan.model.poses).toEqual(['idle']);
    expect(plan.model.states.map(s => s.id)).toEqual(['idle']);
    expect(plan.warnings).toEqual([]); // reload and aim are extras: nothing to confirm
    expect(() => loadModel(plan.model)).not.toThrow();
  });

  it('falls back to the first pose when there is no idle group', () => {
    const plan = planPsd(doc([{ name: 'base', children: [px('x')] }, { name: 'aim', children: [px('x')] }]), 'x');
    expect(plan.model.states.at(-1)).toMatchObject({ id: 'idle', pose: 'base' });
    expect(() => loadModel(plan.model)).not.toThrow();
  });

  it('makes groups not named after a pose folders of one idle pose (the usual "Folder 1", "Hair / Face / Body" files)', () => {
    const plan = planPsd(doc([{ name: 'Folder 1', children: [px('Layer 5')] }, px('Layer 1')]), 'Meddy');
    expect(plan.model.poses).toEqual(['idle']);
    expect(plan.parts.map(p => [p.file, p.legacy])).toEqual([['idle-folder-1-layer-5.png', 'idle-layer-5.png'], ['idle-layer-1.png', 'idle-layer-1.png']]);
    expect(plan.warnings).toEqual([]);
    expect(planPsd(doc([{ name: 'Aim', children: [px('x')] }]), 'x').model.poses).toEqual(['aim']);
    const parts = planPsd(doc([
      { name: 'Body', children: [px('body'), px('arm')] }, { name: 'Face', children: [px('head'), px('eyes')] }, { name: 'Hair', children: [px('bangs')] },
    ]), 'x');
    expect([parts.model.poses, parts.model.sprites.map(s => s.id)]).toEqual([['idle'], ['idle-body-body', 'idle-body-arm', 'idle-face-head', 'idle-face-eyes', 'idle-hair-bangs']]);
    expect(parts.model.sprites.find(s => s.id === 'idle-face-head')!.turn).toBeDefined();
    expect(() => loadModel(parts.model)).not.toThrow();
  });

  it('imports loose art next to a hidden sketch folder or an empty group, the sketch hidden', () => {
    const sketch = planPsd(doc([{ name: 'Sketch', hidden: true, children: [px('rough 1'), px('rough 2')] }, px('body'), px('head')]), 'x');
    expect(sketch.model.sprites.map(s => [s.id, s.show])).toEqual([['idle-sketch-rough-1', []], ['idle-sketch-rough-2', []], ['idle-body', ['idle']], ['idle-head', ['idle']]]);
    const empty = planPsd(doc([{ name: 'Group 1', children: [] }, px('body'), px('head')]), 'x');
    expect(empty.model.sprites.map(s => s.id)).toEqual(['idle-body', 'idle-head']);
    expect(() => loadModel(sketch.model)).not.toThrow();
  });

  it('brings a flat file\'s paper in hidden: a bottom layer named Background or Paper, or an opaque one filling the canvas', () => {
    const named = planPsd(doc([px('BACKGROUND'), px('body')]), 'x');
    expect(named.model.sprites.map(s => s.show)).toEqual([[], ['idle']]);
    expect(named.warnings).toEqual(['"BACKGROUND" looks like the paper behind the drawing: it comes in hidden (show it in Edit model if it is part of the character)']);
    const full = (name: string) => doc([px(name, { right: 100, bottom: 100 }), px('body')]);
    expect(planPsd(full('Layer 1'), 'x', l => l.name === 'Layer 1').model.sprites[0].show).toEqual([]); // opaque
    expect(planPsd(full('Layer 1'), 'x').model.sprites[0].show).toEqual(['idle']); // see-through: the art itself
    expect(planPsd(doc([px('Background')]), 'x').model.sprites[0].show).toEqual(['idle']); // the only layer: it is the art
  });

  it('flattens sub-groups, multiplies opacity, skips empty layers, keeps hidden ones hidden', () => { // (named ones: the template test)
    const plan = planPsd(doc([{ name: 'idle', opacity: 0.5, children: [
      { name: 'head', opacity: 0.5, children: [px('eye'), px('wink', { hidden: true })] },
      { name: 'mouths', hidden: true, children: [px('open')] }, // a hidden group hides what's in it
      px('empty', { right: 0 }),
    ] }]), 'x');
    expect(plan.parts.map(p => [p.file, p.legacy, p.opacity])).toEqual([
      ['idle-head-eye.png', 'idle-eye.png', 0.25], ['idle-head-wink.png', 'idle-wink.png', 0.25], ['idle-mouths-open.png', 'idle-open.png', 0.5],
    ]);
    expect(plan.model.sprites.map(s => [s.id, s.show])).toEqual([['idle-head-eye', ['idle']], ['idle-head-wink', []], ['idle-mouths-open', []]]);
    expect(plan.warnings).toContain('2 hidden layers come in hidden: the Guide asks what each is (closed eyes, an open mouth…)');
    expect(() => loadModel(plan.model)).not.toThrow();
  });

  it('warns about what it cannot draw, one line per kind', () => {
    const plan = planPsd(doc([px('loose'), { name: 'idle', children: [
      ...['mul', 'mul 2', 'mul 3', 'mul 4', 'mul 5'].map(n => px(n, { blendMode: 'multiply' })),
      px('fx', { effects: { dropShadow: [{ enabled: true }] } as Layer['effects'] }),
      px('fx off', { effects: { disabled: true, dropShadow: [{ enabled: true }] } as Layer['effects'] }),
      px('masked', { mask: { left: 0, top: 0, right: 1, bottom: 1 } }), // drawn with its mask: nothing to say
      px('curves', { adjustment: { type: 'curves' } as Layer['adjustment'] }),
    ] }]), 'x');
    expect(plan.warnings).toEqual([
      'Layers outside a pose group are skipped: "loose"',
      'Blend modes other than Normal are drawn as Normal (5 layers): "idle/mul", "idle/mul 2", "idle/mul 3" and 2 more',
      'Layer effects (shadow, stroke, glow…) are not drawn: merge them into the layer first (1 layer): "idle/fx"',
      'Adjustment layers are skipped (1 layer): "idle/curves"',
    ]);
    expect(plan.parts.map(p => p.file)).not.toContain('idle-curves.png');
  });

  it('draws clipped layers into the layer they clip to; pupils stay a part, clipped by it', () => {
    const plan = planPsd(doc([{ name: 'idle', children: [
      px('hair'), px('shading', { clipping: true }), px('shine', { clipping: true }),
      px('eye white', { right: 40, bottom: 20 }), px('pupils', { clipping: true, left: 5, top: 5, right: 15, bottom: 15 }),
      px('skin'), px('mouth open', { clipping: true, hidden: true }), // an alternate keeps its job
      { name: 'folder', children: [px('a')] }, px('clipped to the folder', { clipping: true }),
    ] }]), 'x');
    expect(plan.parts.map(p => [p.file, p.clipped.map(l => l.name)])).toEqual([
      ['idle-hair.png', ['shading', 'shine']], ['idle-eye-white.png', []], ['idle-pupils.png', []], ['idle-skin.png', []],
      ['idle-mouth-open.png', []], ['idle-folder-a.png', []], ['idle-clipped-to-the-folder.png', []],
    ]);
    const get = (id: string) => plan.model.sprites.find(s => s.id === id)!;
    expect([get('idle-pupils').parent, get('idle-eye-white').mask, get('idle-pupils').look]).toEqual(['idle-eye-white', true, { x: 3, y: 2 }]); // from the 20 px eye
    expect(get('idle-mouth-open')).toMatchObject({ talk: 'talking', show: ['idle'] });
    expect(plan.warnings.join('\n')).toMatch(/Clipping masks on these are not drawn: each is a part of its own \(2 layers\): "idle\/mouth open", "idle\/clipped to the folder"/);
    expect(() => loadModel(plan.model)).not.toThrow();
  });

  it('keeps names unique, file-safe and at most 40 characters', () => {
    const plan = planPsd(doc([{ name: 'Idle', children: [px('Body!'), px('body'), px('日本'), px('日本')] }, { name: 'idle', children: [px('x')] }]), 'x');
    // a name with no letters gets a code made from it: the same layer keeps it when the file changes
    expect(plan.parts.map(p => p.file)).toEqual(['idle-body.png', 'idle-body-2.png', 'idle-layer-1jexdqk.png', 'idle-layer-1jexdqk-2.png', 'idle-2-x.png']);
    expect(() => loadModel(plan.model)).not.toThrow();
    const long = 'Character pose with the gun aimed to the left side';
    const poses = planPsd(doc([{ name: 'idle', children: [px('a')] }, { name: long + ' A', children: [px('a')] }, { name: long + ' B', children: [px('a')] }]), 'x');
    expect(poses.model.poses.every(p => p.length <= 40)).toBe(true);
    expect(() => loadModel(poses.model)).not.toThrow();
    const deep = planPsd(doc([{ name: 'Character final version 3', children: [{ name: 'Hair', children: [{ name: 'Left', children: [px('strand'), px('strand')] }] }] }]), 'x');
    expect(deep.model.sprites.map(s => s.id)).toEqual(['idle-hair-left-strand', 'idle-hair-left-strand-2']); // the innermost folders that fit
  });

  it('pairs a plain eyes or mouth layer with a named closed eye or open mouth', () => {
    const plan = planPsd(doc([{ name: 'idle', children: [px('eyes'), px('eyes closed', { hidden: true }), px('mouth'), px('mouth open', { hidden: true })] }]), 'x');
    expect(plan.model.sprites.map(s => [s.id, s.eyes, s.talk])).toEqual([
      ['idle-eyes', 'open', undefined], ['idle-eyes-closed', 'closed', undefined], ['idle-mouth', undefined, 'quiet'], ['idle-mouth-open', undefined, 'talking'],
    ]);
  });

  it('leaves out what hidden folders hold rather than refuse a file over the layer limit', () => {
    const kids = [...Array.from({ length: 150 }, (_, i) => px('part ' + i)), { name: 'old', hidden: true, children: Array.from({ length: 60 }, (_, i) => px('sketch ' + i)) }];
    const plan = planPsd(doc([{ name: 'idle', children: kids }]), 'x');
    expect(plan.parts.length).toBe(150);
    expect(plan.warnings).toContain('The PSD has more than 200 layers: the 60 in hidden folders are left out');
    expect(() => loadModel(plan.model)).not.toThrow();
    expect(planPsd(doc([{ name: 'idle', children: kids.slice(0, 120).concat(kids.at(-1)!) }]), 'x').parts.length).toBe(180); // under: all in
  });

  it('sizes pupils from the eye that clips them, in their own pose, and never past what a model can hold', () => {
    // pupils with no open eye around them don't look around
    const lone = planPsd(doc([{ name: 'idle', children: [px('head', { right: 100, bottom: 100 }), px('eye whites', { left: 20, top: 20, right: 40, bottom: 30 }), px('pupils', { left: 25, top: 21, right: 35, bottom: 29 })] }]), 'x');
    expect(lone.model.sprites.find(s => s.id === 'idle-pupils')!.look).toBeUndefined();
    // layers as big as the canvas (some exporters write them so) still make a model that opens
    const W = 4400, full = (name: string, hidden?: boolean) => px(name, { right: W, bottom: W, hidden });
    const big = planPsd(doc(['back hair', 'body', 'head', 'eyes open', 'pupils', 'eyes closed', 'mouth closed', 'brows', 'bangs'].map(n => full(n, n === 'eyes closed')), { width: W, height: W }), 'x');
    const s = (id: string) => big.model.sprites.find(x => x.id === 'idle-' + id)!;
    expect([s('pupils').look, s('brows').brow]).toEqual([{ x: 688, y: 330 }, 132]);
    expect(() => loadModel(JSON.parse(JSON.stringify(big.model)))).not.toThrow();
  });

  it('refuses files it cannot handle', () => {
    expect(() => planPsd(doc([px('a')], { width: 9000 }), 'x')).toThrow(/most is 8000/);
    expect(() => planPsd(doc([px('a')], { bitsPerChannel: 16 }), 'x')).toThrow(/8 bits/);
    expect(() => planPsd(doc([px('a', { hidden: true })]), 'x')).toThrow(/no visible layers/);
    expect(() => planPsd(doc(Array.from({ length: 201 }, (_, i) => px('l' + i))), 'x')).toThrow(/most is 200/);
  });

  it('reads a real PSD written by ag-psd: order, positions and pixels survive', () => {
    // Node has no canvas; the browser uses its own. Only plain pixel buffers are needed here.
    initializeCanvas(() => { throw new Error('no canvas in tests'); }, (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) as ImageData);
    const solid = (w: number, h: number, v: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(v) });
    const bytes = writePsd({ width: 64, height: 48, children: [
      { name: 'idle', children: [
        { name: 'back', left: 0, top: 0, right: 64, bottom: 48, imageData: solid(64, 48, 200) },
        { name: 'front', left: 10, top: 5, right: 30, bottom: 20, imageData: solid(20, 15, 255) },
      ] },
    ] } as Psd, { generateThumbnail: false });
    const psd = readPsd(bytes, { useRawData: true, skipCompositeImageData: true, skipThumbnail: true });
    const plan = planPsd(psd, 'real');
    expect(plan.parts.map(p => p.file)).toEqual(['idle-back.png', 'idle-front.png']);
    const front = plan.parts[1].layer;
    expect([front.left, front.top]).toEqual([10, 5]);
    const pixels = getLayerImageData(front)!;
    expect([pixels.width, pixels.height, pixels.data[0], pixels.data[3]]).toEqual([20, 15, 255, 255]);
  });
});

describe('zipStore', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('writes entries a zip reader can walk back', () => {
    const files = [{ name: 'model.json', data: new TextEncoder().encode('{}') }, { name: 'a.png', data: new Uint8Array([1, 2, 3]) }];
    const zip = zipStore(files);
    const v = new DataView(zip.buffer);
    let at = 0;
    for (const f of files) {
      expect(v.getUint32(at, true)).toBe(0x04034b50);
      const size = v.getUint32(at + 18, true), nameLen = v.getUint16(at + 26, true);
      expect(new TextDecoder().decode(zip.slice(at + 30, at + 30 + nameLen))).toBe(f.name);
      expect(zip.slice(at + 30 + nameLen, at + 30 + nameLen + size)).toEqual(f.data);
      expect(v.getUint32(at + 14, true)).toBe(crc32(f.data));
      at += 30 + nameLen + size;
    }
    const end = zip.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    expect(v.getUint16(end + 10, true)).toBe(2);
    expect(v.getUint32(end + 16, true)).toBe(at); // central directory starts right after the entries
  });
});

describe('planPsd placement', () => {
  it('places each cropped layer where it is in the file', () => {
    const plan = planPsd(doc([{ name: 'idle', children: [px('arm', { left: 30, top: 40, right: 50, bottom: 90 })] }]), 'x');
    expect(plan.model.sprites[0].at).toEqual([30, 40]);
  });
});

describe('mergePsd', () => {
  const first = () => planPsd(doc([{ name: 'idle', children: [
    px('body', { right: 50, bottom: 50 }), px('tail', { left: 60, top: 60, right: 80, bottom: 90 }), px('hat'),
  ] }]), 'x').model;

  it('swaps in the new art and keeps the rig', () => {
    const m = first();
    const tail = m.sprites.find(s => s.id === 'idle-tail')!;
    Object.assign(tail, { id: 'tail', parent: 'idle-body', drag: 0.5, origin: [10, 0] });
    m.states.at(-1)!.keys = { tail: [{ t: 100, x: 1, y: 0, rot: 0, a: 1 }] };
    // the tail redrawn bigger and 5 px up and left, the hat gone, a new bow
    const newer = planPsd(doc([{ name: 'idle', children: [
      px('body', { right: 50, bottom: 50 }), px('tail', { left: 55, top: 55, right: 85, bottom: 95 }), px('bow'),
    ] }]), 'x');
    const r = mergePsd(m, newer, { 'idle-body': [50, 50] });
    const t = r.model.sprites.find(s => s.id === 'tail')!;
    expect(t.at).toEqual([55, 55]);
    expect(t.origin).toEqual([15, 5]); // the pivot stays on the same canvas point (70, 60)
    expect(t).toMatchObject({ parent: 'idle-body', drag: 0.5 });
    expect(r.model.states.at(-1)!.keys!.tail).toHaveLength(1);
    expect(r.model.sprites.find(s => s.id === 'idle-body')!.origin).toEqual([25, 25]); // a center pivot is pinned where it was
    expect([r.updated, r.added, r.missing]).toEqual([2, ['idle-bow'], ['idle-hat']]);
    expect(r.parts.map(p => p.file)).toEqual(['idle-body.png', 'idle-tail.png', 'idle-bow.png']);
    expect(r.model.sprites.at(-1)!.z).toBeGreaterThan(Math.max(...m.sprites.map(s => s.z)));
    expect(() => loadModel(r.model)).not.toThrow();
    expect(tail.at).toEqual([60, 60]); // the model passed in is left alone
  });

  it('places a part\'s other drawings where their layers are', () => {
    const m = first();
    m.sprites[0].images.push({ src: 'idle-hat.png', dx: 0, dy: 0 });
    m.sprites.splice(2, 1);
    const r = mergePsd(m, planPsd(doc([{ name: 'idle', children: [
      px('body', { left: 10, top: 10, right: 60, bottom: 60 }), px('hat', { left: 30, top: 20, right: 40, bottom: 30 }),
    ] }]), 'x'), {});
    expect(r.model.sprites[0].at).toEqual([10, 10]);
    expect(r.model.sprites[0].images[1]).toEqual({ src: 'idle-hat.png', dx: 20, dy: 10 });
    expect([r.updated, r.missing]).toEqual([2, ['idle-tail']]);
  });

  // three layers named "hair": one in Left, one loose, one in Right; x tells them apart
  const hairs = (x = 0) => doc([{ name: 'idle', children: [
    { name: 'Left', children: [px('hair', { left: 10 + x, right: 20 + x })] }, px('hair', { left: x, right: 10 + x }), { name: 'Right', children: [px('hair', { left: 50 + x, right: 60 + x })] },
  ] }]);
  const xs = (r: { model: { sprites: { id: string; at: [number, number] }[] } }) => r.model.sprites.map(s => [s.id, s.at[0]]);

  it('tells layers that share a name apart by their folders', () => {
    const r = mergePsd(planPsd(hairs(), 'x').model, planPsd(hairs(2), 'x'), {});
    expect(xs(r)).toEqual([['idle-left-hair', 12], ['idle-hair', 2], ['idle-right-hair', 52]]);
    expect([r.added, r.missing]).toEqual([[], []]);
  });

  it('still matches a model made before 2.0, whose names had no folders', () => {
    const old = planPsd(hairs(), 'x');
    old.model.sprites.forEach((s, i) => { s.id = old.parts[i].legacy.replace('.png', ''); s.images[0].src = old.parts[i].legacy; });
    expect(old.model.sprites.map(s => s.id)).toEqual(['idle-hair', 'idle-hair-2', 'idle-hair-3']); // numbered in file order
    const r = mergePsd(old.model, planPsd(hairs(2), 'x'), {});
    expect(xs(r)).toEqual([['idle-hair', 12], ['idle-hair-2', 2], ['idle-hair-3', 52]]); // the loose one isn't taken for Left's
    expect(r.parts.map(p => p.file)).toEqual(['idle-hair.png', 'idle-hair-2.png', 'idle-hair-3.png']); // written over the old files
    expect([r.added, r.missing]).toEqual([[], []]);
  });

  it('counts layers drawn into the one they clip to: each layer still lands on its own part', () => {
    const file = (clipped: boolean) => doc([px('skin'), px('shadow', { clipping: clipped, left: 5, right: 15 }), px('hair'), px('shadow', { left: 30, right: 40 })]);
    // made before 2.0, when the clipped shadow was a part of its own
    const old = planPsd(file(false), 'x');
    old.model.sprites.forEach((s, i) => { s.id = old.parts[i].legacy.replace('.png', ''); s.images[0].src = old.parts[i].legacy; });
    const r = mergePsd(old.model, planPsd(file(true), 'x'), {});
    expect(r.parts.map(p => p.file)).toEqual(['idle-skin.png', 'idle-hair.png', 'idle-shadow-2.png']);
    expect(r.missing).toEqual(['idle-shadow']);
    // a model made now, updated from the same file: not refused
    const now = () => doc([px('shadow'), px('skin'), px('shadow', { clipping: true })]);
    expect(() => mergePsd(planPsd(now(), 'x').model, planPsd(now(), 'x'), {})).not.toThrow();
    const layers1 = () => doc([px('a'), px('Layer 1', { clipping: true }), px('b'), px('Layer 1', { clipping: true }), px('Layer 1')]);
    expect(mergePsd(planPsd(layers1(), 'x').model, planPsd(layers1(), 'x'), {}).parts.map(p => p.file)).toEqual(['idle-a.png', 'idle-b.png', 'idle-layer-1-3.png']);
  });

  it('refuses, changing nothing, when layers that share a name grew or shrank in number', () => {
    const two = (...at: number[]) => doc([{ name: 'idle', children: at.map(x => px('hair', { left: x, right: x + 10 })) }]);
    const m = planPsd(two(0, 50), 'x').model;
    expect(() => mergePsd(m, planPsd(two(80, 0, 50), 'x'), {})).toThrow(/share a name.*"hair".*nothing was changed/);
    expect(() => mergePsd(m, planPsd(two(50), 'x'), {})).toThrow(/"hair"/);
    expect(xs(mergePsd(m, planPsd(two(1, 51), 'x'), {}))).toEqual([['idle-hair', 1], ['idle-hair-2', 51]]); // as many: by their order
  });
});

describe('zipEntry', () => {
  it('reads a file back from a zip, stored or deflated, in a folder or not', async () => {
    const json = new TextEncoder().encode('{"a":1}');
    expect(await zipEntry(zipStore([{ name: 'a.png', data: new Uint8Array([1]) }, { name: 'model.json', data: json }]), 'model.json')).toEqual(json);
    expect(await zipEntry(zipStore([{ name: 'a.png', data: new Uint8Array([1]) }]), 'model.json')).toBeNull();
    expect(await zipEntry(new Uint8Array(100), 'model.json')).toBeNull();
    // a deflated entry, as Windows' "Send to compressed folder" writes it: the stored zip, its entry swapped for the deflated bytes
    const packed = new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const name = new TextEncoder().encode('my model/model.json');
    const stored = zipStore([{ name: 'my model/model.json', data: packed }]), v = new DataView(stored.buffer);
    v.setUint16(8, 8, true); v.setUint16(30 + name.length + packed.length + 10, 8, true); // method 8 in the local and central headers
    expect(await zipEntry(stored, 'model.json')).toEqual(json);
  });
});
