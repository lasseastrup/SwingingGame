/**
 * `?scene=moon`: the Moon of the last mission, by itself, where the story puts it: 3300 m over the
 * city, looking home, with a block the size of the car to stand on it. Places and shots are reckoned as
 * the mission does (`story/missions/moon.ts`): degrees from the tip of its nose, down over the chin.
 *
 *   play=<gesture> variant=arms|asleep   what it does (default idle)
 *   view=face|nose|chin|side|back        from where (default face); the hooks below for everything else
 *   far                                  beside the planet at five times the size, as the long arm finds it
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { newLook } from '../../contracts/look';
import type { LifeContext } from '../../contracts/life';
import type { Actor, ActorGesture, ActorOptions } from '../../contracts/story';
import type { Vec3 } from '../../contracts/world';
import { newLifeFocus } from '../../life/index';
import { createCast } from '../../life/cast/index';
import { moonHeight } from '../../life/cast/moonShape';
import type { Player } from '../../life/cast/player';
import { gameQuality, type QualityTier } from '../../render/quality';
import { pixelRatioFor } from '../../render/renderer';
import { createLitMaterial } from '../../render/litMaterial';
import { CITY_LONGITUDE, chartToLocal, frameAt, newFrame } from '../../world/chart';
import { CASCADE_LAYER, PlanetWorld, type CameraPose } from '../../world/planet/PlanetWorld';
import { RoundWorld } from '../../world/roundWorld';

const MOON = 60;
const FAR = 3300;
const V = () => new THREE.Vector3();

export default async function moon(ctx: SandboxContext): Promise<void> {
  const params = ctx.params;
  const quality = gameQuality((params.get('quality') ?? 'high') as QualityTier);
  ctx.renderer.setPixelRatio(pixelRatioFor(quality));
  ctx.renderer.setSize(ctx.container.clientWidth, ctx.container.clientHeight);
  const world = new PlanetWorld(quality);
  const look = newLook();
  world.look = look;
  await world.build(5150);
  world.setTimeOfDay('night', CITY_LONGITUDE);

  // Up from the foot of the Needle, seventy-five degrees of it.
  const frame = frameAt(0, 0, newFrame());
  const up = V().set(frame.up.x, frame.up.y, frame.up.z);
  const east = V().set(frame.east.x, frame.east.y, frame.east.z);
  const moonward = up.clone().multiplyScalar(Math.sin(1.32)).addScaledVector(east, Math.cos(1.32)).normalize();
  const f = moonward.clone().negate();
  const u = east.clone().addScaledVector(f, -east.dot(f)).normalize();
  const r = f.clone().cross(u);
  const ball = new RoundWorld(MOON, moonHeight, { right: r, up: u, ahead: f });

  const dynamic = new THREE.Group();
  dynamic.scale.setScalar(1 / world.metresPerUnit);
  world.view.spin.add(dynamic);
  const cast = createCast({ seed: 1, quality: 'high', emit() {} } as unknown as LifeContext);
  dynamic.add(cast.root);
  // Somebody of the car's size and colour.
  const car = new THREE.Group();
  const block = (w: number, h: number, l: number, y: number, z: number, color: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l).translate(0, y, z), createLitMaterial({ name: 'stand-in', color }));
    m.layers.enable(CASCADE_LAYER);
    car.add(m);
  };
  block(1.5, 0.6, 2.7, 0.6, 0, 0xf2612c);
  block(1.2, 0.55, 1.3, 1.1, -0.1, 0xfff3dc);
  block(1.6, 0.5, 0.5, 0.25, 0.85, 0x24232a);
  block(1.6, 0.5, 0.5, 0.25, -0.85, 0x24232a);
  dynamic.add(car);

  const focus = newLifeFocus();
  const view: CameraPose = { position: V(), target: V(), up: u, fov: 40 };
  let actor: Actor | null = null;
  let away = true;
  const at = V();
  const ahead = V();

  /** On the ground `below` degrees from the tip of its nose, `aside` degrees round from straight down. */
  const spot = (below: number, aside: number, out: THREE.Vector3): THREE.Vector3 => {
    const b = (below * Math.PI) / 180, a = (aside * Math.PI) / 180;
    out.copy(f).multiplyScalar(Math.cos(b)).addScaledVector(u, -Math.cos(a) * Math.sin(b)).addScaledVector(r, Math.sin(a) * Math.sin(b));
    return out.multiplyScalar(ball.height(out));
  };
  /** Stand the car there, facing the nose. */
  const park = (below: number, aside = 0) => {
    spot(below, aside, at);
    const n = at.clone().normalize();
    ahead.copy(f).addScaledVector(n, -f.dot(n));
    if (ahead.lengthSq() < 1e-6) ahead.copy(u);
    ahead.normalize();
    car.matrixAutoUpdate = false;
    car.matrix.makeBasis(n.clone().cross(ahead), n, ahead).setPosition(at);
    Object.assign(focus.position, { x: at.x, y: at.y, z: at.z });
    world.setShadowFocus(at);
  };
  const there: Vec3 = focus.position;

  const visit = (on: boolean) => {
    away = on;
    const centre = on ? moonward.clone().multiplyScalar(FAR) : null;
    world.visit(centre);
    dynamic.position.copy(centre ?? V()).divideScalar(world.metresPerUnit);
    Object.assign(look, { hour: 22.6, moonToward: moonward, moonSize: 0, wind: 0, snap: true });
  };
  const hire = (play = 'idle', variant?: string, seconds = 0) => {
    if (actor) cast.remove(actor);
    const o: ActorOptions = { scale: away ? MOON : 300, variant: (variant || undefined) as ActorOptions['variant'] };
    actor = cast.create('moon', o);
    if (away) actor.place(V(), f, u);
    actor.play(play as ActorGesture);
    if (away) actor.face(there);
    if (seconds) run(seconds);
  };
  /** From out in space: degrees to its right and up from its nose. */
  const space = (distance: number, yaw = 0, pitch = 0, fov = 44, aim = MOON * 0.4) => {
    const y = (yaw * Math.PI) / 180, p = (pitch * Math.PI) / 180;
    const d = f.clone().multiplyScalar(Math.cos(p) * Math.cos(y)).addScaledVector(r, Math.cos(p) * Math.sin(y)).addScaledVector(u, Math.sin(p));
    view.position = d.multiplyScalar(distance);
    view.target = f.clone().multiplyScalar(aim);
    view.up = u;
    view.fov = fov;
  };
  /** From behind (or before) the car: metres ahead, up and to the right; looking so many metres over it, or so far ahead of it. */
  const chase = (forward: number, high: number, right: number, over = 1.2, on = 0, fov = 62) => {
    const n = at.clone().normalize();
    const side = ahead.clone().cross(n);
    const p = at.clone().addScaledVector(ahead, forward).addScaledVector(side, right);
    p.multiplyScalar((ball.height(p) + high) / p.length());
    view.position = p;
    view.target = at.clone().addScaledVector(n, over).addScaledVector(ahead, on);
    view.up = n;
    view.fov = fov;
  };
  /** Beside the planet, as the mission's `longestArm` has it. */
  const beyond = () => {
    visit(false);
    const side = east.clone();
    const toward = side.clone().multiplyScalar(Math.cos(0.36)).addScaledVector(moonward, Math.sin(0.36)).normalize();
    const along = moonward.clone().addScaledVector(toward, -moonward.dot(toward)).normalize();
    const over = toward.clone().cross(along);
    const top = along.clone().multiplyScalar(Math.sin(0.245)).addScaledVector(over, Math.cos(0.245));
    const face = moonward.clone().multiplyScalar(-0.72).addScaledVector(toward, 0.7).normalize();
    hire('faint');
    const roof = chartToLocal(0, 160, 0, V());
    actor!.place(roof.addScaledVector(moonward, 1500 + 291), face, top);
    view.target = moonward.clone().multiplyScalar(1190).addScaledVector(top, -150);
    view.position = V().copy(view.target as THREE.Vector3).addScaledVector(toward, 2900);
    view.up = top;
    view.fov = 34;
    world.setShadowFocus(null);
  };

  const eye = V();
  const tick = (dt: number) => {
    eye.set(view.position.x, view.position.y, view.position.z);
    Object.assign(focus.camera, { x: eye.x, y: eye.y, z: eye.z });
    const ahead = V().set(view.target.x, view.target.y, view.target.z).sub(eye).normalize();
    Object.assign(focus.cameraForward, { x: ahead.x, y: ahead.y, z: ahead.z });
    focus.night = away ? 0 : 1;
    cast.update(dt, focus);
  };
  const run = (seconds: number, step = 1 / 60) => {
    frozen = true;
    for (let t = 0; t < seconds; t += step) tick(step);
  };

  visit(true);
  park(4.2);
  hire(params.get('play') ?? 'idle', params.get('variant') ?? undefined);
  const from = params.get('view') ?? 'face';
  if (from === 'nose') chase(-8.5, 2.3, 2.4, 3.4);
  else if (from === 'chin') {
    park(40);
    chase(-7, 3, 0, 1.2, 6);
  } else if (from === 'side') space(150, 60);
  else if (from === 'back') space(170, 150, 12, 58, 0);
  else space(158);
  if (params.has('far')) beyond();

  let dt = 1 / 60;
  let frozen = false;
  ctx.onFrame((d) => {
    dt = d;
    world.update(d);
    if (!frozen) tick(d);
  });
  ctx.setRender((renderer, _scene, camera) => {
    world.placeCamera(camera, view, 'street');
    world.render(renderer, camera, dt);
  });
  for (const [name, hook] of Object.entries({ hire, space, chase, park, run, beyond, visit })) ctx.hook(name, hook as (...a: never[]) => unknown);
  ctx.hook('play', (g: ActorGesture) => actor!.play(g));
  ctx.hook('limb', (side: 'left' | 'right', grown: number) => actor!.limb?.(side, grown));
  ctx.hook('mouth', (level: number) => actor!.mouth(level));
  /** A thing to look at in the Moon's own directions (metres: to its right, up, ahead), the car (true) or nothing. */
  ctx.hook('face', (p: number[] | boolean) => actor!.face(p === true ? there : p ? V().addScaledVector(r, p[0]).addScaledVector(u, p[1]).addScaledVector(f, p[2]) : null));
  ctx.hook('sizes', () => {
    const mesh = cast.root.getObjectByName('moon') as THREE.Mesh;
    return { ground: mesh.geometry.index!.count / 3, triangles: cast.troupe.triangles, calls: cast.troupe.calls + 1, arms: cast.troupe.sizes()['moon-arms'], zs: cast.troupe.sizes()['moon-zs'], palm: (actor as Player).palm(V()) };
  });
  ctx.ready({});
}
