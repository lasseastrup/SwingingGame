/**
 * A theatre for the story: the real city, the real car and the real play layer, with cardboard people
 * and an interface that only takes notes. Missions are played in it from beginning to end by a robot.
 */
import type { GameEvent, InputFrame, StoryProgress } from '../../src/contracts/game';
import { DEFAULT_SETTINGS, newInputFrame, newProgress } from '../../src/contracts/game';
import type { CrowdGroup, CrowdSystem, DynamicBody, PropSystem, SkyLifeSystem, TrafficSystem } from '../../src/contracts/life';
import { newLook } from '../../src/contracts/look';
import type { MissionResultView, ObjectiveView, PromptView, StoryUI, SubtitleView, TitleCard } from '../../src/contracts/story';
import type { Vec3 } from '../../src/contracts/world';
import { SimAdapter, newPose } from '../../src/app/sim';
import { newLifeFocus } from '../../src/life';
import { createCast } from '../../src/life/cast';
import { buildHeadlessCity, type HeadlessCity } from '../../src/modes/bot/world';
import { Play } from '../../src/play';
import { cross, dot, normalize, projectOnPlane, sub, v3 } from '../../src/sim/vec';
import type { StoryHost, StudioSet } from '../../src/story/host';
import type { Mission } from '../../src/story/mission';
import { NO_PIECES } from '../../src/story/pieces';
import { Places } from '../../src/story/places';
import { Robot } from '../../src/story/robot';
import { SilentVoice } from '../../src/story/speech';
import { Story, type StoryScript } from '../../src/story/story';
import { Bodies, LivingWorld } from '../../src/world/bodies';
import { DEFAULT_PLANET_SEED } from '../../src/world/planet/config';
import { Underfoot } from '../../src/world/roundWorld';

/** How long a frame lasts (s), unless it is said otherwise: thirty a second. A slow phone has ten (FPS=10), a fast one 120. */
export const FRAME = 1 / Number(process.env.FPS || 30);

const cities = new Map<number, HeadlessCity>();
export function cityOf(seed = DEFAULT_PLANET_SEED): HeadlessCity {
  let c = cities.get(seed);
  if (!c) cities.set(seed, (c = buildHeadlessCity(seed)));
  return c;
}

export interface Notes {
  titles: TitleCard[];
  said: string[];
  objectives: string[];
  prompts: string[];
  results: MissionResultView[];
  events: GameEvent[];
  shouts: string[];
  /** The fine print, line by line. */
  small: string[];
  /** The beats that were reached, as they were saved. */
  beats: string[];
  /** Curtains: "1 #ffffff" is white and closed. */
  fades: string[];
}

/** What two thumbs do in a frame: the buttons, and how far the stick is pushed straight up and to the right. */
export type Thumbs = Readonly<Robot['fingers'] & { aside?: number }>;

/**
 * `walking`: the cast go where they are sent, as they do in the game. It costs time, and only a race needs it.
 * `skip`: the robot has no patience for scenes.
 */
