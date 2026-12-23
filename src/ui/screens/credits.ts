/** Credits: who played whom, and what the world is made with. */
import type { SpeakerId } from '../../contracts/story';
import { portrait } from '../art/cast';
import { FINE } from '../copy/fine';
import { h, svg } from '../dom';
import { logoSvg } from '../logo';
import { page } from './parts';

export const CREDITS: readonly { name: string; what: string }[] = [
  { name: 'Tiny Planet', what: 'The planet: terrain, oceans, forests, clouds and air' },
  { name: 'BuildingInterior (Storey)', what: 'Every tower, house and warehouse' },
  { name: 'Spline-road-mesh', what: 'Roads, junctions, kerbs, pavements, crossings' },
  { name: 'Three.js', what: 'Draws all of it, many times a second' },
  { name: 'three-mesh-bvh, polygon-clipping', what: 'Know where the walls are, and cut the roofs to fit' },
  { name: 'The band', what: 'Nobody. It is all numbers. They rehearsed anyway' },
  { name: 'The voices', what: 'Made by a machine that was asked nicely. It imitates nobody real' },
];

const CAST: readonly [SpeakerId, string, string][] = [
  ['nana', 'Nana', 'Herself, with both pairs of glasses'],
  ['pip', 'Pip', 'Somebody with a sign'],
  ['mayor', 'Mayor Biggs', 'The office of the Mayor'],
  ['norm', 'Inspector Norm', 'A normal man'],
  ['perigee', 'Professor Perigee', 'Was right about one thing'],
  ['legs', 'Car With Legs', 'Does his own walking'],
  ['olive', 'Chef Olive', 'Also catering'],
  ['bo', 'Farmer Bo', 'He does that'],
  ['gary', 'The Announcer', 'Paid by the pause'],
  ['director', 'The Director', 'Not in this picture'],
  ['moon', 'The Moon', 'Early start, late finish'],
  ['crowd1', 'Woman with bagel', 'Bagel by arrangement'],
];

export class CreditsScreen {
  readonly el: HTMLElement;

  constructor(version: string) {
    const p = page('credits', 'CREDITS', { paint: 'pink', fine: `*${FINE.credits}`, colour: '#33205c' });
    this.el = p.el;
    p.body.classList.add('cr');
    const face = (id: SpeakerId) => {
      const el = h('span', { class: 'cr__face', 'aria-hidden': 'true' });
      el.innerHTML = portrait(id).face;
      return el;
    };
    p.body.append(
      h(
        'div',
        { class: 'cr__left' },
        h('div', { class: 'cr__logo' }, svg(logoSvg())),
        h('p', { class: 'cr__tag' }, 'A car, two arms, and a city wrapped all the way round a small planet.'),
        version ? h('p', { class: 'cr__version' }, `Version ${version}. It gets better.`) : null,
      ),
      h(
        'div',
        { class: 'cr__roll ps-scroll', tabindex: '0', role: 'group', 'aria-label': 'Credits' },
        h('h3', null, 'Appearing'),
        h('div', { class: 'cr__cast' }, ...CAST.map(([id, name, as]) => h('div', { class: 'cr__one' }, face(id), h('b', null, name), h('small', null, as)))),
        h('h3', null, 'Made with'),
        h('dl', { class: 'cr__made' }, ...CREDITS.map((c) => h('div', null, h('dt', null, c.name), h('dd', null, c.what)))),
        h('h3', null, 'And also'),
        h('p', { class: 'cr__also' }, 'No cows were moved without being asked. The cat was asked and moved himself. The arms are played by the arms.'),
      ),
    );
  }
}
