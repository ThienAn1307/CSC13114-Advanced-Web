import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

const exec = promisify(execFile);
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it('stops the sandbox even if its judge process is killed', async () => {
  const image = process.env.JUDGE_IMAGE;
  if (!image) throw new Error('JUDGE_IMAGE is required.');
  const helper = fileURLToPath(new URL('./orphan-helper.mjs', import.meta.url));
  const judge = spawn(process.execPath, ['--experimental-strip-types', helper, image], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let id = '';
  try {
    const [chunk] = (await once(judge.stdout, 'data')) as [Buffer];
    id = chunk.toString('utf8').trim();
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    let running = false;
    for (let i = 0; i < 50 && !running; i++) {
      const state = await exec('docker', ['inspect', '--format', '{{.State.Running}}', id]);
      running = state.stdout.trim() === 'true';
      if (!running) await delay(100);
    }
    expect(running).toBe(true);
    judge.kill('SIGKILL');
    await once(judge, 'close');
    let stopped = false;
    for (let i = 0; i < 150 && !stopped; i++) {
      const state = await exec('docker', ['inspect', '--format', '{{.State.Running}}', id]);
      stopped = state.stdout.trim() === 'false';
      if (!stopped) await delay(100);
    }
    expect(stopped).toBe(true);
  } finally {
    judge.kill('SIGKILL');
    if (id) await exec('docker', ['rm', '-f', id]);
  }
}, 30000);
