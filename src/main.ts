// Entry point. `?scene=<name>` opens a sandbox scene (src/sandbox/scenes/); no scene (or
// `?scene=game`, for the harness) starts the game.
import { startGame } from './app';
import { startSandbox } from './sandbox';

const container = document.getElementById('app')!;
const scene = new URLSearchParams(location.search).get('scene') ?? '';
document.getElementById('boot')?.remove();

if (scene && scene !== 'game') void startSandbox(scene, container);
else void startGame(container);
