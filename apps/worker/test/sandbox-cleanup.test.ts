import { expect, it, vi } from 'vitest';
import { removeLeftoverSandboxes } from '../src/sandbox-cleanup.js';

// decisions.md D19. Docker is a fake here: each call gets the arguments of one `docker` command.
const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

it('removes every container that has the sandbox label, running or not', async () => {
  const docker = vi.fn((args: string[]) => Promise.resolve(args[0] === 'ps' ? `${A}\n${B}\n` : ''));
  expect(await removeLeftoverSandboxes(docker)).toBe(2);
  expect(docker.mock.calls).toEqual([
    [['ps', '--all', '--quiet', '--no-trunc', '--filter', 'label=leetkob.sandbox=true']],
    [['rm', '--force', A, B]],
  ]);
});

it('runs no `docker rm` when nothing is left over', async () => {
  const docker = vi.fn(() => Promise.resolve('\n'));
  expect(await removeLeftoverSandboxes(docker)).toBe(0);
  expect(docker).toHaveBeenCalledTimes(1);
});

it('passes on nothing but container ids', async () => {
  const docker = vi.fn((args: string[]) =>
    Promise.resolve(args[0] === 'ps' ? `${A}\n--volumes\n` : ''),
  );
  await expect(removeLeftoverSandboxes(docker)).rejects.toThrow('container id');
  expect(docker).toHaveBeenCalledTimes(1);
});

it('fails when Docker cannot remove them, so the judge does not start beside a running sandbox', async () => {
  const docker = vi.fn((args: string[]) =>
    args[0] === 'ps' ? Promise.resolve(A) : Promise.reject(new Error('docker is down')),
  );
  await expect(removeLeftoverSandboxes(docker)).rejects.toThrow();
});
