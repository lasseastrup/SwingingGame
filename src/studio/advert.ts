/**
 * The commercial. A CAR.
 *
 * For fifteen seconds it is the most expensive-looking thing in the game: a black void, a car that is
 * only a car (`face.asleep`), and light sliding over it. Each angle is lit for itself, as they are on
 * a real one: a white box overhead for the shoulders, a box behind through haze for the outline,
 * strips where a line is wanted. Then the light flickers, and there is a studio round it.
 *
 * (Two angles exist in both worlds, `hero` and `door`: as the commercial has them until the lights have
 * flickered, and on the set from then on. If the car's arms come out while it is still in the void, that is
 * what wakes it, and what the camera's operator was not told about: the trailer goes from its last beauty
 * shot straight to an arm out of the door. `caught` is the void with a car in it that is awake already.)
 */
import * as THREE from 'three';
import type { Slices } from '../character/clay';
import { Backdrop } from './canvas';
import { STAGE } from './floor';
import { LAMPS, type Lamp } from './light';
import { type Exposure, EXPOSURE } from './picture';
import { Scenery, TOP_BOX } from './scenery';
import type { Backlot, StageSet } from './set';
import { type Shot, ease, easeOut } from './shots';
import { Dust, Sky } from './sky';

const WHITE = 0xfff6ea;
const COOL = 0xdfeaff;
const WARM = 0xffe2bd;

const lamp = (o: Partial<Lamp> & Pick<Lamp, 'at' | 'aim' | 'w' | 'h'>): Lamp => ({ color: WHITE, power: 1, ...o });

/** The hoop of light that runs over the car: top, left, right. Its place along the car is a dial. */
const HOOP = 1;

/** Hardly any light but the lamps': enough for black to have a shape. */
const NIGHT: Shot['fill'] = [0x141a26, 0x0a0d14, 0x020204, 0.4];
/** What stands behind the car in the smoke. */
const BLUE = 0x7296f0;

/** The horizon: a bank of smoke far behind, lit from below. It draws the outline and nothing else. */
const horizon = (x: number, z: number, power: number, y = 0.7, w = 5): Lamp => lamp({ at: [x, y, z], aim: [0, y, 0], w, h: 2.1, color: BLUE, power, soft: 0.95, spill: 0.12 });
/** A white card by the camera, so that chrome has something to be bright with. */
const card = (x: number, y: number, z: number, w: number, h: number, power: number, color = WHITE): Lamp => lamp({ at: [x, y, z], aim: [0, 0.6, 0], w, h, power, color, soft: 0.6, spill: 0.4, fade: [0.5, 0] });
/**
 * A box for the paint to mirror. Lacquer gives back a twelfth of what it sees, so what draws a white
 * line on a wing is a dozen times brighter than white; `lit` is how much of that the colour under the
 * lacquer gets, which is what decides between a lit car and a drawn one.
 */
const box = (l: Omit<Lamp, 'color'> & { color?: number }, lit = 0.24): Lamp => lamp({ color: WHITE, soft: 0.25, spill: lit, ...l });

