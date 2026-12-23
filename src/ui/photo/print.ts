/**
 * A finished photograph as a thing: a print in the hand that brings it, and what can be done with it.
 * Photo mode has just taken it; the album has kept it.
 */
import { gloveSvg } from '../art/glove';
import { CAMERA } from '../copy/photo';
import { button, h } from '../dom';
import { icon } from '../icons';
import { handwriting } from '../lettering/hand';
import { play } from '../motion';

export interface Print {
  /** Where the picture can be fetched from for as long as it is on the screen. */
  url: string;
  blob: Blob;
}

const fileName = (blob: Blob): string => `${CAMERA.file}.${blob.type === 'image/png' ? 'png' : 'jpg'}`;

function fileOf(p: Print): File | null {
  return typeof File === 'function' ? new File([p.blob], fileName(p.blob), { type: p.blob.type || 'image/jpeg' }) : null;
}

/** Whether this device knows how to hand a picture to somebody. */
export function canShare(p: Print): boolean {
  const file = fileOf(p);
  return file !== null && typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] }) === true;
}

/** False when it did not work; changing one's mind is not an error. */
export async function sharePrint(p: Print): Promise<boolean> {
  const file = fileOf(p);
  if (!file) return false;
  try {
    await navigator.share({ files: [file] });
  } catch (e) {
    return (e as Error)?.name === 'AbortError';
  }
  return true;
}

/** To the device; the button that asked for it says so. */
export function savePrint(p: Print, el: HTMLElement, calm: boolean): void {
  h('a', { href: p.url, download: fileName(p.blob) }).click();
  el.replaceChildren(icon('check'), h('span', { class: 'ps-btn__label' }, CAMERA.saved));
  if (!calm) play(el, [{ transform: 'scale(1.18) rotate(-4deg)' }, { transform: 'none' }], 320, 'cubic-bezier(.3,1.7,.5,1)');
}

/**
 * Whether the page may hand a file to the device. Shown inside somebody else's page it may not, and
 * nobody says so: the browser drops the download, and the button would claim that the picture was kept.
 * (The album has it either way.)
 */
const canSave = (): boolean => window.self === window.top;

/** What can be done with it, `prefix` being whose buttons they are; showing it comes first where that can be done. */
export function printButtons(p: Print, prefix: string): HTMLElement[] {
  const can = canShare(p);
  return [
    ...(can ? [button(`${prefix}-share`, CAMERA.share, { variant: 'coral big' })] : []),
    ...(canSave() ? [button(`${prefix}-save`, CAMERA.save, { variant: can ? 'white' : 'coral big' })] : []),
  ];
}

/** The print with its white border, a line written under it, and the arm that holds it. */
export function printSheet(line: string): { sheet: HTMLElement; img: HTMLImageElement; film: HTMLElement } {
  const img = h('img', { alt: 'The picture you took', draggable: 'false' });
  const film = h('div', { class: 'ph__film' }, img);
  const hand = h('div', { class: 'ph__hand' });
  hand.innerHTML = `<div><i></i>${gloveSvg('grab', { ink: 4.6 })}</div>`;
  const words = h('p', { role: 'img', 'aria-label': line });
  words.innerHTML = handwriting(line, { pen: 11.5 }).svg;
  return { img, film, sheet: h('div', { class: 'ph__print' }, film, words, hand) };
}
