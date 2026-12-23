/**
 * The course of the day (VISION §5): a ring run nobody drew. A number makes a walk through the streets,
 * whatever they are, with a corner here and there and rings where a swing goes by itself. The
 * same number makes the same course on the same city, so everybody gets the same one that day; which
 * numbers are any good was found out beforehand, by a bot that drove them (`tools/modes/daily.mjs`).
 */
import type { CityLayout, DistrictId } from '../../contracts/city';
import type { WorldQuery } from '../../contracts/world';
import { Rng } from '../../core/rng';
import { ringCourse, type RingRunSpec } from './courses';
import { streetGraph, walkStreets, type ChartRoute, type StreetGraph } from './route';
import type { RingCourse } from './types';

/** As long as this from the first to the last corner (chart m). */
const LENGTH = [540, 940] as const;
const FEWEST_RINGS = 8;
/** How high the rings hang (m): where a swing down that street comes through twice, and not only the top of a good one. */
const HEIGHT = 12;
const HEIGHTS: Partial<Record<DistrictId, number>> = { downtown: 14, oldtown: 10 };

const TURNS = [Math.PI / 2, -Math.PI / 2, 0, Math.PI / 4, -Math.PI / 4];

export function dailyCourse(id: string, seed: number, layout: CityLayout, query: WorldQuery): RingCourse | null {
  const graph = streetGraph(layout);
  const rng = new Rng(seed * 7919 + 13);
  for (let i = 0; i < 24; i++) {
    const walk = stroll(graph, rng);
    if (!walk) return null;
    const { route, district } = walk;
    const base = (district && HEIGHTS[district]) ?? HEIGHT;
    const swing = rng.range(1, 3.5);
    const beat = Array.from({ length: 5 }, () => rng.range(-1, 1));
    const weave = rng.chance(0.4) ? rng.range(1.5, 3.2) : 0;
    const spec: RingRunSpec = {
      id,
      route: () => route,
      spacing: rng.range(56, 74),
      first: 55,
      // Room to come out of a corner and into the next: every ring hangs where the car goes straight again.
      exit: 48,
      entry: 22,
      last: 15,
      radius: 7,
      height: (n) => base + swing * beat[n % beat.length],
      offset: weave ? (n) => (n % 2 ? weave : -weave) : undefined,
    };
    const warnings: string[] = [];
    const course = ringCourse(spec, layout, graph, query, warnings);
    if (course && warnings.length === 0 && course.rings.length >= FEWEST_RINGS) return course;
  }
  return null;
}

/** Out of some door and round some corners, never past the same one twice. */
function stroll(graph: StreetGraph, rng: Rng): { route: ChartRoute; district: DistrictId | undefined } | null {
  for (let i = 0; i < 1500; i++) {
    const edge = rng.int(0, graph.edges.length - 1);
    const e = graph.edges[edge];
    // A planted median is no place to line up.
    if (e.role === 'ring' || e.length < 45) continue;
    let last = 1;
    const turns = Array.from({ length: rng.int(3, 9) }, () => {
      // Not the same way twice running: that is a way of staying where one is.
      const options = TURNS.filter((t) => t === 0 || Math.sign(t) !== Math.sign(last));
      const t = options[rng.int(0, options.length - 1)];
      if (t !== 0) last = t;
      return t;
    });
    const walk = walkStreets(graph, rng.chance(0.5) ? e.a : e.b, edge, turns, () => true);
    if (!walk || new Set(walk.nodes).size !== walk.nodes.length) continue;
    const length = walk.edges.reduce((n, k) => n + graph.edges[k].length, 0);
    if (length < LENGTH[0] || length > LENGTH[1]) continue;
    const corners = turns.filter((t) => t !== 0).length;
    if (corners === 0) continue;
    return { route: walk.route, district: e.district };
  }
  return null;
}
