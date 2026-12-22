/** The sky worker: bakes the air and the noise, hands them over and is done (`bake.ts`). */
import { bakeSkySync, type SkyTables } from './bake';

const scope = self as unknown as { onmessage: (() => void) | null; postMessage(message: SkyTables, transfer: Transferable[]): void };

scope.onmessage = () => {
  const t = bakeSkySync();
  scope.postMessage(t, [t.air.sky.buffer, t.air.shade.buffer, t.shapes.buffer, t.flow.buffer] as ArrayBuffer[]);
};
