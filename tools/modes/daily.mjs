#!/usr/bin/env node
/**
 * Which numbers make a good course of the day (src/world/content/daily.ts): the planner bot drives one
 * after another with the stick, and those it can finish in a decent time are written down with what it
 * needed, in src/modes/daily.json. The game takes them in turn, one a day.
 *
 *   node tools/modes/daily.mjs [--count 40] [--from 1] [--jobs 3] [--again] [--write]
 *
 * Without --write it only says what it found. A list that exists is added to; with --again it is made from
 * nothing, which is what a change to the streets or to the movement asks for.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const arg = (name, d) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : d);
const MARK = 'DAY ';
/** Not over before it has begun, and not a journey (s); and one ring missed is nobody's fault. */
const DECENT = [17, 60];
const MISSES = 1;

if (argv.includes('--drive')) await drive();
else await all();

/** Takes numbers on its standard input, one a line, and answers each. */
async function drive() {
  const imp = async (p) => (await runnerImport(resolve(root, p))).module;
  const { DEFAULT_PLANET_SEED } = await imp('src/world/planet/config.ts');
  const bot = await imp('src/modes/bot/index.ts');
  const { dailyCourse } = await imp('src/world/content/daily.ts');
  const city = bot.buildHeadlessCity(DEFAULT_PLANET_SEED);
  process.stdout.write(MARK + 'ready\n');
  let rest = '';
  for await (const chunk of process.stdin) {
    rest += chunk;
    for (let i = rest.indexOf('\n'); i >= 0; i = rest.indexOf('\n')) {
      const seed = Number(rest.slice(0, i));
      rest = rest.slice(i + 1);
      const course = dailyCourse('daily', seed, city.layout, city.leafy);
      if (!course) {
        process.stdout.write(MARK + JSON.stringify({ seed, why: 'no room' }) + '\n');
        continue;
      }
      const descriptor = { id: 'daily', name: '', description: '', kind: 'rings', medalTimes: { gold: 1, silver: 2, bronze: 3 } };
      const run = bot.runCourse(city.query, descriptor, course, new bot.PlannerBot({ goal: bot.goalFor(course), scheme: 'stick' }), { seconds: 75, controls: 'stick' });
      process.stdout.write(MARK + JSON.stringify({ seed, rings: course.rings.length, length: Math.round(course.length), finished: run.finished, time: run.finished ? +run.time.toFixed(2) : null, misses: run.counts.misses, stumbles: run.counts.stumbles, wall: Math.round(run.wallMs / 1000) }) + '\n');
    }
  }
}

async function all() {
  const file = resolve(root, 'src/modes/daily.json');
  const json = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { note: '', days: [] };
  if (argv.includes('--again')) json.days = [];
  const want = Number(arg('count', 40));
  let next = Math.max(Number(arg('from', 1)), 1 + Math.max(0, ...json.days.map((d) => d.seed)));
  const found = [];
  const enough = () => json.days.length + found.length >= want;
  await Promise.all(
    Array.from({ length: Number(arg('jobs', Math.max(1, availableParallelism() - 1))) }, () => new Promise((done) => {
      const p = spawn(process.execPath, [fileURLToPath(import.meta.url), '--drive'], { cwd: root, stdio: ['pipe', 'pipe', 'ignore'] });
      const more = () => {
        if (enough()) p.stdin.end();
        else p.stdin.write(`${next++}\n`);
      };
      let rest = '';
      p.stdout.on('data', (d) => {
        rest += d;
        for (let i = rest.indexOf('\n'); i >= 0; i = rest.indexOf('\n')) {
          const line = rest.slice(0, i);
          rest = rest.slice(i + 1);
          if (!line.startsWith(MARK)) continue;
          if (line !== MARK + 'ready') {
            const r = JSON.parse(line.slice(MARK.length));
            const good = r.finished && r.misses <= MISSES && r.time >= DECENT[0] && r.time <= DECENT[1];
            if (good) found.push({ seed: r.seed, seconds: r.time });
            console.log(`${good ? 'good' : '    '} ${line.slice(MARK.length)}`);
          }
          more();
        }
      });
      p.on('close', done);
    })),
  );
  json.note = 'Written by `node tools/modes/daily.mjs --write`: numbers that make a good course of the day on the city of the default planet, and what the planner bot needed for each with the stick (s).';
  json.days = [...json.days, ...found].sort((a, b) => a.seed - b.seed).slice(0, want);
  console.log(`${json.days.length} days`);
  if (argv.includes('--write')) writeFileSync(file, JSON.stringify(json, null, 1).replace(/\{\n\s+("seed": \d+),\n\s+("seconds": [\d.]+)\n\s+\}/g, '{ $1, $2 }') + '\n');
}
