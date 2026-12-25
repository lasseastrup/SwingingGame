/**
 * The story from beginning to end: the advert the first time, then a city to play in with somebody in
 * it holding a question mark over their head, then the next mission, until there are none left. It also
 * runs whatever mission is asked for again from the map, and takes up the one that somebody has left in
 * the middle. Nothing else begins by itself: whoever comes back to a free city keeps it.
 *
 * The app calls it at fixed points of a frame: `steer` between the input and the simulation, `onEvent`
 * for everything that happens, `update` after the play layer, `view` once the chase camera has its
 * place, `present` when the camera is where it will be.
 */
import type { Point2 } from '../contracts/city';
import type { GameEvent, InputFrame } from '../contracts/game';
import type { Actor, WaypointView } from '../contracts/story';
import { newGroundSample, type Vec3 } from '../contracts/world';
import { addScaled, clamp, copy, dist, len, normalize, scale, v3 } from '../sim/vec';
import type { View } from './camera';
import type { Flow, Task } from './flow';
import type { StoryHost } from './host';
import { asks, type Mission } from './mission';
import { highStreet } from './missions/arms';
import { hourAt } from './missions/kit';
import { streets, type Moment, type MomentHost } from './moments';
import { Quips } from './quips';
import { sceneLines } from './script';
import { SilentVoice } from './speech';
import { Production, Stage } from './stage';

/** What the app does about a finished mission: hands out what it earned. */
export interface Rewards {
  /** Returns what is new in the garage. */
  mission(m: Mission, first: boolean): { name: string; slot: string }[];
  save(): void;
  /** A front page is out (a mission's, or something from the street): its photograph is on every screen in the city. */
  news?(photo: HTMLCanvasElement | null, headline: string, mission?: Mission): void;
  /** The credits have been sat through. */
  credits?(): void;
  /** Something in the street between two missions went well. */
  moment?(m: Moment): void;
  /** How often that one has. */
  moments?(id: string): number;
}

export interface StoryScript {
  advert(k: Stage): Flow;
  missions: readonly Mission[];
  /** After the last one, before its front page: the credits and what comes after them. */
  credits(k: Stage): Flow;
  /** Every letter the credits are written in. */
  letters?: string;
}

/** The Moon by chapter (missions done): how near it has come, and how much of a face it has. */
const MOON_SIZE = [1, 1.2, 1.4, 1.7, 2.1, 2.7, 3.4, 4.4, 6, 9, 2.6];
/** Degrees above the roofs at the end of the high street. */
const MOON_HEIGHT = [15, 16, 18, 20, 23, 27, 32, 38, 50, 72, 20];
const MOON_FACE = [0, 0.04, 0.08, 0.14, 0.2, 0.3, 0.45, 0.6, 0.85, 1, 1];

/** A mark further than this above the ground (m) is up on something: nobody's head is there who stands in the street. */
const HIGH = 5;
/**
 * Whoever has been as near a mark as this (m along the ground, however high above it) for so long (s) has not just come by.
 * Swung off too far and coming round again they are not back at the start: it takes twice as long to be forgotten.
 */
const AROUND = 70;
const STAYS = 7;
const STAYED = 10;
/** Higher than this above the street (m) nobody can be dived down to: that is the sky, and it is white up there. */
const SKY = 500;
const WHITE = '#ffffff';
/** What is between the stars. */
const DARK = '#0b1030';

/** Which mission, who has asked for it if somebody has, and the beat of it to begin at. */
interface Cue {
  mission: Mission;
  giver: Actor | null;
  from: number;
}

export class Story {
  readonly s: Production;
  readonly quips: Quips;
  private flow: Flow | null = null;
  private root: Stage | null = null;
  private current: Mission | null = null;
  private wanted: Mission | null = null;
  /** Kept between frames for the interface. */
  private readonly views: WaypointView[] = [];
  private shown = 0;
  private readonly projected = { x: 0, y: 0, behind: false };
  /**
   * The marked places, as of the last `present`, for the arms (`Simulation.setGoals`): in reach of one, HAND goes
   * there. In the free city a mark is an offer, and counts if it is up high: on a roof, or in the air. Down in the
   * streets HAND is for swinging, whoever stands there and waves; but who swings round and round over somebody's head
   * wants to get down to them.
   */
  readonly goals: readonly Vec3[] = Array.from({ length: 8 }, () => v3());
  goalCount = 0;
  /** And every place that shows a marker, for the thumb (`RoadSteer.setMarks`). */
  readonly marks: readonly Vec3[] = Array.from({ length: 16 }, () => v3());
  markCount = 0;
  private readonly under = newGroundSample();
  /** Story time at the last `present` (s). */
  private presented = 0;
  private night = 0;
  private rain = 0;
  /** The mission just played runs straight into the next. */
  private leads = false;

