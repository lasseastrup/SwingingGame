/**
 * How many cars there should be, as a function of the tick and nothing else.
 *
 * ## Target, not rate
 *
 * The brief is firm about this and it is worth restating, because a spawn rate is
 * the obvious way to write it and is wrong. A rate has to be integrated to know
 * how many cars there are, so the count becomes state — state that a rollback has
 * to restore exactly, that a joiner has to be told, and that drifts if any two
 * clients ever disagree about a single spawn. A *target* is a pure function of the
 * tick: every client works out the same number for tick 40,000 without having
 * simulated a single one of the ticks before it, and a cold joiner is right
 * immediately rather than after a day of catching up.
 *
 * ## The curve is authored
 *
 * Twenty-four numbers, one per hour, interpolated. Not a formula, and specifically
 * not a sine wave: a real day has two commutes of different heights, a lunch bump,
 * and a floor that is not zero, and none of those falls out of a smooth curve. It
 * is also a table rather than trigonometry because the determinism rules forbid
 * `sin` in a deciding file — for good reason, since ECMAScript leaves it
 * implementation-approximated — and a lookup with a linear blend is exact
 * everywhere.
 *
 * ## Falling by ending trips, never by culling
 *
 * When the target drops through the evening, the population has to come down.
 * There are two ways and only one is allowed. Removing cars because a count says
 * there are too many is a decision taken on a *city-wide* number, which means a
 * single late event that changes the count by one can change which car is removed
 * on the other side of the map — the exact class of long-range coupling that makes
 * a rollback expensive and a divergence likely. Instead, every car is given a trip
 * length from its own identity when it appears, and leaves when the trip is spent.
 * The population falls because arrivals stop replacing departures, and no car's
 * fate depends on any other car.
 */

/**
 * Ticks in a day, for a host that wants one.
 *
 * Twenty-four minutes at 20 Hz, so an hour is a minute. Short enough that a whole
 * day is watchable in the editor, which is the only reason to pick a number at all —
 * nothing in the design depends on the figure, and a shipped game would set it from
 * whatever its own clock does.
 *
 * Hour zero is midnight, so a `Traffic` started with a day begins at its quietest
 * and fills through the morning.
 */
export const DAY_TICKS = 28_800;

/** Hours in the curve below, which is what makes an hour `DAY_TICKS / HOURS`. */
const HOURS = 24;

/**
 * The day, as a fraction of the base population, hour by hour from midnight.
 *
 * Authored to look like traffic rather than to be smooth: a hard morning peak at
 * eight that falls away fast, a broad flat middle that never drops to nothing
 * because deliveries and buses do not stop, a fatter evening peak spread over
 * three hours because everybody leaves at a slightly different time, and a floor
 * of a few per cent overnight rather than zero.
 */
const CURVE = [
  0.10, 0.06, 0.05, 0.05, 0.08, 0.20, 0.50, 0.85,
  1.00, 0.80, 0.65, 0.62, 0.68, 0.66, 0.64, 0.70,
  0.88, 1.00, 0.92, 0.70, 0.50, 0.36, 0.24, 0.15,
];

/**
 * Where in the day a tick falls, 0 to 1.
 *
 * `dayTicks` of zero means no day at all, which is the default — see `targetAt`.
 */
export function dayFraction(tick: number, dayTicks = DAY_TICKS): number {
  if (dayTicks <= 0) return 0;
  const day = ((tick % dayTicks) + dayTicks) % dayTicks;
  return day / dayTicks;
}

/**
 * How busy the day is at this tick, as a fraction of the base population.
 *
 * Linear between the authored hours. Interpolated rather than stepped because a
 * step would put a hundred cars onto the network in one tick at eight o'clock,
 * which no amount of spawn limiting hides.
 */
export function dayCurve(tick: number, dayTicks = DAY_TICKS): number {
  if (dayTicks <= 0) return 1;
  const hours = dayFraction(tick, dayTicks) * HOURS;
  const i = Math.floor(hours);
  const f = hours - i;
  const a = CURVE[i % HOURS];
  const b = CURVE[(i + 1) % HOURS];
  return a + (b - a) * f;
}

