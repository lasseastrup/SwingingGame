import {
  sampleWalk,
  walkLength,
  walkSignal,
  type WalkNetwork,
  type WalkNetworkLink,
  type WalkNetworkNode,
  type WalkNetworkPath,
  type WalkPath,
} from '../walknet/WalkNetwork';
import { WALKERS, type Occupancy } from '../conflict/Occupancy';

/**
 * Pedestrians: people walking a walk network.
 *
 * ## What this file may depend on
 *
 * The contract, and nothing else. Not three.js, not the road system, and — the
 * one worth saying out loud — not the traffic system. A pedestrian package that
 * imported the traffic package would be one package with two directories.
 *
 * `PedestrianView.ts` is the only file here allowed a renderer, mirroring the
 * split on the traffic side: the simulation is the part that ports to C#, and
 * it can only stay portable if nothing in it knows what a mesh is.
 *
 * ## Why it is not the traffic model with smaller boxes
 *
 * It was tempting, and it would have been wrong. Three things differ, and each
 * one removes machinery rather than adding it:
 *
 * - **No lane discipline.** People use the width of a footway. Everyone here
 *   carries a lateral offset picked once and kept, so a pavement looks like a
 *   pavement rather than a queue, and two walkers meeting simply pass.
 * - **No following model.** The Intelligent Driver Model exists because cars
 *   cannot overlap and cannot stop quickly; neither constraint binds at
 *   walking pace. Walkers ease around each other instead, which is four lines
 *   and looks better than a queue would.
 * - **Direction is a choice, not a property of the road.** A footway is
 *   two-way, so a walker carries a sign, and reaching the end of one is not an
 *   event that needs a link to resolve — turning round is always available,
 *   which is what makes dead ends harmless here and awkward for traffic.
 *
 * ## Crossing
 *
 * The one place a pedestrian has to think, and the rule is now the short one:
 * set off on a walk signal, never on a clearing one. The junction has already
 * done the arithmetic — the clearance interval is sized to the width of the
 * crossing — so nobody here has to work out whether there is time.
 *
 * That replaced a walker judging the *drivers'* light at the kerb and deciding
 * whether the red would last long enough. It worked, and it had the flaw every
 * version of it has: the answer depended on how fast the person walked, so a
 * slow one on a wide road found there was never enough time and stood there for
 * ever. Capping the requirement papered over it. A clearance interval is what a
 * junction uses instead, and it is not a pedestrian's problem to solve.
 *
 * Where there is no signal they wait a beat and go, plus whatever the shared
 * `Occupancy` says about a car being on the way.
 */

// --- how people walk --------------------------------------------------------

/** Comfortable walking speed, m/s, before the per-person spread. */
const PACE = 1.35;
/** Spread of preferred speeds, as a fraction either side of `PACE`. */
const PACE_SPREAD = 0.22;
/** How briskly someone crosses a road, relative to their own pace. */
const CROSSING_HURRY = 1.25;
/** Nobody uses the outermost band of a footway; that is where the walls are. */
const EDGE_MARGIN = 0.35;
/** How quickly a walker settles onto their chosen line, m/s. */
const DRIFT = 0.9;

/** Personal space, m. Inside this, two walkers ease apart rather than collide. */
const SPACE = 0.75;
/** How hard they ease apart, m/s at zero separation. */
const AVOID = 0.7;

/** At an unsignalised crossing, how long someone hesitates at the kerb, s. */
const KERB_PAUSE = 0.8;
/** How far off the middle of a crossing a walker may still be, m. */
const CROSSING_ROOM = 1;
/** How much of a crossing a walker takes up, either side of themselves, m. */
const BODY = 0.7;
/** Over this much of the last stretch of a footway, walkers close on the middle, m. */
const FUNNEL = 5;

const EMPTY: WalkPath = { length: 0, points: [], distances: [] };

/**
 * One simulation step, in seconds.
 *
 * The same tick the traffic keeps, and it has to be: the two share crossings
 * through the occupancy channel, so a walker and a driver disagreeing about
 * what time it is disagree about who is standing on the road. The clock of
 * record is a count of these rather than accumulated seconds — see `TICK` in
 * the traffic package for why that distinction matters.
 */
export const TICK = 0.05;

/** Most simulated time one `update` will catch up on, s. */
const MAX_CATCH_UP = 1;
/** How often anyone new turns up, s. */
const ARRIVAL_INTERVAL = 1.5;
/** Clear space wanted at a doorway before somebody steps out of it, m. */
const ARRIVAL_GAP = 4;