  constructor(
    readonly host: StoryHost,
    private readonly script: StoryScript,
    private readonly rewards: Rewards,
  ) {
    this.s = new Production(host);
    this.quips = new Quips(this.s);
  }

  get missions(): readonly Mission[] {
    return this.script.missions;
  }
  get mission(): Mission | null {
    return this.current;
  }
  /** In the middle of something that a change of place would ruin. */
  get busy(): boolean {
    return this.current !== null;
  }
  get finished(): boolean {
    return this.next === null;
  }
  /** The first one not done yet. */
  get next(): Mission | null {
    return this.script.missions.find((m) => !this.host.progress.done.includes(m.id)) ?? null;
  }
  /** The one somebody is in the middle of, also while they are in the menu or on a course: it is where Play goes on. */
  get left(): Mission | null {
    return this.page?.mission ?? null;
  }
  private get page(): Cue | null {
    const at = this.host.progress.bookmark;
    const mission = at && this.script.missions.find((m) => m.id === at.mission);
    // (From the top, if that beat has been written out of it since.)
    return mission ? { mission, giver: null, from: Math.max(0, mission.beats.indexOf(at.beat)) } : null;
  }
  /** The one furthest on that is done: what the papers are still full of. */
  get last(): Mission | null {
    return this.script.missions.filter((m) => this.isDone(m.id)).at(-1) ?? null;
  }
  /** The one in which one learns to be a car with arms. */
  get first(): Mission {
    return this.script.missions[0];
  }
  isDone(id: string): boolean {
    return this.host.progress.done.includes(id);
  }

  // -------------------------------------------------------------------------------------------
  // The app's calls

  /** Play was pressed: the story goes on from where it was left. */
  begin(): void {
    if (this.flow) return;
    this.root = new Stage(this.s);
    this.flow = this.root.run(this.campaign(this.root));
  }

  /**
   * Play was pressed, and nobody sees the street yet: the stage is set for whatever comes first, down to the spot the
   * car stands on, and waits for the first `update`. True when a dive can come down there. None can to the commercial,
   * to the Moon or into the sky that two missions begin in: those come out of the dark, or out of the white.
   */
  ready(): boolean {
    const { host, s } = this;
    if (!host.progress.opened && !this.wanted) {
      // It says itself when the curtain goes up.
      host.ui.fade(1, 0);
      return false;
    }
    s.hero.update();
    s.setting = true;
    this.begin();
    this.flow?.next();
    s.setting = false;
    const dive = !s.away && s.hero.now.altitude < SKY;
    // The sun and the Moon have as long as the dive takes to get where they are wanted.
    host.look.snap = !dive;
    if (!dive) {
      host.ui.fade(1, 0, s.away ? DARK : WHITE);
      host.ui.fade(0, 1);
    }
    return dive;
  }

  /** A mission by choice, from the map: now, whichever is on. */
  start(id: string): boolean {
    const m = this.script.missions.find((x) => x.id === id);
    if (!m) return false;
    if (this.current) this.abort();
    this.wanted = m;
    this.begin();
    return true;
  }

  /** Not now: out of the mission and into the free city. Whoever has asked goes back to where they stood, and waits. */
  leave(): void {
    this.abort();
    this.host.progress.bookmark = null;
    this.rewards.save();
  }

  /** Something else in place of the story: the shots of a film are played by the same rules (tools/trailer). */
  direct(play: (k: Stage) => Flow): void {
    this.abort();
    const k = (this.root = new Stage(this.s));
    this.flow = k.run(play(k));
  }

  /** Drop everything (quitting to the menu, another planet): nothing of it is left on the street, but the bookmark is in it. */
  abort(): void {
    const { flow, root } = this;
    this.flow = null;
    this.root = null;
    this.wanted = null;
    if (!flow) return;
    flow.return(undefined);
    root?.end();
    this.current = null;
    this.leads = false;
    this.s.speech.hush();
    this.s.camera.reset();
    this.host.ui.clear();
    this.tidy();
  }

