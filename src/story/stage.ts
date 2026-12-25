/**
 * The stage: everything a mission may ask for, in the words a script would use. A mission is a flow
 * (`flow.ts`) that is handed a stage `k` and says what happens: `yield* k.say('arms.castle')`.
 *
 * Whatever a stage puts out (people, vehicles, markers, a sky, a rule) belongs to it and is cleared
 * away when it ends, however it ends: played to the end, failed, skipped or quit. A stage may have
 * parts, each a stage of its own: a scene with the camera on it, or an attempt that can go wrong and
 * start over.
 */
import type { GameEvent, GameEventType, InputFrame } from '../contracts/game';
import { newInputFrame } from '../contracts/game';
import type { CrowdGroup, CrowdMood, DynamicBody, VehicleKind } from '../contracts/life';
import type { LookState } from '../contracts/look';
import type { Actor, ActorGesture, ActorOptions, CarryId, CastId, ObjectiveView, PromptView, SpeakerId, TitleCard, WaypointView } from '../contracts/story';
import { TITLE_WORD_AT } from '../contracts/story';
import type { AudioScene, BurstKind } from '../contracts/systems';
import type { Point2 } from '../contracts/city';
import type { Vec3 } from '../contracts/world';
import type { Catcher, FiveOffer, Slappable } from '../play/index';
import { addScaled, copy, cross, dist, len, normalize, projectOnPlane, rotateAround, scale, sub, v3 } from '../sim/vec';
import { around, over, smooth, StageCamera, type AroundOptions, type At, type OverOptions, type Shot } from './camera';
import { Flows, type Flow, type Task } from './flow';
import { Hero } from './hero';
import { Lens } from './lens';
import type { Elsewhere, StoryHost } from './host';
import type { Piece, PieceKind } from './pieces';
import type { Spot } from './places';
import { Ride } from './ride';
import { Speech, type SayOptions } from './speech';

/** Thrown by `k.fail()`: this attempt is over, try again. */
export class Failed extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export interface Marker {
  id: string;
  kind: WaypointView['kind'];
  at: At;
  label?: string;
  /** Out of sight while this says so. */
  hidden?: () => boolean;
  /** Only pointed at: nowhere the car is to go, so HAND does not take it there. */
  aside?: boolean;
  /** For how long the car has been about it (s); it runs down again while the car is not. The story keeps this itself. */
  about: number;
  remove(): void;
}

/** Something only a real player can do; the robot is let off by `grant`. */
export interface Wish {
  what: string;
  open(): boolean;
  grant(): void;
}

const get = (a: At): Vec3 => (typeof a === 'function' ? a() : a);

/** What every stage of a story shares: the clock, the camera, the car, the voices, the news. */
export class Production {
  readonly camera: StageCamera;
  readonly speech: Speech;
  readonly hero: Hero;
  /** This frame, in seconds as the player lives them, and as the city does (slow motion makes those shorter). */
  dt = 1 / 60;
  gdt = 1 / 60;
  /** Seconds the story has run. */
  time = 0;
  /** A scene is being skipped: nobody waits for anything. */
  fast = false;
  /** What skips the scene that is on, if it may be skipped. */
  skip: (() => void) | null = null;
  /** What the player's fingers are doing, whoever holds the reins. */
  input: InputFrame = newInputFrame();
  /** What has happened since the last frame. */
  readonly news: GameEvent[] = [];
  readonly listeners = new Set<(e: GameEvent) => void>();
  readonly ticks = new Set<(gdt: number, dt: number) => void>();
  readonly markers = new Set<Marker>();
  /** Deeds too physical for the robot that plays the story when nobody else does (robot.ts). */
  readonly wishes = new Set<Wish>();
  objective: Objective | null = null;
  /** What the bubble beside the buttons says. */
  asks: PromptView | null = null;
  /** The picture for the front page. */
  photo: HTMLCanvasElement | null = null;
  photoTaken = false;
  /** The beats of the mission that is on (`Mission.beats`), and which of them it is taken up at. */
  beats: readonly string[] = [];
  from = 0;
  /** A beat begins: somewhere to come back to. */
  reached: (beat: string) => void = () => undefined;
  /** The stage is being set with the curtain down (`Story.ready`): what is to happen on it waits until somebody looks. */
  setting = false;
  /** On another world than ours (`Stage.visit`). */
  away = false;
  private markerIds = 0;

