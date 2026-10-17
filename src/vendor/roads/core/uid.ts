let counter = 0;

/** Short, stable, human-readable ids. Not globally unique — per-document only. */
export function uid(prefix: string): string {
  counter += 1;
  return `${prefix}${counter}`;
}

/** Keeps generated ids ahead of anything restored from a saved file. */
export function reserveUid(existing: string): void {
  const n = Number.parseInt(existing.replace(/^\D+/, ''), 10);
  if (Number.isFinite(n) && n > counter) counter = n;
}

export function resetUids(): void {
  counter = 0;
}
