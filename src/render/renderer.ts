/**
 * The game's WebGL renderer (DESIGN §15.4 step 1, §15.7). Antialiasing happens in the post chain's
 * scene target (`post/PostChain.ts`: MSAA per tier), so the canvas itself has none; the film's curve and
 * the sRGB conversion happen in its last pass, the only draw to the canvas.
 */
import * as THREE from 'three';
import type { GameQuality } from './quality';

/** The pixel ratio a tier renders at on this screen: the device's, capped by the tier. */
export function pixelRatioFor(quality: GameQuality, devicePixelRatio = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1): number {
  return Math.max(quality.minPixelRatio, Math.min(devicePixelRatio, quality.maxPixelRatio));
}

/**
 * The pixel ratios a tier may render at a picture of this size (CSS pixels). Where the screen has more pixels than the
 * tier may draw it is as if it were a smaller one, and the browser makes up the difference.
 */
export function pixelRatiosFor(quality: GameQuality, view: { width: number; height: number }, devicePixelRatio?: number): { min: number; max: number } {
  const max = pixelRatioFor(quality, devicePixelRatio);
  const share = Math.min(1, Math.sqrt(quality.maxPixels / Math.max(1, view.width * view.height)) / max);
  return { min: Math.min(quality.minPixelRatio, max) * share, max: max * share };
}

export function createGameRenderer(container: HTMLElement, quality: GameQuality): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  renderer.setClearColor(0x000000, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(pixelRatiosFor(quality, { width: container.clientWidth, height: container.clientHeight }).max);
  // The canvas fills its container by CSS and the drawing buffer follows the container's measured
  // size (GameApp.resize): a size measured too early can never leave the canvas a different shape
  // from the screen.
  renderer.setSize(container.clientWidth, container.clientHeight, false);
  Object.assign(renderer.domElement.style, { display: 'block', width: '100%', height: '100%' });
  container.appendChild(renderer.domElement);
  return renderer;
}
