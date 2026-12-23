/**
 * Several states of the interface in one run, as one contact sheet: the page's workbench
 * (src/ui/dev/workbench.ts) by name, each after a moment to settle.
 *
 *   STATES='[["play",{"goal":"pizza"}],["chain",{"links":9}]]' COLS=2 NAME=hud \
 *     node tools/shoot.mjs ui --size 844x390 --touch --dpr 2 --no-shot --query "show=hud&insets=notch" \
 *     --script tests/ui/harness/states.mjs --out shots/states
 *
 * OUT must say the same as --out when that is not shots/states. A state is [name, options, ms to wait
 * (default 700), {call: args} hooks to run first]; ["size", {w, h}], ["key", {press}] and ["clock", {at}] are
 * not states but what happens before the next one.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';

export async function run(h) {
  const states = JSON.parse(process.env.STATES ?? '[["play",{}]]');
  const cols = Number(process.env.COLS ?? 2);
  const name = process.env.NAME ?? 'sheet';
  const files = [];
  let i = 0;
  for (const [state, options = {}, ms = 700, hooks = {}] of states) {
    if (state === 'size') {
      await h.page.setViewportSize({ width: options.w, height: options.h });
      await h.wait(ms);
      continue;
    }
    if (state === 'clock') {
      // Only what day it is stands still; the timers go on.
      await h.page.clock.setFixedTime(new Date(options.at));
      continue;
    }
    if (state === 'key') {
      for (const key of String(options.press).split(' ')) {
        await h.page.keyboard.press(key);
        await h.wait(120);
      }
      await h.wait(ms);
      if (!options.shot) continue;
    }
    for (const [hook, args] of state === 'key' ? [] : Object.entries(hooks)) await h.page.evaluate(([k, a]) => window.__sandbox[k](...a), [hook, args]);
    if (state !== 'key') {
      await h.page.evaluate(([s, o]) => window.__sandbox.show(s, o), [state, options]);
      await h.wait(ms);
    }
    await h.shot(`${name}-${i}`);
    files.push(path.join(process.env.OUT ?? 'shots/states', `${name}-${i++}.png`));
  }
  if (files.length > 1) {
    const out = path.join(path.dirname(files[0]), `${name}.png`);
    execFileSync('montage', [...files, '-tile', `${cols}x`, '-geometry', '+6+6', '-background', '#222', out]);
    h.log(`sheet ${out}`);
  }
}
