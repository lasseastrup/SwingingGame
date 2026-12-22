/**
 * The interface's typeface, carried inside the code: no request, no flash of another font, and it
 * works offline. Made by tools/fonts/build.mjs from the lettering's own strokes.
 */
import black from './handover-900.woff2?inline';
import bold from './handover-700.woff2?inline';

export const FONT_CSS =
  `@font-face{font-family:Handover;font-style:normal;font-weight:400 700;font-display:block;src:url(${bold}) format('woff2')}` +
  `@font-face{font-family:Handover;font-style:normal;font-weight:800 900;font-display:block;src:url(${black}) format('woff2')}`;
