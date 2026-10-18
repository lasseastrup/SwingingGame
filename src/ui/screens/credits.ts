/**
 * Credits: the three generators the world is made by, the renderer, and the synthesised sound.
 */
import { h, svg } from '../dom';
import { icon, type IconName } from '../icons';
import { logoSvg } from '../logo';
import { sheet } from './sheet';

interface Credit {
  name: string;
  what: string;
  icon: IconName;
  colour: string;
}

export const CREDITS: readonly Credit[] = [
  { name: 'Tiny Planet', what: 'The planet generator: terrain, oceans, forests, clouds and the atmosphere.', icon: 'planet', colour: '#2f8fe0' },
  { name: 'BuildingInterior (Storey)', what: 'The building generator: every tower, house and warehouse.', icon: 'building', colour: '#8f7bff' },
  { name: 'Spline-road-mesh', what: 'The streets: roads, junctions, kerbs, sidewalks and crossings.', icon: 'road', colour: '#ff6b57' },
  { name: 'Three.js', what: '3D rendering in the browser.', icon: 'sparkle', colour: '#19c6b5' },
  { name: 'Sound', what: 'All sound and music is synthesised in code with the Web Audio API: no recordings.', icon: 'music', colour: '#ff55da' },
];

export class CreditsScreen {
  readonly el: HTMLElement;

  constructor(version: string) {
    const s = sheet('credits', 'Credits');
    this.el = s.el;
    s.body.append(
      h(
        'div',
        { class: 'ps-credits ps-enter' },
        h(
          'div',
          null,
          h('div', { class: 'ps-credits__logo' }, svg(logoSvg())),
          h('p', { class: 'ps-credits__tag' }, 'A car with arms, and a city wrapped all the way round a tiny planet.'),
          version ? h('p', { class: 'ps-credits__version' }, `VERSION ${version}`) : null,
        ),
        h(
          'div',
          { class: 'ps-credits__list' },
          ...CREDITS.map((c) =>
            h(
              'div',
              { class: 'ps-credit' },
              h('span', { class: 'ps-credit__icon', style: `--k:${c.colour}` }, icon(c.icon)),
              h('span', { class: 'ps-credit__name' }, c.name),
              h('span', { class: 'ps-credit__what' }, c.what),
            ),
          ),
        ),
      ),
    );
  }
}
