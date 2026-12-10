import { describe, expect, it } from 'vitest';
import { getLayerImageData, initializeCanvas, readPsd, writePsd, type Layer, type Psd } from 'ag-psd';
import { crc32, mergePsd, planPsd, zipStore } from './psd';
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
    expect(plan.warnings.join()).toMatch(/"reload", "aim"/);
    expect(() => loadModel(plan.model)).not.toThrow();
  });

  it('falls back to the first pose when there is no idle group', () => {
    const plan = planPsd(doc([{ name: 'base', children: [px('x')] }, { name: 'aim', children: [px('x')] }]), 'x');
    expect(plan.model.states.at(-1)).toMatchObject({ id: 'idle', pose: 'base' });
    expect(() => loadModel(plan.model)).not.toThrow();
  });

  it('treats a single unnamed group as the idle pose (the usual "character in Folder 1" file)', () => {
    const plan = planPsd(doc([{ name: 'Folder 1', children: [px('Layer 5')] }, px('Layer 1'), px('Background')]), 'Meddy');
    expect(plan.model.poses).toEqual(['idle']);
    expect(plan.parts.map(p => p.file)).toEqual(['idle-layer-5.png']);
    expect(plan.warnings.join('\n')).toMatch(/outside a pose group.*"Layer 1", "Background"/);
    expect(planPsd(doc([{ name: 'Aim', children: [px('x')] }]), 'x').model.poses).toEqual(['aim']);
  });

  it('flattens sub-groups, multiplies opacity, skips empty layers, keeps hidden ones hidden', () => { // (named ones: the template test)
    const plan = planPsd(doc([{ name: 'idle', opacity: 0.5, children: [
      { name: 'head', opacity: 0.5, children: [px('eye'), px('wink', { hidden: true })] },
      { name: 'mouths', hidden: true, children: [px('open')] }, // a hidden group hides what's in it
      px('empty', { right: 0 }),
    ] }]), 'x');
    expect(plan.parts.map(p => [p.file, p.opacity])).toEqual([['idle-eye.png', 0.25], ['idle-wink.png', 0.25], ['idle-open.png', 0.5]]);
    expect(plan.model.sprites.map(s => [s.id, s.show])).toEqual([['idle-eye', ['idle']], ['idle-wink', []], ['idle-open', []]]);
    expect(plan.warnings).toContain('2 hidden layers come in hidden: the Guide asks what each is (closed eyes, an open mouth…)');
    expect(() => loadModel(plan.model)).not.toThrow();
  });

  it('warns about what it cannot draw', () => {
    const plan = planPsd(doc([px('loose'), { name: 'idle', children: [
      px('mul', { blendMode: 'multiply' }),
      px('fx', { effects: { dropShadow: [{ enabled: true }] } as Layer['effects'] }),
      px('fx off', { effects: { disabled: true, dropShadow: [{ enabled: true }] } as Layer['effects'] }),
      px('clip', { clipping: true }),
      px('masked', { mask: { left: 0, top: 0, right: 1, bottom: 1 } }),
      px('curves', { adjustment: { type: 'curves' } as Layer['adjustment'] }),
    ] }]), 'x');
    const all = plan.warnings.join('\n');
    expect(all).toMatch(/outside a pose group.*"loose"/);
    expect(all).toMatch(/"idle\/mul" uses blend mode "multiply"/);
    expect(all).toMatch(/"idle\/fx" has layer effects/);
    expect(all).not.toMatch(/"idle\/fx off"/);
    expect(all).toMatch(/"idle\/clip" is a clipping mask/);
    expect(all).toMatch(/"idle\/masked" has a layer mask/);
    expect(all).toMatch(/"idle\/curves" is an adjustment layer: skipped/);
    expect(plan.parts.map(p => p.file)).not.toContain('idle-curves.png');
  });

  it('keeps names unique and file-safe', () => {
    const plan = planPsd(doc([{ name: 'Idle', children: [px('Body!'), px('body'), px('日本')] }, { name: 'idle', children: [px('x')] }]), 'x');
    expect(plan.parts.map(p => p.file)).toEqual(['idle-body.png', 'idle-body-2.png', 'idle-layer.png', 'idle-2-x.png']);
    expect(() => loadModel(plan.model)).not.toThrow();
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
});
