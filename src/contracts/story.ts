/**
 * The story's vocabulary (VISION §4): who is in it, what they say and how it is heard, what an actor
 * on the street can do, how the hero acts beyond the simulation, and what the story asks of the
 * interface. The framework that runs missions and cutscenes is `src/story/`.
 *
 * Owned by the orchestrator: change requests go through it.
 */
import type { Object3D } from 'three';
import type { Hand } from './game';
import type { LifeFocus } from './life';
import type { Vec3 } from './world';

// ---------------------------------------------------------------------------------------------
// The cast and their lines

/**
 * People (and others) with a body in the world. `person` is anybody from the crowd, `seed` says who:
 * for a customer on a balcony, or a chain of people holding on to each other.
 */
export type CastId = 'pip' | 'nana' | 'mayor' | 'norm' | 'perigee' | 'legs' | 'olive' | 'bo' | 'cat' | 'cow' | 'moon' | 'person';

/** Everybody who speaks. `crowd1…` are people of Handover, each with a voice of their own. */
export type SpeakerId =
  | 'gary' | 'director' | 'nana' | 'pip' | 'mayor' | 'norm' | 'perigee' | 'legs' | 'olive' | 'bo' | 'moon'
  | BystanderId;

/** The people of Handover with something to say: woman with bagel, woman with hair, man with hat, fan, man on principle, large man. */
export type BystanderId = 'crowd1' | 'crowd2' | 'crowd3' | 'crowd4' | 'crowd5' | 'crowd6';

/**
 * How a line reaches the player: `announcer` in the ears, `radio` through the car's speaker (thin,
 * with a portrait), `world` from where the speaker stands, `off` from behind the camera of the advert.
 */
export type VoiceChannel = 'announcer' | 'radio' | 'world' | 'off';

/** One spoken line. All of them live in `src/story/script.ts`; the voice pipeline reads that file. */
export interface VoiceLine {
  /** Unique, `<scene>.<nn>` or `<scene>.<name>`: also the recording's file name. */
  id: string;
  speaker: SpeakerId;
  /** What is said, as subtitled. */
  text: string;
  /** For the recording only: how to read it, as bracketed tags before or inside the text (`[whispers]`), replacing `text`. */
  read?: string;
  channel?: VoiceChannel;
}

export interface VoiceHandle {
  readonly id: string;
  /** False once it has ended or was stopped. */
  readonly playing: boolean;
  /** Seconds since it started. */
  readonly time: number;
  /** How loud the voice is right now, 0…1, for mouths and the radio's light. */
  level(): number;
  stop(): void;
}

/** The cast's voices, part of the audio system. Every call is safe before sound is unlocked or without a recording: lines then take as long as reading them does. */
export interface VoicePlayer {
  /** How long a line takes (s): the recording's length, or an estimate from its text. */
  duration(id: string): number;
  /** When each word of a line starts (s); empty when nobody has listened for it. */
  words?(id: string): readonly number[];
  /** Fetch and decode recordings ahead of their cue. */
  preload(ids: readonly string[]): void;
  play(id: string, o?: { channel?: VoiceChannel; volume?: number; rate?: number }): VoiceHandle;
  /** Where the speaker of a `world` line is relative to the listener: −1 left … 1 right, and metres away. */
  place(handle: VoiceHandle, pan: number, distance: number): void;
  stopAll(): void;
  /** Hold every voice where it is (the game is paused), or let it go on. */
  pause?(on: boolean): void;
}

// ---------------------------------------------------------------------------------------------
// Actors: the cast on the street

export type ActorGesture =
  | 'idle' | 'talk' | 'wave' | 'highFive' | 'cheer' | 'clap' | 'point' | 'shrug' | 'facepalm' | 'panic' | 'jump' | 'think'
  | 'bow' | 'dance' | 'handsOnHips' | 'write' | 'phone' | 'holdSign' | 'sit' | 'float' | 'lookUp' | 'faint' | 'hug' | 'knit'
  /** Hanging from both hands above the head, legs trailing (`person`). */
  | 'hang';

