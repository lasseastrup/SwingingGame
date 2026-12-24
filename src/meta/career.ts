/**
 * What the car has come to (VISION §5): fans, the fame they add up to, bolts, and everything counted
 * for the album. It listens to the game and keeps the saved progress true; it draws nothing.
 *
 * Fans follow fame: the same trick in front of a famous car's crowd makes far more of them than an
 * unknown car's did, so a level takes about as long to earn at the top as at the bottom.
 */
import { DEFAULT_LOADOUT, type CosmeticItem, type CosmeticSlot } from '../contracts/cosmetics';
import type { GameEvent, Medal, PlayerSnapshot, Progress } from '../contracts/game';
import type { PropKind } from '../contracts/life';
import { FAME_LEVELS, type FameView, type GarageView } from '../contracts/meta';
import { CATALOGUE, findItem, itemKey } from './catalogue';

/** What the same chain is worth, by fame level: roughly, how many are watching. */
export const AUDIENCE: readonly number[] = [1, 2, 5, 11, 24, 50, 100, 220, 400];

/** Bolts for the small things. Missions name their own price. */
export const BOLTS = { spark: 10, glove: 50, billboard: 25, perfect: 1, level: 100, day: 30 } as const;
/** What a medal is worth, melted down. */
const METAL: Record<Medal, number> = { bronze: 25, silver: 50, gold: 100 };
/** The days in a row that still pay more than the one before. */
const LONGEST_RUN = 7;
/** Bolts that were inside for some reason. */
const INSIDE: Partial<Record<PropKind, number>> = { parkingMeter: 5, newsbox: 3, mailbox: 2, hydrant: 2, crate: 3, barrel: 2, bin: 1, letter: 1, teddy: 8, gnome: 4, duck: 2 };

export function levelOf(fans: number): number {
  let n = 0;
  while (n + 1 < FAME_LEVELS.length && fans >= FAME_LEVELS[n + 1].fans) n++;
  return n;
}

export function fameView(fans: number): FameView {
  const level = levelOf(fans);
  const here = FAME_LEVELS[level];
  const next = FAME_LEVELS[level + 1];
  return {
    level,
    name: here.name,
    fans,
    toNext: next ? (fans - here.fans) / (next.fans - here.fans) : 1,
    next: next?.name ?? null,
  };
}

/** Where and when the car is, for the stickers. */
export interface Surroundings {
  /** 0 by day … 1 at night, by the sun where the car is. */
  night: number;
  rain: number;
}
const CALM: Surroundings = { night: 0, rain: 0 };

export class Career {
  /** New since the app last looked: it shows them and empties the list. */
  readonly raised: { fame: FameView; unlocked: CosmeticItem[] }[] = [];
  /** Something is worth saving. */
  dirty = false;
  private readonly last = { x: 0, y: 0, z: 0, has: false };
  private swung = 0;
  /** As of the last frame of play, for what an event alone does not say. */
  private speed = 0;
  private about: Surroundings = CALM;
  private still = 0;
  private dark = false;

  constructor(
    public progress: Progress,
    private readonly emit: (e: GameEvent) => void,
  ) {}

  get level(): number {
    return levelOf(this.progress.fans);
  }
  get audience(): number {
    return AUDIENCE[this.level];
  }

  // -------------------------------------------------------------------------------------------
  // Earning

  count(what: string, n = 1): number {
    const s = this.progress.stats;
    this.dirty = true;
    return (s[what] = (s[what] ?? 0) + n);
  }
  /** Keep the most there has been. */
  best(what: string, n: number): void {
    const s = this.progress.stats;
    if (n <= (s[what] ?? 0)) return;
    s[what] = n;
    this.dirty = true;
  }
  stat(what: string): number {
    return this.progress.stats[what] ?? 0;
  }

  fans(n: number): void {
    const before = this.level;
    this.progress.fans += Math.round(n);
    this.dirty = true;
    const now = this.level;
    if (now === before) return;
    const unlocked: CosmeticItem[] = [];
    for (let l = before + 1; l <= now; l++) unlocked.push(...this.give((s) => s.by === 'fame' && s.level === l));
    this.bolts(BOLTS.level * (now - before));
    this.raised.push({ fame: fameView(this.progress.fans), unlocked });
    this.emit({ type: 'fame', level: now, previous: before });
  }

  bolts(n: number): void {
    this.progress.bolts += n;
    if (n > 0) this.count('bolts', n);
    this.dirty = true;
  }

