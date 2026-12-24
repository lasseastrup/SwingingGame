/**
 * `?scene=life`: the toys of the living city on a stage, in the planet's own light.
 *
 *   &show=vehicles|props|sky    which ones (default vehicles)
 *   &tod=golden|day|night|morning   (default golden)
 *   &quality=low|medium|high|ultra
 *
 * Hooks for the harness: `tod(name)`, `look(kind, yaw, distance, height?)` turns to one of them (yaw in
 * degrees: 0 in front, 90 its left, 180 behind), `row(kinds[], gap?)` lines some up side by side,
 * `lamps(level)`, `lids(level)`, `paint(hex)`, `arms(wave)`, `lod(n | null)`, `count()`, `roll(degrees)`
 * turns them over about their length (they are seen from below when they fly), and `say(text, seconds in)`
 * for the blimp. A kind with versions is asked for as `pickup:2`.
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import type { TimeOfDay } from '../../contracts/game';
import type { PropKind, VehicleKind } from '../../contracts/life';
import { CITY_LONGITUDE, GROUND_RADIUS, chartToLocal, frameAt, newFrame } from '../../world/chart';
import { PlanetWorld } from '../../world/planet/PlanetWorld';
import { gameQuality, type QualityTier } from '../../render/quality';
import { createLitMaterial } from '../../render/litMaterial';
import { pixelRatioFor } from '../../render/renderer';
import { Atlas } from '../../life/kit/atlas';
import { LOOK, ToyBatch } from '../../life/kit/toyBatch';
import { toyShared } from '../../life/kit/toyMaterial';
import { paintPropsAtlas } from '../../life/props/art';
import { dress } from '../../life/props/dress';
import { BITS, bitGeometry, propGeometry, versionsOf as propVersions, type BitKind } from '../../life/props/models';
import { PROP, PROPS } from '../../life/props/specs';
import { paintSkyAtlas } from '../../life/sky/art';
import { BALLOON, BLIMP, balloonGeometry, birdGeometry, blimpGeometry, flameGeometry } from '../../life/sky/models';
import { INK, Ticker } from '../../life/sky/ticker';
import { WEAR, paintTrafficAtlas } from '../../life/traffic/art';
import { armsGeometry, vehicleGeometry, versionsOf } from '../../life/traffic/models/index';
import { SPECS } from '../../life/traffic/specs';

/** Where the stage stands (chart m): over a park, out of everyone's way. */
const HOME = { x: 0, z: 0 };

