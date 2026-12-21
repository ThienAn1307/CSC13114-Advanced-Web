import { defineConfig } from 'vitest/config';

// The load-test tooling is plain Node (no build, no npm install in its image), so it is not an npm
// workspace; the root config lists this folder so `npm test` runs its tests.
export default defineConfig({
  test: {
    name: 'load',
    environment: 'node',
    include: ['test/**/*.test.mjs'],
  },
});
