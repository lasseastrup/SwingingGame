/**
 * Stills of the studio's sets, for `tools/shoot.mjs studio`:
 *
 *   SHOTS='[{"name":"wheel","steps":[{"shot":"wheel","wait":1}]}]' \
 *     node tools/shoot.mjs studio --size 1280x592 --dpr 1 --no-shot --query set=advert \
 *     --script tools/scripts/studio.mjs --out shots/studio
 *
 * Every still starts the set afresh (`"go": true` goes on from the last one) and plays its steps
 * (src/sandbox/scenes/studio.ts, `Step`); `"until": 12.5` first plays that much of the commercial.
 */
export async function run(h) {
  const shots = JSON.parse(process.env.SHOTS || '[{"name":"hero","steps":[{"shot":"hero","wait":1}]}]');
  for (const s of shots) {
    const t0 = Date.now();
    const info = await h.sandbox('take', { steps: s.steps, until: s.until, go: s.go });
    h.log(`${s.name}: ${JSON.stringify(info)} ${Date.now() - t0} ms`);
    await h.shot(s.name);
  }
}
