/**
 * The game's planet as the simulation sees it: scale, ground, props, anchors and colliders
 * (src/world/planet). Generation runs inline, as it does in bots and tools.
 */
import { describe, expect, it } from 'vitest';
import { newGroundSample, type Vec3 } from '../../src/contracts/world';
import { GROUND_RADIUS, chartToLocal } from '../../src/world/chart';
import { StaticWorldQuery } from '../../src/world/physics/staticWorld';
import { PROP_MARGIN, TERRAIN_BELOW_CITY, gameCityOutline, gamePlanetParams, planetScale } from '../../src/world/planet/config';
import { beyondOutlineAt, outlineRadiusToward } from '../../src/world/site';
import { generatePlanetSync, planetRequest } from '../../src/world/planet/generate';
import { PlanetWorld } from '../../src/world/planet/PlanetWorld';
import { locatorFor, sampleAt } from '../../src/vendor/tinyplanet/planet/props';

const SEED = 5150;
const p = gamePlanetParams(SEED);
const res = generatePlanetSync(planetRequest(p));
const world = new PlanetWorld();
world.install(p, res);
const mesh = res.terrain!.mesh;
const M = world.metresPerUnit;
const outline = gameCityOutline(p);
/** Chart metres beyond the city's outline of a planet-local point (negative inside). */
const beyond = (x: number, y: number, z: number) => {
  const r = Math.hypot(x, y, z);
  return beyondOutlineAt(outline, x / r, y / r, z / r);
};
/** A deterministic sequence in [0, 1). */
let state = 12345;
const rand = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);

function dirAt(lat: number, lon: number): Vec3 {
  return { x: Math.cos(lat) * Math.cos(lon), y: Math.sin(lat), z: -Math.cos(lat) * Math.sin(lon) };
}

describe('planet scale', () => {
  it('maps the city ground to GROUND_RADIUS and the flattened terrain 5 cm below it', () => {
    const s = planetScale(p);
    expect(s.cityRadius * s.metresPerUnit).toBeCloseTo(GROUND_RADIUS, 9);
    expect(s.terrainCityRadius * s.metresPerUnit).toBeCloseTo(GROUND_RADIUS - TERRAIN_BELOW_CITY, 9);
    expect(M).toBeGreaterThan(680);
    expect(M).toBeLessThan(700);
    // Every mesh vertex inside the city sits at 699.95 m (float32 positions: within a tenth of a
    // millimetre).
    const P = mesh.positions;
    let n = 0;
    for (let v = 0; v < P.length / 3; v++) {
      if (beyond(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]) > 0) continue;
      const r = Math.hypot(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
      expect(Math.abs(r * M - (GROUND_RADIUS - TERRAIN_BELOW_CITY))).toBeLessThan(1e-4);
      n++;
    }
    // The city covers about a seventh of the planet; the mesh has 144k vertices.
    expect(n).toBeGreaterThan(15000);
  });

  it('puts the sea below the city', () => {
    expect(world.scale.seaRadiusMetres).toBeLessThan(GROUND_RADIUS - 2);
    expect(world.scale.seaRadiusMetres).toBeGreaterThan(GROUND_RADIUS - 10);
  });
});

describe('ground()', () => {
  const out = newGroundSample();

  it('is the city sphere inside the outline, at any altitude', () => {
    const c = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 500; i++) {
      const a = rand() * Math.PI * 2;
      const rho = Math.sqrt(rand()) * (outlineRadiusToward(outline, Math.cos(a), Math.sin(a)) - 0.5);
      chartToLocal(rho * Math.cos(a), 0, rho * Math.sin(a), c);
      const d = { x: c.x / GROUND_RADIUS, y: c.y / GROUND_RADIUS, z: c.z / GROUND_RADIUS };
      const r = GROUND_RADIUS + (rand() * 300 - 20);
      world.ground({ x: d.x * r, y: d.y * r, z: d.z * r }, out);
      expect(out.radius).toBe(GROUND_RADIUS);
      expect(out.surface).toBe('ground');
      expect(out.water).toBe(false);
      expect(out.normal.x * d.x + out.normal.y * d.y + out.normal.z * d.z).toBeCloseTo(1, 9);
    }
  });

  it('is the drawn terrain mesh outside the outline, or the sea where that is under water', () => {
    const loc = locatorFor(mesh);
    let land = 0;
    let sea = 0;
    for (let i = 0; i < 2000; i++) {
      const lat = Math.asin(rand() * 2 - 1);
      const d = dirAt(lat, rand() * Math.PI * 2);
      if (beyondOutlineAt(outline, d.x, d.y, d.z) <= 0.01) continue;
      world.ground({ x: d.x * 800, y: d.y * 800, z: d.z * 800 }, out);
      const s = sampleAt(mesh, loc, d.x, d.y, d.z)!;
      const terrain = Math.hypot(s.x, s.y, s.z) * M;
      if (terrain < world.scale.seaRadiusMetres) {
        sea++;
        expect(out.water).toBe(true);
        expect(out.surface).toBe('water');
        expect(out.radius).toBeCloseTo(world.scale.seaRadiusMetres, 9);
      } else {
        land++;
        expect(out.water).toBe(false);
        expect(out.surface).toBe('terrain');
        expect(Math.abs(out.radius - terrain)).toBeLessThan(1e-6);
        // The normal points out of the ground, roughly up.
        expect(out.normal.x * d.x + out.normal.y * d.y + out.normal.z * d.z).toBeGreaterThan(0.5);
      }
    }
    expect(land).toBeGreaterThan(200);
    expect(sea).toBeGreaterThan(200);
  });

  it('allocates nothing per call', () => {
    const q = { x: 300, y: 600, z: 100 };
    world.ground(q, out);
    const before = out.normal;
    world.ground(q, out);
    expect(out.normal).toBe(before);
  });
});