export interface Pedestrian {
  /**
   * Who this is: the footway they stepped onto, the tick they did, and what
   * brought them there.
   *
   * Derived, never allocated, for the reason the vehicles' ids are — a replay
   * that changes whether one person appeared would otherwise renumber everybody
   * after them, and every choice made from an id would move with it.
   */
  readonly id: string;
  /** Index into `BODY_TYPES`. */
  readonly style: number;
  readonly height: number;
  /** Preferred speed on the flat, m/s. */
  readonly pace: number;

  /**
   * How many destinations this walker has picked since they arrived.
   *
   * The nonce that keeps a hashed choice from repeating: a hash of who and where
   * is the same answer every time, so without a count a walker who reached a
   * goal would choose the same one again and stand there.
   */
  goals: number;

  /** Id of the footway or link currently being walked. */
  pathId: string;
  /** True when `pathId` names a link rather than a footway. */
  onLink: boolean;
  /** Distance along the current path, m. */
  distance: number;
  /**
   * +1 walking with the path's own direction, -1 against it.
   *
   * True of links as much as footways. Both are two-way — a link is listed at
   * each of its ends and either may be the one a walker arrives at — so which
   * way round a walker is going is theirs to carry, not the path's.
   */
  sign: 1 | -1;
  speed: number;

  /** Where across the footway they walk, m from its centre. */
  offset: number;
  /** Where they are easing toward; differs from `offset` while avoiding. */
  wanted: number;

  /** Seconds spent waiting at a kerb, or -1 when not waiting. */
  waiting: number;
  /** The footway they are heading for, or null once they have no idea. */
  goal: string | null;

  x: number;
  y: number;
  z: number;
  /** Rotation about Y, radians, for a mesh whose forward is +Z. */
  yaw: number;
  /** 0 to 1 through a stride, for whatever draws them. */
  stride: number;

  /** Scratch: last segment index used to sample the path. */
  hint: number;
}

/** A link a walker could take from where they are, and which way along it. */
interface Taken {
  link: WalkNetworkLink;
  /** True when walking it in the direction its own points run. */
  forward: boolean;
  /** The footway at the far end. */
  beyond: string;
}

export interface BodyType {
  height: number;
  build: number;
}

/** A little variety, so a crowd is not one person repeated. */
export const BODY_TYPES: BodyType[] = [
  { height: 1.78, build: 1 },
  { height: 1.68, build: 0.92 },
  { height: 1.84, build: 1.08 },
  { height: 1.6, build: 0.88 },
  { height: 1.72, build: 0.98 },
];

export interface PedestrianOptions {
  /** People per kilometre of footway. */
  density?: number;
  seed?: number;
  /**
   * Somewhere to publish which crossings have someone on them, and to read
   * whether a vehicle is coming. Optional: without one, a walker at an
   * unsignalised crossing looks for a moment and goes, which is the behaviour
   * this package has on its own and is still correct — there is simply nothing
   * to see.
   */
  occupancy?: Occupancy;
}

export interface PedestrianStats {
  count: number;
  /** How many are held at a kerb rather than walking. */
  waiting: number;
  meanSpeed: number;
}

export class Pedestrians {
  people: Pedestrian[] = [];
  /**
   * Whole ticks since the network was set. The clock of record.
   *
   * An integer, not accumulated seconds: the crossing signals are read from it,
   * and a phase boundary decided a tick early on one machine is somebody
   * stepping off a kerb that nobody else saw them step off.
   */
  tick = 0;

  density: number;

  /** Real time carried over from the last `update` that did not fill a tick. */
  private carry = 0;

  /** Simulated seconds, derived. Nothing decides anything from this. */
  get time(): number {
    return this.tick * TICK;
  }

  private network: WalkNetwork = { paths: [], links: [], nodes: [] };
  private readonly pathById = new Map<string, WalkNetworkPath>();
  private readonly linkById = new Map<string, WalkNetworkLink>();
  private readonly nodeById = new Map<string, WalkNetworkNode>();
  /** Who is on each path, so neighbours are cheap to find. */
  private readonly occupants = new Map<string, Pedestrian[]>();
  /** Which footways each one touches, and by which link. */
  private readonly neighbours = new Map<string, { link: string; to: string }[]>();
  /** Hops to a goal from every footway, worked out once per goal and kept. */
  private readonly routes = new Map<string, Map<string, number>>();
  /**
   * Ends of footways that go nowhere: the edge of the world.
   *
   * The pedestrian equivalent of a lane nothing feeds into. People arrive here
   * and leave here, which is what makes the crowd a flow rather than a fixed
   * cast of characters walking in circles until the tab is closed.
   */
  private readonly doorways: { path: string; end: 0 | 1 }[] = [];
  private sinceArrival = 0;
  private seed: number;
  private readonly occupancy?: Occupancy;
  /** Reused between steps so publishing costs no allocation. */
  private readonly standing = new Set<string>();

