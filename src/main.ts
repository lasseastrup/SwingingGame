// Entry point. `?scene=<name>` opens a sandbox scene (src/sandbox/scenes/); no scene (or
// `?scene=game`, for the harness) starts the game.
import { startGame } from './app';
import { startSandbox } from './sandbox';

const container = document.getElementById('app')!;
const scene = new URLSearchParams(location.search).get('scene') ?? '';
const boot = document.getElementById('boot');

if (scene && scene !== 'game') {
  boot?.remove();
  void startSandbox(scene, container);
} else {
  // The loader takes the page's own first picture over once it stands behind it (ui/overlays.ts).
  startGame(container).then(
    () => boot?.remove(),
    (err: unknown) => {
      console.error('The game could not start', err);
      const line = boot?.querySelector('p');
      const able = document.createElement('canvas').getContext('webgl2') !== null;
      if (line) line.textContent = able ? '*Something came loose. Reload the page: the car does not mind.' : '*This browser has no WebGL 2, which is what the planet is made of. Another one may.';
    },
  );
}