  constructor(readonly host: StoryHost) {
    this.camera = new StageCamera(host.leafy, host.places.poles);
    const lens = new Lens(host);
    this.camera.onCut = (shot) => lens.clear(shot);
    this.speech = new Speech(host.voice, host.ui);
    this.hero = new Hero(host, () => this.fast);
  }

  nextId(): string {
    return `m${++this.markerIds}`;
  }
}

/** What the player is asked to do, as the interface shows it. */
export class Objective {
  readonly view: ObjectiveView;
  private dirty = true;
  private ticking = 0;
  private lastSecond = -1;

  constructor(
    private readonly s: Production,
    text: string,
    total?: number,
  ) {
    this.view = { text };
    if (total !== undefined) this.view.count = { value: 0, total };
  }

  get value(): number {
    return this.view.count?.value ?? 0;
  }
  /** One more of whatever is counted. */
  add(n = 1): void {
    if (!this.view.count) return;
    this.view.count.value = Math.min(this.view.count.total, this.view.count.value + n);
    this.dirty = true;
    this.s.host.emit({ type: 'objective' });
  }
  get full(): boolean {
    const c = this.view.count;
    return c !== undefined && c.value >= c.total;
  }
  text(t: string): void {
    if (this.view.text === t) return;
    this.view.text = t;
    this.dirty = true;
  }
  meter(value: number, label: string, tone: 'good' | 'warn' | 'bad' = value > 0.5 ? 'good' : value > 0.2 ? 'warn' : 'bad'): void {
    this.view.meter = { value, label, tone };
    this.dirty = true;
  }
  /** Seconds to go, from now; `up` counts how long it is taking instead. */
  clock(seconds: number, up = false): void {
    this.view.timer = { seconds, up };
    this.ticking = up ? 1 : -1;
    this.dirty = true;
  }
  get left(): number {
    return this.view.timer?.seconds ?? 0;
  }
  stopClock(): void {
    this.ticking = 0;
  }
  tick(gdt: number): void {
    const t = this.view.timer;
    if (t && this.ticking !== 0) {
      t.seconds = Math.max(0, t.seconds + this.ticking * gdt);
      this.dirty = true;
      const whole = Math.ceil(t.seconds);
      if (this.ticking < 0 && whole !== this.lastSecond && whole <= 10 && whole > 0) this.s.host.emit({ type: 'cue', cue: whole <= 3 ? 'timerWarn' : 'timerTick' });
      this.lastSecond = whole;
    }
    if (!this.dirty) return;
    this.dirty = false;
    this.s.host.ui.objective(this.view);
  }
}

export class Stage {
  readonly host: StoryHost;
  readonly hero: Hero;
  readonly camera: StageCamera;
  readonly speech: Speech;
  private readonly flows = new Flows();
  private readonly undo: (() => void)[] = [];
  private over = false;

  constructor(readonly s: Production) {
    this.host = s.host;
    this.hero = s.hero;
    this.camera = s.camera;
    this.speech = s.speech;
  }

  get places() {
    return this.host.places;
  }
  get play() {
    return this.host.play;
  }
  get ui() {
    return this.host.ui;
  }
  get time(): number {
    return this.s.time;
  }
  get dt(): number {
    return this.s.dt;
  }
  get gdt(): number {
    return this.s.gdt;
  }
  get fast(): boolean {
    return this.s.fast;
  }

  // -------------------------------------------------------------------------------------------
  // What belongs to the stage, and its end

  /** Do this when the stage ends, or when the returned function is called, whichever is first. */
  own(undo: () => void): () => void {
    let on = true;
    const once = () => {
      if (!on) return;
      on = false;
      const i = this.undo.indexOf(once);
      if (i >= 0) this.undo.splice(i, 1);
      undo();
    };
    this.undo.push(once);
    return once;
  }

  /** Clear everything away, last things first. */
  end(): void {
    if (this.over) return;
    this.over = true;
    this.flows.cancel();
    while (this.undo.length > 0) this.undo[this.undo.length - 1]();
  }

  /** Play a flow with everything it sets off beside itself, until it is done. */
  *run<T>(flow: Flow<T>): Flow<T> {
    let result: T | undefined;
    const main = this.flows.run(
      (function* () {
        result = yield* flow;
      })(),
    );
    while (!main.done) {
      yield;
      this.flows.update();
    }
    return result as T;
  }

