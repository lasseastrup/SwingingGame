/**
 * What the game asks of a graphics card, with one that exists on paper (tests/render/paperCard.ts): the planet and its
 * city with all that moves in it, the car, the sets and the garage.
 *
 * What nobody notices on a phone, nor in the harness, and what may cost somebody the picture on a PC (DESIGN §15.7,
 * §15.8): a shader program that keeps the compiler busy for the better part of a minute; one that is only made when it
 * is first drawn; somebody who wants something of one before it is finished; a picture as large as the monitor.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { PlayableWorld } from '../../src/app/runtime';
import { newPose } from '../../src/app/sim';
import { loadGameWorld, type GameWorld } from '../../src/app/world';
import { createCarried, createCarView, createEffectsView } from '../../src/character';
import type { CarView } from '../../src/character/carView';
import { newLook } from '../../src/contracts/look';
import { CityLife } from '../../src/life';
import { ModesView } from '../../src/modes';
import { FlightView } from '../../src/play/view';
import { programsOf } from '../../src/render/programs';
import { gameQuality, type QualityTier } from '../../src/render/quality';
import { pixelRatiosFor } from '../../src/render/renderer';
import { SetPieces } from '../../src/story/sets';
import { createStudio, type Studio } from '../../src/studio/studio';
import { Bodies } from '../../src/world/bodies';
import { weigh } from '../../tools/shaders/weigh.mjs';
import { paperCard } from '../render/paperCard';

/**
 * As long as a shader may be, in instructions for Microsoft's compiler (tools/shaders/README.md): it takes some
 * seconds over this many. Over the 16 200 that the car's paint once came to it took most of a minute.
 */
const LONG = 5000;
const SEED = 5150;

// (There is no page here to draw a frame of.)
globalThis.requestAnimationFrame ??= (f) => setTimeout(() => f(performance.now()), 4) as unknown as number;

const card = paperCard({ driver: 30 });
const { renderer } = card;
const camera = new THREE.PerspectiveCamera(50, 2, 0.1, 10);
const pose = newPose();
let world: GameWorld;
let city: PlayableWorld;
let studio: Studio;

beforeAll(async () => {
  const quality = gameQuality('high');
  world = (await loadGameWorld({ seed: SEED, quality, timeOfDay: 'golden', renderer, progress: () => {} })) as GameWorld;
  city = await world.playable;
  const hero = createCarView({ seed: 3 }) as CarView;
  const life = new CityLife({ seed: SEED, layout: city.layout, query: city.leafy, solid: city.query, bodies: new Bodies(), quality, emit: () => {} });
  world.dynamicGroup.add(...life.roots, new SetPieces({ atlas: 1024 }).group, new FlightView((item) => createCarried(item)).root);
  world.dynamicGroup.add(hero.root, createEffectsView({ hero }).root, new ModesView(city.content).root);
  studio = createStudio(renderer, hero);
  await paint();
  if (process.env.SHADERS) write(process.env.SHADERS);
});

/** All of it, as the game has it done behind the loader. */
async function paint(): Promise<void> {
  await world.precompile(camera);
  await studio.precompile(renderer, ['advert', 'garage']);
}

/** Everything the game ever shows, one after the other. */
function show(): void {
  const { look } = world;
  const at = new THREE.Vector3().copy(city.spawn.position);
  const up = at.clone().normalize();
  const street = () => {
    pose.up.copy(up);
    pose.target.copy(at);
    pose.position.copy(at).addScaledVector(up, 5).add(new THREE.Vector3(9, 0, 9));
    pose.fov = 60;
    for (let i = 0; i < 3; i++) {
      world.applyCamera(camera, pose, 'street');
      world.update(1 / 60, camera, pose, at);
      world.render(renderer, camera, 1 / 60);
    }
  };
  street();
  // A wet night, seen through a photographer's lens, on film.
  Object.assign(look, { hour: 23, rain: 1, wet: 1, fog: 0.5, blur: 1, focus: 6, filter: 'noir', snap: true });
  street();
  Object.assign(look, newLook());
  for (let i = 0; i < 3; i++) {
    world.orbitPose(i, { width: 844, height: 390, left: 0.4, top: 0, bottom: 0 } as never, pose);
    world.applyCamera(camera, pose, 'orbit');
    world.update(1 / 60, camera, pose, null);
    world.render(renderer, camera, 1 / 60);
  }
  for (const set of ['advert', 'garage'] as const) {
    studio.enter(set);
    studio.update(1 / 60);
    studio.render(renderer);
    studio.leave();
  }
}

