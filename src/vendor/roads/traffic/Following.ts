import { ONE, clamp, frac, guard, isqrt, mm, mulFrac, ratio, trunc } from './Fixed';

/**
 * The three arithmetic kernels, twice: once in doubles and once in integers.
 *
 * The brief asks for the following model to sit behind a one-function interface so
 * it can be swapped without touching data, events or tests, with IDM as the
 * placeholder. It already did. What this file adds is the second reason that
 * interface is worth having: it is also the seam a *representation* swaps at, so
 * the whole simulation can be run in integers and diffed against itself in doubles
 * over ten thousand ticks.
 *
 * That diff is the method. Nobody can eyeball whether an integer rewrite of an IDM
 * term is right; what can be done is to keep the double version as an oracle,
 * assert the integer one tracks it, and — more valuable — record every place the
 * integer version leaves the 32-bit range. See `Fixed.ts` for why the range is
 * *recorded* rather than wrapped.
 *
 * ## The three kernels
 *
 * `free` is the free-flow term: ease off as the limit is approached, as the fourth
 * power of how close you already are. `follow` is the IDM interaction term against
 * one leader. `timeToCover` is the arbitration forecast — how long a driver takes
 * to cross a point, accelerating up to a limit — and it is the one with a square
 * root over variables in it.
 *
 * Everything else in the simulation is comparisons, table lookups and hashes. That
 * is not an accident of this file's scope: it is what "every reason to stop is a
 * leader candidate" buys, and it is why converting the arithmetic is a small file
 * rather than a rewrite.
 */

/** Comfortable acceleration, m/s². */
export const ACCEL = 1.9;
/** Comfortable braking, m/s². Used to shape the following distance. */
export const DECEL = 2.7;
/** Gap kept at a standstill, m. */
export const MIN_GAP = 2.1;
/** Time headway to the vehicle in front, s. */
export const HEADWAY = 1.25;
/**
 * How far ahead in time a driver reads a gap that is opening, s.
 *
 * The interaction term below is about the gap there is now, and at a standstill
 * that is the whole of what it knows: `wanted` collapses to `MIN_GAP` — the
 * anticipation in it is multiplied by the driver's own speed, which is zero — so
 * a car at the back of a queue is handed `1 - (MIN_GAP / gap)²` and nothing
 * else. At the gap a stopped queue actually keeps, that is zero. The driver in
 * front has to physically move away before the one behind is given any
 * acceleration at all, and then only a little, so a queue leaving a green
 * discharges as a crawl: measured on a five-car queue, each driver reached half
 * a metre a second a full second after the one in front, the back three of them
 * spending two seconds at a tenth of that while the road ahead opened up.
 *
 * Which is not what a driver does. They watch the car in front pull away and go
 * with it. So the gap the term is given is the gap that will be there shortly
 * rather than the one there now — and only ever when it is *opening*, which is
 * what keeps this from being a licence to close on somebody: a leader slower
 * than the follower gets no credit, so nothing about approaching, braking or
 * stopping changes by a millimetre.
 *
 * Just under a second, which is what a queue does: at a stop the credit is the
 * leader's speed, so a car in front pulling away at two metres a second hands
 * the one behind about two thirds of its acceleration immediately instead of
 * none. Above that the figure buys little — the gap is opening faster than
 * anyone can use — and a second and a half had drivers rolling up behind a
 * leader who then stopped again.
 *
 * ## Why it is not larger, having been asked
 *
 * A queue discharging from a green was measured directly: ten stopped cars, the
 * leader pulls away, and each car takes 0.60 s to 1.00 s to move after the one
 * in front, averaging 0.87 s, with a steady-state 2.11 s between crossings of
 * the line. Both of those are already quicker than real traffic, which takes
 * 1.0–1.3 s per car off the line and discharges at about 2 s a vehicle, so the
 * start-up wave is not where the model is slow.
 *
 * Raising this is nonetheless the only lever on that wave, and it is bounded on
 * both sides. Above 1.4 the single-lane ring in `rings.test.ts` closes inside
 * its three-metre floor — 2.6 m at 3.2 — and the two-lane roundabout's overlap
 * bound goes with it. Below that ceiling it works but costs more than it buys:
 * 1.4 takes the queue from 0.87 s a car to 0.78 s and takes the city map's
 * stops over twenty seconds from 394 to 442.
 *
 * Capping the credit was tried as a way of buying room — the credit is the
 * leader's speed, so a *fast* leader hands a stopped follower thirteen metres of
 * phantom gap, which is the ring hazard, while the one metre a queue's leader
 * hands over is the part that is wanted. Capping is free on the queue (the cap
 * never binds while the leader is still slow) and it does not buy the ceiling
 * back: 3.2 with the credit held to 2 m still fails the ring, and the cap alone
 * at this setting costs the city 394 stops over twenty seconds against 479. The
 * far end of the credit is doing real work on approach flow.
 */