  /** Something that goes on beside the script, for as long as the stage stands. */
  fork(flow: Flow<unknown>): Task {
    return this.flows.run(flow);
  }

  /** A part of the script with things of its own, cleared away at its end. */
  *part<T>(script: (k: Stage) => Flow<T>): Flow<T> {
    const k = new Stage(this.s);
    try {
      return yield* k.run(script(k));
    } finally {
      k.end();
    }
  }

  /**
   * A beat of the mission: a part one can come back to. Whoever leaves in the middle of one goes on from its
   * beginning (`StoryProgress.bookmark`), and the beats before it are passed over: what those would have left
   * behind, and where the car would be by then, is for `before` to arrange. It is asked only when the mission is
   * taken up here, which for the first beat is also when it is played from the top.
   */
  *beat(name: string, script: (k: Stage) => Flow, before?: () => void): Flow {
    const { s } = this;
    const n = s.beats.indexOf(name);
    if (n < 0) throw new Error(`“${name}” is not among the beats of this mission`);
    if (n < s.from) return;
    if (n === s.from) {
      before?.();
      if (s.setting) yield;
    }
    s.reached(name);
    yield* this.part(script);
  }

  /** This attempt is over (thrown: nothing after it runs). */
  fail(reason: string): never {
    throw new Failed(reason);
  }

