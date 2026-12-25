/**
 * How long a shader is once every call in it has been written out: about as many instructions as Microsoft's
 * compiler makes of it, which is what Chrome hands every shader to on a PC with Windows (docs/DESIGN.md §15.7).
 *
 *   weigh(glsl) → { weight, parts: [{ name, times, own, weight }] }     the heaviest functions first
 *
 * That compiler knows no functions: whatever is called is copied in, wherever it is called from, and what it calls
 * likewise. So nine lines of noise that a paint job asks twenty times, for each of six kinds of paint, are a
 * thousand lines, and nothing shows it: a phone compiles the same shader in no time, and so does the harness's
 * browser. The car's paint once came to 16 200 instructions and 49 seconds, and it is the likeliest reason why
 * somebody's PC lost the picture (§15.8).
 *
 * This is a guess, made by counting: operators, and what the built-in functions come to. For a pixel shader of any
 * length it is within a fifth of what that compiler says itself (README.md has the numbers, and how to ask it). A
 * short vertex shader is more than it thinks, for all that three.js does with matrices.
 */

/** Instructions for a built-in function; anything else that is called costs what its body does. */
const BUILT_IN = {
  abs: 0, saturate: 0, min: 1, max: 1, clamp: 2, floor: 1, ceil: 1, round: 1, roundEven: 1, trunc: 1, fract: 1, sign: 3, mod: 3, step: 2,
  mix: 3, smoothstep: 5, sqrt: 1, inversesqrt: 1, exp: 2, exp2: 1, log: 2, log2: 1, pow: 3, sin: 1, cos: 1, tan: 3, radians: 1, degrees: 1,
  asin: 6, acos: 6, atan: 12, sinh: 5, cosh: 5, tanh: 5, dot: 1, cross: 2, length: 2, distance: 3, normalize: 3, reflect: 3, refract: 8,
  faceforward: 3, matrixCompMult: 4, transpose: 0, inverse: 40, determinant: 12, dFdx: 1, dFdy: 1, fwidth: 3,
  texture: 1, textureLod: 1, textureGrad: 1, textureProj: 2, texelFetch: 1, textureOffset: 1, textureLodOffset: 1, texelFetchOffset: 1, textureGather: 1, textureSize: 1,
  lessThan: 1, lessThanEqual: 1, greaterThan: 1, greaterThanEqual: 1, equal: 1, notEqual: 1, any: 1, all: 1, not: 1,
  isnan: 1, isinf: 1, floatBitsToInt: 0, floatBitsToUint: 0, intBitsToFloat: 0, uintBitsToFloat: 0, packHalf2x16: 3, unpackHalf2x16: 3, unpackUnorm4x8: 3,
};
/** What these make is only put together; the numbers in them are counted where they come from. */
const TYPE = /^(?:void|bool|int|uint|float|[biu]?vec[234]|mat[234](?:x[234])?|[iu]?sampler\w+)$/;
const TOKEN = /\d+\.?\d*(?:[eE][+-]?\d+)?[uUfF]?|\.\d+(?:[eE][+-]?\d+)?[fF]?|0[xX][\da-fA-F]+[uU]?|[A-Za-z_]\w*|<<=|>>=|\+\+|--|&&|\|\||\^\^|<<|>>|[<>=!+\-*/%&|^]=|\S/g;
/** By so much the count is too high, over everything it was held against: what the compiler finds out to be needless. */
const NEEDLESS = 1.28;