/**
 * How many cars the network should be holding at this tick.
 *
 * `dayTicks` of zero — the default for a `Traffic` that was not told otherwise —
 * means a flat day, and the target is just the base. That is deliberate and worth
 * defending rather than apologising for.
 *
 * A day curve is *content*: it says what the world is like, not whether the
 * simulation is right. Every behavioural invariant in the test suite — no two cars
 * in one place, no junction locked solid, a queue that clears — is measured against
 * a population, and measuring it against a population that is halving underneath
 * the measurement tests the curve rather than the invariant. So the mechanism ships
 * off by default, the app turns it on, and the curve has tests of its own.
 *
 * It is also the honest reading of the brief, which calls the curve authored: a
 * shipped game sets its own from its own clock, and nothing in the design depends
 * on the shape.
 */
export function targetAt(tick: number, base: number, dayTicks = 0): number {
  // Floor of x + 0.5 rather than `Math.round`, which takes a half up here and to
  // even in .NET: the same curve would ask the two sides of a port for different
  // numbers of cars. With no day the curve is 1 and `base` is already whole, so
  // this changes nothing until a day is switched on.
  return Math.floor(base * dayCurve(tick, dayTicks) + 0.5);
}

/**
 * How far off target the population may drift before anything is done about it.
 *
 * A few per cent, and the reason is rollback. Without a deadband, a population one
 * car below target spawns, so a late event that removes one car anywhere changes
 * whether a spawn happened — and a spawn changes an id, which changes a colour and
 * a turn and a place in every tiebreak, across the whole network. With a deadband
 * the common case is *inert*: the count moves by one, the error stays inside the
 * band, and nothing downstream notices.
 *
 * Which is the difference between a rollback that costs a few ticks of arithmetic
 * and one that visibly reshuffles the city.
 */
export const DEADBAND = 0.04;

/**
 * How many cars should arrive across the whole network on this tick.
 *
 * Stateless: a function of the shortfall, with no accumulator anywhere. The caller
 * turns it into a decision per portal by splitting it by weight and rolling a hash
 * of the portal's name and the tick against the result — which is the brief's
 * `hash(portalId, tick) % N < f(error)`.
 *
 * **A rate for the network, not a chance for each portal**, and that distinction is
 * a bug I wrote and had to be shown. Expressed as a per-portal probability, the
 * arrival rate multiplies by however many portals a network happens to have: the
 * same figure that trickles onto a crossroads with four edges floods a city with
 * forty. It read plausibly and produced a wall of cars, and what surfaced was not a
 * population complaint but a lane change into an occupied space and a junction that
 * would not clear — because the density was far outside anything the following model
 * had been tuned against.
 *
 * So the shortfall is filled over `FILL_TICKS`, which makes the rate independent of
 * how the network is carved up, and the caller divides it.
 */
export function arrivalsPerTick(population: number, target: number): number {
  if (target <= 0) return 0;
  const shortfall = target - population;
  // Inside the deadband, nothing happens at all. Above target, likewise: the
  // population comes down by trips ending, never by anything being removed.
  if (shortfall <= target * DEADBAND) return 0;
  const rate = shortfall / FILL_TICKS;
  return rate < MAX_PER_TICK ? rate : MAX_PER_TICK;
}

/**
 * The time constant on closing a shortfall, in ticks.
 *
 * A second, and the figure was measured rather than picked. At five seconds — the
 * first guess, and the one that sounds more careful — a network a few cars below
 * target refilled at half the rate cars were leaving it, so it drained steadily and
 * the mean speed collapsed: not because there were too many cars but because there
 * were too few *fresh* ones, and the average was left to the queue at the junction.
 *
 * A proportional rate is small near the target by construction, which is the whole
 * point of it, so the constant has to be short enough that the small rate still
 * beats the departures. One second does; five did not.
 */
const FILL_TICKS = 20;

/**
 * And a ceiling, in cars per tick across the whole network.
 *
 * Ten a second, so an empty network fills in a couple of seconds rather than in one
 * tick. Without it a proportional rate on a large shortfall asks every portal at
 * once and the limit becomes whatever `add` happens to reject — which is a rate set
 * by a collision check rather than by a decision.
 */
const MAX_PER_TICK = 0.5;
