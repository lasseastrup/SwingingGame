/**
 * Stand-in data for the UI sandbox (`?scene=ui`): a challenge list shaped like DESIGN §11, some
 * progress, and a fake game that produces snapshots and events, either on a script (for the HUD) or
 * from real input (so the tutorial can be played through with touch in the harness).
 *
 * Development only: the app never imports this.
 */
import type { FlowLevel, GameEvent, Hand, InputFrame, PlayerSnapshot, Progress } from '../../contracts/game';
import { DEFAULT_LOADOUT } from '../../contracts/cosmetics';
import { newPlayerSnapshot } from '../../contracts/game';
import { FAME_LEVELS, type GarageView } from '../../contracts/meta';
import { CATALOGUE } from '../../meta/catalogue';
import { dailyId, dayOf } from '../../modes/daily';
import { newProgress } from '../storage';
import { newHudInfo, type ChallengeDescriptor, type HudInfo } from '../types';

export const FAKE_CHALLENGES: ChallengeDescriptor[] = [
  { id: 'ring-avenue', name: 'Avenue Warm-up', description: 'A gentle run down the central avenue.', kind: 'rings', medalTimes: { gold: 48, silver: 60, bronze: 75 } },
  { id: 'ring-midtown', name: 'Midtown Weave', description: 'Thread the rings between the office blocks.', kind: 'rings', medalTimes: { gold: 55, silver: 68, bronze: 85 } },
  { id: 'ring-oldtown', name: 'Old Town Hop', description: 'Low roofs and tight corners: zip and hop.', kind: 'rings', medalTimes: { gold: 62, silver: 75, bronze: 95 } },
  { id: 'ring-harbour', name: 'Harbour Line', description: 'Sparse anchors over the docks. Plan your line.', kind: 'rings', medalTimes: { gold: 58, silver: 72, bronze: 90 } },
  { id: 'ring-downtown', name: 'Downtown Slalom', description: 'Weave between the towers at full speed.', kind: 'rings', medalTimes: { gold: 66, silver: 80, bronze: 100 } },
  { id: 'circuit', name: 'City Circuit', description: 'Once round downtown on the Ring, start line to start line.', kind: 'lap', medalTimes: { gold: 50, silver: 63, bronze: 80 } },
  { id: 'summit', name: 'The Summit', description: 'From the street to the tip of the Needle.', kind: 'summit', medalTimes: { gold: 32, silver: 42, bronze: 58 } },
  { id: 'flow-3', name: 'Flow State', description: 'Reach flow level 3.', kind: 'flow', medalTimes: { gold: 25, silver: 35, bronze: 50 } },
  { id: 'perfect-10', name: 'Perfect Ten', description: 'Chain ten perfect releases.', kind: 'flow', medalTimes: { gold: 40, silver: 55, bronze: 75 } },
];

/** Today's course as the game would put it up (`modes/daily.ts`), wherever it goes. */
export function fakeDaily(now = new Date()): ChallengeDescriptor {
  return { id: dailyId(dayOf(now)), name: 'Two Wrongs Make a Left', description: 'Today’s course. Everybody has the same one. Tomorrow it is gone.', kind: 'rings', medalTimes: { gold: 41, silver: 52, bronze: 66 }, daily: true };
}

/** Some medals and best times, as if a few challenges had been played, and three days in a row up to yesterday. */
export function fakeProgress(): Progress {
  const p = newProgress();
  p.bestTimes['ring-avenue'] = 46.82;
  p.medals['ring-avenue'] = 'gold';
  p.bestTimes['ring-midtown'] = 63.4;
  p.medals['ring-midtown'] = 'silver';
  p.bestTimes['ring-oldtown'] = 91.07;
  p.medals['ring-oldtown'] = 'bronze';
  p.bestTimes['ring-harbour'] = 104.5;
  p.sparks['1'] = Array.from({ length: 23 }, (_, i) => i * 3);
  Object.assign(p.stats, { dayRun: 3, dayBest: 5, days: 9, dayLast: dayOf(new Date()) - 1 });
  return p;
}

const FAKE_MISSIONS: Record<string, string> = { arms: 'CAR WITH ARMS?', pizza: 'CAR WITH PIZZA?', hat: 'CAR WITH HAT?', legs: 'CAR WITH LEGS', ticket: 'CAR WITH TICKET?', cow: 'CAR WITH COW?', disguise: 'CAR WITH DISGUISE?', friends: 'CAR WITH FRIENDS?', moon: 'CAR WITH MOON?', nana: 'CAR WITH NANA?' };

