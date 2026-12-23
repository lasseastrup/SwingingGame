/**
 * The shadows of the sun, and of the Moon by night (`shaders/light.ts` reads the maps).
 *
 * **Round the hero**, every frame: two squares across the light, side by side in one depth map: a small
 * one, sharp enough for the car's fingers, and a wide one that reaches down the street. Both are pushed
 * ahead of the camera and snap to whole texels, so edges hold still while the hero moves. What the city puts
 * into each of them is chosen for it just before (shade.ts).
 *
 * **The whole planet**: one map, about a metre a texel, for everything farther away. Drawing it takes
 * every building, hill and tree, which was fine once per setting and is not with a sun that moves. So it
 * is drawn a *slice* of the casters a frame into a second map, for where the light will be by the time
 * it is shown, and dissolved in when it is whole: a steady trickle of draws, and no frame that stalls.
 * When the picture cuts and the light is somewhere else (and for the first frame) all of it is drawn at once.
 *
 * At nightfall the same maps are handed over to the Moon: they are redrawn from where it stands while
 * the sun, gone from the streets by then, fades out.
 */
import * as THREE from 'three';
import { CASCADE_LAYER, SHADOW_LAYER, SHARP_LAYER, SunShadow, WIDE_LAYER } from '../vendor/tinyplanet/render/SunShadow';

/** The layer the slice being drawn is put on for its one draw. */
const SLICE_LAYER = 4;
/** Triangles in a slice, roughly. */
const SLICE_TRIANGLES = 90_000;
/** A light that has moved this far (radians) wants a new map of the planet. */
const STALE = (0.25 * Math.PI) / 180;
/** One that has moved this far at a cut wants it there and then: anything less, nobody sees. */
const JUMP = (1.5 * Math.PI) / 180;
/** A light that turns faster than this (radians a second) is being wound on: the slices hurry. A day on `cycle` is 0.0087. */
const FAST = 0.015;

export interface ShadowSettings {
  /** The planet-wide map, texels a side. */
  mapSize: number;
  /** One square of the map round the hero, texels a side. */
  nearSize: number;
  /** Half the wide square across the light, metres. */
  wide: number;
  /** Filter: 4, 9, or 16 (see `uShadowTaps`). */
  taps: number;
}

export type ShadowUniforms = {
  uKeyDir: THREE.IUniform<THREE.Vector3>;
  uKeyMoon: THREE.IUniform<number>;
  uShadowMap: THREE.IUniform<THREE.Texture | null>;
  uShadowMapOld: THREE.IUniform<THREE.Texture | null>;
  uShadowMatrix: THREE.IUniform<THREE.Matrix4>;
  uShadowMatrixOld: THREE.IUniform<THREE.Matrix4>;
  uShadowFade: THREE.IUniform<number>;
  uShadowMapNear: THREE.IUniform<THREE.Texture | null>;
  uShadowMatrixNear: THREE.IUniform<THREE.Matrix4>;
  uShadowMatrixMid: THREE.IUniform<THREE.Matrix4>;
  uShadowNearOn: THREE.IUniform<number>;
  uShadowTexel: THREE.IUniform<THREE.Vector4>;
  uShadowNearTexel: THREE.IUniform<THREE.Vector2>;
  uShadowBias: THREE.IUniform<THREE.Vector3>;
  uShadowSoft: THREE.IUniform<THREE.Vector2>;
  uShadowTaps: THREE.IUniform<number>;
};

export function shadowUniforms(): ShadowUniforms {
  return {
    uKeyDir: { value: new THREE.Vector3(1, 0, 0) },
    uKeyMoon: { value: 0 },
    uShadowMap: { value: null },
    uShadowMapOld: { value: null },
    uShadowMatrix: { value: new THREE.Matrix4() },
    uShadowMatrixOld: { value: new THREE.Matrix4() },
    uShadowFade: { value: 1 },
    uShadowMapNear: { value: null },
    uShadowMatrixNear: { value: new THREE.Matrix4() },
    uShadowMatrixMid: { value: new THREE.Matrix4() },
    uShadowNearOn: { value: 0 },
    uShadowTexel: { value: new THREE.Vector4(1 / 1024, 0.002, 0.0004, 0.0001) },
    uShadowNearTexel: { value: new THREE.Vector2(1 / 2048, 1 / 1024) },
    uShadowBias: { value: new THREE.Vector3(0.0004, 0.0001, 0.0001) },
    uShadowSoft: { value: new THREE.Vector2(0.005, 0.01) },
    uShadowTaps: { value: 9 },
  };
}

