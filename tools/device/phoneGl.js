/**
 * A phone's WebGL, as far as it can be had without a phone: put into the page before anything else runs
 * (`tools/shoot.mjs --init tools/device/phoneGl.js`). The software GPU of the harness is generous: it
 * filters 32-bit textures, takes 32 samplers in a shader, and draws where a phone would draw black. This
 * says no where the least of the phones would (WebGL 2 promises no more than these numbers), answers the
 * page's questions about limits and extensions as such a phone does, and keeps the books: every breach
 * with the shader or the texture it is about, what lies in the GPU's memory, what is sent to it per frame.
 *
 *   window.__phoneGl.report()   what has been found so far (a frame ends when the canvas has been drawn to)
 *   window.__phoneGl.fresh()    forget the numbers per frame: another scene begins
 *
 * What it cannot show: how long anything takes, 16-bit arithmetic, and what a driver gets wrong.
 */
(() => {
  /** What WebGL 2 guarantees, and what iPhones and the cheaper Androids do not go much beyond. */
  const LEAST = {
    MAX_TEXTURE_SIZE: 4096,
    MAX_CUBE_MAP_TEXTURE_SIZE: 4096,
    MAX_RENDERBUFFER_SIZE: 4096,
    MAX_3D_TEXTURE_SIZE: 256,
    MAX_ARRAY_TEXTURE_LAYERS: 256,
    MAX_TEXTURE_IMAGE_UNITS: 16,
    MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16,
    MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32,
    MAX_VERTEX_ATTRIBS: 16,
    MAX_VARYING_VECTORS: 15,
    MAX_VERTEX_UNIFORM_VECTORS: 256,
    MAX_FRAGMENT_UNIFORM_VECTORS: 224,
    MAX_DRAW_BUFFERS: 4,
    MAX_COLOR_ATTACHMENTS: 4,
    MAX_SAMPLES: 4,
  };
  /** Extensions that every phone of the last years has. Anything else is not there. */
  const HAS = new Set([
    'EXT_color_buffer_float',
    'EXT_color_buffer_half_float',
    'EXT_texture_filter_anisotropic',
    'KHR_parallel_shader_compile',
    'WEBGL_lose_context',
    'WEBGL_debug_renderer_info',
    'WEBGL_debug_shaders',
    'WEBGL_compressed_texture_etc',
    'WEBGL_compressed_texture_astc',
  ]);
  const BYTES = {
    R8: 1, R8UI: 1, RG8: 2, RGB8: 4, SRGB8: 4, RGBA8: 4, SRGB8_ALPHA8: 4, RGB10_A2: 4, RGBA4: 2, RGB565: 2, RGB5_A1: 2,
    R16F: 2, RG16F: 4, RGB16F: 8, RGBA16F: 8, R32F: 4, RG32F: 8, RGB32F: 16, RGBA32F: 16, R11F_G11F_B10F: 4, RGB9_E5: 4,
    R32UI: 4, R32I: 4, RG32UI: 8, RGBA32UI: 16, RGBA32I: 16, RGBA8UI: 4, RGBA16UI: 8, R16UI: 2, RG16UI: 4,
    DEPTH_COMPONENT16: 2, DEPTH_COMPONENT24: 4, DEPTH_COMPONENT32F: 4, DEPTH24_STENCIL8: 4, DEPTH32F_STENCIL8: 8,
  };
  const FULL_FLOAT = new Set(['R32F', 'RG32F', 'RGB32F', 'RGBA32F']);
  const NOT_DRAWN_INTO = new Set([...FULL_FLOAT, 'RGB16F', 'RGB9_E5', 'SRGB8']);

  const troubles = new Map();
  const trouble = (what) => {
    const t = troubles.get(what);
    if (t) t.times++;
    else troubles.set(what, { times: 1 });
  };
  const programs = [];
  const contexts = [];
  const now = { draws: 0, buffers: 0, textures: 0, reads: 0, triangles: 0 };
  const frames = { n: 0, draws: 0, buffers: 0, textures: 0, reads: 0, triangles: 0, most: { draws: 0, buffers: 0, textures: 0, triangles: 0 } };

  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    const gl = getContext.call(this, type, ...rest);
    if (gl && type === 'webgl2' && !gl.__phone) wrap(gl);
    return gl;
  };

  function wrap(gl) {
    gl.__phone = true;
    const NAME = new Map();
    for (const k of Object.keys(BYTES)) if (gl[k] !== undefined) NAME.set(gl[k], k);
    const LIMIT = new Map(Object.entries(LEAST).map(([k, v]) => [gl[k], Math.min(v, gl.getParameter(gl[k]))]));
    const real = {};
    const on = (name, f) => {
      const own = gl[name];
      real[name] = own.bind(gl);
      gl[name] = function (...a) {
        return f.call(gl, own.bind(gl), ...a);
      };
    };
    // Kept by the object itself, so that what is thrown away does not count.
    const textures = new Map();
    const renderbuffers = new Map();
    const buffers = new Map();
    const sources = new Map();
    const shadersOf = new Map();
    const checked = new WeakSet();
    const unchecked = new Set();
    const bound = new Map();
    let unit = 0;
    let boundRenderbuffer = null;
    const boundBuffer = new Map();
    let boundPicture = null;
    contexts.push({ textures, renderbuffers, buffers, canvas: gl.canvas });

    on('getParameter', (f, p) => LIMIT.get(p) ?? f(p));
    on('getExtension', (f, name) => {
      if (!HAS.has(name)) return null;
      return f(name);
    });
    on('getSupportedExtensions', (f) => f().filter((n) => HAS.has(n)));

    // ---------------------------------------------------------------- shaders
    on('shaderSource', (f, s, src) => {
      sources.set(s, src);
      f(s, src);
    });
    on('attachShader', (f, p, s) => {
      f(p, s);
      if (!shadersOf.has(p)) shadersOf.set(p, []);
      shadersOf.get(p).push(s);
    });
    on('linkProgram', (f, p) => {
      f(p);
      unchecked.add(p);
    });
    on('useProgram', (f, p) => {
      f(p);
      if (p && unchecked.has(p) && !checked.has(p)) {
        checked.add(p);
        unchecked.delete(p);
        checkProgram(p);
      }
    });
    on('deleteProgram', (f, p) => {
      f(p);
      shadersOf.delete(p);
      unchecked.delete(p);
    });

    const SAMPLERS = new Set(['SAMPLER_2D', 'SAMPLER_3D', 'SAMPLER_CUBE', 'SAMPLER_2D_SHADOW', 'SAMPLER_2D_ARRAY', 'SAMPLER_2D_ARRAY_SHADOW', 'SAMPLER_CUBE_SHADOW', 'INT_SAMPLER_2D', 'UNSIGNED_INT_SAMPLER_2D', 'UNSIGNED_INT_SAMPLER_2D_ARRAY'].map((k) => gl[k]));
    const ROWS = new Map([
      [gl.FLOAT_MAT4, 4], [gl.FLOAT_MAT3, 3], [gl.FLOAT_MAT2, 2], [gl.FLOAT_MAT4x3, 4], [gl.FLOAT_MAT3x4, 3], [gl.FLOAT_MAT2x4, 2], [gl.FLOAT_MAT2x3, 2],
    ]);
    function checkProgram(p) {
      const [vs, fs] = (shadersOf.get(p) ?? []).map((s) => preprocess(sources.get(s) ?? ''));
      if (!vs || !fs) return;
      const raw = sources.get(shadersOf.get(p)[1]) ?? '';
      const name = /#define SHADER_NAME ([^\n]+)/.exec(raw)?.[1]?.trim() || /uniform[^;]+;/.exec(fs)?.[0]?.slice(0, 40) || '?';
      const said = (src, id) => new RegExp(`\\b${id}\\b`, 'g');
      const has = (src, id) => said(src, id).test(src);
      const o = { name, fragmentSamplers: 0, vertexSamplers: 0, fragmentUniforms: 0, vertexUniforms: 0, attributes: 0, varyings: 0 };
      const units = [];
      const n = real.getProgramParameter ? real.getProgramParameter(p, gl.ACTIVE_UNIFORMS) : gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const u = gl.getActiveUniform(p, i);
        const id = u.name.split(/[.[]/)[0];
        const inV = has(vs, id);
        const inF = has(fs, id);
        if (SAMPLERS.has(u.type)) {
          if (inF) o.fragmentSamplers += u.size;
          if (inV) o.vertexSamplers += u.size;
          units.push(id);
        } else {
          const rows = (ROWS.get(u.type) ?? 1) * u.size;
          if (inF) o.fragmentUniforms += rows;
          if (inV) o.vertexUniforms += rows;
        }
      }
      const attributes = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
      for (let i = 0; i < attributes; i++) {
        const a = gl.getActiveAttrib(p, i);
        if (!a.name.startsWith('gl_')) o.attributes += ROWS.get(a.type) ?? 1;
      }
      // What goes from one to the other: each as a row of its own, unless they have to share.
      const pieces = [];
      for (const m of vs.matchAll(/\b(?:varying|out)\s+(?:highp\s+|mediump\s+|lowp\s+)?(float|int|uint|[iu]?vec[234]|mat[234])\s+(\w+)\s*(?:\[\s*(\d+)\s*\])?\s*;/g)) {
        const [, type, id, many] = m;
        if ((fs.match(said(fs, id)) ?? []).length < 2) continue;
        const size = /mat(\d)/.exec(type)?.[1];
        const width = size ? Number(size) : Number(/vec(\d)/.exec(type)?.[1] ?? 1);
        for (let k = 0; k < (size ? Number(size) : 1) * Number(many ?? 1); k++) pieces.push(width);
      }
      o.varyings = pack(pieces);
      programs.push(o);
      const least = (what, k, limit) => {
        if (o[k] > limit) trouble(`${name}: ${o[k]} ${what}, and there may be ${limit}${k.endsWith('Samplers') ? ` (${units.join(' ')})` : ''}`);
      };
      least('textures in its fragment shader', 'fragmentSamplers', LEAST.MAX_TEXTURE_IMAGE_UNITS);
      least('textures in its vertex shader', 'vertexSamplers', LEAST.MAX_VERTEX_TEXTURE_IMAGE_UNITS);
      least('rows of uniforms in its fragment shader', 'fragmentUniforms', LEAST.MAX_FRAGMENT_UNIFORM_VECTORS);
      least('rows of uniforms in its vertex shader', 'vertexUniforms', LEAST.MAX_VERTEX_UNIFORM_VECTORS);
      least('attributes', 'attributes', LEAST.MAX_VERTEX_ATTRIBS);
      least('rows from vertex to fragment', 'varyings', LEAST.MAX_VARYING_VECTORS);
      if (/\b(?:mediump|lowp)\b/.test(fs.replace(/precision\s+\w+\s+\w+\s*;/g, '').replace(/#define[^\n]*/g, ''))) trouble(`${name}: something in it is counted in 16 bits on a phone, and in 32 here`);
      if (/precision\s+(?:mediump|lowp)\s+float/.test(fs)) trouble(`${name}: counts in 16 bits on a phone, and in 32 here`);
    }

    // ---------------------------------------------------------------- textures and what is drawn into
    const nameOf = (format) => NAME.get(format) ?? `format ${format}`;
    /** What an unsized format comes to, as the browser chooses it. */
    const sized = (internal, type) => {
      if (NAME.has(internal)) return internal;
      if (internal === gl.RGBA) return type === gl.FLOAT ? gl.RGBA32F : type === gl.HALF_FLOAT ? gl.RGBA16F : gl.RGBA8;
      if (internal === gl.RGB) return type === gl.FLOAT ? gl.RGB32F : type === gl.HALF_FLOAT ? gl.RGB16F : gl.RGB8;
      return internal;
    };
    const dirty = new Set();
    const slot = (target) => {
      const cube = target >= gl.TEXTURE_CUBE_MAP_POSITIVE_X && target <= gl.TEXTURE_CUBE_MAP_NEGATIVE_Z;
      return bound.get(`${unit}:${cube ? gl.TEXTURE_CUBE_MAP : target}`);
    };
    on('activeTexture', (f, u) => {
      unit = u - gl.TEXTURE0;
      f(u);
    });
    on('bindTexture', (f, target, t) => {
      f(target, t);
      bound.set(`${unit}:${target}`, t);
      if (t && !textures.has(t)) textures.set(t, { target, format: 0, w: 0, h: 0, d: 1, levels: 1, min: gl.NEAREST_MIPMAP_LINEAR, mag: gl.LINEAR, compare: gl.NONE });
    });
    on('deleteTexture', (f, t) => {
      f(t);
      textures.delete(t);
      dirty.delete(t);
    });
    const made = (target, internal, type, w, h, d, levels) => {
      const t = slot(target);
      const o = t && textures.get(t);
      if (!o) return;
      Object.assign(o, { format: sized(internal, type), w, h, d: target >= gl.TEXTURE_CUBE_MAP_POSITIVE_X && target <= gl.TEXTURE_CUBE_MAP_NEGATIVE_Z ? 6 : d, levels: Math.max(o.levels, levels) });
      dirty.add(t);
      const most = target === gl.TEXTURE_3D ? LEAST.MAX_3D_TEXTURE_SIZE : LEAST.MAX_TEXTURE_SIZE;
      if (w > most || h > most) trouble(`a texture of ${w} × ${h} (${nameOf(o.format)}), and ${most} is the most`);
    };
    const sent = (bytes) => (now.textures += bytes);
    const weigh = (w, h, format, type, data) => {
      if (ArrayBuffer.isView(data)) return data.byteLength;
      return w * h * (format === gl.RGBA ? 4 : 2) * (type === gl.FLOAT ? 4 : type === gl.HALF_FLOAT ? 2 : 1);
    };
    on('texImage2D', (f, ...a) => {
      f(...a);
      const [target, level, internal] = a;
      const image = a.length === 6 ? a[5] : null;
      const w = image ? (image.width ?? image.videoWidth) : a[3];
      const h = image ? (image.height ?? image.videoHeight) : a[4];
      const type = image ? a[4] : a[7];
      if (level === 0) made(target, internal, type, w, h, 1, 1);
      if (image || a[8]) sent(weigh(w, h, image ? a[3] : a[6], type, a[8]));
    });
    on('texSubImage2D', (f, ...a) => {
      f(...a);
      const image = a.length === 7 ? a[6] : null;
      sent(image ? weigh(image.width, image.height, a[4], a[5]) : weigh(a[4], a[5], a[6], a[7], null));
    });
    on('texImage3D', (f, ...a) => {
      f(...a);
      if (a[1] === 0) made(a[0], a[2], a[8], a[3], a[4], a[5], 1);
      if (a[9]) sent(a[9].byteLength ?? 0);
    });
    on('texSubImage3D', (f, ...a) => {
      f(...a);
      sent(a[10]?.byteLength ?? a[5] * a[6] * a[7] * 4);
    });
    on('texStorage2D', (f, target, levels, internal, w, h) => {
      f(target, levels, internal, w, h);
      made(target, internal, 0, w, h, target === gl.TEXTURE_CUBE_MAP ? 6 : 1, levels);
    });
    on('texStorage3D', (f, target, levels, internal, w, h, d) => {
      f(target, levels, internal, w, h, d);
      made(target, internal, 0, w, h, d, levels);
    });
    on('generateMipmap', (f, target) => {
      f(target);
      const o = textures.get(slot(target));
      if (!o) return;
      o.levels = Math.max(o.levels, 1 + Math.floor(Math.log2(Math.max(o.w, o.h, 1))));
      if (FULL_FLOAT.has(nameOf(o.format))) trouble(`smaller copies of a 32-bit texture (${nameOf(o.format)}, ${o.w} × ${o.h}): a phone does not make them`);
    });
    const parameter = (f, target, p, v) => {
      f(target, p, v);
      const t = slot(target);
      const o = t && textures.get(t);
      if (!o) return;
      if (p === gl.TEXTURE_MIN_FILTER) o.min = v;
      else if (p === gl.TEXTURE_MAG_FILTER) o.mag = v;
      else if (p === gl.TEXTURE_COMPARE_MODE) o.compare = v;
      else return;
      dirty.add(t);
    };
    on('texParameteri', parameter);
    on('texParameterf', parameter);
    /** Before something is drawn: is everything that changed something a phone can read? */
    const inspect = () => {
      for (const t of dirty) {
        const o = textures.get(t);
        if (!o || !o.format) continue;
        const name = nameOf(o.format);
        const smooth = o.mag === gl.LINEAR || (o.min !== gl.NEAREST && o.min !== gl.NEAREST_MIPMAP_NEAREST);
        if (!smooth) continue;
        const size = `${o.w} × ${o.h}${o.d > 1 ? ` × ${o.d}` : ''}`;
        if (FULL_FLOAT.has(name)) trouble(`a 32-bit texture (${name}, ${size}) that is filtered: black on a phone`);
        else if (/UI$|I$/.test(name)) trouble(`a texture of whole numbers (${name}, ${size}) that is filtered: black everywhere`);
        else if (name.startsWith('DEPTH') && o.compare === gl.NONE) trouble(`a depth texture (${name}, ${size}) that is filtered without comparing: black on a phone`);
      }
      dirty.clear();
    };
    const into = (o, what) => {
      if (!o || !o.format) return;
      const name = nameOf(o.format);
      if (NOT_DRAWN_INTO.has(name)) trouble(`${what} of ${name} that is drawn into (${o.w} × ${o.h}): not on every phone`);
    };
    on('framebufferTexture2D', (f, target, attachment, textarget, t, level) => {
      f(target, attachment, textarget, t, level);
      if (t) into(textures.get(t), 'a texture');
    });
    on('framebufferTextureLayer', (f, target, attachment, t, level, layer) => {
      f(target, attachment, t, level, layer);
      if (t) into(textures.get(t), 'a texture');
    });
    on('bindFramebuffer', (f, target, b) => {
      f(target, b);
      if (target !== gl.READ_FRAMEBUFFER) boundPicture = b;
    });
    on('drawBuffers', (f, list) => {
      f(list);
      if (list.length > LEAST.MAX_DRAW_BUFFERS) trouble(`${list.length} pictures drawn at once, and there may be ${LEAST.MAX_DRAW_BUFFERS}`);
    });
    on('bindRenderbuffer', (f, target, r) => {
      f(target, r);
      boundRenderbuffer = r;
    });
    const store = (samples, internal, w, h) => {
      if (!boundRenderbuffer) return;
      const o = { format: internal, w, h, samples: Math.max(1, samples) };
      renderbuffers.set(boundRenderbuffer, o);
      if (samples > LEAST.MAX_SAMPLES) trouble(`${samples} samples to a pixel, and ${LEAST.MAX_SAMPLES} is the most`);
      if (w > LEAST.MAX_RENDERBUFFER_SIZE || h > LEAST.MAX_RENDERBUFFER_SIZE) trouble(`a renderbuffer of ${w} × ${h}`);
      into(o, 'a renderbuffer');
    };
    on('renderbufferStorage', (f, target, internal, w, h) => {
      f(target, internal, w, h);
      store(1, internal, w, h);
    });
    on('renderbufferStorageMultisample', (f, target, samples, internal, w, h) => {
      f(target, samples, internal, w, h);
      store(samples, internal, w, h);
    });
    on('deleteRenderbuffer', (f, r) => {
      f(r);
      renderbuffers.delete(r);
    });

    // ---------------------------------------------------------------- what is sent
    on('bindBuffer', (f, target, b) => {
      f(target, b);
      boundBuffer.set(target, b);
    });
    on('bufferData', (f, ...a) => {
      f(...a);
      const size = typeof a[1] === 'number' ? a[1] : (a[1]?.byteLength ?? 0);
      const b = boundBuffer.get(a[0]);
      if (b) buffers.set(b, size);
      if (typeof a[1] !== 'number') now.buffers += size;
    });
    on('bufferSubData', (f, ...a) => {
      f(...a);
      const data = a[2];
      now.buffers += a[4] ? a[4] * (data.BYTES_PER_ELEMENT ?? 1) : (data?.byteLength ?? 0);
    });
    on('deleteBuffer', (f, b) => {
      f(b);
      buffers.delete(b);
    });
    for (const k of ['readPixels', 'getBufferSubData', 'finish']) {
      on(k, (f, ...a) => {
        now.reads++;
        return f(...a);
      });
    }
    const TRIANGLES = (mode, n) => (mode === gl.TRIANGLES ? n / 3 : mode === gl.TRIANGLE_STRIP || mode === gl.TRIANGLE_FAN ? n - 2 : 0);
    const drawn = (k, count, many) =>
      on(k, (f, ...a) => {
        if (dirty.size) inspect();
        now.draws++;
        now.triangles += TRIANGLES(a[0], a[count]) * (many ? a[many] : 1);
        f(...a);
        if (boundPicture === null) frame();
      });
    drawn('drawArrays', 2, 0);
    drawn('drawElements', 1, 0);
    drawn('drawRangeElements', 3, 0);
    drawn('drawArraysInstanced', 2, 3);
    drawn('drawElementsInstanced', 1, 4);
  }

  /** First fit, as the specification packs them: how many rows of four these widths take. */
  function pack(widths) {
    const rows = [];
    for (const w of [...widths].sort((a, b) => b - a)) {
      const i = rows.findIndex((free) => free >= w);
      if (i >= 0) rows[i] -= w;
      else rows.push(4 - w);
    }
    return rows.length;
  }

  /** What is left of a shader when its conditions have been answered. */
  function preprocess(src) {
    const defines = new Map([['GL_ES', '1'], ['__VERSION__', '300']]);
    const out = [];
    const stack = [];
    const value = (e) => {
      const said = e
        .replace(/\/\/.*$/, '')
        .replace(/defined\s*\(\s*(\w+)\s*\)|defined\s+(\w+)/g, (_, a, b) => (defines.has(a ?? b) ? '1' : '0'));
      let x = said;
      for (let i = 0; i < 6; i++) x = x.replace(/\b[A-Za-z_]\w*\b/g, (id) => (defines.has(id) ? `(${defines.get(id) || '0'})` : '0'));
      if (!/^[\s\d.()!<>=&|+*/%-]*$/.test(x)) return false;
      try {
        return Boolean(Function(`return (${x || '0'})`)());
      } catch {
        return false;
      }
    };
    for (const line of src.replace(/\\\n/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').split('\n')) {
      const m = /^\s*#\s*(\w+)\s*(.*)$/.exec(line);
      const live = stack.every((s) => s.on);
      if (!m) {
        if (live) out.push(line.replace(/\/\/.*$/, ''));
        continue;
      }
      const [, word, rest] = m;
      if (word === 'ifdef' || word === 'ifndef') {
        const yes = defines.has(rest.trim().split(/\s/)[0]) === (word === 'ifdef');
        stack.push({ on: yes, been: yes });
      } else if (word === 'if') {
        const yes = live && value(rest);
        stack.push({ on: yes, been: yes });
      } else if (word === 'elif') {
        const s = stack.at(-1);
        s.on = !s.been && value(rest);
        s.been ||= s.on;
      } else if (word === 'else') {
        const s = stack.at(-1);
        s.on = !s.been;
        s.been = true;
      } else if (word === 'endif') stack.pop();
      else if (live && word === 'define') {
        const d = /^(\w+)(\([^)]*\))?\s*(.*)$/.exec(rest);
        if (d && !d[2]) defines.set(d[1], d[3].replace(/\/\/.*$/, '').trim());
        if (d) out.push(line);
      } else if (live && word === 'undef') defines.delete(rest.trim());
    }
    return out.join('\n');
  }

  const mb = (bytes) => Math.round(bytes / 1024 / 102.4) / 10;
  function frame() {
    frames.n++;
    for (const k of ['draws', 'buffers', 'textures', 'reads', 'triangles']) {
      frames[k] += now[k];
      if (k in frames.most) frames.most[k] = Math.max(frames.most[k], now[k]);
      now[k] = 0;
    }
  }
  window.__phoneGl = {
    fresh() {
      for (const k of ['n', 'draws', 'buffers', 'textures', 'reads', 'triangles']) frames[k] = 0;
      for (const k of Object.keys(frames.most)) frames.most[k] = 0;
      for (const k of Object.keys(now)) now[k] = 0;
    },
    report() {
      let textures = 0;
      let targets = 0;
      let buffers = 0;
      const largest = [];
      for (const c of contexts) {
        for (const o of c.textures.values()) {
          const name = [...Object.keys(BYTES)].find((k) => WebGL2RenderingContext[k] === o.format);
          const bytes = o.w * o.h * o.d * (BYTES[name] ?? 4) * (o.levels > 1 ? 4 / 3 : 1);
          textures += bytes;
          largest.push([bytes, `${o.w}×${o.h}${o.d > 1 ? `×${o.d}` : ''} ${name ?? o.format}`]);
        }
        for (const o of c.renderbuffers.values()) {
          const name = [...Object.keys(BYTES)].find((k) => WebGL2RenderingContext[k] === o.format);
          const bytes = o.w * o.h * o.samples * (BYTES[name] ?? 4);
          targets += bytes;
          largest.push([bytes, `${o.w}×${o.h} ${name ?? o.format} ${o.samples > 1 ? `${o.samples} samples` : 'renderbuffer'}`]);
        }
        for (const size of c.buffers.values()) buffers += size;
      }
      largest.sort((a, b) => b[0] - a[0]);
      const most = (k) => {
        const p = programs.reduce((a, b) => (b[k] > (a?.[k] ?? -1) ? b : a), null);
        return p ? `${p[k]} (${p.name})` : '0';
      };
      const n = Math.max(1, frames.n);
      return {
        troubles: [...troubles].map(([what, t]) => `${what}${t.times > 1 ? ` [${t.times}×]` : ''}`),
        programs: programs.length,
        most: Object.fromEntries(['fragmentSamplers', 'vertexSamplers', 'fragmentUniforms', 'vertexUniforms', 'attributes', 'varyings'].map((k) => [k, most(k)])),
        megabytes: { textures: mb(textures), renderbuffers: mb(targets), buffers: mb(buffers), all: mb(textures + targets + buffers) },
        largest: largest.slice(0, 14).map(([b, what]) => `${mb(b)} MB  ${what}`),
        perFrame: { frames: frames.n, draws: Math.round(frames.draws / n), triangles: Math.round(frames.triangles / n), bufferKB: Math.round(frames.buffers / n / 1024), textureKB: Math.round(frames.textures / n / 1024), reads: +(frames.reads / n).toFixed(2), most: { draws: frames.most.draws, triangles: Math.round(frames.most.triangles), bufferKB: Math.round(frames.most.buffers / 1024), textureKB: Math.round(frames.most.textures / 1024) } },
      };
    },
    programs,
  };
})();
