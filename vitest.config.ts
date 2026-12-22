import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Generating planets and sounds takes seconds, and longer beside other work: this is not a speed check.
    testTimeout: 20_000,
    // The simulation, the world generators and the chart are engine-free: no DOM needed.
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