export function theatre(o: { seed?: number; script: StoryScript; done?: string[]; opened?: boolean; bookmark?: StoryProgress['bookmark']; studio?: StudioSet | null; walking?: boolean; skip?: boolean }) {
  const city = cityOf(o.seed);
  const bodies = new Bodies();
  const underfoot = new Underfoot(city.query);
  const query = new LivingWorld(underfoot, bodies);
  const insight = new Underfoot(city.leafy);
  const places = new Places(city.layout, city.leafy);
  const start = places.stand(places.on(places.stretch([0, 0], 150, { minWidth: 6 }), 10));
  const sim = new SimAdapter(query, { position: start, heading: { x: 1, y: 0, z: 0 } }, DEFAULT_SETTINGS);
  sim.setControls('stick');
  const notes: Notes = { titles: [], said: [], objectives: [], prompts: [], results: [], events: [], shouts: [], small: [], beats: [], fades: [] };
  const queue: GameEvent[] = [];
  const emit = (e: GameEvent) => void queue.push(e);
  const nothing = { root: {} as never, update() {}, onEvent() {}, setQuality() {}, dispose() {} };
  const hired = new Set<DynamicBody>();
  const traffic: TrafficSystem = {
    ...nothing,
    setDensity() {},
    clear() {},
    push() {},
    honk() {},
    hire(kind) {
      const b = bodies.add('vehicle');
      const big = kind === 'bus' || kind === 'truck';
      Object.assign(b.half, big ? { x: 1.3, y: 1.6, z: 5.5 } : { x: 1, y: 0.8, z: 2.2 });
      b.mass = big ? 5 : 1;
      hired.add(b);
      return b;
    },
    release(b) {
      hired.delete(b);
      bodies.remove(b);
    },
  };
  const groups = new Set<CrowdGroup>();
  const crowd: CrowdSystem = {
    ...nothing,
    setDensity() {},
    hands: () => 0,
    highFive() {},
    dodge: () => 0,
    react() {},
    gather(g) {
      const group: CrowdGroup = { mood: g.mood, focus: { ...g.focus }, count: g.count, disperse: () => void groups.delete(group) };
      groups.add(group);
      return group;
    },
  };
  const loose = new Map<number, Vec3>();
  let handles = 0;
  const props: PropSystem = {
    ...nothing,
    strike: () => 0,
    nearest: () => false,
    spawn(_kind, p) {
      loose.set(++handles, { ...p });
      return handles;
    },
    where(h, out) {
      const p = loose.get(h);
      if (p) Object.assign(out, p);
      return p !== undefined;
    },
    remove: (h) => void loose.delete(h),
  };
  const blimp = bodies.add('blimp');
  const sky: SkyLifeSystem = { ...nothing, blimpText() {}, blimp };
  const cast = createCast((o.walking ? { query, solid: query, bodies, seed: 1, quality: 'low', emit() {} } : {}) as never);
  const focus = newLifeFocus();
  const actors = new Set<unknown>();
  const { create, remove } = cast;
  cast.create = (who, opts) => {
    const a = create(who, opts);
    actors.add(a);
    return a;
  };
  cast.remove = (a) => {
    actors.delete(a);
    remove(a);
  };
  let subtitle: SubtitleView | null = null;
  const ui: StoryUI = {
    titleCard: (c) => void notes.titles.push(c),
    subtitle(s) {
      if (s) notes.said.push(s.text);
      subtitle = s;
    },
    voiceLevel() {},
    call() {},
    finePrint: (s) => void (s && notes.small.push(s)),
    cinema() {},
    objective(v: ObjectiveView | null) {
      if (v && notes.objectives.at(-1) !== v.text) notes.objectives.push(v.text);
    },
    prompt(p: PromptView | null) {
      if (p) notes.prompts.push(p.text);
    },
    waypoints() {},
    fade: (to, _seconds, colour) => void notes.fades.push(`${to} ${colour ?? ''}`.trim()),
    flash() {},
    shout: (t) => void notes.shouts.push(t),
    result: (r) => void (r && notes.results.push(r)),
    clear() {},
  };
  const look = newLook();
  const play = new Play({ query, bodies, crowd, props, traffic, emit }, sim);
  play.applySettings(DEFAULT_SETTINGS, 'stick');
  const progress = newProgress();
  progress.story.opened = o.opened ?? true;
  progress.story.done.push(...(o.done ?? []));
  progress.story.bookmark = o.bookmark ?? null;
  const voice = new SilentVoice();
  const host: StoryHost = {
    sim, play, places, query, leafy: new LivingWorld(insight, bodies), bodies, traffic, crowd, props, sky, cast, look, ui, voice, emit,
    pieces: NO_PIECES,
    progress: progress.story,
    music() {},
    burst() {},
    stat: () => 0,
    horn() {},
    wear() {},
    photograph: async () => null,
    controls() {},
    staging() {},
    studio: o.studio ?? null,
    elsewhere: (place) => {
      underfoot.go(place?.query ?? null);
      insight.go(place?.query ?? null);
    },
    sunward: (out) => Object.assign(out, { x: 0.6, y: 0.8, z: 0 }),
    project(_p, out) {
      out.x = 400;
      out.y = 200;
      out.behind = false;
    },
    screen: { width: 844, height: 390 },
  };
  const story = new Story(host, o.script, {
    mission: (m) => {
      progress.fans += m.reward.fans;
      progress.bolts += m.reward.bolts;
      return [];
    },
    save() {
      const at = progress.story.bookmark;
      if (at && at.beat !== notes.beats.at(-1)) notes.beats.push(at.beat);
    },
  });
  const robot = new Robot(story, { skip: o.skip ?? false, teleport: (p, a) => sim.teleport(p, a) });
  const input: InputFrame = newInputFrame();
  const pose = newPose();
  let now = 1000;
  function drain(): void {
    for (let i = 0; i < queue.length; i++) {
      const e = queue[i];
      notes.events.push(e);
      play.onEvent(e);
      story.onEvent(e);
    }
    queue.length = 0;
  }
  const button = (state: { down: boolean; since: number }, list: { kind: 'press' | 'release'; time: number }[], down: boolean) => {
    list.length = 0;
    if (state.down === down) return;
    state.down = down;
    state.since = now;
    list.push({ kind: down ? 'press' : 'release', time: now });
  };
  /** One frame of the game, as the app runs it: by the robot, by nobody, or by these thumbs. */
  function frame(dt = FRAME, drive: boolean | Thumbs = true): void {
    now += dt * 1000;
    if (drive === true) robot.update(dt);
    const fingers: Thumbs | false = drive === true ? robot.fingers : drive;
    button(input.action, input.actions, fingers && fingers.hand);
    button(input.slap, input.slaps, fingers && fingers.slap);
    input.stick.x = fingers ? (fingers.aside ?? 0) : 0;
    input.stick.y = fingers ? fingers.stick : 0;
    const f = story.steer(input, now);
    const gdt = play.clock.frame(dt);
    if (o.walking) {
      const { position, velocity, up, heading, speed, supported, altitude } = sim.current;
      Object.assign(focus, { position, velocity, up, heading, speed, supported, altitude, camera: pose.position });
      focus.time += gdt;
      cast.update(gdt, focus);
    }
    sim.setGoals(story.goals, story.goalCount, !story.busy);
    sim.setMarks(story.marks, story.markCount, !story.busy);
    sim.advance(f, gdt, now);
    for (const e of sim.events) queue.push(e);
    play.update(gdt);
    drain();
    story.update(dt, gdt, { night: 0, rain: 0 });
    drain();
    sim.cameraPose(pose);
    story.view(dt, pose);
    story.present();
  }
  /** Where a thumb goes that points at a place as the picture shows it. */
  function thumbAt(p: Vec3): { stick: number; aside: number } {
    const { position, up } = sim.current;
    const ahead = v3();
    const right = v3();
    const to = v3();
    normalize(ahead, projectOnPlane(ahead, sub(ahead, pose.target, pose.position), up));
    cross(right, ahead, up);
    projectOnPlane(to, sub(to, p, position), up);
    const a = Math.atan2(dot(to, right), dot(to, ahead));
    return { stick: Math.cos(a), aside: Math.sin(a) };
  }
  return {
    thumbAt, story, robot, notes, sim, play, host, progress, frame, places, groups, actors, hired, bodies, cast, underfoot,
    get subtitle() {
      return subtitle;
    },
    /** Play on until something is so, or `seconds` have gone by. */
    until(so: () => boolean, seconds: number, dt = FRAME): boolean {
      for (let t = 0; t < seconds; t += dt) {
        if (so()) return true;
        frame(dt);
      }
      return so();
    },
    /** The same with an eye on it, and with the robot's hands off the buttons if need be. */
    untilBy(so: () => boolean, seconds: number, each: () => void, buttons = true, dt = FRAME): boolean {
      for (let t = 0; t < seconds; t += dt) {
        if (so()) return true;
        frame(dt, buttons);
        each();
      }
      return so();
    },
    /** Play on until something is so; false as soon as nothing new has been said, asked or shown for `patience` seconds. */
    onward(so: () => boolean, patience = 75, dt = FRAME): boolean {
      let since = 0;
      let seen = -1;
      while (since < patience) {
        if (so()) return true;
        frame(dt);
        const news = notes.said.length + notes.objectives.length + notes.titles.length + notes.results.length + notes.shouts.length;
        since = news === seen ? since + dt : 0;
        seen = news;
      }
      return so();
    },
  };
}

/** A story of one mission, for looking at it alone. */
export function only(m: Mission): StoryScript {
  return { missions: [m], *advert() {}, *credits() {} };
}
