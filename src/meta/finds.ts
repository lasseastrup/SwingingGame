/**
 * What there is to find in the city (VISION §5): twenty-four lost gloves, every one of them the left
 * one, waving from wherever they ended up; and billboards, which are paper, and in the way.
 *
 * A glove wants what everybody wants. It turns to the car as it comes by, waves harder the closer it
 * is, and is found by a high five. A billboard is found by going through it. The hole has arms.
 */
import type { GameEvent, Hand, PlayerSnapshot } from '../contracts/game';
import type { BurstKind } from '../contracts/systems';
import type { Vec3 } from '../contracts/world';
import { Rng, mixSeed } from '../core/rng';
import type { Slappable } from '../play/hands';
import { addScaled, copy, dist, dot, normalize, projectOnPlane, sub, v3 } from '../sim/vec';
import type { Piece, PieceMaker } from '../story/pieces';
import type { Places } from '../story/places';

export const GLOVES = 24;

export interface LostGlove {
  id: number;
  /** What it stands on, and which way it looks until somebody comes by. */
  point: Vec3;
  ahead: Vec3;
  colour: number;
  /** What the label says. */
  tag: string;
}

/** The labels of the lost property office. The first eight belong to where they are found. */
const TAGS: readonly string[] = [
  'Left glove. Found at the very top. So was the view.',
  'Left glove. Was waving to the crane driver. The crane driver was waving back.',
  'Left glove. Slightly damp.',
  'Left glove. Fed the pigeons. The pigeons ask after it.',
  'Left glove. The cows say it is not theirs.',
  'Left glove. Went for a walk. It has no legs. Respect.',
  'Left glove. Enjoys quiet evenings and being found.',
  'Left glove. Was holding this hill down.',
  'Left glove. Medium. Strong opinions on mittens.',
  'Left glove. Was saving this spot for somebody.',
  'Left glove. Has been pointing at something for years. Nobody looked.',
  'Left glove. Magician’s assistant. Vanished once too often.',
  'Left glove. One careful owner, one careless bus.',
  'Left glove. Knows the first half of every handshake.',
  'Left glove. Once applied for a job as a flag.',
  'Left glove. Claims to be a right glove. We checked.',
  'Left glove. Let go of a balloon. Still up here, looking.',
  'Left glove. Can count to five. Rarely has to.',
  'Left glove. Slept through the whole thing.',
  'Left glove. Was told to wait here. Did.',
  'Left glove. Touched the Mayor’s hat. Has not been washed since.',
  'Left glove. Stopped traffic. Traffic has not forgiven it.',
  'Left glove. Lost a thumb war. The thumb does not talk about it.',
  'Left glove. Twenty-four right gloves are out there somewhere, wondering.',
];

const WOOL = [0xff6b57, 0xffc23d, 0x2fc4b2, 0x6cc5ff, 0xff9ac1, 0x7ccf6a, 0xb06be0, 0xf4f0e4] as const;

/** Twenty-four places a glove could have got to on this planet: high, far, and just round the corner. */
export function placeGloves(places: Places, seed: number): LostGlove[] {
  const rng = new Rng(mixSeed(seed, 0x610e));
  const out: { point: Vec3; ahead: Vec3 }[] = [];
  const taken: [number, number][] = [];
  const add = (s: { point: Vec3; ahead: Vec3; x: number; z: number } | null): void => {
    if (!s || out.length >= GLOVES) return;
    taken.push([s.x, s.z]);
    out.push({ point: { ...s.point }, ahead: { ...s.ahead } });
  };
  for (const kind of ['needle', 'crane', 'waterTower'] as const) {
    const l = places.landmark(kind);
    if (l) add({ point: l.top, ahead: places.spot(l.x, l.z, -l.x + 1, -l.z).ahead, x: l.x, z: l.z });
  }
  const square = places.square();
  // Not in the middle, where the story likes to stand.
  add(places.spot(square.x + square.room * 0.6, square.z - square.room * 0.45, -1, 0.4));
  for (const [x, z] of [[0.2, -1], [-1, -0.3], [-0.5, 1], [1, 0.9]] as const) add(places.meadow([x, z], 60 + rng.range(0, 160)));
  // Round the corner: on the pavement, one in each quarter of the city.
  for (let i = 0; i < 4; i++) {
    const a = (i + rng.range(0.2, 0.8)) * (Math.PI / 2);
    const s = places.stretch([Math.cos(a) * 250, Math.sin(a) * 250], 34, { minWidth: 6, avoid: taken, clear: 90 });
    add(places.kerb(s, 17, i % 2 ? 'left' : 'right'));
  }
  // The rest are up on the roofs, leaning out over the street, some of them a long way up.
  for (let i = 0; out.length < GLOVES && i < 90; i++) {
    const a = i * 2.4 + rng.range(0, 0.6);
    const r = 60 + ((i * 47) % 300);
    const [min, max] = [[5, 16], [12, 30], [26, 58], [48, 130]][i % 4];
    const roof = places.roof([Math.cos(a) * r, Math.sin(a) * r], { min, max, within: 130, avoid: taken, clear: i < 60 ? 70 : 30 });
    if (roof) add(places.edge(roof, Math.cos(a) * (r + 40), Math.sin(a) * (r + 40), 1.1));
  }
  return out.map((o, id) => ({ id, ...o, colour: WOOL[id % WOOL.length], tag: TAGS[id] }));
}

