/** Work in progress: the hero's meshes in their rest pose, six views at once. */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { StandInLights } from '../../render/litMaterial';
import { CAR } from '../../character/carModel';
import { buildCar } from '../../character/hero/body';
import { HeroMesh } from '../../character/hero/mesh';
import { BONE, CarRig, riggedMesh } from '../../character/hero/rig';
import { HeroUniforms, createHeroMaterial } from '../../character/hero/shader';
import { buildWheel } from '../../character/hero/wheels';
import { heroMounts } from '../../character/hero/mounts';

export default function herolook(ctx: SandboxContext): void {
  window.addEventListener('error', (e) => console.error((e.error as Error)?.stack ?? e.message));
  const p = ctx.params;
  const fine = p.get('fine') === '1';
  const lights = new StandInLights();
  lights.sun.intensity = 2.4 * Math.PI;
  lights.fill.intensity = 0.62 * Math.PI;
  lights.fill.color.set(0xdfe9ff);
  lights.setSun(new THREE.Vector3(Number(p.get('sx') ?? 0.55), Number(p.get('sy') ?? 0.8), Number(p.get('sz') ?? -0.35)));
  ctx.renderer.toneMappingExposure = Number(p.get('exposure') ?? 0.62);
  ctx.scene.add(lights.group);
  ctx.scene.background = new THREE.Color(0x9cc0e6);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x77736c }));
  ctx.scene.add(ground);

  const t0 = performance.now();
  const u = new HeroUniforms();
  u.uPaint.value[0].set(p.get('paint') ? `#${p.get('paint')}` : 0xff9500);
  u.uPaint.value[1].set(0x222222);
  u.uPaint.value[2].set(0xcc2222);
  u.uPaint.value[3].set(0xfff0d0);
  u.uTrim.value.set(0xc01c30);
  const material = createHeroMaterial(u);
  const rig = new CarRig();
  const mesh = new HeroMesh();
  mesh.append(buildCar(fine));
  for (const b of [BONE.wheelFL, BONE.wheelFR, BONE.wheelRL, BONE.wheelRR]) buildWheel(mesh, 'standard', b, fine);
  const car = riggedMesh('hero-body', mesh.build('hero-body'), material, rig);
  ctx.scene.add(car);
  const buildMs = performance.now() - t0;

  const m = new THREE.Matrix4();
  const M = heroMounts();
  const set = (b: number, k: THREE.Matrix4) => rig.set(b, k);
  set(BONE.eyeL, M.eye[0]);
  set(BONE.eyeR, M.eye[1]);
  set(BONE.browL, M.eye[0]);
  set(BONE.browR, M.eye[1]);
  set(BONE.mirrorL, M.mirror[0]);
  set(BONE.mirrorR, M.mirror[1]);
  set(BONE.wiperL, m.multiplyMatrices(M.wiper[0], new THREE.Matrix4().makeRotationZ(1.38)));
  set(BONE.wiperR, m.multiplyMatrices(M.wiper[1], new THREE.Matrix4().makeRotationZ(1.42)));
  set(BONE.plate, M.plate);
  set(BONE.exhaust, M.exhaust);
  for (const b of [BONE.aerial0, BONE.aerial1, BONE.aerial2]) set(b, M.aerial);
  const q = new THREE.Quaternion();
  [BONE.wheelFL, BONE.wheelFR, BONE.wheelRL, BONE.wheelRR].forEach((b, i) => {
    const left = i % 2 === 0;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), left ? 0 : Math.PI);
    set(b, m.compose(new THREE.Vector3(left ? CAR.wheelX : -CAR.wheelX, CAR.wheelRadius, i < 2 ? CAR.wheelZ : -CAR.wheelZ), q, new THREE.Vector3(1, 1, 1)));
  });
  rig.flush();
  u.uCabin.value.set(Number(p.get('open') ?? 0), Number(p.get('open') ?? 0), 0, 0);

  const sheets: Record<string, [number, number, number, number][]> = {
    all: [[35, 12, 5.0, 0], [180, 32, 5.2, 0], [215, 14, 5.0, 0], [90, 6, 5.2, 0], [0, 6, 4.4, 0], [200, -38, 5.0, 0]],
    front: [[25, 10, 3.4, 0], [0, 4, 3.0, 0]],
    rear: [[205, 26, 3.4, 0], [180, 12, 3.0, 0]],
  };
  const views = p.has('angle') ? [[Number(p.get('angle')), Number(p.get('elev') ?? 12), Number(p.get('dist') ?? 3.2), 0] as [number, number, number, number]] : (sheets[p.get('sheet') ?? 'all'] ?? sheets.all);
  const cols = Math.min(views.length, 3);
  const rows = Math.ceil(views.length / cols);
  ctx.camera.fov = 34;
  ctx.setRender((r, scene, cam) => {
    const w = ctx.container.clientWidth / cols;
    const h = ctx.container.clientHeight / rows;
    r.setScissorTest(true);
    views.forEach(([a, e, d], i) => {
      const x = (i % cols) * w;
      const y = ctx.container.clientHeight - (Math.floor(i / cols) + 1) * h;
      r.setViewport(x, y, w, h);
      r.setScissor(x, y, w, h);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      const an = (a * Math.PI) / 180;
      const el = (e * Math.PI) / 180;
      const lookY = Number(p.get('ly') ?? 0.68);
      cam.position.set(Math.sin(an) * Math.cos(el) * d, lookY + Math.sin(el) * d, Math.cos(an) * Math.cos(el) * d);
      cam.lookAt(Number(p.get('lx') ?? 0), lookY, Number(p.get('lz') ?? 0));
      ground.visible = e > -5;
      r.render(scene, cam);
    });
    r.setScissorTest(false);
  });
  ctx.onFrame((dt) => {
    u.uMisc.value.x += dt;
  });
  ctx.ready({ vertices: mesh.vertices, triangles: mesh.triangles, buildMs: Math.round(buildMs) });
}
