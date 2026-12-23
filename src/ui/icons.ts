/**
 * The UI's icons: a small set drawn for this game on a 24 × 24 grid with a round 2.2 px pen, so
 * they match the rounded logo and stay crisp at any size. Inline SVG: no files, no fonts.
 */
import type { Medal } from '../contracts/game';
import { svg } from './dom';

const S = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
const F = 'fill="currentColor"';

const ICONS = {
  plus: `<path ${S} d="M12 4.6v14.8M4.6 12h14.8"/>`,
  minus: `<path ${S} d="M4.6 12h14.8"/>`,
  play: `<path ${F} d="M8 5.6v12.8a1.2 1.2 0 0 0 1.8 1l10.3-6.4a1.2 1.2 0 0 0 0-2L9.8 4.6A1.2 1.2 0 0 0 8 5.6z"/>`,
  pause: `<rect ${F} x="6" y="4.5" width="4.4" height="15" rx="1.6"/><rect ${F} x="13.6" y="4.5" width="4.4" height="15" rx="1.6"/>`,
  skip: `<path ${F} d="M4.2 6.6v10.8a1 1 0 0 0 1.55.84L12.6 13.5v3.9a1 1 0 0 0 1.55.84l7.1-5.4a1 1 0 0 0 0-1.68l-7.1-5.4a1 1 0 0 0-1.55.84v3.9L5.75 5.76A1 1 0 0 0 4.2 6.6z"/>`,
  back: `<path ${S} stroke-width="2.6" d="M14.5 5l-7 7 7 7"/>`,
  next: `<path ${S} stroke-width="2.6" d="M9.5 5l7 7-7 7"/>`,
  close: `<path ${S} stroke-width="2.6" d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>`,
  check: `<path ${S} stroke-width="2.8" d="M5 12.5l4.5 4.5L19 7.5"/>`,
  trophy: `<path ${S} d="M7.5 4h9v5.5a4.5 4.5 0 0 1-9 0V4zM7.5 6H4.8c0 2.8 1.2 4.3 3.3 4.6M16.5 6h2.7c0 2.8-1.2 4.3-3.3 4.6M12 14v3.5M8.5 20.5h7M10 17.5h4"/>`,
  sliders: `<path ${S} d="M4 7h8.5M16.5 7H20M4 17h3M11 17h9"/><circle ${S} cx="14.5" cy="7" r="2.3"/><circle ${S} cx="9" cy="17" r="2.3"/>`,
  planet: `<circle ${S} cx="12" cy="12" r="5.6"/><path ${S} d="M6.2 9.6C3.3 11.2 2 12.9 2.7 14.1c1 1.8 6.3.9 11.9-2.1 5.5-3 9-6.8 8-8.6-.6-1.1-2.7-1.2-5.6-.3"/>`,
  info: `<circle ${S} cx="12" cy="12" r="9"/><path ${S} d="M12 11v5.5"/><circle ${F} cx="12" cy="7.6" r="1.4"/>`,
  dice: `<rect ${S} x="3.5" y="3.5" width="17" height="17" rx="4"/><circle ${F} cx="8.3" cy="8.3" r="1.6"/><circle ${F} cx="15.7" cy="8.3" r="1.6"/><circle ${F} cx="12" cy="12" r="1.6"/><circle ${F} cx="8.3" cy="15.7" r="1.6"/><circle ${F} cx="15.7" cy="15.7" r="1.6"/>`,
  restart: `<path ${S} d="M4.5 12a7.5 7.5 0 1 0 2.3-5.4M4.5 3.8v4.6h4.6"/>`,
  home: `<path ${S} d="M3.8 11.2L12 4l8.2 7.2M6 9.6V20h12V9.6M10 20v-5.2h4V20"/>`,
  lock: `<rect ${S} x="5" y="10.5" width="14" height="10" rx="2.6"/><path ${S} d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5"/>`,
  spark: `<path ${F} d="M12 2.8c.7 5.3 3.4 8 8.7 8.7v1c-5.3.7-8 3.4-8.7 8.7h-1c-.7-5.3-3.4-8-8.7-8.7v-1c5.3-.7 8-3.4 8.7-8.7z" transform="translate(.5 0)"/>`,
  ring: `<ellipse ${S} stroke-width="2.8" cx="12" cy="12" rx="5.2" ry="8.6"/>`,
  rings: `<ellipse ${S} cx="14" cy="12" rx="4.2" ry="7.8"/><path ${S} d="M2.5 12h12.5M11.8 8.7L15 12l-3.2 3.3"/>`,
  stopwatch: `<circle ${S} cx="12" cy="13.5" r="7.3"/><path ${S} d="M12 13.5V10M9.8 2.8h4.4M18.2 6.6l1.5-1.5"/>`,
  lap: `<path ${S} d="M19.6 12a7.6 7.6 0 1 1-2.2-5.4M19.8 3.6v4.3h-4.3"/><circle ${F} cx="12" cy="12" r="2.4"/>`,
  summit: `<path ${S} d="M3 20.5h18M6 20.5V11h4v9.5M14 20.5V4.5M14 4.5h5.5l-1.6 2.6 1.6 2.6H14"/>`,
  flow: `<path ${S} d="M13.2 3L5.5 13.4h5.8L10.4 21l8.1-10.6h-5.9z"/>`,
  flag: `<path ${S} d="M5.5 21V3.8M5.5 4.2h12.2l-2.6 4.4 2.6 4.4H5.5"/>`,
  chain: `<path ${S} d="M10.2 13.8a3.6 3.6 0 0 0 5.1 0l3.2-3.2a3.6 3.6 0 0 0-5.1-5.1l-1.3 1.3M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-3.2 3.2a3.6 3.6 0 0 0 5.1 5.1l1.3-1.3"/>`,
  music: `<path ${S} d="M9 17.5V5.8l10-2v11.6"/><circle ${S} cx="6.6" cy="17.6" r="2.5"/><circle ${S} cx="16.6" cy="15.5" r="2.5"/>`,
  speaker: `<path ${S} d="M4 9.4h3.4L12 5.6v12.8l-4.6-3.8H4z"/><path ${S} d="M15.5 9.2a4 4 0 0 1 0 5.6M18.2 6.6a7.7 7.7 0 0 1 0 10.8"/>`,
  mute: `<path ${S} d="M4 9.4h3.4L12 5.6v12.8l-4.6-3.8H4z"/><path ${S} d="M16 9.6l4.8 4.8M20.8 9.6L16 14.4"/>`,
  swing: `<path ${S} d="M4 3.5h7M7.5 3.5l7.2 10.6"/><circle ${S} cx="16.4" cy="16.6" r="3.2"/>`,
  // An open cartoon glove, fingers up: the action button that sends an arm out (stick controls).
  grab: `<path ${S} d="M7 12.6V7.4a1.4 1.4 0 0 1 2.8 0V11M9.8 10.6V5.4a1.4 1.4 0 0 1 2.8 0v5.2M12.6 10.6V6a1.4 1.4 0 0 1 2.8 0v5M15.4 11.2V8.6a1.4 1.4 0 0 1 2.8 0v5.8a6.1 6.1 0 0 1-6.1 6.1h-.7a5.9 5.9 0 0 1-4.7-2.3L4.1 14.4a1.4 1.4 0 0 1 2.2-1.8L7 13.6"/>`,
  sparkle: `<path ${F} d="M10 3.5c.5 4 2.6 6.1 6.6 6.6v.8c-4 .5-6.1 2.6-6.6 6.6h-.8c-.5-4-2.6-6.1-6.6-6.6v-.8c4-.5 6.1-2.6 6.6-6.6z"/><path ${F} d="M18.2 13.6c.3 2 1.3 3 3.3 3.3v.6c-2 .3-3 1.3-3.3 3.3h-.6c-.3-2-1.3-3-3.3-3.3v-.6c2-.3 3-1.3 3.3-3.3z"/>`,
  marker: `<circle ${S} cx="12" cy="12" r="7.5"/><circle ${F} cx="12" cy="12" r="2.6"/><path ${S} d="M12 2v3M12 19v3M2 12h3M19 12h3"/>`,
  shake: `<rect ${S} x="6" y="6.5" width="12" height="11" rx="2.4"/><circle ${S} cx="12" cy="12" r="2.4"/><path ${S} d="M2.8 9v6M21.2 9v6"/>`,
  motion: `<path ${S} d="M3 7.5h10M3 12h16M3 16.5h7"/>`,
  sunrise: `<path ${S} d="M2.5 18.5h19M6.5 18.5a5.5 5.5 0 0 1 11 0M12 3.5v5M9.4 6.1L12 3.5l2.6 2.6"/>`,
  sun: `<circle ${S} cx="12" cy="12" r="4"/><path ${S} d="M12 2.5v2.3M12 19.2v2.3M2.5 12h2.3M19.2 12h2.3M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>`,
  sunset: `<path ${S} d="M2.5 16.5h19M6.5 16.5a5.5 5.5 0 0 1 11 0M12 4.5v3M5 8.2l1.8 1.8M19 8.2l-1.8 1.8M7 20.2h10"/>`,
  moon: `<path ${S} d="M19.5 14.6A8 8 0 1 1 9.4 4.5a6.4 6.4 0 0 0 10.1 10.1z"/>`,
  trash: `<path ${S} d="M4 7h16M9.5 7V4.5h5V7M6.3 7l1 12.6a1.6 1.6 0 0 0 1.6 1.4h6.2a1.6 1.6 0 0 0 1.6-1.4l1-12.6"/>`,
  tutorial: `<path ${S} d="M4 5.5h6.5a2.5 2.5 0 0 1 2.5 2.5v12a2 2 0 0 0-2-2H4zM20 5.5h-6.5a2.5 2.5 0 0 0-2.5 2.5v12a2 2 0 0 1 2-2H20z"/>`,
  road: `<path ${S} d="M8.5 3.5L4.5 20.5M15.5 3.5l4 17M12 4.5v2.6M12 10.4v3.2M12 17v3"/>`,
  building: `<rect ${S} x="4.5" y="3.5" width="10" height="17" rx="1.6"/><path ${S} d="M14.5 9.5h3.4a1.6 1.6 0 0 1 1.6 1.6v9.4M8 7.5h3M8 11h3M8 14.5h3M2.5 20.5h19"/>`,
  gauge: `<path ${S} d="M4.5 17a8 8 0 1 1 15 0"/><path ${S} d="M12 13l4-4.5"/><circle ${F} cx="12" cy="13" r="1.8"/>`,
  // Tutorial pictures
  hold: `<circle ${F} cx="12" cy="12" r="4.2"/><circle ${S} cx="12" cy="12" r="8.4"/>`,
  release: `<path ${S} stroke-width="2.6" d="M12 19.5V6.5M6.8 11.5L12 6.3l5.2 5.2"/><path ${S} d="M6 21h12" opacity=".5"/>`,
  tap: `<circle ${F} cx="12" cy="14" r="3"/><path ${S} d="M7.4 9.2a6.5 6.5 0 0 1 9.2 0M4.6 6.4a10.5 10.5 0 0 1 14.8 0"/>`,
  alternate: `<path ${S} stroke-width="2.6" d="M8.5 6.5L3 12l5.5 5.5M15.5 6.5L21 12l-5.5 5.5"/>`,
  upswing: `<path ${S} stroke-width="2.4" d="M3.5 5c1.6 8.4 7.6 12.6 15.4 9.4"/><path ${S} stroke-width="2.4" d="M14.8 10.6l4.4 3.6-4.6 2.9"/>`,
  turn: `<path ${S} stroke-width="2.4" d="M6 20.5V13a6 6 0 0 1 6-6h7.5M15.6 3.2L19.5 7l-3.9 3.8"/>`,
  both: `<circle ${F} cx="6.5" cy="12" r="3.4"/><circle ${F} cx="17.5" cy="12" r="3.4"/>`,
} as const;