  /**
   * Play a part again and again until it goes well; `again` comes between, in the dark. Both are told the
   * how manieth time it is: a story is for everybody, and what has gone wrong before should go easier now.
   */
  *attempt(script: (k: Stage, tries: number) => Flow, again: (k: Stage, reason: string, tries: number) => Flow): Flow {
    for (let tries = 1; ; tries++) {
      try {
        yield* this.part((k) => script(k, tries));
        return;
      } catch (e) {
        if (!(e instanceof Failed)) throw e;
        this.play.clock.slowTo(1, 0);
        this.play.throws.clear();
        yield* this.part((k) => again(k, e.reason, tries));
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Time

  *wait(seconds: number): Flow {
    let left = seconds;
    while (left > 0 && !this.s.fast) {
      yield;
      left -= this.s.dt;
    }
  }

  /** Until something is so; false when it took longer than `timeout`. */
  *until(so: () => boolean, timeout = Infinity): Flow<boolean> {
    let left = timeout;
    while (!so()) {
      if (this.s.fast || left <= 0) return false;
      yield;
      left -= this.s.dt;
    }
    return true;
  }

  /** The next event of a kind (that pleases `suits`); null after `timeout`. */
  *event<T extends GameEventType>(type: T, suits?: (e: Extract<GameEvent, { type: T }>) => boolean, timeout = Infinity): Flow<Extract<GameEvent, { type: T }> | null> {
    let left = timeout;
    yield; // what already happened this frame is not next
    for (;;) {
      for (const e of this.s.news) if (e.type === type && (!suits || suits(e as Extract<GameEvent, { type: T }>))) return e as Extract<GameEvent, { type: T }>;
      if (this.s.fast || left <= 0) return null;
      yield;
      left -= this.s.dt;
    }
  }

  on<T extends GameEventType>(type: T, then: (e: Extract<GameEvent, { type: T }>) => void): () => void {
    const f = (e: GameEvent) => {
      if (e.type === type) then(e as Extract<GameEvent, { type: T }>);
    };
    this.s.listeners.add(f);
    return this.own(() => this.s.listeners.delete(f));
  }

  /** Every frame, with the city's seconds and the player's. */
  each(tick: (gdt: number, dt: number) => void): () => void {
    this.s.ticks.add(tick);
    return this.own(() => this.s.ticks.delete(tick));
  }

  /** Slow motion (1 is over). */
  slow(factor: number, seconds = 0.3): void {
    this.play.clock.slowTo(factor, seconds);
  }

  // -------------------------------------------------------------------------------------------
  // Words

  *say(id: string, o?: SayOptions): Flow {
    if (this.s.fast) return;
    yield* this.speech.say(id, o);
    yield* this.wait(o?.gap ?? 0.18);
  }

  /** Lines one after another; a number is a pause, a function something that happens then. */
  *talk(...script: (string | number | (() => void))[]): Flow {
    for (const x of script) {
      if (typeof x === 'number') yield* this.wait(x);
      else if (typeof x === 'function') x();
      else yield* this.say(x);
    }
  }

  /** Somebody says something while the play goes on. */
  chat(...script: (string | number | (() => void))[]): Task {
    return this.fork(this.talk(...script));
  }

  /** The phone: it rings, somebody is on the line, they hang up. Play goes on. */
  *call(from: SpeakerId, ...script: (string | number | (() => void))[]): Flow {
    if (this.s.fast) return;
    while (this.speech.busy) yield;
    this.ui.call(from);
    const off = this.own(() => this.ui.call(null));
    try {
      this.cue('phoneRing');
      yield* this.wait(1.9);
      this.cue('phonePickUp');
      yield* this.wait(0.25);
      yield* this.talk(...script);
      this.cue('phoneHangUp');
      yield* this.wait(0.2);
    } finally {
      off();
    }
  }

  /** Whoever has no body of their own speaks from here on out of this one's mouth. */
  cast(speaker: SpeakerId, body: Actor): void {
    this.speech.bodies.set(speaker, body);
    this.own(() => {
      if (this.speech.bodies.get(speaker) === body) this.speech.bodies.delete(speaker);
    });
  }

  // -------------------------------------------------------------------------------------------
  // The interface

  objective(text: string, total?: number): Objective {
    const o = new Objective(this.s, text, total);
    this.s.objective = o;
    this.host.emit({ type: 'objective' });
    this.own(() => {
      if (this.s.objective !== o) return;
      this.s.objective = null;
      this.ui.objective(null);
    });
    return o;
  }

  /** Nothing to do for now. */
  noObjective(): void {
    this.s.objective = null;
    this.ui.objective(null);
  }

  prompt(p: PromptView | null): void {
    this.ask(p);
    // Holding a button is how a scene is skipped: not while holding a button is what it asks for.
    if (this.s.skip) this.ui.cinema(true, p?.action === 'hold' ? undefined : this.s.skip);
    if (p) this.own(() => this.asked(p));
  }

  /** A reminder that shows itself only while it is of use, and nothing else is being said there. */
  hint(p: PromptView, when: () => boolean): () => void {
    const off = this.each(() => {
      if (!when()) this.asked(p);
      else if (!this.s.asks) this.ask(p);
    });
    return this.own(() => {
      off();
      this.asked(p);
    });
  }

  /** Say how it is done, if it has not been done by itself after a moment; until it is. */
  *teach(p: PromptView, done: () => boolean, after = 1.2, timeout = Infinity): Flow<boolean> {
    if (yield* this.until(done, after)) return true;
    if (this.s.fast) return false;
    this.ask(p);
    const off = this.own(() => this.asked(p));
    try {
      return yield* this.until(done, timeout);
    } finally {
      off();
    }
  }

  /** There is one bubble: whoever asks last has it, and whoever is done takes away only what they have said themselves. */
  private ask(p: PromptView | null): void {
    this.s.asks = p;
    this.ui.prompt(p);
  }
  private asked(p: PromptView): void {
    if (this.s.asks === p) this.ask(null);
  }

  /** Something to go to. It may move. In reach of it HAND takes the car there (DESIGN §3.12), unless it is only pointed at. */
  marker(at: At, o: { kind?: WaypointView['kind']; label?: string; hidden?: () => boolean; aside?: boolean } = {}): Marker {
    const m: Marker = { id: this.s.nextId(), kind: o.kind ?? 'objective', at, label: o.label, hidden: o.hidden, aside: o.aside, about: 0, remove: () => undefined };
    this.s.markers.add(m);
    m.remove = this.own(() => this.s.markers.delete(m));
    return m;
  }

  /** The car gets within `radius` metres of a place, and is shown the way. */
  *reach(at: At, radius: number, label?: string): Flow {
    const m = this.marker(at, { label });
    yield* this.until(() => this.hero.to(get(at)) < radius);
    m.remove();
  }

  /**
   * The words slam in and the Announcer reads them out: cut so that he and the card arrive at the last
   * word together, which has him start over the end of the shot before when he takes his time. `after`
   * has him speak that long after the card instead.
   */
  *title(card: Omit<TitleCard, 'seconds'> & { seconds?: number }, line?: string, after?: number): Flow {
    if (this.s.fast) return;
    // What was said before it is said.
    while (this.speech.busy) yield;
    this.ui.subtitle(null);
    const seconds = card.seconds ?? 3.4;
    let wait = after ?? 0.35;
    if (line && after === undefined) {
      const words = this.host.voice.words?.(line) ?? [];
      if (words.length > 1) wait = TITLE_WORD_AT - words[words.length - 1];
    }
    const spoken = line ? this.fork(this.when(Math.max(0, wait), line)) : null;
    if (wait < 0) yield* this.wait(-wait);
    this.music('title');
    this.ui.titleCard({ ...card, seconds });
    yield* this.wait(seconds);
    // A long line is heard out.
    if (spoken) yield* this.until(() => spoken.done, 2);
  }

  private *when(after: number, line: string): Flow {
    yield* this.wait(after);
    yield* this.say(line, { unwritten: true });
  }

  shout(text: string, tone?: 'good' | 'great' | 'bad' | 'count'): void {
    if (!this.s.fast) this.ui.shout(text, tone);
  }

  *fade(to: number, seconds: number, colour?: string): Flow {
    this.ui.fade(to, this.s.fast ? 0 : seconds, colour);
    yield* this.wait(seconds);
  }

  // -------------------------------------------------------------------------------------------
  // Sound and light

  cue(cue: Extract<GameEvent, { type: 'cue' }>['cue'], at?: Vec3, strength?: number): void {
    if (this.s.fast) return;
    this.host.emit({ type: 'cue', cue, position: at ? { x: at.x, y: at.y, z: at.z } : undefined, strength });
  }

  music(scene: AudioScene): void {
    this.host.music(scene);
  }

  burst(kind: BurstKind, at: Vec3, amount = 1, direction?: Vec3): void {
    if (this.s.fast) return;
    const d = v3();
    if (direction) copy(d, direction);
    else normalize(d, at);
    this.host.burst(kind, at, d, amount);
    // The rest of what is thrown about is as quiet as paper.
    if (kind === 'fireworks') this.cue('firework', at, Math.min(1, 0.55 + 0.15 * amount));
  }

  /** The picture and the weather, for as long as the stage stands. */
  look(patch: Partial<LookState>): void {
    const look = this.host.look as unknown as Record<string, unknown>;
    const before: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(patch)) {
      before[key] = look[key];
      look[key] = value;
    }
    this.own(() => Object.assign(look, before));
  }

  /** Glide one number of the picture somewhere (the renderer glides too; this is for the long ones). */
  *turn(key: { [K in keyof LookState]: LookState[K] extends number ? K : never }[keyof LookState], to: number, seconds: number): Flow {
    const look = this.host.look;
    const from = look[key];
    let t = 0;
    while (t < seconds && !this.s.fast) {
      yield;
      t += this.s.dt;
      look[key] = from + (to - from) * smooth(t / seconds);
    }
    look[key] = to;
  }

  /** Which way the Moon is (unit, from the city). */
  moonward(): Vec3 {
    const m = this.host.look.moonToward;
    if (m) return m;
    // Wherever astronomy has put it, it is up there somewhere: not straight up, not behind a house.
    const out = copy(v3(), this.hero.up);
    addScaled(out, out, this.hero.ahead, 1.4);
    normalize(out, out);
    return out;
  }

  /** The picture for the front page: the next frame, as the player sees it. The last one taken is the one printed. */
  photograph(): void {
    if (this.s.fast) return;
    this.s.photoTaken = true;
    void this.host.photograph(960, 600).then((c) => {
      if (c) this.s.photo = c;
    });
  }

  // -------------------------------------------------------------------------------------------
  // People and things

  actor(who: CastId, at: Spot, o?: ActorOptions): Actor {
    const a = this.host.cast.create(who, o);
    a.visible = true;
    a.place(at.point, at.ahead);
    // Nobody with something to say stands behind a parked car.
    if (who !== 'cow') this.sweep(at.point);
    if (o?.as) this.cast(o.as, a);
    return this.adopt(a);
  }

  /** Somebody already on the street joins the cast. */
  adopt(a: Actor): Actor {
    if (a.who !== 'cat' && a.who !== 'cow' && a.who !== 'person') this.cast(a.who, a);
    this.own(() => this.host.cast.remove(a));
    return a;
  }

  *walk(a: Actor, to: Spot, speed = 1.7): Flow {
    if (this.s.fast) {
      a.place(to.point, to.ahead);
      return;
    }
    a.goTo(to.point, speed);
    yield;
    yield* this.until(() => a.arrived, 30);
  }

  /** People for a scene. */
  crowd(o: { center: Vec3; count: number; radius: number; inner?: number; along?: Vec3; focus: Vec3; mood: CrowdMood }): CrowdGroup {
    const g = this.host.crowd.gather(o);
    this.own(() => g.disperse());
    return g;
  }

  hire(kind: VehicleKind, at: Spot): Ride | null {
    const body = this.host.traffic.hire(kind);
    if (!body) return null;
    const r = new Ride(body, this.places);
    r.place(at);
    const off = this.each((gdt) => r.tick(gdt));
    this.own(() => {
      off();
      this.host.traffic.release(body);
    });
    return r;
  }

  /** A piece of furniture, put down. */
  piece(kind: PieceKind, at: Spot | null, o?: { text?: string; colour?: number; seed?: number }): Piece {
    const x = this.host.pieces.make(kind, o);
    if (at) x.place(at.point, at.ahead);
    this.own(() => x.remove());
    return x;
  }

  /** A moving solid of the stage's own: the caller moves it. */
  body(kind: DynamicBody['kind'], half: Vec3, o: { solid?: boolean; grab?: boolean; onTouch?: DynamicBody['onTouch'] } = {}): DynamicBody {
    const b = this.host.bodies.add(kind);
    copy(b.half, half);
    b.solid = o.solid ?? true;
    b.grab = o.grab ?? true;
    b.onTouch = o.onTouch;
    b.active = true;
    this.own(() => {
      b.active = false;
      this.host.bodies.remove(b);
    });
    return b;
  }

  /** Take the play to another world: the caller places the car there. When the stage ends it is back on the high street. */
  visit(place: Elsewhere): void {
    this.s.away = true;
    this.host.elsewhere(place);
    this.own(() => {
      this.s.away = false;
      this.host.elsewhere(null);
      this.hero.place(this.places.lane(this.places.stretch([0, 0], 150, { minWidth: 6 }), 24));
    });
  }

  /** An ordinary car, with nothing to hold on with: the arms tucked in, or gone. */
  armless(gone: boolean): void {
    const { acts, hands } = this.play;
    acts.out.arms = gone ? 1 : 0;
    acts.out.leftGone = acts.out.rightGone = gone;
    hands.enabled = false;
    this.play.tricks = false;
    this.host.sim.setArms(false, false);
  }
  /** And with them again. */
  armed(): void {
    const { acts, hands } = this.play;
    acts.out.arms = 1;
    acts.out.leftGone = acts.out.rightGone = false;
    hands.enabled = true;
    this.play.tricks = true;
    this.host.sim.setArms(true, true);
  }

  traffic(density: number): void {
    this.host.traffic.setDensity(density);
    this.own(() => this.host.traffic.setDensity(1));
  }

  /** The stage is swept: nothing parked, standing or lying about within `radius`, for as long as this stage lasts. */
  sweep(at: Vec3, radius = 9): void {
    const { traffic, props } = this.host;
    const cars = traffic.vacate?.(at, at, radius);
    const things = props.vacate?.(at, at, radius);
    this.own(() => {
      cars?.();
      things?.();
    });
  }

  /** No cars round here for a while. */
  clearRoad(at: Vec3, radius: number, seconds: number): void {
    this.host.traffic.clear(at, radius, seconds);
  }

  /** Leave this where a hand can get at it. */
  thing(t: Slappable): () => void {
    this.play.hands.things.add(t);
    return this.own(() => this.play.hands.things.delete(t));
  }
  /** What takes a real pair of hands: never called in a game somebody plays. */
  wish(what: string, open: () => boolean, grant: () => void): void {
    const w: Wish = { what, open, grant };
    this.s.wishes.add(w);
    this.own(() => this.s.wishes.delete(w));
  }

  /** Somebody who can be thrown `item` to; everybody hears about it when it arrives. */
  catcher(c: { item: CarryId; reach: number; at: Catcher['at']; caught: Catcher['caught'] }): () => void {
    const p = v3();
    const catcher: Catcher = {
      reach: c.reach,
      wants: c.item,
      at: (out) => c.at(out),
      caught: (distance, flying) => {
        c.at(p);
        this.host.emit({ type: 'caught', item: c.item, position: { ...p }, good: flying || distance > c.reach * 0.6 });
        c.caught(distance, flying);
      },
    };
    this.play.throws.catchers.add(catcher);
    return this.own(() => this.play.throws.catchers.delete(catcher));
  }

  /** Somebody holds a hand up until the car has met it; how well it did (0…1). */
  *five(a: Actor, o: { reach?: number; timeout?: number; gesture?: ActorGesture | null } = {}): Flow<number> {
    let quality = -1;
    if (o.gesture !== null) a.play(o.gesture ?? 'highFive');
    const offer: FiveOffer = { who: a.who, palm: (out) => a.palm(out), reach: o.reach, met: (q) => void (quality = q) };
    this.play.hands.offers.add(offer);
    const off = this.own(() => this.play.hands.offers.delete(offer));
    yield* this.until(() => quality >= 0, o.timeout);
    off();
    return quality < 0 && this.s.fast ? 0.7 : quality;
  }

  // -------------------------------------------------------------------------------------------
  // Scenes

  /**
   * The camera is on: bars above and below, the player's hands off the wheel, and holding a button
   * goes straight to the end of it. Whatever a scene must have done, it has done either way.
   */
  *scene(script: (k: Stage) => Flow, o: { bars?: boolean; release?: number; skip?: boolean } = {}): Flow {
    const { s } = this;
    if (s.fast) {
      yield* this.part(script);
      return;
    }
    let skip = false;
    const free = this.hero.hold();
    const scoring = this.play.scoring;
    this.play.chain.bank();
    this.play.scoring = false;
    this.host.staging(true);
    const outer = s.skip;
    s.skip = o.bars === false || o.skip === false ? null : () => void (skip = true);
    if (o.bars !== false) this.ui.cinema(true, s.skip ?? undefined);
    const k = new Stage(s);
    k.sweep(this.hero.at, 12);
    this.clearRoad(this.hero.at, 30, 10);
    const flow = k.run(script(k));
    try {
      let done = flow.next().done;
      while (!done) {
        yield;
        if (skip) {
          yield* this.rush(flow);
          break;
        }
        done = flow.next().done;
      }
    } finally {
      k.end();
      s.skip = outer;
      this.play.scoring = scoring;
      this.host.staging(false);
      if (o.bars !== false) this.ui.cinema(false);
      this.camera.release(o.release ?? 0.9);
      free();
    }
  }

  /** The rest of a scene at once, in the dark. */
  private *rush(flow: Flow): Flow {
    const { s } = this;
    this.ui.fade(1, 0.2);
    yield* this.wait(0.22);
    this.speech.hush();
    s.fast = true;
    const { dt, gdt } = s;
    s.dt = s.gdt = 1 / 30;
    try {
      let n = 0;
      while (!flow.next().done) {
        s.time += s.dt;
        if (++n > 4000) throw new Error('A scene does not end when it is skipped');
      }
    } finally {
      s.fast = false;
      s.dt = dt;
      s.gdt = gdt;
    }
    this.speech.hush();
    this.play.clock.slowTo(1, 0);
    this.camera.reset();
    this.ui.fade(0, 0.35);
  }

  /** The car's own mark for a talk with somebody: in front of them, turned to them. */
  before(a: Actor, distance = 4.6, aside = 0): Spot {
    const feet = a.position(v3());
    const up = normalizeTo(feet);
    const d = projectOnPlane(v3(), sub(v3(), this.hero.at, feet), up);
    if (normalize(d, d) === 0) copy(d, this.hero.ahead);
    const side = cross(v3(), d, up);
    addScaled(d, d, side, aside);
    normalize(d, d);
    const p = addScaled(v3(), feet, d, distance);
    return this.places.floor(p, scale(v3(), d, -1));
  }

  /** From the feet to the top of the head (m). */
  tall(a: Actor): number {
    return dist(a.head(v3()), a.position(v3()));
  }

  /** Close on somebody's face, turned a little to `side` (−1 left, 1 right): from where the car is, or from the way they are `facing`. */
  closeUp(a: Actor, side = 1, o: Partial<AroundOptions> = {}, facing?: Vec3): Shot {
    const p = v3();
    const feet = v3();
    const h = this.tall(a);
    return around(
      () => {
        a.head(p);
        // What they say is written under them: the face goes above the middle. (Toward their own feet, wherever those are:
        // some people here hang upside down.)
        return addScaled(p, p, sub(feet, a.position(feet), p), 0.2);
      },
      facing ?? (() => sub(v3(), this.hero.at, a.position(v3()))),
      { distance: 1.7 * h + 0.5, distanceTo: 1.45 * h + 0.45, yaw: 24 * side, yawTo: 18 * side, pitch: 3, fov: 34, seconds: 5, ...o },
    );
  }

  /** Over the car's shoulder at somebody. */
  overCar(a: Actor, side = 1, o: OverOptions = {}): Shot {
    const p = v3();
    const h = this.tall(a);
    return over(this.hero.at, () => {
      a.head(p);
      const r = len(p);
      return scale(p, p, (r - 0.2 * h) / r);
    }, { side: 1.9 * side, back: 3.6, up: 1.9, fov: 40, creep: 0.06, ...o });
  }

  /** Over somebody's shoulder at the car. */
  overThem(a: Actor, side = -1, o: OverOptions = {}): Shot {
    const p = v3();
    const h = this.tall(a);
    return over(() => a.head(p), this.hero.at, { side: 0.55 * h * side, back: 1.1 * h, up: 0.12 * h, fov: 46, creep: 0.05, ...o });
  }

  /** The car's face. */
  portrait(o: Partial<AroundOptions> = {}): Shot {
    return around(this.hero.at, this.hero.ahead, { distance: 5.4, distanceTo: 4.9, yaw: 26, yawTo: 18, pitch: 7, fov: 36, seconds: 5, ...o });
  }

  /**
   * The Moon over the roofs, from the nearest place that has it in view. `low` degrees of the picture are
   * left to what it hangs above.
   */
  moonView(o: { height?: number; low?: number; fov?: number; fovTo?: number; seconds?: number } = {}): Shot {
    const m = this.moonward();
    const eye = this.places.clearView(this.hero.at, m, o.height ?? 7);
    const up = normalizeTo(eye);
    const aim = rotateAround(v3(), m, normalizeTo(cross(v3(), m, up)), (-(o.low ?? 0) * Math.PI) / 180);
    const { fov = 22, fovTo = fov, seconds = 2 } = o;
    return (t, out) => {
      copy(out.position, eye);
      copy(out.up, up);
      addScaled(out.target, eye, aim, 100);
      out.fov = fov + (fovTo - fov) * smooth(t / seconds);
    };
  }

  /** A talk: the camera finds its own way between the two of them, line by line. */
  *converse(a: Actor, ...script: (string | number | (() => void))[]): Flow {
    let n = 0;
    let side = 1;
    for (const x of script) {
      if (typeof x === 'number') yield* this.wait(x);
      else if (typeof x === 'function') x();
      else {
        this.camera.cut(n % 3 === 1 ? this.overCar(a, side) : this.closeUp(a, side));
        n++;
        if (n % 2 === 0) side = -side;
        a.play('talk');
        yield* this.say(x);
        a.play('idle');
      }
    }
  }

  /** The car's answer, which is always the same answer: something with its hands. */
  *answer(gesture: Parameters<Hero['gesture']>[0], seconds = 1.4, o: Partial<AroundOptions> = {}): Flow {
    this.camera.cut(this.portrait(o));
    yield* this.wait(0.15);
    this.hero.gesture(gesture, seconds);
    yield* this.wait(seconds + 0.1);
  }

  /** Drive somewhere (in a scene: needs the reins). */
  *drive(to: At, o: { speed?: number; within?: number; timeout?: number; stop?: boolean } = {}): Flow {
    yield* this.hero.drive(to, { ...o, clock: () => this.s.time });
  }

  // -------------------------------------------------------------------------------------------
  // Fingers

  /** The buttons as they are held now, whoever holds the reins (two hands: the left is HAND, the right SLAP). */
  get handDown(): boolean {
    const i = this.s.input;
    return i.action.down || i.left.down;
  }
  get slapDown(): boolean {
    const i = this.s.input;
    return i.slap.down || i.right.down;
  }
  get bothDown(): boolean {
    return this.handDown && this.slapDown;
  }
  /** SLAP went down this frame. */
  get slapPressed(): boolean {
    const i = this.s.input;
    return i.slaps.some((e) => e.kind === 'press') || i.events.some((e) => e.kind === 'press' && e.hand === 'right');
  }
  get handPressed(): boolean {
    const i = this.s.input;
    return i.actions.some((e) => e.kind === 'press') || i.events.some((e) => e.kind === 'press' && e.hand === 'left');
  }
}

function normalizeTo(p: Vec3): Vec3 {
  const u = v3();
  normalize(u, p);
  return u;
}

/** Chart points of a flight path or a parade, straight from one place to another in `n` steps. */
export function line(from: Point2, to: Point2, n: number): Point2[] {
  return Array.from({ length: n + 1 }, (_, i) => [from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n] as Point2);
}