const VOID: Record<string, Shot> = {
  silhouette: {
    eye: [5.7, 0.6, 2.3],
    look: [0, 0.6, 0.02],
    fov: 19,
    drift: [-0.05, 0.01, 0.1],
    range: 5,
    lamps: [null, null, null, null, horizon(-5.4, -2.2, 0.26, 0.75, 6), null],
    fill: NIGHT,
    picture: { haze: 0.9 },
  },
  wheel: {
    eye: [2.5, 0.42, 2.3],
    look: [0.66, 0.37, 0.8],
    focus: [0.74, 0.34, 0.82],
    fov: 18,
    drift: [-0.12, 0.014, -0.06],
    range: 0.5,
    blur: 0.75,
    steer: -0.42,
    lamps: [
      box({ at: [2.1, 3.0, 0.4], aim: [0.5, 0.4, 0.7], w: 3.8, h: 0.9, power: 15 }, 0.12),
      card(3.8, 0.7, 3.4, 1.4, 2.2, 1.6),
      box({ at: [4.0, 1.1, -0.9], aim: [0.7, 0.4, 0.8], w: 0.3, h: 2.8, power: 26, color: COOL }, 0.3),
      null,
      horizon(-4.4, -3.6, 0.3),
      null,
    ],
    fill: NIGHT,
    picture: { haze: 0.5 },
  },
  roofline: {
    eye: [2.5, 1.66, -3.2],
    look: [0.0, 1.03, -0.12],
    focus: [0.35, 1.25, -0.6],
    fov: 18,
    drift: [-0.18, 0.02, 0.05],
    range: 1.2,
    blur: 0.55,
    lamps: [
      box({ at: [0.4, 3.4, 1.8], aim: [0, 1.1, 0], w: 0.5, h: 6.2, power: 18 }, 0.3),
      box({ at: [3.8, 2.0, -1.6], aim: [0, 0.9, -0.4], w: 2.2, h: 0.5, power: 9 }, 0.3),
      null,
      null,
      horizon(-2.6, 6, 0.3, 1.0),
      box({ at: [-3.4, 1.4, -2.8], aim: [0, 0.9, -0.6], w: 0.35, h: 3.2, power: 12, color: COOL }, 0.25),
    ],
    fill: NIGHT,
    picture: { haze: 0.6 },
  },
  headlight: {
    eye: [1.42, 0.76, 2.95],
    look: [0.36, 0.66, 1.1],
    focus: [0.45, 0.67, 1.24],
    fov: 18,
    drift: [-0.09, 0, -0.08],
    range: 0.45,
    blur: 0.7,
    lamps: [
      box({ at: [0.5, 2.8, 1.5], aim: [0.2, 0.6, 0.8], w: 3.2, h: 0.8, power: 10 }, 0.2),
      card(3.0, 0.4, 3.6, 1.0, 2.2, 1.2),
      box({ at: [3.5, 1.1, 0.3], aim: [0.4, 0.7, 1.1], w: 0.3, h: 2.6, power: 16, color: COOL }, 0.35),
      null,
      horizon(-4.6, -2.8, 0.28),
      null,
    ],
    fill: NIGHT,
    picture: { haze: 0.5, bloom: 0.2, flare: 0.3 },
  },
  badge: {
    eye: [-0.62, 0.95, 3.05],
    look: [-0.02, 0.73, 1.1],
    focus: [0, 0.79, 1.17],
    fov: 13,
    drift: [0.14, -0.01, 0],
    range: 0.35,
    blur: 0.6,
    lamps: [
      box({ at: [-0.6, 3.0, 1.7], aim: [0, 0.7, 1], w: 3.4, h: 0.6, power: 16 }, 0.2),
      card(-2.6, 0.9, 3.9, 1.1, 2.0, 1.4, WARM),
      box({ at: [3.2, 1.1, 1.3], aim: [0, 0.7, 1.1], w: 0.35, h: 2.4, power: 12, color: COOL }, 0.3),
      null,
      horizon(1.5, -5, 0.24, 1.2),
      null,
    ],
    fill: NIGHT,
    picture: { haze: 0.4 },
  },
  hero: {
    eye: [3.7, 0.92, 5.5],
    look: [0.1, 0.62, 0.1],
    focus: [0.5, 0.65, 1.1],
    fov: 20.5,
    drift: [-0.1, 0.006, 0.03],
    range: 3,
    blur: 0.25,
    steer: -0.45,
    lamps: [
      box({ at: [0.2, 3.5, 0.2], aim: [0, 0, 0.2], w: 2.4, h: 5.6, power: 12 }, 0.24),
      card(5.0, 1.0, 5.2, 2.6, 1.4, 1.8),
      // A long low strip for the line along its flank.
      box({ at: [4.6, 1.0, -1.4], aim: [0.4, 0.6, 0], w: 5.4, h: 0.34, power: 13, color: COOL }, 0.2),
      box({ at: [-3.6, 1.5, 2.6], aim: [0, 0.6, 0.6], w: 0.8, h: 2.4, power: 8, color: WARM }, 0.3),
      horizon(-3.6, -6.2, 0.34, 0.9, 6.5),
      null,
    ],
    fill: NIGHT,
    picture: { haze: 0.8 },
  },
  door: {
    eye: [5.3, 1.12, 3.9],
    look: [0.95, 1.0, 0.75],
    focus: [0.95, 0.95, 0.8],
    fov: 27.5,
    drift: [-0.07, 0.004, -0.06],
    range: 2.6,
    blur: 0.4,
    steer: -0.2,
    lamps: [
      box({ at: [0.5, 3.4, 0.3], aim: [0.3, 0.4, 0.3], w: 2.6, h: 5.2, power: 12 }, 0.26),
      card(5.2, 1.0, 4.6, 2.4, 1.4, 1.6),
      box({ at: [4.6, 0.9, -1.8], aim: [0.4, 0.6, 0], w: 5.0, h: 0.3, power: 13, color: COOL }, 0.2),
      // What nobody ordered: a light for a white glove, should there be one.
      box({ at: [3.4, 2.9, 3.0], aim: [1.4, 1.0, 1.2], w: 1.1, h: 1.1, power: 9 }, 0.9),
      horizon(-4.4, -3.2, 0.34, 0.9, 7),
      null,
    ],
    fill: NIGHT,
    picture: { haze: 0.7 },
  },
};

