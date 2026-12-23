/**
 * The garage: a warm workshop where the car tries things on.
 *
 * It stands on a turntable that brings round whichever side is being talked about; behind it hang the
 * hats (less the one it is wearing), the gloves are pegged out to dry, the wheels lean on the wall,
 * and the tools have beautifully painted outlines that are not their size. The car directs itself
 * here: it looks at what it is given, and it has opinions.
 */
import * as THREE from 'three';
import { DEFAULT_LOADOUT, type CosmeticSlot, type EyesId, type GlovesId, type HatId, type Loadout, type PaintId, type WheelsId } from '../contracts/cosmetics';
import type { FaceMood, HeroGesture } from '../contracts/story';
import { type Slices, capsule, smin } from '../character/clay';
import { EYES } from '../character/hero/eyewear';
import { HATS } from '../character/hero/hats';
import { KIND, type Look, placed } from '../character/hero/mesh';
import { CarRig, riggedMesh } from '../character/hero/rig';
import { PAINTS } from '../character/hero/wardrobe';
import { buildWheel } from '../character/hero/wheels';
import { Kit, STUFF, glow } from './kit';
import type { Lamp } from './light';
import { type Exposure, EXPOSURE } from './picture';
import { flightCase, ladder } from './props';
import type { Backlot, StageSet } from './set';
import type { Shot } from './shots';
import { Dust } from './sky';
import { StudioTrail } from './trail';

const lamp = (o: Partial<Lamp> & Pick<Lamp, 'at' | 'aim' | 'w' | 'h'>): Lamp => ({ color: 0xfff1dc, power: 1, ...o });

/** The room (m): half its width, where its back wall is, how high it goes. */
const ROOM = { x: 5.6, back: -3.7, front: 7.5, h: 4.3 } as const;

const LIGHTS: readonly (Lamp | null)[] = [
  // A big shaded tube over the car; the window; a cool strip for the line along the flank; a card by the camera; the neon.
  lamp({ at: [0.2, 3.75, 0.7], aim: [0.1, 0, 0.2], w: 3.4, h: 2.0, power: 6.4, soft: 0.25, spill: 0.72 }),
  lamp({ at: [-5.3, 2.35, 0.5], aim: [0, 0.6, 0.4], w: 1.7, h: 1.5, color: 0xffc27a, power: 9, soft: 0.12, spill: 0.75 }),
  lamp({ at: [4.7, 1.7, 2.2], aim: [0, 0.7, 0], w: 0.5, h: 2.6, color: 0xdce9ff, power: 9, soft: 0.3, spill: 0.4 }),
  lamp({ at: [1.2, 3.1, 7.0], aim: [0, 0.8, 0], w: 3.2, h: 1.2, power: 2.6, soft: 0.6, spill: 1.1 }),
  null,
  lamp({ at: [0.2, 3.1, -3.45], aim: [0.2, 2.6, 0.5], w: 2.9, h: 0.42, color: 0xff6fa8, power: 2.6, soft: 0.5, spill: 0.8 }),
];
const FILL: Shot['fill'] = [0x8a8078, 0x72665c, 0x4a3a2c, 0.86];

const shot = (s: Omit<Shot, 'lamps' | 'fill'>): Shot => ({ lamps: LIGHTS, fill: FILL, ...s });

/** Which side of the car each framing wants to see (rad about up; 0 faces the camera's side of the room). */
const SIDE: Record<string, number> = {
  home: 0.42, paint: 0.62, gloves: 0.1, hat: 0.3, eyes: 0.12, wheels: 1.02,
  // (Away from the shelves, which have the left half of the screen, and past us: that is where trails go.)
  trail: -2.68,
};

const SHOTS: Record<string, Shot> = {
  home: shot({ eye: [0.9, 1.45, 7.2], look: [0, 1.22, 0], focus: [0, 0.8, 0.6], fov: 31, range: 3.5, blur: 0.5, hand: 0.25 }),
  paint: shot({ eye: [0.7, 1.2, 6.6], look: [0, 0.72, 0], focus: [0, 0.7, 0.8], fov: 23, range: 3, blur: 0.55, hand: 0.2 }),
  gloves: shot({ eye: [0.35, 1.35, 6.2], look: [0, 0.98, 0.8], focus: [0, 0.95, 1.4], fov: 25, range: 2.2, blur: 0.6, hand: 0.2 }),
  hat: shot({ eye: [0.7, 2.0, 6.1], look: [0, 1.42, 0], focus: [0, 1.4, 0], fov: 27, range: 2, blur: 0.6, hand: 0.2 }),
  eyes: shot({ eye: [0.3, 0.98, 5.0], look: [0, 0.74, 0.9], focus: [0, 0.7, 1.2], fov: 19, range: 1.4, blur: 0.65, hand: 0.2 }),
  wheels: shot({ eye: [0.4, 0.62, 5.4], look: [0, 0.52, 0], focus: [0, 0.4, 0.8], fov: 20, range: 2, blur: 0.6, hand: 0.2, steer: 0.35 }),
  trail: shot({ eye: [0.1, 1.55, 6.9], look: [0.1, 0.8, 0.2], focus: [0, 0.7, 1], fov: 26, range: 3, blur: 0.5, hand: 0.2 }),
};

/** The slots there is something to see of. */
const NOTICED = ['paint', 'gloves', 'hat', 'eyes', 'wheels', 'trail'] as const;