  constructor(options: PedestrianOptions = {}) {
    this.occupancy = options.occupancy;
    this.density = options.density ?? 26;
    this.seed = options.seed ?? 20250815;
  }

  setNetwork(network: WalkNetwork): void {
    this.network = network;
    this.pathById.clear();
    this.linkById.clear();
    this.nodeById.clear();
    for (const path of network.paths) this.pathById.set(path.id, path);
    for (const link of network.links) this.linkById.set(link.id, link);
    for (const node of network.nodes) this.nodeById.set(node.id, node);
    this.indexNeighbours();
    this.indexDoorways();

    // Anyone whose pavement has gone is gone with it; everyone else keeps
    // walking, so editing a road does not empty the streets.
    this.people = this.people.filter((p) =>
      p.onLink ? this.linkById.has(p.pathId) : this.pathById.has(p.pathId),
    );
    for (const person of this.people) {
      const path = this.pathOf(person);
      if (path) person.distance = Math.min(person.distance, walkLength(path));
      this.pose(person);
    }
  }

  /**
   * A number in [0, 1) from a hash of what the decision is about.
   *
   * The traffic system carries its own copy of this, and the two are deliberately
   * not shared: a third package for eight lines of integer arithmetic is the
   * dependency the seam between them exists to avoid, and unlike the signal clock
   * nothing goes wrong if a walker and a driver hash the same inputs to different
   * numbers — they are not deciding the same thing.
   *
   * What matters is the same on both sides. There is no generator and no stream,
   * because a stream is mutable state a replay has to reproduce draw for draw,
   * and one extra call anywhere shifts every decision after it.
   */
  private roll(about: string, kind: number, nonce: number): number {
    let h = mixInt(0x811c9dc5, this.seed);
    h = mixText(h, about);
    h = mixInt(h, kind);
    h = mixInt(h, nonce);
    return avalanche(h) / 4294967296;
  }

  clear(): void {
    this.people = [];
  }

  reset(): void {
    this.people = [];
    this.tick = 0;
    this.carry = 0;
    this.populate();
  }

  /** Top up or thin out to match the density, without disturbing the rest. */
  restock(): void {
    const target = this.target();
    while (this.people.length > target) this.people.pop();
    if (this.people.length < target) this.populate();
  }

  /**
   * Somebody new, at the edge of the world, if there is room for them.
   *
   * One at a time and only every so often, so a crowd builds rather than
   * appearing. The gap check is the same one the traffic uses at an entry lane
   * and for the same reason: a person materialising on top of another is worse
   * than the pavement being a little emptier than asked for.
   */
  private admit(): void {
    if (this.doorways.length === 0 || this.people.length >= this.target()) return;

    const start = Math.floor(this.roll(NETWORK, ROLL_DOOR, this.tick) * this.doorways.length);
    for (let i = 0; i < this.doorways.length; i++) {
      const door = this.doorways[(start + i) % this.doorways.length];
      const path = this.pathById.get(door.path);
      if (!path) continue;

      const at = door.end === 0 ? 0 : walkLength(path);
      const crowded = (this.occupants.get(path.id) ?? []).some(
        (other) => Math.abs(other.distance - at) < ARRIVAL_GAP,
      );
      if (crowded) continue;

      this.add(path, at, door.end === 0 ? 1 : -1, `${path.id}@${this.tick}#d`);
      return;
    }
  }

  /** Scatter people along every footway. */
  populate(): void {
    const target = this.target();
    if (this.network.paths.length === 0) return;

    let guard = 0;
    while (this.people.length < target && guard < target * 8) {
      guard += 1;
      const where = this.roll(NETWORK, ROLL_SCATTER, guard);
      const path = this.network.paths[Math.floor(where * this.network.paths.length)];
      const length = walkLength(path);
      if (length < 2) continue;
      const id = `${path.id}@${this.tick}#s${guard}`;
      this.add(path, this.roll(id, ROLL_ALONG, 0) * length, this.roll(id, ROLL_FACING, 0) < 0.5 ? 1 : -1, id);
    }
  }