/** A garage a few missions in: some things owned, some within reach, some to be earned. */
export function fakeGarage(bolts = 1240): GarageView {
  const owned = new Set(['hat:cat', 'hat:pizza', 'hat:cone', 'gloves:mittens', 'paint:mint', 'wheels:donut', 'eyes:sleepy', 'horn:duck', 'trail:question']);
  const loadout = { ...DEFAULT_LOADOUT, hat: 'cone' as const, wheels: 'donut' as const };
  return {
    bolts,
    loadout,
    entries: CATALOGUE.map((item) => {
      const s = item.source;
      const own = s.by === 'start' || owned.has(`${item.slot}:${item.id}`);
      return {
        item,
        owned: own,
        equipped: loadout[item.slot] === item.id,
        affordable: s.by === 'bolts' && bolts >= s.price,
        hint: own ? null : s.by === 'mission' ? `Finish ${FAKE_MISSIONS[s.id]}` : s.by === 'fame' ? `Become ${FAME_LEVELS[s.level].name}` : s.by === 'gloves' ? `Find ${s.count} lost gloves` : s.by === 'medals' ? `Win ${s.count} medals` : null,
      };
    }),
  };
}

const PHASE_LEN = 8;

/** A fake game: snapshot, HUD info and this frame's events. */
export class FakeGame {
  readonly snapshot: PlayerSnapshot = newPlayerSnapshot();
  readonly info: HudInfo = newHudInfo();
  readonly events: GameEvent[] = [];
  time = 0;
  /** Leave `info.target` as the harness set it (the arrow pinned to a known place). */
  pinTarget = false;
  private cooldownLeft = 0;
  private flowValue = 34;
  // Input mode
  private hold = { left: -1, right: -1 };
  /** When each finger touched the glass (ms): taps and release timing use real time, like the game (DESIGN §2.2). */
  private pressedAt = { left: 0, right: 0 };
  private airborne = 0;

  constructor(
    public mode: 'auto' | 'input',
    readonly kind: 'free' | 'challenge' = 'free',
  ) {
    this.info.mode = kind;
    this.info.sparks = 23;
    this.info.sparksTotal = 150;
    this.info.ringsTotal = kind === 'challenge' ? 12 : 0;
    // Free Swing's tallies, as a run some way in would have them.
    const st = this.info.stats;
    st.show = kind === 'free';
    st.style = 1480;
    st.topSpeed = 39.4;
    st.longestChain = 9;
    st.laps = 1;
    this.snapshot.mode = 'swinging';
  }

  /** Advance by dt seconds; `input` drives the hands in input mode. */
  update(dt: number, input: InputFrame | null, width: number, height: number): void {
    this.events.length = 0;
    const t0 = this.time;
    this.time += dt;
    if (this.mode === 'auto') this.script(t0, this.time);
    else this.fromInput(dt, input);

    const s = this.snapshot;
    s.time = this.time;
    s.slingshotCooldown = this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
    const prevLevel = s.flowLevel;
    s.flow = this.flowValue;
    s.flowLevel = (this.flowValue >= 90 ? 3 : this.flowValue >= 60 ? 2 : this.flowValue >= 30 ? 1 : 0) as FlowLevel;
    if (s.flowLevel !== prevLevel) this.events.push({ type: 'flowLevel', level: s.flowLevel, previous: prevLevel });

    if (s.speed > this.info.stats.topSpeed) this.info.stats.topSpeed = s.speed;
    if (this.kind === 'challenge') this.info.time = this.time + 12.4;
    if (this.pinTarget) return;
    // The next ring circles round the screen, out of view, so the arrow has something to do.
    const a = this.time * 0.35;
    const t = this.info.target;
    t.show = true;
    t.x = width / 2 + Math.cos(a) * width * 0.9;
    t.y = height / 2 + Math.sin(a) * height * 1.1;
    t.behind = Math.cos(a) < -0.8;
    t.distance = 140 + 60 * Math.sin(a * 1.7);
  }

  /** Switch between the script and live input, starting from a clean state (no lines held). */
  setMode(mode: 'auto' | 'input'): void {
    this.mode = mode;
    this.hold.left = this.hold.right = -1;
    this.airborne = 0;
    rope(this.snapshot.left, false, false, false);
    rope(this.snapshot.right, false, false, false);
    this.snapshot.mode = 'airborne';
    this.snapshot.targetLeft.valid = this.snapshot.targetRight.valid = true;
  }

  /** Set the clock (screenshots of a known moment). */
  seek(time: number, width: number, height: number): void {
    this.time = 0;
    this.flowValue = 34;
    this.cooldownLeft = 0;
    const steps = Math.round(time * 60);
    for (let i = 0; i < steps; i++) this.update(1 / 60, null, width, height);
  }

