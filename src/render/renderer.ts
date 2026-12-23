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
  renderer.setPixelRatio(pixelRatioFor(quality));
  // The canvas fills its container by CSS and the drawing buffer follows the container's measured
  // size (GameApp.resize): a size measured too early can never leave the canvas a different shape
  // from the screen.
  renderer.setSize(container.clientWidth, container.clientHeight, false);
  Object.assign(renderer.domElement.style, { display: 'block', width: '100%', height: '100%' });
  container.appendChild(renderer.domElement);
  return renderer;
}