/** A beauty shot from which an arm has just come out: the operator has flinched. Room for a wave, light on who waves. */
const CAUGHT: Shot = {
  ...VOID.hero,
  eye: [4.35, 1.05, 6.05],
  look: [0.42, 0.95, 0.2],
  focus: [0.7, 0.9, 1.1],
  fov: 25.5,
  drift: [-0.05, 0.004, 0],
  range: 4,
  lamps: [
    VOID.hero.lamps![0],
    card(5.0, 1.2, 5.6, 2.8, 1.8, 5.4),
    VOID.hero.lamps![2],
    box({ at: [3.6, 3.1, 3.9], aim: [1.0, 1.1, 1.2], w: 1.3, h: 1.1, power: 10 }, 0.9),
    VOID.hero.lamps![4],
    null,
  ],
};

/**
 * The same black room some other day, and it was never asleep: for a talk with somebody who is not there.
 * Nearer, with light in its eyes, room over either door for a hand, and a line's worth of floor below.
 */
const AWAKE: Shot = {
  ...CAUGHT,
  look: [0.16, 0.87, 0.2],
  fov: 20.4,
  drift: [-0.03, 0.003, 0],
  lamps: [CAUGHT.lamps![0], { ...card(5.0, 1.2, 5.6, 2.8, 1.8, 6), spill: 0.62 }, ...CAUGHT.lamps!.slice(2)],
};

/** The angles that are there in the void and on the set, each its own way. */
const BOTH = ['hero', 'door'] as const;

/** The room once the work lights are on: grey from overhead, a little back from the boards. */
const WORK: Shot['fill'] = [0x767e8c, 0x505664, 0x2a241e, 1.05];
/**
 * The lamps as they really stand on the set (scenery.ts has the things themselves): the big box
 * overhead, a wash on the canvas, the soft one to the car's left, the hard one to its right, and the
 * two on the girder.
 */
const RIG = (car = 1): readonly (Lamp | null)[] => [
  lamp({ at: [TOP_BOX.x, TOP_BOX.y, TOP_BOX.z], aim: [TOP_BOX.x, 0, TOP_BOX.z], w: TOP_BOX.w, h: TOP_BOX.d, power: 8 * car, soft: 0.2, spill: 0.34 }),
  lamp({ at: [0, 5.2, -3.4], aim: [0, 2.4, -6.3], w: 11, h: 0.5, color: 0xfff0d8, power: 5.2, soft: 0.5, spill: 1.5 }),
  lamp({ at: [4.3, 2.2, 1.72], aim: [0, 0.75, 0.15], w: 1.25, h: 1.85, color: 0xfff4e4, power: 7 * car, soft: 0.2, spill: 0.75 }),
  lamp({ at: [-3.3, 2.42, 1.65], aim: [0.2, 0.6, 0.3], w: 0.42, h: 0.42, color: 0xffcf94, power: 20 * car, soft: 0.4, spill: 1.5 }),
  null,
  lamp({ at: [2.5, 6.4, 8.2], aim: [0, 0.6, 0], w: 5, h: 0.8, color: 0xdfe8ff, power: 6, soft: 0.6, spill: 0.95 }),
];

