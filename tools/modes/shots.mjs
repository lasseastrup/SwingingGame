/**
 * Harness script for `?scene=modes` (node tools/shoot.mjs modes --script tools/modes/shots.mjs
 * --query "course=<id>" --no-shot): the course from above, from its start, along its fly-through
 * line, and the planner bot flying it with the hero and the game's chase camera.
 */
export async function run(h) {
  const q = new URL(h.page.url()).searchParams;
  const course = q.get('course') ?? 'rings-avenue';
  const stats = await h.sandbox('stats');
  h.log(`stats ${JSON.stringify(stats)}`);
  const settle = async () => {
    for (let i = 0; i < 60 && !(await h.sandbox('settled')); i++) await h.wait(100);
    await h.wait(300);
  };
  await h.sandbox('view', 'overview');
  await settle();
  await h.shot(`${course}-overview`);
  await h.sandbox('view', 'start');
  await settle();
  await h.shot(`${course}-start`);
  if (course === 'sparks') {
    // A street spark, a roof spark, the one over the Needle's tip, a park spark, and the spawn.
    for (const v of ['spark5', 'spark70', 'spark108', 'spark118', 'spawn']) {
      await h.sandbox('view', v);
      await settle();
      await h.shot(`sparks-${v}`);
    }
    return;
  }
  for (const f of [0.2, 0.5, 0.8]) {
    await h.sandbox('flyAt', f);
    await settle();
    await h.shot(`${course}-fly${Math.round(f * 100)}`);
  }
  if (course !== 'sparks' && !q.has('noplay')) {
    const r = await h.sandbox('play', 300);
    h.log(`play ${JSON.stringify(r)}`);
    const times = (q.get('at') ?? '').split(',').filter(Boolean).map(Number);
    const at = times.length ? times : [r.simSeconds * 0.3, r.simSeconds * 0.6, Math.max(0, r.simSeconds - 0.4)];
    for (const t of at) {
      const s = await h.sandbox('playAt', t);
      h.log(`at ${t.toFixed(1)}: ${JSON.stringify(s)}`);
      await settle();
      await h.shot(`${course}-play${Math.round(t)}`);
    }
  }
}
