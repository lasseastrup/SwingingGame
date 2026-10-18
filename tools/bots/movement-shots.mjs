/**
 * Screenshots of the key moves in the movement sandbox, set up deterministically through its hooks:
 *
 *   node tools/shoot.mjs movement --touch --no-shot --script tools/bots/movement-shots.mjs
 *
 * Writes shots/movement/01-aim-markers.png … 09-diving.png and logs each shot's mode, so a shot
 * that missed its move shows up in the report.
 */
const deg = (r) => ((r * 180) / Math.PI).toFixed(0);

async function snap(h, name, want) {
  const s = await h.sandbox('snapshot');
  const lines = `L=${s.left.active ? s.left.phase + (s.left.elastic ? '/elastic' : '') : '-'} R=${s.right.active ? s.right.phase + (s.right.elastic ? '/elastic' : '') : '-'}`;
  h.log(`${name}: mode=${s.mode}${want && s.mode !== want ? ` (WANTED ${want})` : ''} speed=${s.speed.toFixed(1)} θ=${deg(s.swingAngle)} ${lines} markers=${s.targetLeft.valid ? 'L' : '-'}${s.targetRight.valid ? 'R' : '-'}`);
  await h.shot(name);
}

/** Advance in small steps until the mode is `mode` (or `seconds` pass), then `extra` seconds more. */
async function until(h, mode, seconds, extra) {
  for (let t = 0; t < seconds; t += 0.05) {
    const s = await h.sandbox('advance', 0.05);
    if (s.mode === mode) break;
  }
  if (extra > 0) await h.sandbox('advance', extra);
}

export async function run(h) {
  await h.sandbox('pause');

  // Mid-avenue, flying east at 25 m/s, 30 m up: both hands' markers.
  await h.sandbox('spawn', 270, 0, 30, 0, 25);
  await h.sandbox('advance', 0.1);
  await snap(h, '01-aim-markers', 'airborne');

  await h.sandbox('press', 'right');
  await h.sandbox('advance', 0.8);
  await snap(h, '02-swing-mid-arc', 'swinging');

  // Hold both, pressed 0.15 s apart: a double swing.
  await h.sandbox('spawn', 270, 0, 30, 0, 25);
  await h.sandbox('press', 'left');
  await h.sandbox('advance', 0.15);
  await h.sandbox('press', 'right');
  await h.sandbox('advance', 0.65);
  await snap(h, '03-double-swing', 'swinging');

  // Press both together: a slingshot.
  await h.sandbox('spawn', 270, 0, 22, 0, 15);
  await h.sandbox('advance', 0.1);
  await h.sandbox('press', 'left');
  await h.sandbox('press', 'right');
  await h.sandbox('advance', 0.4);
  await snap(h, '04-slingshot', 'slingshot');

  // A tap: a zip.
  await h.sandbox('spawn', 280, 0, 10, 0, 12);
  await h.sandbox('advance', 0.1);
  await h.sandbox('press', 'right');
  await h.sandbox('advance', 0.05);
  await h.sandbox('release', 'right');
  await h.sandbox('advance', 0.2);
  await snap(h, '05-zip', 'zipping');

  // Old Town's low buildings (the stand-in's northern row, south of its outermost avenue): a zip to
  // a facade lands perched on the roof edge.
  await h.sandbox('spawn', -200, -450, 9, 0, 8);
  await h.sandbox('advance', 0.1);
  await h.sandbox('press', 'right');
  await h.sandbox('advance', 0.05);
  await h.sandbox('release', 'right');
  await until(h, 'perched', 3, 0.2);
  await snap(h, '06-perched', 'perched');

  // Glancing into the south facade at 20 m/s: a wall-run.
  await h.sandbox('spawn', 270, 9, 20, 18, 20);
  await until(h, 'wallrun', 3, 0.25);
  await snap(h, '07-wall-run', 'wallrun');

  // The spawn roof (the tallest building, no anchors above): a tap with no anchor side-steps,
  // and the hero runs.
  await h.sandbox('spawnRoof');
  await h.sandbox('press', 'right');
  await h.sandbox('advance', 0.05);
  await h.sandbox('release', 'right');
  await h.sandbox('advance', 1.2);
  await snap(h, '08-running-on-roof', 'running');

  // From 95 m up with nothing to swing from below the hero's level: a dive.
  await h.sandbox('spawn', 300, 0, 95, 0, 12);
  await until(h, 'diving', 3, 0.5);
  await snap(h, '09-diving', 'diving');
}
