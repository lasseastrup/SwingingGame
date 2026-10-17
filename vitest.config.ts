import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The simulation, the world generators and the chart are engine-free: no DOM needed.
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