  /**
   * A number that changes whenever anything a decision rests on does.
   *
   * The traffic system's twin, and here for the same two reasons: it names the
   * tick a divergence started at rather than the minute somebody noticed, and it
   * is the thing a golden value can be committed for, so a change in the
   * arithmetic becomes a deliberate act instead of a surprise in the wild.
   *
   * Only what decides things. Not the pose, which is derived and would make the
   * hash sensitive to the three trigonometric calls nothing reads back; not the
   * stride, which is for whatever draws them. People are taken in id order so the
   * answer describes the crowd rather than the order the array happens to be in.
   */
  checksum(): number {
    let h = 0x811c9dc5;
    for (const person of [...this.people].sort(byId)) {
      h = mixText(h, person.id);
      h = mixText(h, person.pathId);
      h = mixDouble(h, person.distance);
      h = mixDouble(h, person.speed);
      h = mixDouble(h, person.offset);
      h = mixDouble(h, person.wanted);
      h = mixInt(h, person.onLink ? 1 : 0);
      h = mixInt(h, person.sign);
      h = mixInt(h, person.goals);
      h = mixText(h, person.goal ?? '');
      h = mixDouble(h, person.waiting);
    }
    return mixInt(h, this.tick);
  }

  stats(): PedestrianStats {
    let held = 0;
    let total = 0;
    for (const person of this.people) {
      total += person.speed;
      if (person.waiting >= 0) held += 1;
    }
    return {
      count: this.people.length,
      waiting: held,
      meanSpeed: this.people.length === 0 ? 0 : total / this.people.length,
    };
  }

  /** One tick. The deterministic entry point, and the traffic's twin. */
  advance(): void {
    if (this.network.paths.length === 0) return;
    this.tick += 1;
    this.step(TICK);
  }

  /** Run whatever whole ticks a frame of real time covers, keeping the rest. */
  update(seconds: number): void {
    if (this.network.paths.length === 0) return;
    this.carry = Math.min(this.carry + seconds, MAX_CATCH_UP);
    while (this.carry >= TICK) {
      this.carry -= TICK;
      this.advance();
    }
  }

  // -------------------------------------------------------------------------

  private step(dt: number): void {
    this.queue();

    const survivors: Pedestrian[] = [];
    for (const person of this.people) {
      this.decide(person, dt);
      this.walkOn(person, dt);
      if (this.transfer(person)) {
        this.pose(person);
        survivors.push(person);
      }
    }
    this.people = survivors;
    this.publishCrossings();

    this.sinceArrival += dt;
    if (this.sinceArrival >= ARRIVAL_INTERVAL) {
      this.sinceArrival = 0;
      this.admit();
    }
  }

  /**
   * Say which crossings have somebody on them.
   *
   * Only people actually out on the tarmac, not those waiting at the kerb. A
   * waiting pedestrian who claimed the crossing would stop the traffic they are
   * waiting for, and then neither would ever move — the deadlock this whole
   * arrangement has to avoid, and the reason the two sides are not symmetric.
   * Standing on it beats wanting to be on it.
   */
  private publishCrossings(): void {
    if (!this.occupancy) return;
    this.standing.clear();
    for (const person of this.people) {
      if (!person.onLink) continue;
      const link = this.linkById.get(person.pathId);
      if (!link) continue;
      // Only while actually on the road. The link runs footway to footway, so
      // its last couple of metres are pavement, and a driver who waits for
      // those is waiting for somebody who has already finished crossing.
      if (!link.space) continue;
      if (person.distance + BODY < link.onRoad.from) continue;
      if (person.distance - BODY > link.onRoad.to) continue;
      this.standing.add(link.space);
    }
    this.occupancy.publish(WALKERS, this.standing);
  }

  private queue(): void {
    this.occupants.clear();
    for (const person of this.people) {
      const list = this.occupants.get(person.pathId);
      if (list) list.push(person);
      else this.occupants.set(person.pathId, [person]);
    }
  }

