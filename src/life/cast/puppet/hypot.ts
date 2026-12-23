/**
 * `Math.hypot`, for what runs every frame. The real one takes any number of arguments and looks after
 * overflow, so it is called and not compiled in, and every number that goes in or comes out is boxed
 * on the way: with a street full of people that alone came to a hundred kilobytes a frame.
 */
export const hypot = (x: number, y: number, z = 0): number => Math.sqrt(x * x + y * y + z * z);
