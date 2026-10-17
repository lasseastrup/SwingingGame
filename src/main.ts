// Entry point. `?scene=<name>` opens a sandbox scene (src/sandbox/scenes/); with no scene, the game.
// The game's app shell arrives in milestone M3 (docs/PLAN.md); until then the sandbox index shows.
import { startSandbox } from './sandbox';

const container = document.getElementById('app')!;
const boot = document.getElementById('boot');
const scene = new URLSearchParams(location.search).get('scene') ?? '';

boot?.remove();
void startSandbox(scene, container);
