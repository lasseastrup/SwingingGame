/**
 * Bot playtests on the stand-in world (DESIGN §6, PLAN §4 D). Slow: twelve two-minute runs.
 *
 * The masher (random sides, holds of 0.3–1.5 s, random gaps) must average at least 15 m/s and
 * spend less than 30% of its time on the ground on every assist profile: that is the accessibility
 * half of the design. The skilled bot must follow the course and beat the masher clearly on
 * Standard and Pro (Relaxed's generous swings carry a masher nearly as fast); DESIGN's 1.8× target
 * is recorded as a known failure (src/sim/README.md, "Bots", says where the gap is).
 */
import { describe, expect, it } from 'vitest';
import type { AssistLevel } from '../../src/contracts/game';
import { CITY_LOOP, CITY_LOOP_START, MasherBot, SkilledBot, chartSpawn, courseFromChart, runBot, standInCityBounds, type BotMetrics } from '../../src/sim/bots';
import { standIn } from './helpers';

const SECONDS = 120;
const SEEDS = [1, 2];
const results = new Map<AssistLevel, { masher: BotMetrics[]; skilled: BotMetrics }>();

function run(assist: AssistLevel) {
  let r = results.get(assist);
  if (r) return r;
  const world = standIn().query;
  const spawn = chartSpawn(CITY_LOOP_START[0], CITY_LOOP_START[1]);
  const course = courseFromChart('city loop', CITY_LOOP);
  r = {
    masher: SEEDS.map((seed) => runBot(world, new MasherBot({ seed }), { seconds: SECONDS, assist, spawn, inBounds: standInCityBounds })),
    skilled: runBot(world, new SkilledBot({ course }), { seconds: SECONDS, assist, spawn, inBounds: standInCityBounds }),
  };
  results.set(assist, r);
  return r;
}

const mean = (a: BotMetrics[], f: (m: BotMetrics) => number) => a.reduce((s, m) => s + f(m), 0) / a.length;

describe('bots (DESIGN §6)', () => {
  for (const assist of ['relaxed', 'standard', 'pro'] as const) {
    it(`${assist}: the masher averages at least 15 m/s and is on the ground less than 30% of the time`, () => {
      const { masher } = run(assist);
      expect(mean(masher, (m) => m.meanSpeed)).toBeGreaterThanOrEqual(15);
      expect(mean(masher, (m) => m.groundedFraction)).toBeLessThan(0.3);
    }, 120_000);

    it(`${assist}: the skilled bot follows the course and beats the masher`, () => {
      const { masher, skilled } = run(assist);
      expect(skilled.laps).toBeGreaterThan(0.2);
      expect(skilled.meanSpeed / mean(masher, (m) => m.meanSpeed)).toBeGreaterThanOrEqual(assist === 'relaxed' ? 0.95 : 1.25);
      expect(skilled.groundedFraction).toBeLessThan(0.15);
    }, 120_000);

    // DESIGN §6's depth target is not met yet (about 1.3–1.45× on Standard and Pro on the stand-in
    // world, 1.05–1.2× on Relaxed): `fails` keeps the gap visible and turns red the day a better bot
    // or tuning meets it.
    it.fails(`${assist}: the skilled bot is at least 1.8× as fast as the masher (not met yet)`, () => {
      const { masher, skilled } = run(assist);
      expect(skilled.meanSpeed / mean(masher, (m) => m.meanSpeed)).toBeGreaterThanOrEqual(1.8);
    }, 120_000);
  }
});
