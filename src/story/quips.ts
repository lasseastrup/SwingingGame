/**
 * What people say when nothing in particular is going on: the Announcer, who cannot help himself, and
 * whoever has just had their hand shaken by a car. Rare enough to be worth hearing, never the same one
 * twice in a row, and never over somebody who has something to say.
 */
import type { GameEvent } from '../contracts/game';
import { Rng } from '../core/rng';
import type { Production } from './stage';
import { findLine, sceneLines } from './script';

/** The Announcer leaves at least this long between remarks (s), and lets others finish first. */
const APART = 38;
const HUSH = 5;
/** Nothing at all happens for this long: he has to say something (s). */
const IDLE = 26;
const BARK_APART = 2.6;

export class Quips {
  /** He holds his tongue (missions have their own lines). */
  gary = false;
  /** The people on the pavement: always, unless the story says otherwise. */
  barks = true;
  private since = 20;
  private sinceBark = 0;
  private still = 0;
  private readonly said = new Map<string, number>();
  private wanted: string[] | null = null;
  private wantedFor = 0;
  private readonly rng = new Rng(0x6a7);
  private readonly shouts = [1, 2, 3, 4, 5, 6].map((n) => sceneLines('bark').filter((id) => findLine(id)?.speaker === `crowd${n}`));
  private n = 0;

  constructor(private readonly s: Production) {}

  /** The Announcer has an opinion on this, if there is a moment for it soon. */
  private think(...ids: string[]): void {
    this.wanted = ids.map((i) => `free.${i}`);
    this.wantedFor = 3;
  }

  onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'vehicleHit':
        if (e.how === 'land') {
          if (e.vehicle === 'bus') this.think('bus');
          else if (e.vehicle === 'blimp') this.think('blimp');
        }
        return;
      case 'waterEnter':
        return this.think('water');
      case 'trickBail':
        return this.think('bail1', 'bail2');
      case 'trickEnd':
        if (e.turns >= 2) this.think('trick1', 'trick2');
        return;
      case 'chainBanked':
        if (e.links >= 14 && e.multiplier >= 6) this.think('chain1', 'chain2');
        return;
      case 'highFive':
        if (e.chain === 12) this.think('fives');
        if (!e.who && this.barks) this.bark(e.position);
        return;
      case 'propHit':
        if (e.prop === 'hydrant') this.think('hydrant');
        return;
      case 'chain':
        if (e.label === 'BUS SKIING') this.think('tow');
        return;
      case 'fame':
        this.wanted = null;
        this.since = Math.max(this.since, APART);
        if (e.level > 0) this.think(`fame${e.level}`);
        return;
      default:
        return;
    }
  }

  private bark(at: { x: number; y: number; z: number }): void {
    if (this.sinceBark < BARK_APART || this.s.speech.busy) return;
    if (this.rng.next() > 0.6) return;
    this.sinceBark = 0;
    const list = this.shouts[this.n++ % this.shouts.length];
    const p = { x: at.x, y: at.y, z: at.z };
    this.s.speech.bark(this.pick(list), { at: p, volume: 0.9 });
  }

  /** The one said longest ago. */
  private pick(ids: readonly string[]): string {
    let best = ids[0];
    let bestAt = Infinity;
    for (const id of ids) {
      const at = this.said.get(id) ?? -1 - this.rng.next();
      if (at < bestAt) {
        bestAt = at;
        best = id;
      }
    }
    this.said.set(best, this.s.time);
    return best;
  }

  /** Returns the line the Announcer would like to say now, if any. */
  update(dt: number, moving: boolean, night: boolean, rain: boolean): string | null {
    this.since += dt;
    this.sinceBark += dt;
    this.still = moving ? 0 : this.still + dt;
    if (this.wantedFor > 0) this.wantedFor -= dt;
    else this.wanted = null;
    if (!this.gary || this.since < APART || this.s.speech.silence < HUSH) return null;
    let ids = this.wanted;
    if (!ids && this.still > IDLE) ids = ['free.idle1', 'free.idle2', 'free.idle3'];
    if (!ids && this.since > 100) ids = [night ? 'free.night' : rain ? 'free.rain' : 'free.moonLooks', 'free.roofs', 'free.fast'];
    if (!ids) return null;
    this.since = 0;
    this.still = 0;
    this.wanted = null;
    return this.pick(ids);
  }
}
