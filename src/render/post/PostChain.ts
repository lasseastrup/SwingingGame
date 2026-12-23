/**
 * The picture, from the scene to the canvas.
 *
 *  1. **Clouds** at a fraction of the size, when the camera is under them: the sky dome shows them.
 *  2. **The scene**: linear HDR, multisampled, with its depth; the sky dome is drawn in it, last of the
 *     opaque things (`../sky/dome.ts`).
 *  3. **Clouds** again instead of (1) when the camera is among or above them: they need the depth.
 *  4. **Screen light** at half size: contact shadows and the sun's beams, and the blur that evens them.
 *  5. **Wet** at half size: reflections, while anything is wet.
 *  6. **Composite**: all that, the haze and the fog put together, and exposed.
 *  7. **Bokeh** at half size, while something is to be out of focus.
 *  8. **Bloom**: a handful of ever smaller pictures.
 *  9. **Film**: motion blur, focus, bloom, curve, grade, lens; onto the canvas.
 *
 * What a tier leaves out is not drawn, what the look does not ask for is not drawn, and nothing is
 * compiled when either changes: every program is made once, in `precompile`.
 *
 * On the tile-based GPUs of phones every change of target costs its memory traffic. So: the scene in one
 * go with its multisamples thrown away as soon as they are resolved, the half-size work in 8-bit
 * targets where it can be, and small pictures for everything soft.
 */
import * as THREE from 'three';
import type { Grade } from '../grade';
import type { LookGlide } from '../look';
import type { GameQuality } from '../quality';
import type { LightUniforms } from '../shaders/light';
import { CLOUD_BASE, CLOUD_BASE_FAR, CLOUD_DEPTH, CLOUD_DEPTH_FAR, cloudMaterial, type CloudUniforms } from '../sky/clouds';
import { SkyDome } from '../sky/dome';
import { Bloom } from './bloom';
import { bokehMaterial, type BokehUniforms } from './bokeh';
import { compositeMaterial, type CompositeUniforms } from './composite';
import { FILTERS, filmMaterials, type FilmUniforms } from './film';
import { ScreenPass, renderTarget } from './pass';
import { rayUniforms, updateRays, type RayUniforms } from './rays';
import type { Shutter } from './shutter';
import { blurMaterial, contactMaterial, type BlurUniforms, type ContactUniforms } from './screenLight';
import { wetMaterial, type WetUniforms } from './wet';

/** What this frame's picture is made with, beside the scene itself. */
export interface ChainFrame {
  look: LookGlide;
  grade: Grade;
  /** Seconds, for grain, tape and drifting noise. */
  time: number;
  /** The camera's height over the city's ground (metres), and metres in world units. */
  altitude: number;
  /** 0 down in the air … 1 out in space. */
  space: number;
  /** Whether there is anything near enough to touch anything: not so in orbit. */
  close: boolean;
  metre: number;
  /** How far into the view the hero is (world units), or 0 when nobody is there: motion blur leaves it sharp. */
  subject: number;
  /** Where the hero is (world units) and how large a ball it is to the light round it; size 0: nobody there. */
  hero: THREE.Vector3;
  heroSize: number;
  /** Where the view was a moment ago, and how much of the way from there to here is in the picture. */
  shutter: Shutter;
  /** Whether the street's beams are worth looking for: a key light that casts shadows. */
  beams: boolean;
  /** No motion blur in this one: a photograph. */
  still: boolean;
}

/** How far round the hero's middle motion blur leaves everything sharp (metres). */
const HERO_REACH = 1.9;

export class PostChain {
  readonly rays: RayUniforms = rayUniforms();
  readonly dome: SkyDome;
  /** The scene's target; anything drawn in the scene is compiled for it. */
  readonly scene: THREE.WebGLRenderTarget;
  /** What the last frame drew, for the harness: passes by name with their pixels. */
  readonly passes: Record<string, number> = {};
  /** For measurements: called after every pass with its name. */
  onPass: ((name: string) => void) | null = null;

  /** Haze per metre at the ground and its height (m), fog per metre and its height: set before `render`. */
  readonly haze: THREE.Vector4;

  private readonly screen = new ScreenPass();
  private readonly airOver: THREE.IUniform<THREE.Vector2>;
  private readonly focus: THREE.IUniform<THREE.Vector4> = { value: new THREE.Vector4(0.02, 0.01, 0, 0) };

