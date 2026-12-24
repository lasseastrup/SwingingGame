import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { newPlayerSnapshot } from '../../src/contracts/game';
import type { AnchorFeature } from '../../src/contracts/world';
import { AIM_RAYS, AimAssist, type AimState } from '../../src/sim/aim';
import { tuningFor } from '../../src/sim/tuning';
import { GROUND_RADIUS, placementMatrix } from '../../src/world/chart';
import { LeafyWorld } from '../../src/world/physics/leafyWorld';
import { StaticWorldQuery, sphereGround } from '../../src/world/physics/staticWorld';
import { crownColliders, treeAnchors, trunkColliders } from '../../src/world/roads/furniture';
import { Rng } from '../../src/core/rng';
import { at, axes, openWorld, standIn } from './helpers';

/** A box building in chart metres, in the collider format the static world expects. */
function boxCollider(x0: number, x1: number, z0: number, z1: number, height: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, height, z1 - z0);
  g.translate(0, height / 2 - 2, 0);
  g.applyMatrix4(new THREE.Matrix4().fromArray(placementMatrix((x0 + x1) / 2, (z0 + z1) / 2)));
  g.setAttribute('objectId', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(7), 1));
  return g;
}

function state(p: THREE.Vector3, v: THREE.Vector3, heading: THREE.Vector3, altitude: number): AimState {
  const up = p.clone().normalize();
  return { position: p, velocity: v, up, heading, altitude, pairWith: null };
}

/** The hand's side as the aim assist defines it (DESIGN §5): left = up × forward. */
function sideOf(s: AimState, hand: 'left' | 'right'): THREE.Vector3 {
  const up = new THREE.Vector3(s.up.x, s.up.y, s.up.z);
  const v = new THREE.Vector3(s.velocity.x, s.velocity.y, s.velocity.z);
  const f = v.clone().addScaledVector(up, -v.dot(up));
  if (f.length() < 3) f.set(s.heading.x, s.heading.y, s.heading.z).addScaledVector(up, -up.dot(f));
  f.normalize();
  const left = new THREE.Vector3().crossVectors(up, f).normalize();
  return hand === 'left' ? left : left.negate();
}

describe('aim assist (DESIGN §5)', () => {
  it('never picks an anchor on the wrong side of the hero', () => {
    const world = standIn().query;
    const tuning = tuningFor('standard');
    const aim = new AimAssist(world, tuning);
    const rng = new Rng(42);
    let valid = 0;
    let worst = Infinity;
    for (let i = 0; i < 400; i++) {
      // Somewhere over the streets of downtown and midtown, moving any which way.
      const x = rng.range(0, 1400);
      const z = rng.pick([-150, 0, 150]) + rng.range(-12, 12);
      const h = rng.range(2, 70);
      const p = at(x, h, z);
      const { east, south, up } = axes(x, z);
      const ang = rng.range(0, Math.PI * 2);
      const speed = rng.range(0, 45);
      const dir = east.clone().multiplyScalar(Math.cos(ang)).addScaledVector(south, Math.sin(ang));
      const v = dir.clone().multiplyScalar(speed).addScaledVector(up, rng.range(-15, 10));
      const s = state(p, v, dir, h);
      for (const hand of ['left', 'right'] as const) {
        const target = newPlayerSnapshot().targetLeft;
        aim.update(hand, s, target);
        if (!target.valid) continue;
        valid++;
        const origin = p.clone().addScaledVector(up, 0.5);
        const d = new THREE.Vector3(target.point.x, target.point.y, target.point.z).sub(origin).normalize();
        worst = Math.min(worst, d.dot(sideOf(s, hand)));
        // At least 2 m above the hero, never the ground.
        expect(new THREE.Vector3(target.point.x, target.point.y, target.point.z).sub(p).dot(up)).toBeGreaterThanOrEqual(tuning.aimMinHeight - 1e-6);
      }
    }
    expect(valid).toBeGreaterThan(300);
    expect(worst).toBeGreaterThanOrEqual(tuning.aimWrongSide - 1e-9);
  }, 60_000);

  it('with a single wall on the left, the left hand finds it and the right hand finds nothing', () => {
    // A long building north of the hero (chart z < 0 is north: the left when heading east).
    const world = openWorld([boxCollider(-60, 160, -40, -12, 60)]);
    const aim = new AimAssist(world, tuningFor('standard'));
    const p = at(20, 15, 0);
    const { east } = axes(20, 0);
    const s = state(p, east.clone().multiplyScalar(20), east, 15);
    const left = newPlayerSnapshot().targetLeft;
    const right = newPlayerSnapshot().targetRight;
    aim.update('left', s, left);
    aim.update('right', s, right);
    expect(left.valid).toBe(true);
    expect(left.objectId).toBe(7);
    expect(right.valid).toBe(false);
  });

  it('finds nothing from above every building (dive first)', () => {
    const world = standIn().query;
    const aim = new AimAssist(world, tuningFor('standard'));
    const p = at(300, 200, 0);
    const { east } = axes(300, 0);
    const target = newPlayerSnapshot().targetLeft;
    for (const hand of ['left', 'right'] as const) {
      aim.update(hand, state(p, east.clone().multiplyScalar(20), east, 200), target);
      expect(target.valid).toBe(false);
    }
  });

  it('keeps the same anchor when nothing changes (hysteresis), within its ray budget', () => {
    const world = standIn().query;
    const aim = new AimAssist(world, tuningFor('standard'));
    const p = at(270, 25, 0);
    const { east } = axes(270, 0);
    const s = state(p, east.clone().multiplyScalar(25), east, 25);
    const target = newPlayerSnapshot().targetRight;
    aim.update('right', s, target);
    expect(target.valid).toBe(true);
    const first = { ...target.point };
    for (let i = 0; i < 5; i++) aim.update('right', s, target);
    expect(target.point).toEqual(first);
    // Fan rays, the feature query and a few careful checks: well inside 0.5 ms (§15.6).
    expect(aim.lastRayCount).toBeLessThanOrEqual(AIM_RAYS + 1 + 2 * 4);
  });
});

