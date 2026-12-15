// The template PSD for artists: a plain stand-in character in the layers the PSD import understands, named and
// stacked so that, imported as it is, the head already turns in 3D and the eyes and mouth already work. Artists
// draw over each layer (or replace it) and keep the names. Pure (raw pixels, no canvas), unit-tested.
import type { Layer, Psd } from 'ag-psd';

export const TEMPLATE_SIZE = 2000;
type Oval = [cx: number, cy: number, rx: number, ry: number, rgb: number];
const SKIN = 0xf3d2bf, HAIR = 0x6a5a86, DARK = 0x2b2233, WHITE = 0xffffff, PINK = 0xf08f9a, RED = 0xa8384a, SHIRT = 0x7aa6c2;

/** Bottom to top. Hidden layers are the alternate drawings: closed eyes, open mouth. */
export const TEMPLATE_LAYERS: { name: string; ovals: Oval[]; hidden?: boolean; opacity?: number }[] = [
  { name: 'back hair', ovals: [[1000, 840, 440, 580, HAIR]] },
  { name: 'body', ovals: [[1000, 1250, 120, 170, SKIN], [1000, 1690, 520, 320, SHIRT]] },
  { name: 'ears', ovals: [[672, 830, 55, 90, SKIN], [1328, 830, 55, 90, SKIN]] },
  { name: 'head', ovals: [[1000, 800, 330, 380, SKIN]] },
  { name: 'blush', ovals: [[820, 950, 70, 32, PINK], [1180, 950, 70, 32, PINK]], opacity: 0.6 },
  { name: 'eyes open', ovals: [[850, 820, 62, 82, WHITE], [1150, 820, 62, 82, WHITE]] },
  { name: 'pupils', ovals: [[855, 835, 38, 52, DARK], [1145, 835, 38, 52, DARK], [868, 812, 11, 11, WHITE], [1158, 812, 11, 11, WHITE]] },
  { name: 'eyes closed', hidden: true, ovals: [[850, 850, 66, 12, DARK], [1150, 850, 66, 12, DARK]] },
  { name: 'mouth closed', ovals: [[1000, 1020, 48, 9, RED]] },
  { name: 'mouth open', hidden: true, ovals: [[1000, 1030, 52, 40, RED]] },
  { name: 'brows', ovals: [[850, 700, 72, 13, DARK], [1150, 700, 72, 13, DARK]] },
  { name: 'bangs', ovals: [[1000, 480, 380, 190, HAIR]] },
];

/** One layer: its ovals drawn smooth-edged, one over the other, cropped to them and placed on the canvas. */
function layer(name: string, ovals: Oval[]): Layer {
  const N = TEMPLATE_SIZE, clamp = (v: number) => Math.max(0, Math.min(N, v));
  const left = clamp(Math.floor(Math.min(...ovals.map(o => o[0] - o[2])))), right = clamp(Math.ceil(Math.max(...ovals.map(o => o[0] + o[2]))));
  const top = clamp(Math.floor(Math.min(...ovals.map(o => o[1] - o[3])))), bottom = clamp(Math.ceil(Math.max(...ovals.map(o => o[1] + o[3]))));
  const w = right - left, h = bottom - top, data = new Uint8ClampedArray(w * h * 4);
  for (const [cx, cy, rx, ry, rgb] of ovals) {
    const c = [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
    for (let y = Math.max(top, Math.floor(cy - ry)); y < Math.min(bottom, Math.ceil(cy + ry)); y++)
      for (let x = Math.max(left, Math.floor(cx - rx)); x < Math.min(right, Math.ceil(cx + rx)); x++) {
        const d = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry);
        const a = Math.max(0, Math.min(1, (1 - d) * Math.min(rx, ry) + 0.5)); // about one px of soft edge
        if (!a) continue;
        const i = ((y - top) * w + (x - left)) * 4, da = data[i + 3] / 255, oa = a + da * (1 - a);
        for (let k = 0; k < 3; k++) data[i + k] = (c[k] * a + data[i + k] * da * (1 - a)) / oa;
        data[i + 3] = oa * 255;
      }
  }
  return { name, left, top, right, bottom, imageData: { width: w, height: h, data } as unknown as ImageData };
}

/** The template as a PSD for ag-psd's writePsd: one "idle" group (add "reload" and "aim" groups for those poses). */
export function templatePsd(): Psd {
  const children = TEMPLATE_LAYERS.map(l => ({ ...layer(l.name, l.ovals), hidden: !!l.hidden, opacity: l.opacity ?? 1 }));
  // the flattened picture that file previews show (else black): the visible layers on white paper
  const N = TEMPLATE_SIZE, flat = new Uint8ClampedArray(N * N * 4).fill(255);
  for (const l of children) if (!l.hidden) {
    const { width: w, height: h, data } = l.imageData!;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, a = (data[i + 3] / 255) * l.opacity, o = ((y + l.top!) * N + x + l.left!) * 4;
      for (let k = 0; a && k < 3; k++) flat[o + k] = data[i + k] * a + flat[o + k] * (1 - a);
    }
  }
  return { width: N, height: N, imageData: { width: N, height: N, data: flat } as unknown as ImageData, children: [{ name: 'idle', opened: true, children }] };
}