/** One of the cast with a body: placed by the story, drawn and animated by the cast module. */
export interface Actor {
  readonly who: CastId;
  readonly root: Object3D;
  /**
   * Feet position and unit heading, at once; `up` when it is not standing upright (hanging in a chain).
   * May be called every frame, for what rides on something: it does not disturb the gesture.
   */
  place(position: Vec3, heading: Vec3, up?: Vec3): void;
  /** Walk (or glide, or gallop) there over the ground at `speed` m/s; `arrived` turns true. */
  goTo(target: Vec3, speed: number): void;
  readonly arrived: boolean;
  /** Turn to face a point, or back to where it stood when null. */
  face(target: Vec3 | null): void;
  /** Play a gesture: for `seconds`, or until the next one. */
  play(gesture: ActorGesture, seconds?: number): void;
  /** The mouth, 0…1. */
  mouth(level: number): void;
  /** The mission mark over its head: a big question mark, a tick, or nothing. */
  mark(kind: 'question' | 'done' | null): void;
  /** The palm it holds up in `highFive`, for the play layer to meet. */
  palm(out: Vec3): Vec3;
  /** Top of its head, for speech and marks. */
  head(out: Vec3): Vec3;
  /** Feet position now. */
  position(out: Vec3): Vec3;
  /** The Moon only: one of its arms, from not there (0) to full size (1). It gets them one at a time. */
  limb?(side: Hand, grown: number): void;
  visible: boolean;
}

export interface CastSystem {
  readonly root: Object3D;
  /** A new actor; several of a kind may exist (cows). */
  create(who: CastId, o?: ActorOptions): Actor;
  remove(actor: Actor): void;
  update(dt: number, focus: LifeFocus): void;
  dispose(): void;
}

export interface ActorOptions {
  /** Variant for looks (which cow, which outfit). */
  seed?: number;
  scale?: number;
  /**
   * Norm: coat open, wheels showing. Mayor: without the hat. Nana: with her knitting. Moon: the giant
   * face (metres across: `scale`), with or without its `arms`. Cat: asleep, for wearing on a roof.
   */
  variant?: 'coatOpen' | 'hatless' | 'knitting' | 'arms' | 'asleep';
  /** A `person`: which of the bystanders, looking as on their portrait (`ui/art/cast.ts`). They speak with that voice. */
  as?: BystanderId;
}

// ---------------------------------------------------------------------------------------------
// The hero's acting: what its body does beyond the simulation

/** Whole-body gestures of the car (both hands, the face, a little of the suspension). */
export type HeroGesture =
  | 'wave' | 'thumbsUp' | 'thumbsDown' | 'shrug' | 'facepalm' | 'clap' | 'jazz' | 'point' | 'bow' | 'flex' | 'think' | 'heart'
  | 'dance' | 'coverEyes' | 'pop' | 'inspect' | 'hug' | 'pullOff' | 'peace' | 'sneeze' | 'stretch' | 'salute' | 'shush' | 'offer' | 'knock';

export type FaceMood = 'neutral' | 'happy' | 'joy' | 'surprised' | 'worried' | 'angry' | 'dizzy' | 'smug' | 'sad' | 'sleepy' | 'love' | 'focus';

/** Things the car can carry in a hand, or on its roof. */
export type CarryId = 'pizza' | 'cat' | 'hat' | 'clamp' | 'person' | 'icecream' | 'balloon' | 'flag' | 'box' | 'sign' | 'knitting' | 'arm' | 'flowers';

export type GloveShape = 'open' | 'flat' | 'fist' | 'grip' | 'point' | 'thumb' | 'peace';

/** What one hand is asked to do on top of what driving and swinging want of it. */
export interface HandActing {
  /** 0 the simulation's pose … 1 all of this one. */
  weight: number;
  /** Where the palm goes (planet-local metres): the arm stretches there, rubber as it is. */
  target: Vec3;
  /** Which way the palm faces (unit), or zero for "the way it is going". */
  palm: Vec3;
  shape: GloveShape;
}

/** Written by the play layer and the story each frame, read by the car's view. One object, reused. */
export interface HeroActing {
  left: HandActing;
  right: HandActing;
  gesture: HeroGesture | null;
  /** Seconds since the gesture began, and how long it is to take (0: until it is taken away). */
  gestureTime: number;
  gestureLength: number;
  carry: {
    item: CarryId | null;
    hand: Hand;
    /** On the roof instead of in a hand. */
    roof: boolean;
    /** How many (a tower of pizzas). */
    count: number;
    /** How far the load leans (rad), along the car's right and forward axes. */
    leanX: number;
    leanZ: number;
  };
  mood: FaceMood;
  /** Where the eyes look, when `looking`. */
  looking: boolean;
  lookAt: Vec3;
  /** 1 the arms are out … 0 they are tucked away and the car looks like any car. */
  arms: number;
  /** Which arm is gone, once the car gives them back: both true at the end of mission 9. */
  leftGone: boolean;
  rightGone: boolean;
  /** Worn over everything: the cardboard disguise. */
  disguise: boolean;
  /** Hanging from a line, its nose points this way (unit) instead of where it is being taken. */
  facing?: Vec3 | null;
}