const ON_SET: Record<string, Shot> = {
  wide: {
    eye: [2.5, 1.5, 11.6],
    look: [0.1, 2.3, -1],
    focus: [0, 0.7, 0.8],
    fov: 34.5,
    drift: [-0.06, 0.01, -0.1],
    range: 5,
    blur: 0.35,
    lamps: RIG(),
    fill: WORK,
    picture: { haze: 0.12, smoke: 0.02, vignette: 0.3, saturation: 1.12, contrast: 1.02, bloom: 0.14 },
  },
  hero: {
    eye: [4.5, 0.95, 4.85],
    look: [0.12, 0.82, 0.1],
    focus: [0.6, 0.65, 1.0],
    fov: 23.5,
    drift: [-0.1, 0.006, 0.03],
    range: 2.2,
    blur: 0.6,
    steer: -0.2,
    lamps: RIG(),
    fill: WORK,
    picture: { haze: 0.12, smoke: 0.02, vignette: 0.32, saturation: 1.12, contrast: 1.03, bloom: 0.14 },
  },
  door: {
    eye: [5.3, 1.25, 3.7],
    look: [0.85, 1.0, 0.85],
    focus: [0.95, 1.0, 0.7],
    fov: 24,
    drift: [-0.06, 0.0, -0.06],
    range: 2.2,
    blur: 0.6,
    // (The last lamp is the moon's own bounce, on the glove.)
    lamps: [...RIG().slice(0, 5), lamp({ at: [2.7, 2.9, 3.4], aim: [0.9, 1.0, 2.3], w: 0.9, h: 0.9, color: 0xb9d2ff, power: 7, soft: 0.6, spill: 1 })],
    fill: WORK,
    picture: { haze: 0.14, smoke: 0.02, dust: 0.045, vignette: 0.4, saturation: 1.1 },
  },
  hands: {
    eye: [1.0, 1.95, 5.2],
    look: [0.03, 0.84, 1.0],
    focus: [0, 0.9, 1.5],
    fov: 21,
    drift: [-0.05, 0.0, -0.1],
    range: 1.1,
    blur: 0.7,
    lamps: RIG(),
    fill: WORK,
    picture: { haze: 0.1, smoke: 0.02, vignette: 0.36, saturation: 1.14, bloom: 0.14 },
  },
  director: {
    eye: [2.45, 1.72, 8.0],
    look: [1.12, 0.98, 0],
    focus: [0.6, 0.8, 1.6],
    fov: 27,
    drift: [-0.1, 0.0, 0.0],
    range: 5.6,
    blur: 0.45,
    lamps: RIG(),
    fill: WORK,
    picture: { haze: 0.12, smoke: 0.02, vignette: 0.34, saturation: 1.12, bloom: 0.14 },
  },
  finale: {
    eye: [1.25, 2.75, 7.0],
    look: [0.0, -0.35, -1.6],
    focus: [0, 0.5, -0.5],
    fov: 36,
    drift: [0, 0.1, -0.1],
    roll: 0.05,
    range: 60,
    blur: 0,
    lamps: [...RIG(0.35).slice(0, 5), lamp({ at: [-1.5, 5.5, 11], aim: [0, 0.4, -2], w: 9, h: 4, color: 0xffe0c8, power: 1.5, soft: 0.8, spill: 1 })],
    fill: [0x8196c8, 0x94879e, 0x443a48, 0.8],
    picture: { haze: 0, vignette: 0.26, saturation: 1.16, contrast: 1.03, bloom: 0.16, exposure: 1.02 },
  },
};

/** The film it is shot on. */
const LOOK: Readonly<Exposure> = { ...EXPOSURE, haze: 0.4, vignette: 0.4, grain: 0.09, contrast: 1.08, saturation: 1.16 };