export default async function life(ctx: SandboxContext): Promise<void> {
  const params = ctx.params;
  const tier = (params.get('quality') ?? 'high') as QualityTier;
  const quality = gameQuality(tier);
  ctx.renderer.setPixelRatio(pixelRatioFor(quality));
  ctx.renderer.setSize(ctx.container.clientWidth, ctx.container.clientHeight);
  const world = new PlanetWorld(quality);
  await world.build(5150);
  world.setTimeOfDay((params.get('tod') ?? 'golden') as TimeOfDay, CITY_LONGITUDE);

  world.gameGroup.add(stage());
  const show = params.get('show') ?? 'vehicles';
  const atlas = new Atlas(quality.tier === 'low' || quality.tier === 'medium' ? 1024 : 2048, show);
  for (const _ of show === 'props' ? paintPropsAtlas(atlas) : show === 'sky' ? paintSkyAtlas(atlas) : paintTrafficAtlas(atlas)) void _;
  atlas.done();
  const batch = new ToyBatch('life-stage', { instances: 128, vertices: 200000, indices: 800000, atlas: atlas.texture, ground: GROUND_RADIUS - 2 });
  const ticker = show === 'sky' ? new Ticker() : null;
  const shapes = new Map<string, number>();
  const triangles: Record<string, number[]> = {};
  const t0 = performance.now();
  const add = (name: string, make: (d: number) => THREE.BufferGeometry): void => {
    const versions = [0, 1, 2].map(make);
    triangles[name] = versions.map((g) => g.index!.count / 3);
    shapes.set(name, batch.addShape(versions));
  };
  if (show === 'sky') {
    add('blimp:0', blimpGeometry);
    for (let k = 0; k < BALLOON.kinds; k++) add(`balloon:${k}`, (d) => balloonGeometry(d, k));
    add('flame:0', flameGeometry);
    for (const b of ['pigeon', 'pigeonFlying', 'gull', 'feather'] as const) add(`${b}:0`, (d) => birdGeometry(b, d));
    world.gameGroup.add(ticker!.mesh);
  } else if (show === 'props') {
    for (const s of PROPS) for (let v = 0; v < propVersions(s.kind); v++) add(`${s.kind}:${v}`, (d) => propGeometry(s.kind, d, v));
    for (const b of [...BITS, 'foam', 'jet'] as (BitKind | 'foam' | 'jet')[]) add(`${b}:9`, (d) => bitGeometry(b, d));
  } else for (const s of SPECS) {
    for (let v = 0; v < versionsOf(s.kind); v++) {
      const versions = [0, 1, 2].map((d) => vehicleGeometry(s.kind, d, v));
      triangles[`${s.kind}:${v}`] = versions.map((g) => g.index!.count / 3);
      shapes.set(`${s.kind}:${v}`, batch.addShape(versions));
    }
  }
  const armShapes = [0, 1, 2].map((d) => armsGeometry(d));
  triangles.arms = armShapes.map((g) => g.index!.count / 3);
  const arms = batch.addShape(armShapes);
  let vertices = 0;
  batch.geometry.getAttribute('position') && (vertices = batch.unusedVertexCount);
  const buildMs = performance.now() - t0;
  world.gameGroup.add(batch);
  world.invalidateShadows();

  const f = newFrame();
  const at = new THREE.Vector3();
  let lod: number | null = null;
  let paintHex = 0xb8324c;
  let lamps = 0;
  let lids = 0.5;
  let skin = 0;
  let wave = 0;
  let over = 0;
  let shown: { kind: string; x: number; z: number; yaw: number }[] = [];
  const kindOf = (name: string): VehicleKind => name.split(':')[0] as VehicleKind;
  const place = (): void => {
    for (let i = 0; i < 128; i++) batch.show(i, -1);
    const c = new THREE.Color();
    shown.forEach((s, i) => {
      frameAt(HOME.x + s.x, HOME.z + s.z, f);
      chartToLocal(HOME.x + s.x, 0, HOME.z + s.z, at);
      // Forward: yaw 0 is south (towards the default camera).
      const cy = Math.cos(s.yaw), sy = Math.sin(s.yaw);
      const fx = f.south.x * cy + f.east.x * sy, fy = f.south.y * cy + f.east.y * sy, fz = f.south.z * cy + f.east.z * sy;
      const lx = f.up.y * fz - f.up.z * fy, ly = f.up.z * fx - f.up.x * fz, lz = f.up.x * fy - f.up.y * fx;
      batch.show(i, shapes.get(s.kind.includes(':') ? s.kind : `${s.kind}:0`)!);
      const co = Math.cos(over), so = Math.sin(over), lift = 1.7 * (1 - co) + 0.5 * Math.abs(so);
      batch.place(
        i,
        at.x + f.up.x * lift, at.y + f.up.y * lift, at.z + f.up.z * lift,
        lx * co + f.up.x * so, ly * co + f.up.y * so, lz * co + f.up.z * so,
        f.up.x * co - lx * so, f.up.y * co - ly * so, f.up.z * co - lz * so,
        fx, fy, fz,
      );
      const k = i * LOOK.size;
      if (show === 'sky') {
        if (s.kind.startsWith('blimp')) {
          const u = 1 + SKY_STAGE / GROUND_RADIUS;
          batch.place(i, at.x * u, at.y * u, at.z * u, lx, ly, lz, f.up.x, f.up.y, f.up.z, fx, fy, fz, BLIMP.scale);
          ticker!.mesh.matrix.set(lx, f.up.x, fx, at.x * u, ly, f.up.y, fy, at.y * u, lz, f.up.z, fz, at.z * u, 0, 0, 0, 1);
          ticker!.mesh.matrixWorldNeedsUpdate = true;
        } else if (s.kind.startsWith('pigeonF') || s.kind.startsWith('gull')) batch.place(i, at.x * 1.001, at.y * 1.001, at.z * 1.001, lx, ly, lz, f.up.x, f.up.y, f.up.z, fx, fy, fz);
        c.set(s.kind.startsWith('pigeon') ? DOVES[(i + skin) % DOVES.length] : s.kind.startsWith('blimp') ? 0x35577d : 0xffffff);
        // Birds flap and turn their heads by the last few numbers; the blimp's carrot swings by them, which is less.
        const flies = !s.kind.startsWith('blimp');
        batch.look.set([c.r, c.g, c.b, -1, lamps, 0, 0, 0, i, 0, lids, -1, 0, 0, 0, lamps, flies ? i * 1.3 + skin : 0.05, flies ? wave : 0.03, skin * 0.4, 1], k);
        return;
      }
      c.set(paints[(i + paints.indexOf(paintHex)) % paints.length] ?? paintHex);
      if (shown.length === 1) c.set(paintHex);
      if (show === 'props') {
        const [kind, version] = s.kind.split(':');
        if (version !== '9') dress(batch.look, k, PROP[kind as PropKind], Number(version ?? 0), i + skin);
        else batch.look[k + LOOK.livery] = batch.look[k + LOOK.plate] = -1;
        batch.look[k + LOOK.beacon] = lamps;
        return;
      }
      batch.look[k + LOOK.paint] = c.r;
      batch.look[k + LOOK.paint + 1] = c.g;
      batch.look[k + LOOK.paint + 2] = c.b;
      const wear = (WEAR as Record<string, readonly number[] | undefined>)[kindOf(s.kind)] ?? [-1];
      batch.look[k + LOOK.livery] = wear[(i + skin) % wear.length];
      batch.look[k + LOOK.plate] = kindOf(s.kind) === 'bus' ? 16 + (i + skin) % 12 : kindOf(s.kind) === 'boat' ? 28 + (i + skin) % 4 : (i + skin) % 16;
      batch.look[k + LOOK.head] = lamps;
      batch.look[k + LOOK.tail] = lamps * 0.6;
      batch.look[k + LOOK.lid] = lids;
      batch.look[k + LOOK.window] = 1;
      batch.look[k + LOOK.spin] = 0.4;
      if (wave > 0) {
        batch.show(64 + i, arms);
        batch.place(64 + i, at.x, at.y, at.z, lx, ly, lz, f.up.x, f.up.y, f.up.z, fx, fy, fz);
        batch.look[(64 + i) * LOOK.size + LOOK.limb] = i * 1.7 + 0.6;
        batch.look[(64 + i) * LOOK.size + LOOK.wave] = wave;
      }
    });
    batch.touch();
    batch.commit();
  };

  const eye = { x: 0, y: 0, z: 0 };
  const target = { x: 0, y: 0, z: 0 };
  const camera = (px: number, py: number, pz: number, tx: number, ty: number, tz: number): void => {
    chartToLocal(HOME.x + px, py, HOME.z + pz, eye);
    chartToLocal(HOME.x + tx, ty, HOME.z + tz, target);
  };
  let fov = 35;
  const look = (kind: string, yaw = 35, distance = 7, height = 1.6, view = 35): void => {
    shown = [{ kind, x: 0, z: 0, yaw: 0 }];
    const a = (yaw * Math.PI) / 180;
    const mid = show === 'sky' ? (kind.startsWith('blimp') ? SKY_STAGE : kind.startsWith('balloon') ? 6.5 : 0.25) : show === 'props' ? 0.42 : SPECS.find((s) => s.kind === kindOf(kind))!.height * 0.45;
    fov = view;
    camera(Math.sin(a) * distance, height, Math.cos(a) * distance, 0, mid, 0);
    place();
  };
  const row = (kinds: string[], gap = 2.6, distance = 11, height = 2.4, yaw = 0.6, view = 35): void => {
    shown = kinds.map((kind, i) => ({ kind, x: (i - (kinds.length - 1) / 2) * gap, z: 0, yaw }));
    fov = view;
    camera(0, height, distance, 0, 0.7, 0);
    place();
  };
  if (show === 'sky') row(['pigeon', 'pigeonFlying', 'gull', 'feather'], 0.9, 3, 0.8, 0.6);
  else if (show === 'props') row(['bin', 'hydrant', 'gnome', 'flamingo', 'duck'], 1, 5, 1.4, 0.5);
  else row(['hatchback', 'sedan', 'taxi', 'dnv', 'limo']);

  world.setShadowFocus(chartToLocal(HOME.x, 1, HOME.z, new THREE.Vector3()));
  const v = new THREE.Vector3();
  const up = new THREE.Vector3();
  ctx.setRender((renderer, _scene, cam) => {
    up.set(target.x, target.y, target.z).normalize();
    v.set(eye.x, eye.y, eye.z);
    toyShared.night.value = Math.max(0, Math.min(1, 0.35 - world.daylightAt(v) * 2));
    batch.mid = lod === null ? 42 : lod === 0 ? 1e6 : 0;
    batch.far = lod === null ? 105 : lod === 2 ? 0 : 1e6;
    world.placeCamera(cam, { position: eye, target, up: { x: up.x, y: up.y, z: up.z }, fov }, 'street');
    world.render(renderer, cam, 1 / 60);
  });

  ctx.hook('tod', (name: TimeOfDay) => world.setTimeOfDay(name, CITY_LONGITUDE));
  ctx.hook('look', look);
  ctx.hook('row', row);
  ctx.hook('camera', (p: number[], t: number[], view = 35) => {
    fov = view;
    camera(p[0], p[1], p[2], t[0], t[1], t[2]);
  });
  ctx.hook('lamps', (x: number) => ((lamps = x), place()));
  ctx.hook('lids', (x: number) => ((lids = x), place()));
  ctx.hook('skin', (n: number) => ((skin = n), place()));
  ctx.hook('arms', (x: number) => ((wave = x), place()));
  ctx.hook('roll', (deg: number) => ((over = (deg * Math.PI) / 180), place()));
  ctx.hook('paint', (hex: number) => ((paintHex = hex), place()));
  ctx.hook('say', (text: string, seconds = 2, ink: number = INK.cream) => {
    ticker?.show(text, ink);
    for (let i = 0; i < seconds * 60; i++) ticker?.update(1 / 60, toyShared.night.value);
    return ticker?.reading();
  });
  ctx.hook('lod', (n: number | null) => void (lod = n));
  ctx.hook('count', () => ({ triangles, buildMs, unused: [vertices, batch.unusedIndexCount], drawn: { ...batch.drawn } }));
  ctx.ready({ buildMs });
}

