/**
 * `?scene=squares`: every set piece of the city's squares, lawns and quays (`world/dressing/squares.ts`) in rows on the
 * curved ground, to look at closely in a second or two; the game itself shows them in their places and their light.
 *
 *   &night=<0..1>    the sun and sky dimmed, lamps and bulbs lit
 *   &fame=<0..1>     from 0.87 on there is a statue on the plinth
 *   &inspect         orbit controls
 *
 * Hooks: look(kind, turn°?, height?, far?), row(n), night(n), stats().
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { StandInLights } from '../../render/litMaterial';
import { GROUND_RADIUS, chartToLocal } from '../../world/chart';
import { chartPoint, sunAt, upAt } from '../../world/buildings/sandbox';
import { windowUniforms } from '../../world/buildings/windows';
import { Dresser, type DressArrays } from '../../world/dressing/builder';
import { createDressingMaterial, dressingMesh, dressingUniforms } from '../../world/dressing/material';
import { buildSquare, squareSolids, standOn, statueAfter, statueBefore } from '../../world/dressing/squares';
import { PIECES, type YardKind, type YardSpot } from '../../world/dressing/yards';
import { paintAtlas } from '../../world/signs/paint';

const ACROSS = 6;
const PITCH = 24;

export default async function squares(ctx: SandboxContext): Promise<void> {
  const uniforms = dressingUniforms();
  uniforms.uFoldAt.value.set(500, 600, 250, 300);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  for (const _ of paintAtlas(canvas.getContext('2d', { alpha: false })!, 2048)) void _;
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.flipY = false;
  uniforms.uSigns.value = atlas;
  const material = createDressingMaterial(uniforms);

  // Each kind, and those with several looks as many times.
  const list: [YardKind, number][] = (Object.keys(PIECES) as YardKind[]).flatMap((k) => Array.from({ length: k === 'containers' ? 3 : k === 'boat' ? 2 : 1 }, (_, i): [YardKind, number] => [k, i]));
  const spots = list.map(([kind, which], i): YardSpot => ({
    kind, which, x: ((i % ACROSS) - (ACROSS - 1) / 2) * PITCH, z: Math.floor(i / ACROSS) * PITCH - 40, dx: 0, dz: 1, w: PIECES[kind].w, d: PIECES[kind].d, seed: 77 + i * 13,
  }));
  const add = (a: DressArrays | null, name: string) => a && ctx.scene.add(dressingMesh(a, material, name));
  const counts: Record<string, number> = {};
  const fame = Number(ctx.params.get('fame') ?? 0);
  for (const s of spots) {
    const o = chartToLocal(s.x, 0, s.z, { x: 0, y: 0, z: 0 });
    const near = new Dresser([o.x, o.y, o.z]), far = new Dresser([o.x, o.y, o.z]);
    buildSquare(s, near, far);
    if (s.kind === 'statue') (fame >= 0.87 ? statueAfter : statueBefore)(standOn(far, s));
    for (const [d, n] of [[near, 'near'], [far, 'far']] as const) {
      const a = d.finish();
      add(a, `${s.kind}-${n}`);
      counts[`${s.kind}.${n}`] = (a?.index.length ?? 0) / 3;
    }
  }
  if (ctx.params.has('solids')) {
    const s = squareSolids(spots);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(s.position, 3));
    g.setIndex(new THREE.BufferAttribute(s.index, 1));
    ctx.scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xff2255, wireframe: true })));
  }

  const ground = new THREE.Mesh(new THREE.SphereGeometry(GROUND_RADIUS, 512, 256), new THREE.MeshStandardMaterial({ color: 0xb9ad96, roughness: 1 }));
  ground.receiveShadow = true;
  ctx.scene.add(ground);
  const lights = new StandInLights();
  ctx.scene.add(lights.group);
  sunAt(lights, 0, 0);
  ctx.camera.near = 0.2;
  ctx.camera.far = 3000;
  ctx.camera.updateProjectionMatrix();
  const day = { sun: lights.sun.intensity, fill: lights.fill.intensity, sky: new THREE.Color(0xa9c9e6), dark: new THREE.Color(0x0b1226) };
  ctx.scene.background = day.sky.clone();
  const night = (n: number) => {
    windowUniforms.uWindowNight.value = n;
    lights.sun.intensity = day.sun * (1 - 0.97 * n);
    lights.fill.intensity = day.fill * (1 - 0.8 * n);
    (ctx.scene.background as THREE.Color).copy(day.sky).lerp(day.dark, n);
  };
  night(Number(ctx.params.get('night') ?? 0));

  const view = (x: number, z: number, h: number, tx: number, tz: number, th: number): void => ctx.lookAt(chartPoint(x, h, z).toArray(), chartPoint(tx, th, tz).toArray(), upAt(x, z).toArray());
  const look = (kind: string, turn = 25, height = 3.2, far = 1.25): void => {
    const [name, n] = kind.split(':');
    const s = spots.filter((q) => q.kind === name)[Number(n ?? 0)];
    if (!s) return;
    const t = (turn * Math.PI) / 180, r = Math.max(s.w, s.d) * far;
    view(s.x + Math.sin(t) * r, s.z + Math.cos(t) * r, height, s.x, s.z, Math.min(3, height * 0.6));
  };
  ctx.hook('look', look);
  ctx.hook('row', (n: number) => view(0, n * PITCH - 40 + 34, 15, 0, n * PITCH - 40, 1));
  ctx.hook('night', night);
  ctx.hook('stats', () => counts);
  look('statue');
  if (ctx.params.has('inspect')) ctx.inspect(chartPoint(0, 2, 0), upAt(0, 0), 60);
  ctx.ready({ pieces: spots.length, ...counts });
}
