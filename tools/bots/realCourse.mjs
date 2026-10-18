/**
 * The bots' course on the real city (tools/scripts/realbots.mjs, tools/bots/diagnose.mjs,
 * tools/camera/jank.mjs): once round the Ring, the boulevard round downtown, from its first point,
 * starting on its carriageway (off the trees of its median) facing the way its points run. In bounds
 * is inside the city's outline: past it is countryside, which measures the planet, not the movement.
 */

/** `world` is a `buildWorldSync` result; `bots` and `chart` are src/sim/bots.ts and src/world/chart.ts. */
export function realCourse(world, bots, chart) {
  const ring = world.layout.streets.find((s) => s.role === 'ring');
  const points = ring.points.map(([x, z]) => [x, z]);
  const [x0, z0] = points[0];
  const [x1, z1] = points[1];
  const l = Math.hypot(x1 - x0, z1 - z0);
  const dx = (x1 - x0) / l;
  const dz = (z1 - z0) / l;
  // Right of travel in the chart (x east, z south) is (−dz, dx); the inner carriageway, as the City Circuit starts.
  const side = ring.width * 0.3;
  const course = bots.courseFromChart('ring', points);
  const spawn = bots.chartSpawn(x0 - dz * side, z0 + dx * side, 1, dx, dz);
  const outline = world.layout.outline;
  const tmp = { x: 0, y: 0, z: 0 };
  const inBounds = (p) => {
    const c = chart.localToChart(p.x, p.y, p.z, tmp);
    return contains(outline, c.x, c.z);
  };
  return { course, spawn, inBounds };
}

function contains(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
