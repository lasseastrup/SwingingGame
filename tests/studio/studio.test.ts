/**
 * The studio without a screen: every shot and cue the story and the garage call for exists, the car
 * comes home from it as it left, the canvas falls without flying apart, and the garage has an opinion
 * about beige.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { newHeroActing } from '../../src/character/acting';
import { createCarView } from '../../src/character/carView';
import { DEFAULT_LOADOUT } from '../../src/contracts/cosmetics';
import { drawnOnce } from '../../src/render/programs';
import { Backdrop } from '../../src/studio/canvas';
import { discs } from '../../src/studio/lens';
import { StudioLight } from '../../src/studio/light';
import { createStudio } from '../../src/studio/studio';

/** What the studio asks of a renderer before it draws; its driver has a program finished `slow` questions later. */
const driver = { slow: 0, asked: 0, early: 0 };
const fresh = () => {
  let left = driver.slow;
  return { isReady: () => (driver.asked++, left-- <= 0), getUniforms: () => void (left >= 0 && driver.early++) };
};
const properties = new WeakMap<object, unknown>();
const renderer = {
  getSize: (v: THREE.Vector2) => v.set(844, 390),
  getPixelRatio: () => 3,
  extensions: { has: () => true },
  getContext: () => ({ isContextLost: () => false }),
  getRenderTarget: () => null,
  setRenderTarget: () => {},
  properties: { get: (m: object) => properties.get(m) ?? {} },
  compile: (o: THREE.Object3D) => {
    const out = new Set<THREE.Material>();
    o.traverse((x) => {
      for (const m of [(x as THREE.Mesh).material ?? []].flat()) {
        if (!properties.has(m)) properties.set(m, { programs: new Map([['one', fresh()]]) });
        out.add(m);
      }
    });
    return out;
  },
} as unknown as THREE.WebGLRenderer;
const aMoment = () => new Promise((r) => setTimeout(r, 0));
// (There is no page here to draw a frame of.)
globalThis.requestAnimationFrame ??= (f) => setTimeout(() => f(performance.now()), 4) as unknown as number;

function setup() {
  const hero = createCarView({ seed: 3 });
  const world = new THREE.Group();
  world.add(hero.root);
  hero.root.position.set(1, 2, 3);
  return { hero, world, studio: createStudio(renderer, hero) };
}

