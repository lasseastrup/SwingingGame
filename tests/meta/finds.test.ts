/**
 * Lost gloves and paper billboards (src/meta/finds.ts), on the real city of the default seed: every
 * glove stands somewhere, is found by touch or by a high five and stays found; a billboard gives way
 * to a car, once, and is pasted up again behind its back.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { newPlayerSnapshot, type GameEvent } from '../../src/contracts/game';
import { newGroundSample, newSphereContact, type Vec3 } from '../../src/contracts/world';
import { Finds, GLOVES, placeGloves, type Billboard, type LostGlove } from '../../src/meta/finds';
import type { Slappable } from '../../src/play/hands';
import { addScaled, dist, normalize, v3 } from '../../src/sim/vec';
import { NO_PIECES, type PieceKind } from '../../src/story/pieces';
import { Places } from '../../src/story/places';
import { cityOf } from '../story/theatre';

let places: Places;
let gloves: LostGlove[];

beforeAll(() => {
  const city = cityOf();
  places = new Places(city.layout, city.leafy);
  gloves = placeGloves(places, 5150);
}, 60_000);

/** `up` metres over a point. */
const over = (p: Vec3, up: number): Vec3 => {
  const n = v3();
  normalize(n, p);
  return addScaled(v3(), p, n, up);
};

function world() {
  const events: GameEvent[] = [];
  const things = new Set<Slappable>();
  const made: PieceKind[] = [];
  const said: string[] = [];
  const hidden = new Set<number>();
  const board: Billboard = { id: 0, position: v3(0, 740, 0), normal: v3(1, 0, 0), up: v3(0, 1, 0), right: v3(0, 0, -1), width: 12, height: 5.9, advert: 0, fame: 0.5 };
  return {
    events, things, made, said, hidden, board,
    world: {
      pieces: { make: (kind: PieceKind) => (made.push(kind), NO_PIECES.make(kind)) },
      things,
      boards: () => ({ billboards: [board], hide: (id: number) => void hidden.add(id), show: (id: number) => void hidden.delete(id) }),
      paper: () => 0xffffff,
      emit: (e: GameEvent) => void events.push(e),
      burst: () => undefined,
      say: (t: string) => void said.push(t),
    },
  };
}

const at = (p: Vec3) => {
  const s = newPlayerSnapshot();
  Object.assign(s.position, p);
  return s;
};

describe('lost gloves', () => {
  it('are twenty-four, apart, each with a label of its own, and on something solid', () => {
    expect(gloves).toHaveLength(GLOVES);
    expect(new Set(gloves.map((g) => g.tag)).size).toBe(GLOVES);
    let high = 0;
    const ground = newGroundSample();
    const contacts = [newSphereContact()];
    for (const g of gloves) {
      const r = Math.hypot(g.point.x, g.point.y, g.point.z);
      const h = r - places.query.groundAt(g.point, ground).radius;
      if (h > 4) high++;
      else expect(Math.abs(h)).toBeLessThan(0.6);
      // Room for a car's hand, at least: not inside a wall.
      const palm = over(g.point, 1.2);
      expect(places.query.collideSphere(palm, 0.5, contacts), `glove ${g.id}`).toBe(0);
      for (const o of gloves) if (o !== g) expect(dist(o.point, g.point)).toBeGreaterThan(20);
    }
    expect(high).toBeGreaterThan(10);
  });

  it('are the same ones on the same planet', () => {
    expect(placeGloves(places, 5150).map((g) => g.point)).toEqual(placeGloves(places, 5150).map((g) => g.point));
  });

  it('are found by a high five, or by driving into them, once and for good', () => {
    const w = world();
    const found = { gloves: [] as number[], billboards: [] as number[] };
    const f = new Finds(w.world, gloves, found);
    expect(w.things.size).toBe(GLOVES);
    f.update(1 / 60, at(over(gloves[3].point, 1)));
    expect(found.gloves).toEqual([3]);
    expect(w.said).toEqual([gloves[3].tag]);
    [...w.things][0].slapped('left', v3());
    expect(found.gloves).toEqual([3, 0]);
    expect(w.events.filter((e) => e.type === 'collect')).toHaveLength(2);
    expect(w.events.filter((e) => e.type === 'highFive')).toHaveLength(1);
    f.dispose();
    expect(w.things.size).toBe(0);
    expect(new Finds(w.world, gloves, found).left).toBe(GLOVES - 2);
  });
});

describe('billboards', () => {
  it('give way to a car that goes through them, and count once', () => {
    const w = world();
    const found = { gloves: [] as number[], billboards: [] as number[] };
    const f = new Finds(w.world, [], found);
    const fly = (from: Vec3, to: Vec3) => {
      for (let i = 0; i <= 20; i++) f.update(1 / 60, at(v3(from.x + ((to.x - from.x) * i) / 20, from.y + ((to.y - from.y) * i) / 20, from.z + ((to.z - from.z) * i) / 20)));
    };
    fly(v3(-10, 748, 0), v3(10, 748, 0)); // over it
    expect(found.billboards).toEqual([]);
    fly(v3(10, 741, 2), v3(-10, 741, 2));
    expect(found.billboards).toEqual([0]);
    expect([...w.hidden]).toEqual([0]);
    expect(w.made).toEqual(['tornBoard']);
    fly(v3(-10, 741, 2), v3(10, 741, 2)); // through the hole
    expect(w.events.filter((e) => e.type === 'collect')).toHaveLength(1);
    // Somebody pastes it up again once the car is well away.
    for (let i = 0; i < 160; i++) f.update(1, at(v3(400, 740, 0)));
    expect(w.hidden.size).toBe(0);
  });
});
