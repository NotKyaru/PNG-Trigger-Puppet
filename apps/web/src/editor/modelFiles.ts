// Making models from files: import a .puppet / .psd / PNGTuber Plus .save, or build one from loose images.
// Used by the Model menu (simple screen) and the Model panel (Advanced).
import { app, IMAGE_TYPES, switchTo, toast } from './store.svelte';
import * as api from './api';

export function importFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.puppet,.zip,.psd,.save';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      let upload: Blob = file;
      const fresh = /\.psd$/i.test(file.name); // a PSD's parts are new: set them up in the Guide
      if (/\.psd$/i.test(file.name)) {
        toast('Reading the PSD…');
        const { psdToPuppet } = await import('./psdImport'); // the PSD reader loads only when needed
        await new Promise(requestAnimationFrame); // show the message before reading blocks the page
        const { blob, warnings } = await psdToPuppet(file, (done, total) => toast(`Converting the PSD: layer ${done + 1} of ${total}…`));
        if (warnings.length && !confirm(`About this PSD:\n\n• ${warnings.join('\n• ')}\n\nImport it anyway?`)) return;
        upload = blob;
      } else if (/\.save$/i.test(file.name)) {
        const { pngtuberToPuppet } = await import('./pngtuberImport');
        const { blob, warnings } = await pngtuberToPuppet(file);
        if (warnings.length && !confirm(`About this PNGTuber Plus model:\n\n• ${warnings.join('\n• ')}\n\nImport it anyway?`)) return;
        upload = blob;
      }
      const { id } = await api.importModel(upload);
      if (await switchTo({ model: id })) {
        toast(`Imported "${app.model?.name ?? id}"`);
        if (fresh) app.view = 'guide';
      }
    } catch (e) {
      toast('Import failed: ' + (e as Error).message);
    }
  };
  input.click();
}

/** A new model from loose images: each one a part, in file-name order (first = back). */
export function fromImages() {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = IMAGE_TYPES;
  input.onchange = async () => {
    const files = [...(input.files ?? [])];
    if (!files.length) return;
    const name = prompt('Name for the new model:', 'New model');
    if (name === null) return;
    try {
      const { pngsToPuppet } = await import('./pngsImport');
      const { blob, guesses, warnings, model } = await pngsToPuppet(files, name);
      const lines = [`${model.sprites.length} parts, stacked in file-name order (the first is at the back).`, ...warnings, ...guesses];
      if (!confirm(`Make "${model.name}"?\n\n• ${lines.join('\n• ')}\n\nThe Guide helps you set up each part next.`)) return;
      const { id } = await api.importModel(blob);
      if (await switchTo({ model: id })) {
        toast(`Made "${model.name}". Let's set it up.`);
        app.view = 'guide';
      }
    } catch (e) {
      toast('Could not make the model: ' + (e as Error).message);
    }
  };
  input.click();
}

/** Saves the artist template PSD (a stand-in character in the layers the import understands) to Downloads. */
export async function getTemplate() {
  const [{ writePsd }, { templatePsd }] = await Promise.all([import('ag-psd'), import('../model/template')]);
  const url = URL.createObjectURL(new Blob([writePsd(templatePsd(), { generateThumbnail: false })], { type: 'image/vnd.adobe.photoshop' }));
  Object.assign(document.createElement('a'), { href: url, download: 'PNG-Trigger Puppet template.psd' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