/** Each program as it goes to the driver, for Microsoft's compiler to say itself (tools/shaders/README.md). */
function write(dir: string): void {
  mkdirSync(dir, { recursive: true });
  const all = [...new Map(card.programs.map((p) => [p.vertex + p.fragment, p])).values()];
  all.forEach((p, i) => {
    const file = join(dir, `p${String(i).padStart(2, '0')}`);
    writeFileSync(`${file}.vs`, p.vertex);
    writeFileSync(`${file}.fs`, p.fragment);
  });
  writeFileSync(join(dir, 'index.txt'), all.map((p, i) => `${i} ${p.name} ${weigh(p.fragment).weight} ${weigh(p.vertex).weight}\n`).join(''));
}

describe('the shader programs of the whole game', () => {
  it('are none of them long', () => {
    const all = card.programs.map(({ name, vertex, fragment }) => [weigh(fragment), weigh(vertex)].map((w) => ({ name, ...w }))).flat();
    const why = (w: (typeof all)[number]) => `${w.name}: ${w.weight} (${w.parts.slice(0, 5).map((p) => `${p.name} ${p.times} times: ${p.weight}`).join(', ')})`;
    expect([...new Set(all.filter((w) => w.weight > LONG).map(why))]).toEqual([]);
    // (And they are really all here, and really read.)
    const heaviest = (name: string) => Math.max(...all.filter((w) => w.name === name).map((w) => w.weight));
    for (const name of ['hero-body', 'studio-set-body', 'building-massing', 'puppet', 'TerrainMaterial']) expect(heaviest(name), name).toBeGreaterThan(2000);
  });

  it('ask a shadow map for nothing that Direct3D does not have', () => {
    // A level of its own (`textureLod`). In a corner's shader Windows' compiler has no word for it; the browser finds out
    // when the first thing is drawn with it, and lets go of the picture. So it was on every PC with Windows, by the smoke.
    const wrong = card.programs.flatMap(({ name, vertex, fragment }) =>
      [vertex, fragment].flatMap((source) =>
        [...source.matchAll(/\btexture(?:Proj)?Lod(?:Offset)?\s*\(\s*(\w+)/g)]
          // (What kind of map that is, whoever declared it last says: a parameter, or the uniform of that name.)
          .filter((m) => /Shadow\s/.test([...source.slice(0, m.index).matchAll(new RegExp(`\\bsampler\\w+\\s+${m[1]}\\b`, 'g'))].pop()?.[0] ?? ''))
          .map((m) => `${name}: ${m[0]}`),
      ),
    );
    expect([...new Set(wrong)]).toEqual([]);
    expect(card.programs.filter((p) => /sampler2DShadow/.test(p.vertex)).map((p) => p.name)).toContain('particles');
  });

  it('are all made before anything is drawn with them, and nobody wants anything of one before it is finished', () => {
    const { length } = card.programs;
    expect(length).toBeGreaterThan(50);
    show();
    expect(card.draws).toBeGreaterThan(300);
    expect(card.programs.slice(length).map((p) => p.name)).toEqual([]);
    expect(card.waits).toEqual([]);
  });

  it('are all made again when the graphics card has been away, and before the first picture', async () => {
    const before = card.programs.map((p) => p.name).sort();
    card.programs.length = 0;
    // (three says so in the log.)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    card.lose();
    world.onContextLost();
    studio.onContextLost();
    // (Behind the loader, as soon as there is a card to do it with.)
    const painted = paint();
    card.restore();
    programsOf(renderer).forget();
    log.mockRestore();
    await painted;
    expect(card.programs.map((p) => p.name).sort()).toEqual(before);
    show();
    expect(card.programs.length).toBe(before.length);
    expect(card.waits).toEqual([]);
  });
});

describe('the picture', () => {
  it('fits into the memory of a card, however large the monitor is', () => {
    // (MB, for everything that is drawn into on a wet night with the lens open. The city and all that is in it take 120 more.)
    const most: Record<QualityTier, number> = { low: 100, medium: 260, high: 490, ultra: 900 };
    const bytes = (tier: QualityTier, width: number, height: number, dpr: number) => {
      const quality = gameQuality(tier);
      const ratio = pixelRatiosFor(quality, { width, height }, dpr).max;
      world.setQuality(quality);
      Object.assign(renderer.getContext(), { drawingBufferWidth: Math.round(width * ratio), drawingBufferHeight: Math.round(height * ratio) });
      renderer.setDrawingBufferSize(width, height, ratio);
      world.resize(width, height, ratio);
      show();
      return world.planet.gpuMemory().targets / 1e6;
    };
    for (const tier of ['low', 'medium', 'high', 'ultra'] as const) {
      // A 4K monitor at the scale Windows proposes for it, one of 5K, and a phone.
      for (const [width, height, dpr] of [[2560, 1440, 1.5], [2560, 1440, 2]]) expect(bytes(tier, width, height, dpr), `${tier}, ${width} × ${height} at ${dpr}`).toBeLessThan(most[tier]);
      expect(bytes(tier, 844, 390, 3), `${tier}, on a phone`).toBeLessThan(most[tier] / 2);
    }
  });
});
