import type { RepoRef } from '../../core/types.ts';

export type PostcardShape = 'landscape' | 'square';

/** Pixels. The picture sits inside a paper border that is deeper at the bottom, where the caption goes. */
export const POSTCARD = {
  landscape: { width: 1800, height: 1200 },
  square: { width: 1400, height: 1400 },
  border: 44,
  caption: 96,
} as const;

export const pictureSize = (shape: PostcardShape): { width: number; height: number } => ({
  width: POSTCARD[shape].width - 2 * POSTCARD.border,
  height: POSTCARD[shape].height - POSTCARD.border - POSTCARD.caption,
});

interface Caption { ref: RepoRef; text: string }

/** `picture` must already have the size given by `pictureSize`. Names are drawn as text, so nothing in them can be markup. */
export async function makePostcard(picture: HTMLCanvasElement, shape: PostcardShape, { ref, text }: Caption): Promise<Blob> {
  await Promise.all([document.fonts.load('800 72px Overpass'), document.fonts.load('600 32px Overpass')]);
  const { width, height } = POSTCARD[shape];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No 2D canvas');
  const style = getComputedStyle(document.documentElement);
  const color = (name: string): string => style.getPropertyValue(name).trim();

  context.fillStyle = color('--paper');
  context.fillRect(0, 0, width, height);
  context.drawImage(picture, POSTCARD.border, POSTCARD.border);

  drawSign(context, ref, width - 4 * POSTCARD.border, height - POSTCARD.caption, color);

  context.font = '600 32px Overpass, sans-serif';
  context.textBaseline = 'middle';
  context.fillStyle = color('--ink');
  const line = height - POSTCARD.caption / 2 + 4;
  context.fillText(text, POSTCARD.border, line);
  context.textAlign = 'right';
  context.fillText('RepoCity', width - POSTCARD.border, line);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => { if (blob) resolve(blob); else reject(new Error('The picture could not be encoded')); }, 'image/png');
  });
}

/** A street sign in the lower left of the picture. Long names get smaller instead of running out of it. */
function drawSign(context: CanvasRenderingContext2D, { owner, name }: RepoRef, maxWidth: number, pictureBottom: number, color: (name: string) => string): void {
  const ownerFont = (size: number): string => `600 ${Math.round(size * 0.55)}px Overpass, sans-serif`;
  const nameFont = (size: number): string => `800 ${size}px Overpass, sans-serif`;
  const measure = (size: number): { owner: number; name: number } => {
    context.font = ownerFont(size);
    const ownerWidth = context.measureText(`${owner}/`).width;
    context.font = nameFont(size);
    return { owner: ownerWidth, name: context.measureText(name).width };
  };
  let size = 76;
  let widths = measure(size);
  while (size > 20 && widths.owner + widths.name > maxWidth) {
    size -= 4;
    widths = measure(size);
  }

  const padding = size * 0.45;
  const width = widths.owner + widths.name + 2 * padding;
  const height = size * 1.55;
  const x = POSTCARD.border * 2;
  const y = pictureBottom - POSTCARD.border - height;
  context.fillStyle = color('--sign');
  context.beginPath();
  context.roundRect(x, y, width, height, 10);
  context.fill();
  context.strokeStyle = color('--on-sign');
  context.lineWidth = 4;
  context.beginPath();
  context.roundRect(x + 7, y + 7, width - 14, height - 14, 6);
  context.stroke();

  const baseline = y + height / 2 + size * 0.34;
  context.fillStyle = color('--on-sign');
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  context.font = ownerFont(size);
  context.fillText(`${owner}/`, x + padding, baseline);
  context.font = nameFont(size);
  context.fillText(name, x + padding + widths.owner, baseline);
}

/** Letters, digits, dots and dashes only, and never a leading dot. */
export function postcardFileName({ owner, name }: RepoRef, shape: PostcardShape): string {
  const safe = `${owner}-${name}`.replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '').slice(0, 80) || 'city';
  return `repocity-${safe}-${shape}.png`;
}

export function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // Some browsers only start reading after the click has been handled.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
