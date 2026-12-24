/**
 * The car in among the leaves. A tree's crown stops nobody (`src/world/crowns.ts`): the car goes through
 * it as fast as it came, and all there is to show for it is what comes off. This finds out which crowns
 * its way leads through, and says so in `leaves` events: into one, a little further through it, out again;
 * a hand that takes hold in one; and a knock against its trunk, which brings leaves down from all of it.
 * What is seen (`src/fx/view.ts`), heard (`src/audio/eventmap.ts`) and shaken (`src/world/roads/furniture.ts`)
 * is made of those, so that all three agree about when and where.
 *
 * The way is looked at in short steps and not only where the car is at the end of a frame: at full speed on
 * a slow phone a frame is longer than a small tree is wide.
 */
import type { GameEvent, PlayerSnapshot } from '../contracts/game';
import type { Vec3 } from '../contracts/world';
import type { Crowns } from '../world/crowns';
import { clamp, copy, v3 } from '../sim/vec';

export const FOLIAGE = {
  /** The car as leaves feel it (m, from its middle): its arms are out further than it is wide. */
  body: 0.85,
  /** So deep into a crown (a share of it, `Crowns.depth`) and one is in it; out again only when out altogether. */
  into: 0.05,
  /** Another handful every so many metres of way through it. */
  every: 0.8,
  /** … at most so many a frame: one is past them before they are seen. */
  most: 3,
  /** Slower than this (m/s) one pushes the leaves aside, and none comes off. */
  slow: 2.5,
  /** As strong as it gets at this speed (m/s), and never less than `least` of that. */
  full: 26,
  least: 0.12,
  /** Longer than this in one frame (m) was no way at all: somebody put the car there. */
  jump: 14,
  /** The way is looked at every so many metres. */
  step: 0.4,
  /** So near a trunk's bark (m, from the car's middle) is a knock; as strong as it gets at this speed (m/s); not again for so long (s). */
  bark: 0.62,
  knock: 17,
  again: 0.9,
} as const;

/** As many crowns as one is in at once: trees stand a few metres apart. */
const MOST = 4;

interface Stay {
  tree: number;
  /** Metres since the last handful. */
  way: number;
}

export class Foliage {
  private readonly near = new Int32Array(24);
  private readonly stays: Stay[] = Array.from({ length: MOST }, () => ({ tree: -1, way: 0 }));
  private readonly last = v3();
  private readonly at = v3();
  private readonly mid = v3();
  private known = false;
  private knocked = -1;
  private knockedFor = 0;

  constructor(
    private readonly crowns: Crowns,
    private readonly emit: (e: GameEvent) => void,
  ) {}

  /** The car was put somewhere: whatever is there has not been driven into. */
  reset(): void {
    this.known = false;
    for (const s of this.stays) s.tree = -1;
  }

  /** In among the leaves of any tree just now. */
  get within(): boolean {
    for (const s of this.stays) if (s.tree >= 0) return true;
    return false;
  }

  update(s: PlayerSnapshot, dt: number): void {
    const { crowns, near, stays, last, at } = this;
    const p = s.position;
    this.knockedFor -= dt;
    const dx = p.x - last.x, dy = p.y - last.y, dz = p.z - last.z;
    const way = Math.hypot(dx, dy, dz);
    const placed = !this.known || way > FOLIAGE.jump;
    if (placed) this.reset();
    this.known = true;
    // A trunk is met well under the middle of its crown, so a little further than the car reaches is asked for.
    const n = crowns.near(p, 4 + way, near);
    if (n > 0 || this.within) {
      const steps = placed ? 1 : Math.max(1, Math.ceil(way / FOLIAGE.step));
      const strength = clamp(s.speed / FOLIAGE.full, FOLIAGE.least, 1);
      let handfuls = 0;
      for (let k = 1; k <= steps; k++) {
        const back = 1 - k / steps;
        at.x = p.x - dx * back;
        at.y = p.y - dy * back;
        at.z = p.z - dz * back;
        for (let i = 0; i < MOST; i++) {
          const stay = stays[i];
          if (stay.tree < 0 || crowns.depth(stay.tree, at, FOLIAGE.body) > 0) continue;
          this.tell('out', stay.tree, at, strength);
          stay.tree = -1;
        }
        for (let i = 0; i < n; i++) {
          const tree = near[i];
          if (!placed && tree < crowns.inCity) this.wood(tree, at, s.speed);
          const deep = crowns.depth(tree, at, FOLIAGE.body);
          if (deep <= 0) continue;
          let stay = this.stay(tree);
          if (!stay) {
            if (deep < FOLIAGE.into) continue;
            stay = this.stay(-1);
            if (!stay) continue;
            stay.tree = tree;
            stay.way = 0;
            // (Whoever is put down in a tree is simply there.)
            if (!placed) this.tell('in', tree, at, strength);
            continue;
          }
          if (s.speed < FOLIAGE.slow) continue;
          stay.way += way / steps;
          if (stay.way < FOLIAGE.every) continue;
          stay.way -= FOLIAGE.every;
          if (handfuls++ < FOLIAGE.most) this.tell('through', tree, at, strength);
        }
      }
    }
    copy(last, p);
  }

  /** A hand on a tree: it takes hold in among the leaves, at the top of the trunk. */
  onEvent(e: GameEvent): void {
    if (e.type !== 'lineAttached' || e.surface !== 'tree') return;
    const n = this.crowns.near(e.point, 0.5, this.near);
    let best = -1, deepest = -0.2;
    for (let i = 0; i < n; i++) {
      const deep = this.crowns.depth(this.near[i], e.point, 0);
      if (deep > deepest) {
        deepest = deep;
        best = this.near[i];
      }
    }
    if (best >= 0) this.tell('hold', best, e.point, 0.5);
  }

  /** Whether the car has just hit its trunk. */
  private wood(tree: number, at: Vec3, speed: number): void {
    const { crowns } = this;
    if (tree === this.knocked && this.knockedFor > 0) return;
    const thick = crowns.trunk(tree);
    if (thick <= 0 || speed < FOLIAGE.slow || crowns.fromTrunk(tree, at) > thick + FOLIAGE.bark) return;
    const m = crowns.middle(tree, this.mid);
    // Up among the leaves the wood is thin, and there is more to be heard than a knock.
    if (Math.hypot(at.x, at.y, at.z) > Math.hypot(m.x, m.y, m.z) - 0.4 * crowns.tall(tree)) return;
    this.knocked = tree;
    this.knockedFor = FOLIAGE.again;
    this.tell('knock', tree, m, clamp(speed / FOLIAGE.knock, 0.2, 1));
  }

  private stay(tree: number): Stay | null {
    for (const s of this.stays) if (s.tree === tree) return s;
    return null;
  }

  private tell(what: Extract<GameEvent, { type: 'leaves' }>['what'], tree: number, at: Vec3, strength: number): void {
    const { crowns } = this;
    this.emit({ type: 'leaves', what, tree, sort: crowns.sort(tree), ink: crowns.ink(tree), wide: crowns.wide(tree), position: { x: at.x, y: at.y, z: at.z }, strength });
  }
}
