/**
 * What the car has come to (VISION §5): fans, the fame they add up to, bolts, and everything counted
 * for the album. It listens to the game and keeps the saved progress true; it draws nothing.
 *
 * Fans follow fame: the same trick in front of a famous car's crowd makes far more of them than an
 * unknown car's did, so a level takes about as long to earn at the top as at the bottom.
 */
import type { CosmeticItem, CosmeticSlot } from '../contracts/cosmetics';
import type { GameEvent, PlayerSnapshot, Progress } from '../contracts/game';
import type { PropKind } from '../contracts/life';
import { FAME_LEVELS, type FameView, type GarageView } from '../contracts/meta';
import { CATALOGUE, findItem, itemKey } from './catalogue';

/** What the same chain is worth, by fame level: roughly, how many are watching. */
export const AUDIENCE: readonly number[] = [1, 2, 5, 11, 24, 50, 100, 220, 400];

/** Bolts for the small things. Missions name their own price. */
export const BOLTS = { spark: 10, glove: 50, billboard: 25, perfect: 1, level: 100 } as const;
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

export class Career {
  /** New since the app last looked: it shows them and empties the list. */
  readonly raised: { fame: FameView; unlocked: CosmeticItem[] }[] = [];
  /** Something is worth saving. */
  dirty = false;
  private readonly last = { x: 0, y: 0, z: 0, has: false };
  private swung = 0;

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
    const items = first ? this.give((s) => s.by === 'mission' && s.id === id) : [];
    // Again is nice, but the papers have moved on.
    this.fans(first ? fans : fans * 0.1);
    this.bolts(first ? bolts : Math.round(bolts * 0.25));
    return items;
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
        if (e.how === 'land') this.count(`land.${e.vehicle}`);
        return;
      case 'trickEnd':
        if (e.turns < 1) return;
        this.count('tricks', e.turns);
        this.count(`trick.${e.trick}`, e.turns);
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

  /** Every frame of play: how far, how high, how fast. */
  update(s: PlayerSnapshot): void {
    const l = this.last;
    if (l.has) {
      const d = Math.hypot(s.position.x - l.x, s.position.y - l.y, s.position.z - l.z);
      // A jump of that size is a cut, not a drive.
      if (d < 12) {
        const st = this.progress.stats;
        st.metres = (st.metres ?? 0) + d;
        if (s.left.active || s.right.active) this.swung += d;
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
    if (s.speed > this.stat('topSpeed') + 0.5) this.best('topSpeed', s.speed);
  }
}
