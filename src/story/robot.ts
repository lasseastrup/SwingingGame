/**
 * Somebody to play the story when nobody is there: grants every wish the story has, one after another.
 * It goes to whatever is marked, meets every hand, slaps every thing, throws to every catcher and
 * turns every page. It is no test of whether a mission is fun, only of whether it can be finished, in
 * Node on every run of the tests and in the real game when its pictures are being looked at.
 */
import { STAND_HEIGHT } from '../contracts/game';
import type { PromptView } from '../contracts/story';
import { newGroundSample, newRayHit, type Vec3 } from '../contracts/world';
import { addScaled, copy, normalize, projectOnPlane, scale, sub, v3 } from '../sim/vec';
import type { Story } from './story';

export interface RobotOptions {
  /** Hold the button through every scene. */
  skip?: boolean;
  /** Seconds between two good deeds. */
  pace?: number;
  /** Put the car at a place, at rest. */
  teleport(p: Vec3, ahead: Vec3): void;
}

export class Robot {
  private since = 0;
  private n = 0;
  /** What the interface was given to press, by whoever wraps it (`watch`). */
  skipScene: (() => void) | null = null;
  turnPage: (() => void) | null = null;
  private asked: PromptView | null = null;
  /** Deeds done, for the curious. */
  readonly log: string[] = [];
  private readonly p = v3();
  private readonly up = v3();
  private readonly down = v3();
  private readonly d = v3();
  private readonly hit = newRayHit();
  private readonly ground = newGroundSample();

  constructor(
    private readonly story: Story,
    private readonly o: RobotOptions,
  ) {
    const ui = story.host.ui;
    const cinema = ui.cinema.bind(ui);
    ui.cinema = (on, skip) => {
      cinema(on, skip);
      this.skipScene = on ? (skip ?? null) : null;
    };
    const prompt = ui.prompt.bind(ui);
    ui.prompt = (p) => {
      prompt(p);
      this.asked = p;
    };
    const result = ui.result.bind(ui);
    ui.result = (r) => {
      result(r);
      this.turnPage = r?.next ?? null;
    };
  }

  /** Which buttons to hold this frame, and how far to push the stick (0..1, always straight ahead). */
  fingers = { hand: false, slap: false, stick: 0 };

  update(dt: number): void {
    this.since += dt;
    this.n++;
    // Prompts want buttons: what is to be held is held for a good while, and otherwise all of them get
    // a press now and then.
    if (this.asked?.action === 'hold') {
      const on = this.n % 150 > 12;
      this.fingers.hand = on && this.asked.button !== 'slap';
      this.fingers.slap = on && this.asked.button !== 'hand';
    } else {
      const beat = Math.floor(this.n / 24) % 3;
      this.fingers.hand = beat === 0;
      this.fingers.slap = beat !== 2;
    }
    if (this.turnPage) {
      const turn = this.turnPage;
      this.turnPage = null;
      this.done('page');
      turn();
      return;
    }
    if (this.skipScene) {
      if (!this.o.skip) return;
      const skip = this.skipScene;
      this.skipScene = null;
      this.done('skip');
      skip();
      return;
    }
    if (this.story.s.hero.held || this.since < (this.o.pace ?? 0.4)) return;
    const { play } = this.story.host;
    for (const offer of play.hands.offers) {
      this.be(offer.palm(this.p), 4);
      play.hands.offers.delete(offer);
      this.story.host.emit({ type: 'highFive', hand: 'right', position: { ...this.p }, quality: 0.9, chain: 1, who: offer.who });
      offer.met(0.9, 'right');
      return this.done(`five ${offer.who}`);
    }
    for (const thing of play.hands.things) {
      if (!thing.at(this.p)) continue;
      this.story.host.emit({ type: 'slap', hand: 'left', position: { ...this.p }, hit: thing.kind });
      thing.slapped('left', this.d);
      return this.done(`slap ${thing.kind}`);
    }
    for (const c of play.throws.catchers) {
      if (!c.at(this.p)) continue;
      // Empty hands first go and get something: that is what is marked then. (And one is enough.)
      if ((c.wants && play.carry.item !== c.wants) || play.throws.comes(c)) continue;
      this.be(this.p, 8);
      play.carry.use();
      c.caught(12, true);
      return this.done('delivery');
    }
    for (const w of this.story.s.wishes) {
      if (!w.open()) continue;
      w.grant();
      return this.done(w.what);
    }
    let best: Vec3 | null = null;
    for (const m of this.story.s.markers) {
      if (m.hidden?.()) continue;
      best = typeof m.at === 'function' ? m.at() : m.at;
      // The first one and the last one by turns. (By deeds: at some frame rates every deed falls on an even frame.)
      if (this.log.length % 2) break;
    }
    if (best) {
      this.be(best, 0.8);
      return this.done('go');
    }
    // Nothing in particular wanted: on down the street, with a stop now and then, and whoever is out there with
    // a hand up will do.
    this.fingers.stick = this.log.length % 8 < 5 ? 1 : 0;
    this.story.host.emit({ type: 'highFive', hand: 'left', position: { ...this.story.s.hero.at }, quality: 0.7, chain: 2 });
    this.done('five');
  }

  private done(what: string): void {
    this.since = 0;
    this.log.push(`${this.story.s.time.toFixed(1)} ${what}`);
  }

  /** Stand near a place, on whatever there is to stand on. */
  private be(at: Vec3, away: number): void {
    this.fingers.stick = 0;
    const { hero } = this.story.s;
    normalize(this.up, at);
    projectOnPlane(this.d, sub(this.d, at, hero.at), this.up);
    if (normalize(this.d, this.d) === 0) copy(this.d, hero.ahead);
    const p = addScaled(v3(), at, this.d, -away);
    // Whatever there is to stand on just below: a roof, a bus, another world.
    const { query } = this.story.host;
    normalize(this.up, p);
    scale(this.down, this.up, -1);
    if (query.raycast(addScaled(this.p, p, this.up, 2.5), this.down, 9, this.hit)) copy(p, this.hit.point);
    else scale(p, this.up, query.groundAt(p, this.ground).radius);
    this.o.teleport(addScaled(p, p, this.up, STAND_HEIGHT + 0.02), { ...this.d });
  }
}