  private readonly clouds: { material: THREE.ShaderMaterial; uniforms: CloudUniforms };
  private readonly contact: { material: THREE.ShaderMaterial; uniforms: ContactUniforms };
  private readonly blur: { material: THREE.ShaderMaterial; uniforms: BlurUniforms };
  private readonly wet: { material: THREE.ShaderMaterial; uniforms: WetUniforms };
  private readonly composite: { material: THREE.ShaderMaterial; uniforms: CompositeUniforms };
  private readonly bokeh: { material: THREE.ShaderMaterial; uniforms: BokehUniforms };
  private readonly film: { plain: THREE.ShaderMaterial; filters: THREE.ShaderMaterial; uniforms: FilmUniforms };
  private readonly bloom: Bloom;

  private readonly cloudRT = renderTarget('clouds');
  /** How many times the tier's size a side the clouds are drawn at: 1 in the air … 2 from space. */
  private cloudsBy = 1;
  private readonly litRT: THREE.WebGLRenderTarget;
  private readonly litBlurRT: THREE.WebGLRenderTarget;
  private readonly wetRT = renderTarget('wet');
  private readonly pictureRT = renderTarget('picture');
  private readonly softRT = renderTarget('bokeh');
  private readonly tmp = new THREE.Vector3();
  private width = 1;
  private height = 1;
  private upscale = 1;

  constructor(
    renderer: THREE.WebGLRenderer,
    private readonly light: LightUniforms,
    private quality: GameQuality,
  ) {
    const defines = { SUN_SHADOWS: 1 };
    this.dome = new SkyDome(light, this.rays, this.screen.triangle, defines);
    this.airOver = this.dome.uniforms.uAirOver;
    this.clouds = cloudMaterial(light, this.rays, this.dome.uniforms, defines);
    this.contact = contactMaterial(light, this.rays, defines);
    this.blur = blurMaterial(this.rays);
    this.wet = wetMaterial(light, this.rays, defines);
    this.composite = compositeMaterial(light, this.rays, this.airOver, defines);
    this.haze = this.composite.uniforms.uHaze.value;
    this.bokeh = bokehMaterial(this.rays, this.focus);
    this.film = filmMaterials(this.rays, this.focus);
    // 11-bit floats are half the traffic, and bloom needs no more; iOS cannot draw into them.
    const packed = renderer.extensions.has('EXT_color_buffer_float');
    this.bloom = new Bloom(this.rays, packed ? { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } : { type: THREE.HalfFloatType, format: THREE.RGBAFormat });

    this.scene = this.sceneTarget(quality.planet.msaa);
    this.litRT = nearest(renderTarget('screen-light', THREE.UnsignedByteType));
    this.litBlurRT = nearest(renderTarget('screen-light-even', THREE.UnsignedByteType));
    this.wire();
  }