/** How high the blimp hangs over the stage (m). */
const SKY_STAGE = 22;
const DOVES = [0x9aa6b4, 0x7f8ea0, 0xf1ede4, 0xa98b78, 0x5d6272];
const paints = [0xb8324c, 0x2f9c95, 0x86b3d9, 0xefe4c6, 0x9db384, 0xe07f93, 0x6e4d80, 0x4d7f5e, 0x35577d, 0xf1ede2];

/** A round of asphalt with a kerbed island, bent to the ground. */
function stage(): THREE.Object3D {
  const g = new THREE.CircleGeometry(60, 64, 0, Math.PI * 2);
  const rings = new THREE.RingGeometry(0, 60, 64, 24);
  g.dispose();
  const p = rings.getAttribute('position');
  const v = new THREE.Vector3();
  const idx = rings.index!;
  for (let i = 0; i < p.count; i++) {
    chartToLocal(HOME.x + p.getX(i), 0, HOME.z + p.getY(i), v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  // The chart is seen from above with z to the south: the winding turns over.
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i);
    idx.setX(i, idx.getX(i + 1));
    idx.setX(i + 1, a);
  }
  rings.computeVertexNormals();
  const m = new THREE.Mesh(rings, createLitMaterial({ color: 0x8d8579, name: 'stage' }));
  m.userData.castShadow = false;
  return m;
}