/** How the lights stutter before they are all on: when (s), and how far up (0 … 1). */
const STUTTER: readonly (readonly [number, number])[] = [[0, 0.1], [0.07, 1.25], [0.13, 0], [0.24, 0.9], [0.29, 0.05], [0.44, 0.7], [0.5, 0.2], [0.58, 1]];

export class AdvertSet implements StageSet {
  readonly root = new THREE.Group();
  readonly shots: Record<string, Shot> = { ...VOID, caught: AWAKE };
  readonly exposure = LOOK;
  readonly directs = false;
  readonly scenery: Scenery;
  readonly backdrop: Backdrop;
  readonly sky: Sky;
  readonly dust: Dust;
  readonly also: readonly THREE.Object3D[];
  /** Seconds since each thing began; −1: it has not. */
  private sweep = -1;
  private lit = -1;
  private woken = -1;
  private beam = -1;
  private beamEnds = -1;
  private fall = -1;
  private stirred = -1;
  private revealed = false;
  private framing = '';
  private slide = 0;
  private tilt = 0;
  private readonly done = new Set<string>();

  /** The set, built a few milliseconds at a time. */
  static *built(lot: Backlot): Slices<AdvertSet> {
    return new AdvertSet(lot, yield* Scenery.built(lot.material));
  }

  private constructor(private readonly lot: Backlot, scenery: Scenery) {
    this.root.name = 'advert';
    this.scenery = scenery;
    this.backdrop = new Backdrop(lot.light, STAGE);
    this.sky = new Sky(lot.light);
    this.dust = new Dust(lot.light);
    this.root.add(this.scenery.mesh, this.backdrop.mesh);
    this.also = [this.sky.mesh, this.dust.points];
    this.scenery.onHit = (hard) => {
      lot.camera.shake += hard;
      lot.noise('thud', hard);
    };
  }

  enter(): void {
    const { lot } = this;
    this.sweep = this.lit = this.woken = this.beam = this.beamEnds = this.fall = this.stirred = -1;
    this.slide = this.tilt = 0;
    this.done.clear();
    lot.camera.chase.set(0, 0, 0);
    lot.camera.shake = 0;
    lot.hero.face.asleep = 1;
    lot.hero.face.beams = 0;
    lot.floor.uFloorKind.value = 0;
    lot.dim.fill(1);
    lot.light.uBeamLight.value.setRGB(0, 0, 0);
    lot.light.uDawnLight.value.setRGB(0, 0, 0);
    lot.light.uDawnDir.value.set(-0.62, 0.2, -0.76).normalize();
    this.dust.uMuch.value = 0;
    this.sky.uDay.value = 0;
    this.scenery.reset();
    this.scenery.stands(lot.floor);
    this.backdrop.hang();
    lot.world.add(...this.also);
    this.reveal(false);
  }

  leave(): void {
    const { light } = this.lot;
    this.sky.mesh.removeFromParent();
    this.dust.points.removeFromParent();
    light.uBeamLight.value.setRGB(0, 0, 0);
    light.uDawnLight.value.setRGB(0, 0, 0);
  }

  /** The void, or what the void really was. */
  private reveal(on: boolean): void {
    this.revealed = on;
    this.lot.floor.uReveal.value = on ? 1 : 0;
    this.scenery.mesh.visible = this.backdrop.mesh.visible = on;
    this.sky.mesh.visible = this.dust.points.visible = false;
    Object.assign(this.shots, VOID, ON_SET);
    if (!on) for (const name of BOTH) this.shots[name] = VOID[name];
  }

  onShot(name: string): void {
    const { lot } = this;
    this.framing = name;
    if (name === 'headlight') this.lit = 0;
    else if (name === 'badge' || (name in VOID && name in ON_SET && !this.revealed)) this.lit = 99;
    else if (name === 'caught') this.rouse();
    if (name !== 'silhouette') this.sweep = -1;
    // Called for before the lights have gone up: then up they go.
    if (name in ON_SET && !(name in VOID) && !this.revealed) this.cue('lightsOn');
    // The beam has done what it came for once the camera looks elsewhere.
    if (this.beam >= 0 && this.beamEnds < 0 && name !== 'door' && name !== 'wide') this.beamEnds = 0;
    this.scenery.catLook = name === 'director' ? 0.5 : name === 'finale' ? -0.2 : 0.25;
    lot.light.uCarShade.value = 1;
  }