  private script(t0: number, t1: number): void {
    const s = this.snapshot;
    const at = (x: number) => crossed(t0, t1, x);
    const p = t1 % PHASE_LEN;
    // Who holds a line when, within each 8 s phase.
    const right = p < 1.4 || (p >= 3.8 && p < 5.2) || (p >= 5.6 && p < 6.3);
    const left = (p >= 1.9 && p < 3.4) || (p >= 5.6 && p < 6.3);
    const flying = (p >= 1.9 && p < 2.0) || (p >= 3.8 && p < 3.9) || (p >= 5.6 && p < 5.7) || p < 0.1;
    rope(s.right, right, flying && right, p >= 5.6 && p < 6.3);
    rope(s.left, left, flying && left, p >= 5.6 && p < 6.3);
    s.targetLeft.valid = !(p >= 6.3 && p < 7.6);
    s.targetRight.valid = true;
    s.mode = right || left ? (p >= 5.6 && p < 6.3 ? 'slingshot' : 'swinging') : 'airborne';
    s.speed = 22 + 7 * Math.sin(t1 * 1.3) + this.flowValue * 0.08;
    this.flowValue = Math.min(99, this.flowValue + (t1 - t0) * 2.2);
    if (this.flowValue >= 98.9) this.flowValue = 31;

    for (let k = Math.floor(t0 / PHASE_LEN); k <= Math.floor(t1 / PHASE_LEN); k++) {
      const base = k * PHASE_LEN;
      if (at(base + 0)) this.fire('right');
      if (at(base + 1.4)) this.release('right', k % 2 === 1);
      if (at(base + 1.9)) this.fire('left');
      if (at(base + 3.4)) this.release('left', true);
      if (at(base + 3.8)) this.fire('right');
      if (at(base + 5.2)) this.release('right', false);
      if (at(base + 5.6)) {
        this.events.push({ type: 'slingshotFired' });
        this.fire('left');
        this.fire('right');
      }
      if (at(base + 6.3)) {
        this.events.push({ type: 'slingshotLaunched', speed: 38 });
        this.cooldownLeft = 3;
      }
      if (at(base + 6.8)) this.events.push({ type: 'lineFizzled', hand: 'left' });
      if (at(base + 3.0) || at(base + 7.0)) {
        this.info.sparks++;
        this.events.push({ type: 'collect', kind: 'spark', id: this.info.sparks, count: this.info.sparks, total: this.info.sparksTotal });
      }
      if (this.kind === 'challenge' && at(base + 4.5)) {
        this.info.rings = (this.info.rings + 1) % (this.info.ringsTotal + 1);
        this.events.push({ type: 'ringPassed', index: this.info.rings - 1, total: this.info.ringsTotal });
      }
    }
  }

  private fromInput(dt: number, input: InputFrame | null): void {
    const s = this.snapshot;
    for (const e of input?.events ?? []) {
      if (e.kind === 'press') {
        const valid = e.hand === 'left' ? s.targetLeft.valid : s.targetRight.valid;
        if (!valid) {
          this.events.push({ type: 'lineFizzled', hand: e.hand });
          continue;
        }
        this.fire(e.hand);
        this.hold[e.hand] = 0;
        this.pressedAt[e.hand] = e.time;
      } else if (this.hold[e.hand] >= 0) {
        const held = (e.time - this.pressedAt[e.hand]) / 1000;
        this.hold[e.hand] = -1;
        rope(s[e.hand], false, false, false);
        if (held < 0.18) {
          this.events.push({ type: 'zip', hand: e.hand });
        } else {
          // A release between 0.7 and 1.1 s after the press counts as "on the upswing".
          const sweet = held > 0.55 && held < 1.3;
          const perfect = held > 0.7 && held < 1.1;
          this.release(e.hand, perfect, sweet ? 4 : 0);
        }
      }
    }
    let swinging = false;
    for (const hand of ['left', 'right'] as Hand[]) {
      if (this.hold[hand] < 0) continue;
      this.hold[hand] += dt;
      rope(s[hand], true, this.hold[hand] < 0.1, false);
      swinging = true;
    }
    this.airborne = swinging ? 0 : this.airborne + dt;
    // Down on the ground after a while without a line, in a plaza with nothing to swing from. Long
    // enough that the tutorial's zip prompt comes up while still in the air.
    const grounded = this.airborne > 3.2;
    s.mode = swinging ? 'swinging' : grounded ? 'running' : 'airborne';
    s.targetLeft.valid = !grounded;
    s.targetRight.valid = !grounded;
    s.speed = Math.max(4, Math.min(42, s.speed + (swinging ? 6 : grounded ? -8 : -1) * dt));
    this.flowValue = Math.max(0, Math.min(100, this.flowValue + (swinging ? 3 : grounded ? -10 : -0.5) * dt));
  }

  private fire(hand: Hand): void {
    const target = hand === 'left' ? this.snapshot.targetLeft.point : this.snapshot.targetRight.point;
    this.events.push({ type: 'lineFired', hand, target });
  }

  private release(hand: Hand, perfect: boolean, boost = perfect ? 6 : 2): void {
    if (perfect) this.flowValue = Math.min(100, this.flowValue + 15);
    this.info.stats.style += (perfect ? 45 : 15) * (1 + this.snapshot.flowLevel);
    this.events.push({ type: 'lineReleased', hand, quality: perfect ? 1 : 0.5, perfect, boost, streak: perfect ? 1 : 0 });
  }
}

function crossed(t0: number, t1: number, x: number): boolean {
  return t0 <= x && x < t1;
}

function rope(r: PlayerSnapshot['left'], active: boolean, flying: boolean, elastic: boolean): void {
  r.active = active;
  r.phase = flying ? 'flying' : 'attached';
  r.elastic = elastic;
  r.tension = active && !flying ? 1 : 0;
}