  /** A mission is done: its fans and bolts, and what comes with it the first time. */
  mission(id: string, fans: number, bolts: number, first: boolean): CosmeticItem[] {
    this.count('missions');
    if (!first) this.count('missionsAgain');
    const items = first ? this.give((s) => s.by === 'mission' && s.id === id) : [];
    // Again is nice, but the papers have moved on.
    this.fans(first ? fans : fans * 0.1);
    this.bolts(first ? bolts : Math.round(bolts * 0.25));
    return items;
  }

  /** Something between two missions went well (`story/moments.ts`): word gets round, the first time most. */
  moment(id: string): void {
    this.count('moments');
    const first = this.count(`moment.${id}`) === 1;
    if (first) this.count('momentKinds');
    this.fans((first ? 90 : 35) * this.audience);
    this.bolts(first ? 30 : 10);
  }

  /** A better medal than the one there was (either may be none): the difference in bolts. */
  medal(had: Medal | null, has: Medal | null): void {
    const more = (has ? METAL[has] : 0) - (had ? METAL[had] : 0);
    if (more <= 0) return;
    this.bolts(more);
    this.fans(more * this.audience);
  }

  /** The course of the day has been driven to its end: once a day, and better every day in a row. */
  day(day: number): void {
    const s = this.progress.stats;
    if (s.dayLast === day) return;
    s.dayRun = s.dayLast === day - 1 ? (s.dayRun ?? 0) + 1 : 1;
    s.dayLast = day;
    this.count('days');
    this.best('dayBest', s.dayRun);
    const run = Math.min(LONGEST_RUN, s.dayRun);
    this.bolts(BOLTS.day * run);
    this.fans(60 * run * this.audience);
  }

  /** A medal, or one more lost glove: what is waiting for that many. */
  recount(): CosmeticItem[] {
    const medals = Object.keys(this.progress.medals).length;
    const gloves = Math.max(0, ...Object.values(this.progress.gloves).map((g) => g.length));
    return this.give((s) => (s.by === 'medals' && medals >= s.count) || (s.by === 'gloves' && gloves >= s.count));
  }

  private give(suits: (s: CosmeticItem['source']) => boolean): CosmeticItem[] {
    const out: CosmeticItem[] = [];
    for (const item of CATALOGUE) {
      if (!suits(item.source) || this.owns(item.slot, item.id)) continue;
      this.progress.owned.push(itemKey(item.slot, item.id));
      this.emit({ type: 'unlock', item: itemKey(item.slot, item.id) });
      out.push(item);
    }
    if (out.length > 0) this.dirty = true;
    return out;
  }

  // -------------------------------------------------------------------------------------------
  // The garage

  owns(slot: CosmeticSlot, id: string): boolean {
    return findItem(slot, id)?.source.by === 'start' || this.progress.owned.includes(itemKey(slot, id));
  }

  buy(slot: CosmeticSlot, id: string): boolean {
    const item = findItem(slot, id);
    if (!item || item.source.by !== 'bolts' || this.owns(slot, id) || this.progress.bolts < item.source.price) return false;
    this.progress.bolts -= item.source.price;
    this.progress.owned.push(itemKey(slot, id));
    this.count('bought');
    this.emit({ type: 'unlock', item: itemKey(slot, id) });
    return true;
  }

  equip(slot: CosmeticSlot, id: string): boolean {
    if (!this.owns(slot, id)) return false;
    (this.progress.loadout as unknown as Record<string, string>)[slot] = id;
    this.dirty = true;
    return true;
  }

  /** Put something new on, unless the player has chosen something else for that place. */
  wearIfPlain(item: CosmeticItem): void {
    const l = this.progress.loadout as unknown as Record<string, string>;
    if (l[item.slot] === (DEFAULT_LOADOUT as unknown as Record<string, string>)[item.slot]) this.equip(item.slot, item.id);
  }

  garage(missionTitle: (id: string) => string): GarageView {
    const { bolts, loadout } = this.progress;
    return {
      bolts,
      loadout,
      entries: CATALOGUE.map((item) => {
        const owned = this.owns(item.slot, item.id);
        const s = item.source;
        return {
          item,
          owned,
          equipped: (loadout as unknown as Record<string, string>)[item.slot] === item.id,
          affordable: s.by === 'bolts' && bolts >= s.price,
          hint: owned || s.by === 'bolts' || s.by === 'start' ? null
            : s.by === 'mission' ? `Finish ${missionTitle(s.id)}`
            : s.by === 'fame' ? `Become ${FAME_LEVELS[s.level].name}`
            : s.by === 'gloves' ? `Find ${s.count} lost gloves`
            : `Win ${s.count} medals`,
        };
      }),
    };
  }

  // -------------------------------------------------------------------------------------------
  // Listening

  onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'chainBanked':
        this.fans(e.fans);
        this.count('chains');
        this.best('bestChain', e.links);
        this.best('bestBank', e.fans);
        this.best('bestMultiplier', e.multiplier);
        return;
      case 'highFive':
        this.count('fives');
        this.best('fivesInARow', e.chain);
        if (e.quality >= 0.8) {
          this.count('perfectFives');
          this.bolts(BOLTS.perfect);
        }
        if (e.who) this.count(`five.${e.who}`);
        this.count(`fivesIn.${this.progress.loadout.gloves}`);
        this.count(`fivesHat.${this.progress.loadout.hat}`);
        if (this.speed >= 25) this.count('fastFives');
        if (this.about.rain > 0.3) this.count('rainFives');
        return;
      case 'slap':
        if (e.hit !== 'air') this.count('slaps');
        return;
      case 'landed':
        if (e.surface === 'roof') this.count('roofs');
        return;
      case 'propHit': {
        this.count('props');
        this.count(`prop.${e.prop}`);
        const inside = INSIDE[e.prop];
        // Not every one: a meter emptied twice would be suspicious.
        if (inside && this.stat(`prop.${e.prop}`) % 3 === 1) this.bolts(inside);
        return;
      }
      case 'vehicleHit':
        this.count(`vehicle.${e.how}`);
        if (e.how === 'land' || e.how === 'crash') this.count(`${e.how}.${e.vehicle}`);
        return;
      case 'trickEnd':
        if (e.turns < 1) return;
        this.count(`trick.${e.trick}`, e.turns);
        // Jazz hands turn nothing: their number is half-seconds held.
        if (e.trick === 'jazz') {
          this.count('tricks');
          this.best('longestJazz', e.turns);
          return;
        }
        this.count('tricks', e.turns);
        this.best('bestTrick', e.turns);
        return;
      case 'trickBail':
        this.count('bails');
        return;
      case 'lineReleased':
        this.count('swings');
        if (e.perfect) this.count('perfectSwings');
        this.best('perfectStreak', e.streak);
        return;
      case 'slingshotLaunched':
        this.count('slingshots');
        return;
      case 'nearMiss':
        this.count('nearMisses');
        return;
      case 'waterEnter':
        this.count('splashes');
        return;
      case 'driftEnd':
        if (e.level > 0) this.count('drifts');
        if (e.level === 3) this.count('purpleDrifts');
        return;
      case 'wallrunEnd':
        this.count('walls');
        return;
      case 'caught':
        this.count('deliveries');
        return;
      case 'collect':
        if (e.kind === 'spark') this.bolts(BOLTS.spark);
        else if (e.kind === 'glove') this.bolts(BOLTS.glove);
        else if (e.kind === 'billboard') this.bolts(BOLTS.billboard);
        this.count(`collect.${e.kind}`);
        return;
      default:
        return;
    }
  }

  /** Every frame of play: how far, how high, how fast, how still, and what the sky was doing. */
  update(s: PlayerSnapshot, dt = 0, about: Surroundings = CALM): void {
    const l = this.last;
    this.speed = s.speed;
    this.about = about;
    this.still = s.speed < 0.3 && s.supported ? this.still + dt : 0;
    if (this.still > 30 && this.still > this.stat('stillest') + 1) this.best('stillest', this.still);
    // The sun comes up over somebody who was up before it, and high enough to see it do so.
    if (about.night > 0.6) this.dark = true;
    else if (about.night < 0.25 && this.dark) {
      this.dark = false;
      if (s.altitude > 100) this.count('sunrises');
    }
    if (l.has) {
      const d = Math.hypot(s.position.x - l.x, s.position.y - l.y, s.position.z - l.z);
      // A jump of that size is a cut, not a drive.
      if (d < 12) {
        const st = this.progress.stats;
        st.metres = (st.metres ?? 0) + d;
        if (s.left.active || s.right.active) this.swung += d;
        if (about.night > 0.7) st.nightMetres = (st.nightMetres ?? 0) + d;
        if (this.swung > 1) {
          st.swung = (st.swung ?? 0) + this.swung;
          this.swung = 0;
        }
      }
    }
    l.x = s.position.x;
    l.y = s.position.y;
    l.z = s.position.z;
    l.has = true;
    if (s.altitude > this.stat('highest') + 1 && s.supported) this.best('highest', s.altitude);
    if (s.altitude > this.stat('apex') + 2) this.best('apex', s.altitude);
    if (s.speed > this.stat('topSpeed') + 0.5) this.best('topSpeed', s.speed);
  }
}
