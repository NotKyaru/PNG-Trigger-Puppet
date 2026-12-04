// Reads a PNGTuber Plus .save in the panel into a .puppet (zip) the host imports like any shared model.
// Sprite sheets are cut into one PNG per frame here (our parts switch between drawings instead).
import { loadModel } from '../model/format';
import { planPngtuber } from '../model/pngtuber';
import { zipStore } from '../model/psd';

export async function pngtuberToPuppet(file: File): Promise<{ blob: Blob; warnings: string[] }> {
  let doc: unknown;
  try { doc = JSON.parse(await file.text()); } catch { throw new Error('Not a PNGTuber Plus model: the file is not JSON'); }
  const { model, parts, warnings } = planPngtuber(doc, file.name.replace(/\.save$/i, ''));
  loadModel(JSON.parse(JSON.stringify(model))); // refuse anything we couldn't load back (a parent loop in the file...)
  const files: { name: string; data: Uint8Array }[] = [{ name: 'model.json', data: new TextEncoder().encode(JSON.stringify(model, null, 2)) }];
  for (const p of parts) {
    if (p.frames === 1) { files.push({ name: p.files[0], data: p.png }); continue; }
    const sheet = await createImageBitmap(new Blob([p.png as Uint8Array<ArrayBuffer>], { type: 'image/png' }));
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
    const w = Math.floor(sheet.width / p.frames);
    canvas.width = w;
    canvas.height = sheet.height;
    for (let k = 0; k < p.frames; k++) {
      ctx.clearRect(0, 0, w, sheet.height);
      ctx.drawImage(sheet, k * w, 0, w, sheet.height, 0, 0, w, sheet.height);
      const png = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/png'));
      if (!png) throw new Error(`Could not cut frame ${k + 1} of "${p.id}"`);
      files.push({ name: p.files[k], data: new Uint8Array(await png.arrayBuffer()) });
    }
    sheet.close();
  }
  return { blob: new Blob([zipStore(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), warnings };
}