describe('the studio', () => {
  it('has every shot and cue of the commercial, and stays sane through all of it', () => {
    const { hero, studio } = setup();
    const acting = newHeroActing();
    acting.arms = 0;
    studio.enter('advert');
    expect(studio.active).toBe(true);
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 30) {
        hero.act(acting);
        studio.update(1 / 30);
      }
      const c = studio.camera.camera;
      for (const n of [...c.matrixWorld.elements, ...c.projectionMatrix.elements, ...(hero.meshes.body as THREE.SkinnedMesh).skeleton.boneMatrices!]) expect(Number.isFinite(n)).toBe(true);
    };
    const at: string[] = [];
    for (const step of ['silhouette', '!sweep', 'wheel', 'roofline', 'headlight', 'badge', 'hero', '!flicker', 'wide', '!moonbeam', 'door', 'hero', 'director', 'hands', 'wide', '!knock', '!collapse', 'finale']) {
      if (step.startsWith('!')) studio.cue(step.slice(1));
      else studio.shot(step, step === 'wide' ? 0.9 : 0);
      if (step === 'door') acting.arms = 1;
      run(step === '!collapse' ? 2.6 : 0.6);
      at.push(studio.camera.camera.position.toArray().map((x) => x.toFixed(1)).join());
    }
    // Each framing is somewhere else than the one before.
    expect(new Set(at).size).toBeGreaterThan(12);
    run(6);
    studio.leave();
    expect(studio.active).toBe(false);
    studio.dispose();
    // (Half a minute of film: a few seconds, or a good many when the machine is shared.)
  }, 90_000);

  it('is only a car until the lights flicker', () => {
    const { hero, studio } = setup();
    studio.enter('advert');
    studio.shot('hero');
    studio.update(0.1);
    expect(hero.face.asleep).toBe(1);
    studio.cue('flicker');
    for (let t = 0; t < 1.5; t += 1 / 60) studio.update(1 / 60);
    expect(hero.face.asleep).toBe(0);
    studio.dispose();
  });

  it('lets an arm out in the middle of the commercial, and shows nothing of the set', () => {
    const { hero, studio } = setup();
    const acting = newHeroActing();
    acting.arms = 0;
    acting.rightGone = true;
    studio.enter('advert');
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        hero.act(acting);
        studio.update(1 / 60);
      }
    };
    let top: THREE.Object3D = hero.root;
    while (top.parent) top = top.parent;
    const canvas = top.getObjectByName('studio-canvas')!;
    studio.shot('hero');
    run(0.5);
    studio.shot('door');
    run(0.5);
    expect(hero.face.asleep).toBe(1);
    acting.arms = 1;
    run(1);
    expect(hero.face.asleep).toBe(0);
    expect(hero.face.beams).toBe(0);
    expect(canvas.visible).toBe(false);
    // A wave has room in the picture, from the beauty shot as well.
    for (const framing of ['door', 'hero']) {
      if (framing === 'hero') {
        studio.leave();
        acting.arms = 0;
        studio.enter('advert');
        studio.shot('hero');
        run(0.5);
        acting.arms = 1;
        run(1);
      }
      acting.gesture = 'wave';
      acting.gestureLength = 1.4;
      let highest = -1;
      for (let t = 0; t < 1.4; t += 1 / 60) {
        acting.gestureTime = t;
        run(1 / 60);
        const palm = new THREE.Vector3().copy(hero.palm('left', new THREE.Vector3()) as THREE.Vector3);
        // (The palm is in the frame the car stands in, which is the studio's; fingers go on for a hand's length.)
        const tip = palm.add(new THREE.Vector3(0, 0.24, 0)).project(studio.camera.camera);
        highest = Math.max(highest, tip.y);
        expect(Math.abs(tip.x)).toBeLessThan(0.95);
      }
      expect(highest).toBeLessThan(0.97);
      expect(highest).toBeGreaterThan(0.4);
      acting.gesture = null;
    }
    // And when the lights do go up, it is already awake.
    studio.cue('flicker');
    run(0.3);
    expect(canvas.visible).toBe(true);
    expect(hero.face.asleep).toBe(0);
    studio.dispose();
  });

  it('has a shot for a car that is awake already, and nobody there flinches at an arm', () => {
    const { hero, studio } = setup();
    const acting = newHeroActing();
    studio.enter('advert');
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        hero.act(acting);
        studio.update(1 / 60);
      }
    };
    let top: THREE.Object3D = hero.root;
    while (top.parent) top = top.parent;
    const canvas = top.getObjectByName('studio-canvas')!;
    studio.resize(1920, 1080, 1);
    acting.arms = 0;
    studio.shot('caught');
    run(1 / 60);
    expect(hero.face.asleep).toBe(0);
    expect(hero.face.beams).toBe(0);
    run(0.5);
    const { camera } = studio.camera;
    const { fov } = camera;
    const stood = camera.position.clone();
    acting.arms = 1;
    run(1);
    expect(hero.face.asleep).toBe(0);
    expect(hero.face.beams).toBe(0);
    expect(canvas.visible).toBe(false);
    expect(camera.fov).toBeCloseTo(fov, 5);
    expect(camera.position.distanceTo(stood)).toBeLessThan(0.1);
    // Either thumb is in the picture, and there is floor under the wheels for a line of print.
    for (const gone of [false, true]) {
      acting.rightGone = gone;
      acting.gesture = 'thumbsUp';
      acting.gestureLength = 1.4;
      for (let t = 0; t < 0.9; t += 1 / 60) {
        acting.gestureTime = t;
        run(1 / 60);
      }
      const palm = new THREE.Vector3().copy(hero.palm(gone ? 'left' : 'right', new THREE.Vector3()) as THREE.Vector3);
      const tip = palm.add(new THREE.Vector3(0, 0.24, 0)).project(camera);
      expect(tip.y).toBeGreaterThan(0.2);
      expect(tip.y).toBeLessThan(0.85);
      expect(Math.abs(tip.x)).toBeLessThan(0.7);
    }
    const foot = new THREE.Vector3(0.78, 0, 0.9).project(camera);
    expect(foot.y).toBeGreaterThan(-0.75);
  });

  it('gives the car back as it found it', () => {
    const { hero, world, studio } = setup();
    const material = hero.meshes.body.material;
    const geometry = hero.meshes.body.geometry;
    studio.enter('garage');
    studio.update(0.1);
    expect(hero.root.parent).not.toBe(world);
    expect(hero.meshes.body.material).not.toBe(material);
    studio.enter('advert');
    studio.update(0.1);
    studio.leave();
    expect(hero.root.parent).toBe(world);
    expect(hero.root.position.toArray()).toEqual([1, 2, 3]);
    expect(hero.meshes.body.material).toBe(material);
    expect(hero.meshes.body.geometry).toBe(geometry);
    expect(hero.face.asleep).toBe(0);
    studio.dispose();
  });

  it('can be made ready a little at a time, with the car still at home', async () => {
    const { hero, world, studio } = setup();
    const play = hero.meshes.body.geometry;
    let calls = 1;
    driver.slow = 5;
    driver.asked = 0;
    while (!studio.warm(renderer, 'garage', 0)) {
      calls++;
      expect(hero.root.parent).toBe(world);
      expect(hero.meshes.body.geometry).toBe(play);
      expect(calls).toBeLessThan(5000);
      await aMoment();
    }
    driver.slow = 0;
    expect(calls).toBeGreaterThan(20);
    // And not before the graphics driver has finished what the set is drawn with.
    expect(driver.asked).toBeGreaterThan(20);
    expect(driver.early).toBe(0);
    expect(studio.warm(renderer, 'garage')).toBe(true);
    const start = performance.now();
    studio.enter('garage');
    studio.update(1 / 60);
    // (A cold one takes a second or so. This is generous, for a busy machine.)
    expect(performance.now() - start).toBeLessThan(400);
    expect(hero.meshes.body.geometry).not.toBe(play);
    studio.leave();
    studio.dispose();
  });

  it('can be walked into when it is only half ready', async () => {
    const { hero, studio } = setup();
    for (let i = 0; i < 30; i++) expect(studio.warm(renderer, 'garage', 0)).toBe(false);
    studio.enter('garage');
    studio.update(1 / 60);
    expect(studio.active).toBe(true);
    // Nothing is made behind the back of whoever is on a set.
    expect(studio.warm(renderer, 'advert', 0)).toBe(false);
    studio.leave();
    // The set stands, and its programs are on their way.
    for (let i = 0; i < 4; i++) studio.warm(renderer, 'garage', 0);
    await studio.precompile(renderer, ['garage']);
    expect(studio.warm(renderer, 'garage', 0)).toBe(true);
    expect(hero.root.parent).not.toBe(null);
    studio.dispose();
  });

  it('is made ready in one go for a loading screen, and again when the graphics card has been away', async () => {
    const { hero, world, studio } = setup();
    const told: number[] = [];
    await studio.precompile(renderer, ['advert', 'garage'], (done) => told.push(done));
    expect(hero.root.parent).toBe(world);
    expect(told.at(-1)).toBe(1);
    for (const set of ['advert', 'garage'] as const) expect(studio.warm(renderer, set, 0)).toBe(true);
    studio.onContextLost();
    expect(studio.warm(renderer, 'advert', 0)).toBe(false);
    await studio.precompile(renderer, ['advert']);
    expect(studio.warm(renderer, 'advert', 0)).toBe(true);
    studio.dispose();
  });

  it('has a stand-in for the car while it is in here, in the paint the city knows it in', () => {
    const { hero, studio } = setup();
    expect(studio.double()).toBe(null);
    studio.enter('garage');
    const on = Object.values(hero.meshes);
    for (const m of on) expect(m.material).not.toBe(hero.material);
    const double = studio.double()!;
    const seen = drawnOnce(double);
    // All that is drawn of it is there, as the same kind of thing (a program depends on that), and nobody's scene has it.
    const street = new Set(seen.flatMap((o) => (o as THREE.Mesh).material as THREE.Material | THREE.Material[]));
    for (const m of hero.material) expect(street.has(m)).toBe(true);
    for (const o of seen) expect((o as THREE.SkinnedMesh).isSkinnedMesh).toBe(true);
    expect(double.parent).toBe(null);
    let meshes = 0;
    hero.root.traverse((o) => void (meshes += (o as THREE.Mesh).isMesh ? 1 : 0));
    expect(double.children.length).toBe(meshes);
    // And the car is none the worse for it.
    for (const m of on) expect(m.material).not.toBe(hero.material);
    studio.leave();
    for (const m of on) expect(m.material).toBe(hero.material);
    expect(studio.double()).toBe(null);
  });

  it('turns dials over the time they are given', () => {
    const { studio } = setup();
    studio.enter('garage');
    studio.set('shiftX', 0.3, 0.5);
    studio.update(0.1);
    studio.update(0.1);
    const half = studio.camera.shift.x;
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(0.3);
    for (let i = 0; i < 10; i++) studio.update(0.1);
    expect(studio.camera.shift.x).toBeCloseTo(0.3);
    studio.dispose();
  });

  it('does not care for beige', () => {
    const { hero, studio } = setup();
    studio.enter('garage');
    for (let i = 0; i < 90; i++) studio.update(1 / 30);
    hero.applyLoadout({ ...DEFAULT_LOADOUT, paint: 'beige' });
    let covered = false;
    for (let i = 0; i < 40; i++) {
      studio.update(1 / 30);
      covered ||= studio.acting.gesture === 'coverEyes';
    }
    expect(covered).toBe(true);
    studio.dispose();
  });

  it('talks about the shelf that is open, though the last thing tried on goes back', () => {
    const { hero, studio } = setup();
    studio.enter('garage');
    const tried = (slot: 'gloves' | 'hat', id: string) => {
      studio.shot(slot, 0.7);
      hero.applyLoadout({ ...DEFAULT_LOADOUT, [slot]: id } as typeof DEFAULT_LOADOUT);
      for (let i = 0; i < 30; i++) studio.update(1 / 30);
      return studio.acting.gesture;
    };
    expect(tried('hat', 'viking')).toBe('flex');
    // The helmet comes off as the socks go on.
    expect(tried('gloves', 'socks')).toBe('offer');
    studio.dispose();
  });
});