// ---------------------------------------------------------------------------------------------
// What the story asks of the interface (implemented by `src/ui/`, `ui.story`)

/** When a title card's word lands, in seconds after the card is called for (`ui/title/timing.ts`): its voice is cut to it. */
export const TITLE_WORD_AT = 1.2;

export interface TitleCard {
  /** Slams in on the first line, then the second: "CAR WITH", "PIZZA?". */
  lead: string;
  word: string;
  /** Above, small: "Mission 2", or what the fine print claims. */
  kicker?: string;
  /** Tiny grey type along the bottom. */
  finePrint?: string;
  /** Seconds on screen, slam and exit included. */
  seconds: number;
  /** Seconds from one word to the next when a band plays them in: "CAR", "WITH", and the slam on the third beat. */
  beat?: number;
  /** The ending: the question mark drops off the word this many seconds in. */
  dropQuestion?: number;
  colour?: 'coral' | 'teal' | 'mustard' | 'sky' | 'pink' | 'night';
}

export interface SubtitleView {
  speaker: SpeakerId;
  /** "Nana", "The Announcer", "Woman with bagel". */
  name: string;
  text: string;
  channel: VoiceChannel;
}

export interface ObjectiveView {
  /** "Give the city a high five" */
  text: string;
  count?: { value: number; total: number };
  /** Seconds left (counts down, warns under 10) or gone (`up`). */
  timer?: { seconds: number; up?: boolean };
  /** 0…1 with a label: how warm the pizza is, how normal you look. */
  meter?: { value: number; label: string; tone: 'good' | 'warn' | 'bad' };
}

/** A control hint in the world's own words: "Hold HAND to grab". `button` draws the real button. */
export interface PromptView {
  button?: 'hand' | 'slap' | 'stick' | 'both';
  action?: 'tap' | 'hold' | 'release';
  text: string;
}

/** Something to go to, already projected by the app (CSS pixels). */
export interface WaypointView {
  id: string;
  kind: 'mission' | 'objective' | 'course' | 'person' | 'glove';
  x: number;
  y: number;
  /** Off screen: drawn at the edge, pointing `angle` (rad, 0 right, π/2 down). */
  offScreen: boolean;
  angle: number;
  /** Metres away. */
  distance: number;
  label?: string;
}

export interface MissionResultView {
  title: string;
  /** The front page of *The Handover*: a real photograph of what just happened, and what the paper made of it. */
  headline: string;
  subhead: string;
  photo: HTMLCanvasElement | null;
  fans: number;
  bolts: number;
  unlocked: { name: string; slot: string }[];
  next: (() => void) | null;
}

export interface StoryUI {
  titleCard(card: TitleCard): void;
  /** The line being spoken, or null between lines. */
  subtitle(line: SubtitleView | null): void;
  /** The radio's portrait lamp follows the voice, 0…1. */
  voiceLevel(level: number): void;
  /** An incoming call: rings until the subtitle channel is `radio` or it is cleared. */
  call(from: SpeakerId | null): void;
  finePrint(text: string | null): void;
  /** Cinema bars; the HUD hides. `skip` shows "hold to skip" and calls back when it was held. */
  cinema(on: boolean, skip?: () => void): void;
  objective(o: ObjectiveView | null): void;
  prompt(p: PromptView | null): void;
  waypoints(list: readonly WaypointView[], count: number): void;
  /** The whole screen to a colour (`to` 1) or back (0). */
  fade(to: number, seconds: number, colour?: string): void;
  flash(colour: string, seconds: number): void;
  /** One big word over the action: "PERFECT", "CAUGHT IT", "3". */
  shout(text: string, tone?: 'good' | 'great' | 'bad' | 'count'): void;
  result(r: MissionResultView | null): void;
  /** Everything of the story off the screen (quitting to the menu). */
  clear(): void;
}
