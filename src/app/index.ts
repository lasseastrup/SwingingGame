/**
 * Starts the game: the interface (workstream G), the renderer and quality (A), the world (A, B, C,
 * `world.ts`), the simulation (D, `sim.ts`), the car and effects (E) and the audio (F), wired into
 * the shell (`GameApp.ts`).
 *
 * URL parameters for development and the harness (session only, never saved): `seed=<n>` the
 * planet, `quality=auto|low|medium|high|ultra`, `tod=morning|day|golden|night|cycle`,
 * `controls=stick|hands`, `record=1` for the sound of a film (soundLog.ts), and `stats=1` for a
 * read-out of the frame rate, frame CPU, draws, triangles, tier and load times (statsOverlay.ts),
 * for testing on a phone.
 */
import type { QualityLevel, Settings, TimeOfDay } from '../contracts/game';
import { createAudioSystem } from '../audio';
import { createCarView, createEffectsView } from '../character';
import type { CarView } from '../character/carView';
import { createStudio } from '../studio';
import { createGameRenderer } from '../render/renderer';
import { createUI, registerServiceWorker } from '../ui';
import { DEFAULT_PLANET_SEED } from '../world/planet/config';
import { version } from '../../package.json';
import { GameApp } from './GameApp';
import { SimAdapter } from './sim';
import { loadGameWorld } from './world';

const QUALITIES: QualityLevel[] = ['auto', 'low', 'medium', 'high', 'ultra'];
const TIMES: TimeOfDay[] = ['morning', 'day', 'golden', 'night', 'cycle'];

export async function startGame(container: HTMLElement): Promise<GameApp> {
  const params = new URLSearchParams(location.search);
  const seedParam = Number(params.get('seed'));
  const seed = params.has('seed') && Number.isFinite(seedParam) ? seedParam >>> 0 : DEFAULT_PLANET_SEED;
  const overrides: Partial<Settings> = {};
  const q = params.get('quality') as QualityLevel | null;
  if (q && QUALITIES.includes(q)) overrides.quality = q;
  const tod = params.get('tod') as TimeOfDay | null;
  if (tod && TIMES.includes(tod)) overrides.timeOfDay = tod;
  const controls = params.get('controls');
  if (controls === 'stick' || controls === 'hands') overrides.controls = controls;

  // For making a film of the game: its sound is made afterwards, from notes.
  const soundLog = params.get('record') === '1' ? new (await import('./soundLog')).SoundLog() : null;

  const app = new GameApp(container, {
    seed,
    overrides,
    createUi: (root, callbacks) => createUI(root, callbacks, { challenges: [], seed, defaultSeed: DEFAULT_PLANET_SEED, version }),
    createRenderer: (root, quality) => {
      const renderer = createGameRenderer(root, quality.quality);
      renderer.setPixelRatio(quality.pixelRatio);
      quality.measure(renderer);
      // Under the interface, which is already in the container.
      root.prepend(renderer.domElement);
      return renderer;
    },
    createViews: (settings) => {
      const character = createCarView();
      const effects = createEffectsView({ hero: character });
      effects.applySettings(settings);
      // Synthesis starts now, offline; the context waits for the first gesture.
      const audio = soundLog ? soundLog.wrap(createAudioSystem()) : createAudioSystem();
      audio.applySettings(settings);
      return { character, effects, audio };
    },
    createStudio: (renderer, views) => (views.character ? createStudio(renderer, views.character as CarView) : null),
    loadWorld: (worldSeed, renderer, settings, quality, progress) => loadGameWorld({ seed: worldSeed, quality, timeOfDay: settings.timeOfDay, renderer, progress }),
    createSim: (world, settings) => new SimAdapter(world.query, world.spawn, settings),
  });
  if (soundLog) (window as unknown as { __sound: unknown }).__sound = soundLog;
  // Loaded only when asked for: without the option the read-out costs nothing at all.
  if (params.get('stats') === '1') void import('./statsOverlay').then((m) => m.startStatsOverlay(app, container));
  await app.start();
  // The copy for playing without a network is made once the city stands: on a slow line it would
  // otherwise fetch everything a second time while the first is still on its way.
  if (import.meta.env.PROD) void registerServiceWorker((apply) => app.ui.offerUpdate(apply));
  return app;
}