export interface Billboard {
  id: number;
  position: Vec3;
  normal: Vec3;
  up: Vec3;
  right: Vec3;
  width: number;
  height: number;
  /** Which advert it carries, and how famous (0…1) the car must be for that to change. */
  advert: number;
  fame: number;
}

/** The part of the city's signs this needs (world/signs). */
export interface Boards {
  readonly billboards: readonly Billboard[];
  hide(id: number): void;
  show(id: number): void;
}

export interface FindsWorld {
  readonly pieces: PieceMaker;
  /** The hands' own list of what there is to slap. */
  readonly things: Set<Slappable>;
  boards(): Boards | null;
  /** The colour of the paper that is up there now. */
  paper(b: Billboard): number;
  emit(e: GameEvent): void;
  burst(kind: BurstKind, at: Vec3, direction?: Vec3, scale?: number): void;
  /** The label, in small letters. */
  say(text: string): void;
}

/** What has been found, by planet, as it is saved. */
export interface Found {
  readonly gloves: number[];
  readonly billboards: number[];
}

/** A glove wakes up when the car is this near (m), and is found when it is this near. */
const NOTICES = 60;
const TOUCH = 2.4;
/** How long before somebody has pasted a billboard up again (s). */
const PASTED = 150;
/** From the wrist to the palm (m), at the size they are drawn. */
const PALM = 0.75;

interface Waiting {
  glove: LostGlove;
  piece: Piece;
  thing: Slappable;
  awake: number;
}

export class Finds {
  private readonly waiting: Waiting[] = [];
  private readonly torn = new Map<number, { piece: Piece; left: number }>();
  private readonly was = v3();
  private has = false;
  private time = 0;
  private readonly d = v3();
  private readonly up = v3();
  private readonly q = v3();

  constructor(
    private readonly world: FindsWorld,
    readonly gloves: readonly LostGlove[],
    private readonly found: Found,
  ) {
    for (const g of gloves) {
      if (found.gloves.includes(g.id)) continue;
      const piece = world.pieces.make('lostGlove', { colour: g.colour, seed: g.id });
      piece.place(g.point, g.ahead);
      const w: Waiting = {
        glove: g,
        piece,
        awake: 0,
        thing: {
          kind: 'hand',
          reach: 5,
          at: (out) => {
            normalize(this.q, g.point);
            addScaled(out, g.point, this.q, PALM);
            return true;
          },
          slapped: (hand) => this.take(w, hand),
        },
      };
      this.waiting.push(w);
      world.things.add(w.thing);
    }
  }

  /** Gloves still out there. */
  get left(): number {
    return this.waiting.length;
  }