  get running(): boolean {
    return this.flow !== null;
  }

  steer(input: InputFrame, now: number): InputFrame {
    this.s.input = input;
    return this.s.hero.steer(input, now);
  }

  onEvent(e: GameEvent): void {
    this.s.news.push(e);
    for (const f of this.s.listeners) f(e);
    this.quips.onEvent(e);
  }

  /** `dt` seconds as the player lives them, `gdt` as the city does. */
  update(dt: number, gdt: number, weather: { night: number; rain: number }): void {
    const { s } = this;
    s.dt = dt;
    s.gdt = gdt;
    s.time += dt;
    this.night = weather.night;
    this.rain = weather.rain;
    s.hero.update();
    if (this.host.voice instanceof SilentVoice) this.host.voice.update(dt);
    if (this.flow && this.flow.next().done) {
      this.flow = null;
      this.root = null;
    }
    for (const t of s.ticks) t(gdt, dt);
    s.objective?.tick(gdt);
    const quip = this.quips.update(dt, s.hero.speed > 3 || !s.hero.grounded, this.night > 0.6, this.rain > 0.3);
    if (quip && this.root) this.root.fork(s.speech.say(quip, { patience: 1 }));
    s.speech.update(dt);
    s.news.length = 0;
  }

  /** The story's camera over the chase camera's view. */
  view(dt: number, v: View): void {
    this.s.camera.apply(dt, v);
    const ears = this.s.speech.ears;
    ears.position.x = v.position.x;
    ears.position.y = v.position.y;
    ears.position.z = v.position.z;
    ears.forward.x = v.target.x - v.position.x;
    ears.forward.y = v.target.y - v.position.y;
    ears.forward.z = v.target.z - v.position.z;
    ears.up.x = v.up.x;
    ears.up.y = v.up.y;
    ears.up.z = v.up.z;
  }

  /** Where the markers are on the screen, once the camera has its place. */
  present(): void {
    const { host, s } = this;
    const { width, height } = host.screen;
    let n = 0;
    const dt = Math.max(0, s.time - this.presented);
    this.presented = s.time;
    this.goalCount = this.markCount = 0;
    for (const m of s.markers) {
      if (m.hidden?.()) continue;
      const at: Vec3 = typeof m.at === 'function' ? m.at() : m.at;
      const far = dist(at, s.hero.at);
      const over = len(s.hero.at) - len(at);
      const about = far * far - over * over < AROUND * AROUND;
      m.about = clamp(m.about + (about ? dt : -dt / 2), 0, STAYED);
      const meant = !m.aside && (this.busy || this.isHigh(at) || (about && m.about > STAYS));
      if (meant && this.goalCount < this.goals.length) copy(this.goals[this.goalCount++], at);
      if (this.markCount < this.marks.length) copy(this.marks[this.markCount++], at);
      const v = (this.views[n] ??= { id: '', kind: 'objective', x: 0, y: 0, offScreen: false, angle: 0, distance: 0 });
      host.project(at, this.projected);
      const p = this.projected;
      const cx = width / 2;
      const cy = height / 2;
      // What is behind the camera comes out mirrored: turn it round and put it at the edge.
      const dx = p.behind ? cx - p.x : p.x - cx;
      const dy = p.behind ? Math.abs(cy - p.y) + height * 0.2 : p.y - cy;
      const mx = cx - 46;
      const my = cy - 46;
      v.id = m.id;
      v.kind = m.kind;
      v.label = m.label;
      v.distance = far;
      v.offScreen = p.behind || Math.abs(dx) > mx || Math.abs(dy) > my;
      const k = v.offScreen ? Math.min(mx / Math.max(1, Math.abs(dx)), my / Math.max(1, Math.abs(dy))) : 1;
      v.x = cx + dx * k;
      v.y = cy + dy * k;
      v.angle = Math.atan2(dy, dx);
      n++;
    }
    if (n > 0 || this.shown > 0) host.ui.waypoints(this.views, n);
    this.shown = n;
  }

  /** Out of reach from the street: up there somebody waits for whoever has arms. */
  private isHigh(at: Vec3): boolean {
    return len(at) - this.host.query.groundAt(at, this.under).radius > HIGH;
  }