type Turn = readonly [HeroGesture | null, number, FaceMood, number];
/** What it thinks of things. Everything else it simply likes. */
const OPINIONS: Partial<Record<CosmeticSlot, Record<string, Turn>>> = {
  paint: {
    beige: ['coverEyes', 2.4, 'worried', 6], classic: ['thumbsUp', 1.6, 'happy', 2.4], chrome: ['inspect', 2.2, 'joy', 3.4], gold: ['flex', 2.2, 'smug', 4], cow: ['think', 2, 'surprised', 2.6],
    flames: ['flex', 2.2, 'angry', 2.6], racing: ['salute', 1.7, 'focus', 2.6], bubblegum: ['heart', 2.2, 'love', 3], cardboard: ['shrug', 1.8, 'sad', 3], galaxy: ['jazz', 2.2, 'joy', 3],
    midnight: ['shush', 1.8, 'smug', 3], taxi: ['point', 1.7, 'happy', 2.4], leopard: ['dance', 2.6, 'smug', 3.4], melon: ['think', 1.9, 'happy', 2.6], zebra: ['inspect', 2, 'surprised', 2.6], moonrock: ['stretch', 2.4, 'sleepy', 3],
  },
  gloves: {
    boxing: ['flex', 2.2, 'angry', 2.4], surgeon: ['inspect', 2, 'worried', 2.6], lobster: ['jazz', 2.2, 'surprised', 2.6], socks: ['offer', 2.4, 'joy', 3.4], paws: ['wave', 1.9, 'love', 3], gold: ['clap', 1.8, 'smug', 3],
    wool: ['heart', 2.6, 'love', 4], foam: ['point', 1.8, 'joy', 2.6], dish: ['thumbsUp', 1.6, 'happy', 2.2], oven: ['clap', 1.7, 'happy', 2.2], moon: ['inspect', 2.6, 'surprised', 3],
  },
  hat: {
    none: ['think', 1.6, 'sad', 2], cat: ['shush', 2.2, 'worried', 3.4], cow: ['shrug', 2.2, 'surprised', 3.4], crown: ['bow', 2, 'smug', 3.4], mayor: ['salute', 1.8, 'smug', 3], viking: ['flex', 2.1, 'angry', 2.6],
    tinfoil: ['shush', 2, 'worried', 3], party: ['dance', 2.8, 'joy', 3.4], siren: ['coverEyes', 1.8, 'surprised', 2.4], nest: ['shush', 2.2, 'love', 3], halo: ['shrug', 1.8, 'smug', 3], cone: ['think', 1.8, 'neutral', 2],
  },
  eyes: {
    sunglasses: ['thumbsUp', 1.8, 'smug', 3.4], monocle: ['bow', 1.9, 'smug', 3.4], googly: ['shrug', 1.8, 'surprised', 2.4], hearts: ['heart', 2.2, 'love', 3], reading: ['think', 2, 'focus', 2.8], sleepy: ['stretch', 2.4, 'sleepy', 3], lashes: ['wave', 1.8, 'love', 2.8],
    brows: ['think', 1.9, 'smug', 3], cinema: ['point', 1.7, 'joy', 2.6],
  },
  wheels: { donut: ['think', 2, 'love', 3], cookie: ['shush', 1.8, 'smug', 3], cheese: ['inspect', 1.8, 'surprised', 2.6], monster: ['flex', 2.3, 'angry', 3], gold: ['flex', 2.1, 'smug', 3], wagon: ['shrug', 1.8, 'neutral', 2], vinyl: ['dance', 2.6, 'joy', 3] },
  trail: { none: ['shrug', 1.5, 'neutral', 1.6], pizza: ['think', 1.8, 'love', 2.6], question: ['shrug', 2, 'surprised', 2.6], rainbow: ['jazz', 2, 'joy', 3] },
};
const LIKES: readonly Turn[] = [['clap', 1.7, 'happy', 2.4], ['thumbsUp', 1.6, 'happy', 2.4], ['jazz', 2, 'joy', 2.6], ['inspect', 2, 'happy', 2.6]];

const WALL_HATS = ['mayor', 'cowboy', 'chef', 'propeller', 'viking', 'crown', 'party', 'beret', 'cone', 'umbrella', 'tinfoil'] as const satisfies readonly HatId[];
const WALL_EYES = ['sunglasses', 'monocle', 'cinema', 'reading'] as const satisfies readonly EyesId[];
const WALL_WHEELS = ['standard', 'cheese', 'donut', 'cookie', 'wagon', 'vinyl', 'gold', 'melon'] as const satisfies readonly WheelsId[];
const LINE_GLOVES = ['white', 'dish', 'boxing', 'surgeon', 'gold', 'wool', 'paws', 'moon'] as const satisfies readonly GlovesId[];
const LINE_COLORS = [0xfff8ec, 0xffd23a, 0xc92f2a, 0x9fd8e6, 0xf2b23a, 0xfff3dc, 0xe9964a, 0xc4cbe6] as const;

const B = { room: 0, table: 1, pendant: 2, chair: 3, hats: 4, wheels: 16, eyes: 26, gloves: 58, cat: 72 } as const;
const ACROSS = Math.PI / 2;

/** Each peg's place on the wall. */
const hatAt = (i: number): readonly [number, number] => {
  const row = i < 6 ? 0 : 1;
  const k = row ? i - 6 : i;
  return [1.35 + k * 0.74 + (row ? 0.37 : 0), row ? 1.42 : 2.12];
};
/** Where along the line a glove hangs, and how low the line is there. */
const lineAt = (u: number, out: THREE.Vector3): THREE.Vector3 => out.set(-5.35 + 3.6 * u, 3.6 - 0.26 * Math.sin(Math.PI * u), -0.9 - 2.65 * u);

