/**
 * Starts the game. Until the workstreams' systems are plugged in (PLAN M3), it runs on the
 * stand-ins in `standins.ts`.
 */
import { GameApp } from './GameApp';
import { placeholderWorldRuntime, standInSim, standInUi } from './standins';

export async function startGame(container: HTMLElement): Promise<GameApp> {
  const app = new GameApp(container, {
    createUi: (root, callbacks) => standInUi(root, callbacks),
    createSystems: async (_renderer, _settings, progress) => {
      progress(0.1, 'Shaping the planet');
      await new Promise((r) => setTimeout(r, 0));
      const world = placeholderWorldRuntime(1);
      progress(1, 'Ready');
      return { world, sim: standInSim() };
    },
  });
  await app.start();
  return app;
}