  // -------------------------------------------------------------------------------------------
  // The story

  private *campaign(k: Stage): Flow {
    const p = this.host.progress;
    this.sky();
    if (!p.opened && !this.wanted) {
      this.preload(['advert', 'title', 'arms']);
      yield* k.part((a) => this.script.advert(a));
      p.opened = true;
      this.rewards.save();
      const first = this.script.missions[0];
      if (first && !this.isDone(first.id)) yield* this.run({ mission: first, giver: null, from: 0 });
    }
    const { page } = this;
    if (page && !this.wanted) yield* this.run(page);
    for (;;) yield* this.run(yield* k.part((r) => this.roam(r)));
  }

  /**
   * The city is the player's, for as long as they like. Somebody somewhere has a question mark over their head; until
   * they get their five, or a mission is picked from the map, nothing takes the car anywhere.
   */
  private *roam(k: Stage): Flow<Cue> {
    const { host } = this;
    if (this.wanted) return this.take();
    if (!this.leads) host.music('play');
    this.quips.gary = true;
    k.own(() => void (this.quips.gary = false));
    // What was left to say about the last one.
    this.call = null;
    for (const m of this.script.missions) {
      const flag = `after.${m.id}`;
      if (!m.after || !this.isDone(m.id) || host.progress.flags.includes(flag)) continue;
      const after = m.after.bind(m);
      this.call = k.fork(
        (function* () {
          yield* k.wait(4);
          yield* after(k);
          host.progress.flags.push(flag);
        })(),
      );
      break;
    }
    const next = this.next;
    if (!next) {
      this.preload(['moment', 'free', 'bark']);
      this.street(k, null);
      yield* k.until(() => this.wanted !== null);
      return this.take();
    }
    this.preload([...next.scenes, 'title', 'free', 'bark']);
    host.pieces.prepare?.(next.furniture ?? []);
    // On the heels of the one before.
    if (this.leads) return { mission: next, giver: null, from: 0 };
    const spot = asks(next, k.places);
    this.preload(['moment']);
    this.street(k, [spot.x, spot.z]);
    const giver = host.cast.create(next.giver.who, next.giver.options);
    giver.place(spot.point, spot.ahead);
    giver.visible = true;
    giver.mark('question');
    let taken = false;
    k.own(() => {
      if (!taken) host.cast.remove(giver);
    });
    const head = v3();
    k.marker(() => giver.head(head), { kind: 'mission', label: `${next.title.lead} ${next.title.word}` });
    k.each(() => {
      const near = dist(giver.position(head), k.hero.at) < 26;
      giver.face(near ? k.hero.at : null);
    });
    // They keep a hand up; the wave from across the road is for those who have not noticed.
    let met = false;
    k.fork(
      (function* () {
        yield* k.five(giver, { reach: 7.5 });
        met = true;
      })(),
    );
    yield* k.until(() => met || this.wanted !== null);
    if (!met) return this.take();
    taken = true;
    giver.mark(null);
    return { mission: next, giver, from: Math.max(0, next.beats.indexOf(next.giver.beat ?? '')) };
  }

  /** Something is always going on somewhere, until a mission wants the street for itself. */
  private street(k: Stage, taken: Point2 | null): void {
    k.fork(streets(k, this.sidewalk, taken));
  }

  /** Whoever rings between two missions, until they have hung up. */
  private call: Task | null = null;

  private readonly sidewalk: MomentHost = {
    asked: null,
    onThePhone: () => this.call !== null && !this.call.done,
    isDone: (id) => this.isDone(id),
    seen: (id) => this.rewards.moments?.(id) ?? 0,
    won: (m, k) => {
      k.shout(m.won, 'great');
      if (m.headline && this.s.photo) this.rewards.news?.(this.s.photo, m.headline);
      this.rewards.moment?.(m);
      this.rewards.save();
    },
  };

  /** Have this happen in the next street, whoever's turn it is (`MOMENTS`). */
  arrange(id: string): void {
    this.sidewalk.asked = id;
  }

  private take(): Cue {
    const mission = this.wanted!;
    this.wanted = null;
    return { mission, giver: null, from: 0 };
  }