describe('countryside', () => {
  it('has props and tree anchors only beyond the city', () => {
    let props = 0;
    for (const set of res.props!.sets) {
      for (let i = 0; i < set.count; i++) {
        const x = set.positions[i * 3], y = set.positions[i * 3 + 1], z = set.positions[i * 3 + 2];
        expect(beyond(x, y, z)).toBeGreaterThanOrEqual(PROP_MARGIN - 1e-3);
        props++;
      }
    }
    expect(props).toBeGreaterThan(1000);
    expect(world.anchors.length).toBeGreaterThan(300);
    const sample = newGroundSample();
    for (const a of world.anchors) {
      const r = Math.hypot(a.position.x, a.position.y, a.position.z);
      // The trunk keeps the margin; the crown leans a little with the ground it stands on (on the
      // ramp up to the city, toward it), up to about a metre and a half for the tallest trees.
      expect(beyond(a.position.x, a.position.y, a.position.z)).toBeGreaterThanOrEqual(PROP_MARGIN - 2);
      expect(a.kind).toBe('tree');
      // Crowns stand 4–14 m over the ground under them.
      world.ground(a.position, sample);
      expect(r - sample.radius).toBeGreaterThan(3);
      expect(r - sample.radius).toBeLessThan(15);
    }
  });

  it('gives a terrain collider outside the city that rays can hit', () => {
    const g = world.colliders[0];
    const P = g.getAttribute('position');
    const I = g.index!;
    for (let t = 0; t < I.count; t += 3 * 97) {
      let outside = false;
      for (let k = 0; k < 3; k++) {
        const v = I.getX(t + k);
        const r = Math.hypot(P.getX(v), P.getY(v), P.getZ(v));
        expect(r).toBeGreaterThan(680);
        expect(r).toBeLessThan(800);
        if (beyond(P.getX(v), P.getY(v), P.getZ(v)) > -0.02) outside = true;
      }
      expect(outside).toBe(true);
    }
    // A ray straight down onto dry countryside hits the collider at the ground's radius.
    const query = new StaticWorldQuery({ colliders: world.colliders, anchors: world.anchors, ground: world.ground, groundSphereRadius: 0 });
    const hit = { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, distance: 0, surface: 'ground' as const, objectId: 0 };
    const sample = newGroundSample();
    let tested = 0;
    for (let i = 0; i < 400 && tested < 40; i++) {
      const d = dirAt(0.75 + (i % 40) * 0.015, i * 0.37);
      if (beyondOutlineAt(outline, d.x, d.y, d.z) < 100) continue;
      world.ground({ x: d.x * 900, y: d.y * 900, z: d.z * 900 }, sample);
      if (sample.water) continue;
      tested++;
      const origin = { x: d.x * 900, y: d.y * 900, z: d.z * 900 };
      expect(query.raycast(origin, { x: -d.x, y: -d.y, z: -d.z }, 400, hit)).toBe(true);
      expect(Math.abs(900 - hit.distance - sample.radius)).toBeLessThan(0.01);
      expect(hit.surface).toBe('terrain');
    }
    expect(tested).toBe(40);
  });
});

describe('time of day', () => {
  it('puts the start district at the asked time, and daylight follows the sun', () => {
    const lon = 300 / GROUND_RADIUS;
    const at = { x: Math.cos(lon) * GROUND_RADIUS, y: 0, z: -Math.sin(lon) * GROUND_RADIUS };
    world.setTimeOfDay('day', lon);
    expect(world.daylightAt(at)).toBe(1);
    world.setTimeOfDay('golden', lon);
    const golden = world.daylightAt(at);
    expect(golden).toBeGreaterThan(0.1);
    expect(golden).toBeLessThan(0.5);
    world.setTimeOfDay('night', lon);
    expect(world.daylightAt(at)).toBe(-1);
    world.setTimeOfDay('morning', lon);
    // In the morning the sun is in the east: east is towards −sin(lon), −cos(lon) on the equator.
    const s = world.sunDirection;
    expect(-Math.sin(lon) * s.x - Math.cos(lon) * s.z).toBeGreaterThan(0.5);
    // Day and night are places: the far side of the planet is in the opposite state.
    world.setTimeOfDay('day', lon);
    expect(world.daylightAt({ x: -at.x, y: 0, z: -at.z })).toBe(-1);
  });
});