export class GarageSet implements StageSet {
  readonly root = new THREE.Group();
  readonly shots = SHOTS;
  readonly exposure: Readonly<Exposure> = { ...EXPOSURE, haze: 0.06, smoke: 0.02, dust: 0.035, bloom: 0.16, vignette: 0.34, grain: 0.08, saturation: 1.14, contrast: 1.03, warmth: 0, split: 0.16, flare: 0 };
  readonly directs = true;
  private readonly mesh: THREE.SkinnedMesh;
  private readonly rig = new CarRig();
  private readonly dust: Dust;
  private readonly trail = new StudioTrail();
  readonly also: readonly THREE.Object3D[];
  private framing = 'home';
  private yaw = 0.42;
  private turning = 0;
  private time = 0;
  private quiet = 0;
  private pendant = 0;
  private pendantRate = 0;
  private worn: Loadout = { ...DEFAULT_LOADOUT };
  private readonly queue: { at: number; f: () => void }[] = [];
  private liked = 0;

  /** The garage, built a few milliseconds at a time. */
  static *built(lot: Backlot): Slices<GarageSet> {
    return new GarageSet(lot, yield* build());
  }

  private constructor(private readonly lot: Backlot, geometry: THREE.BufferGeometry) {
    this.root.name = 'garage';
    this.mesh = riggedMesh('studio-garage', geometry, lot.material, this.rig);
    this.mesh.frustumCulled = false;
    this.dust = new Dust(lot.light, 160);
    this.root.add(this.mesh);
    this.also = [this.dust.points, this.trail.root];
  }

  enter(): void {
    const { lot } = this;
    this.time = this.quiet = this.turning = this.pendantRate = 0;
    this.pendant = 0.03;
    this.queue.length = 0;
    this.yaw = SIDE.home;
    this.framing = 'home';
    this.worn = { ...lot.hero.loadout };
    lot.hero.face.asleep = 0;
    lot.hero.face.beams = 0;
    lot.floor.uFloorKind.value = 1;
    lot.floor.uReveal.value = 1;
    lot.acting.arms = 1;
    lot.onSet.y = 1;
    lot.dim.fill(1);
    const s = lot.floor.uStands.value;
    const put = [[0, 0, 2.5, 0.35], [-3.75, 1.15, 0.75, 0.6], [-2.9, -3.3, 1.7, 0.7], [2.9, -3.5, 2.6, 0.5], [4.7, -1.5, 0.9, 0.7], [-5.0, -1.4, 0.9, 0.7], [4.6, 1.0, 0.8, 0.6]];
    s.forEach((q, i) => (put[i] ? q.set(put[i][0], put[i][1], put[i][2], put[i][3]) : q.set(0, 0, 1, 0)));
    // The afternoon comes in through the window and lies on the floor by the chair.
    lot.light.beam(from.set(-6.6, 3.15, 1.0), to.set(-2.2, 0, 0.35), 0.62);
    lot.light.uBeamLight.value.setRGB(2.4, 1.45, 0.72);
    lot.light.uDawnLight.value.setRGB(0, 0, 0);
    lot.world.add(...this.also);
    this.trail.clear();
    this.dust.points.visible = true;
    this.dust.uMuch.value = 0.6;
    this.after(0.5, () => this.perform(['wave', 1.8, 'happy', 2.6]));
  }

  leave(): void {
    const { lot } = this;
    lot.onSet.y = 0;
    lot.light.uBeamLight.value.setRGB(0, 0, 0);
    this.dust.points.removeFromParent();
    this.trail.root.removeFromParent();
  }

  onShot(name: string): void {
    if (name === this.framing) return;
    this.framing = name;
    this.quiet = 0;
    // It turns to show what this is about, and looks at it.
    const look: Record<string, Turn> = { gloves: ['jazz', 1.6, 'happy', 2], hat: ['think', 1.5, 'neutral', 1.5], eyes: [null, 0, 'surprised', 0.8], wheels: ['point', 1.5, 'happy', 2], trail: ['shrug', 1.4, 'happy', 1.6], paint: ['bow', 1.6, 'happy', 2] };
    if (look[name] && this.time > 1) this.after(0.35, () => this.perform(look[name]));
  }

  cue(name: string): void {
    // For the screens: somebody could not afford it; somebody bought it.
    if (name === 'poor') this.perform(['shrug', 1.6, 'sad', 2.2]);
    else if (name === 'bought') this.perform(['dance', 2.4, 'joy', 3]);
    else if (name === 'wave') this.perform(['wave', 1.8, 'happy', 2.4]);
  }

  update(dt: number): void {
    const { lot } = this;
    this.time += dt;
    this.quiet += dt;
    for (let i = this.queue.length - 1; i >= 0; i--) if (this.time >= this.queue[i].at) this.queue.splice(i, 1)[0].f();
    this.notice();
    // The turntable: to the side that is asked for, then a slow look round it.
    const about = SIDE[this.framing] ?? 0.4;
    const goal = about + (this.framing === 'paint' ? 0.75 : 0.16) * Math.sin(this.time * (this.framing === 'paint' ? 0.42 : 0.3));
    const pull = (goal - this.yaw) * 5.5 - this.turning * 4.2;
    this.turning += pull * dt;
    this.yaw += this.turning * dt;
    lot.stance.yaw = this.yaw;
    this.trail.much = this.framing === 'trail' ? 1 : 0;
    this.trail.update(dt, lot.hero, this.worn.trail);
    this.pose(dt);
  }

