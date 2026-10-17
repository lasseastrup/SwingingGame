/**
 * The game's emblem, drawn in SVG: a tiny planet wearing a city, with the hero swinging over it on a
 * line. The app icons are rendered from it (tools/icons/render.mjs) and the UI reuses the planet.
 *
 * Self-contained, with no imports, so the icon tool can load this file straight into Node.
 */

const C = { x: 256, y: 364 };
const R = 142;

interface Building {
  /** Where it stands on the planet, degrees clockwise from +x (−90 is the top). */
  at: number;
  w: number;
  h: number;
  fill: string;
  shade: string;
  spire?: number;
}

// Low old-town houses on the left leave the sky clear for the swing; downtown rises on the right.
const BUILDINGS: Building[] = [
  { at: -158, w: 28, h: 24, fill: '#f3dfbd', shade: '#d9bf98' },
  { at: -145, w: 30, h: 32, fill: '#ff8a72', shade: '#e2644d' },
  { at: -132, w: 28, h: 28, fill: '#43cdbd', shade: '#27a596' },
  { at: -118, w: 32, h: 52, fill: '#f3dfbd', shade: '#d9bf98' },
  { at: -101, w: 34, h: 150, fill: '#e9eefc', shade: '#c4cde8', spire: 36 },
  { at: -85, w: 36, h: 100, fill: '#9a8fff', shade: '#7a6ee6' },
  { at: -70, w: 34, h: 118, fill: '#43cdbd', shade: '#27a596' },
  { at: -55, w: 30, h: 80, fill: '#ff8a72', shade: '#e2644d' },
  { at: -41, w: 28, h: 56, fill: '#f3dfbd', shade: '#d9bf98' },
  { at: -27, w: 26, h: 34, fill: '#9a8fff', shade: '#7a6ee6' },
];

const f = (n: number) => (Math.round(n * 10) / 10).toString();

function building(b: Building, windows: boolean): string {
  const a = (b.at * Math.PI) / 180;
  const sink = 8;
  const x = C.x + (R - sink) * Math.cos(a);
  const y = C.y + (R - sink) * Math.sin(a);
  const rot = b.at + 90;
  const hw = b.w / 2;
  let s = `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(rot)})">`;
  s += `<rect x="${-hw}" y="${-b.h}" width="${b.w}" height="${b.h + sink}" rx="3" fill="${b.fill}"/>`;
  s += `<rect x="${hw - b.w * 0.32}" y="${-b.h}" width="${b.w * 0.32}" height="${b.h + sink}" fill="${b.shade}"/>`;
  if (windows && b.h > 50) {
    for (let wy = -b.h + 12; wy < -10; wy += 16) s += `<rect x="${-hw + 6}" y="${wy}" width="${b.w - 12}" height="5" rx="2" fill="#1d2a5c" opacity=".35"/>`;
  }
  if (b.spire) s += `<path d="M0 ${-b.h - b.spire}L${-5} ${-b.h}H5Z" fill="${b.fill}"/><circle cy="${-b.h - b.spire}" r="4.5" fill="#ffcf3f"/>`;
  s += `</g>`;
  return s;
}

/** Where the Needle's spire tip is, for the line. */
function needleTip(): { x: number; y: number } {
  const b = BUILDINGS.find((x) => x.spire)!;
  const a = (b.at * Math.PI) / 180;
  const d = R - 8 + b.h + (b.spire ?? 0);
  return { x: C.x + d * Math.cos(a), y: C.y + d * Math.sin(a) };
}

