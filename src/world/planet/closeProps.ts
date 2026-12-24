/**
 * The countryside's trees as one drives through them (`../closeTrees.ts`): Tiny Planet's own material for
 * its props (vendor render/materials/props.ts), light and wind and all, with what a tree up close can do
 * besides: lean and shiver, open round the car, and thin out where it would hide it. Spliced in here
 * rather than written there, so that the thousands of others pay nothing for it.
 */
import * as THREE from 'three';
import { OPEN_GLSL, SIGHT } from '../closeTrees';
import { groundTexture } from '../roads/view';
import { PART } from '../../vendor/tinyplanet/render/propGeometry';

/** How far the top of a tree one unit tall goes when it is pushed over as far as one goes. */
const LEAN = 0.32;

export function closePropMaterial(base: THREE.ShaderMaterial): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'PropCloseMaterial',
    // The very same uniforms, so the hour and the weather are the same as for the trees behind it.
    uniforms: { ...base.uniforms, ...SIGHT, uGround: groundTexture() },
    defines: { ...base.defines },
    vertexShader: splice(base.vertexShader, [
      ['void main() {', `
attribute vec4 aBend;
uniform float uMetre;
uniform vec3 uHero;
varying vec3 vAt;
varying vec3 vLeafAt;

void main() {`],
      // (All that was before this is light, and it is lit where it hangs when the tree stands still: what casts its
      // shadow does not lean, and behind that a tree pushed away from the sun would be as dark as a cellar.)
      ['  gl_Position = projectionMatrix * viewMatrix * wp;', `
  // Rocking: it bends like a rod held at its foot, and what leans comes down a little.
  vec2 lean = aBend.xy * ${LEAN};
  float rod = pos.y * pos.y;
  pos.xz += lean * rod;
  pos.y -= dot(lean, lean) * rod * 0.5;
  float leaves = step(0.5, aPart) * step(aPart, 1.5) * step(0.01, aSway);
  float size = length(instanceMatrix[0].xyz), metres = size / uMetre;
  pos += leaves * aBend.z * 0.085 / metres * sin(uTime * vec3(31.0, 26.0, 35.0) + position.yzx * vec3(41.0, 33.0, 47.0));
  // Open round the car: what would be in it is pushed out of it, and what is behind that a little less, so nothing folds.
  vec3 off = pos - (uHero * uMetre - instanceMatrix[3].xyz) * mat3(instanceMatrix) / (size * size);
  pos += leaves * off * 1.15 * exp(-0.42 * metres * metres * dot(off, off));
  vAt = (instanceMatrix * vec4(pos, 1.0)).xyz / uMetre;
  vLeafAt = position * metres;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(pos, 1.0);`],
    ]),
    fragmentShader: splice(base.fragmentShader, [
      ['void main() {', `
uniform sampler2D uGround;
varying vec3 vAt;
varying vec3 vLeafAt;
${OPEN_GLSL}
void main() {
  // With the edge the city's trees have, single leaves standing in it. (Coconuts go with the leaves, or a palm's heart hides the car.)
  vec4 l1 = texture2D(uGround, vec2(vLeafAt.x + vLeafAt.z * 0.6, vLeafAt.y) * 0.21);
  vec4 l2 = texture2D(uGround, vec2(vLeafAt.z - vLeafAt.x * 0.6, vLeafAt.y) * 0.19 + 0.5);
  if (openAt(vAt, 1.0 - step(0.5, abs(vPart - ${PART.trunk}.0))) > 0.12 + 0.25 * (l1.g + l2.g) + 0.45 * (l1.a + l2.a)) discard;
`],
    ]),
  });
}

/** Each of these once, or the shader it is spliced into is no longer the one it was written for. */
function splice(shader: string, pairs: readonly (readonly [find: string, put: string])[]): string {
  for (const [find, put] of pairs) {
    if (shader.split(find).length !== 2) throw new Error(`closeProps: the props' shader has no single "${find.trim()}"`);
    shader = shader.replace(find, () => put);
  }
  return shader;
}