  /**
   * Choose a speed and a line.
   *
   * The whole of a pedestrian's decision-making, and it is short because
   * walking is: go at your own pace, ease around whoever is in the way, and
   * stop at a kerb you are not yet allowed to leave.
   */
  private decide(person: Pedestrian, dt: number): void {
    // Before anything asks which way they are going. Deciding the goal later —
    // in `transfer`, where it used to happen — meant the kerb check judged the
    // signal for one link and the walker then took a different one, so somebody
    // cleared to cross a red road stepped onto a green one instead.
    if (!person.goal) this.pickGoal(person);
    const held = this.heldAtKerb(person);
    if (held) {
      person.waiting = person.waiting < 0 ? 0 : person.waiting + dt;
      person.speed = Math.max(0, person.speed - 6 * dt);
      return;
    }

    person.waiting = -1;
    const want = person.onLink ? person.pace * CROSSING_HURRY : person.pace;
    person.speed += Math.max(-6 * dt, Math.min(want - person.speed, 2.4 * dt));

    // Ease around whoever is close, across the footway rather than by braking.
    // Only on a footway: a crossing is too narrow to swerve on and everyone on
    // one is going the same way anyway.
    if (person.onLink) {
      person.wanted = 0;
      return;
    }
    let push = 0;
    for (const other of this.occupants.get(person.pathId) ?? []) {
      if (other === person) continue;
      const gap = (other.distance - person.distance) * person.sign;
      if (gap < 0 || gap > 2.5) continue;
      const apart = other.offset - person.offset;
      if (Math.abs(apart) > SPACE) continue;
      // Dead level with somebody: pick a side and keep picking it, or two people
      // meeting head on step the same way, together, for ever. Hashed rather than
      // taken from the parity of an id, which stopped being a number.
      const side = this.roll(person.id, ROLL_SIDESTEP, 0) < 0.5 ? 1 : -1;
      push -= Math.sign(apart || side) * AVOID * (1 - Math.abs(apart) / SPACE);
    }

    // Narrowing as the end comes up, which converges everybody on the point
    // they are going to leave by. People do this — you drift to the middle of
    // the pavement to reach a crossing — and it is also what keeps the handover
    // from jolting: a walker who arrives at the kerb still hugging one side of
    // the footway is standing a metre from where the crossing begins, and
    // stepping onto it puts them a metre from where they were.
    const path = this.pathById.get(person.pathId);
    const toEnd = person.sign === 1 ? walkLength(path ?? EMPTY) - person.distance : person.distance;
    const room =
      Math.max(0, (path?.width ?? 2) * 0.5 - EDGE_MARGIN) *
      Math.min(1, Math.max(toEnd - 0.5, 0) / FUNNEL);
    person.wanted = clamp(person.wanted + push * dt, -room, room);
  }

  /**
   * Whether a walker at the end of a footway may step off the kerb yet.
   *
   * Asked of the link they are about to take, not of the one they are on, so
   * the decision happens at the kerb rather than halfway across.
   */
  private heldAtKerb(person: Pedestrian): boolean {
    if (person.onLink) return false;

    const path = this.pathById.get(person.pathId);
    if (!path) return false;
    const toEnd = person.sign === 1 ? walkLength(path) - person.distance : person.distance;
    if (toEnd > 0.35) return false;

    const next = this.chooseLink(person)?.link;
    if (!next || !next.giveWay) return false;

    // Something on the road, signal or no signal. This is the only place the
    // two simulations meet, and it meets them through a set of strings: what
    // comes back is "somebody is there", never what or how fast.

    if (next.space && this.occupancy?.busy(next.space, WALKERS)) return true;

    const node = next.nodeId ? this.nodeById.get(next.nodeId) : undefined;
    if (node && node.groups > 0 && next.group >= 0) {
      // The crossing's own light. Clearing means finish, not start, so it holds
      // anybody still on the kerb — which is the whole difference between a
      // signal and a guess.
      return (
        walkSignal(this.tick, next.group, node.stages, next.walk, next.clear) !== 'walk'
      );
    }

    // Nothing to obey: look, then go. Written against the sentinel rather than
    // around it — someone who has not started waiting has -1, which is under
    // the pause, so they are held for one step and start the clock.
    return person.waiting < KERB_PAUSE;
  }

  private walkOn(person: Pedestrian, dt: number): void {
    person.distance += person.speed * dt * person.sign;
    person.stride = (person.stride + person.speed * dt * 0.55) % 1;

    const step = DRIFT * dt;
    const gap = person.wanted - person.offset;
    person.offset += Math.abs(gap) <= step ? gap : Math.sign(gap) * step;
  }

  /**
   * Move between paths at the ends.
   *
   * Returns false only when the walker has nowhere left to be, which cannot
   * normally happen: the end of a footway with no link is a dead end, and the
   * answer to a dead end is to turn round.
   */
  private transfer(person: Pedestrian): boolean {
    const wasX = person.x;
    const wasZ = person.z;
    const wasPath = person.pathId;
    const wasSign = person.sign;

    const alive = this.relocate(person);
    // Whatever the walker is standing on has changed under them, so the number
    // saying how far across it they are means something different now. Put them
    // back where they were rather than wherever that number happens to point.
    if (alive && (person.pathId !== wasPath || person.sign !== wasSign)) {
      this.reanchor(person, wasX, wasZ);
    }
    return alive;
  }

