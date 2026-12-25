import { describe, expect, it } from 'vitest';
import { Box3, type Mesh, type Object3D, type SkinnedMesh, Vector3 } from 'three';
import { type CosmeticSlot, DEFAULT_LOADOUT, type Loadout } from '../../src/contracts/cosmetics';
import { copyPlayerSnapshot, newPlayerSnapshot } from '../../src/contracts/game';
import type { CarryId, FaceMood, HeroActing } from '../../src/contracts/story';
import { newHeroActing } from '../../src/character/acting';
import { createCarried } from '../../src/character/carried';
import { CarView } from '../../src/character/carView';
import { MOODS } from '../../src/character/face';
import { GESTURE_SECONDS, HERO_GESTURES } from '../../src/character/gestures';
import { CATALOGUE } from '../../src/meta/catalogue';

const DT = 1 / 60;

/** A car standing at the north pole, and somebody to tell it what to do. */
function stand(car = new CarView()) {
  const a = newPlayerSnapshot();
  const b = newPlayerSnapshot();
  b.mode = 'running';
  b.supported = true;
  b.surface = 'ground';
  b.position = { x: 0, y: 700 + car.standHeight, z: 0 };
  b.up = { x: 0, y: 1, z: 0 };
  b.contactNormal = { x: 0, y: 1, z: 0 };
  b.heading = { x: 0, y: 0, z: 1 };
  b.altitude = car.standHeight;
  copyPlayerSnapshot(b, a);
  const acting = newHeroActing();
  const step = (each?: (x: HeroActing) => void, seconds = DT) => {
    for (let i = 0; i < Math.max(1, Math.round(seconds / DT)); i++) {
      b.time += DT;
      each?.(acting);
      car.act(acting);
      car.update(a, b, 1, DT);
    }
  };
  step(undefined, 0.6);
  return { car, acting, step, snap: b };
}

const bones = (car: CarView): boolean => {
  const m = car.rig.matrices;
  for (let i = 0; i < m.length; i++) if (!Number.isFinite(m[i])) return false;
  return true;
};

