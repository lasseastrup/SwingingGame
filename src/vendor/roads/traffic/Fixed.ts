/**
 * Integer arithmetic, in the units a port would use, with the overflows visible.
 *
 * ## Why this exists, given the sim is already deterministic
 *
 * It is not for determinism. The decision path is bit-exact in doubles and two
 * engines are checked against each other over ten thousand ticks, so nothing here
 * makes two clients agree that did not already. The reason to do it is narrower
 * and better: **this is where the design's worst class of bug lives, and this is
 * the cheapest place it will ever be to find one.**
 *
 * The class is worth stating precisely, because it is not the one people expect.
 * An integer overflow in this simulation is not a crash and not a desync — it is
 * *deterministic*. Every client computes the same wrong answer, so no checksum
 * fires, no determinism test fails, and two machines agree perfectly about a car
 * that has just accelerated into the back of a queue. It surfaces as "the traffic
 * looks wrong sometimes", weeks later, on a platform where the arithmetic is
 * compiled and the intermediate values are not inspectable.
 *
 * ## The trick: detect, do not wrap
 *
 * A first instinct is to make this module behave exactly like int32 — mask with
 * `| 0`, let products wrap — so that the TypeScript run reproduces what the C#
 * run would do. That is the wrong goal.
 *
 * A double holds every 32-bit integer exactly, so integer arithmetic in
 * TypeScript is already int32 arithmetic *until it overflows*. Where it would
 * overflow, a double keeps going and stays correct. That is not a limitation to
 * work around; it is a better instrument than the real thing, because it lets a
 * value be checked against the int32 range at the moment it leaves it. Wrapping
 * would give a garbage number and nowhere to look. Not wrapping gives the exact
 * value, and `guard()` says which expression produced it.
 *
 * So this module computes in doubles held to integer values, and asserts the
 * range. The result is a catalogue of every site that needs a wider intermediate
 * or a saturation point — which is precisely what the port needs to be handed,
 * and it is knowledge that survives the language.
 *
 * ## Units
 *
 * Millimetres, millimetres per second, millimetres per second squared, and ticks.
 * Distances reach a couple of thousand kilometres before int32 runs out and a road
 * network is a few kilometres across; speeds have four orders of magnitude spare.
 * Neither of those is where the trouble is. The trouble is *products* — a ratio
 * squared, a speed times a closing speed — and those are what the helpers below
 * are for.
 */

/** The range a 32-bit signed integer covers. */
export const INT32_MIN = -2147483648;
export const INT32_MAX = 2147483647;

/** Millimetres in a metre, and the scale every length here is held at. */
export const MM = 1000;

/**
 * The scale dimensionless quantities are held at.
 *
 * A ratio of two lengths, or a fraction of a limit — the things that get squared.
 * 4096 rather than 65536 (the obvious Q16.16 choice) for one reason: the square of
 * a saturated ratio has to fit in int32 with room to spare, and at 65536 the
 * square of even 2.0 is 1.7×10¹⁰. Precision costs nothing here — a ratio is used
 * to shape an acceleration that is then clamped, so a quarter of a thousandth is
 * far below anything observable — and headroom costs everything.
 */
export const ONE = 4096;

/** Metres to millimetres, rounded to an integer. */
export const mm = (metres: number): number => Math.round(metres * MM);
/** And back, for comparing against the double implementation. */
export const metres = (millimetres: number): number => millimetres / MM;
/** A dimensionless value at `ONE` scale. */
export const frac = (value: number): number => Math.round(value * ONE);

/**
 * Where a value went outside int32, if anywhere.
 *
 * A record rather than a throw, because the interesting question is not "does
 * this one expression overflow" but "which expressions overflow across ten
 * thousand ticks of real traffic" — and a throw stops at the first one. Tests
 * clear it, run, and read it.
 */
export interface Overflow {
  /** What was being computed. */
  where: string;
  /** The value that did not fit. */
  value: number;
}

const overflows: Overflow[] = [];
let watching = false;

/** Start recording range violations, discarding anything recorded before. */
export function watch(): void {
  overflows.length = 0;
  watching = true;
}

/** Stop, and hand over what was seen. */
export function seen(): Overflow[] {
  watching = false;
  return [...overflows];
}

/**
 * Note a value's magnitude, and hand it back unchanged.
 *
 * The whole instrument. Wrapping here would destroy the evidence: an int32
 * multiply that overflows produces a number with no relationship to the right
 * answer, and from there the only thing to do is guess which term was at fault.
 * Passing the true value through and recording that it did not fit means a test
 * can say exactly which expression needs widening and by how much.
 */
