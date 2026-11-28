import { defineConfig } from 'vitest/config';

// The tests of the deployment's compose file (decisions.md D12, D16). They call `docker compose`,
// so they are not part of `npm test`, which must run with no Docker and no network (README,
// "The checks with no network"). Run them with `npm run test:deploy`; CI does, in the job `gates`.
delete process.env.GEMINI_API_KEY;
delete process.env.GOOGLE_API_KEY;

export default defineConfig({
  test: {
    name: 'deploy',
    environment: 'node',
    include: ['tests/harness/deploy/**/*.test.ts'],
  },
});
