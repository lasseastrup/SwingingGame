#!/usr/bin/env node
/**
 * What the browser of this machine says to every shader program of the game. On Windows that is what Microsoft's compiler
 * says, and nobody else can tell: it turned the smoke down, which every other machine had drawn for weeks, and it cost
 * every PC with Windows the picture (docs/DESIGN.md §15.7).
 *
 *   SHADERS=shots/shaders npx vitest run tests/app/graphicsCard.test.ts     every program in a file, as the driver gets it
 *   node tools/shaders/ask.mjs shots/shaders
 *
 * Each is linked, a few at a time, and then drawn with, because part of it Direct3D only makes at the first draw. Printed
 * are the time until it was finished, its name, and what the compiler had to say. It exits 1 if one was turned down or the
 * graphics card went away over one.
 *
 * At the end comes one that Direct3D has to turn down, to see whether the game would have noticed (`turnedDown`,
 * src/render/programs.ts): it goes by what a browser writes into the program's log, and that may change.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { browser as browserOf } from '../browser.mjs';

const folder = resolve(process.argv[2] ?? 'shots/shaders');
if (!existsSync(join(folder, 'index.txt'))) {
  console.error(`no programs in ${folder}: SHADERS=<folder> npx vitest run tests/app/graphicsCard.test.ts writes them`);
  process.exit(2);
}
const programs = readFileSync(join(folder, 'index.txt'), 'utf8')
  .trim()
  .split('\n')
  .map((line) => {
    const [n, name] = line.split(' ');
    const [vertex, fragment] = ['vs', 'fs'].map((kind) => readFileSync(join(folder, `p${n.padStart(2, '0')}.${kind}`), 'utf8'));
    return { name, vertex, fragment };
  });
/** A level of its own out of a shadow map, in a corner's shader. */
const BAD = {
  name: 'one that Direct3D has to turn down',
  vertex: `#version 300 es
precision highp float;
precision highp sampler2DShadow;
uniform sampler2DShadow uMap;
in vec3 position;
out float lit;
void main() {
  lit = textureLod(uMap, position, 0.0);
  gl_Position = vec4(position, 1.0);
}`,
  fragment: `#version 300 es
precision highp float;
in float lit;
out vec4 colour;
void main() {
  colour = vec4(lit);
}`,
};

// The game's own judgement, out of its source.
const vite = await createServer({ logLevel: 'error', server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' });
const { turnedDown } = await vite.ssrLoadModule('/src/render/programs.ts');
const refuses = ({ linked, log }) => turnedDown({ diagnostics: { runnable: linked, programLog: log } });

const chrome = await chromium.launch(browserOf());
const page = await (await chrome.newContext()).newPage();
const card = await page.evaluate(begin);
console.log(`Chrome ${chrome.version()}, ${card}`);

const from = Date.now();
const troubles = [];
const answers = await page.evaluate(link, programs);
const took = ((Date.now() - from) / 1000).toFixed(1);
for (const [i, a] of answers.entries()) {
  const refused = refuses(a);
  const drawn = refused ? null : await page.evaluate(draw, i);
  const words = [...new Set(a.log.split('\n').map((l) => l.trim()).filter(Boolean))];
  console.log(`${String(i).padStart(3)} ${String(a.ms).padStart(6)} ms  ${programs[i].name}${refused ? '  TURNED DOWN' : ''}${drawn ? `  ${drawn}` : ''}${words.length ? `\n${words.map((w) => `              ${w}`).join('\n')}` : ''}`);
  if (refused) troubles.push(`${programs[i].name} was turned down`);
  if (drawn) troubles.push(`${programs[i].name}: ${drawn}`);
  if (drawn?.startsWith('the graphics card')) break;
}
console.log(`${answers.length} programs in ${took} s`);

const [bad] = await page.evaluate(link, [BAD]);
if (refuses(bad)) console.log(`${BAD.name}: it did, and the game would have noticed`);
else if (/\berror\b/i.test(bad.log)) troubles.push(`the game would not have noticed this:\n${bad.log}`);
else console.log(`${BAD.name}: this browser takes it${/Direct3D/.test(card) ? ', though it is on Direct3D' : ''}`);

await chrome.close();
await vite.close();
if (troubles.length) console.error(`\n${troubles.length} not good:\n${troubles.join('\n')}`);
process.exit(troubles.length ? 1 : 0);

// -------------------------------------------------------------------------------------------------
// In the page

function begin() {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return 'no WebGL 2';
  window.gl = gl;
  // (All that three asks for, and more: some shaders are not allowed without.)
  for (const name of gl.getSupportedExtensions()) gl.getExtension(name);
  return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
}

/** Has all of these made, a few at a time; how long each took, and what was said. */
async function link(programs) {
  const { gl } = window;
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const made = (window.made = []);
  const answers = [];
  const one = async (i) => {
    const { vertex, fragment } = programs[i];
    const at = performance.now();
    const p = (made[i] = gl.createProgram());
    const shaders = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([kind, source]) => {
      const s = gl.createShader(kind);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      gl.attachShader(p, s);
      return s;
    });
    gl.linkProgram(p);
    while (parallel && !gl.isContextLost() && !gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 5));
    const linked = Boolean(gl.getProgramParameter(p, gl.LINK_STATUS));
    const log = [gl.getProgramInfoLog(p), ...(linked ? [] : shaders.map((s) => gl.getShaderInfoLog(s)))].filter(Boolean).join('\n').replaceAll('\0', '').trim();
    answers[i] = { ms: Math.round(performance.now() - at), linked, log };
  };
  let next = 0;
  const hand = async () => {
    while (next < programs.length) await one(next++);
  };
  await Promise.all(Array.from({ length: Math.max(2, (navigator.hardwareConcurrency || 4) - 1) }, hand));
  return answers;
}

/** One triangle with one of them; what went wrong with it, if anything did. */
function draw(i) {
  const { gl, made } = window;
  const p = made[i];
  gl.useProgram(p);
  // (Every kind of texture needs a place of its own.)
  const places = new Map();
  for (let k = 0; k < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); k++) {
    const { name, type, size } = gl.getActiveUniform(p, k);
    const sampler = (type >= 0x8b5e && type <= 0x8b62) || (type >= 0x8dc1 && type <= 0x8dd8 && type !== 0x8dc6 && type !== 0x8dc7 && type !== 0x8dc8);
    if (!sampler) continue;
    if (!places.has(type)) places.set(type, places.size);
    gl.uniform1iv(gl.getUniformLocation(p, name), new Int32Array(size).fill(places.get(type)));
  }
  gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, 1);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  if (gl.isContextLost()) return 'the graphics card went away over the first draw';
  const error = gl.getError();
  return error ? `the first draw was an error (0x${error.toString(16)})` : null;
}