  private sceneTarget(samples: number): THREE.WebGLRenderTarget {
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthTexture, depthBuffer: true, stencilBuffer: false });
    rt.texture.name = 'scene';
    return rt;
  }

  /** Point every pass at what it reads (targets keep their textures for life). */
  private wire(): void {
    const color = this.scene.texture;
    const depth = this.scene.depthTexture;
    this.dome.uniforms.uClouds.value = this.cloudRT.texture;
    this.clouds.uniforms.uDepth.value = depth;
    this.contact.uniforms.uDepth.value = depth;
    this.blur.uniforms.uSource.value = this.litRT.texture;
    this.wet.uniforms.uScene.value = color;
    this.wet.uniforms.uDepth.value = depth;
    const c = this.composite.uniforms;
    c.uScene.value = color;
    c.uDepth.value = depth;
    c.uLit.value = this.litBlurRT.texture;
    c.uWet.value = this.wetRT.texture;
    c.uClouds.value = this.cloudRT.texture;
    this.bokeh.uniforms.uSource.value = this.pictureRT.texture;
    this.bokeh.uniforms.uDepth.value = depth;
    const f = this.film.uniforms;
    f.uPicture.value = this.pictureRT.texture;
    f.uDepth.value = depth;
    f.uSoft.value = this.softRT.texture;
  }

  setQuality(q: GameQuality): void {
    const samples = q.planet.msaa;
    if (samples !== this.scene.samples) {
      // Give the old renderbuffers back; the target makes new ones at its next use.
      this.scene.dispose();
      this.scene.samples = samples;
    }
    this.quality = q;
    this.sizeTargets();
  }

  /** @param upscale how many of the screen's pixels one of ours covers, a side. */
  setSize(width: number, height: number, upscale = 1): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.upscale = upscale;
    this.sizeTargets();
  }

  private sizeTargets(): void {
    const w = this.width, h = this.height, q = this.quality;
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    this.scene.setSize(w, h);
    // Three.js tells the depth texture its new size only when the scene's target is next set up. The clouds
    // are drawn before that and have this texture bound: it would be allocated for good at its old size, the
    // scene's framebuffer would never be complete again, and the picture would stay black.
    const depth = this.scene.depthTexture!.image as { width: number; height: number };
    depth.width = w;
    depth.height = h;
    this.pictureRT.setSize(w, h);
    // What a tier (or the weather, or the lens) does not use stays a single pixel until it does.
    const lit = q.contact.slices > 0 || q.beams > 0;
    this.litRT.setSize(lit ? hw : 1, lit ? hh : 1);
    this.litBlurRT.setSize(lit ? hw : 1, lit ? hh : 1);
    this.sizeClouds();
    if (this.wetRT.width > 1) this.wetRT.setSize(hw, hh);
    if (this.softRT.width > 1) this.softRT.setSize(hw, hh);
    this.bloom.setSize(w, h, q.bloom ? 6 : 0);

    this.contact.uniforms.uTexel.value.set(1 / w, 1 / h, 1 / hw, 1 / hh);
    this.contact.uniforms.uContact.value.set(q.contact.slices, q.contact.steps, 3.6, 1.7);
    this.blur.uniforms.uTexel.value.set(1 / hw, 1 / hh);
    this.composite.uniforms.uLitTexel.value.set(1 / hw, 1 / hh, hw, hh);
    this.wet.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.wet.uniforms.uSteps.value = q.wetSteps;
    this.bokeh.uniforms.uTaps.value = q.bokehTaps;
    this.film.uniforms.uSize.value.set(w, h, 1 / w, 1 / h);
  }

  /**
   * From space the clouds are small, and with the planet they fill less than a third of the picture: twice
   * the size a side there means about as many rays as a whole sky of them does from the street. On the way
   * down it goes in quarters, so that nobody sees them turn soft.
   */
  private sizeClouds(): void {
    const scale = Math.min(1, this.quality.clouds.scale * this.cloudsBy);
    const w = Math.max(1, Math.round(this.width * scale)), h = Math.max(1, Math.round(this.height * scale));
    this.cloudRT.setSize(w, h);
    this.dome.uniforms.uCloudTexel.value.set(1 / w, 1 / h);
    this.composite.uniforms.uCloudsOver.value.set(0, 1 / w, 1 / h, 0);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, f: ChainFrame): void {
    const q = this.quality;
    const look = f.look;
    const screen = this.screen;
    updateRays(this.rays, camera, true);
    this.rays.uViewProjLast.value.copy(f.shutter.last);
    const w = this.width, h = this.height;
    for (const k in this.passes) this.passes[k] = 0;

    // --- Clouds under the open sky -------------------------------------------------------------
    const over = f.altitude > CLOUD_BASE - 25;
    const by = 1 + Math.round(f.space * 4) / 4;
    if (by !== this.cloudsBy) {
      this.cloudsBy = by;
      this.sizeClouds();
    }
    const cu = this.clouds.uniforms;
    const ground = this.light.uAirGround.value;
    const base = CLOUD_BASE + (CLOUD_BASE_FAR - CLOUD_BASE) * f.space;
    cu.uShell.value.x = ground + base * f.metre;
    cu.uShell.value.y = ground + (base + CLOUD_DEPTH + (CLOUD_DEPTH_FAR - CLOUD_DEPTH) * f.space) * f.metre;
    cu.uShell.value.w = q.clouds.steps;
    this.dome.uniforms.uCloudsOn.value = over ? 0 : 1;
    if (!over) {
      cu.uUseDepth.value = 0;
      this.pass(renderer, 'clouds', this.clouds.material, this.cloudRT);
    }

    // --- The scene -----------------------------------------------------------------------------
    const p = camera.projectionMatrix.elements;
    this.dome.uniforms.uPixel.value = 2 / (p[5] * h);
    renderer.setRenderTarget(this.scene);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
    this.discardSamples(renderer);
    this.note('scene', w * h);

    // --- Clouds round us or below ---------------------------------------------------------------
    if (over) {
      cu.uUseDepth.value = 1;
      this.pass(renderer, 'clouds', this.clouds.material, this.cloudRT);
    }

    // --- Contact shadows and beams ---------------------------------------------------------------
    const cm = this.composite.uniforms;
    const contact = q.contact.slices > 0 && f.close;
    const beams = q.beams > 0 && f.close && f.beams;
    if (contact || beams) {
      const u = this.contact.uniforms;
      u.uContact.value.x = contact ? q.contact.slices : 0;
      u.uShafts.value.set(q.beams, 230, beams ? 1 : 0, 0);
      u.uToView.value.setFromMatrix4(camera.matrixWorldInverse);
      u.uFocal.value = (p[5] * (h >> 1)) / 2;
      const hero = u.uHero.value;
      this.tmp.copy(f.hero).applyMatrix4(camera.matrixWorldInverse);
      hero.set(this.tmp.x, this.tmp.y, this.tmp.z, f.heroSize);
      this.pass(renderer, 'screen light', this.contact.material, this.litRT);
      this.pass(renderer, 'even', this.blur.material, this.litBlurRT);
    }
    cm.uLitOn.value.set(contact ? 1 : 0, beams ? 1 : 0);

    // --- Wet ------------------------------------------------------------------------------------
    const wet = look.wet > 0.02 && f.close && f.space < 1;
    if (wet) {
      if (this.wetRT.width === 1) this.wetRT.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
      this.pass(renderer, 'wet', this.wet.material, this.wetRT);
    }
    cm.uWetOn.value = wet ? 1 : 0;

    // --- The air, and the exposure ----------------------------------------------------------------
    cm.uCloudsOver.value.x = over ? 1 : 0;
    cm.uCloudsOver.value.w = cu.uShell.value.x;
    cm.uExposure.value = f.grade.exposure * look.exposure;
    this.pass(renderer, 'composite', this.composite.material, this.pictureRT);

    // --- Focus ------------------------------------------------------------------------------------
    const toy = look.filter === 'toy';
    const blur = toy ? Math.max(look.blur, 0.85) : look.blur;
    this.focus.value.set(Math.max(look.focus, 0.2) * f.metre, Math.max(look.focusRange, 0.1) * f.metre, blur, toy ? 1 : 0);
    if (blur > 0) {
      if (this.softRT.width === 1) this.softRT.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
      // The largest disc: a fortieth of the picture's height.
      this.bokeh.uniforms.uStep.value.set((0.026 * h) / w, 0.026);
      this.pass(renderer, 'bokeh', this.bokeh.material, this.softRT);
    }

    // --- Bloom ------------------------------------------------------------------------------------
    const fu = this.film.uniforms;
    const glow = q.bloom ? f.grade.bloom * look.bloom : 0;
    if (glow > 0) {
      this.bloom.render(renderer, screen, this.pictureRT);
      this.note('bloom', this.bloom.pixels * 2);
    }
    fu.uGlow.value = this.bloom.texture;
    fu.uBloom.value = glow;

    // --- Film -------------------------------------------------------------------------------------
    fu.uTime.value = f.time % 100;
    const open = f.still || q.motionTaps === 0 ? 0 : f.shutter.open(look.motionBlur);
    fu.uMotion.value.set(open, f.subject > 0 ? f.subject : 0, 2.5 * f.metre, q.motionTaps);
    // The hero is a car and what it holds: about this far round its middle.
    const body = f.subject > 0 && f.heroSize > 0 ? HERO_REACH * f.metre : 0;
    this.tmp.copy(f.hero).sub(camera.position);
    fu.uSubject.value.set(this.tmp.x, this.tmp.y, this.tmp.z, body);
    if (body > 0) {
      this.tmp.copy(f.hero).project(camera);
      fu.uDisc.value.set(this.tmp.x * 0.5 + 0.5, this.tmp.y * 0.5 + 0.5, (0.75 * p[5] * body) / f.subject);
    }
    const g = f.grade;
    fu.uLift.value.set(g.lift[0], g.lift[1], g.lift[2]);
    fu.uGamma.value.set(g.gamma[0], g.gamma[1], g.gamma[2]);
    fu.uGain.value.set(g.gain[0], g.gain[1], g.gain[2]);
    fu.uShadowTone.value.set(g.shadow[0], g.shadow[1], g.shadow[2]);
    fu.uLightTone.value.set(g.light[0], g.light[1], g.light[2]);
    fu.uTone.value.set(g.split, g.saturation * look.saturation, g.contrast * look.contrast, look.warmth);
    // Pixels the browser scales up are sharpened first, as much as they are going to be softened.
    fu.uLens.value.set(look.vignette, look.grain, look.fringe, Math.min(1, Math.max(0, (this.upscale - 1) * 1.1)));
    const filter = FILTERS.indexOf(look.filter);
    fu.uFilter.value = Math.max(0, filter);
    this.pass(renderer, 'film', filter > 0 ? this.film.filters : this.film.plain, null);
    this.note('film', w * h);
  }

  private pass(renderer: THREE.WebGLRenderer, name: string, material: THREE.Material, target: THREE.WebGLRenderTarget | null): void {
    this.screen.draw(renderer, material, target);
    if (target) this.note(name, target.width * target.height);
  }

  private note(name: string, pixels: number): void {
    this.passes[name] = pixels;
    this.onPass?.(name);
  }

  /** The scene's multisamples are resolved: tell a tile-based GPU not to write them out to memory. */
  private discardSamples(renderer: THREE.WebGLRenderer): void {
    if (this.scene.samples === 0) return;
    const fb = (renderer.properties.get(this.scene) as { __webglMultisampledFramebuffer?: WebGLFramebuffer }).__webglMultisampledFramebuffer;
    if (!fb) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const state = renderer.state as unknown as { bindFramebuffer(target: number, fb: WebGLFramebuffer | null): boolean };
    state.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, DISCARD(gl));
    state.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Compile every pass (whether this tier draws it or not); returns their programs, to wait for. */
  precompile(renderer: THREE.WebGLRenderer): unknown[] {
    const before = renderer.getRenderTarget();
    const programs: unknown[] = [];
    const make = (material: THREE.Material, target: THREE.WebGLRenderTarget | null) => {
      renderer.setRenderTarget(target);
      const mesh = this.screen.scene.children[0] as THREE.Mesh;
      mesh.material = material;
      renderer.compile(this.screen.scene, this.screen.camera);
      programs.push((renderer.properties.get(material) as { currentProgram?: unknown }).currentProgram);
    };
    try {
      for (const m of [this.clouds, this.contact, this.blur, this.wet, this.composite, this.bokeh]) make(m.material, this.pictureRT);
      make(this.bloom.down, this.pictureRT);
      make(this.bloom.up, this.pictureRT);
      make(this.film.plain, null);
      make(this.film.filters, null);
    } finally {
      renderer.setRenderTarget(before);
    }
    return programs;
  }

  /** Bytes of the chain's targets on the GPU, multisamples included. */
  get bytes(): number {
    const px = (rt: THREE.WebGLRenderTarget, bytes: number) => rt.width * rt.height * bytes;
    const samples = this.scene.samples;
    let n = px(this.scene, 8 + 4) * (samples > 1 ? samples + 1 : 1);
    n += px(this.pictureRT, 8) + px(this.softRT, 8) + px(this.wetRT, 8) + px(this.cloudRT, 8);
    n += px(this.litRT, 4) + px(this.litBlurRT, 4);
    return n + this.bloom.bytes;
  }

  dispose(): void {
    this.scene.depthTexture?.dispose();
    for (const rt of [this.scene, this.cloudRT, this.litRT, this.litBlurRT, this.wetRT, this.pictureRT, this.softRT]) rt.dispose();
    for (const m of [this.clouds, this.contact, this.blur, this.wet, this.composite, this.bokeh]) m.material.dispose();
    this.film.plain.dispose();
    this.film.filters.dispose();
    this.bloom.dispose();
    this.dome.dispose();
    this.screen.dispose();
  }
}

let discard: number[] | null = null;
function DISCARD(gl: WebGL2RenderingContext): number[] {
  return (discard ??= [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
}

/** Two bytes of depth do not mix: read such a target texel by texel. */
function nearest(rt: THREE.WebGLRenderTarget): THREE.WebGLRenderTarget {
  rt.texture.minFilter = rt.texture.magFilter = THREE.NearestFilter;
  return rt;
}
