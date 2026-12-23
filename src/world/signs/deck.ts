/**
 * Which sign goes where: every kind dealt from a shuffled pack, so a street never says the same thing twice and
 * every joke is told before any is repeated.
 */
import type { DistrictId } from '../../contracts/city';
import { Rng, mixSeed } from '../../core/rng';
import { ADVERTS, BLADES, NEON, POSTERS, SHOPS } from './jokes';

export class Deck<T> {
  private at = 0;
  constructor(private readonly cards: T[]) {}

  /** The next card; the pack goes round. */
  deal(): T {
    const c = this.cards[this.at];
    this.at = (this.at + 1) % this.cards.length;
    return c;
  }

  get size(): number {
    return this.cards.length;
  }
}

export function shuffled(n: number, rng: Rng): number[] {
  const out = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The packs of one city. Shops are dealt per district: a warehouse sells no hats. */
export class SignDecks {
  readonly shops: Record<DistrictId, Deck<number>>;
  readonly blades: Deck<number>;
  readonly neon: Deck<number>;
  readonly posters: Deck<number>;
  readonly adverts: Deck<number>;

  constructor(seed: number) {
    const rng = new Rng(mixSeed(seed, 0x51c5));
    const districts: DistrictId[] = ['downtown', 'midtown', 'oldtown', 'harbour', 'residential', 'park'];
    this.shops = Object.fromEntries(
      districts.map((d) => {
        // The harbour's own trades come first there; everywhere else, whoever is not tied to another place.
        const all = shuffled(SHOPS.length, rng).filter((i) => !SHOPS[i].at || SHOPS[i].at!.includes(d));
        const own = d === 'harbour' ? all.filter((i) => SHOPS[i].at?.includes(d)) : [];
        return [d, new Deck(own.length ? [...own, ...all.filter((i) => !own.includes(i)).slice(0, 14)] : all)];
      }),
    ) as Record<DistrictId, Deck<number>>;
    this.blades = new Deck(shuffled(BLADES.length, rng));
    this.neon = new Deck(shuffled(NEON.length, rng));
    this.posters = new Deck(shuffled(POSTERS.length, rng));
    this.adverts = new Deck(shuffled(ADVERTS.length, rng));
  }
}
