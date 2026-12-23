/**
 * One pixel of the scene that is not a number comes out of the glow as a black square over the whole
 * screen (src/render/shaders/sane.ts says how). A new shader can bring it back without anybody seeing it:
 * the renderer that the pictures are checked with loses such pixels on the way, and not every graphics
 * card does. So the sources themselves are asked.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createLitMaterial, setPlanetLighting } from '../../src/render/litMaterial';

const SRC = fileURLToPath(new URL('../../src', import.meta.url));
const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((f) => f.replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.ts') && !f.startsWith('sandbox/'))
  .map((file) => ({ file, text: readFileSync(join(SRC, file), 'utf8') }));

/** What makes a picture of a picture: it reads what has been asked already, or writes into bytes, where every value is a number. */
const LATER: Record<string, string> = {
  'render/post/bloom.ts': 'reads the composite',
  'render/post/bokeh.ts': 'reads the composite',
  'render/post/film.ts': 'reads the composite, and writes the canvas',
  'render/post/screenLight.ts': 'writes bytes',
  'studio/picture.ts': 'its lens reads its own first step, which asks',
};

/** What a shader's last line writes, by file. */
function outputs(): { file: string; value: string }[] {
  return sources.flatMap(({ file, text }) => [...text.matchAll(/(?<![`'*/].*)\bgl_FragColor\s*=(?!=)\s*([^;]+);/g)].map((m) => ({ file, value: m[1].trim() })));
}

describe('no pixel that is not a number', () => {
  it('gets into the scene: every shader that draws there asks what it has made', () => {
    const all = outputs();
    // (It would find nothing wrong if it found nothing.)
    expect(all.length).toBeGreaterThan(25);
    const plain = /^vec4\([\d.,\s]+\)$/;
    const bare = all.filter(({ file, value }) => !(file in LATER) && !plain.test(value) && !/^sane\(.*\)$/s.test(value));
    expect(bare).toEqual([]);
    // Nor does the list of what need not ask outlive what it lists.
    expect(Object.keys(LATER).filter((f) => !all.some((o) => o.file === f))).toEqual([]);
  });

  it('comes from what three.js lights for us either: the guard comes after whatever a caller put in', () => {
    setPlanetLighting({ uniforms: {}, defines: { SUN_STEPS: 4, SUN_SHADOWS: 1 } });
    const m = createLitMaterial({ name: 'guarded' });
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb *= 2.0; // caller\n#include <tonemapping_fragment>');
    };
    const { vertexShader, fragmentShader } = THREE.ShaderLib.lambert;
    const shader = { vertexShader, fragmentShader, uniforms: {}, defines: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
    (m as THREE.Material).onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    setPlanetLighting(null);
    const f = shader.fragmentShader;
    expect(f).toContain('vec4 sane(vec4 c)');
    expect(f.indexOf('gl_FragColor = sane(gl_FragColor);')).toBeGreaterThan(f.indexOf('// caller'));
    expect(f.indexOf('gl_FragColor = sane(gl_FragColor);')).toBeLessThan(f.indexOf('#include <tonemapping_fragment>'));
  });

  it('comes from a stock material: those have no guard, so the game draws with none of them', () => {
    // (The vendored road generator can show itself on its own, and does so in its sandbox; a depth pass has no colour.)
    const own = sources.filter(({ file }) => !file.startsWith('vendor/roads/') && file !== 'vendor/tinyplanet/render/SunShadow.ts' && file !== 'studio/surface.ts');
    const stock = /new (?:THREE\.)?(?:Mesh(?:Basic|Standard|Physical|Lambert|Phong|Toon|Normal|Matcap)|Points|LineBasic|LineDashed|Sprite|Shadow)Material\b/;
    expect(own.filter(({ text }) => stock.test(text)).map(({ file }) => file)).toEqual([]);
  });
});

it('nobody tells the GPU to forget a picture: in some browsers that is what flashes', () => {
  // WebKit bug 280799 (Safari 18): see the note in src/render/post/PostChain.ts.
  expect(sources.filter(({ text }) => /\binvalidate(?:Sub)?Framebuffer\b/.test(text)).map(({ file }) => file)).toEqual([]);
});