describe('the lens', () => {
  it('reads what it blurs from pictures small enough that its samples miss nothing', () => {
    const at = new THREE.Vector4();
    for (const height of [390, 1080, 2160]) {
      for (const blur of [0.1, 0.4, 1]) {
        discs(at, height * 2, height, blur);
        const [, radius, level, samples] = at.toArray();
        expect(at.x * 2).toBeCloseTo(at.y);
        // One sample's share of the disc, in the halved picture's pixels, and how much of that its texel covers.
        const share = (Math.PI * (radius * height * 0.5) ** 2) / samples;
        expect(4 ** level * 2).toBeGreaterThan(share);
        expect(level).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('the canvas', () => {
  it('falls when it is let go, and stays in one piece', () => {
    const drop = new Backdrop(new StudioLight(), { x: 9.6, z: 8.2 });
    const p = drop.mesh.geometry.getAttribute('position');
    const top = () => Math.max(...Array.from({ length: p.count }, (_, i) => p.getY(i)));
    const before = top();
    drop.update(1);
    expect(top()).toBe(before);
    drop.drop(-1, 0.8);
    for (let i = 0; i < 300; i++) drop.update(1 / 60);
    expect(top()).toBeLessThan(1.5);
    for (let i = 0; i < p.count; i++) {
      expect(Number.isFinite(p.getX(i))).toBe(true);
      expect(p.getY(i)).toBeGreaterThan(-0.2);
      expect(Math.abs(p.getX(i))).toBeLessThan(9);
    }
    drop.dispose();
  });
});