/** @param {string} source as it goes to the driver: with its `#define`s, and without any `#include` left. */
export function weigh(source) {
  const functions = read(expand(source));
  const known = new Map();
  /** What a function comes to with everything it calls, and which of its parts how often. */
  const total = (f) => {
    const done = known.get(f);
    if (done) return done;
    const sum = { weight: f.own, parts: new Map([[f, 1]]) };
    // (GLSL has no recursion; whoever writes one is told by the driver.)
    known.set(f, sum);
    for (const { name, args } of f.calls) {
      const g = choose(functions, name, args);
      if (!g) continue;
      const inner = total(g);
      sum.weight += inner.weight;
      for (const [part, n] of inner.parts) sum.parts.set(part, (sum.parts.get(part) ?? 0) + n);
    }
    return sum;
  };
  const main = choose(functions, 'main', 0);
  if (!main) return { weight: 0, parts: [] };
  const { weight, parts } = total(main);
  const list = [...parts].map(([f, times]) => ({ name: f.name, times, own: Math.round(f.own / NEEDLESS), weight: Math.round((f.own * times) / NEEDLESS) }));
  return { weight: Math.round(weight / NEEDLESS), parts: list.sort((a, b) => b.weight - a.weight) };
}

/** Functions of one name are told apart by how many things they are given; where that is not enough, the heaviest is meant. */
function choose(functions, name, args) {
  const all = functions.get(name);
  if (!all) return null;
  const fit = all.filter((f) => f.args === args);
  return (fit.length ? fit : all).reduce((a, b) => (b.own + b.calls.length * 20 > a.own + a.calls.length * 20 ? b : a));
}

// -------------------------------------------------------------------------------------------------
// The functions of a shader

function read(tokens) {
  const functions = new Map();
  const structs = new Set();
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === 'struct') structs.add(tokens[i + 1]);
    if (tokens[i] === '{') {
      // Something in braces at the top: a function if there is a list of parameters before it and a name before that.
      const end = closing(tokens, i, '{', '}');
      if (tokens[i - 1] === ')') {
        const open = opening(tokens, i - 1);
        const name = tokens[open - 1];
        const args = count(tokens, open, i - 1);
        const f = { name, args, ...body(tokens, i + 1, end) };
        if (!functions.has(name)) functions.set(name, []);
        functions.get(name).push(f);
      }
      i = end;
    }
  }
  // (What makes a struct is no call.)
  for (const s of structs) functions.delete(s);
  return functions;
}

/** What stands between two tokens: how much of it there is, and what it calls. (A loop is left standing by the compiler, so it counts once.) */
function body(tokens, from, to) {
  let own = 0;
  const calls = [];
  for (let i = from; i < to; i++) {
    const t = tokens[i];
    if (tokens[i + 1] === '(' && /^[A-Za-z_]/.test(t) && !/^(?:if|while|for|switch|return|layout)$/.test(t)) {
      if (t in BUILT_IN) own += BUILT_IN[t];
      else if (!TYPE.test(t)) calls.push({ name: t, args: count(tokens, i + 1, closing(tokens, i + 1, '(', ')')) });
      continue;
    }
    if (t === 'if') own += 1;
    // A choice between two is one more; a sign costs nothing, and neither does putting something somewhere.
    else if (t === '?') own += 1;
    else if (/^(?:[*/%+<>&|^]|[<>=!+\-*/%&|^]=|&&|\|\||\^\^|<<|>>|\+\+|--)$/.test(t)) own += t === '/' || t === '/=' || t === '%' ? 2 : 1;
    else if (t === '-' && /^(?:[\w.)\]]+)$/.test(tokens[i - 1] ?? '') && tokens[i - 1] !== 'return') own += 1;
  }
  return { own, calls };
}

function closing(tokens, at, open, close) {
  let depth = 0;
  for (let i = at; i < tokens.length; i++) {
    if (tokens[i] === open) depth++;
    else if (tokens[i] === close && --depth === 0) return i;
  }
  return tokens.length;
}

function opening(tokens, at) {
  let depth = 0;
  for (let i = at; i >= 0; i--) {
    if (tokens[i] === ')') depth++;
    else if (tokens[i] === '(' && --depth === 0) return i;
  }
  return 0;
}

/** How many things there are between two brackets. */
function count(tokens, open, close) {
  if (close <= open + 1 || (close === open + 2 && tokens[open + 1] === 'void')) return 0;
  let n = 1, depth = 0;
  for (let i = open + 1; i < close; i++) {
    if (tokens[i] === '(' || tokens[i] === '[') depth++;
    else if (tokens[i] === ')' || tokens[i] === ']') depth--;
    else if (tokens[i] === ',' && depth === 0) n++;
  }
  return n;
}

