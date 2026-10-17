import { clamp, smoothstep } from '../core/xz';
import type { RoadNetwork } from './RoadNetwork';

/**
 * Walk a spline's sections to whatever is in force at `u`, blended across a transition.
 *
 * ## Why this is one function
 *
 * A section boundary is a taper, not a step: over the incoming span's transition length the
 * previous profile eases into the new one. That walk — find the span, decide whether `u` is inside
 * its taper, ease between the two — is the same walk whatever is being eased, and it was written
 * out three times before it was written down once. Each copy read the same fields and each was
 * separately capable of being wrong about them.
 *
 * They were not wrong in the same way, either, which is the argument for this existing. The paint
 * copy took its offsets from the profile a *run* started in and so held them flat through the
 * taper. The junction copy did not exist at all: the junction read the profile at the node, plainly,
 * with no taper anywhere in it — and the node is up to a third of a spline from the gate the
 * junction has to meet, so splitting a road near a junction moved the road's edge and left the
 * apron and the corner footway where they were.
 *
 * ## What the caller supplies
 *
 * `make` turns a profile id into the thing being asked about, and `blend` eases between two of
 * them. Everything about *which* profiles and *how far between* is here; everything about what a
 * cross-section or a set of markings actually is stays with the caller.
 */
export function acrossSpans<T>(
  network: RoadNetwork,
  splineId: string,
  u: number,
  make: (profileId: string) => T,
  blend: (previous: T, current: T, t: number) => T,
): T {
  const list = network.sections.get(splineId);
  if (!list) return make(network.defaultProfileId);

  const index = list.spans.findIndex((s) => u >= s.uStart && u < s.uEnd);
  const i = index < 0 ? list.spans.length - 1 : index;
  const span = list.spans[i];
  const current = make(span.profileId);

  // The transition test is an early-out and not a rule: a length of zero or less converts to a
  // `transitionU` of zero, which the guard below catches anyway. It is here because zero is the
  // default and this saves the lookup and the conversion on most spans.
  if (i === 0 || span.transition <= 0) return current;

  const spline = network.splines.get(splineId);
  if (!spline) return current;

  const transitionU = spline.distanceToU(span.transition);
  if (transitionU <= 1e-9) return current;

  const into = (u - span.uStart) / transitionU;
  if (into >= 1) return current;

  return blend(make(list.spans[i - 1].profileId), current, smoothstep(clamp(into, 0, 1)));
}