  cue(name: string): void {
    if (name === 'sweep') this.sweep = 0;
    else if (name === 'flicker' || name === 'lightsOn') {
      this.woken = name === 'flicker' ? 0 : 1;
      this.lit = -1;
      this.sweep = -1;
      this.reveal(true);
      this.lot.noise('lights', 1);
    } else if (name === 'moonbeam') {
      if (!this.revealed) this.cue('lightsOn');
      this.beam = 0;
      this.beamEnds = -1;
      this.dust.points.visible = true;
    } else if (name === 'collapse') {
      if (!this.revealed) this.cue('lightsOn');
      this.fall = 0;
      if (this.beam >= 0 && this.beamEnds < 0) this.beamEnds = 0;
    } else if (name === 'knock') this.scenery.knock();
  }

  update(dt: number): void {
    const { lot } = this;
    const { face } = lot.hero;
    if (this.sweep >= 0) {
      this.sweep += dt;
      this.hoop(this.sweep);
    }
    if (this.stirred >= 0 || (!this.revealed && (lot.directed?.arms ?? 0) > 0.5)) this.stir(dt);
    else if (this.lit >= 0) {
      this.lit += dt;
      // A filament: it glows, thinks about it, and is on.
      const t = this.lit - 0.35;
      face.beams = t < 0 ? 0 : t < 0.5 ? 0.25 * easeOut(t / 0.5) : 0.25 + 0.95 * easeOut((t - 0.5) / 0.5);
      // (Was that a blink? Surprises are sold separately.)
      if (this.lit > 2.35 && this.lit < 90) this.once('wink', () => face.startle());
    }
    if (this.woken >= 0) this.wake(dt);
    const dims = this.beam >= 0 ? this.moon(dt) : 1;
    let level = this.woken >= 0 && this.woken < 0.62 ? stutter(this.woken) : 1;
    // Work lights hum: you only notice when it is quiet.
    if (this.revealed) level *= 1 + 0.012 * Math.sin(lot.time * 47) * Math.sin(lot.time * 3.1);
    for (let i = 0; i < LAMPS; i++) lot.dim[i] = level * dims;
    if (this.framing === 'door' && this.revealed) lot.dim[5] = this.beam >= 0 ? easeOut(this.beam - 0.4) : 0;
    lot.room = this.revealed ? (0.35 + 0.65 * level) * (0.2 + 0.8 * dims) : 1;
    if (this.fall >= 0) this.collapse(dt);
    if (this.revealed) {
      this.scenery.wind = Math.min(1, this.scenery.wind + dt * 0.4);
      this.watchKnock();
      this.scenery.update(dt);
      this.backdrop.update(dt);
    }
  }

  private once(what: string, f: () => void): void {
    if (this.done.has(what)) return;
    this.done.add(what);
    f();
  }

  /** Awake, and has been for some time: no start, and nobody behind the camera to give one. */
  private rouse(): void {
    const { face } = this.lot.hero;
    this.stirred = 60;
    this.done.add('awake').add('caught');
    this.lit = -1;
    face.asleep = face.beams = 0;
  }

  /** An arm, in the middle of a perfectly good commercial. Two lamps look to see whose it is. */
  private stir(dt: number): void {
    const { lot } = this;
    const { face } = lot.hero;
    this.stirred = Math.max(0, this.stirred) + dt;
    const t = this.stirred;
    this.lit = -1;
    face.beams = Math.max(0, 1.2 - t * 7);
    face.asleep = t < 0.14 ? 1 : Math.max(0, 1 - (t - 0.14) / 0.12);
    if (t > 0.16) this.once('awake', () => face.startle());
    if (t > 0.1 && !this.revealed) {
      this.once('caught', () => {
        lot.camera.shake += 0.7;
        if (this.framing !== 'door') lot.camera.go(CAUGHT, 0.45, LOOK);
      });
    }
  }