  private after(seconds: number, f: () => void): void {
    this.queue.push({ at: this.time + seconds, f });
  }

  private perform([gesture, seconds, mood, moodSeconds]: Turn): void {
    this.lot.act(gesture, seconds, mood, moodSeconds);
    this.quiet = 0;
  }

  /** Something has been put on it. */
  private notice(): void {
    const now = this.lot.hero.loadout;
    let news: (typeof NOTICED)[number] | null = null;
    for (const slot of NOTICED) {
      if (now[slot] === this.worn[slot]) continue;
      (this.worn as unknown as Record<string, string>)[slot] = now[slot];
      // Trying one thing on takes off what was tried before it: of two changes at once, the one the
      // shelf is about is the news.
      if (!news || slot === this.framing) news = slot;
    }
    if (!news) return;
    const id = now[news];
    // A look first, then the opinion.
    this.queue.length = 0;
    this.lot.act(null, 0, 'surprised', 0.35);
    const turn = OPINIONS[news]?.[id] ?? LIKES[this.liked++ % LIKES.length];
    this.after(news === 'paint' ? 0.45 : 0.28, () => this.perform(turn));
    if (news === 'paint' && id === 'beige') this.after(3.1, () => this.perform(['shrug', 2, 'sad', 4]));
    this.pendantRate += 0.35;
  }

  private pose(dt: number): void {
    const { rig, time: t } = this;
    rig.set(B.room, m.identity());
    rig.set(B.table, m.makeRotationY(this.yaw));
    this.pendantRate += (-this.pendant * 9.5 - this.pendantRate * 0.35) * dt;
    this.pendant += this.pendantRate * dt;
    rig.set(B.pendant, m.makeRotationZ(this.pendant + 0.012 * Math.sin(t * 0.8)).setPosition(3.9, ROOM.h, -0.6));
    rig.set(B.chair, placed(-3.75, 0, 1.15, 0.05 * Math.sin(t * 1.15) * (0.4 + 0.6 * Math.sin(t * 0.21) ** 2), 1.05));
    WALL_HATS.forEach((id, i) => {
      if (this.worn.hat === id) return rig.hide(B.hats + i);
      const [x, y] = hatAt(i);
      const k = id === 'umbrella' ? 0.52 : 0.62;
      rig.set(B.hats + i, placed(x, y, ROOM.back + 0.2, 0.42, (i * 1.7) % 0.7 - 0.35, 0, k));
    });
    WALL_WHEELS.forEach((id, i) => {
      if (this.worn.wheels === id) return rig.hide(B.wheels + i);
      rig.set(B.wheels + i, placed(1.0 + i * 0.6, 0.36, ROOM.back + 0.36, -0.2, -ACROSS, 0, 0.94));
    });
    WALL_EYES.forEach((id, i) => {
      if (this.worn.eyes === id) return rig.hide(B.eyes + i);
      rig.set(B.eyes + i, placed(-4.3 + i * 0.52 + (i > 1 ? 0.3 : 0), 1.09, ROOM.back + 0.52, -0.12, 0, 0, 0.5));
    });
    LINE_GLOVES.forEach((id, i) => {
      const u = 0.14 + (i / (LINE_GLOVES.length - 1)) * 0.78;
      lineAt(u, v);
      if (this.worn.gloves === id) return rig.hide(B.gloves + i);
      rig.set(B.gloves + i, placed(v.x, v.y, v.z, 0.05 * Math.sin(t * 1.4 + i), 0.62 + 0.12 * Math.sin(t * 0.9 + i * 2.1), 0.06 * Math.sin(t * 1.2 + i * 1.3)));
    });
    rig.flush();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.rig.dispose();
    this.dust.dispose();
    this.trail.dispose();
  }
}

const m = new THREE.Matrix4();
const v = new THREE.Vector3();
const from = new THREE.Vector3();
const to = new THREE.Vector3();

const cloth = (color: number, weave = 0): Look => ({ kind: KIND.cloth, color, param: weave });
const paint = (color: number, gloss = 0.3): Look => ({ color, gloss });