/** Something that casts into the planet-wide map in pieces of its own (the terrain, patch by patch). */
export interface PartedCaster {
  mesh: THREE.Object3D;
  parts: number;
  /** Leave only part `i` to be drawn. */
  show(i: number): void;
}

interface Slice {
  objects: THREE.Object3D[];
  part: { caster: PartedCaster; index: number } | null;
}

/** What the light does this frame. */
export interface ShadowFrame {
  /** Toward the sun and toward the Moon, unit vectors (world space). */
  sun: THREE.Vector3;
  moon: THREE.Vector3;
  /** Whether the Moon should be the one that casts shadows. */
  night: boolean;
  /** How fast the sun turns about the planet's axis (radians a second, + westward), to draw maps ahead of it. */
  rate: number;
  /** Where the hero is (world units), or null: no maps round it. `ahead`: the way the camera looks. */
  focus: THREE.Vector3 | null;
  ahead: THREE.Vector3;
  /** A cut: if the light has jumped, finish everything this frame. */
  snap: boolean;
}

const AXIS = new THREE.Vector3(0, 1, 0);

export class SunShadows {
  /** Planet-wide maps finished so far, slices drawn, and whether one is under way. */
  readonly stats = { maps: 0, slices: 0, casters: 0, drawing: false };
  /** Parts of the terrain (see `PartedCaster`); set before `invalidate`. */
  parted: PartedCaster | null = null;
  /**
   * Asked before each of the two squares round the hero is drawn (0 the sharp one, 1 the wide one) for what to draw into it
   * on that square's own layer. `back`: from the camera to the square's middle, in its units.
   */
  choose: ((square: 0 | 1, camera: THREE.OrthographicCamera, back: number) => void) | null = null;
  /** Metres to world units. */
  metre = 1 / 689;
  /** Radius (world units) round the origin that holds every caster. */
  radius = 1.4;

  private front: SunShadow;
  private back: SunShadow;
  private near: SunShadow;
  private readonly frontDir = new THREE.Vector3();
  private readonly backDir = new THREE.Vector3();
  private backMoon = false;
  private moon = false;
  private slices: Slice[] = [];
  private next = -1;
  private castersDirty = true;
  private everything = true;
  /** The widest picture the device can hold (texels), once we have met it. */
  private most = Infinity;
  private readonly target = new THREE.Vector3();
  private readonly centre = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();

  constructor(
    readonly uniforms: ShadowUniforms,
    private settings: ShadowSettings,
  ) {
    this.front = new SunShadow(settings.mapSize, SHADOW_LAYER);
    this.back = new SunShadow(settings.mapSize, SHADOW_LAYER);
    this.near = new SunShadow(settings.nearSize, CASCADE_LAYER, 2);
    this.uniforms.uShadowTaps.value = settings.taps;
  }

  get casterMaterial(): THREE.Material {
    return this.front.casterMaterial;
  }

  /** Whether the Moon is the light that casts the shadows now. */
  get byMoon(): boolean {
    return this.moon;
  }

  /** (Ultra's two squares side by side are more than some devices can hold in one picture: they get what they can hold.) */
  setSettings(s: ShadowSettings): void {
    const map = Math.min(s.mapSize, this.most), near = Math.min(s.nearSize, this.most / 2);
    if (map !== this.front.mapSize) {
      this.front.setSize(map);
      this.back.setSize(map);
      this.everything = true;
    }
    this.near.setSize(near);
    this.settings = s;
    this.uniforms.uShadowTaps.value = s.taps;
  }

  /** Something that casts into the planet-wide map came, went or moved. */
  invalidate(atOnce = false): void {
    this.castersDirty = true;
    if (atOnce) this.everything = true;
  }

  /** The maps' contents are gone (a lost context). */
  forget(): void {
    this.everything = true;
  }