  /** The lights go up, and somebody is at home in there after all. */
  private wake(dt: number): void {
    const { face } = this.lot.hero;
    this.woken += dt;
    const t = this.woken;
    // (Unless an arm of its own has had it out of bed before: then it only looks round.)
    if (this.stirred < 0) {
      face.beams = Math.max(0, 1.2 - t * 5);
      face.asleep = t < 0.72 ? 1 : Math.max(0, 1 - (t - 0.72) / 0.16);
      if (t > 0.74) this.once('awake', () => face.startle());
    }
    if (t > 1.15) this.once('awake2', () => face.startle());
  }

  /** The beam comes up while everything else goes down, and later the other way round. @returns the lamps' level. */
  private moon(dt: number): number {
    const { light } = this.lot;
    this.beam += dt;
    if (this.beamEnds >= 0) this.beamEnds += dt;
    const up = easeOut((this.beam - 0.15) / 1.1);
    const out = this.beamEnds < 0 ? 0 : ease(this.beamEnds / 2.4);
    light.beam(from.set(1.5, 9.2, -2.9), to.set(0.62, 0, 0.55), 0.95);
    const k = 3.4 * up * (1 - 0.86 * out);
    light.uBeamLight.value.setRGB(0.5 * k, 0.78 * k, 1.35 * k);
    this.dust.uMuch.value = up * (1 - 0.7 * out);
    if (this.fall >= 0) {
      const gone = Math.max(0, 1 - this.fall / 1.2);
      light.uBeamLight.value.multiplyScalar(gone);
      this.dust.uMuch.value *= gone;
    }
    return 1 - 0.86 * ease(this.beam / 0.8) * (1 - out);
  }

  /** The car knocks on the scenery; the scenery answers. */
  private watchKnock(): void {
    const a = this.lot.directed;
    if (a?.gesture === 'knock') {
      const beat = Math.floor((a.gestureTime / Math.max(a.gestureLength, 0.6)) * 5);
      this.once(`knock${beat}`, () => {
        if (beat > 0 && beat < 4) this.scenery.knock(0.5 + 0.3 * beat);
      });
    } else if (this.done.size > 6) for (let i = 0; i < 6; i++) this.done.delete(`knock${i}`);
  }

