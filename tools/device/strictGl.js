/**
 * A graphics card that takes the shading language at its word, for `tools/shoot.mjs --init`. The software
 * renderer the harness draws with is kinder than the cards people have, and so hides a fault that shows
 * on theirs: it raises a negative number to a power as if it had no sign, and its `min` and `max` drop
 * what is not a number. Here the first is not a number, and `min`, `max`, `clamp` and `smoothstep` hand on
 * one they are given, as the language defines them: `min(x, y)` is "y if y < x, otherwise x". Nor is there
 * an answer to the other questions that the language leaves open: the arc cosine of more than one, the
 * direction of a point that is right here (`atan(0, 0)`), a `smoothstep` whose first edge is not the lower one.
 *
 * Nor to how something changes from this pixel to the next (`fwidth`, `dFdx`, `dFdy`) where the next one is not
 * asking: a card works on four pixels at once, and inside a branch, or a loop, that only some of them are in,
 * the others hold whatever was there before. What comes of it is another speck on every card, in every frame.
 * With `&lookups=1` the same goes for a texture that is asked there without a level (`texture2D`): how
 * coarse a level that takes is worked out in the same way. (SMOOTH has those without smaller copies: there it
 * is no matter.)
 *
 * With `&slivers=1` one pixel in 64 lies on a triangle that has no size for the card, as those do that are seen from the
 * very side: nothing changes from one pixel to the next there, and whoever divides by that, or asks which way it
 * points, has nothing.
 *
 * And it tells on whoever sends it something that is not a number, or endless: a uniform of a program, a
 * vertex, a matrix, a texel (`window.__strictGl.sent`, by what it was meant for).
 *
 * It has no pictures of 11-bit floats, as some phones do not: the glow is then made in 16-bit ones, which hand on
 * what is not a number. (The 11-bit ones can hold it too, and a graphics card's may; this renderer's lose it.)
 *
 * `&vertices=1` in the page's address draws nothing but what has a corner that is no place at all: one such
 * corner and a triangle can lie across the whole screen, for as long as it lasts. Every other corner is put out
 * of sight, and what is left is far brighter than anything in the game, so `invalid.mjs` finds it like the rest.
 * (`&vertices=far`: those too that are a hundred thousand planets away.)
 *
 * `&raw=1` takes the picture's own guard away (`src/render/shaders/sane.ts`), so that
 * what it keeps out can be seen, and mended where it is made.
 *
 * What it is for: one pixel of the scene that is not a number goes through the glow's ever smaller pictures
 * and comes out as a black square over most of the screen, for a frame. `tools/scripts/invalid.mjs` looks
 * for such pixels (and puts one there itself, to see that the picture survives it).
 */