function* build(): Slices<THREE.BufferGeometry> {
  const k = new Kit();
  const { steel, black, timber, white, rubber, brass } = STUFF;
  const { x: X, back: Z, h: H, front: F } = ROOM;
  k.at(B.room);
  yield;

  // Walls: planks, painted green to the height of a wing and cream above it, by two people.
  const planks = 26;
  for (let i = 0; i < planks; i++) {
    const w = (2 * X) / planks;
    const x = -X + (i + 0.5) * w;
    const j = ((i * 7919) % 13) / 13 - 0.5;
    k.box(w - 0.008, 1.2, 0.05, x, 0.6, Z - 0.02 + j * 0.012, paint(mix(0x2f7a6d, j < 0 ? 0x24655a : 0x3a8a7b, Math.abs(j)), 0.28));
    k.box(w - 0.008, H - 1.24, 0.05, x, 1.24 + (H - 1.24) / 2, Z - 0.02 - j * 0.01, paint(mix(0xf0dcae, j < 0 ? 0xe2c992 : 0xf8e8c4, Math.abs(j)), 0.16));
  }
  k.box(2 * X, 0.07, 0.08, 0, 1.22, Z + 0.02, paint(0xb5382a, 0.3));
  k.box(2 * X, 0.14, 0.07, 0, 0.07, Z + 0.02, paint(0x1f4f47, 0.3));
  for (const s of [-1, 1]) for (let i = 0; i < 18; i++) {
    const w = (F - Z) / 18;
    const z = Z + (i + 0.5) * w;
    // (The window is in the left one.)
    const hole = s < 0 && z > -0.45 && z < 1.5;
    k.box(0.05, 1.2, w - 0.008, s * X, 0.6, z, paint(i % 3 ? 0x2f7a6d : 0x2a7064, 0.28));
    if (hole) k.box(0.05, 0.3, w - 0.008, s * X, 1.38, z, paint(0xf0dcae, 0.16)).box(0.05, H - 3.1, w - 0.008, s * X, 3.1 + (H - 3.1) / 2, z, paint(0xf0dcae, 0.16));
    else k.box(0.05, H - 1.24, w - 0.008, s * X, 1.24 + (H - 1.24) / 2, z, paint(i % 4 ? 0xf0dcae : 0xe6cf9b, 0.16));
  }
  k.box(2 * X, 0.05, F - Z, 0, H + 0.02, (F + Z) / 2, paint(0x6b4a30, 0.1));
  for (let i = 0; i < 6; i++) k.box(2 * X, 0.24, 0.16, 0, H - 0.12, Z + 1.0 + i * 1.75, paint(0x7c5636, 0.14));
  yield;

  // The window: four panes of late afternoon, and a cactus that has been given a glove.
  k.at(B.room, -X, 2.32, 0.5, ACROSS);
  k.card(1.9, 1.6, 0, 0, -0.06, glow(0xffc98a, 0.72));
  for (const x of [-0.97, 0, 0.97]) k.box(0.08, 1.66, 0.1, x, 0, 0.02, white);
  for (const y of [-0.8, 0.02, 0.8]) k.box(2.0, 0.08, 0.1, 0, y, 0.02, white);
  k.box(2.2, 0.05, 0.36, 0, -0.86, 0.2, white);
  k.turned([[0, 0], [0.1, 0], [0.135, 0.17], [0.15, 0.175], [0.15, 0.21], [0.12, 0.21], [0.11, 0.18], [0, 0.18]], 0.55, -0.83, 0.2, paint(0xc8643a), 16);
  k.rod([0.55, -0.68, 0.2], [0.55, -0.2, 0.2], 0.085, cloth(0x4a9a5c), 12);
  k.tube([[0.55, -0.5, 0.2], [0.72, -0.5, 0.2], [0.75, -0.42, 0.2], [0.75, -0.28, 0.2]], 0.05, cloth(0x4a9a5c), 9);
  glove(k, 0.75, -0.29, 0.2, 0.5, 0xfff6e6, Math.PI);
  yield;

  // The turntable: chequer plate in a ring of bulbs, and a crank nobody has to turn.
  k.at(B.table);
  k.turned([[1.86, 0], [1.86, 0.008], [1.84, 0.012], [1.76, 0.012], [1.75, 0.012], [0, 0.012]], 0, 0, 0, (x, _y, z, _nx, _ny, _nz, o) => {
    const r = Math.hypot(x, z);
    o.color = r > 1.755 ? 0xf0b429 : 0x4d535e;
    o.gloss = 0.46;
    o.metal = r > 1.755 ? 0 : 0.6;
  }, 72);
  for (let r = 0.35; r < 1.8; r += 0.29) {
    const n = Math.round(r * 17);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      k.box(0.13, 0.006, 0.022, Math.sin(a) * r, 0.014, Math.cos(a) * r, { color: 0x7a808c, gloss: 0.55, metal: 0.8 }, 0, a + (i % 2 ? 0.75 : -0.75), 0);
    }
  }
  k.at(B.room);
  k.m.lathe([[2.06, 0], [2.04, 0.03], [1.9, 0.03], [1.88, 0]].reverse() as [number, number][], 72, B.room, black);
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * 2 * Math.PI;
    k.turned([[0.03, 0], [0.026, 0.022], [0, 0.032]], Math.sin(a) * 1.97, 0.03, Math.cos(a) * 1.97, i % 2 ? glow(0xffd27a, 0.7) : glow(0xff8f6b, 0.6), 8);
  }
  yield;

  // The name of the place.
  k.at(B.room, 0.15, 3.36, Z + 0.1);
  k.box(3.5, 0.86, 0.06, 0, 0, 0, paint(0x1c2338, 0.4));
  k.text('OPEN ARMS', 0.4, 0.045, 0, 0.1, 0.08, glow(0xff6fa8, 1), 0, 0, 0, { tube: true });
  k.text('PAINT, WHEELS, HATS AND CUDDLES', 0.1, 0.017, 0, -0.27, 0.05, glow(0x7fe6ff, 0.8), 0, 0, 0, { tube: true });
  for (const s of [-1, 1]) k.cable([[s * 1.6, -0.3, 0.02], [s * 1.9, -0.55, 0.0], [s * 2.0, -1.2, -0.02]], 0.012, black);
  yield;

  // Pegs for the hats, a rail for the spectacles.
  for (let i = 0; i < WALL_HATS.length; i++) {
    const [x, y] = hatAt(i);
    k.at(B.room, x, y - 0.03, Z + 0.02);
    k.rod([0, 0, 0], [0, 0.02, 0.2], 0.022, brass, 8);
    k.turned([[0, -0.012], [0.05, -0.01], [0.055, 0], [0.05, 0.01], [0, 0.012]], 0, 0.02, 0.2, brass, 12, 0.42);
  }
  k.at(B.room, 3.2, 2.93, Z + 0.05);
  k.box(1.5, 0.24, 0.03, 0, 0, 0, paint(0x7c4a28, 0.25));
  k.text('ONE AT A TIME', 0.1, 0.02, 0, 0, 0.018, paint(0xfff3dc));
  yield;

  // The board of tools: whoever painted the outlines had seen tools, from close by.
  k.at(B.room, -3.0, 1.98, Z + 0.06);
  k.box(3.2, 1.34, 0.03, 0, 0, 0, paint(0xd8b27a, 0.14));
  for (const [x, y, w, h] of [[0, 0.69, 3.28, 0.06], [0, -0.69, 3.28, 0.06], [-1.62, 0, 0.06, 1.42], [1.62, 0, 0.06, 1.42]]) k.box(w, h, 0.06, x, y, 0.01, timber);
  const ink: Look = { color: 0x2a2320, gloss: 0.1 };
  const draw = (pts: [number, number][], x: number, y: number) => k.tube(pts.map(([px, py]) => [x + px, y + py, 0.02] as const), 0.011, ink, 4, { flatten: 0.2, caps: false });
  draw([[-0.05, -0.42], [-0.05, 0.12], [-0.3, 0.12], [-0.36, 0.2], [-0.3, 0.36], [0.2, 0.36], [0.3, 0.24], [0.2, 0.12], [0.06, 0.12], [0.06, -0.42], [-0.05, -0.42]], -1.1, 0.02);
  draw([[-0.07, -0.44], [-0.07, 0.1], [-0.19, 0.2], [-0.2, 0.36], [-0.1, 0.44], [-0.09, 0.28], [0.09, 0.28], [0.1, 0.44], [0.2, 0.36], [0.19, 0.2], [0.07, 0.1], [0.07, -0.44], [0, -0.5], [-0.07, -0.44]], -0.32, 0.02);
  draw([[-0.48, 0.1], [0.4, 0.22], [0.42, 0.1], [0.34, -0.02], [-0.44, -0.1], [-0.48, 0.1]], 0.62, 0.3);
  draw([[-0.5, 0.06], [-0.1, 0.06], [-0.06, 0.02], [0.42, 0.02], [0.5, 0], [0.42, -0.02], [-0.06, -0.02], [-0.1, -0.06], [-0.5, -0.06], [-0.5, 0.06]], 0.66, -0.24);
  // The tools themselves.
  k.rod([-1.1, -0.02, 0.05], [-1.1, 0.07, 0.05], 0.006, timber, 6).box(0.04, 0.018, 0.018, -1.1, 0.075, 0.05, steel);
  k.rod([-0.32, -0.03, 0.05], [-0.32, 0.06, 0.05], 0.006, steel, 6).turned([[0.006, 0], [0.014, 0.004], [0.014, 0.012], [0.006, 0.016]], -0.32, 0.065, 0.05, steel, 6, ACROSS);
  k.card(0.09, 0.02, 0.66, 0.33, 0.05, steel, 0, 0, 0, true).box(0.03, 0.025, 0.01, 0.72, 0.335, 0.05, paint(0xd33a2c));
  k.rod([0.58, -0.24, 0.05], [0.63, -0.24, 0.05], 0.008, paint(0xffc23d), 6).rod([0.63, -0.24, 0.05], [0.7, -0.24, 0.05], 0.003, steel, 4);
  k.text('TOOLS', 0.11, 0.022, -1.18, 0.55, 0.018, ink);
  k.text('(LIFE SIZE)', 0.08, 0.015, 0.62, -0.5, 0.018, ink);
  yield;

  // Under it a bench with drawers, a vice, a mug, and nothing that would fix a car.
  k.at(B.room, -3.0, 0, Z + 0.42);
  k.box(3.3, 0.08, 0.74, 0, 0.9, 0, timber);
  for (const x of [-1.55, 1.55]) k.box(0.1, 0.88, 0.62, x, 0.44, 0, timber);
  k.box(1.0, 0.78, 0.62, -0.95, 0.47, 0, paint(0xb5382a, 0.4));
  for (let i = 0; i < 3; i++) k.box(0.92, 0.22, 0.03, -0.95, 0.22 + i * 0.25, 0.32, paint(0xc94a38, 0.45)).box(0.24, 0.03, 0.03, -0.95, 0.24 + i * 0.25, 0.345, steel);
  k.text('PLASTERS', 0.07, 0.014, -0.95, 0.79, 0.337, white).text('MORE PLASTERS', 0.06, 0.012, -0.95, 0.54, 0.337, white).text('KEYS (WRONG)', 0.06, 0.012, -0.95, 0.29, 0.337, white);
  k.turned([[0, 0], [0.05, 0], [0.052, 0.1], [0.044, 0.1], [0.042, 0.02], [0, 0.02]], 0.1, 0.94, 0.12, paint(0x6cc5ff, 0.6), 14);
  k.turned([[0, 0], [0.3, 0], [0.33, 0.02], [0.33, 0.19], [0.3, 0.21], [0, 0.21]], 0.95, 0.46, 0.02, paint(0xffc23d, 0.4), 18);
  k.box(1.0, 0.04, 0.6, 0.95, 0.44, 0, timber);
  yield;

  // Paint, on a shelf by the window: every colour there is, and the other one.
  k.at(B.room, -X + 0.36, 0, -1.75, ACROSS);
  const cans: PaintId[] = ['cherry', 'mint', 'midnight', 'bubblegum', 'classic', 'taxi', 'racing', 'galaxy', 'gold'];
  for (const y of [0.42, 0.98]) k.box(2.3, 0.04, 0.4, 0, y, 0, timber);
  for (const x of [-1.12, 1.12]) k.box(0.05, 1.3, 0.38, x, 0.66, 0, timber);
  cans.forEach((id, i) => can(k, -0.92 + (i % 5) * 0.45, i < 5 ? 1.0 : 0.44, 0.02, PAINTS[id].base, i));
  can(k, 0.96, 0.44, 0.02, PAINTS.beige.base, 1);
  k.text('NO', 0.12, 0.028, 0.96, 0.6, 0.19, paint(0xd3202e));
  yield;

  // The line of gloves.
  k.at(B.room);
  const line: [number, number, number][] = [];
  for (let i = 0; i <= 16; i++) line.push(lineAt(i / 16, v).toArray() as [number, number, number]);
  k.tube(line, 0.008, { color: 0xf4efe2, gloss: 0.1 }, 5, { caps: false });
  for (const [i, id] of LINE_GLOVES.entries()) {
    k.at(B.gloves + i, 0, -0.04, 0);
    glove(k, 0, 0, 0, 0.92, LINE_COLORS[i], 0, id === 'wool' || id === 'paws' ? 1 : 0);
    k.box(0.02, 0.09, 0.03, -0.045, 0.01, 0, timber, 0, 0, 0.12).box(0.02, 0.09, 0.03, 0.055, 0.01, 0, timber, 0, 0, -0.1);
    yield;
  }
  yield;

  // The rocking chair, and what somebody is knitting in it: something with two sleeves.
  k.at(B.chair);
  const wood = paint(0x8a4f2a, 0.35);
  for (const x of [-0.27, 0.27]) {
    k.tube(Array.from({ length: 13 }, (_, i) => [x, 0.03 + 0.17 * ((i - 6) / 6) ** 2, -0.55 + i * 0.09] as const), 0.02, wood, 6);
    k.rod([x, 0.07, 0.25], [x, 0.66, 0.26], 0.02, wood, 7).rod([x, 0.07, -0.25], [x * 0.94, 1.28, -0.42], 0.022, wood, 7);
    k.box(0.06, 0.03, 0.56, x, 0.67, -0.02, wood);
  }
  k.box(0.6, 0.04, 0.54, 0, 0.42, 0, wood);
  for (let i = 0; i < 5; i++) k.rod([-0.2 + i * 0.1, 0.44, -0.27], [-0.18 + i * 0.09, 1.2, -0.4], 0.011, wood, 5);
  k.box(0.6, 0.12, 0.035, 0, 1.24, -0.41, wood, -0.15);
  k.m.sheet((a, b, o) => o.set((a - 0.5) * 0.52, 0.45 + 0.05 * Math.sin(Math.PI * a) * Math.sin(Math.PI * b), (b - 0.5) * 0.48), 8, 8, B.chair, cloth(0x6b4fa0, 4), { flip: true });
  const wool = [0xff6b57, 0xffc23d, 0x2fc4b2, 0x6cc5ff, 0xff9ac1, 0xfff3dc];
  // A sleeve hangs over the edge of the seat; it is quite long already.
  k.m.sheet((a, b, o) => {
    const s = b * 1.05;
    const over = Math.max(0, s - 0.34);
    o.set((a - 0.5) * 0.24 + 0.05, 0.515 - over + 0.012 * Math.sin(b * 19), -0.06 + Math.min(s, 0.34) + 0.02 * Math.sin(over * 9));
  }, 6, 42, B.chair, (_x, y, z, _nx, _ny, _nz, o) => {
    o.kind = KIND.cloth;
    o.param = 1;
    const s = z < 0.27 ? z + 0.06 : 0.34 + (0.515 - y);
    o.color = wool[((Math.floor(s * 9.5) % 6) + 6) % 6];
  }, { both: true, flip: true });
  k.rod([-0.12, 0.55, -0.12], [0.18, 0.6, 0.02], 0.007, steel, 5).rod([0.2, 0.55, -0.14], [-0.1, 0.61, 0.0], 0.007, steel, 5);
  k.m.stock(new THREE.SphereGeometry(0.1, 14, 10), B.chair, cloth(0xff6b57, 1), placed(-0.14, 0.57, 0.06));
  k.at(B.room);
  k.m.stock(new THREE.SphereGeometry(0.11, 14, 10), B.room, cloth(0x2fc4b2, 1), placed(-3.1, 0.11, 1.75));
  k.cable([[-3.1, 0.08, 1.75], [-3.2, 0.012, 1.95], [-3.5, 0.012, 1.85], [-3.55, 0.012, 1.6], [-3.62, 0.3, 1.35]], 0.007, cloth(0x2fc4b2));
  yield;

  // A board with the only number that matters here.
  k.at(B.room, 4.5, 0, -1.55, -1.05);
  ladder(k, 1.5);
  k.at(B.room, X - 0.06, 2.35, 0.2, -ACROSS);
  k.box(1.7, 0.95, 0.04, 0, 0, 0, paint(0x204a42, 0.2));
  k.text('DAYS WITHOUT', 0.13, 0.024, 0, 0.27, 0.024, paint(0xfff3dc)).text('A HIGH FIVE', 0.13, 0.024, 0, 0.08, 0.024, paint(0xfff3dc)).text('0', 0.28, 0.055, 0, -0.24, 0.024, paint(0xffc23d));
  yield;

  // A lamp on a cord, in the corner; it knows when something has been put on.
  k.at(B.pendant);
  k.rod([0, 0, 0], [0, -0.95, 0], 0.008, black, 5);
  k.turned([[0.05, -0.95], [0.34, -1.2], [0.35, -1.225], [0.325, -1.215], [0.05, -0.98]].reverse() as [number, number][], 0, 0, 0, paint(0xd33a2c, 0.6), 24);
  k.m.stock(new THREE.SphereGeometry(0.075, 14, 10), B.pendant, glow(0xffe2a8, 1), placed(0, -1.13, 0));

  k.at(B.room, 4.75, 0, 1.0, -0.9);
  flightCase(k, 1.1, 0.62, 0.7, 0, 'SPARE HILLS');
  k.at(B.room, 4.72, 0.62, 1.0, -0.6);
  for (let i = 0; i < 3; i++) k.m.lathe([[0.2, -0.09], [0.34, -0.09], [0.37, -0.05], [0.37, 0.05], [0.34, 0.09], [0.2, 0.09]], 20, B.room, rubber, k.placedAt(placed(0.02 * i, 0.1 + i * 0.19, 0.01 * i)));
  yield;

  // What can be worn, as it is worn.
  for (const [i, id] of WALL_HATS.entries()) {
    HATS[id].build(k.m, { base: B.hats + i, tip: B.hats + i, spin: B.hats + i }, 1);
    yield;
  }
  for (const [i, id] of WALL_WHEELS.entries()) {
    buildWheel(k.m, id, B.wheels + i);
    yield;
  }
  for (const [i, id] of WALL_EYES.entries()) {
    // (Built for the face's own bones; on the shelf all of a pair hangs on one.)
    const first = k.m.vertices;
    EYES[id].build?.(k.m, 1);
    for (let q = first * 4; q < k.m.si.length; q++) k.m.si[q] = B.eyes + i;
    yield;
  }
  yield;
  return k.build('studio-garage');
}