  update(dt: number, s: PlayerSnapshot): void {
    this.time += dt;
    for (let i = this.waiting.length - 1; i >= 0; i--) {
      const w = this.waiting[i];
      const d = dist(w.glove.point, s.position);
      const near = d < NOTICES ? 1 - d / NOTICES : 0;
      // From far off it stands still: nobody would see it wave, and there are twenty-four of them.
      if (near === 0 && w.awake === 0) continue;
      w.awake += (near - w.awake) * Math.min(1, dt * 5);
      if (near === 0 && w.awake < 0.01) w.awake = 0;
      normalize(this.up, w.glove.point);
      projectOnPlane(this.d, sub(this.d, s.position, w.glove.point), this.up);
      if (near > 0 && normalize(this.d, this.d) > 0.5) w.piece.place(w.glove.point, this.d);
      const t = this.time * (4 + 7 * w.awake) + w.glove.id;
      w.piece.turn(0.12 * Math.sin(t * 0.5) * w.awake, 0, (0.12 + 0.42 * w.awake) * Math.sin(t) * Math.min(1, w.awake * 4));
      w.piece.scale(1 + 0.25 * w.awake);
      if (d < TOUCH + 0.4) this.take(w, null);
    }
    this.boards(dt, s);
    copy(this.was, s.position);
    this.has = true;
  }

  private take(w: Waiting, hand: Hand | null): void {
    const i = this.waiting.indexOf(w);
    if (i < 0) return;
    this.waiting.splice(i, 1);
    this.world.things.delete(w.thing);
    w.piece.remove();
    this.found.gloves.push(w.glove.id);
    const at = v3();
    w.thing.at(at);
    if (hand) this.world.emit({ type: 'highFive', hand, position: { ...at }, quality: 1, chain: 1 });
    this.world.burst('stars', at, undefined, 1);
    this.world.burst('hearts', at, undefined, 0.8);
    this.world.emit({ type: 'collect', kind: 'glove', id: w.glove.id, count: this.found.gloves.length, total: this.gloves.length });
    this.world.say(w.glove.tag);
  }

  /** Paper does not stop a car: whether it has just gone through any. */
  private boards(dt: number, s: PlayerSnapshot): void {
    const signs = this.world.boards();
    if (!signs) return;
    for (const [id, t] of this.torn) {
      t.left -= dt;
      // Pasted up again when nobody is looking.
      if (t.left > 0 || dist(signs.billboards[id].position, s.position) < 120) continue;
      t.piece.remove();
      this.torn.delete(id);
      signs.show(id);
    }
    if (!this.has || dist(this.was, s.position) > 30) return;
    for (const b of signs.billboards) {
      if (this.torn.has(b.id)) continue;
      const before = dot(sub(this.d, this.was, b.position), b.normal);
      if (Math.abs(before) > 30) continue;
      const after = dot(sub(this.d, s.position, b.position), b.normal);
      if (before * after > 0 || before === after) continue;
      const f = before / (before - after);
      for (const k of ['x', 'y', 'z'] as const) this.q[k] = this.was[k] + (s.position[k] - this.was[k]) * f;
      sub(this.d, this.q, b.position);
      if (Math.abs(dot(this.d, b.right)) > b.width / 2 + 0.6 || Math.abs(dot(this.d, b.up)) > b.height / 2 + 0.6) continue;
      this.tear(signs, b, s);
    }
  }

  private tear(signs: Boards, b: Billboard, s: PlayerSnapshot): void {
    signs.hide(b.id);
    const piece = this.world.pieces.make('tornBoard', { colour: this.world.paper(b) });
    piece.place(b.position, b.normal, b.up);
    this.torn.set(b.id, { piece, left: PASTED });
    const at = { ...this.q };
    this.world.burst('paper', at, s.velocity, 1.6);
    this.world.burst('confetti', at, s.velocity, 0.8);
    const first = !this.found.billboards.includes(b.id);
    if (first) {
      this.found.billboards.push(b.id);
      this.world.emit({ type: 'collect', kind: 'billboard', id: b.id, count: this.found.billboards.length, total: signs.billboards.length });
    }
    this.world.emit({ type: 'propHit', prop: 'sign', position: at, speed: s.speed, slapped: false });
  }

  dispose(): void {
    for (const w of this.waiting) {
      this.world.things.delete(w.thing);
      w.piece.remove();
    }
    this.waiting.length = 0;
    for (const t of this.torn.values()) t.piece.remove();
    this.torn.clear();
  }
}
