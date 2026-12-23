export const FPS: number;
export const BEAT: number;
export const BAR: number;
export const SECTIONS: Readonly<Record<string, number>>;
export function at(bar: number, beat?: number): number;
export const END: Readonly<{ photo: number; flash: number; card: number; rings: readonly [number, number]; gone: number; phone: number; beige: number; out: number }>;