describe('aim assist: anchor features', () => {
  // M5 review: the world fills the feature query in grid order (planet-local x, y, z cells) and stops
  // when the buffer is full, so a cap below the features in reach dropped whole cells, good corners
  // among them. The real city has up to about 200 features within the query's reach.
  it('sees a corner past 200 nearer features that the grid hands over first', () => {
    const p = at(0, 30, 0);
    const { east, south, up } = axes(0, 0);
    // A roof corner ahead and up on the left: what the left hand should pick.
    const corner = p.clone().addScaledVector(east, 22).addScaledVector(south, -15).addScaledVector(up, 26);
    const anchors: AnchorFeature[] = [{ position: corner, normal: south.clone(), kind: 'roofCorner', objectId: 1 }];
    // 200 features low down round the hero (below it, so no use to it), in grid cells that come first.
    const rng = new Rng(3);
    for (let i = 0; i < 200; i++) {
      const q = at(rng.range(-50, 50), rng.range(2, 8), rng.range(-40, 40));
      anchors.push({ position: q, normal: up.clone(), kind: 'ledge', objectId: 2 + i });
    }
    const world = new StaticWorldQuery({ colliders: [], anchors, ground: sphereGround(GROUND_RADIUS), groundSphereRadius: GROUND_RADIUS });
    const aim = new AimAssist(world, tuningFor('standard'));
    const target = newPlayerSnapshot().targetLeft;
    aim.update('left', state(p, east.clone().multiplyScalar(25), east.clone(), 30), target);
    expect(target.valid).toBe(true);
    expect(target.objectId).toBe(1);
  });
});

describe('aim assist: trees', () => {
  // M5: a tree's anchor sits inside its crown, so the line-of-sight check stopped at the crown and no
  // tree was ever chosen as a feature (DESIGN §5: trees in parks are anchors too). Crowns stop nobody any
  // more, but a world that has them (`LeafyWorld`) must give the same answer.
  it.each(['the trunks alone', 'crowns and all'])('offers a tree ahead on its side, though the anchor sits inside the crown: %s', (which) => {
    const tree = { x: 8, z: -6, scale: 1.1, rotation: 0.3, tint: 0.5 };
    const anchors = treeAnchors([tree]);
    const solid = new StaticWorldQuery({
      colliders: [trunkColliders([tree])],
      anchors,
      ground: sphereGround(GROUND_RADIUS),
      groundSphereRadius: GROUND_RADIUS,
    });
    const aim = new AimAssist(which === 'crowns and all' ? new LeafyWorld(solid, crownColliders([tree])) : solid, tuningFor('standard'));
    const { east } = axes(0, 0);
    const target = newPlayerSnapshot().targetLeft;
    // Running east at street level, the tree ahead on the left.
    aim.update('left', state(at(0, 1, 0), east.clone().multiplyScalar(9), east.clone(), 1), target);
    expect(target.valid).toBe(true);
    expect(target.kind).toBe('tree');
    expect(target.objectId).toBe(anchors[0].objectId);
  });
});

describe('aim assist: lines a fast swing can use', () => {
  const single = (anchor: THREE.Vector3, normal: THREE.Vector3) =>
    new StaticWorldQuery({ colliders: [], anchors: [{ position: anchor, normal, kind: 'roofCorner', objectId: 1 }], ground: sphereGround(GROUND_RADIUS), groundSphereRadius: GROUND_RADIUS });

  it('never offers an anchor behind the hero, however steep the ideal line is low down', () => {
    // Low over the street, the ideal line rises at 65° and its cone took in high corners well
    // behind the hero; a line to one swung the hero back the way they came.
    const p = at(0, 4, 0);
    const { east, south, up } = axes(0, 0);
    const behind = p.clone().addScaledVector(east, -8).addScaledVector(south, -15).addScaledVector(up, 40);
    const aim = new AimAssist(single(behind, south.clone()), tuningFor('standard'));
    const target = newPlayerSnapshot().targetLeft;
    aim.update('left', state(p, east.clone().multiplyScalar(22), east.clone(), 4), target);
    expect(target.valid).toBe(false);
    // The same corner as far ahead is fine.
    const ahead = p.clone().addScaledVector(east, 20).addScaledVector(south, -15).addScaledVector(up, 40);
    const aim2 = new AimAssist(single(ahead, south.clone()), tuningFor('standard'));
    aim2.update('left', state(p, east.clone().multiplyScalar(22), east.clone(), 4), target);
    expect(target.valid).toBe(true);
  });

  it('does not offer an anchor a fast hero reaches in a fraction of a second', () => {
    // 10 m away: a line that short at 29 m/s whips the hero up and over in half a second.
    const p = at(0, 20, 0);
    const { east, south, up } = axes(0, 0);
    const near = p.clone().addScaledVector(east, 4).addScaledVector(south, -6).addScaledVector(up, 7);
    const tuning = tuningFor('standard');
    const aim = new AimAssist(single(near, south.clone()), tuning);
    const target = newPlayerSnapshot().targetLeft;
    aim.update('left', state(p, east.clone().multiplyScalar(29), east.clone(), 20), target);
    expect(target.valid).toBe(false);
    aim.update('left', state(p, east.clone().multiplyScalar(8), east.clone(), 20), target);
    expect(target.valid).toBe(true);
    expect(near.distanceTo(p)).toBeLessThan(29 * tuning.aimMinTime);
  });
});
