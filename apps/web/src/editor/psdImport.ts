// Reads a .psd in the panel: into a .puppet (zip) the host imports like any shared model, or as new art for the
// model being edited. Loaded on demand, so the PSD reader only downloads into the panel when it's used.
import { getLayerImageData, readPsd } from 'ag-psd';
import type { Model } from '../model/format';
import { mergePsd, planPsd, zipStore, type PsdMerge, type PsdPart } from '../model/psd';

type Progress = (done: number, total: number) => void;

async function plan(file: File) {
  // useRawData: layers stay compressed until drawn, one at a time, after planPsd checked their size
  const psd = readPsd(await file.arrayBuffer(), { useRawData: true, skipCompositeImageData: true, skipThumbnail: true, skipLinkedFilesData: true });
  return planPsd(psd, file.name.replace(/\.psd$/i, ''));
}

/** Each layer as a PNG of its own size (the model places it where it was in the file). */
async function draw(parts: PsdPart[], warnings: string[], onProgress?: Progress) {
  const canvas = document.createElement('canvas'), scratch = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!, sctx = scratch.getContext('2d')!;
  const files: { name: string; data: Uint8Array }[] = [];
  for (const part of parts) {
    onProgress?.(files.length, parts.length);
    const pixels = getLayerImageData(part.layer);
    if (!pixels) warnings.push(`"${part.layer.name}" has no pixels saved in the file: it will be blank`);
    canvas.width = scratch.width = pixels?.width ?? 1;
    canvas.height = scratch.height = pixels?.height ?? 1;
    if (pixels) {
      sctx.putImageData(new ImageData(new Uint8ClampedArray(pixels.data.buffer as ArrayBuffer, pixels.data.byteOffset, pixels.data.byteLength), pixels.width, pixels.height), 0, 0);
      ctx.globalAlpha = part.opacity; // opacity of the layer and its groups, baked in
      ctx.drawImage(scratch, 0, 0);
    }
    const png = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/png'));
    if (!png) throw new Error(`Could not save "${part.layer.name}" as PNG`);
    files.push({ name: part.file, data: new Uint8Array(await png.arrayBuffer()) });
  }
  return files;
}

export async function psdToPuppet(file: File, onProgress?: Progress): Promise<{ blob: Blob; warnings: string[] }> {
  const p = await plan(file);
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
