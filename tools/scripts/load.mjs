// Load-time breakdown of the real world (DESIGN §15.4: menu in under 3 s, playable in under 8 s on
// an iPhone 12): when the menu showed and the city became playable, and each stage's own time.
// Measure against a production build, so Vite's dev transforms are not counted:
//
//   npm run build && npx vite preview --port 4173 &
//   node tools/shoot.mjs game --url http://127.0.0.1:4173/ --touch --no-shot --script tools/scripts/load.mjs
export async function run(h) {
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 180000 });
  const r = await h.page.evaluate(() => {
    const s = window.__sandbox.stats();
    const nav = performance.getEntriesByType('navigation')[0];
    return {
      menuAt: window.__sandbox.info.menuAt,
      playableAt: window.__sandbox.info.playableAt,
      domContentLoaded: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      load: s.world?.load,
      spawn: s.world?.spawn,
      heapMB: s.heapMB,
    };
  });
  h.log(`menu at ${Math.round(r.menuAt)} ms, playable at ${Math.round(r.playableAt)} ms (since navigation), DOM ready at ${r.domContentLoaded} ms`);
  h.log(`stages (ms since the world began): ${JSON.stringify(r.load)}`);
  h.log(`spawn ${JSON.stringify(r.spawn)}, JS heap ${r.heapMB} MB`);
}
