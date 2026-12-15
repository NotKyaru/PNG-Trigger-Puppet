// Reads loose images in the panel into a .puppet (zip) the host imports like any shared model.
import { loadModel } from '../model/format';
import { planPngs } from '../model/pngs';
import { zipStore } from '../model/psd';

export async function pngsToPuppet(images: File[], name: string) {
  const sizes = [];
  for (const f of images) { // one at a time: a hundred big images decoded at once can run out of memory
    try {
      const bmp = await createImageBitmap(f);
      sizes.push({ name: f.name, w: bmp.width, h: bmp.height });
      bmp.close();
    } catch {
      throw new Error(`${f.name} is not an image this app can read`);
    }
  }
  const plan = planPngs(sizes, name);
  loadModel(JSON.parse(JSON.stringify(plan.model)));
  const files = [{ name: 'model.json', data: new TextEncoder().encode(JSON.stringify(plan.model, null, 2)) }];
  for (let i = 0; i < images.length; i++) files.push({ name: plan.files[i], data: new Uint8Array(await images[i].arrayBuffer()) });
  return { ...plan, blob: new Blob([zipStore(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }) };
}