export function guard(value: number, where: string): number {
  if (watching && (value > INT32_MAX || value < INT32_MIN)) {
    overflows.push({ where, value });
  }
  return value;
}

/**
 * Multiply two `ONE`-scaled values, keeping the scale.
 *
 * The one operation that needs saying something about. `(a * b) / ONE` is
 * arithmetically right and is where every overflow in this file comes from: the
 * *product* has to fit before the division brings it back down, so two values
 * that each fit comfortably can produce an intermediate that does not. In C# this
 * is what a `long` intermediate — or a shift-then-multiply — is for, and
 * `guard` is what says which sites need one.
 *
 * Truncating toward zero rather than rounding, explicitly, because "the compiler's
 * default" is not a specification and two languages need not share one.
 */
export function mulFrac(a: number, b: number, where: string): number {
  const product = guard(a * b, where);
  return trunc(product / ONE);
}

/**
 * Divide two lengths into an `ONE`-scaled ratio.
 *
 * Scaling the numerator *before* dividing is what keeps the fractional part, and it
 * is also an overflow site in its own right: at `ONE = 4096`, a numerator past about
 * 524 m no longer fits once scaled. That sounds academic and is not — the wanted gap
 * in the interaction term reaches 616 m at 50 m/s closing on a stopped car, and the
 * catalogue duly found it.
 *
 * It is worth calling out because of *where* it sits. Saturating the ratio, which is
 * what the brief asks for and what the callers do, happens **after** this returns —
 * so a saturated ratio computed from an overflowed numerator is a saturation that
 * does nothing. The fix has to be here.
 *
 * So: when the numerator is too large to scale, divide first and scale after. That
 * loses everything below the unit, which is exactly the case where nobody can
 * possibly care — a ratio that large is about to be saturated to 4.
 */
export function ratio(a: number, b: number, where: string): number {
  if (b === 0) return INT32_MAX;
  if (a > INT32_MAX / ONE || a < INT32_MIN / ONE) return trunc(a / b) * ONE;
  return trunc(guard(a * ONE, where) / b);
}

/**
 * Truncation toward zero, spelled out.
 *
 * Not `Math.floor`, which rounds negatives away from zero, and not `| 0`, which
 * would silently wrap the very values this file exists to catch. C#'s integer
 * division truncates toward zero, so this is what a port does, and writing it out
 * is what keeps the two the same.
 */
export const trunc = (value: number): number => (value < 0 ? Math.ceil(value) : Math.floor(value));

/** Hold a value inside a range. */
export const clamp = (value: number, low: number, high: number): number =>
  value < low ? low : value > high ? high : value;

/**
 * Integer square root: the largest `r` with `r*r <= n`.
 *
 * The plan for this step said integer square roots would only ever be needed over
 * constants, precomputed once. That turned out to be wrong, and finding it out is
 * one of the things this step is for: `timeToCover` takes the root of
 * `speed² + 2·a·distance`, which is three variables, and it runs inside the
 * junction arbitration on every claim. So there has to be a real one.
 *
 * Newton's method, terminating on **stopped decreasing** rather than on equality.
 * That is the brief's advice and it is not a nicety: the iteration for a
 * non-square oscillates between two adjacent values forever, so `while (next !==
 * guess)` never returns. Stopping when the next guess is no better is the
 * condition that terminates for every input, and it is the same number of
 * iterations for the ones where equality would have worked.
 */
export function isqrt(n: number): number {
  if (n <= 0) return 0;
  if (n < 4) return 1;
  // A starting guess from the bit length, which halves the iterations and needs
  // no floating point of its own. Doubled in a loop rather than raised to a power:
  // `Math.pow` is one of the calls the determinism rules forbid, because
  // ECMAScript leaves it implementation-approximated and .NET says the same of
  // `Math.Pow`. Repeated multiplication by two is exact everywhere.
  let guess = 1;
  let probe = n;
  while (probe > 0) {
    probe = Math.floor(probe / 4);
    guess = guess * 2;
  }

  for (let i = 0; i < 40; i++) {
    const next = trunc((guess + trunc(n / guess)) / 2);
    if (next >= guess) break;
    guess = next;
  }
  // Newton from above lands on the floor or one over it; step down if it is over.
  while (guess * guess > n) guess -= 1;
  return guess;
}
