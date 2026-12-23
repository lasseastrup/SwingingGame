/** Looking for places (not in the film). */
import { above, beside, copy, frames, light, upAt, v3, type Stage } from '../kit';
import { skyward } from '../../../src/story/missions/kit';
import { loose } from '../../../src/story/missions/moon';
import { sub } from '../kit';
import { forever, type FilmShot } from './shot';

const N = [-20, -35] as const;

function roofLook(x: number, z: number, o: { size?: number; high?: number; tilt?: number; fov?: number; hour?: number; exposure?: number } = {}): FilmShot {
  return {
    lead: 20,
    frames: 1,
    *play(k: Stage) {
      const r = k.places.roof([x, z], { min: 10, max: 80 })!;
      const e = k.places.edge(r, N[0], N[1], 1.6);
      const n = k.places.spot(N[0], N[1]);
      const way = sub(v3(), n.point, e.point);
      k.own(k.hero.hold());
      k.hero.place(e);
      light(k, e, o.hour ?? 20.6, { moonToward: skyward(e.point, way, o.high ?? 20), moonStays: true, moonSize: o.size ?? 6, moonFace: 1, exposure: o.exposure ?? 1.1 });
      const eye = beside(e.point, way, -6.5, 1.9, 1.4, v3());
      const aim = skyward(e.point, way, o.tilt ?? 13);
      k.camera.cut((_t, out) => {
        copy(out.position, eye);
        copy(out.up, upAt(eye));
        beside(eye, aim, 50, 0, 0, out.target);
        const t = above(eye, 0);
        out.target.x = t.x + aim.x * 50;
        out.target.y = t.y + aim.y * 50;
        out.target.z = t.z + aim.z * 50;
        out.fov = o.fov ?? 52;
      });
      yield* frames(1);
      yield* forever();
    },
  };
}
export const SCOUT: Record<string, FilmShot> = {
  's-roof': {
    lead: 20,
    frames: 1,
    *play(k: Stage) {
      const e = k.places.edge(k.places.roof([344, -156], { min: 20, max: 40, within: 30 })!, -20, -35, 1.6);
      const way = sub(v3(), k.places.spot(-20, -35).point, e.point);
      light(k, e, 12, {});
      k.own(k.hero.hold());
      k.hero.place(e);
      for (const [f, r] of [[-5, 0], [-10, 0], [-5, 5], [-5, 10], [-5, -5], [-10, 5]] as const) k.host.props.spawn('cone', beside(e.point, way, f, 0.1, r, v3()), v3());
      k.camera.cut((_t, out) => {
        beside(e.point, way, -8, 24, 0, out.position);
        beside(e.point, way, 1, 0, 0, out.up);
        out.up.x -= e.point.x; out.up.y -= e.point.y; out.up.z -= e.point.z;
        beside(e.point, way, -8, 0, 0, out.target);
        out.fov = 50;
      });
      yield* forever();
    },
  },
  's-bus': {
    lead: 20,
    frames: 1,
    *play(k: Stage) {
      light(k, k.places.spot(-20, -35), 12, {});
      const steps = loose(k);
      const b = steps[steps.length - 1].body;
      k.own(k.hero.hold());
      k.camera.cut((_t, out) => {
        beside(b.position, b.forward, -9, 7, 13, out.position);
        copy(out.up, upAt(b.position));
        copy(out.target, b.position);
        out.fov = 60;
      });
      (window as unknown as { __note: unknown }).__note = [b.half, b.kind];
      yield* forever();
    },
  },
  's-list': {
    lead: 1,
    frames: 1,
    *play(k: Stage) {
      const n = k.places.spot(N[0], N[1]);
      const list: [number, number, number, number, number][] = [];
      for (const r of k.places.roofs) {
        if (r.height < 14 || r.height > 70) continue;
        const d = Math.hypot(r.x - N[0], r.z - N[1]);
        if (d < 150 || d > 420) continue;
        const e = k.places.edge(r, N[0], N[1], 1.6);
        const way = sub(v3(), n.point, e.point);
        let low = 0;
        for (const a of [2, 4, 6, 8, 10, 13, 16]) {
          if (k.places.sees(e.point, skyward(e.point, way, a), 2)) {
            low = a;
            break;
          }
          low = 99;
        }
        if (low < 14) list.push([Math.round(r.x), Math.round(r.z), Math.round(r.height), Math.round(d), low]);
      }
      list.sort((a, b) => a[4] - b[4] || b[2] - a[2]);
      (window as unknown as { __note: unknown }).__note = list.slice(0, 60);
      yield* forever();
    },
  },
};
const LIST = [[245, -318], [214, -328], [267, 141], [294, -298], [134, -313], [271, -271], [-264, 203], [-288, 271], [344, -156], [358, -130]] as const;
for (const [i, [x, z]] of LIST.entries()) SCOUT[`r${i}`] = roofLook(x, z);