/** A glove hung up by its cuff, fingers down (or up: `turn`), `s` tall and about as wide. */
function glove(k: Kit, x: number, y: number, z: number, s: number, color: number, turn = 0, weave = -1): void {
  const f = (px: number, py: number, pz: number): number => {
    let d = capsule(px, py, pz * 1.25, 0, -0.17, 0, 0, -0.27, 0, 0.085);
    for (let i = 0; i < 4; i++) {
      const a = (i - 1.5) * 0.2;
      d = smin(d, capsule(px, py, pz * 1.1, (i - 1.5) * 0.052, -0.3, 0, (i - 1.5) * 0.052 + Math.sin(a) * 0.15, -0.3 - Math.cos(a) * (i === 0 || i === 3 ? 0.11 : 0.15), 0.01, 0.031), 0.02);
    }
    d = smin(d, capsule(px, py, pz * 1.1, 0.05, -0.17, 0, 0.17, -0.25, 0.02, 0.032), 0.03);
    return smin(d, capsule(px, py, pz * 1.3, 0, -0.02, 0, 0, -0.1, 0, 0.07), 0.03);
  };
  k.m.clay(f, { min: [-0.24, -0.56, -0.13], max: [0.27, 0.06, 0.13], cell: 0.034, aoReach: 0.1 }, k.bone, weave >= 0 ? cloth(color, weave) : { color, gloss: 0.3 }, k.placedAt(placed(x, y, z, 0, 0, turn, s)));
  k.m.lathe([[0.066, -0.055], [0.086, -0.05], [0.09, -0.035], [0.086, -0.018], [0.066, -0.012]], 14, k.bone, { color: mix(color, 0x20222c, 0.35), gloss: 0.3 }, k.placedAt(placed(x, y, z, 0, 0, turn, s, s, s * 0.8)));
}

