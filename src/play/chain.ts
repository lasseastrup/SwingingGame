/**
 * The running chain (VISION §5): everything stylish adds a link. Points add up; the multiplier is how
 * many *different* things are in it, so doing one trick forever is worth little and doing everything
 * once is worth a lot. A chain lives on a short fuse that every link lights anew and that burns fast on
 * the ground, slowly in the air. When it runs out the chain banks as fans; a wipe-out takes the
 * multiplier and leaves the points, because nothing here is lost by failing (VISION §2.4).
 */
import type { GameEvent } from '../contracts/game';
import type { ChainView } from '../contracts/meta';

export const CHAIN = {
  /** Seconds a link lasts with the wheels on the ground. */
  fuse: 3.4,
  /** How fast the fuse burns in the air and on a line, as a share of that. */
  airBurn: 0.4,
  lineBurn: 0.3,
  /** Every this many links the multiplier grows by one, whatever they are. */
  every: 10,
  maxMultiplier: 30,
  /** The same move again in one chain is worth 1/(1 + repeat·n), but never less than `least`. */
  repeat: 0.22,
  least: 0.3,
  /** Fans per point times multiplier. */
  fans: 0.25,
  /** Chains smaller than this just fade (a single swing is not an event). */
  worthBanking: 12,
};

export class Chain {
  points = 0;
  links = 0;
  /** The longest so far this session (links), for stickers. */
  longest = 0;
  /** How many people watch: the better known the car, the more fans the same chain makes (src/meta/career.ts). */
  audience = 1;
  private fuse = 0;
  private readonly seen = new Map<string, number>();
  private readonly shown: ChainView = { points: 0, multiplier: 1, links: 0, label: '', time: 0 };

  constructor(private readonly emit: (e: GameEvent) => void) {}

  get multiplier(): number {
    return Math.max(1, Math.min(CHAIN.maxMultiplier, this.seen.size + Math.floor(this.links / CHAIN.every)));
  }

  get active(): boolean {
    return this.links > 0;
  }

  /** One more link: `move` says what counts as the same thing again, `label` is what the player reads. */
  add(move: string, label: string, points: number): void {
    const before = this.seen.get(move) ?? 0;
    this.seen.set(move, before + 1);
    const worth = Math.max(1, Math.round(points * Math.max(CHAIN.least, 1 / (1 + CHAIN.repeat * before))));
    this.points += worth;
    this.links++;
    this.longest = Math.max(this.longest, this.links);
    this.fuse = CHAIN.fuse;
    this.shown.label = label;
    this.emit({ type: 'chain', label, points: worth, links: this.links, multiplier: this.multiplier });
  }

  /** Something that keeps the chain alive without being a link (holding on, turning a trick). */
  keep(): void {
    if (this.links > 0) this.fuse = Math.max(this.fuse, CHAIN.fuse * 0.6);
  }

  update(dt: number, where: 'ground' | 'air' | 'line'): void {
    if (this.links === 0) return;
    this.fuse -= dt * (where === 'ground' ? 1 : where === 'air' ? CHAIN.airBurn : CHAIN.lineBurn);
    if (this.fuse <= 0) this.bank();
  }

  /** Pay it out. Returns the fans it made. */
  bank(): number {
    const { points, links, multiplier } = this;
    this.clear();
    if (points < CHAIN.worthBanking) return 0;
    const fans = Math.ceil(points * multiplier * CHAIN.fans * this.audience);
    this.emit({ type: 'chainBanked', fans, links, multiplier });
    return fans;
  }

  /** A wipe-out: the multiplier is gone, the points are paid. */
  lose(): void {
    if (this.links === 0) return;
    const { points, links } = this;
    this.clear();
    if (links < 2) return;
    this.emit({ type: 'chainLost' });
    const fans = Math.ceil(points * CHAIN.fans * this.audience);
    if (points >= CHAIN.worthBanking) this.emit({ type: 'chainBanked', fans, links, multiplier: 1 });
  }

  /** For the HUD; null when there is none. The object is reused. */
  view(): ChainView | null {
    if (this.links === 0) return null;
    const v = this.shown;
    v.points = this.points;
    v.links = this.links;
    v.multiplier = this.multiplier;
    v.time = Math.max(0, Math.min(1, this.fuse / CHAIN.fuse));
    return v;
  }

  clear(): void {
    this.points = this.links = 0;
    this.fuse = 0;
    this.seen.clear();
  }
}
