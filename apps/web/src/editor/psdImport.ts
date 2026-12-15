// Reads a .psd in the panel: into a .puppet (zip) the host imports like any shared model, or as new art for the
// model being edited. Loaded on demand, so the PSD reader only downloads into the panel when it's used.
import { getLayerImageData, getLayerMaskImageData, readPsd, type Layer, type Psd } from 'ag-psd';
import { loadModel, type Model } from '../model/format';
import { mergePsd, planPsd, zipStore, type PsdMerge, type PsdPart } from '../model/psd';

type Progress = (done: number, total: number) => void;

const NOT_PSD = "This file couldn't be read as a Photoshop file. Save it again as a .psd (RGB, 8 bits per channel) and try again.";

/** ag-psd's pixels as the browser's ImageData. */
const imageData = (px: { width: number; height: number; data: ArrayLike<number> & { buffer: ArrayBufferLike; byteOffset: number; byteLength: number } }) =>
  new ImageData(new Uint8ClampedArray(px.data.buffer as ArrayBuffer, px.data.byteOffset, px.data.byteLength), px.width, px.height);

async function plan(file: File) {
  let psd: Psd;
  try {
    // useRawData: layers stay compressed until drawn, one at a time, after planPsd checked their size
    psd = readPsd(await file.arrayBuffer(), { useRawData: true, skipCompositeImageData: true, skipThumbnail: true, skipLinkedFilesData: true });
  } catch {
    throw new Error(NOT_PSD); // a renamed .kra, .clip or .png, Lab or CMYK colours, a cut-off file...
  }
  const opaque = (layer: Layer) => {
    const px = getLayerImageData(layer);
    if (!px) return false;
    for (let i = 3; i < px.data.length; i += 4) if (px.data[i] < 255) return false;
    return true;
  };
  return planPsd(psd, file.name.replace(/\.psd$/i, ''), opaque);
}

/** A layer's pixels on a canvas of its size, its layer mask applied; null when the file has none. */
function pixels(layer: Layer) {
  const px = getLayerImageData(layer);
  if (!px) return null;
  const canvas = Object.assign(document.createElement('canvas'), { width: px.width, height: px.height }), ctx = canvas.getContext('2d')!;
  ctx.putImageData(imageData(px), 0, 0);
  const mask = layer.mask;
  if (mask && !mask.disabled) {
    // the mask's grey is how much of the layer shows; outside the mask's own box, its default colour
    const m = Object.assign(document.createElement('canvas'), { width: px.width, height: px.height }), mctx = m.getContext('2d')!;
    mctx.fillStyle = `rgba(0, 0, 0, ${(mask.defaultColor ?? 0) / 255})`;
    mctx.fillRect(0, 0, m.width, m.height);
    const grey = getLayerMaskImageData(layer);
    if (grey) {
      for (let i = 0; i < grey.data.length; i += 4) grey.data[i + 3] = grey.data[i];
      mctx.putImageData(imageData(grey), (mask.left ?? 0) - (layer.left ?? 0), (mask.top ?? 0) - (layer.top ?? 0));
    }
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(m, 0, 0);
  }
  return canvas;
}

/** Each layer as a PNG of its own size (the model places it where it was in the file). */
async function draw(parts: PsdPart[], warnings: string[], onProgress?: Progress) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
  const files: { name: string; data: Uint8Array }[] = [], blank: string[] = [];
  for (const part of parts) {
    onProgress?.(files.length, parts.length);
    const art = pixels(part.layer);
    if (!art) blank.push(`"${part.layer.name}"`);
    canvas.width = art?.width ?? 1; // also resets the drawing settings below
    canvas.height = art?.height ?? 1;
    if (art) {
      ctx.globalAlpha = part.opacity; // opacity of the layer and its groups, baked in
      ctx.drawImage(art, 0, 0);
      // layers clipped to it show only over its pixels, as in the PSD
      ctx.globalCompositeOperation = 'source-atop';
      for (const layer of part.clipped) {
        const c = pixels(layer);
        ctx.globalAlpha = layer.opacity ?? 1;
        if (c) ctx.drawImage(c, (layer.left ?? 0) - (part.layer.left ?? 0), (layer.top ?? 0) - (part.layer.top ?? 0));
      }
    }
    const png = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/png'));
    if (!png) throw new Error(`Could not save "${part.layer.name}" as PNG`);
    files.push({ name: part.file, data: new Uint8Array(await png.arrayBuffer()) });
  }
  if (blank.length) warnings.push(`No pixels saved in the file, so blank (${blank.length} layer${blank.length === 1 ? '' : 's'}): ${blank.slice(0, 3).join(', ')}${blank.length > 3 ? ` and ${blank.length - 3} more` : ''}`);
  return files;
}

export async function psdToPuppet(file: File, onProgress?: Progress): Promise<{ blob: Blob; warnings: string[] }> {
  const p = await plan(file);
  // refuse a model the app couldn't open, before drawing anything
  try { loadModel(JSON.parse(JSON.stringify(p.model))); } catch (e) { throw new Error(`This PSD can't be made into a model: ${(e as Error).message.split('\n')[0]}`); }
  const files = await draw(p.parts, p.warnings, onProgress);
  files.unshift({ name: 'model.json', data: new TextEncoder().encode(JSON.stringify(p.model, null, 2)) });
  return { blob: new Blob([zipStore(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), warnings: p.warnings };
}

/** What a newer PSD changes in the model, and a function that draws the layers it needs (after confirming). */
export async function psdUpdate(file: File, model: Model, sizes: Record<string, [number, number]>) {
  const p = await plan(file);
  const merge: PsdMerge = mergePsd(model, p, sizes);
  return { merge, warnings: p.warnings, draw: (onProgress?: Progress) => draw(merge.parts, p.warnings, onProgress) };
}