(() => {
  const TYPES = ['float', 'vec2', 'vec3', 'vec4'];
  const SMOOTH = /\btexture(2D)?\s*\(\s*(?!uAir|uCityMap|uRoofMap|uBiomeLUT|uShadow)/g;
  const each = (make) => TYPES.map(make).join('\n');
  const parts = (type, one) => (type === 'float' ? one('') : `${type}(${['x', 'y', 'z', 'w'].slice(0, Number(type[3])).map((c) => one(`.${c}`)).join(', ')})`);
  // (Whole numbers go to the language's own.)
  const whole = (name, args) => ['int', 'uint', 'ivec2', 'ivec3', 'ivec4', 'uvec2'].map((t) => `${t} strict_${name}(${args.map((a) => `${t} ${a}`).join(', ')}) { return ${name}(${args.join(', ')}); }`).join('\n');
  const STRICT = `
float strictNaN() { return uintBitsToFloat(0x7fc00000u); }
bool strictBad(float x) { return (floatBitsToUint(x) & 0x7fffffffu) > 0x7f800000u; }
float strictPow1(float x, float y) { return x < 0.0 || (x == 0.0 && y <= 0.0) || strictBad(x) || strictBad(y) ? strictNaN() : pow(x, y); }
float strictLog1(float x) { return x < 0.0 || strictBad(x) ? strictNaN() : log(x); }
float strictLog21(float x) { return x < 0.0 || strictBad(x) ? strictNaN() : log2(x); }
float strictAcos1(float x) { return abs(x) > 1.0 || strictBad(x) ? strictNaN() : acos(x); }
float strictAsin1(float x) { return abs(x) > 1.0 || strictBad(x) ? strictNaN() : asin(x); }
float strictAtan21(float y, float x) { return (x == 0.0 && y == 0.0) || strictBad(x) || strictBad(y) ? strictNaN() : atan(y, x); }
float strictMin1(float x, float y) { return strictBad(x) ? x : strictBad(y) ? x : y < x ? y : x; }
float strictMax1(float x, float y) { return strictBad(x) ? x : strictBad(y) ? x : x < y ? y : x; }
float strictStep1(float a, float b, float x) { if (a >= b) return strictNaN(); float t = strictMin1(strictMax1((x - a) / (b - a), 0.0), 1.0); return t * t * (3.0 - 2.0 * t); }
${each((t) => `${t} strict_pow(${t} x, ${t} y) { return ${parts(t, (c) => `strictPow1(x${c}, y${c})`)}; }`)}
${each((t) => `${t} strict_log(${t} x) { return ${parts(t, (c) => `strictLog1(x${c})`)}; }`)}
${each((t) => `${t} strict_log2(${t} x) { return ${parts(t, (c) => `strictLog21(x${c})`)}; }`)}
${each((t) => `${t} strict_acos(${t} x) { return ${parts(t, (c) => `strictAcos1(x${c})`)}; }`)}
${each((t) => `${t} strict_asin(${t} x) { return ${parts(t, (c) => `strictAsin1(x${c})`)}; }`)}
${each((t) => `${t} strict_atan(${t} x) { return atan(x); }`)}
${each((t) => `${t} strict_atan(${t} y, ${t} x) { return ${parts(t, (c) => `strictAtan21(y${c}, x${c})`)}; }`)}
${each((t) => `${t} strict_min(${t} x, ${t} y) { return ${parts(t, (c) => `strictMin1(x${c}, y${c})`)}; }`)}
${each((t) => (t === 'float' ? '' : `${t} strict_min(${t} x, float y) { return strict_min(x, ${t}(y)); }`))}
${each((t) => `${t} strict_max(${t} x, ${t} y) { return ${parts(t, (c) => `strictMax1(x${c}, y${c})`)}; }`)}
${each((t) => (t === 'float' ? '' : `${t} strict_max(${t} x, float y) { return strict_max(x, ${t}(y)); }`))}
${each((t) => `${t} strict_clamp(${t} x, ${t} a, ${t} b) { return strict_min(strict_max(x, a), b); }`)}
${each((t) => (t === 'float' ? '' : `${t} strict_clamp(${t} x, float a, float b) { return strict_min(strict_max(x, ${t}(a)), ${t}(b)); }`))}
${each((t) => `${t} strict_smoothstep(${t} a, ${t} b, ${t} x) { return ${parts(t, (c) => `strictStep1(a${c}, b${c}, x${c})`)}; }`)}
${each((t) => (t === 'float' ? '' : `${t} strict_smoothstep(float a, float b, ${t} x) { return strict_smoothstep(${t}(a), ${t}(b), x); }`))}
${whole('min', ['x', 'y'])}
${whole('max', ['x', 'y'])}
${whole('clamp', ['x', 'a', 'b'])}
`;
  const asked = new URLSearchParams(location.search), raw = asked.has('raw'), vertices = asked.has('vertices'), lookups = asked.has('lookups'), slivers = asked.has('slivers');
  // Only for pixels. Who is not in a branch does not write there either, so a mark that everybody makes who is
  // here is missing next door where nobody is. (In a place that a compiler cannot know, or it knows better.)
  const NEIGHBOURS = `
float strictMark[3] = float[3](0.0, 0.0, 0.0);
bool strictAlone() {
  int k = int(gl_FragCoord.x) >> 14;
  strictMark[k] = 1.0;
  float here = strictMark[k];
  strictMark[k] = 0.0;
  return dFdx(here) != 0.0 || dFdy(here) != 0.0;
}
bool strictSliver() {
  uvec2 p = uvec2(gl_FragCoord.xy);
  uint h = (p.x * 1597334677u) ^ (p.y * 3812015801u);
  h = (h ^ (h >> 15)) * 2246822519u;
  return ${slivers} && ((h >> 13) & 63u) == 0u;
}
${['fwidth', 'dFdx', 'dFdy'].map((f) => each((t) => `${t} strict_${f}(${t} x) { return strictAlone() ? ${t}(strictNaN()) : strictSliver() ? ${t}(0.0) : ${f}(x); }`)).join('\n')}
${[['sampler2D', 'vec2'], ['samplerCube', 'vec3'], ['sampler3D', 'vec3'], ['sampler2DArray', 'vec3']].map(([s, at]) => `precision highp ${s};
vec4 strict_texture(${s} s, ${at} at) { return strictAlone() ? vec4(strictNaN()) : texture(s, at); }
vec4 strict_texture(${s} s, ${at} at, float bias) { return strictAlone() ? vec4(strictNaN()) : texture(s, at, bias); }`).join('\n')}
${[['sampler2DShadow', 'vec3'], ['samplerCubeShadow', 'vec4'], ['sampler2DArrayShadow', 'vec4']].map(([s, at]) => `precision highp ${s};
float strict_texture(${s} s, ${at} at) { return texture(s, at); }`).join('\n')}
`;
  const FAR = asked.get('vertices') === 'far' ? ' || any(greaterThan(abs(gl_Position), vec4(1e5)))' : '';
  const NOWHERE = `
void main() {
  strict_main();
  uvec4 e = floatBitsToUint(gl_Position) & uvec4(0x7f800000u);
  bool nowhere = any(equal(e, uvec4(0x7f800000u)))${FAR};
  float id = float(gl_VertexID);
  gl_Position = nowhere ? vec4(0.9 * sin(id * 1.7), 0.9 * cos(id * 2.3), 0.0, 1.0) : vec4(3.0, 3.0 * sin(id * 12.9898), 0.0, 1.0);
  gl_PointSize = 6.0;
}`;
  const gl2 = WebGL2RenderingContext.prototype;
  const { getExtension, getSupportedExtensions } = gl2;
  gl2.getExtension = function (name) {
    return name === 'EXT_color_buffer_float' ? null : getExtension.call(this, name);
  };
  gl2.getSupportedExtensions = function () {
    return getSupportedExtensions.call(this)?.filter((name) => name !== 'EXT_color_buffer_float') ?? null;
  };
  const own = gl2.shaderSource;
  gl2.shaderSource = function (shader, source) {
    if (/^\s*#version 300 es/.test(source) && /precision\s+highp\s+float/.test(source)) {
      // (Extensions are asked for before anything else.)
      const asks = [...source.matchAll(/^\s*#(version|extension).*$/gm)].pop();
      const at = asks.index + asks[0].length;
      // (A constant can only be made of the language's own functions.)
      const pixels = !/\bgl_Position\b/.test(source);
      const strict = source.slice(at).split('\n').map((l) => {
        if (/\bconst\b/.test(l) && !/\bconst in\b/.test(l)) return l;
        l = l.replace(/\b(pow|log2|log|acos|asin|atan|min|max|clamp|smoothstep)\s*\(/g, 'strict_$1(');
        if (pixels) l = l.replace(/\b(fwidth|dFdx|dFdy)\s*\(/g, 'strict_$1(');
        return pixels && lookups ? l.replace(SMOOTH, 'strict_texture(') : l;
      });
      source = `${source.slice(0, at)}\nprecision highp float;\nprecision highp int;\n${STRICT}${pixels ? NEIGHBOURS : ''}${strict.join('\n')}`;
    }
    if (vertices && /^\s*#version 300 es/.test(source)) {
      if (/\bgl_Position\b/.test(source)) source = source.replace(/void\s+main\s*\(\s*(void)?\s*\)/, 'void strict_main()') + NOWHERE;
      else {
        const out = /\bout\s+(?:highp\s+|mediump\s+|lowp\s+)?vec4\s+(\w+)/.exec(source);
        if (out) source = source.replace(/void\s+main\s*\(\s*(void)?\s*\)/, 'void strict_main()') + `\nvoid main() { ${out[1]} = vec4(5000.0, 0.0, 5000.0, 1.0); }`;
      }
    }
    if (raw) source = source.replace(/vec4 sane\(vec4 c\) \{/, 'vec4 sane(vec4 c) {\n  if (c.r == c.r || c.r != c.r) return c;');
    return own.call(this, shader, source);
  };

  const sent = new Map();
  const tell = (what, value) => {
    const t = sent.get(what);
    if (t) t.times++;
    else sent.set(what, { times: 1, value: String(value), from: (new Error().stack ?? '').split('\n').slice(3, 9).map((l) => l.trim().replace(/^at /, '').replace(/\(?https?:\/\/[^/]+/, '(')).join(' < ') });
  };
  const names = new WeakMap();
  const locate = gl2.getUniformLocation;
  gl2.getUniformLocation = function (program, name) {
    const l = locate.call(this, program, name);
    if (l) names.set(l, { name, program });
    return l;
  };
  /** A program by the first thing of its own that it draws with: three.js writes the material's name into it. */
  const programName = (gl, program) => {
    for (const s of gl.getAttachedShaders(program) ?? []) {
      const m = /#define SHADER_NAME (.*)/.exec(gl.getShaderSource(s) ?? '');
      if (m) return m[1];
    }
    return 'a program';
  };
  for (const kind of ['1f', '2f', '3f', '4f', '1fv', '2fv', '3fv', '4fv', 'Matrix2fv', 'Matrix3fv', 'Matrix4fv']) {
    const f = `uniform${kind}`, was = gl2[f];
    gl2[f] = function (location, ...args) {
      const list = kind.startsWith('Matrix') ? args[1] : kind.endsWith('v') ? args[0] : args;
      if (location && list) {
        for (let i = 0; i < list.length; i++) {
          if (Number.isFinite(list[i])) continue;
          const n = names.get(location);
          tell(`${n ? `${n.name} of ${programName(this, n.program)}` : f}`, Array.from(list).slice(0, 16).join(' '));
          break;
        }
      }
      return was.call(this, location, ...args);
    };
  }
  const check = (what, data) => {
    if (!(data instanceof Float32Array)) return;
    for (let i = 0; i < data.length; i++) {
      // (Faster than isFinite, and enough: a number less itself is nothing, unless it is none or endless.)
      if (data[i] - data[i] !== 0) {
        tell(what, `${data[i]} at ${i} of ${data.length}`);
        return;
      }
    }
  };
  const { bufferData, bufferSubData, texSubImage2D, texImage2D } = gl2;
  gl2.bufferData = function (target, data, ...rest) {
    check('a buffer, made', data);
    return bufferData.call(this, target, data, ...rest);
  };
  gl2.bufferSubData = function (target, offset, data, from = 0, count = 0, ...rest) {
    if (data instanceof Float32Array) check('a buffer, changed', count ? data.subarray(from, from + count) : data);
    return arguments.length > 3 ? bufferSubData.call(this, target, offset, data, from, count, ...rest) : bufferSubData.call(this, target, offset, data);
  };
  const checkTexels = (what, type, data) => {
    if (type === 0x140b && data instanceof Uint16Array) {
      for (let i = 0; i < data.length; i++) {
        if ((data[i] & 0x7c00) !== 0x7c00) continue;
        tell(what, `a half that is no number at ${i} of ${data.length}`);
        return;
      }
    } else check(what, data);
  };
  gl2.texSubImage2D = function (...a) {
    checkTexels('a texture, changed', a[7], a[8]);
    return texSubImage2D.apply(this, a);
  };
  gl2.texImage2D = function (...a) {
    checkTexels('a texture, made', a[7], a[8]);
    return texImage2D.apply(this, a);
  };
  window.__strictGl = { sent };
})();