const triangles = (o: Object3D): { calls: number; tris: number } => {
  let calls = 0;
  let tris = 0;
  o.traverseVisible((x) => {
    const mesh = x as Mesh;
    // (What is on no layer of a camera's is there for its shadow only.)
    if (!mesh.isMesh || !(mesh.layers.mask & 1)) return;
    const n = (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position')?.count ?? 0) / 3;
    if (n === 0) return;
    // (A mesh with several materials is drawn once for each that has some of its triangles.)
    calls += Array.isArray(mesh.material) ? mesh.geometry.groups.length : 1;
    tris += n;
  });
  return { calls, tris };
};

describe('gestures', () => {
  const L = new Vector3();
  const R = new Vector3();
  const lastL = new Vector3();
  const lastR = new Vector3();

  for (const gone of ['none', 'left', 'both'] as const) {
    it(`every one moves the hands without a jump, and lets go of them again (${gone === 'none' ? 'both arms on' : gone === 'both' ? 'both arms gone' : 'the left arm gone'})`, () => {
      for (const id of HERO_GESTURES) {
        if (id === 'pullOff' && gone !== 'none') continue;
        const { car, acting, step, snap } = stand();
        // Rolling along, or it would start to polish its bonnet while it waits.
        snap.velocity = { x: 0, y: 0, z: 3 };
        snap.throttle = 0.3;
        acting.leftGone = gone !== 'none';
        acting.rightGone = gone === 'both';
        step(undefined, 1);
        car.palm('left', lastL);
        car.palm('right', lastR);
        const home = [lastL.clone(), lastR.clone()];
        const length = GESTURE_SECONDS[id];
        let fastest = 0;
        let busiest = 0;
        for (let t = 0; t < length + 1.4; t += DT) {
          step((x) => {
            x.gesture = t < length ? id : null;
            x.gestureTime = Math.min(t, length);
            x.gestureLength = length;
          });
          car.palm('left', L);
          car.palm('right', R);
          // (A dance goes round and round.)
          fastest = Math.max(fastest, L.distanceTo(lastL) / DT, R.distanceTo(lastR) / DT);
          busiest = Math.max(busiest, L.distanceTo(home[0]), R.distanceTo(home[1]));
          lastL.copy(L);
          lastR.copy(R);
          if (!bones(car)) expect.fail(`${id}: NaN in the bones at ${t.toFixed(2)} s`);
        }
        // Half a metre a frame is a brisk hand. Two of them are meant to be thrown.
        expect(fastest, `${id}: fastest`).toBeLessThan(id === 'sneeze' ? 65 : id === 'pop' ? 50 : 36);
        if (gone === 'none') expect(busiest, `${id}: goes anywhere at all`).toBeGreaterThan(0.15);
        if (id === 'pullOff') continue;
        expect(L.distanceTo(home[0]), `${id}: left hand home`).toBeLessThan(0.5);
        expect(R.distanceTo(home[1]), `${id}: right hand home`).toBeLessThan(0.5);
      }
    }, 60000);
  }

  it('with no arms at all, a shrug still moves the body and the face', () => {
    for (const id of ['shrug', 'inspect', 'offer'] as const) {
      const { car, acting, step } = stand();
      acting.leftGone = acting.rightGone = true;
      step(undefined, 1);
      const before = car.pose.bodyQ.clone();
      let turned = 0;
      let brows = 0;
      for (let t = 0; t < GESTURE_SECONDS[id]; t += DT) {
        step((x) => {
          x.gesture = id;
          x.gestureTime = t;
          x.gestureLength = GESTURE_SECONDS[id];
        });
        turned = Math.max(turned, car.pose.bodyQ.angleTo(before));
        for (const v of car.face.now) brows = Math.max(brows, Math.abs(v));
      }
      expect(turned, `${id}: leans`).toBeGreaterThan(0.03);
      expect(brows, `${id}: a face`).toBeGreaterThan(0.3);
    }
  });

  it('every mood is a face of its own', () => {
    const seen = new Map<string, string>();
    for (const mood of Object.keys(MOODS) as FaceMood[]) {
      const { car, step } = stand();
      step((x) => void (x.mood = mood), 1);
      const u = car.uniforms;
      const face = [u.uLidL, u.uLidR, u.uMouth, u.uEyeArt].flatMap((v) => v.value.toArray().map((n) => n.toFixed(1))).join();
      expect(seen.get(face), `${mood} looks like`).toBeUndefined();
      seen.set(face, mood);
    }
  });
});

describe('hands on targets', () => {
  const at = new Vector3();

  it('at weight 1 the palm is where it was told to be, near and far, still and moving', () => {
    const { car, step } = stand();
    for (const hand of ['left', 'right'] as const) {
      const s = hand === 'left' ? 1 : -1;
      for (const [x, y, z] of [[1.9, 1.5, 0.6], [2.2, 1.05, 0], [1.4, 2.4, 1.4], [3.5, 1.2, -2], [0.6, 0.45, 2.3], [5.5, 3, 1]]) {
        const target = new Vector3(s * x, 700 + y, z);
        for (let k = 0; k < 14; k++) {
          target.z -= 0.09; // the car drives on while the glove stays with a hand
          step((a) => {
            const h = a[hand];
            h.weight = Math.min(1, (k + 1) / 3);
            h.target = { x: target.x, y: target.y, z: target.z };
            h.palm = { x: s, y: 0, z: 0 };
            h.shape = 'flat';
          });
          car.palm(hand, at);
          if (k >= 2) expect(at.distanceTo(target), `${hand} (${x}, ${y}, ${z}) after ${k}`).toBeLessThan(0.02);
        }
        step((a) => void (a[hand].weight = 0), 0.7);
      }
    }
  });

  it('goes there and comes back without a jump as the weight does', () => {
    const { car, step } = stand();
    const last = new Vector3();
    car.palm('right', last);
    let fastest = 0;
    for (let t = 0; t < 1; t += DT) {
      step((a) => {
        a.right.weight = t < 0.05 ? t / 0.05 : t < 0.2 ? 1 : Math.max(0, 1 - (t - 0.2) / 0.25);
        a.right.target = { x: -2, y: 701.4, z: 0.6 };
        a.right.palm = { x: 0, y: 0, z: 1 };
        a.right.shape = 'open';
      });
      car.palm('right', at);
      fastest = Math.max(fastest, at.distanceTo(last) / DT);
      last.copy(at);
    }
    // Two metres in three frames: as fast as it was asked to be, and no faster.
    expect(fastest).toBeLessThan(75);
    expect(bones(car)).toBe(true);
  });
});

describe('arms that were gone', () => {
  it('come out with a boing: past where they stop, within half a second', () => {
    const { car, acting, step } = stand();
    acting.leftGone = true;
    step(undefined, 0.8);
    expect(car.arms.arms.left.length).toBe(0);
    acting.leftGone = false;
    let longest = 0;
    let when = 0;
    for (let t = 0; t < 1.6; t += DT) {
      step();
      const l = car.arms.arms.left.out.x;
      if (l > longest) {
        longest = l;
        when = t;
      }
    }
    expect(longest).toBeGreaterThan(1.1);
    expect(when).toBeLessThan(0.5);
    expect(car.arms.arms.left.out.x).toBeCloseTo(1, 1);
  });

  it('are what the car looks at when they come out, and nothing else begins for a while', () => {
    const { car, acting, step } = stand();
    // (Long enough without any for it to have thought of something to do with them.)
    acting.arms = 0;
    step(undefined, 6);
    acting.arms = 1;
    acting.rightGone = true;
    step(undefined, 0.5);
    const palm = new Vector3();
    const toHand = (): number => {
      car.palm('left', palm);
      palm.sub(car.pose.carPos).applyQuaternion(car.pose.carQ.clone().invert()).sub(new Vector3(0, 0.62, 1.05));
      return car.actor.look.angleTo(palm);
    };
    expect(car.actor.hold).toBe(1);
    expect(toHand()).toBeLessThan(0.1);
    step(undefined, 0.6);
    expect(toHand()).toBeLessThan(0.1);
    // Told to wave, it looks where it waves.
    acting.gesture = 'wave';
    step(undefined, 0.1);
    expect(car.actor.hold).toBe(0);
  });

  it('are nowhere to be seen in a car that has none yet', () => {
    const { car, acting, step } = stand();
    acting.arms = 0;
    step(undefined, 1);
    expect(car.arms.arms.left.length).toBe(0);
    expect(car.arms.arms.right.length).toBe(0);
    // Windows shut.
    expect(car.uniforms.uCabin.value.x).toBeLessThan(0.02);
    expect(car.uniforms.uCabin.value.y).toBeLessThan(0.02);
  });
});

describe('the wardrobe', () => {
  it('fits: everything in the shop, at the same handful of draw calls and with one material', () => {
    const { car, step } = stand();
    const material = car.material;
    const most = { calls: 0, tris: 0, what: '' };
    for (const item of CATALOGUE) {
      const l = { ...DEFAULT_LOADOUT, [item.slot]: item.id } as Loadout;
      car.applyLoadout(l);
      step(undefined, 0.1);
      expect(car.loadout[item.slot as CosmeticSlot], item.id).toBe(item.id);
      if (!bones(car)) expect.fail(`${item.slot} ${item.id}: NaN in the bones`);
      const { calls, tris } = triangles(car.root);
      if (tris > most.tris) Object.assign(most, { tris, what: `${item.slot} ${item.id}` });
      most.calls = Math.max(most.calls, calls);
      for (const mesh of Object.values(car.meshes)) expect((mesh as SkinnedMesh).material, item.id).toBe(material);
    }
    console.log(`the most triangles with one thing on: ${Math.round(most.tris)} (${most.what}), ${most.calls} draw calls at most`);
    expect(most.calls).toBeLessThanOrEqual(10);
    expect(most.tris).toBeLessThan(44000);
    // Everything large at once.
    car.applyLoadout({ ...DEFAULT_LOADOUT, hat: 'cow', eyes: 'specs', wheels: 'monster', gloves: 'wool' } as unknown as Loadout);
    step(undefined, 0.2);
    expect(triangles(car.root).calls).toBeLessThanOrEqual(10);
  }, 60000);

  it('changing back and forth makes nothing new', () => {
    const { car, step } = stand();
    const l: Loadout = { ...DEFAULT_LOADOUT, hat: 'crown', wheels: 'donut', gloves: 'gold', paint: 'cherry' } as Loadout;
    const worn = () => Object.values(car.meshes).map((m) => (m as SkinnedMesh).geometry.uuid);
    car.applyLoadout(l);
    step(undefined, 0.1);
    const first = worn();
    car.applyLoadout({ ...DEFAULT_LOADOUT });
    step(undefined, 0.1);
    car.applyLoadout(l);
    step(undefined, 0.1);
    expect(worn()).toEqual(first);
  });
});

describe('things carried', () => {
  const ALL: CarryId[] = ['pizza', 'cat', 'hat', 'clamp', 'person', 'icecream', 'balloon', 'flag', 'box', 'sign', 'knitting', 'arm', 'flowers'];

  it('sit in the hand or on the roof, still attached a second later', () => {
    const { car, step } = stand();
    for (const item of ALL) {
      for (const roof of [false, true]) {
        step((a) => {
          a.carry.item = item;
          a.carry.roof = roof;
          a.carry.hand = 'right';
          a.carry.count = item === 'pizza' ? 7 : 1;
          a.carry.leanX = 0.3;
        }, 1);
        if (!bones(car)) expect.fail(`${item}: NaN in the bones`);
      }
      step((a) => void (a.carry.item = null), 0.2);
    }
  });

  it('exist by themselves too, for when they have been thrown: sensible sizes, shared parts', () => {
    for (const item of ALL) {
      const a = createCarried(item, item === 'pizza' ? 3 : 1);
      const b = createCarried(item, item === 'pizza' ? 3 : 1);
      const size = new Box3().setFromObject(a).getSize(new Vector3());
      const longest = Math.max(size.x, size.y, size.z);
      expect(longest, item).toBeGreaterThan(0.15);
      expect(longest, item).toBeLessThan(3);
      const parts = (o: Object3D) => {
        const p: Mesh[] = [];
        o.traverse((x) => void ((x as Mesh).isMesh && p.push(x as Mesh)));
        return p;
      };
      const [pa, pb] = [parts(a), parts(b)];
      expect(pa.length, item).toBeGreaterThan(0);
      expect(pa.length, item).toBeLessThanOrEqual(3);
      pa.forEach((m, i) => expect(m.geometry, `${item}: two of them`).toBe(pb[i].geometry));
    }
  });
});