export const ANTICIPATE = 0.9;
/**
 * And the speed by which it has faded to nothing, m/s.
 *
 * The correction above is needed exactly where the model's own anticipation is
 * not there, and that is a question of the follower's *own* speed: the
 * `speed · closing` term is multiplied by it, so at a standstill it contributes
 * nothing and by walking pace it is already doing the work. So the credit is
 * strongest at rest and gone by the time the driver is rolling, which restores
 * what the term would have said rather than adding a second opinion on top of
 * it.
 *
 * It also keeps the change where the complaint was. Carried all the way up to
 * road speed it made a follower close gaps that somebody was changing lanes
 * into: on a two-lane roundabout, ten seeds that had no two bodies overlapping
 * became twenty-three overlaps, which is the lane-change defect `rings.test.ts`
 * documents being fed rather than a new one. Three metres a second is the whole
 * of the room there is, and the queue still empties. Four does not: this comment
 * used to say four was clear, and it was when it was written, but the bound it
 * was clear of has since tightened and four now reads 1.95 overlaps against a
 * limit of 1.8.
 *
 * Nor can it go the other way to buy a larger `ANTICIPATE`. Confining the credit
 * to a nearly stopped follower — 1.5 with the gain up at 3.2 — helps the first
 * car off the line and nobody else, because the wave down a queue is carried by
 * the cars that are already rolling: the ninth car starts 1.00 s after the
 * eighth either way, which is exactly the figure the change was meant to move.
 */
export const ANTICIPATE_BELOW = 3;

/**
 * What a driver's acceleration is worked out with.
 *
 * Three functions rather than one because they are three separate shapes and the
 * caller takes the minimum of them; bundling them would mean the caller passing in
 * everything all three might want.
 */
export interface Following {
  readonly name: string;
  /** Free-flow: how hard to accelerate with nothing in the way, m/s². */
  free(speed: number, limit: number): number;
  /** Interaction: how hard to accelerate behind one leader, m/s². */
  follow(speed: number, gap: number, leadSpeed: number): number;
  /** Seconds to cover a distance, accelerating comfortably up to a limit. */
  timeToCover(distance: number, speed: number, limit: number): number;
}

// ---------------------------------------------------------------------------
// Doubles: the oracle
// ---------------------------------------------------------------------------

/**
 * The original, unchanged, and the reference the integer version is judged against.
 *
 * Kept as the default because challenge 1 of the conformance plan holds: the
 * decision path is bit-exact in doubles — addition, multiplication and `sqrt` are
 * all required by IEEE 754 to be correctly rounded, and two engines are checked
 * against each other over ten thousand ticks. Fixed point buys the *port* safety
 * from a class of bug; it buys this prototype nothing it did not have, and
 * switching the default would be trading a verified path for an unverified one for
 * no reason.
 */