/** The planet with its city belt and atmosphere, in the 512 × 512 frame. `id` keeps gradient ids unique. */
export function planetMarkup(id: string, detail = true): string {
  return (
    `<defs>` +
    `<radialGradient id="${id}o" cx="0.36" cy="0.3" r="0.8"><stop offset="0" stop-color="#5cc0ff"/><stop offset="0.55" stop-color="#2b78db"/><stop offset="1" stop-color="#16388f"/></radialGradient>` +
    `<radialGradient id="${id}s" cx="0.3" cy="0.25" r="0.95"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#050a2a" stop-opacity=".55"/></radialGradient>` +
    `<radialGradient id="${id}g" cx="0.5" cy="0.5" r="0.5"><stop offset="0.8" stop-color="#6fc3ff" stop-opacity=".55"/><stop offset="1" stop-color="#6fc3ff" stop-opacity="0"/></radialGradient>` +
    `<clipPath id="${id}c"><circle cx="${C.x}" cy="${C.y}" r="${R}"/></clipPath>` +
    `</defs>` +
    `<circle cx="${C.x}" cy="${C.y}" r="${R + 22}" fill="url(#${id}g)"/>` +
    BUILDINGS.map((b) => building(b, detail)).join('') +
    `<circle cx="${C.x}" cy="${C.y}" r="${R}" fill="url(#${id}o)"/>` +
    `<g clip-path="url(#${id}c)">` +
    // Continents and a forest, then the night side's shading.
    `<path d="M120 330c18-30 58-40 86-28 22 10 22 34 46 40 26 7 30 34 12 52-20 20-56 12-76 30-22 20-58 16-74-8-16-26-12-60 6-86z" fill="#46c27c"/>` +
    `<path d="M150 360c14-10 34-8 42 6 8 16-4 30-22 30s-30-24-20-36z" fill="#2f9c60"/>` +
    `<path d="M300 400c20-18 52-20 70-2 14 14 4 40-20 46-26 7-62-20-50-44z" fill="#46c27c"/>` +
    `<path d="M330 300c14-8 34-4 40 10 5 12-8 22-24 20-18-2-28-22-16-30z" fill="#46c27c"/>` +
    `<circle cx="${C.x}" cy="${C.y}" r="${R}" fill="url(#${id}s)"/>` +
    `</g>` +
    `<circle cx="${C.x}" cy="${C.y}" r="${R - 1.5}" fill="none" stroke="#bfe6ff" stroke-opacity=".55" stroke-width="3"/>`
  );
}

/** Where the hero's hand holds the line. */
const HAND = { x: 116, y: 150 };

/**
 * The hero mid-swing on a line from the Needle. The figure is drawn hanging straight down a local
 * +y axis from the hand, then turned to lie along the line, as a body on a taut line does.
 */
function heroMarkup(): string {
  const tip = needleTip();
  const dx = HAND.x - tip.x;
  const dy = HAND.y - tip.y;
  const angle = (Math.atan2(-dx, dy) * 180) / Math.PI;
  return (
    `<path d="M${f(tip.x)} ${f(tip.y)}L${HAND.x} ${HAND.y}" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round"/>` +
    `<g transform="translate(${HAND.x} ${HAND.y}) rotate(${f(angle)}) scale(1.15)">` +
    // Scarf streaming behind, body, the arm up the line, bent legs, head with goggles.
    `<path d="M4 30c14-4 26 4 38-2 9-4 16-2 24 4-8 2-12 10-22 12-14 3-26-6-40-6z" fill="#19c6b5"/>` +
    `<path d="M0 0V24" stroke="#ff6b57" stroke-width="10" stroke-linecap="round"/>` +
    `<path d="M0 36V66" stroke="#ff6b57" stroke-width="24" stroke-linecap="round"/>` +
    `<path d="M-4 70L-20 88L-8 108M5 72L-2 94L14 108" stroke="#e5513d" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" fill="none"/>` +
    `<circle cx="-2" cy="24" r="14" fill="#ff8a72"/>` +
    `<path d="M-14 20H6" stroke="#16224f" stroke-width="7" stroke-linecap="round"/>` +
    `<path d="M-11 20H-4" stroke="#5ff2df" stroke-width="4" stroke-linecap="round"/>` +
    `</g>`
  );
}

const STARS: [number, number, number][] = [
  [70, 80, 2.6],
  [118, 54, 1.6],
  [210, 36, 2],
  [300, 104, 1.6],
  [456, 150, 2.4],
  [468, 300, 1.8],
  [40, 230, 1.8],
  [60, 420, 2.2],
  [470, 440, 1.6],
  [380, 40, 1.8],
];

export interface IconOptions {
  /** Keep everything inside the central 80% circle (Android's maskable safe zone). */
  maskable?: boolean;
  /** Fewer details, for 16–32 px. */
  small?: boolean;
}

/** The app icon as a square SVG, opaque edge to edge (iOS masks its own corners). */
export function appIconSvg(o: IconOptions = {}): string {
  const scale = o.maskable ? 0.8 : 1;
  const t = (1 - scale) * 256;
  const stars = o.small ? '' : STARS.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity=".8"/>`).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">` +
    `<defs><radialGradient id="bg" cx="0.5" cy="0.42" r="0.75"><stop offset="0" stop-color="#2b3d8f"/><stop offset="0.55" stop-color="#131b4a"/><stop offset="1" stop-color="#070b1f"/></radialGradient></defs>` +
    `<rect width="512" height="512" fill="url(#bg)"/>` +
    stars +
    `<g transform="translate(${t} ${t + (o.maskable ? 0 : 8)}) scale(${scale})">` +
    planetMarkup('p', !o.small) +
    heroMarkup() +
    `</g></svg>`
  );
}

/** Just the planet, cropped to it, for the UI (the New Planet screen). */
export function planetBadgeSvg(id: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="80 120 352 400" aria-hidden="true">${planetMarkup(id, false)}</svg>`;
}
