// A new model from loose images (a folder of PNGs, no PSD): each one a part, stacked in file-name order
// (first = back). Images all the same size are taken as full-canvas layers, placed as they are; otherwise
// they're centred on a canvas as big as the largest. Mouths and eyes are guessed from the file names
// (mouth_open, mouth_closed, blink, eyes_closed...) so they follow the microphone and blink at once.
// Pure and unit-tested; editor/pngsImport.ts reads the files and packs the .puppet.
import { MODEL_FORMAT, MODEL_VERSION, newSprite, type Model, type Sprite } from './format';
import { MAX_LAYERS, MAX_SIDE, slug, unique } from './psd';

export interface LooseImage {
  name: string;
  w: number;
  h: number;
}

export interface PngsPlan {
  model: Model;
  /** File name in the model folder for each input image, in the same order. */
  files: string[];
  /** What it guessed from the names, shown before creating the model. */
  guesses: string[];
  warnings: string[];
}

const words = (name: string) => name.toLowerCase().replace(/\.[^.]+$/, '').replace(/[^a-z0-9]+/g, ' ');
/** talk / eyes guessed from a file name. Closed is checked before open: "eyes_closed_open" is still closed. */
export function guessVisibility(name: string): Pick<Sprite, 'talk' | 'eyes'> {
  const w = ` ${words(name)} `;
  if (/\bmouth ?(closed?|shut|quiet)\b|\b(closed?|shut) ?mouth\b|\b(quiet|silent|idle ?mouth)\b/.test(w)) return { talk: 'quiet' };
  if (/\bmouth ?open\b|\bopen ?mouth\b|\b(talk|talking|speak|speaking)\b/.test(w)) return { talk: 'talking' };
  if (/\bblink(ing)?\b|\beyes? ?(closed?|shut)\b|\b(closed?|shut) ?eyes?\b/.test(w)) return { eyes: 'closed' };
  if (/\beyes? ?open\b|\bopen ?eyes?\b/.test(w)) return { eyes: 'open' };
  return {};
}

export function planPngs(images: LooseImage[], name: string): PngsPlan {
  if (!images.length) throw new Error('Pick one or more images');
  if (images.length > MAX_LAYERS) throw new Error(`That is ${images.length} images; at most ${MAX_LAYERS} are supported`);
  const big = images.find(i => i.w > MAX_SIDE || i.h > MAX_SIDE || i.w < 1 || i.h < 1);
  if (big) throw new Error(`${big.name} is ${big.w}×${big.h}: images can be 1 to ${MAX_SIDE} px on a side`);
  const order = images.map((img, i) => ({ img, i })).sort((a, b) => a.img.name.localeCompare(b.img.name, undefined, { numeric: true, sensitivity: 'base' }));
  const W = Math.max(...images.map(i => i.w)), H = Math.max(...images.map(i => i.h));
  const sameSize = images.every(i => i.w === W && i.h === H);
  const warnings = sameSize || images.length === 1 ? [] : ['The images are different sizes: they are centred on the canvas, drag them into place in RIG'];

  const ids = new Set<string>(), files = new Array<string>(images.length), guesses: string[] = [], sprites: Sprite[] = [];
  order.forEach(({ img, i }, z) => {
    const id = unique(slug(img.name.replace(/\.[^.]+$/, '')) || 'part', ids);
    const ext = /\.(png|jpe?g|webp|gif)$/i.exec(img.name)?.[0].toLowerCase() ?? '.png';
    files[i] = id + ext;
    const sp = newSprite(id, files[i], ['idle']);
    sp.z = z;
    sp.at = [Math.round((W - img.w) / 2), Math.round((H - img.h) / 2)];
    const v = guessVisibility(img.name);
    if (v.talk) { sp.talk = v.talk; guesses.push(`${img.name}: shows only while ${v.talk === 'talking' ? 'talking' : 'quiet'}`); }
    if (v.eyes) { sp.eyes = v.eyes; guesses.push(`${img.name}: shows only while the eyes are ${v.eyes === 'open' ? 'open' : 'blinking shut'}`); }
    sprites.push(sp);
  });
  // closed eyes without a matching open pair: plain "eyes" parts are the open ones
  if (sprites.some(s => s.eyes === 'closed') && !sprites.some(s => s.eyes === 'open'))
    for (const s of sprites) if (!s.eyes && !s.talk && /\beyes?\b/.test(` ${words(s.id)} `)) { s.eyes = 'open'; guesses.push(`${s.id}: shows only while the eyes are open`); }
  const talks = sprites.some(s => s.talk);
  if (talks) guesses.push('The model hops 30 px when you start talking (Live panel: Hop on talking)');

  const model: Model = {
    format: MODEL_FORMAT,
    version: MODEL_VERSION,
    name: name.trim() || 'New model',
    mirror: false,
    canvas: { w: W, h: H },
    poses: ['idle'],
    sprites,
    states: [{ id: 'idle', pose: 'idle', mode: 'hold', durationMs: 0, lingerMs: 0, recoil: false, bob: false, lean: 0.35 }],
    motion: { aimReturn: 4, smooth: 0.12, talkBounce: talks ? 30 : 0, lean: { x: 40, y: 25, rot: 3 }, lively: 1, softBlink: false },
  };
  return { model, files, guesses, warnings };
}