  /** Draw what this frame needs. `dt` in seconds of real time. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, frame: ShadowFrame, dt: number): void {
    const u = this.uniforms;
    if (renderer.capabilities.maxTextureSize !== this.most) {
      this.most = renderer.capabilities.maxTextureSize;
      this.setSettings(this.settings);
    }
    if (this.castersDirty) {
      this.castersDirty = false;
      this.gather(scene);
      // A map half drawn has the old casters in it: start again.
      this.next = -1;
      this.frontDir.set(0, 0, 0);
    }
    // Where the light is now, and where it will be when a map begun now is in the middle of its use.
    const light = frame.night ? frame.moon : frame.sun;
    const fast = Math.abs(frame.rate) > FAST;
    // (Casters that have changed are drawn from the start again as well: `gather` has forgotten the light.)
    if (this.everything || (frame.snap && (this.moon !== frame.night || this.lag(light) > JUMP))) {
      this.begin(renderer, light, frame.night);
      while (this.next >= 0) this.slice(renderer, scene);
      this.show();
      u.uShadowFade.value = 1;
      if (this.everything) {
        // The other map must exist too: a shadow sampler bound to none fails every draw.
        this.begin(renderer, light, frame.night);
        this.next = -1;
      }
      this.everything = false;
    } else if (this.next >= 0) {
      // One slice every other frame while the sun crawls, more when it is being wound on.
      this.wait -= 1;
      if (this.wait <= 0) {
        const hurry = fast || this.backMoon !== this.moon || this.frontDir.lengthSq() === 0;
        for (let i = hurry ? 3 : 1; i > 0 && this.next >= 0; i--) this.slice(renderer, scene);
        this.wait = hurry ? 1 : 2;
      }
      if (this.next < 0) {
        const other = this.backMoon !== this.moon;
        this.show();
        // Between sun and Moon there is nothing to dissolve: neither lights the streets at the change.
        u.uShadowFade.value = other ? 1 : 0;
      }
    } else if (u.uShadowFade.value < 1) {
      u.uShadowFade.value = Math.min(1, u.uShadowFade.value + Math.max(dt, 1 / 120) / (fast ? 0.12 : 0.6));
    } else {
      const ahead = frame.night ? 0 : frame.rate * (fast ? 0.15 : 1.1);
      this.target.copy(light).applyAxisAngle(AXIS, -ahead);
      if (this.moon !== frame.night || this.frontDir.lengthSq() === 0 || this.frontDir.angleTo(this.target) > STALE) {
        this.begin(renderer, this.target, frame.night);
        this.wait = 0;
      }
    }
    this.stats.drawing = this.next >= 0;
    // The light the shaders use: exact for the sun, whichever map is up.
    u.uKeyMoon.value = this.moon ? 1 : 0;
    u.uKeyDir.value.copy(this.moon ? frame.moon : frame.sun);
    this.renderNear(renderer, scene, frame);
  }

  private wait = 0;

  private begin(renderer: THREE.WebGLRenderer, dir: THREE.Vector3, moon: boolean): void {
    this.backDir.copy(dir);
    this.backMoon = moon;
    this.back.aim(this.origin, dir, this.radius);
    this.back.clear(renderer);
    this.next = 0;
  }

  private slice(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    const s = this.slices[this.next];
    if (s) {
      const hidden = this.hidden;
      hidden.length = 0;
      for (const o of s.objects) {
        o.layers.enable(SLICE_LAYER);
        // Whatever the level of detail thinks of it, it casts a shadow.
        if (!o.visible) {
          hidden.push(o);
          o.visible = true;
        }
      }
      s.part?.caster.show(s.part.index);
      this.back.draw(renderer, scene, SLICE_LAYER);
      for (const o of s.objects) o.layers.disable(SLICE_LAYER);
      for (const o of hidden) o.visible = false;
      this.stats.slices++;
    }
    this.next = this.next + 1 < this.slices.length ? this.next + 1 : -1;
  }

  private readonly hidden: THREE.Object3D[] = [];

  /** The map just drawn becomes the one in use. */
  private show(): void {
    const u = this.uniforms;
    const old = this.front;
    this.front = this.back;
    this.back = old;
    this.frontDir.copy(this.backDir);
    this.moon = this.backMoon;
    u.uShadowMapOld.value = this.back.texture;
    u.uShadowMatrixOld.value.copy(this.back.matrix);
    u.uShadowMap.value = this.front.texture;
    u.uShadowMatrix.value.copy(this.front.matrix);
    const texel = u.uShadowTexel.value;
    texel.x = 1 / this.front.mapSize;
    texel.y = this.front.texelWorld;
    u.uShadowBias.value.x = (0.6 * this.metre + 0.35 * this.front.texelWorld) / this.front.depthRange;
    u.uShadowSoft.value.x = (10 * this.metre) / this.front.depthRange;
    this.stats.maps++;
  }