export type IconName = keyof typeof ICONS;

export function iconMarkup(name: IconName, cls = 'ps-icon'): string {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;
}

export function icon(name: IconName, cls?: string): SVGSVGElement {
  return svg(iconMarkup(name, cls));
}

const MEDAL_COLOURS: Record<Medal | 'none', [fill: string, rim: string, shine: string]> = {
  gold: ['#ffcf3f', '#d4930f', '#fff3b8'],
  silver: ['#dbe3ee', '#8e9db3', '#ffffff'],
  bronze: ['#ec9a5a', '#a85d27', '#ffd2ab'],
  none: ['rgba(255,255,255,0.08)', 'rgba(255,255,255,0.35)', 'rgba(255,255,255,0)'],
};

/** A medal on a ribbon (coral and teal, the hero's colours); `none` is an empty outline. */
export function medalMarkup(kind: Medal | 'none', cls = 'ps-medal'): string {
  const [fill, rim, shine] = MEDAL_COLOURS[kind];
  const ribbon =
    kind === 'none'
      ? ''
      : `<path d="M7 1.5h4.2l2 6.2-3.9 1.8z" fill="#ff6b57"/><path d="M17 1.5h-4.2l-2 6.2 3.9 1.8z" fill="#19c6b5"/>`;
  const star =
    kind === 'none'
      ? ''
      : `<path d="M12 10.6l1.25 2.55 2.8.4-2.03 1.98.48 2.8L12 17.02l-2.5 1.31.48-2.8-2.03-1.98 2.8-.4z" fill="${rim}" opacity=".85"/>` +
        `<path d="M8.6 12.2a4.6 4.6 0 0 1 3-2.6" stroke="${shine}" stroke-width="1.3" stroke-linecap="round" fill="none" opacity=".9"/>`;
  return (
    `<svg class="${cls} ${cls}--${kind}" viewBox="0 0 24 24" aria-hidden="true">` +
    ribbon +
    `<circle cx="12" cy="14.6" r="7.6" fill="${fill}" stroke="${rim}" stroke-width="1.6"${kind === 'none' ? ' stroke-dasharray="2.4 2.2"' : ''}/>` +
    star +
    `</svg>`
  );
}

export function medal(kind: Medal | 'none', cls?: string): SVGSVGElement {
  return svg(medalMarkup(kind, cls));
}
