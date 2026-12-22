/**
 * The game's emblem, drawn in SVG: a tiny planet wearing a city, with the car swinging over it from
 * its long arm. The app icons are rendered from it (tools/icons/render.mjs) and the UI reuses the planet.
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

/** Where the Needle's spire tip is, for the arm. */
function needleTip(): { x: number; y: number } {
  const b = BUILDINGS.find((x) => x.spire)!;
  const a = (b.at * Math.PI) / 180;
  const d = R - 8 + b.h + (b.spire ?? 0);
  return { x: C.x + d * Math.cos(a), y: C.y + d * Math.sin(a) };
}

/** The planet with its city and atmosphere, in the 512 × 512 frame. `id` keeps gradient ids unique. */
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

/** Where the car's arm comes out of its window, and how far the hanging car is tilted (deg). */
const WINDOW = { x: 104, y: 160 };
const TILT = -24;

/**
 * The car mid-swing from the Needle, in profile, nose to the left: chunky and orange, with a face
 * (a headlight eye), and its arm stretched super long from the front window up to the spire, where
 * a white glove holds on. The car is drawn upright round its window, then tilted as it hangs, and the
 * arm over it.
 */
function carMarkup(): string {
  const tip = needleTip();
  // The arm bows a little, a rubber hose pulled nearly straight.
  const mx = (WINDOW.x + tip.x) / 2 - 10;
  const my = (WINDOW.y + tip.y) / 2 + 8;
  const arm = `M${WINDOW.x} ${WINDOW.y}Q${f(mx)} ${f(my)} ${f(tip.x)} ${f(tip.y)}`;
  return (
    // Drawn with the front side window at the origin, where the arm comes out.
    `<g transform="translate(${WINDOW.x} ${WINDOW.y}) rotate(${TILT}) scale(1.05) translate(14 6)">` +
    // Body and cabin, the roof, the windows, bumpers, the eye, the wheels.
    `<path d="M-46 6H44Q62 6 62 24V34Q62 44 52 44H-54Q-64 44 -64 34V22Q-64 6 -46 6Z" fill="#f7a531" stroke="#0a0f24" stroke-width="3"/>` +
    `<path d="M-63 30H61V34Q61 43 52 43H-54Q-63 43 -63 34Z" fill="#e8841f"/>` +
    `<path d="M-38 7L-28 -24H30L42 7Z" fill="#f7a531" stroke="#0a0f24" stroke-width="3" stroke-linejoin="round"/>` +
    `<path d="M-30 4L-23 -17H-2V4Z" fill="#17a99a"/>` +
    `<path d="M5 4V-17H26L34 4Z" fill="#17a99a"/>` +
    `<rect x="-34" y="-33" width="70" height="10" rx="5" fill="#efe7b8" stroke="#0a0f24" stroke-width="3"/>` +
    `<rect x="-70" y="28" width="16" height="14" rx="6" fill="#8e3b4a"/>` +
    `<rect x="52" y="28" width="16" height="14" rx="6" fill="#8e3b4a"/>` +
    `<circle cx="-52" cy="17" r="9" fill="#f6f1c7" stroke="#0a0f24" stroke-width="2.5"/>` +
    `<circle cx="-55" cy="18" r="4" fill="#0a0f24"/>` +
    `<circle cx="-34" cy="44" r="15" fill="#1b1622"/><circle cx="-34" cy="44" r="6" fill="#2f6b73"/>` +
    `<circle cx="34" cy="44" r="15" fill="#1b1622"/><circle cx="34" cy="44" r="6" fill="#2f6b73"/>` +
    `</g>` +
    // The arm over the car's side, out of the window and up to the glove on the spire.
    `<path d="${arm}" fill="none" stroke="#0a0f24" stroke-width="15" stroke-linecap="round"/>` +
    `<path d="${arm}" fill="none" stroke="#a5425a" stroke-width="9" stroke-linecap="round"/>` +
    `<circle cx="${f(tip.x)}" cy="${f(tip.y + 3)}" r="11" fill="#ffffff" stroke="#0a0f24" stroke-width="3"/>`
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
    carMarkup() +
    `</g></svg>`
  );
}

/** Just the planet, cropped to it, for the UI (the New Planet screen). */
export function planetBadgeSvg(id: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="80 120 352 400" aria-hidden="true">${planetMarkup(id, false)}</svg>`;
}