  /**
   * Keep the body where it was when the path under it changed.
   *
   * `offset` is measured across whatever is being walked, and at a handover
   * that frame turns — a footway runs along the road and the crossing leaving
   * it runs across, ninety degrees apart. Carrying the same number through
   * swung the walker a metre and a half sideways in one step; turning round on
   * a footway did the same, because the frame flips with the direction. Both
   * are the one bug: the number is meaningless until it is restated.
   */
  private reanchor(person: Pedestrian, x: number, z: number): void {
    const path = this.pathOf(person);
    if (!path) return;

    const length = walkLength(path);
    const sample = sampleWalk(path, clamp(person.distance, 0, length), 0);
    const dx = x - sample.position.x;
    const dz = z - sample.position.z;

    // Both components, not just the sideways one. The two frames are about
    // ninety degrees apart at a kerb, so most of where a walker was standing
    // across the footway is *along* the crossing that leaves it: restating only
    // the across part still left them stepping a metre up or down the kerb.
    const along = sample.heading.x * dx + sample.heading.z * dz;
    person.distance = clamp(person.distance + along, 0, length);

    // Measured from where they have actually been put, which is not always
    // where the projection asked for: somebody standing to one side of a
    // crossing projects to a negative distance along it, the clamp holds them
    // at the kerb, and what is left over is sideways after all.
    const settled = sampleWalk(path, person.distance, 0);
    const across =
      -settled.heading.z * (x - settled.position.x) + settled.heading.x * (z - settled.position.z);
    const room = person.onLink
      ? CROSSING_ROOM
      : Math.max(0, (this.pathById.get(person.pathId)?.width ?? 2) * 0.5 - EDGE_MARGIN);
    person.offset = clamp(across * person.sign, -room, room);
    // On a link they straighten up and walk down the middle; on a footway they
    // keep the line they were on.
    person.wanted = person.onLink ? 0 : person.offset;
  }

  private relocate(person: Pedestrian): boolean {
    for (let guard = 0; guard < 4; guard++) {
      const path = this.pathOf(person);
      if (!path) return false;
      const length = walkLength(path);

      if (person.onLink) {
        const over = person.sign === 1 ? person.distance - length : -person.distance;
        if (over <= 0) return true;

        // A link is walked in either direction, so which footway it lands on
        // depends on which way the walker was going along it.
        const link = this.linkById.get(person.pathId)!;
        const ahead = person.sign === 1;
        const landed = this.pathById.get(ahead ? link.to : link.from);
        const end = ahead ? link.toEnd : link.fromEnd;
        if (!landed) return false;

        if (person.goal === landed.id) person.goal = null;
        person.pathId = landed.id;
        person.onLink = false;
        // Arriving at a footway's start means walking forwards along it, and at
        // its far end means walking back down it.
        person.sign = end === 0 ? 1 : -1;
        person.distance = end === 0 ? over : walkLength(landed) - over;
        person.hint = 0;
        continue;
      }

      const off = person.sign === 1 ? person.distance - length : -person.distance;
      if (off <= 0) return true;

      const taken = this.chooseLink(person);
      if (!taken) {
        // Nothing at this end at all is the edge of the world, and somebody who
        // walks off it has gone home. Only when the footway genuinely ends —
        // a walker sent back because progress is at the *other* end still has
        // links here, and turns round.
        const footway = this.pathById.get(person.pathId);
        const ids = person.sign === 1 ? footway?.exitsAtEnd : footway?.exitsAtStart;
        if (!ids || ids.length === 0) return false;

        // Turn round, a step back from the end so the next step does not put
        // them straight off it again.
        person.sign = person.sign === 1 ? -1 : 1;
        person.distance = person.sign === 1 ? 0.05 : length - 0.05;
        person.wanted = -person.wanted;
        person.goal = null;
        person.hint = 0;
        return true;
      }

      // Onto the link at the end the walker is standing at, which is not
      // always the end its points start from — a footway link is two-way and
      // is listed at both of its ends. Entering the wrong one used to put the
      // walker down at the far end of it, which on a crossing is the other
      // side of the road: they vanished from the kerb and reappeared across it,
      // walking back.
      person.pathId = taken.link.id;
      person.onLink = true;
      person.sign = taken.forward ? 1 : -1;
      person.distance = taken.forward ? off : walkLength(taken.link) - off;
      person.hint = 0;
    }
    return true;
  }

