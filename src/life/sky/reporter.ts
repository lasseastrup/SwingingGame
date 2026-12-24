/**
 * What the blimp makes of the news: it sees everything from up there, and says something about some of
 * it (VISION §6). Never twice about the same thing in a row, never about everything, and it always
 * goes back to its own material.
 */
import type { GameEvent } from '../../contracts/game';
import type { TouchHow } from '../../contracts/life';
import { CRASHES, FAME, HITS, ON, RIDES } from './lines';
import { INK, RANK, type Speaker } from './ticker';

/** The same sort of thing is not news again for so long (s). */
const STALE = 100;
/** Small things only get a word in when it has had time for its own material (s). */
const QUIET = 24;

/** 12,345: the town likes its numbers with commas. */
const figure = (n: number): string => {
  const s = String(Math.round(n));
  let out = '';
  for (let i = 0; i < s.length; i++) out += (i > 0 && (s.length - i) % 3 === 0 ? ',' : '') + s[i];
  return out;
};

export class Reporter {
  private readonly turn: Partial<Record<keyof typeof ON, number>> = {};
  /** When a thing was last remarked on, by name. */
  private readonly said = new Map<string, number>();
  private time = 0;
  private lastTrifle = -QUIET;
  /** Set when the last remark was worth opening one's eyes for. */
  amazed = false;

  constructor(private readonly speaker: Speaker) {}

  update(dt: number): void {
    this.time += dt;
  }

  onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'chainBanked':
        if (e.multiplier >= 12) this.say('huge', RANK.news, INK.pink, e.fans, e.links, e.multiplier);
        else if (e.multiplier >= 6 || e.links >= 12) this.say('banked', RANK.news, INK.pink, e.fans, e.links, e.multiplier);
        else break;
        this.amazed = true;
        break;
      case 'fame':
        // The town's opinion only ever goes up; anything else is the harness.
        if (e.level > e.previous && FAME[e.level] && this.speaker.say(`★ ${FAME[e.level]}`, RANK.fame, INK.sky)) this.amazed = true;
        break;
      case 'trickBail':
        this.say('bail', RANK.remark, INK.mint);
        break;
      case 'highFive':
        if (e.chain >= 5 && e.chain % 5 === 0) this.say('fives', RANK.remark, INK.mint, 0, e.chain);
        break;
      case 'collect':
        if (e.kind === 'glove') this.say('glove', RANK.remark, INK.mint, 0, e.count, e.total);
        break;
      case 'challengeEnd':
        if (e.medal === 'gold') this.say('gold', RANK.remark, INK.pink);
        break;
      case 'missionEnd':
        if (e.success) this.say('done', RANK.remark, INK.mint);
        break;
      case 'waterEnter':
        if (this.fresh('sea')) this.say('wet', RANK.trifle, INK.sky);
        break;
      case 'propHit':
        this.trifle(e.prop, HITS[e.prop]);
        break;
      case 'vehicleHit':
        if (e.how === 'land') this.trifle(e.vehicle, RIDES[e.vehicle], RANK.remark);
        else if (e.how === 'crash') this.trifle(`through.${e.vehicle}`, CRASHES[e.vehicle]);
        break;
      default:
    }
  }

  /** Something happened to itself, or to one of its colleagues with the baskets. */
  touched(who: 'blimp' | 'balloon', how: TouchHow): void {
    if (who === 'balloon') {
      if (how !== 'bump' && this.fresh('balloon', 30)) this.say('balloon', RANK.remark, INK.mint);
      return;
    }
    const on = how === 'slap' || how === 'crash' ? 'bump' : how;
    if (this.fresh(`blimp.${on}`, 20)) this.say(on, RANK.remark, INK.mint);
  }

  private trifle(name: string, line: string | undefined, rank: number = RANK.trifle): void {
    if (!line || this.time - this.lastTrifle < QUIET || !this.fresh(name)) return;
    if (this.speaker.say(line, rank, INK.coral)) this.lastTrifle = this.time;
  }

  private fresh(name: string, seconds = STALE): boolean {
    const last = this.said.get(name);
    if (last !== undefined && this.time - last < seconds) return false;
    this.said.set(name, this.time);
    return true;
  }

  /** The next line about this sort of thing, with the figures filled in. */
  private say(kind: keyof typeof ON, rank: number, ink: number, fans = 0, n = 0, total = 0): void {
    const lines: readonly string[] = ON[kind];
    const i = this.turn[kind] ?? 0;
    const line = lines[i % lines.length]
      .replace('{fans}', figure(fans))
      .replace('{links}', String(n))
      .replace('{n}', String(n))
      .replace('{x}', String(total))
      .replace('{total}', String(total));
    if (this.speaker.say(line, rank, ink)) this.turn[kind] = i + 1;
  }
}