  private *run({ mission: m, giver, from }: Cue): Flow {
    const { host, s } = this;
    this.leads = false;
    const first = !this.isDone(m.id);
    this.current = m;
    s.photo = null;
    s.photoTaken = false;
    s.beats = m.beats;
    s.from = from;
    s.reached = (beat) => {
      host.progress.bookmark = { mission: m.id, beat };
      this.rewards.save();
    };
    // In the middle of it, what was to be heard has been put on already.
    if (from > 0) host.music('play');
    host.controls('stick');
    host.emit({ type: 'missionStart', id: m.id });
    this.preload([...m.scenes, 'title']);
    host.pieces.prepare?.(m.furniture ?? []);
    // The names on the road, while there is still something else to look at.
    if (m === this.script.missions[this.script.missions.length - 1]) host.pieces.prepare?.([], this.script.letters);
    const k = new Stage(s);
    if (giver) k.adopt(giver);
    if (m.hour !== undefined) k.look({ hour: hourAt(m.where(k.places), m.hour), snap: true });
    try {
      yield* k.run(m.play(k, giver));
      host.progress.bookmark = null;
      if (first) host.progress.done.push(m.id);
      host.emit({ type: 'missionEnd', id: m.id });
      const unlocked = this.rewards.mission(m, first);
      this.rewards.save();
      const following = this.script.missions[this.script.missions.indexOf(m) + 1];
      this.leads = m.leadsOn === true && following !== undefined && !this.isDone(following.id) && !this.wanted;
      // The credits belong to the last one, every time it is played.
      if (m === this.script.missions[this.script.missions.length - 1]) {
        yield* k.part((c) => this.script.credits(c));
        this.rewards.credits?.();
      }
      if (!this.leads) yield* this.frontPage(k, m, unlocked);
    } finally {
      s.reached = () => undefined;
      k.end();
      this.current = null;
      this.tidy();
      this.sky();
    }
  }

  /** The graphics card has gone, and what was photographed went with it (render/canvases.ts): the front page takes another. */
  losePhotograph(): void {
    this.s.photo = null;
    this.s.photoTaken = false;
  }

  /** The Handover, special edition. */
  private *frontPage(k: Stage, m: Mission, unlocked: { name: string; slot: string }[]): Flow {
    if (!k.s.photoTaken) k.photograph();
    // The picture is taken by the next frame drawn; it is worth waiting a moment for.
    yield* k.until(() => k.s.photo !== null, 1.2);
    this.rewards.news?.(k.s.photo, m.front.headline, m);
    let on = false;
    const free = k.hero.hold();
    k.host.music('results');
    k.ui.result({
      title: `${m.title.lead} ${m.title.word}`,
      headline: m.front.headline,
      subhead: m.front.subhead,
      photo: k.s.photo,
      fans: m.reward.fans,
      bolts: m.reward.bolts,
      unlocked,
      next: () => void (on = true),
    });
    yield* k.until(() => on);
    k.ui.result(null);
    free();
  }

  /** An ordinary car in an ordinary city again. */
  private tidy(): void {
    const { host, s } = this;
    host.controls(null);
    host.elsewhere(null);
    host.wear(null);
    host.play.reset();
    host.sim.setGravity(1);
    host.sim.look(0, 0);
    host.sim.zoom(1);
    s.hero.speedLimit(Infinity);
    host.staging(false);
    s.objective = null;
  }

  /** The Moon, as near as it has come by now. */
  private sky(): void {
    const n = Math.min(this.script.missions.filter((m) => this.isDone(m.id)).length, MOON_SIZE.length - 1);
    const look = this.host.look;
    look.moonSize = MOON_SIZE[n];
    look.moonFace = MOON_FACE[n];
    look.moonEyes = n >= 8 ? 1 : 0;
    look.moonArms = this.finished;
    look.moonToward = this.moonPlace(n);
  }

  /** It hangs at the end of the high street, a little higher and a little nearer every time one looks. */
  private moonPlace(n: number): Vec3 {
    const { places } = this.host;
    const street = highStreet(places);
    const s = places.on(street, street.length / 2);
    const up = v3();
    normalize(up, s.point);
    const height = (MOON_HEIGHT[n] * Math.PI) / 180;
    scale(up, up, Math.sin(height));
    return addScaled(v3(), up, s.ahead, Math.cos(height));
  }

  private preload(scenes: readonly string[]): void {
    this.host.voice.preload(scenes.flatMap(sceneLines));
  }
}
