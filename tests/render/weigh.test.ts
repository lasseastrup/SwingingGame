/** The guess at how long a shader is for Microsoft's compiler (tools/shaders/weigh.mjs), on shaders one can count oneself. */
import { describe, expect, it } from 'vitest';
import { expand, weigh } from '../../tools/shaders/weigh.mjs';

const shader = (rest: string) => `#version 300 es\nprecision highp float;\nin vec2 vUv;\nout vec4 colour;\n${rest}`;
/** What a function comes to by itself, and how often it is written out. */
const part = (glsl: string, name: string) => weigh(shader(glsl)).parts.find((p) => p.name === name);

describe('the weight of a shader', () => {
  const noise = 'float h(vec2 p) { return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); }\nfloat n(vec2 p) { return h(p) + h(p + 1.0) + h(p + 2.0) + h(p + 3.0); }\n';

  it('grows with every call, however deep: a compiler that knows no functions writes them all out', () => {
    const once = shader(`${noise}void main() { colour = vec4(n(vUv)); }`);
    const thrice = shader(`${noise}float paint(vec2 p) { return n(p) * n(p * 2.0) * n(p * 4.0); }\nvoid main() { colour = vec4(paint(vUv)); }`);
    expect(weigh(once).parts.find((p) => p.name === 'h')?.times).toBe(4);
    expect(weigh(thrice).parts.find((p) => p.name === 'h')?.times).toBe(12);
    expect(weigh(thrice).weight).toBeGreaterThan(2.5 * weigh(once).weight);
  });

  it('counts a loop once, which is left standing', () => {
    expect(part(`${noise}void main() { float a = 0.0; for (int i = 0; i < 64; i++) a += n(vUv * float(i)); colour = vec4(a); }`, 'n')?.times).toBe(1);
  });

  it('knows nothing of what nobody calls, nor of what is left out by an #if', () => {
    expect(part(`${noise}void main() { colour = vec4(0.0); }`, 'n')).toBeUndefined();
    const choice = `${noise}#define QUALITY 2\n#if QUALITY > 2 && defined(EXTRA)\n#define LOOK n(vUv) + n(vUv)\n#elif QUALITY == 2\n#define LOOK n(vUv)\n#else\n#define LOOK 0.0\n#endif\n`;
    expect(part(`${choice}void main() { colour = vec4(LOOK); }`, 'n')?.times).toBe(1);
    expect(part(`#define EXTRA\n${choice.replace('QUALITY 2', 'QUALITY 3')}void main() { colour = vec4(LOOK); }`, 'n')?.times).toBe(2);
  });

  it('writes macros out as well, with what they are given', () => {
    expect(expand('#define TWICE(x) ((x) + (x))\nfloat a = TWICE(TWICE(b));').join('')).toBe('floata=((((b)+(b)))+(((b)+(b))));');
    expect(part(`${noise}#define FOUR(f, p) (f(p) + f(p * 2.0) + f(p * 3.0) + f(p * 4.0))\nvoid main() { colour = vec4(FOUR(n, vUv)); }`, 'n')?.times).toBe(4);
  });

  it('tells functions of one name apart by what they are given', () => {
    const two = 'float f(float a) { return a; }\nfloat f(float a, float b) { return sin(a) * cos(b) + sin(b) * cos(a) + a / b; }\n';
    expect(weigh(shader(`${two}void main() { colour = vec4(f(vUv.x)); }`)).weight).toBeLessThan(weigh(shader(`${two}void main() { colour = vec4(f(vUv.x, vUv.y)); }`)).weight);
  });
});