  /**
   * Who is next to whom, and the hop count from anywhere to a given goal.
   *
   * Worked out over the whole network rather than by walking toward the goal in
   * a straight line, which was the first attempt and only half fixed the
   * problem: greedy on distance has local minima, so a walker heading for
   * somewhere across a road they cannot reach directly oscillates between the
   * two footways nearest it. Coverage went from a median of two footways to a
   * median of two. A breadth-first search cannot do that, and the graph is
   * thirty-nine links, so there is nothing to save by being clever.
   */
  private indexNeighbours(): void {
    this.neighbours.clear();
    this.routes.clear();
    for (const link of this.network.links) {
      push(this.neighbours, link.from, { link: link.id, to: link.to });
      push(this.neighbours, link.to, { link: link.id, to: link.from });
    }
  }

  private indexDoorways(): void {
    this.doorways.length = 0;
    for (const path of this.network.paths) {
      if (path.exitsAtStart.length === 0) this.doorways.push({ path: path.id, end: 0 });
      if (path.exitsAtEnd.length === 0) this.doorways.push({ path: path.id, end: 1 });
    }
  }

  /** Hops from every footway to `goal`, breadth first, computed once. */
  private hopsTo(goal: string): Map<string, number> {
    const found = this.routes.get(goal);
    if (found) return found;

    const hops = new Map<string, number>([[goal, 0]]);
    let frontier = [goal];
    while (frontier.length > 0) {
      const next: string[] = [];
      for (const here of frontier) {
        const depth = hops.get(here)! + 1;
        for (const step of this.neighbours.get(here) ?? []) {
          if (hops.has(step.to)) continue;
          hops.set(step.to, depth);
          next.push(step.to);
        }
      }
      frontier = next;
    }
    this.routes.set(goal, hops);
    return hops;
  }

  /**
   * Which way to go at the end of a footway: whichever gets nearer the goal.
   *
   * This started as a random pick, which is the obvious thing and is wrong in a
   * way that does not show up until it is measured. The choice was hashed from
   * the walker's id and the number of exits, so the same person took "the
   * second of three" at every junction they ever reached — not a random walk
   * but a fixed-index one, and fixed-index walks close into short loops. Over
   * five minutes the median person visited two of the network's thirty-four
   * footways and eighty-three of eighty-nine never left two.
   *
   * Going somewhere fixes it properly rather than papering over it with better
   * randomness. It also gives the crowd desire lines: a busy pavement is busy
   * because it is on the way to somewhere, which is the only reason a real one
   * ever is.
   *
   * Greedy on straight-line distance, which is not a shortest path and does not
   * need to be — nobody is optimising, and a walker who takes a slightly long
   * way round is indistinguishable from one who meant to. Where greedy would
   * double back on itself the goal is simply abandoned and a new one picked,
   * which is also what a person does.
   */
  private chooseLink(person: Pedestrian): Taken | null {
    const path = this.pathById.get(person.pathId);
    if (!path) return null;
    const ids = person.sign === 1 ? path.exitsAtEnd : path.exitsAtStart;
    if (ids.length === 0) return null;

    const end = person.sign === 1 ? 1 : 0;
    const links: Taken[] = [];
    for (const id of ids) {
      const link = this.linkById.get(id);
      if (!link) continue;
      // Which way along it, and where it comes out. A link is listed at both
      // of its ends, so the footway standing here may be either of them.
      const forward = link.from === path.id && link.fromEnd === end;
      links.push({ link, forward, beyond: forward ? link.to : link.from });
    }
    if (links.length === 0) return null;

    const wander = () =>
      links[Math.floor(this.roll(person.id, ROLL_LINK, links.length) * links.length) % links.length];
    if (!person.goal) return wander();

    const hops = this.hopsTo(person.goal);
    const here = hops.get(person.pathId);
    // Nowhere to get to, or nowhere to get to it from: give up on this one.
    if (here === undefined || here === 0) {
      person.goal = null;
      return wander();
    }

    let best: Taken | null = null;
    let nearest = here;
    for (const taken of links) {
      const there = hops.get(taken.beyond);
      if (there === undefined || there >= nearest) continue;
      nearest = there;
      best = taken;
    }
    // Progress is at the other end of this footway, so walk back down it. The
    // search guarantees one of the two ends improves, so this cannot loop.
    return best;
  }