export const doubleFollowing: Following = {
  name: 'double',

  free(speed, limit) {
    // The free-flow term falls off as the fourth power of how close the driver
    // already is to the limit. Multiplied out rather than raised with `Math.pow`,
    // which ECMAScript leaves implementation-approximated: two engines may return
    // different last bits, and .NET says the same of `Math.Pow`. Squaring twice is
    // the same number everywhere. The association is fixed and has to stay fixed —
    // `(u*u)*(u*u)` and `((u*u)*u)*u` do not always agree in the last bit.
    const u = Math.max(speed, 0) / Math.max(limit, 0.1);
    const u2 = u * u;
    return ACCEL * (1 - u2 * u2);
  },

  follow(speed, gap, leadSpeed) {
    const closing = speed - leadSpeed;
    const wanted =
      MIN_GAP +
      Math.max(0, speed * HEADWAY + (speed * closing) / (2 * Math.sqrt(ACCEL * DECEL)));
    // The gap shortly, not the gap now, while it is opening and while this
    // driver is still slow enough to need telling. See `ANTICIPATE`.
    const credit = Math.max(0, -closing) * ANTICIPATE * Math.max(0, 1 - speed / ANTICIPATE_BELOW);
    const clear = Math.max(gap + credit, 0.35);
    return ACCEL * (1 - (wanted / clear) * (wanted / clear));
  },

  timeToCover(distance, speed, limit) {
    // Both floored at zero, and this is not defensive dressing — it is the domain of
    // the formula below. A negative distance puts a negative number under the square
    // root, and `Math.sqrt` of one is NaN, which a simulation does not notice: it
    // propagates into a gap, into a held position, and a vehicle's `distance` becomes
    // NaN four calls later with nothing to say where it came from. Measured, that is
    // exactly what happened — a car five millimetres past the end of its lane and
    // nearly stopped, asked how long it would take to reach a merge it had already
    // passed.
    //
    // The integer port below has had this floor since it was written, which is the
    // useful part of the story: the port was built to check this model and it found
    // a bug in it, and then failed to report it, because the sweep that compares the
    // two only ever offered positive distances. It does not any more.
    const d = Math.max(distance, 0);
    const v = Math.max(speed, 0);
    const top = Math.max(limit, v, 0.5);
    // Distance used getting up to speed, if it gets there at all.
    const runUp = (top * top - v * v) / (2 * ACCEL);
    if (runUp >= d) return (Math.sqrt(v * v + 2 * ACCEL * d) - v) / ACCEL;
    return (top - v) / ACCEL + (d - runUp) / top;
  },
};

// ---------------------------------------------------------------------------
// Integers: what a port computes
// ---------------------------------------------------------------------------

/** Millimetres per second squared. */
const ACCEL_MM = mm(ACCEL);
/** `2·sqrt(ACCEL·DECEL)`, in mm/s². A constant, so its root is taken once, here. */
const BRAKE_SHAPE_MM = 2 * isqrt(ACCEL_MM * mm(DECEL));
const MIN_GAP_MM = mm(MIN_GAP);
/** Headway at `ONE` scale: 1.25 s. */
const HEADWAY_FRAC = frac(HEADWAY);
/** And the look-ahead on an opening gap, the same way. */
const ANTICIPATE_FRAC = frac(ANTICIPATE);
/** The speed it has faded out by, mm/s. */
const ANTICIPATE_BELOW_MM = mm(ANTICIPATE_BELOW);
/** The shortest gap the interaction term will divide by, mm. */
const CLEAR_FLOOR_MM = mm(0.35);
/** And the slowest limit the free-flow term will divide by, mm/s. */
const LIMIT_FLOOR_MM = mm(0.1);
/** The floor `timeToCover` puts under its top speed, mm/s. */
const TOP_FLOOR_MM = mm(0.5);
/**
 * The resolution `timeToCover` works in: sixteenths of a tick.
 *
 * Finer than a tick, and the reason is a bug worth recording. The two-term branch
 * — time to reach the limit, then time at the limit — truncated each term
 * separately, so the answer could be two ticks short of the truth. At 25 m/s that
 * is two and a half metres of misjudgement in a merge forecast, which is material:
 * this number decides whether a gap is wide enough. Summing at a finer scale and
 * truncating once brings the error back under a hundredth of a second.
 *
 * The caller only ever compares two of these against each other, so there is no
 * reason for the result to be tick-quantised at all — that was an assumption, not
 * a requirement.
 */
const SUB = 320;

/**
 * How far a ratio is allowed to get before it is held there, at `ONE` scale.
 *
 * The saturation the brief says every ratio-of-metres term needs, and the number
 * is chosen so that **it cannot be observed**. Both terms below have the shape
 * `ACCEL · (1 − r²)`, and the caller clamps the result at `-MAX_BRAKE`. So any `r`
 * past `sqrt(1 + MAX_BRAKE/ACCEL)` — about 2.28 — already produces full braking,
 * and every larger `r` produces the same full braking. Saturating at 4 therefore
 * changes no answer the simulation can act on, while bringing the worst square
 * from over 10¹⁴ down to 2.7×10⁸, comfortably inside int32.
 *
 * `tests/fixed.test.ts` asserts that equivalence rather than asserting the
 * constant, because the constant is only correct relative to `ACCEL` and
 * `MAX_BRAKE` and would quietly stop being safe if either moved.
 */
export const SATURATE = 4 * ONE;

