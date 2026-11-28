/** Runs one `docker` command and returns what it printed. */
export type Docker = (args: string[]) => Promise<string>;

/**
 * Removes every container with the sandbox label (D19), and returns how many. Run before the
 * judge's loop: a judge that was killed could not remove the sandbox it had started, and that
 * container would go on running a student's program. Safe only while one judge runs per Docker
 * host (D12, D16): a second one would remove the sandboxes of the first.
 */
export async function removeLeftoverSandboxes(docker: Docker): Promise<number> {
  const listed = await docker([
    'ps',
    '--all',
    '--quiet',
    '--no-trunc',
    '--filter',
    'label=leetkob.sandbox=true',
  ]);
  const ids = listed.split('\n').filter((line) => line !== '');
  // Each id becomes an argument of `docker rm`, so nothing else may get through.
  if (ids.some((id) => !/^[0-9a-f]{64}$/.test(id))) throw new Error('Not a container id.');
  if (ids.length > 0) await docker(['rm', '--force', ...ids]);
  return ids.length;
}
