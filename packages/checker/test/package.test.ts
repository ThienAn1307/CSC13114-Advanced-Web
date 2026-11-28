// apps/worker depends on @leetkob/checker: the package's entry point must be a file that exists.

import { describe, expect, it } from 'vitest';

describe('the @leetkob/checker package', () => {
  it('can be imported by its name, and gives check()', async () => {
    const checker = await import('@leetkob/checker');
    expect(checker.check).toBeTypeOf('function');
  });
});