  private renderNear(renderer: THREE.WebGLRenderer, scene: THREE.Scene, frame: ShadowFrame): void {
    const u = this.uniforms;
    if (!frame.focus) {
      // A map not drawn since it was made has no texture on the GPU: bind one that is.
      u.uShadowMapNear.value = u.uShadowMap.value;
      u.uShadowNearOn.value = 0;
      return;
    }
    const k = this.metre;
    const wide = this.settings.wide * k;
    const sharp = SHARP * k;
    const reach = REACH * k;
    const near = this.near;
    const light = u.uKeyDir.value;
    // Only what lies ahead of the camera is seen: push the squares that way.
    const depth = reach + 2 * wide;
    near.aimFocused(this.centre.copy(frame.focus).addScaledVector(frame.ahead, 0.3 * sharp), light, sharp, reach, depth);
    near.clear(renderer);
    this.choose?.(0, near.camera, reach);
    near.draw(renderer, scene, CASCADE_LAYER, 0, SHARP_LAYER);
    u.uShadowMatrixNear.value.copy(near.matrix);
    u.uShadowTexel.value.w = near.texelWorld;
    u.uShadowBias.value.z = (0.02 * k + 0.5 * near.texelWorld) / depth;
    near.aimFocused(this.centre.copy(frame.focus).addScaledVector(frame.ahead, 0.45 * wide), light, wide, reach, depth);
    this.choose?.(1, near.camera, reach);
    near.draw(renderer, scene, CASCADE_LAYER, 1, WIDE_LAYER);
    u.uShadowMatrixMid.value.copy(near.matrix);
    u.uShadowTexel.value.z = near.texelWorld;
    u.uShadowBias.value.y = (0.03 * k + 0.4 * near.texelWorld) / depth;
    u.uShadowNearTexel.value.set(0.5 / near.mapSize, 1 / near.mapSize);
    u.uShadowSoft.value.y = (10 * k) / depth;
    u.uShadowMapNear.value = near.texture;
    u.uShadowNearOn.value = 1;
  }

  /** The casters of the planet-wide map in slices of about the same number of triangles. */
  private gather(scene: THREE.Scene): void {
    const slices: Slice[] = [];
    const parted = this.parted;
    if (parted) for (let i = 0; i < parted.parts; i++) slices.push({ objects: [parted.mesh], part: { caster: parted, index: i } });
    let open: Slice | null = null;
    let load = 0;
    let casters = 0;
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || o === parted?.mesh || !o.layers.isEnabled(SHADOW_LAYER)) return;
      const g = mesh.geometry;
      const n = (((g.index ? g.index.count : g.attributes.position?.count) ?? 0) / 3) * ((mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).count : 1);
      if (n === 0) return;
      casters++;
      if (!open || load + n > SLICE_TRIANGLES || open.objects.length >= 24) {
        open = { objects: [], part: null };
        slices.push(open);
        load = 0;
      }
      open.objects.push(o);
      load += n;
    });
    this.slices = slices;
    this.stats.casters = casters;
  }

  /** Bytes on the GPU: 16-bit depth and the 8-bit colour the target must have. */
  get bytes(): number {
    return 2 * this.front.mapSize ** 2 * 3 + 2 * this.near.mapSize ** 2 * 3;
  }

  /** The angle between the planet-wide map in use and a light (radians), for tests and the harness. */
  lag(light: THREE.Vector3): number {
    return this.tmp.copy(this.frontDir).angleTo(light);
  }

  dispose(): void {
    this.front.dispose();
    this.back.dispose();
    this.near.dispose();
  }
}

/** Half the sharp square, metres: the car, its arms and the wall beside it. */
const SHARP = 22;
/** How far towards the light the squares reach for casters (m): the Needle's shadow at sunset. */
const REACH = 700;