/** A tin of paint with a lid to show the colour, and a run of it down the side. */
function can(k: Kit, x: number, y: number, z: number, color: number, i: number): void {
  k.turned([[0, 0], [0.155, 0], [0.16, 0.01], [0.16, 0.3], [0.168, 0.305], [0.168, 0.32], [0.14, 0.32], [0.138, 0.312], [0, 0.312]], x, y, z, STUFF.steel, 20);
  k.m.lathe([[0.1615, 0.05], [0.1625, 0.055], [0.1625, 0.245], [0.1615, 0.25]], 20, k.bone, { color, gloss: 0.5 }, k.placedAt(placed(x, y, z)));
  k.turned([[0.137, 0], [0.13, 0.008], [0, 0.01]], x, y + 0.31, z, { color, gloss: 0.8 }, 18);
  const a = 0.5 + i * 0.8;
  k.tube([[x + Math.sin(a) * 0.167, y + 0.32, z + Math.cos(a) * 0.167], [x + Math.sin(a) * 0.17, y + 0.24, z + Math.cos(a) * 0.17], [x + Math.sin(a) * 0.168, y + 0.13 + 0.03 * (i % 3), z + Math.cos(a) * 0.168]], [0.012, 0.014, 0.02], { color, gloss: 0.8 }, 6);
}

function mix(a: number, b: number, t: number): number {
  const c = (s: number) => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t);
  return (c(16) << 16) | (c(8) << 8) | c(0);
}