  /** Everything that was holding something up stops. Times from the first creak. */
  private collapse(dt: number): void {
    const { lot, scenery } = this;
    const { stance, platform } = lot;
    this.fall += dt;
    const t = this.fall;
    const at = (when: number, what: string, f: () => void) => {
      if (t >= when) this.once(what, f);
    };
    at(0, 'pine', () => scenery.push('pine', 0.5));
    at(0.62, 'lampL', () => scenery.push('lampL', 0.9));
    at(0.95, 'flatL', () => scenery.push('flatL', 0.42));
    at(1.2, 'ropes', () => {
      this.backdrop.drop(-1, 0.85);
      lot.noise('ropes', 1);
    });
    at(1.35, 'flatLB', () => scenery.push('flatLB', 0.42));
    at(1.75, 'flatRB', () => scenery.push('flatRB', 0.42));
    at(1.85, 'batten', () => (scenery.battenLoose = true));
    at(2.0, 'flatR', () => scenery.push('flatR', 0.42));
    at(2.15, 'box', () => {
      scenery.snap();
      lot.noise('chain', 1);
    });
    at(2.5, 'pineB', () => scenery.push('pineB', 0.4));
    at(2.9, 'ladder', () => scenery.push('ladder', 0.5));
    at(3.3, 'pineC', () => scenery.push('pineC', 0.4));
    at(3.6, 'lampR', () => scenery.push('lampR', 0.4));
    // The lamp that was hit goes out; the others follow with the cables.
    lot.dim[3] *= t < 0.95 ? 1 : 0;
    const power = t < 1.9 ? 1 : t < 2.05 ? 0.2 : t < 2.12 ? 0.9 : Math.max(0, 1 - (t - 2.12) * 4);
    for (const i of [0, 1, 2]) lot.dim[i] *= power;
    // (The last one comes back as what the whole sky throws at a car's face.)
    lot.dim[5] *= Math.max(power, ease((t - 2.4) / 0.8));
    // Morning, through the gap.
    const day = ease((t - 0.8) / 1.5);
    this.sky.mesh.visible = t > 0.7;
    this.sky.uDay.value = Math.min(1, Math.max(0, (t - 0.8) / 0.35));
    lot.light.uDawnLight.value.setRGB(1.0 * day, 0.63 * day, 0.4 * day).multiplyScalar(2.6);
    lot.room = lot.room * (1 - day) + day * 1.1;
    // The floor goes: the far side first, and slowly, since that is worse.
    if (t > 2.3) {
      const k = Math.min(1, (t - 2.3) / 3.4);
      const goal = 0.47 * k * k * (3 - 2 * k);
      this.tilt = goal + 0.012 * Math.sin((t - 2.3) * 7) * Math.exp(-(t - 2.3) * 0.7);
      platform.position.set(0, 0, 5.5);
      platform.quaternion.setFromAxisAngle(X, -this.tilt);
      platform.position.sub(from.set(0, 0, 5.5).applyQuaternion(platform.quaternion));
      this.backdrop.down.set(0, -9.8 * Math.cos(this.tilt), -9.8 * Math.sin(this.tilt));
      // Wheels one way, car the other.
      const grip = 0.9;
      const a = -9.8 * Math.sin(this.tilt) * 0.86 + grip * (1 + 0.7 * Math.sin(t * 5));
      this.slide = Math.min(0, this.slide + a * dt);
      stance.speed = this.slide;
      stance.throttle = 1;
      stance.at.z += this.slide * dt;
      stance.yaw = 0.09 * Math.sin((t - 2.3) * 2.1) * Math.min(1, (t - 2.3) / 1.2);
      stance.steer = 0.7 * Math.sin((t - 2.3) * 5.2);
      if (stance.at.z < -STAGE.z - 0.2) {
        stance.fall += 9.8 * dt;
        stance.at.y -= stance.fall * dt;
        stance.air = 0.01;
      }
      lot.camera.shake = Math.max(lot.camera.shake, 0.16);
      scenery.tilt = this.tilt;
      platform.updateMatrix();
      lot.camera.chase.set(0, stance.at.y, stance.at.z).applyMatrix4(platform.matrix);
      lot.camera.chase.y *= 0.8;
    }
  }

  dispose(): void {
    this.scenery.dispose();
    this.backdrop.dispose();
    this.sky.dispose();
    this.dust.dispose();
  }

  /** A tunnel's worth of light, run over the car from its tail to its nose; then the big box fades up. */
  private hoop(t: number): void {
    const lamps = this.lot.camera.light.lamps;
    const k = Math.min(1, t / 2.5);
    const z = -3.4 + 7.4 * (k * k * (3 - 2 * k));
    const on = Math.sin(Math.PI * Math.min(1, Math.max(0, k))) ** 0.6;
    lamps[HOOP].set(lamp({ at: [0, 2.7, z], aim: [0, 0, z], w: 6.4, h: 0.22, power: 20 * on, soft: 0.35, spill: 0.16 }));
    lamps[HOOP + 1].set(lamp({ at: [3.3, 1.2, z], aim: [0, 1.2, z], w: 0.22, h: 3.0, power: 20 * on, soft: 0.35, spill: 0.16 }));
    lamps[HOOP + 2].set(lamp({ at: [-3.3, 1.2, z], aim: [0, 1.2, z], w: 0.22, h: 3.0, power: 20 * on, soft: 0.35, spill: 0.16 }));
    const up = easeOut((t - 1.3) / 1.7);
    lamps[0].set(up > 0 ? lamp({ at: [0, 3.7, 0], aim: [0, 0, 0], w: 2.4, h: 5.6, power: 12 * up, soft: 0.25, spill: 0.22 }) : null);
  }
}

function stutter(t: number): number {
  let level = 1;
  for (const [when, k] of STUTTER) if (t >= when) level = k;
  return level;
}

const X = new THREE.Vector3(1, 0, 0);
const from = new THREE.Vector3();
const to = new THREE.Vector3();