// -------------------------------------------------------------------------------------------------
// Its preprocessor

/** Everything that is left after `#if` and `#define`, in tokens. */
export function expand(source) {
  const macros = new Map([['GL_ES', { args: null, body: ['1'] }], ['__VERSION__', { args: null, body: ['300'] }]]);
  const out = [];
  /** For every `#if` we are in: whether this branch counts, and whether one of its branches has already. */
  const inside = [];
  const on = () => inside.every((x) => x.on);
  const text = source.replace(/\/\*[\s\S]*?\*\//g, (c) => '\n'.repeat(c.split('\n').length - 1) || ' ').replace(/\/\/[^\n]*/g, '').replace(/\\\n/g, ' ');
  // (A macro's arguments may go over several lines, so what stands between two directives is expanded in one go.)
  let run = [];
  const flush = () => {
    for (const t of replace(run, macros)) out.push(t);
    run = [];
  };
  for (const line of text.split('\n')) {
    const d = /^\s*#\s*(\w+)\s*(.*)$/.exec(line);
    if (!d) {
      if (on()) run.push(...(line.match(TOKEN) ?? []));
      continue;
    }
    flush();
    const [, what, rest] = d;
    if (what === 'ifdef' || what === 'ifndef') {
      const is = macros.has(rest.trim()) === (what === 'ifdef');
      inside.push({ on: is, done: is });
    } else if (what === 'if') {
      const is = on() && truth(rest, macros);
      inside.push({ on: is, done: is });
    } else if (what === 'elif') {
      const x = inside[inside.length - 1];
      x.on = !x.done && truth(rest, macros);
      x.done ||= x.on;
    } else if (what === 'else') {
      const x = inside[inside.length - 1];
      x.on = !x.done;
      x.done = true;
    } else if (what === 'endif') inside.pop();
    else if (what === 'define' && on()) {
      const m = /^(\w+)(\(([^)]*)\))?\s*(.*)$/.exec(rest);
      if (m) macros.set(m[1], { args: m[2] ? m[3].split(',').map((a) => a.trim()).filter(Boolean) : null, body: m[4].match(TOKEN) ?? [] });
    } else if (what === 'undef' && on()) macros.delete(rest.trim());
  }
  flush();
  return out;
}

function replace(tokens, macros, hidden = new Set()) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const m = hidden.has(t) ? undefined : macros.get(t);
    if (!m) {
      out.push(t);
      continue;
    }
    let body = m.body;
    if (m.args) {
      if (tokens[i + 1] !== '(') {
        out.push(t);
        continue;
      }
      const end = closing(tokens, i + 1, '(', ')');
      const given = [[]];
      let depth = 0;
      for (let k = i + 2; k < end; k++) {
        if (tokens[k] === ',' && depth === 0) given.push([]);
        else {
          if (tokens[k] === '(') depth++;
          if (tokens[k] === ')') depth--;
          given[given.length - 1].push(tokens[k]);
        }
      }
      body = m.body.flatMap((b) => {
        const k = m.args.indexOf(b);
        return k < 0 ? [b] : replace(given[k] ?? [], macros, hidden);
      });
      i = end;
    }
    out.push(...replace(body, macros, new Set([...hidden, t])));
  }
  return out;
}

/** Whether what stands behind an `#if` is so. */
function truth(condition, macros) {
  const asked = condition.replace(/\bdefined\s*(?:\(\s*(\w+)\s*\)|(\w+))/g, (_, a, b) => (macros.has(a ?? b) ? '1' : '0'));
  // What is not defined by now is nothing.
  const text = replace(asked.match(TOKEN) ?? [], macros).map((t) => (/^[A-Za-z_]/.test(t) ? '0' : t)).join(' ');
  if (!/^[\d\s()+\-*/%<>=!&|^~.]*$/.test(text)) throw new Error(`cannot tell whether ${condition}`);
  return Boolean(Function(`return (${text || '0'})`)());
}