  /** Somewhere to be, chosen from anywhere the walker can actually get to. */
  private pickGoal(person: Pedestrian): void {
    const paths = this.network.paths;
    if (paths.length === 0) return;
    person.goals += 1;
    for (let tries = 0; tries < 8; tries++) {
      const roll = this.roll(person.id, ROLL_GOAL, person.goals * 8 + tries);
      const candidate = paths[Math.floor(roll * paths.length)];
      if (candidate.id === person.pathId) continue;
      if (!this.hopsTo(candidate.id).has(person.pathId)) continue;
      person.goal = candidate.id;
      return;
    }
    person.goal = null;
  }

  /**
   * A link read from the walker's side.
   *
   * Links are stored one way round, but a footway is two-way, so the same link
   * serves walkers arriving from either end. This hands back one whose `to` is
   * where this walker is going.
   */

  private pathOf(person: Pedestrian): WalkPath | undefined {
    return person.onLink ? this.linkById.get(person.pathId) : this.pathById.get(person.pathId);
  }

  private pose(person: Pedestrian): void {
    const path = this.pathOf(person);
    if (!path) return;

    const sample = sampleWalk(path, clamp(person.distance, 0, walkLength(path)), person.hint);
    person.hint = sample.index;

    // Offset is across the footway, and "across" flips with the direction of
    // travel: everyone keeping to their own right stays on their own right
    // whichever way they are walking.
    const lateral = person.offset * person.sign;
    person.x = sample.position.x - sample.heading.z * lateral;
    person.y = sample.position.y;
    person.z = sample.position.z + sample.heading.x * lateral;

    person.yaw = Math.atan2(
      sample.heading.x * person.sign,
      sample.heading.z * person.sign,
    );
  }

  private target(): number {
    let total = 0;
    for (const path of this.network.paths) total += walkLength(path);
    return Math.round((total / 1000) * this.density);
  }

  private add(path: WalkNetworkPath, at: number, sign: 1 | -1, id: string): void {
    const style = Math.floor(this.roll(id, ROLL_STYLE, 0) * BODY_TYPES.length);
    const type = BODY_TYPES[Math.min(style, BODY_TYPES.length - 1)];
    const room = Math.max(0, path.width * 0.5 - EDGE_MARGIN);
    const offset = (this.roll(id, ROLL_OFFSET, 0) * 2 - 1) * room;

    const person: Pedestrian = {
      id,
      style,
      goals: 0,
      height: type.height,
      pace: PACE * (1 + (this.roll(id, ROLL_PACE, 0) * 2 - 1) * PACE_SPREAD),
      pathId: path.id,
      onLink: false,
      distance: at,
      sign,
      speed: PACE,
      offset,
      wanted: offset,
      waiting: -1,
      goal: null,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      stride: this.roll(id, ROLL_STRIDE, 0),
      hint: 0,
    };
    this.pose(person);
    this.people.push(person);
  }
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** What a roll is about when it is about the network rather than a person. */
const NETWORK = 'network';

/** Which decision a roll is for, so no two of them share a number. */
const ROLL_STYLE = 1;
const ROLL_OFFSET = 2;
const ROLL_PACE = 3;
const ROLL_STRIDE = 4;
const ROLL_GOAL = 5;
const ROLL_LINK = 6;
const ROLL_DOOR = 7;
const ROLL_SCATTER = 8;
const ROLL_ALONG = 9;
const ROLL_FACING = 10;
const ROLL_SIDESTEP = 11;

/**
 * FNV-1a over integers and text, with a final mix.
 *
 * Integer operations only — `Math.imul` is a 32-bit multiply and the shifts and
 * xors are exact — so the same inputs hash to the same number on any engine and
 * in any port that keeps the arithmetic 32-bit. The finaliser is there because
 * FNV's avalanche is poor in the high bits, which is exactly where a roll
 * converted to `[0, 1)` reads: two ids differing in their last character came out
 * with rolls a thousandth apart, so both took the same turning.
 */
const mixInt = (h: number, value: number): number => Math.imul(h ^ (value | 0), 0x01000193) >>> 0;

function mixText(h: number, text: string): number {
  for (let i = 0; i < text.length; i++) h = mixInt(h, text.charCodeAt(i));
  return h;
}

function avalanche(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

function mixDouble(h: number, value: number): number {
  _bits.setFloat64(0, value);
  return mixInt(mixInt(h, _bits.getInt32(0)), _bits.getInt32(4));
}

const _bits = new DataView(new ArrayBuffer(8));

/** A total order over walkers, for the checksum and for any tiebreak. */
const byId = (a: Pedestrian, b: Pedestrian): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