export const fixedFollowing: Following = {
  name: 'fixed',

  free(speed, limit) {
    const v = Math.max(mm(speed), 0);
    const top = Math.max(mm(limit), LIMIT_FLOOR_MM);
    // Saturated before squaring, and then again before the second squaring. Both
    // matter: `u` is a speed over a speed and a car doing twice the limit is not
    // impossible — a limit drops at a junction mouth and the driver has not slowed
    // yet — and `u²` is what the second multiply squares.
    const u = clamp(ratio(v, top, 'free: speed / limit'), 0, SATURATE);
    const u2 = clamp(mulFrac(u, u, 'free: u * u'), 0, SATURATE);
    const u4 = mulFrac(u2, u2, 'free: u2 * u2');
    // `ACCEL · (1 − u⁴)`, in mm/s².
    return trunc(guard(ACCEL_MM * (ONE - u4), 'free: accel * (1 - u4)') / ONE) / 1000;
  },

  follow(speed, gap, leadSpeed) {
    const v = mm(speed);
    const closing = v - mm(leadSpeed);

    // `speed · closing` in (mm/s)². This is the product the plan did not flag and
    // the second-worst site in the file: at 30 m/s closing on a stopped car it is
    // 9×10⁸, which fits — and at 50 m/s it is 2.5×10⁹, which does not. A road
    // network does not sign 50 m/s, so nothing here reaches it; a motorway module
    // would, and that is exactly the sort of thing that is cheap to know now and
    // expensive to discover in Burst.
    const squeeze = trunc(guard(v * closing, 'follow: speed * closing') / BRAKE_SHAPE_MM);
    const wanted = MIN_GAP_MM + Math.max(0, trunc((v * HEADWAY_FRAC) / ONE) + squeeze);
    // The gap shortly, not the gap now, while it is opening and while this
    // driver is still slow enough to need telling. See `ANTICIPATE`.
    //
    // In two truncations rather than one product of three: `opening` is up to
    // 30×10⁶ mm/s and each of the other two is at `ONE` scale, so multiplying
    // all three would leave int32 an order of magnitude behind. Each step here
    // is the same size as the headway term above, which is the one this is
    // standing in for.
    const opening = Math.max(0, -closing);
    const fade = Math.max(0, ONE - trunc((v * ONE) / ANTICIPATE_BELOW_MM));
    const ahead = trunc(guard(opening * ANTICIPATE_FRAC, 'follow: opening * anticipate') / ONE);
    const credit = trunc(guard(ahead * fade, 'follow: anticipate * fade') / ONE);
    const clear = Math.max(mm(gap) + credit, CLEAR_FLOOR_MM);

    const r = clamp(ratio(wanted, clear, 'follow: wanted / clear'), 0, SATURATE);
    const r2 = mulFrac(r, r, 'follow: r * r');
    return trunc(guard(ACCEL_MM * (ONE - r2), 'follow: accel * (1 - r2)') / ONE) / 1000;
  },

  timeToCover(distance, speed, limit) {
    const d = Math.max(mm(distance), 0);
    const v = Math.max(mm(speed), 0);
    const top = Math.max(mm(limit), v, TOP_FLOOR_MM);

    // Distance used getting up to speed, in mm. `top² − v²` in (mm/s)² is up to
    // 9×10⁸ at the speeds a road signs, and this is the third product worth
    // watching — it is the one that grows fastest with the speed limit.
    const spread = guard(top * top - v * v, 'timeToCover: top² - v²');
    const runUp = trunc(spread / (2 * ACCEL_MM));

    if (runUp >= d) {
      // `(sqrt(v² + 2·a·d) − v) / a`. The square root over variables that the plan
      // said would never be needed.
      const under = guard(v * v + 2 * ACCEL_MM * d, 'timeToCover: v² + 2ad');
      const reached = isqrt(under);
      return trunc(guard((reached - v) * SUB, 'timeToCover: reach * SUB') / ACCEL_MM) / SUB;
    }
    // Both terms at the finer scale, summed, and truncated once at the end.
    const toTop = guard((top - v) * SUB, 'timeToCover: toTop * SUB') / ACCEL_MM;
    const rest = guard((d - runUp) * SUB, 'timeToCover: rest * SUB') / top;
    return trunc(toTop + rest) / SUB;
  },
};

/** Both, by name, for a test that wants to run the same fixture through each. */
export const followingModels: Record<string, Following> = {
  double: doubleFollowing,
  fixed: fixedFollowing,
};
