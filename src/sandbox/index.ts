/**
 * Sandbox router: `?scene=<name>` loads `src/sandbox/scenes/<name>.ts`. Scenes are found by file
 * name, so adding one never touches a shared list. With no matching scene, it lists them.
 */
import { SandboxContext } from './context';

export type SandboxScene = (ctx: SandboxContext) => void | Promise<void>;

const scenes = import.meta.glob<{ default: SandboxScene }>('./scenes/*.ts');

export function sceneNames(): string[] {
  return Object.keys(scenes)
    .map((p) => p.replace('./scenes/', '').replace(/\.ts$/, ''))
    .sort();
}

export async function startSandbox(name: string, container: HTMLElement): Promise<void> {
  const load = scenes[`./scenes/${name}.ts`];
  if (!load) {
    listScenes(container, name);
    return;
  }
  const mod = await load();
  const ctx = new SandboxContext(container, name);
  await mod.default(ctx);
}

function listScenes(container: HTMLElement, missing: string): void {
  const items = sceneNames()
    .map((n) => `<li><a href="?scene=${n}" style="color:#9cf">${n}</a></li>`)
    .join('');
  container.innerHTML = `<div style="padding:24px;font:16px system-ui;color:#dde">
    ${missing ? `<p>No sandbox scene called “${missing}”.</p>` : ''}<p>Sandbox scenes:</p><ul>${items}</ul></div>`;
}
